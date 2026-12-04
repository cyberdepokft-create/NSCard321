/* /products – a teljes kínálat. A régi kategória cím (/products?cat=…) 301-gyel a /kategoria/… címre visz.
 * Keresés és szűrés eredménye nem kerül a Google-be (noindex), a sima lista igen (cím, leírás, termék linkek a szerveren). */
import { loadCatalog, SITE, absUrl } from "../lib/core.js";
import { headRewriter, seoOf, metaDesc, catPath, productPath, visibleProducts, listSsr, breadcrumbLd, orgLd } from "../lib/seo.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const cat = url.searchParams.get("cat");
  if (cat) {
    url.searchParams.delete("cat");
    const rest = url.searchParams.toString();
    return Response.redirect(`${url.origin}${catPath(cat)}${rest ? `?${rest}` : ""}`, 301);
  }
  const asset = await env.ASSETS.fetch(request);
  try {
    if (!asset.ok || !(asset.headers.get("content-type") || "").includes("text/html")) return asset;
    const catalog = await loadCatalog(request, env);
    const s = catalog.settings || {};
    const seo = seoOf(s);
    const items = visibleProducts(catalog);
    const filtered = [...url.searchParams.keys()].some(k => !k.startsWith("utm_"));
    const canon = `${SITE}/products`;
    const ld = { "@context": "https://schema.org", "@graph": [
      { "@type": "CollectionPage", "@id": `${canon}#page`, url: canon, name: "Termékek", description: seo.productsDesc, isPartOf: { "@id": `${SITE}/#site` },
        mainEntity: { "@type": "ItemList", numberOfItems: items.length, itemListElement: items.slice(0, 60).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}${productPath(p)}`, name: p.name })) } },
      breadcrumbLd([["Kezdőlap", `${SITE}/`], ["Termékek", canon]]), orgLd(s)
    ] };
    const res = headRewriter({ title: seo.productsTitle, desc: metaDesc(seo.productsDesc), url: canon, image: absUrl(seo.image, url.origin), ld, robots: filtered ? "noindex,follow" : "" })
      .on("[data-list]", { element(el) { el.setInnerContent(listSsr(items, s, `Összes termék (${items.length})`), { html: true }); } })
      .transform(asset);
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return out;
  } catch {
    return asset;
  }
}
