/* Vásárlói fiók jelszó nélkül + hűségpontok.
 * Belépés: e-mailben kapott link vagy 6 jegyű kód (20 percig érvényes) → 90 napos munkamenet (HttpOnly süti).
 * Pontok: a feladott/teljesített rendelés után járnak (alapból 100 Ft = 1 pont, 1 pont = 1 Ft), a pénztárban beválthatók.
 * Minden rendelés e-mail címéhez gyűlnek, a beváltáshoz kell a belépés (így más nem használhatja el). */
import { int, nowIso, clean, sha256Hex, randomToken, validEmail } from "./core.js";

export const SESSION_COOKIE = "nsc_s";
const SESSION_DAYS = 90;
const CODE_MIN = 20;
const lower = v => String(v || "").trim().toLowerCase();

/* ---------- beállítások ---------- */
export function pointsOf(s = {}) {
  const mode = s.loyaltyMode === "coupon" ? "coupon" : s.loyaltyMode === "off" ? "off" : "points";
  return {
    on: mode === "points",
    mode,
    rate: Math.min(20, Math.max(0, Number(s.pointsRate ?? 1) || 0)),        // a termékek árának hány %-a jár pontban
    minRedeem: Math.max(0, int(s.pointsMinRedeem ?? 500)),                 // ennyi ponttól váltható be
    maxPercent: Math.min(100, Math.max(1, int(s.pointsMaxPercent ?? 50))), // a termékek árának legfeljebb ennyi %-a fizethető pontból
    welcome: Math.max(0, int(s.pointsWelcome ?? 0))                        // ajándék pont az első belépéskor
  };
}
export const earnFor = (s, base) => { const P = pointsOf(s); return P.on ? Math.floor(Math.max(0, base) * P.rate / 100) : 0; };
/* rendelésből járó pont alapja: a termékek ára a kedvezmények és a beváltott pontok után (szállítás, díjak nélkül) */
export const earnBase = d => (Number(d.subtotal) || 0) - (Number(d.discount) || 0) - (Number(d.packDiscount) || 0) - (Number(d.bulkDiscount) || 0) - (Number(d.pointsDiscount) || 0);

/* ---------- sütik ---------- */
export function cookieOf(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return "";
}
export const sessionCookie = (value, maxAge = SESSION_DAYS * 86400) =>
  `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
export const clearCookie = () => `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/* ---------- munkamenet ---------- */
export async function sessionEmail(DB, request) {
  const raw = cookieOf(request, SESSION_COOKIE);
  if (!DB || !/^[a-f0-9]{48}$/.test(raw)) return "";
  const id = await sha256Hex(`sess|${raw}`);
  const row = await DB.prepare("SELECT email, expires_at, seen_at FROM sessions WHERE id = ?").bind(id).first().catch(() => null);
  if (!row || row.expires_at < nowIso()) return "";
  if (!row.seen_at || Date.now() - Date.parse(row.seen_at) > 6 * 3600 * 1000) {
    await DB.prepare("UPDATE sessions SET seen_at = ? WHERE id = ?").bind(nowIso(), id).run().catch(() => {});
  }
  return row.email;
}
export async function createSession(DB, email) {
  const raw = randomToken(24);
  const id = await sha256Hex(`sess|${raw}`);
  const exp = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await DB.prepare("INSERT INTO sessions (id, email, created_at, expires_at, seen_at) VALUES (?, ?, ?, ?, ?)").bind(id, lower(email), nowIso(), exp, nowIso()).run();
  if (Math.random() < 0.05) await DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowIso()).run().catch(() => {});
  return raw;
}
export async function endSession(DB, request) {
  const raw = cookieOf(request, SESSION_COOKIE);
  if (!raw) return;
  await DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256Hex(`sess|${raw}`)).run().catch(() => {});
}

/* ---------- belépő link és kód ---------- */
const digits6 = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(a[0] % 1000000).padStart(6, "0"); };
export async function createLogin(DB, email) {
  const e = lower(email);
  const token = randomToken(20);
  const code = digits6();
  const id = await sha256Hex(`login|${token}`);
  const exp = new Date(Date.now() + CODE_MIN * 60000).toISOString();
  await DB.prepare("INSERT INTO login_codes (id, email, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(id, e, await sha256Hex(`code|${e}|${code}|${id}`), nowIso(), exp).run();
  if (Math.random() < 0.1) await DB.prepare("DELETE FROM login_codes WHERE expires_at < ?").bind(new Date(Date.now() - 86400000).toISOString()).run().catch(() => {});
  return { token, code, expiresMin: CODE_MIN };
}
/* link: a token; kód: e-mail + 6 számjegy (a legutóbbi 3 érvényes kérés bármelyike, legfeljebb 5 próbálkozással) */
export async function verifyLogin(DB, { token, email, code }) {
  const now = nowIso();
  if (token) {
    const id = await sha256Hex(`login|${String(token).replace(/[^a-f0-9]/g, "").slice(0, 80)}`);
    const row = await DB.prepare("SELECT * FROM login_codes WHERE id = ?").bind(id).first();
    if (!row || row.used_at || row.expires_at < now) return { ok: false, error: "Ez a belépő link már nem érvényes. Kérj újat." };
    const r = await DB.prepare("UPDATE login_codes SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(now, id).run();
    if (!r?.meta?.changes) return { ok: false, error: "Ez a belépő link már nem érvényes. Kérj újat." };
    return { ok: true, email: row.email };
  }
  const e = lower(email);
  const c = String(code || "").replace(/\D/g, "");
  if (!validEmail(e) || c.length !== 6) return { ok: false, error: "Add meg az e-mail címed és a 6 jegyű kódot." };
  const { results } = await DB.prepare("SELECT * FROM login_codes WHERE email = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 3").bind(e, now).all();
  if (!results?.length) return { ok: false, error: "A kód lejárt vagy már felhasználták. Kérj újat." };
  for (const row of results) {
    if (row.tries >= 5) continue;
    if (await sha256Hex(`code|${e}|${c}|${row.id}`) === row.code_hash) {
      const r = await DB.prepare("UPDATE login_codes SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(now, row.id).run();
      if (r?.meta?.changes) return { ok: true, email: e };
    }
  }
  await DB.batch(results.map(r => DB.prepare("UPDATE login_codes SET tries = tries + 1 WHERE id = ?").bind(r.id)));
  return { ok: false, error: results.every(r => r.tries >= 4) ? "Túl sok hibás próbálkozás. Kérj új kódot." : "Hibás kód. Nézd meg újra a levelet." };
}

/* ---------- vásárló ---------- */
const parse = t => { try { return JSON.parse(t || "{}") || {}; } catch { return {}; } };
export async function ensureCustomer(DB, email, { name = "", phone = "" } = {}) {
  const e = lower(email);
  if (!DB || !validEmail(e)) return;
  await DB.prepare("INSERT OR IGNORE INTO customers (email, name, phone, profile, points, created_at) VALUES (?, ?, ?, '{}', 0, ?)").bind(e, clean(name, 120), clean(phone, 40), nowIso()).run().catch(() => {});
}
export async function getCustomer(DB, email) {
  const row = await DB.prepare("SELECT * FROM customers WHERE email = ?").bind(lower(email)).first();
  if (!row) return null;
  return { email: row.email, name: row.name || "", phone: row.phone || "", profile: parse(row.profile), points: int(row.points), createdAt: row.created_at, lastLogin: row.last_login || "" };
}
const PROFILE_KEYS = { zip: 8, city: 80, address: 200, locker: 240, lockerId: 40, lockerProvider: 30, ship: 10, billName: 120, billZip: 8, billCity: 80, billAddress: 200, billCompany: 160, billTax: 20, billSame: 1, wantCompany: 1 };
export function cleanProfile(p) {
  const out = {};
  for (const [k, max] of Object.entries(PROFILE_KEYS)) if (p && p[k] != null && p[k] !== "") out[k] = clean(p[k], max);
  if (out.ship && !["home", "locker", "pickup"].includes(out.ship)) delete out.ship;
  return out;
}
export async function saveProfile(DB, email, { name, phone, profile }) {
  const e = lower(email);
  await ensureCustomer(DB, e);
  const cur = await getCustomer(DB, e);
  const next = { ...(cur?.profile || {}), ...cleanProfile(profile || {}) };
  await DB.prepare("UPDATE customers SET name = ?, phone = ?, profile = ? WHERE email = ?")
    .bind(name != null ? clean(name, 120) : cur?.name || "", phone != null ? clean(phone, 40) : cur?.phone || "", JSON.stringify(next), e).run();
  return getCustomer(DB, e);
}
/* rendelés után a megadott adatok lesznek a mentett adatok (csak belépett vásárlónál) */
export function profileFromOrderCustomer(c, method) {
  const b = c.billing || {};
  return cleanProfile({
    ship: method, zip: c.zip, city: c.city, address: c.address, locker: c.locker, lockerId: c.lockerId, lockerProvider: c.lockerProvider,
    billSame: b.same ? "1" : "0", billName: b.name, billZip: b.zip, billCity: b.city, billAddress: b.address, billCompany: b.company, billTax: b.taxNumber, wantCompany: b.company ? "1" : "0"
  });
}

/* ---------- pontok ---------- */
export async function addPoints(DB, email, delta, reason, orderId = null) {
  const e = lower(email);
  const d = Math.round(Number(delta) || 0);
  if (!d) return true;
  await ensureCustomer(DB, e);
  if (d < 0) {
    const r = await DB.prepare("UPDATE customers SET points = points + ? WHERE email = ? AND points >= ?").bind(d, e, -d).run();
    if (!r?.meta?.changes) return false;
  } else await DB.prepare("UPDATE customers SET points = points + ? WHERE email = ?").bind(d, e).run();
  await DB.prepare("INSERT INTO points_ledger (email, delta, reason, order_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(e, d, clean(reason, 120), orderId, nowIso()).run();
  return true;
}
/* levonás, ami nem mehet 0 alá (pl. visszavont jóváírás, amit közben már elköltött) */
export async function takePoints(DB, email, n, reason, orderId = null) {
  const e = lower(email);
  const cur = await getCustomer(DB, e);
  const d = Math.min(int(n), cur?.points || 0);
  if (d > 0) await addPoints(DB, e, -d, reason, orderId);
  return d;
}
export async function ledger(DB, email, limit = 30) {
  const { results } = await DB.prepare("SELECT delta, reason, order_id, created_at FROM points_ledger WHERE email = ? ORDER BY id DESC LIMIT ?").bind(lower(email), limit).all();
  return (results || []).map(r => ({ delta: r.delta, reason: r.reason, order: r.order_id || "", at: r.created_at }));
}

/* a pénztárban: a belépett vásárló pontjai (a rendelés e-mail címének egyeznie kell a belépett címmel) */
export async function pointsForCheckout(DB, request, body, s) {
  const want = int(body?.points);
  const P = pointsOf(s);
  if (!want || !P.on || !DB) return null;
  const email = await sessionEmail(DB, request);
  if (!email) return { error: "A pontok beváltásához lépj be a fiókodba." };
  if (lower(body?.customer?.email) !== email) return { error: "A pontokat csak a fiókod e-mail címével leadott rendelésnél válthatod be." };
  const c = await getCustomer(DB, email);
  return { email, balance: c?.points || 0, want };
}
/* mennyi váltható be ennél a kosárnál */
export function redeemable(s, productsAfterDiscounts, balance, want = Infinity) {
  const P = pointsOf(s);
  if (!P.on || int(balance) < Math.max(1, P.minRedeem)) return 0;
  const cap = Math.floor(Math.max(0, productsAfterDiscounts) * P.maxPercent / 100);
  return Math.max(0, Math.min(int(balance), cap, want === Infinity ? Infinity : int(want)));
}
/* rendeléskor: a beváltott pontok levonása a rendelés mentése előtt (ha a mentés nem sikerül, visszaadjuk) */
export async function claimPoints(DB, priced) {
  if (!priced.pointsUsed) return { ok: true };
  const ok = await addPoints(DB, priced.pointsEmail, -priced.pointsUsed, "Beváltás a pénztárban");
  return ok ? { ok: true, claimed: true } : { ok: false, error: "Közben elfogytak a beváltható pontjaid. Frissítsd az oldalt." };
}
export async function finalizePoints(DB, priced, orderId) {
  if (!priced.pointsUsed) return;
  await DB.prepare("UPDATE points_ledger SET order_id = ?, reason = ? WHERE id = (SELECT MAX(id) FROM points_ledger WHERE email = ? AND order_id IS NULL AND delta = ?)")
    .bind(orderId, `Beváltva: ${orderId}`, lower(priced.pointsEmail), -priced.pointsUsed).run().catch(() => {});
}
export async function refundClaim(DB, priced) {
  if (priced.pointsUsed) await addPoints(DB, priced.pointsEmail, priced.pointsUsed, "Visszaadva (a rendelés nem jött létre)").catch(() => {});
}

/* rendelés feladásakor/teljesítésekor egyszer: pont jóváírás */
export async function awardOrderPoints(DB, s, o) {
  const d = o.data || {};
  if (!o.email || d.points?.earned) return 0;
  const n = earnFor(s, earnBase(d));
  if (!n) return 0;
  await addPoints(DB, o.email, n, `Rendelés: ${o.id}`, o.id);
  d.points = { ...(d.points || {}), earned: n, earnedAt: nowIso() };
  return n;
}
/* lemondáskor: a jóváírt pont visszavonása, a beváltott pont visszaadása */
export async function releaseOrderPoints(DB, o) {
  const d = o.data || {};
  const pts = d.points || {};
  let changed = false;
  if (pts.earned && !pts.revoked) {
    const took = await takePoints(DB, o.email, pts.earned, `Lemondott rendelés: ${o.id}`, o.id);
    d.points = { ...pts, earned: 0, revoked: took, revokedAt: nowIso() };
    changed = true;
  }
  if (int(d.pointsUsed) > 0 && !d.pointsRefunded) {
    await addPoints(DB, o.email, int(d.pointsUsed), `Visszaadva (lemondott rendelés): ${o.id}`, o.id);
    d.pointsRefunded = true;
    changed = true;
  }
  return changed;
}
/* visszaállított rendelés: a beváltott pontot újra levonjuk (ha még megvan) */
export async function reclaimOrderPoints(DB, o) {
  const d = o.data || {};
  if (int(d.pointsUsed) > 0 && d.pointsRefunded) {
    if (await addPoints(DB, o.email, -int(d.pointsUsed), `Újra levonva (visszaállított rendelés): ${o.id}`, o.id)) { d.pointsRefunded = false; return true; }
  }
  return false;
}
