/* NS Card – D1 adatbázis (a Cloudflare-en "DB" néven kell a projekthez kötni).
 * A táblákat a kód hozza létre az első kéréskor, kézi SQL nem kell. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT, status TEXT NOT NULL,
    pay TEXT, paid INTEGER DEFAULT 0, ship TEXT, email TEXT, name TEXT, phone TEXT, total INTEGER DEFAULT 0,
    data TEXT NOT NULL, stripe_session TEXT, invoice TEXT, tracking TEXT, carrier TEXT, note TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at)",
  "CREATE INDEX IF NOT EXISTS orders_status ON orders(status)",
  `CREATE TABLE IF NOT EXISTS order_items (
    order_id TEXT NOT NULL, product_id INTEGER NOT NULL, qty INTEGER NOT NULL, created_at TEXT NOT NULL, active INTEGER DEFAULT 1
  )`,
  "CREATE INDEX IF NOT EXISTS order_items_created ON order_items(created_at)",
  "CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id)",
  `CREATE TABLE IF NOT EXISTS subscribers (
    email TEXT PRIMARY KEY, created_at TEXT NOT NULL, confirmed INTEGER DEFAULT 0, token TEXT NOT NULL,
    source TEXT, unsubscribed INTEGER DEFAULT 0, confirmed_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS stock_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, product_id INTEGER NOT NULL,
    created_at TEXT NOT NULL, notified_at TEXT, UNIQUE(email, product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, name TEXT NOT NULL, rating INTEGER NOT NULL,
    title TEXT, body TEXT, email TEXT, order_id TEXT, verified INTEGER DEFAULT 0, status TEXT DEFAULT 'pending',
    created_at TEXT NOT NULL, reply TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS reviews_product ON reviews(product_id, status)",
  "CREATE TABLE IF NOT EXISTS rate (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS newsletter_sends (campaign TEXT NOT NULL, email TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (campaign, email))",
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, name TEXT, email TEXT NOT NULL, subject TEXT,
    body TEXT NOT NULL, product_id INTEGER, status TEXT DEFAULT 'new'
  )`,
  "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT, at TEXT)",
  `CREATE TABLE IF NOT EXISTS coupons (
    code TEXT PRIMARY KEY, email TEXT NOT NULL, percent INTEGER NOT NULL, min_order INTEGER DEFAULT 0,
    created_at TEXT NOT NULL, expires_at TEXT, source_order TEXT, used_order TEXT, used_at TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS coupons_email ON coupons(email)",
  `CREATE TABLE IF NOT EXISTS pack_draws (
    id TEXT PRIMARY KEY, ip TEXT NOT NULL, day TEXT NOT NULL, ids TEXT NOT NULL, created_at TEXT NOT NULL, used_order TEXT
  )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS pack_draws_ip ON pack_draws(ip, day)",
  /* 5.7: beszerzési árak (csak itt, a nyilvános katalógusban nem), elhagyott kosarak, vásárlói fiókok és pontok, push értesítések */
  "CREATE TABLE IF NOT EXISTS product_costs (product_id INTEGER PRIMARY KEY, cost INTEGER NOT NULL, updated_at TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS carts (
    email TEXT PRIMARY KEY, token TEXT NOT NULL, name TEXT, items TEXT NOT NULL, total INTEGER DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, reminded_at TEXT, ordered_at TEXT, recovered_order TEXT, optout INTEGER DEFAULT 0, coupon TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS carts_due ON carts(reminded_at, updated_at)",
  "CREATE INDEX IF NOT EXISTS carts_token ON carts(token)",
  `CREATE TABLE IF NOT EXISTS customers (
    email TEXT PRIMARY KEY, name TEXT, phone TEXT, profile TEXT, points INTEGER DEFAULT 0, created_at TEXT NOT NULL, last_login TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS points_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, order_id TEXT, created_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS points_email ON points_ledger(email, created_at)",
  `CREATE TABLE IF NOT EXISTS login_codes (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, tries INTEGER DEFAULT 0, used_at TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS login_codes_email ON login_codes(email, created_at)",
  "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, email TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, seen_at TEXT)",
  "CREATE INDEX IF NOT EXISTS sessions_email ON sessions(email)",
  `CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, topics TEXT, admin INTEGER DEFAULT 0, label TEXT,
    created_at TEXT NOT NULL, ok_at TEXT, fails INTEGER DEFAULT 0
  )`,
  "CREATE TABLE IF NOT EXISTS push_sends (campaign TEXT NOT NULL, endpoint TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (campaign, endpoint))"
];

let schemaReady = false;
export async function getDb(env) {
  if (!env?.DB) return null;
  if (!schemaReady) {
    await env.DB.batch(SCHEMA.map(sql => env.DB.prepare(sql)));
    schemaReady = true;
  }
  return env.DB;
}

/* Egyszerű, adatbázis alapú korlátozás (pl. 10 rendelés / 10 perc / IP). true = mehet. */
export async function rateLimit(DB, key, limit, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  try {
    if (Math.random() < 0.02) await DB.prepare("DELETE FROM rate WHERE reset < ?").bind(now).run();
    const row = await DB.prepare("SELECT n, reset FROM rate WHERE k = ?").bind(key).first();
    if (!row || row.reset < now) {
      await DB.prepare("INSERT OR REPLACE INTO rate (k, n, reset) VALUES (?, 1, ?)").bind(key, now + windowSec).run();
      return true;
    }
    if (row.n >= limit) return false;
    await DB.prepare("UPDATE rate SET n = n + 1 WHERE k = ?").bind(key).run();
    return true;
  } catch { return true; }
}

/* A fizetésre váró kártyás rendelés ennyi ideig foglalja a készletet (a Stripe oldal 31 perc után lejár). */
export const PENDING_HOLD_MIN = 45;

/* A legutóbbi készlet-szinkron óta eladott darabok termékenként. */
export async function soldSince(DB, since) {
  if (!DB) return {};
  const from = /^\d{4}-\d{2}-\d{2}T/.test(String(since || "")) ? String(since) : "1970-01-01T00:00:00.000Z";
  const holdFrom = new Date(Date.now() - PENDING_HOLD_MIN * 60000).toISOString();
  const { results } = await DB.prepare(
    `SELECT oi.product_id AS id, SUM(oi.qty) AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE oi.active = 1 AND oi.created_at > ? AND o.status != 'cancelled' AND (o.status != 'pending_payment' OR o.created_at > ?)
     GROUP BY oi.product_id`
  ).bind(from, holdFrom).all();
  const out = {};
  for (const r of results || []) out[r.id] = Number(r.qty) || 0;
  return out;
}

export async function ratingSummary(DB) {
  if (!DB) return {};
  const { results } = await DB.prepare("SELECT product_id AS id, ROUND(AVG(rating), 2) AS avg, COUNT(*) AS n FROM reviews WHERE status = 'approved' GROUP BY product_id").all();
  const out = {};
  for (const r of results || []) out[r.id] = [Number(r.avg) || 0, Number(r.n) || 0];
  return out;
}
