/* Napi biztonsági mentés: a rendelések, vásárlói üzenetek, vélemények, feliratkozók, értesítők és hűségkuponok
 * JSON fájlban, e-mail mellékletként a bolt címére. Külön időzítő nem kell: a nap első látogatója (02:00 után,
 * budapesti idő) a háttérben elindítja, és naponta csak egyszer fut le. Ha aznap semmi nem változott, nem küld levelet. */
import { nowIso, fmtFt, esc, SITE, loadCatalog, originOf } from "./core.js";
import { sendMail, mailReady, shopEmail, layout } from "./mail.js";

const TABLES = [
  ["orders", "SELECT * FROM orders ORDER BY created_at"],
  ["order_items", "SELECT * FROM order_items ORDER BY created_at"],
  ["messages", "SELECT * FROM messages ORDER BY created_at"],
  ["reviews", "SELECT * FROM reviews ORDER BY created_at"],
  ["subscribers", "SELECT * FROM subscribers ORDER BY created_at"],
  ["stock_alerts", "SELECT * FROM stock_alerts ORDER BY created_at"],
  ["coupons", "SELECT * FROM coupons ORDER BY created_at"]
];

export const budapestNow = (d = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
};

export async function metaGet(DB, k) {
  try { return (await DB.prepare("SELECT v FROM meta WHERE k = ?").bind(k).first())?.v ?? null; } catch { return null; }
}
export async function metaSet(DB, k, v) {
  await DB.prepare("INSERT OR REPLACE INTO meta (k, v, at) VALUES (?, ?, ?)").bind(k, String(v), nowIso()).run();
}

export async function exportAll(DB) {
  const out = { kind: "nscard-backup", version: 1, createdAt: nowIso(), tables: {} };
  for (const [name, sql] of TABLES) {
    try {
      const { results } = await DB.prepare(sql).all();
      out.tables[name] = (results || []).map(r => (name === "orders" && typeof r.data === "string" ? { ...r, data: safeParse(r.data) } : r));
    } catch { out.tables[name] = []; }
  }
  return out;
}
const safeParse = t => { try { return JSON.parse(t); } catch { return t; } };

/* ujjlenyomat: ha nem változott semmi a legutóbbi mentés óta, nem küldünk új levelet */
async function fingerprint(DB) {
  const q = async sql => { try { return Object.values(await DB.prepare(sql).first() || {}).join("|"); } catch { return ""; } };
  return [
    await q("SELECT COUNT(*), MAX(COALESCE(updated_at, created_at)) FROM orders"),
    await q("SELECT COUNT(*), MAX(created_at) FROM messages"),
    await q("SELECT COUNT(*), MAX(created_at), SUM(status = 'approved') FROM reviews"),
    await q("SELECT COUNT(*), SUM(confirmed), SUM(unsubscribed) FROM subscribers"),
    await q("SELECT COUNT(*), SUM(notified_at IS NOT NULL) FROM stock_alerts"),
    await q("SELECT COUNT(*), SUM(used_order IS NOT NULL) FROM coupons")
  ].join("/");
}

export function backupMessage(s, base, data, day) {
  const t = data.tables;
  const orders = t.orders || [];
  const open = orders.filter(o => !["done", "cancelled"].includes(o.status)).length;
  const revenue = orders.filter(o => o.paid).reduce((a, o) => a + (Number(o.total) || 0), 0);
  const rows = [["Rendelés", `${orders.length} db (folyamatban: ${open})`], ["Fizetett forgalom összesen", fmtFt(revenue)], ["Vásárlói üzenet", `${(t.messages || []).length} db`], ["Vélemény", `${(t.reviews || []).length} db`], ["Hírlevél feliratkozó", `${(t.subscribers || []).length} db`], ["Hűségkupon", `${(t.coupons || []).length} db`]];
  const body = `<h1 style="font-size:22px;margin:0 0 12px;color:#0b1530">Napi mentés – ${esc(day)}</h1>
<p style="margin:0 0 12px">A webshop adatbázisának mentése a mellékletben (JSON). Őrizd meg ezt a levelet: ha valami elveszne, ebből minden visszaállítható.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:8px 0 16px">${rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#5b6477">${k}</td><td><strong>${v}</strong></td></tr>`).join("")}</table>
<p style="margin:0;color:#5b6477;font-size:13px">Új levél csak akkor jön, ha az előző mentés óta változott valami. Az adminban (Beállítások → Szolgáltatások és bekötés → Napi mentés) bármikor letöltheted a friss mentést, vagy kikapcsolhatod a leveleket.</p>`;
  return {
    subject: `Napi mentés – ${s?.shopName || "NS Card"} – ${day}`,
    html: layout(s, base, { title: "Napi mentés", preheader: `${orders.length} rendelés, ${(t.subscribers || []).length} feliratkozó`, body }),
    attachments: [{ filename: `nscard-mentes-${day}.json`, type: "application/json", content: JSON.stringify(data, null, 1) }]
  };
}

/* force: az adminból kért azonnali mentés (akkor is küld, ha nem változott semmi) */
export async function runBackup(DB, env, s, base = SITE, { force = false } = {}) {
  if (!DB || !mailReady(env)) return { ok: false, skipped: "nomail" };
  const to = shopEmail(env, s);
  if (!to) return { ok: false, skipped: "noemail" };
  if (!force && s?.backupDaily === false) return { ok: false, skipped: "off" };
  const { day, hour } = budapestNow();
  if (!force) {
    if (hour < 2) return { ok: false, skipped: "early" };
    const retry = Number(await metaGet(DB, "backup:retryAfter")) || 0;
    if (retry > Date.now()) return { ok: false, skipped: "retry" };
    /* naponta egyszer: aki elsőként foglalja le a napot, az küld (egyszerre futó kéréseknél is csak egy) */
    const claim = await DB.prepare("INSERT OR IGNORE INTO meta (k, v, at) VALUES (?, ?, ?)").bind(`backup:${day}`, "run", nowIso()).run();
    if (!claim?.meta?.changes) return { ok: false, skipped: "done" };
  }
  const fp = await fingerprint(DB);
  if (!force && fp === await metaGet(DB, "backup:fp")) {
    await metaSet(DB, `backup:${day}`, "unchanged");
    return { ok: true, skipped: "unchanged" };
  }
  const data = await exportAll(DB);
  const r = await sendMail(env, s, { to, ...backupMessage(s, base, data, day) });
  if (r.ok) {
    await metaSet(DB, "backup:fp", fp);
    await metaSet(DB, "backup:last", nowIso());
    if (!force) await metaSet(DB, `backup:${day}`, "sent");
    return { ok: true, to, at: nowIso() };
  }
  await metaSet(DB, "backup:error", `${nowIso()} ${r.error || "ismeretlen hiba"}`);
  if (!force) {
    /* nem ment ki: egy óra múlva a következő látogató újrapróbálja */
    await DB.prepare("DELETE FROM meta WHERE k = ?").bind(`backup:${day}`).run();
    await metaSet(DB, "backup:retryAfter", Date.now() + 3600 * 1000);
  }
  return { ok: false, error: r.error || "A levél nem ment ki." };
}

/* a nap első látogatójánál a háttérben (a válasz nem vár rá); a katalógust csak akkor tölti be, ha tényleg menteni kell */
export function scheduleBackup(ctx, DB, env, request) {
  if (!DB || !mailReady(env) || typeof ctx?.waitUntil !== "function") return;
  const { day, hour } = budapestNow();
  if (hour < 2) return;
  ctx.waitUntil((async () => {
    if (await metaGet(DB, `backup:${day}`)) return;
    const cat = await loadCatalog(request, env);
    await runBackup(DB, env, cat?.settings || {}, originOf(request));
  })().catch(() => {}));
}
