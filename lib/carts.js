/* Elhagyott kosár emlékeztető.
 * A pénztárban, amint a vásárló megadja az e-mail címét, a kosarát elmentjük (a pénztárban ezt jelezzük, egy kattintással kikapcsolható).
 * Ha a beállított idő (alapból 3 óra) alatt nem rendel, egyetlen emlékeztető levelet kap egy linkkel, ami visszatölti a kosarat,
 * igény szerint egy személyes, rövid lejáratú kuponnal. Külön időzítő nem kell: a bolt látogatói a háttérben, legfeljebb
 * 10 percenként indítják a kiküldést (mint a napi mentést). Rendelés után, leiratkozás után vagy 7 napnál régebbi kosárnál nincs levél. */
import { int, nowIso, clean, esc, fmtFt, absUrl, validEmail, randomToken, loadCatalog, originOf, availabilityOf } from "./core.js";
import { sendMany, mailReady, layout, btn } from "./mail.js";
import { randCode } from "./extras.js";
import { metaGet } from "./backup.js";

const lower = v => String(v || "").trim().toLowerCase();
export function cartSettings(s = {}) {
  return {
    on: s.cartReminder !== false,
    hours: Math.min(72, Math.max(1, Number(s.cartReminderHours) || 3)),
    percent: Math.min(30, Math.max(0, int(s.cartCouponPercent))),
    days: Math.min(14, Math.max(1, int(s.cartCouponDays) || 3))
  };
}

/* a pénztár menti (POST /api/cart) */
export async function saveCart(DB, catalog, { email, name, items, optout }) {
  const e = lower(email);
  if (!validEmail(e)) return { ok: false, error: "Hibás e-mail cím." };
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  const clean_ = (Array.isArray(items) ? items : []).slice(0, 50).map(x => ({ id: Number(x?.id), qty: Math.max(1, Math.min(99, int(x?.qty))) }))
    .filter(x => products.some(p => Number(p.id) === x.id && !p.hidden));
  const total = clean_.reduce((a, x) => a + x.qty * int(products.find(p => Number(p.id) === x.id)?.price), 0);
  const now = nowIso();
  const row = await DB.prepare("SELECT token, optout, reminded_at, ordered_at, items FROM carts WHERE email = ?").bind(e).first();
  if (optout) {
    if (row) await DB.prepare("UPDATE carts SET optout = 1, updated_at = ? WHERE email = ?").bind(now, e).run();
    else await DB.prepare("INSERT INTO carts (email, token, name, items, total, created_at, updated_at, optout) VALUES (?, ?, ?, '[]', 0, ?, ?, 1)").bind(e, randomToken(16), clean(name, 120), now, now).run();
    return { ok: true, optout: true };
  }
  if (!clean_.length) {
    if (row && !row.optout) await DB.prepare("UPDATE carts SET items = '[]', total = 0, updated_at = ? WHERE email = ?").bind(now, e).run();
    return { ok: true, empty: true };
  }
  if (!row) {
    await DB.prepare("INSERT INTO carts (email, token, name, items, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(e, randomToken(16), clean(name, 120), JSON.stringify(clean_), total, now, now).run();
    return { ok: true };
  }
  /* rendelés után új kosár: új kör (újra jöhet egy emlékeztető); egyébként csak frissítjük (emlékeztetőből egy kör alatt egy jár) */
  if (row.ordered_at) {
    await DB.prepare("UPDATE carts SET name = COALESCE(NULLIF(?, ''), name), items = ?, total = ?, created_at = ?, updated_at = ?, reminded_at = NULL, ordered_at = NULL, recovered_order = NULL, coupon = NULL WHERE email = ?")
      .bind(clean(name, 120), JSON.stringify(clean_), total, now, now, e).run();
  } else if (row.items !== JSON.stringify(clean_)) {
    await DB.prepare("UPDATE carts SET name = COALESCE(NULLIF(?, ''), name), items = ?, total = ?, updated_at = ? WHERE email = ?").bind(clean(name, 120), JSON.stringify(clean_), total, now, e).run();
  }
  return { ok: true, optout: !!row.optout };
}

/* rendeléskor: a kosár „lezárva” (ha emlékeztető után jött, visszahozott rendelésnek számít) */
export async function markOrdered(DB, email, orderId) {
  if (!DB || !email) return;
  await DB.prepare("UPDATE carts SET ordered_at = ?, recovered_order = CASE WHEN reminded_at IS NOT NULL THEN ? ELSE recovered_order END WHERE email = ? AND ordered_at IS NULL")
    .bind(nowIso(), orderId, lower(email)).run().catch(() => {});
}

export async function restoreCart(DB, token) {
  const t = String(token || "").replace(/[^a-f0-9]/g, "").slice(0, 64);
  if (!t) return null;
  const row = await DB.prepare("SELECT email, name, items, coupon FROM carts WHERE token = ?").bind(t).first();
  if (!row) return null;
  let items = [];
  try { items = JSON.parse(row.items || "[]"); } catch {}
  return { email: row.email, name: row.name || "", items, coupon: row.coupon || "" };
}
export async function optOutByToken(DB, token) {
  const t = String(token || "").replace(/[^a-f0-9]/g, "").slice(0, 64);
  if (!t) return false;
  const r = await DB.prepare("UPDATE carts SET optout = 1 WHERE token = ?").bind(t).run();
  return !!r?.meta?.changes;
}

/* ---------- levél ---------- */
export function cartReminderEmail(s, base, cart, lines, coupon) {
  const shop = esc(s.shopName || "NS Card");
  const first = esc(String(cart.name || "").trim().split(/\s+/).slice(-1)[0] || "");
  const restore = `${base}/checkout?kosar=${encodeURIComponent(cart.token)}`;
  const rows = lines.map(({ p, qty, img }) => `<tr>
<td style="padding:10px 12px 10px 0;border-bottom:1px solid #e6e9f0;width:56px">${img ? `<img src="${esc(img)}" alt="" width="56" height="56" style="width:56px;height:56px;object-fit:contain;border-radius:10px;background:#f6f8fc;border:1px solid #e6e9f0;display:block">` : ""}</td>
<td style="padding:10px 0;border-bottom:1px solid #e6e9f0;font-size:14px"><strong>${esc(p.name)}</strong><br><span style="color:#5b6477;font-size:13px">${qty} db × ${fmtFt(p.price)}${int(p.stock) > 0 && int(p.stock) <= 3 ? ` · <span style="color:#b7791f">már csak ${int(p.stock)} db</span>` : ""}</span></td>
<td align="right" style="padding:10px 0;border-bottom:1px solid #e6e9f0;font-size:14px;white-space:nowrap">${fmtFt(qty * p.price)}</td></tr>`).join("");
  const body = `<h1 style="font-size:24px;line-height:1.25;margin:0 0 10px;color:#0b1530">${first ? `${first}, ` : ""}a kosarad még vár rád</h1>
<p style="margin:0 0 12px">Úgy láttuk, nem fejezted be a rendelést. Félretettük a kosarad tartalmát – egy kattintással folytathatod ott, ahol abbahagytad.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 6px">${rows}</table>
${coupon ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0"><tr><td style="background:#f6f8fc;border:1px solid #e6e9f0;border-left:4px solid #1f9d55;border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.6">
<strong>Kis ajándék, ha most befejezed:</strong><br><span style="display:inline-block;margin:8px 0 4px;padding:6px 14px;border:2px dashed #0b1530;border-radius:10px;font-size:18px;font-weight:bold;letter-spacing:1.5px;font-family:Menlo,Consolas,monospace">${esc(coupon.code)}</span><br>
${coupon.percent}% kedvezmény a termékekre · érvényes ${esc(new Date(coupon.expiresAt).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", month: "long", day: "numeric" }))}-ig · ezzel az e-mail címmel, egyszer. A linkkel automatikusan bekerül a kosárba.</td></tr></table>` : ""}
${btn(restore, "Vissza a kosaramhoz")}
<p style="margin:0 0 12px;color:#5b6477;font-size:13px">A készlet nincs lefoglalva, a népszerű termékek gyorsan elfogyhatnak. Ha kérdésed van a termékekkel vagy a szállítással kapcsolatban, válaszolj erre a levélre.</p>
<p style="margin:0;color:#5b6477;font-size:12px">Ezt az egy emlékeztetőt azért kaptad, mert a(z) ${shop} pénztárában megadtad az e-mail címed. <a href="${esc(base)}/api/cart?leiratkozas=${encodeURIComponent(cart.token)}" style="color:#5b6477">Ne küldjetek több kosár emlékeztetőt</a>.</p>`;
  return {
    subject: coupon ? `A kosarad még vár – ${coupon.percent}% kedvezménnyel` : "A kosarad még vár rád",
    html: layout(s, base, { title: "A kosarad még vár", preheader: lines.map(l => l.p.name).join(", ").slice(0, 120), body }),
    headers: { "List-Unsubscribe": `<${base}/api/cart?leiratkozas=${encodeURIComponent(cart.token)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
  };
}

/* ---------- kiküldés ---------- */
export async function runCartReminders(DB, env, catalog, base, { limit = 10 } = {}) {
  const s = catalog?.settings || {};
  const C = cartSettings(s);
  if (!C.on || !mailReady(env)) return { sent: 0, skipped: !C.on ? "off" : "nomail" };
  const now = Date.now();
  const due = new Date(now - C.hours * 3600000).toISOString();
  const oldest = new Date(now - 7 * 86400000).toISOString();
  const { results } = await DB.prepare(`SELECT * FROM carts WHERE reminded_at IS NULL AND ordered_at IS NULL AND optout = 0 AND total > 0 AND updated_at < ? AND updated_at > ? ORDER BY updated_at LIMIT ?`).bind(due, oldest, limit).all();
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  const jobs = [];
  for (const c of results || []) {
    /* ha közben rendelt (bármilyen nem lemondott rendelés a kosár mentése után), nincs levél */
    const ord = await DB.prepare("SELECT id FROM orders WHERE email = ? AND created_at >= ? AND status NOT IN ('cancelled','pending_payment') ORDER BY created_at LIMIT 1").bind(c.email, c.created_at).first();
    if (ord) { await DB.prepare("UPDATE carts SET ordered_at = ? WHERE email = ?").bind(nowIso(), c.email).run(); continue; }
    let items = [];
    try { items = JSON.parse(c.items || "[]"); } catch {}
    const lines = items.map(x => ({ p: products.find(p => Number(p.id) === Number(x.id) && !p.hidden), qty: x.qty }))
      .filter(l => l.p && availabilityOf(l.p) !== "coming_soon" && (int(l.p.stock) > 0 || availabilityOf(l.p) === "preorder"))
      .map(l => ({ ...l, img: absUrl(Array.isArray(l.p.images) ? l.p.images[0] : "", base) }));
    /* minden elfogyott: nem küldünk, csak lezárjuk */
    if (!lines.length) { await DB.prepare("UPDATE carts SET reminded_at = ? WHERE email = ?").bind(nowIso(), c.email).run(); continue; }
    /* foglalás: két egyszerre futó kiküldés ne küldje kétszer */
    const claim = await DB.prepare("UPDATE carts SET reminded_at = ? WHERE email = ? AND reminded_at IS NULL").bind(nowIso(), c.email).run();
    if (!claim?.meta?.changes) continue;
    let coupon = null;
    if (C.percent > 0) {
      const expiresAt = new Date(now + C.days * 86400000).toISOString();
      for (let i = 0; i < 4 && !coupon; i++) {
        const code = `KOSAR-${randCode()}`;
        try {
          await DB.prepare("INSERT INTO coupons (code, email, percent, min_order, created_at, expires_at, source_order) VALUES (?, ?, ?, 0, ?, ?, ?)").bind(code, c.email, C.percent, nowIso(), expiresAt, `kosar:${c.token.slice(0, 12)}`).run();
          coupon = { code, percent: C.percent, expiresAt };
          await DB.prepare("UPDATE carts SET coupon = ? WHERE email = ?").bind(code, c.email).run();
        } catch {}
      }
    }
    jobs.push({ c, msg: { to: c.email, ...cartReminderEmail(s, base, c, lines, coupon) } });
  }
  if (!jobs.length) return { sent: 0 };
  const r = await sendMany(env, s, jobs.map(j => j.msg));
  /* ami nem ment ki, az a következő körben újra próbálkozhat */
  const failed = jobs.filter((j, i) => !r.results[i]?.ok);
  if (failed.length) await DB.batch(failed.map(j => DB.prepare("UPDATE carts SET reminded_at = NULL WHERE email = ?").bind(j.c.email)));
  return { sent: r.sent, failed: failed.length, error: r.error || "" };
}

/* a bolt látogatói indítják a háttérben, legfeljebb 10 percenként */
export function scheduleCartReminders(ctx, DB, env, request) {
  if (!DB || !mailReady(env) || typeof ctx?.waitUntil !== "function") return;
  ctx.waitUntil((async () => {
    const last = Number(await metaGet(DB, "carts:sweep")) || 0;
    if (Date.now() - last < 10 * 60000) return;
    const r = await DB.prepare("INSERT INTO meta (k, v, at) VALUES ('carts:sweep', ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, at = excluded.at WHERE CAST(meta.v AS INTEGER) < ?")
      .bind(String(Date.now()), nowIso(), Date.now() - 10 * 60000).run();
    if (!r?.meta?.changes) return;
    const due = await DB.prepare("SELECT COUNT(*) AS n FROM carts WHERE reminded_at IS NULL AND ordered_at IS NULL AND optout = 0 AND total > 0 AND updated_at < ?").bind(new Date(Date.now() - 3600000).toISOString()).first();
    if (!Number(due?.n)) return;
    const cat = await loadCatalog(request, env);
    await runCartReminders(DB, env, cat, originOf(request));
  })().catch(() => {}));
}

export async function cartStats(DB) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const r = await DB.prepare(`SELECT COUNT(*) AS saved, SUM(reminded_at IS NOT NULL) AS reminded, SUM(recovered_order IS NOT NULL) AS recovered, SUM(optout) AS optout,
    SUM(CASE WHEN ordered_at IS NULL AND reminded_at IS NULL AND optout = 0 AND total > 0 THEN 1 ELSE 0 END) AS waiting FROM carts WHERE created_at > ?`).bind(since).first();
  const rev = await DB.prepare(`SELECT COALESCE(SUM(o.total), 0) AS sum FROM carts c JOIN orders o ON o.id = c.recovered_order WHERE c.created_at > ? AND o.status NOT IN ('cancelled','pending_payment')`).bind(since).first();
  const { results } = await DB.prepare("SELECT email, name, total, items, updated_at, reminded_at, ordered_at, recovered_order, optout, coupon FROM carts WHERE total > 0 ORDER BY updated_at DESC LIMIT 30").all();
  return {
    saved: Number(r?.saved) || 0, reminded: Number(r?.reminded) || 0, recovered: Number(r?.recovered) || 0, optout: Number(r?.optout) || 0, waiting: Number(r?.waiting) || 0, recoveredRevenue: Number(rev?.sum) || 0,
    recent: (results || []).map(x => { let items = []; try { items = JSON.parse(x.items || "[]"); } catch {} return { email: x.email, name: x.name || "", total: x.total, items, updatedAt: x.updated_at, remindedAt: x.reminded_at || "", orderedAt: x.ordered_at || "", recovered: x.recovered_order || "", optout: !!x.optout, coupon: x.coupon || "" }; })
  };
}
