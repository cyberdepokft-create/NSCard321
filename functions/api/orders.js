/* POST /api/orders – rendelés leadása átutalással vagy utánvéttel.
 * A szerver a publikált katalógusból számol árat, ellenőrzi és lefoglalja a készletet, majd e-mailt küld.
 * Adatbázis nélkül 503-at ad: ilyenkor a bolt a régi, levelezős rendelésre vált. */
import { json, readJson, loadCatalog, clientIp, originOf } from "../../lib/core.js";
import { getDb, rateLimit } from "../../lib/db.js";
import { priceOrder, sanitizeCustomer, validateCustomer, insertOrder, availableMap } from "../../lib/orders.js";
import { sendOrderMails } from "../../lib/flow.js";
import { prepareExtras, claimExtras, finalizeExtras, releaseTag } from "../../lib/extras.js";
import { mailReady } from "../../lib/mail.js";
import { pointsForCheckout, claimPoints, finalizePoints, refundClaim, ensureCustomer, sessionEmail, saveProfile, profileFromOrderCustomer } from "../../lib/account.js";
import { markOrdered } from "../../lib/carts.js";
import { notifyAdmins } from "../../lib/push.js";

export async function onRequestPost({ request, env }) {
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ error: "Az online rendelés még nincs bekapcsolva.", fallback: true }, 503);
  const body = await readJson(request);
  if (!body) return json({ error: "Hibás kérés." }, 400);
  if (body.website) return json({ ok: true, id: "NSC-0" });
  if (!(await rateLimit(DB, `order:${clientIp(request)}`, 8, 600))) return json({ error: "Túl sok rendelés rövid idő alatt. Próbáld újra néhány perc múlva." }, 429);
  if (body.pay === "card") return json({ error: "A kártyás fizetés a /api/create-checkout-session címen indul." }, 400);

  const catalog = await loadCatalog(request, env, { fresh: true });
  const s = catalog.settings || {};
  const sold = await availableMap(DB, catalog);
  const extra = await prepareExtras(DB, body);
  if (extra.error) return json({ error: extra.error, coupon: true }, 409);
  const pts = await pointsForCheckout(DB, request, body, s);
  if (pts?.error) return json({ error: pts.error, points: true }, 409);
  if (pts) extra.points = pts;
  const priced = priceOrder(catalog, body, sold, extra);
  if (!priced.ok) return json({ error: priced.error, productId: priced.productId, left: priced.left }, priced.status);
  const customer = sanitizeCustomer(body.customer, priced.method);
  const bad = validateCustomer(customer, priced.method);
  if (bad) return json({ error: bad }, 400);

  const claim = await claimExtras(DB, priced, body);
  if (claim.error) return json({ error: claim.error, packGone: !!claim.packGone, coupon: !claim.packGone }, 409);
  const pclaim = await claimPoints(DB, priced);
  if (!pclaim.ok) { await releaseTag(DB, claim.tag); return json({ error: pclaim.error, points: true }, 409); }
  let o;
  try { o = await insertOrder(DB, priced, customer, { status: "new" }); }
  catch (e) { await releaseTag(DB, claim.tag); await refundClaim(DB, priced); throw e; }
  await finalizeExtras(DB, claim, o.id);
  await finalizePoints(DB, priced, o.id);
  await afterOrder(DB, request, env, s, o, customer, priced);
  const full = { id: o.id, createdAt: o.createdAt, status: o.status, paid: false, email: customer.email, data: o.data };
  try { await sendOrderMails(DB, env, s, originOf(request), full); } catch {}
  return json({
    ok: true, id: o.id, total: priced.total, pay: priced.pay, method: priced.method, preorder: priced.preorder,
    emailed: !!full.data.emailed?.customer, mail: mailReady(env), bankDetails: priced.pay === "transfer" ? String(s.bankDetails || "") : "",
    token: o.data.token, gift: priced.gift, packDiscount: priced.packDiscount, bulkDiscount: priced.bulkDiscount, pointsDiscount: priced.pointsDiscount || 0
  });
}

/* rendelés után: vásárló (pontokhoz) és mentett adatok, elhagyott kosár lezárása, értesítés az admin eszközeire */
export async function afterOrder(DB, request, env, s, o, customer, priced, { paid = true } = {}) {
  try {
    await ensureCustomer(DB, customer.email, { name: customer.name, phone: customer.phone });
    const logged = await sessionEmail(DB, request);
    if (logged && logged === String(customer.email).toLowerCase()) await saveProfile(DB, logged, { name: customer.name, phone: customer.phone, profile: profileFromOrderCustomer(customer, priced.method) });
    if (paid) await markOrdered(DB, customer.email, o.id);
    if (paid) await notifyAdmins(DB, env, s, { id: o.id, name: customer.name, email: customer.email, paid: false, data: o.data }, new URL(request.url).origin);
  } catch {}
}

export const onRequest = () => json({ error: "Csak POST kérés engedélyezett." }, 405);
