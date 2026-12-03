/* Riasztás a boltnak e-mailben, ha egy automatikus lépés elakadt (számla, fizetés lemondott rendelésre,
 * eltérő összeg, Stripe webhook hiba). Ugyanarról a hibáról 6 óránként legfeljebb egy levél megy. */
import { esc, fmtFt, SITE } from "./core.js";
import { rateLimit } from "./db.js";
import { sendMail, mailReady, shopEmail, layout } from "./mail.js";

export async function alertAdmin(DB, env, s, { key = "", subject, lines = [], order = null, base = SITE } = {}) {
  try {
    const to = shopEmail(env, s);
    if (!to || !mailReady(env) || !subject) return false;
    if (DB && key && !(await rateLimit(DB, `alert:${key}`, 1, 6 * 3600))) return false;
    const d = order?.data || {};
    const body = `<h1 style="font-size:22px;line-height:1.25;margin:0 0 12px;color:#0b1530">⚠️ ${esc(subject)}</h1>
${lines.filter(Boolean).map(l => `<p style="margin:0 0 12px">${esc(l)}</p>`).join("")}
${order ? `<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:8px 0 14px">
<tr><td style="padding:3px 12px 3px 0;color:#5b6477">Rendelés</td><td><strong>${esc(order.id)}</strong></td></tr>
<tr><td style="padding:3px 12px 3px 0;color:#5b6477">Vásárló</td><td>${esc(order.name || "")} · ${esc(order.email || "")}</td></tr>
<tr><td style="padding:3px 12px 3px 0;color:#5b6477">Végösszeg</td><td>${fmtFt(d.total || 0)} · ${esc(d.payLabel || "")}</td></tr></table>` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0"><tr><td style="border-radius:999px;background:#ffcb3d"><a href="${esc(base)}/admin#rendelesek" style="display:inline-block;padding:12px 22px;font-weight:bold;color:#0b1530;text-decoration:none">Megnyitás az adminban</a></td></tr></table>
<p style="margin:0;color:#5b6477;font-size:13px">Ezt a levelet a webshop automatikusan küldte, mert valami a megszokottól eltérően alakult.</p>`;
    const r = await sendMail(env, s, { to, subject: `⚠️ ${subject}`, html: layout(s, base, { title: subject, preheader: lines[0] || subject, body }) });
    return !!r.ok;
  } catch { return false; }
}
