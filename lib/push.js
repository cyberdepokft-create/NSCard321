/* Push értesítések (Web Push, VAPID + RFC 8291 aes128gcm titkosítás) – külső szolgáltató nélkül.
 * A VAPID kulcspárt az első használatkor a szerver hozza létre és az adatbázisban tárolja (a privát kulcs nem kerül ki).
 * Vásárlók: új szett / beérkezés / akció értesítés (iPhone-on a főképernyőre tett boltból is).
 * Admin: azonnali értesítés új rendelésről a saját eszközeire. */
import { nowIso, int, clean } from "./core.js";
import { metaGet, metaSet } from "./backup.js";

const enc = new TextEncoder();
export const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/* ---------- VAPID kulcsok ---------- */
let cached = null;
export async function vapidKeys(DB, env) {
  if (cached) return cached;
  let jwk = null;
  if (env?.VAPID_PRIVATE_JWK) { try { jwk = JSON.parse(env.VAPID_PRIVATE_JWK); } catch {} }
  if (!jwk && DB) { const raw = await metaGet(DB, "push:vapid"); if (raw) { try { jwk = JSON.parse(raw); } catch {} } }
  if (!jwk) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    /* egyszerre futó kéréseknél az első nyer, a többi azt olvassa vissza */
    if (DB) {
      await DB.prepare("INSERT OR IGNORE INTO meta (k, v, at) VALUES ('push:vapid', ?, ?)").bind(JSON.stringify(jwk), nowIso()).run();
      jwk = JSON.parse(await metaGet(DB, "push:vapid"));
    }
  }
  const privateKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const publicRaw = concat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y));
  cached = { privateKey, publicKey: b64u(publicRaw) };
  return cached;
}
export const resetVapidCache = () => { cached = null; };

async function vapidHeader(endpoint, keys, subject) {
  const aud = new URL(endpoint).origin;
  const header = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${keys.publicKey}`;
}

/* ---------- RFC 8291 titkosítás ---------- */
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}
export async function encryptPayload(payload, p256dh, auth) {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  const ua = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: ua }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plain = concat(typeof payload === "string" ? enc.encode(payload) : payload, new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, plain));
  const head = new Uint8Array(21);
  head.set(salt, 0);
  new DataView(head.buffer).setUint32(16, 4096);
  head[20] = asPublic.length;
  return concat(head, asPublic, cipher);
}

/* egy értesítés egy feliratkozónak; 404/410 = a feliratkozás megszűnt */
export async function sendPush(keys, sub, message, { subject = "mailto:info@nscard.hu", ttl = 86400, urgency = "normal", fetchFn = fetch } = {}) {
  const body = await encryptPayload(JSON.stringify(message), sub.p256dh, sub.auth);
  const res = await fetchFn(sub.endpoint, {
    method: "POST",
    headers: { Authorization: await vapidHeader(sub.endpoint, keys, subject), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(ttl), Urgency: urgency },
    body
  });
  return { ok: res.status >= 200 && res.status < 300, status: res.status, gone: res.status === 404 || res.status === 410 };
}

/* ---------- feliratkozások ---------- */
const validEndpoint = u => { try { const x = new URL(u); return x.protocol === "https:" && u.length < 1000; } catch { return false; } };
export async function subscribe(DB, sub, { topics = ["drops"], admin = false, label = "" } = {}) {
  const endpoint = String(sub?.endpoint || "");
  const p256dh = String(sub?.keys?.p256dh || "");
  const auth = String(sub?.keys?.auth || "");
  if (!validEndpoint(endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return { ok: false, error: "Hibás feliratkozás." };
  /* ugyanaz az eszköz lehet vásárlói és admin feliratkozás is: a másik fél témái megmaradnak */
  const cur = await DB.prepare("SELECT topics, admin FROM push_subs WHERE endpoint = ?").bind(endpoint).first();
  const old = String(cur?.topics || "").split(",").filter(Boolean);
  const t = new Set((Array.isArray(topics) ? topics : []).filter(x => ["drops", "sales", "orders"].includes(x)));
  if (admin) old.filter(x => x !== "orders").forEach(x => t.add(x));
  else if (cur?.admin && old.includes("orders")) t.add("orders");
  await DB.prepare(`INSERT INTO push_subs (endpoint, p256dh, auth, topics, admin, label, created_at, fails) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, topics = excluded.topics, admin = MAX(push_subs.admin, excluded.admin), label = COALESCE(NULLIF(excluded.label, ''), push_subs.label), fails = 0`)
    .bind(endpoint, p256dh, auth, [...t].join(","), admin ? 1 : 0, clean(label, 80), nowIso()).run();
  return { ok: true, topics: [...t].filter(x => x !== "orders") };
}
/* scope: "customer" – a vásárlói témák törlése (admin eszközön az új rendelés értesítés marad); "admin" – fordítva */
export async function unsubscribe(DB, endpoint, { scope = "customer" } = {}) {
  const e = String(endpoint || "");
  const row = await DB.prepare("SELECT topics, admin FROM push_subs WHERE endpoint = ?").bind(e).first();
  if (!row) return;
  const rest = String(row.topics || "").split(",").filter(t => t && (scope === "admin" ? t !== "orders" : t === "orders"));
  if (rest.length) await DB.prepare("UPDATE push_subs SET topics = ?, admin = ? WHERE endpoint = ?").bind(rest.join(","), scope === "admin" ? 0 : row.admin, e).run();
  else await DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(e).run();
}

async function deliver(DB, env, s, subs, message, opts = {}) {
  if (!subs.length) return { sent: 0, gone: 0, failed: 0 };
  const keys = await vapidKeys(DB, env);
  const subject = `mailto:${s?.email || env?.SMTP_USER || "info@nscard.hu"}`;
  const results = await Promise.all(subs.map(sub => sendPush(keys, sub, message, { subject, ...opts }).catch(() => ({ ok: false, status: 0 }))));
  const stmts = [];
  results.forEach((r, i) => {
    const e = subs[i].endpoint;
    if (r.ok) stmts.push(DB.prepare("UPDATE push_subs SET ok_at = ?, fails = 0 WHERE endpoint = ?").bind(nowIso(), e));
    else if (r.gone) stmts.push(DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(e));
    else stmts.push(DB.prepare("UPDATE push_subs SET fails = fails + 1 WHERE endpoint = ?").bind(e));
  });
  if (stmts.length) await DB.batch(stmts);
  await DB.prepare("DELETE FROM push_subs WHERE fails >= 8").run().catch(() => {});
  return { sent: results.filter(r => r.ok).length, gone: results.filter(r => r.gone).length, failed: results.filter(r => !r.ok && !r.gone).length };
}

export function cleanMessage(m, base) {
  const url = String(m?.url || "/");
  const safeUrl = url.startsWith("/") && !url.startsWith("//") ? url : (() => { try { const u = new URL(url); return u.origin === base ? u.pathname + u.search : "/"; } catch { return "/"; } })();
  const img = String(m?.image || "");
  return {
    title: clean(m?.title, 80) || "NS Card",
    body: clean(m?.body, 220),
    url: safeUrl,
    image: /^https:\/\//.test(img) ? img.slice(0, 500) : img.startsWith("/") ? `${base}${img}`.slice(0, 500) : "",
    tag: clean(m?.tag, 40) || undefined
  };
}

/* kampány: részletekben (kérésenként legfeljebb 40 eszköz), aki megkapta, annak nem megy újra */
export const PUSH_BATCH = 40;
export async function sendCampaign(DB, env, s, { campaign, message, topic = "drops", test = false }) {
  if (test) {
    const { results } = await DB.prepare("SELECT * FROM push_subs WHERE admin = 1 LIMIT 10").all();
    if (!results?.length) return { error: "Ezen az eszközön (vagy más admin eszközön) előbb kapcsold be az értesítéseket." };
    return { ...(await deliver(DB, env, s, results, message)), test: true };
  }
  const { results } = await DB.prepare(`SELECT p.* FROM push_subs p WHERE (',' || COALESCE(p.topics, '') || ',') LIKE ? AND NOT EXISTS (SELECT 1 FROM push_sends x WHERE x.campaign = ? AND x.endpoint = p.endpoint) LIMIT ?`)
    .bind(`%,${topic},%`, campaign, PUSH_BATCH + 1).all();
  const batch = (results || []).slice(0, PUSH_BATCH);
  const r = await deliver(DB, env, s, batch, message, { ttl: 3 * 86400 });
  if (batch.length) await DB.batch(batch.map(b => DB.prepare("INSERT OR IGNORE INTO push_sends (campaign, endpoint, sent_at) VALUES (?, ?, ?)").bind(campaign, b.endpoint, nowIso())));
  return { ...r, left: Math.max(0, (results || []).length - batch.length), done: (results || []).length <= PUSH_BATCH };
}

/* új rendelés → az admin eszközeire (csendben, ha nincs ilyen) */
export async function notifyAdmins(DB, env, s, o, base) {
  try {
    const { results } = await DB.prepare("SELECT * FROM push_subs WHERE admin = 1 AND (',' || COALESCE(topics, '') || ',') LIKE '%,orders,%' LIMIT 10").all();
    if (!results?.length) return;
    const d = o.data || {};
    const items = (d.lines || []).reduce((a, l) => a + (Number(l.qty) || 0), 0);
    await deliver(DB, env, s, results, cleanMessage({
      title: `Új rendelés: ${Math.round(Number(d.total) || 0).toLocaleString("hu-HU")} Ft`,
      body: `${o.name || d.customer?.name || ""} · ${items} db · ${d.payLabel || ""}${o.paid ? " · fizetve" : ""}`.trim(),
      url: "/admin#rendelesek", tag: `order-${o.id}`
    }, base), { urgency: "high", ttl: 3600 });
  } catch {}
}

export async function pushStats(DB) {
  const r = await DB.prepare(`SELECT COUNT(*) AS all_n, SUM(admin) AS admins, SUM(CASE WHEN (',' || COALESCE(topics,'') || ',') LIKE '%,drops,%' THEN 1 ELSE 0 END) AS drops,
    SUM(CASE WHEN (',' || COALESCE(topics,'') || ',') LIKE '%,sales,%' THEN 1 ELSE 0 END) AS sales FROM push_subs`).first();
  return { total: int(r?.all_n), admins: int(r?.admins), drops: int(r?.drops), sales: int(r?.sales) };
}
