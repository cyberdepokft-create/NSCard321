/* GET /api/coupon?code=HUSEG-XXXXXX&email=… – személyes hűségkupon ellenőrzése a pénztárban. */
import { json, clientIp } from "../../lib/core.js";
import { getDb, rateLimit } from "../../lib/db.js";
import { findPersonalCoupon, couponReason, LOYALTY_RE } from "../../lib/extras.js";

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const code = String(u.searchParams.get("code") || "").trim().toUpperCase();
  const email = String(u.searchParams.get("email") || "").trim();
  if (!LOYALTY_RE.test(code)) return json({ ok: false, error: "A kuponkód nem érvényes." });
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ ok: false, error: "A hűségkupon most nem ellenőrizhető." });
  if (!(await rateLimit(DB, `coupon:${clientIp(request)}`, 20, 600))) return json({ ok: false, error: "Túl sok próbálkozás. Próbáld újra néhány perc múlva." }, 429);
  const c = await findPersonalCoupon(DB, code, email);
  if (!c?.ok) return json({ ok: false, reason: c?.reason || "invalid", error: couponReason(c?.reason) });
  return json({ ok: true, code: c.code, type: "percent", value: c.value, minOrder: c.minOrder, expiresAt: c.expiresAt }, 200, { "Cache-Control": "no-store" });
}
