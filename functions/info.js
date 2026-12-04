/* /info?p=<oldal> – tájékoztató oldalak (ÁSZF, szállítás, rólunk…): cím, leírás, kanonikus cím és a szöveg már a szerveren. */
import { loadCatalog, SITE, mdToHtml } from "../lib/core.js";
import { headRewriter, seoOf, metaDesc, breadcrumbLd } from "../lib/seo.js";

const LABELS = { aszf: "Általános szerződési feltételek", adatkezeles: "Adatkezelési tájékoztató", szallitas: "Szállítás, fizetés és elállás", rolunk: "Rólunk" };

export async function onRequestGet({ request, env }) {
  const asset = await env.ASSETS.fetch(request);
  try {
    if (!asset.ok || !(asset.headers.get("content-type") || "").includes("text/html")) return asset;
    const url = new URL(request.url);
    const key = url.searchParams.get("p") || "";
    const catalog = await loadCatalog(request, env);
    const s = catalog.settings || {};
    const page = s.pages?.[key];
    const body = typeof page === "string" ? page : page?.body;
    if (!body) return asset;
    const seo = seoOf(s);
    const label = page?.title || LABELS[key] || key;
    const canon = `${SITE}/info?p=${encodeURIComponent(key)}`;
    const desc = metaDesc(key === "rolunk" || key === "szallitas" ? body : `${label} – ${seo.shop} Pokémon TCG webshop. ${body}`);
    const res = headRewriter({ title: `${label}${seo.suffix}`, desc, url: canon, ld: { "@context": "https://schema.org", "@graph": [breadcrumbLd([["Kezdőlap", `${SITE}/`], [label, canon]])] } })
      .on("[data-info-title]", { element(el) { el.setInnerContent(label); } })
      .on("[data-info-crumb]", { element(el) { el.setInnerContent(label); } })
      .on("[data-info-body]", { element(el) { el.setInnerContent(mdToHtml(body), { html: true }); } })
      .transform(asset);
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return out;
  } catch {
    return asset;
  }
}
