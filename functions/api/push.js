/* /api/push – push értesítések a vásárlóknak.
 * GET            a nyilvános VAPID kulcs (a böngésző ezzel iratkozik fel)
 * POST {subscription, topics:["drops","sales"]}   feliratkozás / témák módosítása
 * DELETE {endpoint}                                leiratkozás */
import { json, readJson, clientIp } from "../../lib/core.js";
import { getDb, rateLimit } from "../../lib/db.js";
import { vapidKeys, subscribe, unsubscribe } from "../../lib/push.js";

export async function onRequestGet({ env }) {
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ error: "Az értesítések még nincsenek bekapcsolva." }, 503);
  const k = await vapidKeys(DB, env);
  return json({ publicKey: k.publicKey }, 200, { "Cache-Control": "public, max-age=3600" });
}

export async function onRequestPost({ request, env }) {
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ error: "Az értesítések még nincsenek bekapcsolva." }, 503);
  if (!(await rateLimit(DB, `push:${clientIp(request)}`, 20, 600))) return json({ error: "Túl sok kérés." }, 429);
  const b = await readJson(request, 6000);
  if (!b) return json({ error: "Hibás kérés." }, 400);
  const topics = (Array.isArray(b.topics) ? b.topics : ["drops"]).filter(t => t === "drops" || t === "sales");
  if (!topics.length) { await unsubscribe(DB, b.subscription?.endpoint); return json({ ok: true, topics: [] }); }
  const r = await subscribe(DB, b.subscription, { topics });
  return r.ok ? json(r) : json(r, 400);
}

export async function onRequestDelete({ request, env }) {
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ ok: true });
  const b = await readJson(request, 3000) || {};
  if (b.endpoint) await unsubscribe(DB, b.endpoint);
  return json({ ok: true });
}
