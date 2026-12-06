/* Keresőoptimalizálás (SEO): szép URL-ek, címek és leírások (az adminból állíthatók), schema.org adatok,
 * szerveren előre beírt tartalom (a Google és a megosztási előnézetek JS nélkül is látják). */
import { SITE, esc, fmtFt, absUrl, availabilityOf, categoryLabel, urlSlug, productPath, catPath } from "./core.js";
export { urlSlug, productPath, catPath };
export const blogPath = slug => `/blog/${encodeURIComponent(slug)}`;

const plain = (t, n = 300) => String(t || "").replace(/[#*_>`\[\]()|]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
/* mondathatáron vágott leírás (max. ~158 karakter, a Google ennyit mutat) */
export function metaDesc(t, n = 158) {
  const s = plain(t, 600);
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const dot = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return dot > 80 ? cut.slice(0, dot + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

export function seoOf(s = {}) {
  const shop = String(s.shopName || "NS Card");
  return {
    shop,
    suffix: String(s.seoSuffix ?? ` – ${shop}`),
    title: String(s.seoTitle || `${shop} – Pokémon TCG webshop: booster, ETB, tin, kollekció`),
    desc: String(s.seoDesc || "Eredeti Pokémon TCG termékek raktárról: boosterek, Elite Trainer Boxok, tinek, kollekciók, single kártyák. Gyors szállítás, csomagautomata, biztos fizetés."),
    productsTitle: String(s.seoProductsTitle || `Pokémon TCG termékek – booster, ETB, tin | ${shop}`),
    productsDesc: String(s.seoProductsDesc || "Az NS Card teljes kínálata: Pokémon TCG booster csomagok, Elite Trainer Boxok, tinek, kollekciók és kiegészítők, valós készlettel és gyors szállítással."),
    blogTitle: String(s.seoBlogTitle || `Pokémon TCG cikkek és útmutatók – ${shop}`),
    blogDesc: String(s.seoBlogDesc || "Pokémon TCG útmutatók, megjelenések, gyűjtési és tárolási tippek az NS Card csapatától."),
    image: String(s.seoImage || "/img/brand/og.jpg"),
    google: String(s.seoGoogle || "").replace(/[^\w-]/g, "").slice(0, 100),
    bing: String(s.seoBing || "").replace(/[^\w-]/g, "").slice(0, 100)
  };
}
const SOCIAL_KEYS = ["instagram", "facebook", "tiktok", "youtube", "discord", "x"];
export const sameAs = s => SOCIAL_KEYS.map(k => String(s?.[k] || "").trim()).filter(u => /^https:\/\/\S+$/i.test(u));

export function orgLd(s = {}, base = SITE) {
  const seo = seoOf(s);
  const phone = String(s.phone || "").trim();
  return {
    "@type": "OnlineStore", "@id": `${SITE}/#store`, name: seo.shop, url: `${SITE}/`, logo: `${SITE}/img/brand/logo.webp`, image: absUrl(seo.image, SITE),
    description: seo.desc, currenciesAccepted: "HUF", areaServed: "HU", priceRange: "Ft",
    ...(s.email ? { email: String(s.email) } : {}), ...(phone ? { telephone: phone } : {}),
    ...(s.email || phone ? { contactPoint: { "@type": "ContactPoint", contactType: "customer service", availableLanguage: ["hu"], ...(s.email ? { email: String(s.email) } : {}), ...(phone ? { telephone: phone } : {}) } } : {}),
    ...(s.taxNumber ? { vatID: String(s.taxNumber) } : {}),
    ...(sameAs(s).length ? { sameAs: sameAs(s) } : {}),
    ...(s.legalName || s.companyName ? { legalName: String(s.legalName || s.companyName) } : {})
  };
}

/* szállítás és visszaküldés (Google Merchant / termék rich result) */
function shippingLd(s) {
  const opts = [];
  const free = Number(s.freeShippingFrom) || 0;
  if (s.shipLocker !== false && Number(s.shippingLocker) >= 0) opts.push(Number(s.shippingLocker) || 0);
  if (s.shipHome !== false && Number(s.shippingHome) >= 0) opts.push(Number(s.shippingHome) || 0);
  const rate = opts.length ? Math.min(...opts) : 0;
  return {
    "@type": "OfferShippingDetails",
    shippingRate: { "@type": "MonetaryAmount", value: rate, currency: "HUF" },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "HU" },
    deliveryTime: { "@type": "ShippingDeliveryTime", handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" }, transitTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 3, unitCode: "DAY" } },
    ...(free > 0 ? { freeShippingThreshold: { "@type": "MonetaryAmount", value: free, currency: "HUF" } } : {})
  };
}
const RETURN_LD = { "@type": "MerchantReturnPolicy", applicableCountry: "HU", returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: 14, returnMethod: "https://schema.org/ReturnByMail", returnFees: "https://schema.org/ReturnFeesCustomerResponsibility" };

export function productLd(p, catalog, { rating = null, base = SITE } = {}) {
  const s = catalog?.settings || {};
  const url = `${SITE}${productPath(p)}`;
  const av = availabilityOf(p);
  const used = ["LP", "MP", "HP", "DMG"].includes(String(p.condition || "").toUpperCase());
  const images = (Array.isArray(p.images) ? p.images : []).map(x => absUrl(x, base)).filter(Boolean);
  const cat = categoryLabel(s, p.category);
  const next = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const product = {
    "@type": "Product", "@id": `${url}#product`, name: p.name, url, sku: `NSC-${Number(p.id)}`, mpn: `NSC-${Number(p.id)}`, category: cat,
    ...(images.length ? { image: images } : {}), description: metaDesc(p.seoDesc || p.description || p.line || `${p.name} – ${cat} az NS Card webshopban.`, 500),
    brand: { "@type": "Brand", name: "Pokémon" }, ...(p.ean ? { gtin13: String(p.ean) } : {}),
    offers: {
      "@type": "Offer", url, priceCurrency: "HUF", price: Math.round(Number(p.price) || 0), priceValidUntil: next,
      itemCondition: used ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition",
      availability: av === "preorder" ? "https://schema.org/PreOrder" : av === "coming_soon" ? "https://schema.org/PreSale" : Number(p.stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      ...(av !== "in_stock" && /^\d{4}-\d{2}-\d{2}$/.test(String(p.releaseDate || "")) ? { availabilityStarts: p.releaseDate } : {}),
      seller: { "@id": `${SITE}/#store` }, shippingDetails: shippingLd(s), hasMerchantReturnPolicy: RETURN_LD
    },
    ...(rating ? { aggregateRating: rating } : {})
  };
  const crumbs = breadcrumbLd([["Kezdőlap", `${SITE}/`], [cat, `${SITE}${catPath(p.category)}`], [p.name, url]]);
  return { "@context": "https://schema.org", "@graph": [product, crumbs, orgLd(s)] };
}
export const breadcrumbLd = items => ({ "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
export const ldScript = ld => `<script type="application/ld+json" data-ssr>${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;

/* HTMLRewriter: cím, leírás, OG/Twitter, kanonikus cím, robots, ellenőrző kódok, schema.org */
export function headRewriter({ title, desc, url, image, type = "website", robots = "", ld = null, verify = null, extraHead = "" }) {
  const set = v => ({ element(el) { el.setAttribute("content", v); } });
  let rw = new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(title); } })
    .on('meta[name="description"]', set(desc))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:description"]', set(desc))
    .on('meta[property="og:type"]', set(type))
    .on('link[rel="canonical"]', { element(el) { el.remove(); } })
    .on('script#pdp-ld', { element(el) { el.remove(); } });
  if (image) rw = rw.on('meta[property="og:image"]', set(image));
  if (ld) rw = rw.on('script[type="application/ld+json"]:not([data-keep])', { element(el) { el.remove(); } });
  const tags = [
    url ? `<link rel="canonical" href="${esc(url)}">` : "",
    url ? `<meta property="og:url" content="${esc(url)}">` : "",
    '<meta property="og:locale" content="hu_HU">',
    `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">${image ? `<meta name="twitter:image" content="${esc(image)}">` : ""}`,
    robots ? `<meta name="robots" content="${esc(robots)}">` : '<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">',
    verify?.google ? `<meta name="google-site-verification" content="${esc(verify.google)}">` : "",
    verify?.bing ? `<meta name="msvalidate.01" content="${esc(verify.bing)}">` : "",
    ld ? ldScript(ld) : "", extraHead
  ].filter(Boolean).join("");
  return rw.on("head", { element(el) { el.append(tags, { html: true }); } });
}

/* szerveren előre beírt, egyszerű tartalom (a bolt JS-e lecseréli a szép változatra) */
export function productSsr(p, s, base) {
  const img = absUrl(Array.isArray(p.images) ? p.images[0] : "", base);
  const av = availabilityOf(p);
  const state = av === "preorder" ? "Előrendelhető" : av === "coming_soon" ? "Hamarosan" : Number(p.stock) > 0 ? "Készleten" : "Elfogyott";
  return `<article class="pdp-ssr">
${img ? `<img src="${esc(img)}" alt="${esc(p.name)}" width="600" height="600" style="max-width:min(420px,100%);height:auto;border-radius:16px">` : ""}
<h1>${esc(p.name)}</h1>
${p.line ? `<p>${esc(p.line)}</p>` : ""}
<p><strong>${esc(fmtFt(p.price))}</strong> · ${state} · <a href="${catPath(p.category)}">${esc(categoryLabel(s, p.category))}</a></p>
${p.description ? `<p>${esc(p.description).replace(/\n/g, "<br>")}</p>` : ""}
</article>`;
}
export function listSsr(products, s, heading, intro = "") {
  return `<section class="list-ssr"><h2>${esc(heading)}</h2>${intro ? `<p>${esc(intro)}</p>` : ""}<ul>${products.map(p => `<li><a href="${productPath(p)}">${esc(p.name)}</a> – ${esc(fmtFt(p.price))}</li>`).join("")}</ul></section>`;
}
/* keresés és szűrés: ezek a változatok ne kerüljenek a Google-be (a követőkódok, pl. utm_, fbclid, srsltid nem számítanak) */
const FILTER_KEYS = ["q", "sort", "instock", "soon", "sale", "pre", "min", "max", "fav", "set", "cond", "lang", "rar"];
export const isFiltered = url => FILTER_KEYS.some(k => url.searchParams.has(k));
export const visibleProducts = catalog => (Array.isArray(catalog?.products) ? catalog.products : []).filter(p => p && !p.hidden && p.name);
export const visibleCats = catalog => (Array.isArray(catalog?.settings?.categories) ? catalog.settings.categories : []).filter(c => c && !c.hidden && c.value);
export function catDesc(c, items, s) {
  if (c.seoDesc || c.desc) return String(c.seoDesc || c.desc);
  return `${c.label}: ${items.length} eredeti Pokémon TCG termék raktárról az ${seoOf(s).shop} webshopban. Gyors szállítás, csomagautomata, biztonságos fizetés.`;
}

/* IndexNow: a Bing (és a Yandex, Seznam, Naver) azonnal értesül az új/módosított oldalakról.
 * A kulcs nyilvános (a /<kulcs>.txt fájlban is ott van), nem titok. A Google ezt nem használja – ott a sitemap és a Search Console számít. */
export const INDEXNOW_KEY = "3b8caf8dd71a66620c79c733808f84a9";
export function siteUrls(catalog) {
  const s = catalog?.settings || {};
  const items = visibleProducts(catalog);
  const posts = (Array.isArray(s.posts) ? s.posts : []).filter(p => p && p.slug && p.title && p.published !== false);
  return [
    `${SITE}/`, `${SITE}/products`,
    ...visibleCats(catalog).filter(c => items.some(p => p.category === c.value)).map(c => `${SITE}${catPath(c.value)}`),
    ...items.map(p => `${SITE}${productPath(p)}`),
    ...(posts.length ? [`${SITE}/blog`] : []), ...posts.map(p => `${SITE}/blog/${encodeURIComponent(p.slug)}`),
    ...Object.keys(s.pages || {}).map(k => `${SITE}/info?p=${encodeURIComponent(k)}`)
  ];
}
export async function pingIndexNow(catalog, fetchFn = fetch) {
  const urlList = siteUrls(catalog).slice(0, 10000);
  const res = await fetchFn("https://api.indexnow.org/indexnow", {
    method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList })
  });
  return { ok: res.status === 200 || res.status === 202, status: res.status, count: urlList.length };
}
