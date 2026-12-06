// 5.7 teszt: vásárlói fiók és hűségpontok, elhagyott kosár emlékeztető, push értesítések (VAPID + aes128gcm),
// beszerzési ár és haszon kimutatás, single kártya adatbázis. D1 helyett node:sqlite, minden külső hívás álcázva.
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { if (s === "cloudflare:sockets") return { url: "data:text/javascript,export const connect = () => { throw new Error('nincs'); };", shortCircuit: true }; return n(s, c); }`));

const ROOT = process.argv[2] || new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const imp = p => import(`${ROOT}/${p}`);

class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...a) { const s = new Stmt(this.db, this.sql); s.args = a.map(v => v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v); return s; }
  _p() { return this.db.prepare(this.sql); }
  async first() { const r = this._p().get(...this.args); return r ? { ...r } : null; }
  async all() { return { results: this._p().all(...this.args).map(r => ({ ...r })) }; }
  async run() { const r = this._p().run(...this.args); return { meta: { changes: Number(r.changes) } }; }
}
class D1 {
  constructor() { this.db = new DatabaseSync(":memory:"); }
  prepare(sql) { return new Stmt(this.db, sql); }
  async batch(stmts) { this.db.exec("BEGIN"); try { const out = []; for (const s of stmts) out.push(await s.run()); this.db.exec("COMMIT"); return out; } catch (e) { this.db.exec("ROLLBACK"); throw e; } }
}

const catalog = {
  updatedAt: "2026-12-01T10:00:00.000Z",
  settings: {
    shopName: "NS Card", email: "bolt@example.com", payCard: true, payTransfer: true, payCod: true, codFee: 0,
    shipHome: true, shippingHome: 2500, shipLocker: true, shippingLocker: 1590, freeShippingFrom: 0, vatRate: "27%",
    coupons: [], stockSyncedAt: "", categories: [{ value: "etb", label: "ETB" }, { value: "single", label: "Single kártyák" }],
    pointsRate: 1, pointsMinRedeem: 100, pointsMaxPercent: 50, cartCouponPercent: 10, cartCouponDays: 3, cartReminderHours: 3
  },
  products: [
    { id: 1, name: "ETB A", category: "etb", price: 20000, stock: 50, availability: "in_stock", images: ["https://cdn.example/a.webp"] },
    { id: 2, name: "Booster B", category: "etb", price: 2500, stock: 40, availability: "in_stock", images: ["https://cdn.example/b.webp"] }
  ]
};

const calls = [];
const pushInbox = [];
const TCG = {
  sets: [{ id: "sv03", name: "Obsidian Flames", cardCount: { official: 197, total: 230 } }, { id: "sv03.5", name: "151", cardCount: { official: 165, total: 207 } }],
  card: { id: "sv03-125", localId: "125", name: "Charizard ex", rarity: "Double rare", category: "Pokemon", illustrator: "5ban Graphics", image: "https://assets.tcgdex.net/en/sv/sv03/125",
    set: { id: "sv03", name: "Obsidian Flames", cardCount: { official: 197, total: 230 } }, variants: { normal: false, reverse: false, holo: true },
    pricing: { cardmarket: { updated: "2026-12-05T00:00:00Z", unit: "EUR", avg: 3.1, low: 1.9, trend: 3.4, avg30: 3.2, "trend-holo": 3.6, "avg30-holo": 3.5 } } }
};
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  calls.push({ url, init });
  const j = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
  if (url.startsWith("https://raw.githubusercontent.com/")) return j(catalog);
  if (url.startsWith("https://api.github.com/repos/")) return j({ permissions: { push: true } });
  if (url === "https://api.resend.com/emails") return j({ id: "em_" + calls.length });
  if (url === "https://api.resend.com/emails/batch") return j({ data: [] });
  if (url === "https://api.stripe.com/v1/coupons") return j({ id: "co_1" });
  if (url === "https://api.stripe.com/v1/checkout/sessions") return j({ id: "cs_test_9", url: "https://checkout.stripe.com/x" });
  if (url.startsWith("https://push.example.com/")) { pushInbox.push({ url, init }); return new Response("", { status: url.endsWith("/gone") ? 410 : 201 }); }
  if (url === "https://api.tcgdex.net/v2/en/sets") return j(TCG.sets);
  if (url === "https://api.tcgdex.net/v2/en/sets/sv03/125") return j(TCG.card);
  if (url === "https://api.tcgdex.net/v2/en/cards/sv03-125") return j(TCG.card);
  if (url.startsWith("https://api.tcgdex.net/v2/en/cards?name=charizard")) return j([{ id: "sv03-125", localId: "125", name: "Charizard ex", image: "https://assets.tcgdex.net/en/sv/sv03/125" }, { id: "sv03.5-6", localId: "6", name: "Charizard ex", image: "https://assets.tcgdex.net/en/sv/sv03.5/6" }]);
  if (url.startsWith("https://api.tcgdex.net/")) return new Response("nincs", { status: 404 });
  if (url.startsWith("https://api.frankfurter.app/")) return j({ date: "2026-12-05", rates: { HUF: 400 } });
  throw new Error("Váratlan fetch: " + url);
};

const ASSETS = { fetch: async u => { const p = new URL(u).pathname; if (p === "/sync-config.json") return new Response(JSON.stringify({ owner: "o", repo: "r", branch: "main", path: "public/store/catalog.json" })); return new Response("nincs", { status: 404 }); } };
const env = { DB: new D1(), ASSETS, RESEND_API_KEY: "re_x", STRIPE_SECRET_KEY: "sk_test_x", GITHUB_TOKEN: "" };
const ORIGIN = "https://nscard-webshop.pages.dev";
const req = (path, { method = "GET", body, headers = {} } = {}) => new Request(`${ORIGIN}${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4", ...headers } });
const ADMIN = { Authorization: "Bearer good-token-0123456789abcdef" };
const waits = [];
const call = async (mod, fn, r, params = {}) => { const m = await imp(mod); const res = await m[fn]({ request: r, env, params, waitUntil: p => waits.push(p) }); const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; } return { status: res.status, data, headers: res.headers }; };
const admin = (path, opts = {}) => call("functions/api/admin/[[path]].js", "onRequest", req(`/api/admin/${path}`, { ...opts, headers: { ...ADMIN, ...(opts.headers || {}) } }), { path: path.split("?")[0].split("/") });
const mails = () => calls.filter(c => /^https:\/\/api\.resend\.com\/emails(\/batch)?$/.test(c.url)).flatMap(c => [].concat(JSON.parse(c.init.body)));
const customer = (email, extra = {}) => ({ name: "Pont Elek", email, phone: "+36301234567", zip: "1051", city: "Budapest", address: "Fő utca 1.", billing: { same: true }, ...extra });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();

/* ================= 1. vásárlói fiók: belépés kóddal és linkkel ================= */
let r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/login", { method: "POST", body: { email: "Pont@Example.com" } }), { path: ["login"] });
assert.equal(r.status, 200, JSON.stringify(r.data));
let lm = mails().at(-1);
assert.equal(lm.to[0], "pont@example.com");
const code = /Belépő kód: (\d{6})/.exec(lm.subject)[1];
const token = /\/fiok\?belep=([a-f0-9]+)/.exec(lm.html)[1];
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/verify", { method: "POST", body: { email: "pont@example.com", code: code === "000000" ? "111111" : "000000" } }), { path: ["verify"] });
assert.equal(r.status, 400);
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/verify", { method: "POST", headers: { Origin: "https://gonosz.example" }, body: { email: "pont@example.com", code } }), { path: ["verify"] });
assert.equal(r.status, 403, "más oldalról nem lehet belépni");
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/verify", { method: "POST", body: { email: "pont@example.com", code } }), { path: ["verify"] });
assert.equal(r.status, 200, JSON.stringify(r.data));
const cookie = /nsc_s=([a-f0-9]+)/.exec(r.headers.get("set-cookie"))[0];
assert.match(r.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Lax/);
assert.equal(r.data.email, "pont@example.com");
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/verify", { method: "POST", body: { token } }), { path: ["verify"] });
assert.equal(r.status, 400, "a kóddal felhasznált belépő link már nem érvényes");
await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/login", { method: "POST", body: { email: "pont@example.com" } }), { path: ["login"] });
const token2 = /\/fiok\?belep=([a-f0-9]+)/.exec(mails().at(-1).html)[1];
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/verify", { method: "POST", body: { token: token2 } }), { path: ["verify"] });
assert.equal(r.status, 200, "belépés linkkel");
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account/verify", { method: "POST", body: { token: token2 } }), { path: ["verify"] });
assert.equal(r.status, 400, "a link csak egyszer használható");
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account"), { path: [] });
assert.equal(r.status, 401);
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account", { method: "PUT", headers: { Cookie: cookie }, body: { name: "Pont Elek", phone: "+36 30 111 2222", profile: { ship: "locker", locker: "Foxpost – Teszt", city: "Szeged", evil: "<x>" } } }), { path: [] });
assert.equal(r.status, 200);
assert.equal(r.data.profile.locker, "Foxpost – Teszt");
assert.equal(r.data.profile.evil, undefined);

/* ================= 2. hűségpontok: gyűjtés, beváltás, lemondás ================= */
r = await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", body: { items: [{ id: 1, qty: 1 }, { id: 2, qty: 2 }], customer: customer("pont@example.com"), shipping: "home", pay: "transfer" } }));
assert.equal(r.status, 200, JSON.stringify(r.data));
const o1 = r.data.id;
assert.ok(await q1("SELECT * FROM customers WHERE email = ?", "pont@example.com"));
r = await admin(`orders/${o1}`, { method: "PATCH", body: { status: "shipped", tracking: "X1", carrier: "foxpost" } });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.order.data.points.earned, 250, "25 000 Ft termék → 250 pont");
assert.equal((await q1("SELECT points FROM customers WHERE email = ?", "pont@example.com")).points, 250);
const shipMail = mails().filter(m => m.to[0] === "pont@example.com").at(-1);
assert.match(shipMail.html, /\+250 hűségpontot írtunk jóvá/);
assert.doesNotMatch(shipMail.html, /HUSEG-/, "pont módban nincs egyszeri kupon");
r = await admin(`orders/${o1}`, { method: "PATCH", body: { status: "done" } });
assert.equal((await q1("SELECT points FROM customers WHERE email = ?", "pont@example.com")).points, 250, "teljesítéskor nem jár újra");
r = await admin("points", { method: "POST", body: { email: "pont@example.com", delta: 5000, reason: "Nyereményjáték" } });
assert.equal(r.data.customer.points, 5250);

// beváltás belépés nélkül / más e-mail címmel → hiba
r = await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", body: { items: [{ id: 1, qty: 1 }], customer: customer("pont@example.com"), shipping: "home", pay: "transfer", points: 1000 } }));
assert.equal(r.status, 409); assert.match(r.data.error, /lépj be/);
r = await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", headers: { Cookie: cookie }, body: { items: [{ id: 1, qty: 1 }], customer: customer("mas@example.com"), shipping: "home", pay: "transfer", points: 1000 } }));
assert.equal(r.status, 409); assert.match(r.data.error, /fiókod e-mail címével/);
// beváltás: legfeljebb a termékek 50%-a (20 000 → 10 000), és nem több, mint az egyenleg (5 250)
r = await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", headers: { Cookie: cookie }, body: { items: [{ id: 1, qty: 1 }], customer: customer("pont@example.com"), shipping: "home", pay: "transfer", points: 99999 } }));
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.pointsDiscount, 5250);
assert.equal(r.data.total, 20000 - 5250 + 2500);
const o2 = r.data.id;
assert.equal((await q1("SELECT points FROM customers WHERE email = ?", "pont@example.com")).points, 0);
assert.equal((await q1("SELECT reason FROM points_ledger WHERE order_id = ? AND delta < 0", o2)).reason, `Beváltva: ${o2}`);
const conf = mails().filter(m => /Rendelés visszaigazolás/.test(m.subject)).at(-1);
assert.match(conf.html, /Beváltott hűségpont \(5\D?250 pont\)/);
const { invoiceItems } = await imp("lib/szamlazz.js");
const { getOrder } = await imp("lib/orders.js");
assert.ok(invoiceItems(await getOrder(DB, o2), catalog.settings).some(i => i.name === "Hűségpont beváltás" && i.gross === -5250));
// lemondás: a beváltott pont visszajár
r = await admin(`orders/${o2}`, { method: "PATCH", body: { status: "cancelled", notify: false } });
assert.equal((await q1("SELECT points FROM customers WHERE email = ?", "pont@example.com")).points, 5250);
// visszaállítás: újra levonjuk
r = await admin(`orders/${o2}`, { method: "PATCH", body: { status: "new" } });
assert.equal((await q1("SELECT points FROM customers WHERE email = ?", "pont@example.com")).points, 0);
r = await admin(`orders/${o2}`, { method: "PATCH", body: { status: "cancelled", notify: false } });
// a jóváírt pont visszavonása lemondáskor
r = await admin(`orders/${o1}`, { method: "PATCH", body: { status: "cancelled", notify: false } });
assert.equal((await q1("SELECT points FROM customers WHERE email = ?", "pont@example.com")).points, 5000, "5 250 − 250 visszavont pont");
// kártyás fizetés ponttal: a Stripe kupon tartalmazza a pontokat
r = await call("functions/api/create-checkout-session.js", "onRequestPost", req("/api/create-checkout-session", { method: "POST", headers: { Cookie: cookie }, body: { items: [{ id: 2, qty: 2 }], customer: customer("pont@example.com"), shipping: "locker", points: 300 } }));
// csomagautomata cím nélkül → 400 – adjunk címet
r = await call("functions/api/create-checkout-session.js", "onRequestPost", req("/api/create-checkout-session", { method: "POST", headers: { Cookie: cookie }, body: { items: [{ id: 2, qty: 2 }], customer: customer("pont@example.com", { locker: "Foxpost – A", billing: { same: false, zip: "1051", city: "Budapest", address: "Fő utca 1." } }), shipping: "locker", points: 300 } }));
assert.equal(r.status, 200, JSON.stringify(r.data));
const cp = new URLSearchParams(calls.filter(c => c.url === "https://api.stripe.com/v1/coupons").at(-1).init.body);
assert.equal(cp.get("amount_off"), String(300 * 100));
assert.match(cp.get("name"), /Pontok/);

/* ================= 3. beszerzési ár és haszon ================= */
r = await admin("costs", { method: "PUT", body: { costs: { 1: 14000, 2: "" } } });
assert.equal(r.status, 200); assert.equal(r.data.costs[1].cost, 14000); assert.equal(r.data.costs[2], undefined);
r = await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", body: { items: [{ id: 1, qty: 2 }, { id: 2, qty: 1 }], customer: customer("haszon@example.com"), shipping: "home", pay: "cod" } }));
const o3 = r.data.id;
const o3d = await getOrder(DB, o3);
assert.equal(o3d.data.lines.find(l => l.id === 1).cost, 14000, "a beszerzési ár a rendeléssel együtt mentődik");
assert.equal(o3d.data.lines.find(l => l.id === 2).cost, undefined);
const { publicOrder } = await imp("lib/orders.js");
assert.equal(JSON.stringify(publicOrder(o3d)).includes("14000"), false, "a vásárló nem látja");
r = await admin(`report?from=2020-01-01`);
assert.equal(r.status, 200, JSON.stringify(r.data));
const t = r.data.totals;
assert.equal(t.cost, 28000);
assert.ok(t.costed >= 40000 && t.uncosted > 0);
assert.equal(t.profit, t.costed - t.cost);
assert.equal(r.data.months.length, 12);
assert.ok(r.data.forecast.some(f => f.id === 1 && f.sold30 >= 2 && f.daysLeft > 0));
assert.ok(r.data.missingCosts.some(m => m.id === 2));
assert.ok(r.data.top[0].id === 1);

/* ================= 4. elhagyott kosár ================= */
r = await call("functions/api/cart.js", "onRequestPost", req("/api/cart", { method: "POST", body: { email: "Kosar@Example.com", name: "Kosár Kati", items: [{ id: 1, qty: 1 }, { id: 99, qty: 1 }] } }));
assert.equal(r.status, 200); assert.equal(r.data.ok, true);
let cart = await q1("SELECT * FROM carts WHERE email = ?", "kosar@example.com");
assert.equal(cart.total, 20000);
const { runCartReminders, cartStats, markOrdered } = await imp("lib/carts.js");
let rr = await runCartReminders(DB, env, catalog, ORIGIN);
assert.equal(rr.sent, 0, "még nem telt le a 3 óra");
const past = new Date(Date.now() - 4 * 3600000).toISOString();
await DB.prepare("UPDATE carts SET updated_at = ?, created_at = ? WHERE email = ?").bind(past, past, "kosar@example.com").run();
rr = await runCartReminders(DB, env, catalog, ORIGIN);
assert.equal(rr.sent, 1, JSON.stringify(rr));
const cm = mails().at(-1);
assert.equal(cm.to[0], "kosar@example.com");
assert.match(cm.subject, /10% kedvezménnyel/);
assert.match(cm.html, new RegExp(`/checkout\\?kosar=${cart.token}`));
const kcode = /(KOSAR-[A-Z0-9]{6})/.exec(cm.html)[1];
rr = await runCartReminders(DB, env, catalog, ORIGIN);
assert.equal(rr.sent, 0, "egy kosárra egy emlékeztető");
r = await call("functions/api/cart.js", "onRequestGet", req(`/api/cart?kosar=${cart.token}`));
assert.equal(r.data.email, "kosar@example.com"); assert.equal(r.data.coupon, kcode); assert.deepEqual(r.data.items, [{ id: 1, qty: 1 }]);
r = await call("functions/api/coupon.js", "onRequestGet", req(`/api/coupon?code=${kcode}&email=kosar@example.com`));
assert.equal(r.data.ok, true); assert.equal(r.data.value, 10);
r = await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", body: { items: [{ id: 1, qty: 1 }], customer: customer("kosar@example.com"), shipping: "home", pay: "transfer", coupon: kcode } }));
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.total, 20000 - 2000 + 2500);
cart = await q1("SELECT * FROM carts WHERE email = ?", "kosar@example.com");
assert.equal(cart.recovered_order, r.data.id, "visszahozott rendelés");
r = await admin("carts");
assert.equal(r.data.recovered, 1); assert.equal(r.data.recoveredRevenue, 20500);
// leiratkozás: nem megy több levél
await call("functions/api/cart.js", "onRequestPost", req("/api/cart", { method: "POST", body: { email: "nem@example.com", items: [{ id: 2, qty: 1 }] } }));
const nem = await q1("SELECT token FROM carts WHERE email = ?", "nem@example.com");
r = await call("functions/api/cart.js", "onRequestGet", req(`/api/cart?leiratkozas=${nem.token}`));
assert.equal(r.status, 303);
await DB.prepare("UPDATE carts SET updated_at = ?, created_at = ? WHERE email = ?").bind(past, past, "nem@example.com").run();
rr = await runCartReminders(DB, env, catalog, ORIGIN);
assert.equal(rr.sent, 0);
// rendelés után ugyanazzal a címmel nem megy levél
await call("functions/api/cart.js", "onRequestPost", req("/api/cart", { method: "POST", body: { email: "rendelt@example.com", items: [{ id: 2, qty: 1 }] } }));
await DB.prepare("UPDATE carts SET updated_at = ?, created_at = ? WHERE email = ?").bind(past, past, "rendelt@example.com").run();
await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", body: { items: [{ id: 2, qty: 1 }], customer: customer("rendelt@example.com"), shipping: "home", pay: "cod" } }));
rr = await runCartReminders(DB, env, catalog, ORIGIN);
assert.equal(rr.sent, 0);
// a /api/live a háttérben indítja (legfeljebb 10 percenként)
await call("functions/api/cart.js", "onRequestPost", req("/api/cart", { method: "POST", body: { email: "hatter@example.com", items: [{ id: 2, qty: 3 }] } }));
await DB.prepare("UPDATE carts SET updated_at = ?, created_at = ? WHERE email = ?").bind(past, past, "hatter@example.com").run();
waits.length = 0;
await call("functions/api/live.js", "onRequestGet", req("/api/live"));
await Promise.all(waits);
assert.ok((await q1("SELECT reminded_at FROM carts WHERE email = ?", "hatter@example.com")).reminded_at, "a látogató indította a kiküldést");

/* ================= 5. push értesítések ================= */
const subtle = crypto.subtle;
const b64u = b => Buffer.from(b).toString("base64url");
async function device(endpoint) {
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, pub, auth, sub: { endpoint, keys: { p256dh: b64u(pub), auth: b64u(auth) } } };
}
async function hkdf(salt, ikm, info, n) { const k = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]); return new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, n * 8)); }
async function decrypt(dev, body) {
  const b = new Uint8Array(body);
  const salt = b.slice(0, 16), idlen = b[20], asPub = b.slice(21, 21 + idlen), ct = b.slice(21 + idlen);
  const asKey = await subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: asKey }, dev.kp.privateKey, 256));
  const enc = s => new TextEncoder().encode(s);
  const ikm = await hkdf(dev.auth, ecdh, new Uint8Array([...enc("WebPush: info\0"), ...dev.pub, ...asPub]), 32);
  const cek = await hkdf(salt, ikm, enc("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc("Content-Encoding: nonce\0"), 12);
  const key = await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ct));
  assert.equal(plain.at(-1), 2, "utolsó rekord jelölő");
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}
r = await call("functions/api/push.js", "onRequestGet", req("/api/push"));
const vapidPub = r.data.publicKey;
assert.equal(Buffer.from(vapidPub, "base64url").length, 65);
const d1 = await device("https://push.example.com/sub/1");
const d2 = await device("https://push.example.com/sub/gone");
const d3 = await device("https://push.example.com/sub/admin");
r = await call("functions/api/push.js", "onRequestPost", req("/api/push", { method: "POST", body: { subscription: d1.sub, topics: ["drops", "sales"] } }));
assert.equal(r.status, 200, JSON.stringify(r.data));
await call("functions/api/push.js", "onRequestPost", req("/api/push", { method: "POST", body: { subscription: d2.sub, topics: ["drops"] } }));
r = await call("functions/api/push.js", "onRequestPost", req("/api/push", { method: "POST", body: { subscription: { endpoint: "http://rossz", keys: {} }, topics: ["drops"] } }));
assert.equal(r.status, 400);
r = await admin("push/device", { method: "POST", body: { subscription: d3.sub, label: "Teszt iPhone" } });
assert.equal(r.status, 200, JSON.stringify(r.data));
// ugyanaz az eszköz vásárlóként is feliratkozik: az admin értesítés megmarad
await call("functions/api/push.js", "onRequestPost", req("/api/push", { method: "POST", body: { subscription: d3.sub, topics: ["sales"] } }));
assert.equal((await q1("SELECT topics, admin FROM push_subs WHERE endpoint = ?", d3.sub.endpoint)).topics, "sales,orders");
r = await admin("push");
assert.deepEqual([r.data.total, r.data.drops, r.data.sales, r.data.admins], [3, 2, 2, 1]);
// próba csak az admin eszközre
pushInbox.length = 0;
r = await admin("push/send", { method: "POST", body: { title: "Próba", body: "Szia!", url: "/products", test: true } });
assert.equal(r.data.sent, 1); assert.equal(pushInbox.length, 1); assert.equal(pushInbox[0].url, d3.sub.endpoint);
// kampány a „drops” témára
pushInbox.length = 0;
r = await admin("push/send", { method: "POST", body: { title: "Megérkezett: ETB A", body: "Most kapható – 20 000 Ft.", url: "https://evil.example/x", image: "https://cdn.example/a.webp", topic: "drops" } });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.sent, 1); assert.equal(r.data.gone, 1); assert.equal(r.data.done, true);
assert.equal(await q1("SELECT * FROM push_subs WHERE endpoint = ?", d2.sub.endpoint), null, "a megszűnt feliratkozás törlődik");
const msg = pushInbox.find(x => x.url === d1.sub.endpoint);
const m1 = await decrypt(d1, await new Response(msg.init.body).arrayBuffer());
assert.deepEqual([m1.title, m1.body, m1.url, m1.image], ["Megérkezett: ETB A", "Most kapható – 20 000 Ft.", "/", "https://cdn.example/a.webp"], "idegen link helyett a kezdőlap");
assert.equal(msg.init.headers["Content-Encoding"], "aes128gcm");
const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(msg.init.headers.Authorization);
assert.equal(k, vapidPub);
const [h64, c64, s64] = jwt.split(".");
const claims = JSON.parse(Buffer.from(c64, "base64url"));
assert.equal(claims.aud, "https://push.example.com"); assert.match(claims.sub, /^mailto:/);
const vk = await subtle.importKey("raw", Buffer.from(vapidPub, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
assert.ok(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, vk, Buffer.from(s64, "base64url"), new TextEncoder().encode(`${h64}.${c64}`)), "érvényes VAPID aláírás");
r = await admin("push/send", { method: "POST", body: { title: "Megérkezett: ETB A", body: "x", topic: "drops", campaign: r.data.campaign } });
assert.equal(r.data.sent, 0, "ugyanaz a kampány nem megy ki kétszer");
// új rendelés → értesítés az admin eszközére
pushInbox.length = 0;
await call("functions/api/orders.js", "onRequestPost", req("/api/orders", { method: "POST", body: { items: [{ id: 2, qty: 1 }], customer: customer("push@example.com"), shipping: "home", pay: "transfer" } }));
assert.equal(pushInbox.length, 1);
const am = await decrypt(d3, await new Response(pushInbox[0].init.body).arrayBuffer());
assert.match(am.title, /Új rendelés: 5\D?000 Ft/); assert.equal(am.url, "/admin#rendelesek");
assert.equal(pushInbox[0].init.headers.Urgency, "high");
// vásárlói leiratkozás: az admin eszköz marad
r = await call("functions/api/push.js", "onRequestDelete", req("/api/push", { method: "DELETE", body: { endpoint: d3.sub.endpoint } }));
assert.equal((await q1("SELECT topics FROM push_subs WHERE endpoint = ?", d3.sub.endpoint)).topics, "orders");
r = await admin("push/device", { method: "DELETE", body: { endpoint: d3.sub.endpoint } });
assert.equal(await q1("SELECT * FROM push_subs WHERE endpoint = ?", d3.sub.endpoint), null);

/* ================= 6. single kártyák (TCGdex) ================= */
r = await admin("tcg/search?q=OBF%20125&lang=en");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.cards.length, 1); assert.equal(r.data.cards[0].set, "Obsidian Flames");
r = await admin("tcg/search?q=Obsidian%20Flames%20125%2F197&lang=en");
assert.equal(r.data.cards[0].id, "sv03-125");
r = await admin("tcg/search?q=charizard&lang=en");
assert.deepEqual(r.data.cards.map(c => c.set), ["Obsidian Flames", "151"]);
assert.match(r.data.cards[0].image, /\/low\.webp$/);
r = await admin("tcg/card?id=sv03-125&lang=en");
assert.equal(r.data.card.prices.holo.trend, 3.6); assert.equal(r.data.card.prices.normal.trend, 3.4);
assert.equal(r.data.card.image, "https://assets.tcgdex.net/en/sv/sv03/125/high.webp");
assert.equal(r.data.fx.rate, 400);
const { suggestPrice, findSet } = await imp("lib/tcg.js");
assert.equal(suggestPrice(3.6, 400, 10), 1590);
assert.equal(suggestPrice(0.05, 400, 0), 100, "legalább 100 Ft");
assert.equal(findSet(TCG.sets.map(s => ({ id: s.id, name: s.name })), "151").id, "sv03.5");

/* ================= 7. fiók törlése ================= */
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account", { headers: { Cookie: cookie } }), { path: [] });
assert.equal(r.status, 200);
assert.ok(r.data.orders.length >= 2); assert.ok(r.data.ledger.length >= 3);
assert.ok(r.data.orders.every(o => o.track.startsWith("/rendeles?id=")));
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account", { method: "DELETE", headers: { Cookie: cookie } }), { path: [] });
assert.equal(r.data.deleted, true);
r = await call("functions/api/account/[[path]].js", "onRequest", req("/api/account", { headers: { Cookie: cookie } }), { path: [] });
assert.equal(r.status, 401);
assert.equal(await q1("SELECT * FROM customers WHERE email = ?", "pont@example.com"), null);

console.log(`OK – 5.7: fiók és pontok, kosár emlékeztető, push (${pushInbox.length ? "titkosítás ellenőrizve" : "–"}), haszon kimutatás, single kártyák`);
