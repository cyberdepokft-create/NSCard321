/* POST /api/pack – csomagbontás a kezdőlapon. A szerver húz 3 terméket a rendelhetők közül.
 * A nap első bontása (IP-nként) kedvezményes: a válaszban kapott token a pénztárban 5%-ot ad a 3 termékre együtt. */
import { json, loadCatalog, clientIp } from "../../lib/core.js";
import { getDb, rateLimit } from "../../lib/db.js";
import { availableMap, PACK_RATE } from "../../lib/orders.js";
import { drawThree, createDraw } from "../../lib/extras.js";

export async function onRequestPost({ request, env }) {
  const DB = await getDb(env).catch(() => null);
  if (DB && !(await rateLimit(DB, `pack:${clientIp(request)}`, 60, 3600))) return json({ error: "Túl sok bontás. Pihenj egy kicsit!" }, 429);
  const catalog = await loadCatalog(request, env);
  const sold = DB ? await availableMap(DB, catalog) : {};
  const ids = drawThree(catalog.products, sold);
  if (ids.length !== 3) return json({ ids: [], eligible: false, token: "" });
  const d = await createDraw(DB, request, ids);
  return json({ ids, eligible: d.eligible, token: d.token, rate: PACK_RATE }, 200, { "Cache-Control": "no-store" });
}

export const onRequest = () => json({ error: "Csak POST kérés engedélyezett." }, 405);
