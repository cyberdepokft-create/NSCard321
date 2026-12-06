/* Hűségkupon és napi kedvezményes csomaghúzás.
 * - Hűségkupon: az első feladott/teljesített rendelés után személyes, egyszer használható kód jár (pl. HUSEG-7K2QXM),
 *   csak azzal az e-mail címmel érvényes, amelyre kaptuk, és lejár. Lemondott rendelésnél visszakerül.
 * - Csomagbontás: a nap első bontása (IP-nként) kedvezményes: ha a 3 kihúzott terméket együtt megveszik, 5% jár rájuk.
 *   A húzást a szerver végzi és tárolja, így a kedvezményt nem lehet kézzel „összerakni”. */
import { nowIso, int, sha256Hex, clientIp, availabilityOf } from "./core.js";

const budapestDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const LOYALTY_RE = /^(HUSEG|KOSAR)-[A-Z0-9]{6}$/;
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const randCode = (n = 6) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return [...b].map(x => ALPHA[x % ALPHA.length]).join(""); };
const lower = v => String(v || "").trim().toLowerCase();

/* alapból 5%, 60 napig (ugyanaz, mint az admin alapértéke); 0% = kikapcsolva */
export const loyaltyOf = s => ({ percent: Math.min(50, s?.loyaltyPercent === undefined ? 5 : int(s.loyaltyPercent)), days: Math.min(730, Math.max(7, int(s?.loyaltyDays) || 60)), minOrder: int(s?.loyaltyMinOrder) });

/* ---------- hűségkupon ---------- */
export async function findPersonalCoupon(DB, code, email) {
  const c = String(code || "").trim().toUpperCase();
  if (!DB || !LOYALTY_RE.test(c)) return null;
  const row = await DB.prepare("SELECT * FROM coupons WHERE code = ?").bind(c).first().catch(() => null);
  if (!row) return { ok: false, reason: "invalid" };
  if (row.used_order) return { ok: false, reason: "used" };
  if (row.expires_at && row.expires_at < nowIso()) return { ok: false, reason: "expired" };
  if (email !== undefined && lower(email) !== lower(row.email)) return { ok: false, reason: "email" };
  return { ok: true, code: c, type: "percent", value: int(row.percent), minOrder: int(row.min_order), expiresAt: row.expires_at, personal: true };
}

export const couponReason = r => r === "used" ? "Ezt a kupont már felhasználták." : r === "expired" ? "Ez a kupon lejárt."
  : r === "email" ? "Ez a kupon csak azzal az e-mail címmel használható, amelyre kaptad." : "A kuponkód nem érvényes.";

/* rendelés feladásakor/teljesítésekor egyszer: új kupon a vásárlónak (ha be van kapcsolva) */
export async function issueLoyalty(DB, s, o) {
  const L = loyaltyOf(s);
  if (!DB || !L.percent || !o?.email) return null;
  const existing = await DB.prepare("SELECT * FROM coupons WHERE source_order = ?").bind(o.id).first().catch(() => null);
  if (existing) return { code: existing.code, percent: existing.percent, minOrder: existing.min_order, expiresAt: existing.expires_at, fresh: false };
  const expires = new Date(Date.now() + L.days * 86400000).toISOString();
  for (let i = 0; i < 5; i++) {
    const code = `HUSEG-${randCode()}`;
    try {
      await DB.prepare("INSERT INTO coupons (code, email, percent, min_order, created_at, expires_at, source_order) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(code, lower(o.email), L.percent, L.minOrder, nowIso(), expires, o.id).run();
      return { code, percent: L.percent, minOrder: L.minOrder, expiresAt: expires, fresh: true };
    } catch (e) { if (!/UNIQUE|constraint/i.test(String(e?.message || e))) return null; }
  }
  return null;
}

/* ---------- napi csomaghúzás ---------- */
async function ipKey(request, day) { return (await sha256Hex(`nsc-pack|${clientIp(request)}|${day}`)).slice(0, 32); }

export function drawThree(products, sold = {}) {
  const pool = (products || []).filter(p => !p.hidden && availabilityOf(p) !== "coming_soon" && int(p.price) > 0
    && int(p.stock) - int(sold[p.id]) > 0 && Array.isArray(p.images) && p.images.some(Boolean));
  if (pool.length < 3) return [];
  const rnd = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; };
  const flags = p => (Array.isArray(p.flags) ? p.flags : []);
  const three = pool.map(p => ({ p, w: rnd() * (flags(p).includes("rare") ? 1.7 : flags(p).includes("new") ? 1.3 : 1) }))
    .sort((a, b) => b.w - a.w).slice(0, 3).map(x => x.p);
  const best = three.reduce((m, p) => (int(p.price) > int(m.price) ? p : m), three[0]);
  const rest = three.filter(p => p !== best);
  return [rest[0], best, rest[1]].map(p => Number(p.id));
}

/* a nap első húzása kedvezményes: egy IP-hez naponta egy tárolt (beváltható) húzás tartozik */
export async function createDraw(DB, request, ids) {
  if (!DB || ids.length !== 3) return { token: "", eligible: false };
  const day = budapestDay();
  const ip = await ipKey(request, day);
  const token = `${randCode(10)}${randCode(10)}`;
  const r = await DB.prepare("INSERT OR IGNORE INTO pack_draws (id, ip, day, ids, created_at) VALUES (?, ?, ?, ?, ?)").bind(token, ip, day, ids.join(","), nowIso()).run().catch(() => null);
  return r?.meta?.changes ? { token, eligible: true } : { token: "", eligible: false };
}

export async function validDraw(DB, token, ids) {
  const t = String(token || "").replace(/[^A-Z0-9]/g, "").slice(0, 40);
  if (!DB || !t || ids.length !== 3) return false;
  const row = await DB.prepare("SELECT * FROM pack_draws WHERE id = ?").bind(t).first().catch(() => null);
  if (!row || row.used_order) return false;
  if (Date.now() - Date.parse(row.created_at) > 36 * 3600 * 1000) return false;
  const want = String(row.ids).split(",").map(Number).sort().join(",");
  return want === [...ids].map(Number).sort().join(",");
}

/* ---------- rendeléskor: kupon és húzás lefoglalása, majd véglegesítés vagy elengedés ---------- */
export async function prepareExtras(DB, body) {
  const extra = {};
  const code = String(body?.coupon || "").trim().toUpperCase();
  if (LOYALTY_RE.test(code)) {
    const pc = await findPersonalCoupon(DB, code, body?.customer?.email || "");
    if (!pc) return { error: "A hűségkupon most nem ellenőrizhető. Próbáld újra, vagy távolítsd el." };
    if (!pc.ok) return { error: couponReason(pc.reason) };
    extra.personal = pc;
  }
  const pack = [...new Set((Array.isArray(body?.pack) ? body.pack : []).map(Number).filter(n => n > 0))];
  extra.packOk = pack.length === 3 && await validDraw(DB, body?.packToken, pack);
  return extra;
}

export async function claimExtras(DB, priced, body) {
  const tag = `pending:${randCode(8)}`;
  const done = { tag, coupon: false, pack: false };
  if (priced.couponPersonal) {
    const r = await DB.prepare("UPDATE coupons SET used_order = ?, used_at = ? WHERE code = ? AND used_order IS NULL").bind(tag, nowIso(), priced.coupon).run();
    if (!r?.meta?.changes) return { error: "Ezt a hűségkupont közben már felhasználták." };
    done.coupon = true;
  }
  if (priced.packDiscount > 0) {
    const t = String(body?.packToken || "").replace(/[^A-Z0-9]/g, "");
    const r = await DB.prepare("UPDATE pack_draws SET used_order = ? WHERE id = ? AND used_order IS NULL").bind(tag, t).run();
    if (r?.meta?.changes) done.pack = true;
    else { await releaseTag(DB, tag); return { error: "Ezt a csomaghúzást már beváltották. Frissítsd a kosarat.", packGone: true }; }
  }
  return done;
}
export async function finalizeExtras(DB, claim, orderId) {
  if (!claim?.tag || (!claim.coupon && !claim.pack)) return;
  await DB.batch([
    DB.prepare("UPDATE coupons SET used_order = ? WHERE used_order = ?").bind(orderId, claim.tag),
    DB.prepare("UPDATE pack_draws SET used_order = ? WHERE used_order = ?").bind(orderId, claim.tag)
  ]);
}
export async function releaseTag(DB, tag) {
  if (!DB || !tag) return;
  try {
    await DB.batch([
      DB.prepare("UPDATE coupons SET used_order = NULL, used_at = NULL WHERE used_order = ?").bind(tag),
      DB.prepare("UPDATE pack_draws SET used_order = NULL WHERE used_order = ?").bind(tag)
    ]);
  } catch {}
}
