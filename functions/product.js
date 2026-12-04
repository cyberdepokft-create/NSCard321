/* Régi termékcím (/product?id=…) → az új, szép cím (/termek/<azonosító>-<név>) 301-gyel, hogy a Google és a régi
 * linkek is az új oldalra vigyenek. Ha nincs ilyen termék, a sima oldalt adja vissza. */
import { loadCatalog } from "../lib/core.js";
import { productPath } from "../lib/seo.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (id) {
    try {
      const catalog = await loadCatalog(request, env);
      const p = catalog.products.find(x => Number(x.id) === id && x.name);
      if (p) {
        url.searchParams.delete("id");
        const rest = url.searchParams.toString();
        return Response.redirect(`${url.origin}${productPath(p)}${rest ? `?${rest}` : ""}`, 301);
      }
    } catch {}
  }
  return env.ASSETS.fetch(request);
}
