/* /kategoria/<kategória> – kategória oldal szép címmel: cím, leírás, kanonikus cím, schema.org (gyűjtőoldal + lista + morzsamenü)
 * és a termékek linklistája már a szerveren. */
import { loadCatalog, SITE, esc, absUrl } from "../../lib/core.js";
import { headRewriter, seoOf, metaDesc, catPath, productPath, visibleProducts, visibleCats, catDesc, listSsr, breadcrumbLd, orgLd } from "../../lib/seo.js";

export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url);
  const origin = url.origin;
  const value = decodeURIComponent([].concat(params.path || [])[0] || "");
  if (!value) return Response.redirect(`${origin}/products`, 301);
  const asset = await env.ASSETS.fetch(new URL("/products", origin));
  try {
    if (!asset.ok) return asset;
    const catalog = await loadCatalog(request, env);
    const s = catalog.settings || {};
    const seo = seoOf(s);
    const c = visibleCats(catalog).find(x => x.value === value) || visibleCats(catalog).find(x => x.value === value.toLowerCase());
    if (!c) {
      const res = headRewriter({ title: `A kategória nem található${seo.suffix}`, desc: seo.productsDesc, url: "", robots: "noindex,follow" }).transform(asset);
      return new Response(res.body, { status: 404, headers: res.headers });
    }
    if (c.value !== value) return Response.redirect(`${origin}${catPath(c.value)}${url.search}`, 301);
    const items = visibleProducts(catalog).filter(p => p.category === c.value);
    const canon = `${SITE}${catPath(c.value)}`;
    const title = c.seoTitle || `${c.label} – Pokémon TCG${seo.suffix}`;
    const desc = metaDesc(catDesc(c, items, s));
    const img = absUrl(c.image || items.map(p => Array.isArray(p.images) ? p.images[0] : "").find(Boolean) || seo.image, origin);
    const filtered = [...url.searchParams.keys()].some(k => k !== "utm_source" && !k.startsWith("utm_"));
    const ld = { "@context": "https://schema.org", "@graph": [
      { "@type": "CollectionPage", "@id": `${canon}#page`, url: canon, name: c.label, description: desc, isPartOf: { "@id": `${SITE}/#site` },
        mainEntity: { "@type": "ItemList", numberOfItems: items.length, itemListElement: items.slice(0, 50).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}${productPath(p)}`, name: p.name })) } },
      breadcrumbLd([["Kezdőlap", `${SITE}/`], ["Termékek", `${SITE}/products`], [c.label, canon]]), orgLd(s)
    ] };
    const res = headRewriter({ title, desc, url: canon, image: img, ld, robots: filtered ? "noindex,follow" : "" })
      .on("[data-list-title]", { element(el) { el.setInnerContent(c.label); } })
      .on("[data-crumb-current]", { element(el) { el.setInnerContent(c.label); } })
      .on("[data-list]", { element(el) { el.setInnerContent(listSsr(items, s, `${c.label} – ${items.length} termék`, desc), { html: true }); } })
      .transform(asset);
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return out;
  } catch {
    return asset;
  }
}
