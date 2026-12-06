/* /api/cart – elhagyott kosár emlékeztető.
 * POST {email, name, items:[{id,qty}], optout}  a pénztár menti a kosarat (vagy kéri, hogy ne küldjünk emlékeztetőt)
 * GET  ?kosar=TOKEN                            a levélben kapott link: a kosár visszatöltése
 * GET|POST ?leiratkozas=TOKEN                  nem kér több kosár emlékeztetőt */
import { json, readJson, loadCatalog, clientIp } from "../../lib/core.js";
import { getDb, rateLimit } from "../../lib/db.js";
import { saveCart, restoreCart, optOutByToken } from "../../lib/carts.js";

async function optOut(request, env, token) {
  const DB = await getDb(env).catch(() => null);
  if (DB) await optOutByToken(DB, token).catch(() => {});
  return request.method === "POST" ? json({ ok: true }) : Response.redirect(`${new URL(request.url).origin}/?kosar=leiratkozva`, 303);
}

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  if (u.searchParams.get("leiratkozas")) return optOut(request, env, u.searchParams.get("leiratkozas"));
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ error: "Nincs adatbázis." }, 503);
  const c = await restoreCart(DB, u.searchParams.get("kosar"));
  return c ? json({ ok: true, ...c }) : json({ error: "Ez a kosár link már nem érvényes." }, 404);
}

export async function onRequestPost({ request, env }) {
  const u = new URL(request.url);
  if (u.searchParams.get("leiratkozas")) return optOut(request, env, u.searchParams.get("leiratkozas"));
  const DB = await getDb(env).catch(() => null);
  if (!DB) return json({ ok: false, skipped: true });
  if (!(await rateLimit(DB, `cart:${clientIp(request)}`, 40, 600))) return json({ ok: false, error: "Túl sok kérés." }, 429);
  const b = await readJson(request, 8000);
  if (!b) return json({ error: "Hibás kérés." }, 400);
  const catalog = await loadCatalog(request, env);
  return json(await saveCart(DB, catalog, { email: b.email, name: b.name, items: b.items, optout: !!b.optout }));
}
