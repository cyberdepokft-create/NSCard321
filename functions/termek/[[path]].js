/* /termek/<azonosító>-<név> – a termékoldal szép, kereshető címe. A címet, leírást, megosztási képet, schema.org adatokat
 * és egy egyszerű tartalmat már a szerver beírja (Google, Facebook/Messenger előnézet); a bolt JS-e utána a teljes oldalt rajzolja ki.
 * Ha a termék neve közben változott, a régi cím 301-gyel az újra visz. */
import { loadCatalog, categoryLabel, fmtFt } from "../../lib/core.js";
import { getDb } from "../../lib/db.js";
import { productPath, productLd, headRewriter, productSsr, seoOf, metaDesc, catPath } from "../../lib/seo.js";
import { SITE, esc, absUrl } from "../../lib/core.js";

export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url);
  const origin = url.origin;
  const seg = [].concat(params.path || [])[0] || "";
  const id = Number(/^(\d+)/.exec(seg)?.[1]);
  if (!id) return Response.redirect(`${origin}/products`, 301);
  const asset = await env.ASSETS.fetch(new URL("/product", origin));
  try {
    if (!asset.ok) return asset;
    const catalog = await loadCatalog(request, env);
    const s = catalog.settings || {};
    const p = catalog.products.find(x => Number(x.id) === id && !x.hidden && x.name);
    if (!p) {
      const res = headRewriter({ title: `A termék nem található${seoOf(s).suffix}`, desc: "Ez a termék már nem elérhető. Nézd meg a teljes kínálatot!", url: "", robots: "noindex,follow" }).transform(asset);
      return new Response(res.body, { status: 404, headers: res.headers });
    }
    const want = productPath(p);
    if (decodeURIComponent(url.pathname) !== want) return Response.redirect(`${origin}${want}${url.search}`, 301);
    let rating = null;
    try {
      const DB = await getDb(env);
      const r = DB ? await DB.prepare("SELECT COUNT(*) AS n, ROUND(AVG(rating), 1) AS avg FROM reviews WHERE product_id = ? AND status = 'approved'").bind(id).first() : null;
      if (Number(r?.n) > 0) rating = { "@type": "AggregateRating", ratingValue: Number(r.avg), reviewCount: Number(r.n), bestRating: 5, worstRating: 1 };
    } catch {}
    const seo = seoOf(s);
    const cat = categoryLabel(s, p.category);
    const base = /pok[eé]mon/i.test(p.name) ? p.name : `${p.name} – Pokémon TCG`;
    const title = p.seoTitle ? `${p.seoTitle}` : `${base}${seo.suffix}`;
    const desc = metaDesc(p.seoDesc || p.description || p.line || `${p.name} (${cat}) az NS Card webshopban: ${fmtFt(p.price)}. Eredeti, bontatlan termék, gyors szállítás.`);
    const img = absUrl(Array.isArray(p.images) ? p.images[0] : "", origin) || absUrl(seo.image, SITE);
    const res = headRewriter({ title, desc, url: `${SITE}${want}`, image: img, type: "product", ld: productLd(p, catalog, { rating, base: origin }),
      extraHead: `<meta property="product:price:amount" content="${Math.round(Number(p.price) || 0)}"><meta property="product:price:currency" content="HUF">` })
      .on("[data-pdp]", { element(el) { el.setInnerContent(productSsr(p, s, origin), { html: true }); } })
      .on("[data-crumbs]", { element(el) { el.setInnerContent(`<li><a href="/">Kezdőlap</a></li><li><a href="${catPath(p.category)}">${esc(cat)}</a></li><li aria-current="page">${esc(p.name)}</li>`, { html: true }); } })
      .transform(asset);
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return out;
  } catch {
    return asset;
  }
}
