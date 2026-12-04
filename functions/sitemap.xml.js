/* /sitemap.xml – minden nyilvános oldal a publikált katalógusból, szép címekkel és termékképekkel (Google Képek). */
import { SITE, loadCatalog, absUrl, productPath, catPath } from "../lib/core.js";

const xmlEsc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const day = v => /^\d{4}-\d{2}-\d{2}/.test(String(v || "")) ? String(v).slice(0, 10) : "";

export async function onRequestGet({ request, env }) {
  let catalog = {};
  try { catalog = await loadCatalog(request, env); } catch {}
  const products = (Array.isArray(catalog.products) ? catalog.products : []).filter(p => p && !p.hidden && p.name);
  const settings = catalog.settings || {};
  const lastmod = day(catalog.updatedAt) || new Date().toISOString().slice(0, 10);
  const posts = (Array.isArray(settings.posts) ? settings.posts : []).filter(p => p && p.slug && p.title && p.published !== false);
  const img = src => absUrl(src, SITE);
  const urls = [
    { loc: `${SITE}/`, pr: "1.0", cf: "daily" },
    { loc: `${SITE}/products`, pr: "0.9", cf: "daily" },
    ...(Array.isArray(settings.categories) ? settings.categories : []).filter(c => c && !c.hidden && products.some(p => p.category === c.value))
      .map(c => ({ loc: `${SITE}${catPath(c.value)}`, pr: "0.8", cf: "daily" })),
    ...products.map(p => ({ loc: `${SITE}${productPath(p)}`, pr: "0.8", cf: "weekly", images: (Array.isArray(p.images) ? p.images : []).slice(0, 5).map(img).filter(Boolean) })),
    ...(posts.length ? [{ loc: `${SITE}/blog`, pr: "0.6", cf: "weekly" }] : []),
    ...posts.map(p => ({ loc: `${SITE}/blog/${encodeURIComponent(p.slug)}`, pr: "0.6", cf: "monthly", mod: day(p.updated || p.date), images: p.cover ? [img(p.cover)].filter(Boolean) : [] })),
    ...Object.keys(settings.pages || {}).map(k => ({ loc: `${SITE}/info?p=${encodeURIComponent(k)}`, pr: "0.3", cf: "yearly" }))
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map(u => `  <url><loc>${xmlEsc(u.loc)}</loc><lastmod>${u.mod || lastmod}</lastmod><changefreq>${u.cf}</changefreq><priority>${u.pr}</priority>${(u.images || []).map(i => `<image:image><image:loc>${xmlEsc(i)}</image:loc></image:image>`).join("")}</url>`).join("\n")}
</urlset>
`;
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=600" } });
}
