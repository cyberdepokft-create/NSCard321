/* Kezdőlap: a cím, leírás, megosztási kép, a Google/Bing ellenőrző kód és a bolt schema.org adatai
 * (közösségi oldalak, elérhetőség) az admin SEO beállításaiból, már a szerveren. */
import { loadCatalog, SITE, absUrl } from "../lib/core.js";
import { headRewriter, seoOf, metaDesc, orgLd } from "../lib/seo.js";

export async function onRequestGet({ request, env }) {
  const asset = await env.ASSETS.fetch(request);
  try {
    if (!asset.ok || !(asset.headers.get("content-type") || "").includes("text/html")) return asset;
    const url = new URL(request.url);
    const catalog = await loadCatalog(request, env);
    const s = catalog.settings || {};
    const seo = seoOf(s);
    const ld = { "@context": "https://schema.org", "@graph": [
      orgLd(s),
      { "@type": "WebSite", "@id": `${SITE}/#site`, url: `${SITE}/`, name: seo.shop, inLanguage: "hu", publisher: { "@id": `${SITE}/#store` },
        potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${SITE}/products?q={search_term_string}` }, "query-input": "required name=search_term_string" } }
    ] };
    const filtered = [...url.searchParams.keys()].some(k => !k.startsWith("utm_") && k !== "fbclid" && k !== "gclid");
    const res = headRewriter({ title: seo.title, desc: metaDesc(seo.desc), url: `${SITE}/`, image: absUrl(seo.image, url.origin), ld, robots: filtered ? "noindex,follow" : "", verify: { google: seo.google, bing: seo.bing } }).transform(asset);
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return out;
  } catch {
    return asset;
  }
}
