/* /api/account/* – vásárlói fiók (jelszó nélkül).
 * POST login {email}            belépő link + 6 jegyű kód e-mailben
 * POST verify {token} | {email, code}   belépés → munkamenet süti
 * GET  (üres)                   adatok: profil, pontok, pontmozgások, rendelések
 * PUT  {name, phone, profile}   adatok mentése
 * POST logout                   kilépés
 * DELETE                        fiók törlése (a rendelések a számviteli kötelezettség miatt megmaradnak) */
import { json, readJson, loadCatalog, clientIp, originOf, validEmail, nowIso } from "../../../lib/core.js";
import { getDb, rateLimit } from "../../../lib/db.js";
import { rowToOrder, publicOrder, trackLink } from "../../../lib/orders.js";
import { sendMail, mailReady, loginEmail } from "../../../lib/mail.js";
import {
  sessionEmail, createSession, endSession, createLogin, verifyLogin, sessionCookie, clearCookie,
  ensureCustomer, getCustomer, saveProfile, ledger, pointsOf, addPoints
} from "../../../lib/account.js";

const lower = v => String(v || "").trim().toLowerCase();
/* a sütis kéréseknél csak a saját oldalunkról érkező írást fogadjuk el */
const sameOrigin = request => { const o = request.headers.get("Origin"); return !o || o === new URL(request.url).origin; };

async function accountData(DB, request, env, email) {
  const c = await getCustomer(DB, email) || { email, name: "", phone: "", profile: {}, points: 0 };
  const { results } = await DB.prepare("SELECT * FROM orders WHERE email = ? AND status != 'pending_payment' ORDER BY created_at DESC LIMIT 50").bind(email).all();
  const base = originOf(request);
  const orders = (results || []).map(rowToOrder).map(o => ({ ...publicOrder(o, base), track: trackLink("", o), points: o.data?.points?.earned || 0, pointsUsed: o.data?.pointsUsed || 0 }));
  const cat = await loadCatalog(request, env).catch(() => ({ settings: {} }));
  const P = pointsOf(cat.settings || {});
  return { ok: true, email: c.email, name: c.name, phone: c.phone, profile: c.profile, points: c.points, createdAt: c.createdAt || "", ledger: await ledger(DB, email), orders,
    rules: { on: P.on, rate: P.rate, minRedeem: P.minRedeem, maxPercent: P.maxPercent } };
}

export async function onRequest({ request, env, params }) {
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ error: "A vásárlói fiók még nincs bekapcsolva." }, 503);
  const method = request.method;
  const action = [].concat(params.path || [])[0] || "";
  if (method !== "GET" && !sameOrigin(request)) return json({ error: "Nem engedélyezett kérés." }, 403);

  if (action === "login" && method === "POST") {
    const b = await readJson(request, 2000) || {};
    const email = lower(b.email);
    if (!validEmail(email)) return json({ error: "Adj meg érvényes e-mail címet." }, 400);
    if (!(await rateLimit(DB, `login-ip:${clientIp(request)}`, 8, 900)) || !(await rateLimit(DB, `login:${email}`, 4, 900))) return json({ error: "Túl sok belépési kérés. Próbáld újra 15 perc múlva." }, 429);
    if (!mailReady(env)) return json({ error: "A belépő levél most nem küldhető el. Próbáld később." }, 503);
    const cat = await loadCatalog(request, env).catch(() => ({ settings: {} }));
    const l = await createLogin(DB, email);
    const base = originOf(request);
    const back = /^\/[\w\-/?=&.]*$/.test(String(b.back || "")) && !String(b.back).startsWith("//") ? String(b.back) : "";
    const r = await sendMail(env, cat.settings || {}, { to: email, ...loginEmail(cat.settings || {}, base, { link: `${base}/fiok?belep=${l.token}${back ? `&vissza=${encodeURIComponent(back)}` : ""}`, code: l.code, minutes: l.expiresMin }) });
    if (!r.ok) return json({ error: "A belépő levél nem ment ki. Próbáld újra." }, 502);
    return json({ ok: true, minutes: l.expiresMin });
  }

  if (action === "verify" && method === "POST") {
    const b = await readJson(request, 2000) || {};
    if (!(await rateLimit(DB, `verify:${clientIp(request)}`, 20, 900))) return json({ error: "Túl sok próbálkozás. Próbáld újra később." }, 429);
    const v = await verifyLogin(DB, { token: b.token, email: b.email, code: b.code });
    if (!v.ok) return json({ error: v.error }, 400);
    await ensureCustomer(DB, v.email);
    const first = !(await getCustomer(DB, v.email))?.lastLogin;
    await DB.prepare("UPDATE customers SET last_login = ? WHERE email = ?").bind(nowIso(), v.email).run();
    const cat = await loadCatalog(request, env).catch(() => ({ settings: {} }));
    const P = pointsOf(cat.settings || {});
    if (first && P.on && P.welcome > 0) await addPoints(DB, v.email, P.welcome, "Üdvözlő ajándék").catch(() => {});
    const sid = await createSession(DB, v.email);
    return json(await accountData(DB, request, env, v.email), 200, { "Set-Cookie": sessionCookie(sid) });
  }

  if (action === "logout" && method === "POST") {
    await endSession(DB, request);
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  }

  const email = await sessionEmail(DB, request);
  if (!email) return json({ error: "Nem vagy belépve.", login: true }, 401);

  if (!action && method === "GET") return json(await accountData(DB, request, env, email));

  if (!action && method === "PUT") {
    const b = await readJson(request, 6000) || {};
    await saveProfile(DB, email, { name: b.name, phone: b.phone, profile: b.profile });
    return json(await accountData(DB, request, env, email));
  }

  if (!action && method === "DELETE") {
    await DB.batch([
      DB.prepare("DELETE FROM sessions WHERE email = ?").bind(email),
      DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email),
      DB.prepare("DELETE FROM points_ledger WHERE email = ?").bind(email),
      DB.prepare("DELETE FROM customers WHERE email = ?").bind(email),
      DB.prepare("DELETE FROM carts WHERE email = ?").bind(email)
    ]);
    return json({ ok: true, deleted: true }, 200, { "Set-Cookie": clearCookie() });
  }

  return json({ error: "Ismeretlen kérés." }, 404);
}
