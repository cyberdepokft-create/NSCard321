/* Cikkek (blog): /blog és /blog/<cím> – a címet, leírást és a cikk szövegét már a szerver beírja (Google, megosztás). */
import { SITE, loadCatalog, esc, absUrl, mdToHtml, productPath } from "./core.js";
import { seoOf, metaDesc, headRewriter, breadcrumbLd, orgLd } from "./seo.js";

export function postsOf(catalog) {
  return (Array.isArray(catalog?.settings?.posts) ? catalog.settings.posts : [])
    .filter(p => p && p.published !== false && p.slug && p.title)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

export async function renderBlog({ request, env }, slug) {
  const origin = new URL(request.url).origin;
  const asset = await env.ASSETS.fetch(new URL("/blog", origin));
  try {
    if (!asset.ok) return asset;
    const catalog = await loadCatalog(request, env);
    const s = catalog.settings || {};
    const posts = postsOf(catalog);
    const seo = seoOf(s);
    let title = seo.blogTitle, desc = metaDesc(seo.blogDesc), url = `${SITE}/blog`, img = absUrl(seo.image, origin), type = "website", body = "", status = 200, robots = "";
    let ld = { "@context": "https://schema.org", "@graph": [
      { "@type": "Blog", "@id": `${url}#blog`, url, name: seo.blogTitle, description: desc, inLanguage: "hu", publisher: { "@id": `${SITE}/#store` },
        blogPost: posts.slice(0, 30).map(p => ({ "@type": "BlogPosting", headline: p.title, url: `${SITE}/blog/${encodeURIComponent(p.slug)}`, ...(p.date ? { datePublished: p.date } : {}) })) },
      breadcrumbLd([["Kezdőlap", `${SITE}/`], ["Cikkek", url]]), orgLd(s)
    ] };
    if (slug) {
      const p = posts.find(x => x.slug === slug);
      if (!p) { status = 404; robots = "noindex,follow"; title = `A cikk nem található${seo.suffix}`; ld = null; }
      else {
        title = p.seoTitle || `${p.title}${seo.suffix}`;
        desc = metaDesc(p.seoDesc || p.excerpt || p.body || "");
        url = `${SITE}/blog/${encodeURIComponent(p.slug)}`;
        img = absUrl(p.cover, origin) || img;
        type = "article";
        ld = { "@context": "https://schema.org", "@graph": [
          { "@type": "BlogPosting", "@id": `${url}#post`, headline: String(p.title).slice(0, 110), ...(p.date ? { datePublished: p.date, dateModified: p.updated || p.date } : {}),
            ...(img ? { image: [img] } : {}), description: desc, mainEntityOfPage: url, inLanguage: "hu",
            author: { "@type": "Organization", name: seo.shop, url: `${SITE}/` }, publisher: { "@id": `${SITE}/#store` } },
          breadcrumbLd([["Kezdőlap", `${SITE}/`], ["Cikkek", `${SITE}/blog`], [p.title, url]]), orgLd(s)
        ] };
        const prods = Array.isArray(catalog.products) ? catalog.products : [];
        const text = String(p.body || "").replace(/^\s*\[\[termek(?:ek)?:([\d,\s]+)\]\]\s*$/gm, (m, ids) => ids.split(",").map(Number).map(id => prods.find(x => Number(x.id) === id && !x.hidden)).filter(Boolean).map(x => `- [${x.name}](${productPath(x)})`).join("\n"));
        body = `<article class="post"><h1>${esc(p.title)}</h1>${mdToHtml(text)}</article>`;
      }
    } else {
      body = posts.map(p => `<article><h2><a href="/blog/${esc(encodeURIComponent(p.slug))}">${esc(p.title)}</a></h2><p>${esc(p.excerpt || "")}</p></article>`).join("");
    }
    const res = headRewriter({ title, desc, url: status === 200 ? url : "", image: img, type, ld, robots })
      .on("[data-blog-ssr]", { element(el) { el.setInnerContent(body, { html: true }); } })
      .transform(asset);
    const out = new Response(res.body, { status, headers: res.headers });
    out.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return out;
  } catch {
    return asset;
  }
}
