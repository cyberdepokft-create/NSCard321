// SEO teszt: szép címek, 301-es átirányítások, cím/leírás/kanonikus/schema.org a szerveren, sitemap, feed, IndexNow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pagesDev } from "./pages-dev.mjs";

const ROOT = process.argv[2] || new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const base = JSON.parse(readFileSync(`${ROOT}/public/store/catalog.json`, "utf8"));
const catalog = structuredClone(base);
catalog.products = [
  { id: 33, category: "tinek", name: "Prismatic Evolution Mini Tin", description: "Két booster és egy kártya.\nEredeti, bontatlan.", price: 6990, stock: 4, images: ["img/products/a.webp"], ean: "0820650857383" },
  { id: 31, category: "booster", name: "Destined Rivals Booster", description: "", price: 2490, stock: 0, images: ["https://cdn.example/b.webp"], seoTitle: "Destined Rivals booster – bontatlan", seoDesc: "Saját SEO leírás a boosterhez, ami elég hosszú ahhoz, hogy a Google megmutassa." },
  { id: 40, category: "booster", name: "Rejtett termék", price: 100, stock: 1, images: [], hidden: true },
  { id: 41, category: "etb", name: "Ascended Heroes ETB", slug: "ascended-heroes-elite-trainer-box", price: 25990, stock: 2, availability: "preorder", releaseDate: "2027-01-30", images: [] }
];
catalog.settings = { ...catalog.settings, seoTitle: "NS Card – Pokémon kártya webshop", seoGoogle: "abcDEF_123-x", instagram: "https://instagram.com/nscard", facebook: "", tiktok: "", youtube: "", discord: "", x: "", email: "info@nscard.hu",
  categories: [{ value: "booster", label: "Booster Pack" }, { value: "tinek", label: "Tin", seoTitle: "Pokémon Tin dobozok", seoDesc: "Tin dobozok saját leírással." }, { value: "etb", label: "Elite Trainer Boxok" }, { value: "ures", label: "Üres" }],
  posts: [{ slug: "elso-cikk", title: "Első cikk", date: "2026-11-01", excerpt: "Rövid kivonat.", body: "Szöveg\n\n[[termek:33]]", published: true }] };

const realFetch = globalThis.fetch;
const pings = [];
globalThis.fetch = async (u, init) => {
  const url = String(u);
  if (url.startsWith("https://raw.githubusercontent.com/")) return new Response(JSON.stringify(catalog));
  if (url === "https://api.indexnow.org/indexnow") { pings.push(JSON.parse(init.body)); return new Response("", { status: 202 }); }
  throw new Error(`váratlan hálózati hívás: ${url}`);
};

const dev = pagesDev(ROOT);
const env = {};
const get = async path => {
  const res = await dev.handle(new Request(`https://www.nscard.hu${path}`, { redirect: "manual" }), env);
  return { res, text: res.status >= 300 && res.status < 400 ? "" : await res.text() };
};
const head = (html, re) => (re.exec(html) || [])[1];
const lds = html => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const graph = html => lds(html).flatMap(x => x["@graph"] || [x]);

// kezdőlap
let { res, text } = await get("/");
assert.equal(res.status, 200);
assert.equal(head(text, /<title>([^<]*)<\/title>/), "NS Card – Pokémon kártya webshop");
assert.match(text, /<link rel="canonical" href="https:\/\/www\.nscard\.hu\/">/);
assert.equal((text.match(/rel="canonical"/g) || []).length, 1, "egy kanonikus cím");
assert.match(text, /<meta name="google-site-verification" content="abcDEF_123-x">/);
assert.match(text, /<meta name="robots" content="index,follow/);
assert.match(text, /og:image" content="https:\/\/www\.nscard\.hu\/img\/brand\/og\.jpg"/);
let g = graph(text);
assert.equal(lds(text).length, 1, "a régi statikus schema helyett egy új");
const store = g.find(x => x["@type"] === "OnlineStore");
assert.deepEqual(store.sameAs, ["https://instagram.com/nscard"]);
assert.equal(store.contactPoint.email, "info@nscard.hu");
assert.ok(g.find(x => x["@type"] === "WebSite").potentialAction);
({ text } = await get("/?q=teszt"));
assert.match(text, /<meta name="robots" content="noindex,follow">/);
({ text } = await get("/?utm_source=fb&fbclid=1&srsltid=x&cb=1"));
assert.match(text, /content="index,follow/);

// régi termékcím → szép cím
({ res } = await get("/product?id=33"));
assert.equal(res.status, 301);
assert.equal(res.headers.get("location"), "https://www.nscard.hu/termek/33-prismatic-evolution-mini-tin");
({ res } = await get("/product?id=41&utm_source=x"));
assert.equal(res.headers.get("location"), "https://www.nscard.hu/termek/41-ascended-heroes-elite-trainer-box?utm_source=x");
({ res } = await get("/product?id=999"));
assert.equal(res.status, 200, "ismeretlen termék: a sima oldal");
({ res } = await get("/termek/33-regi-nev"));
assert.equal(res.status, 301);
assert.equal(res.headers.get("location"), "https://www.nscard.hu/termek/33-prismatic-evolution-mini-tin");
({ res } = await get("/termek/33"));
assert.equal(res.status, 301);

// termékoldal
({ res, text } = await get("/termek/33-prismatic-evolution-mini-tin"));
assert.equal(res.status, 200);
assert.equal(head(text, /<title>([^<]*)<\/title>/), "Prismatic Evolution Mini Tin – Pokémon TCG – NS Card");
assert.equal(head(text, /<meta name="description" content="([^"]*)"/), "Két booster és egy kártya. Eredeti, bontatlan.");
assert.match(text, /<link rel="canonical" href="https:\/\/www\.nscard\.hu\/termek\/33-prismatic-evolution-mini-tin">/);
assert.match(text, /og:type" content="product"/);
assert.match(text, /og:image" content="https:\/\/www\.nscard\.hu\/img\/products\/a\.webp"/);
assert.match(text, /<h1>Prismatic Evolution Mini Tin<\/h1>/);
assert.match(text, /<a href="\/kategoria\/tinek">Tin<\/a>/);
g = graph(text);
const prod = g.find(x => x["@type"] === "Product");
assert.equal(prod.offers.price, 6990);
assert.equal(prod.offers.availability, "https://schema.org/InStock");
assert.equal(prod.gtin13, "0820650857383");
assert.equal(prod.offers.shippingDetails.shippingDestination.addressCountry, "HU");
assert.equal(prod.offers.hasMerchantReturnPolicy.merchantReturnDays, 14);
assert.equal(g.find(x => x["@type"] === "BreadcrumbList").itemListElement[1].item, "https://www.nscard.hu/kategoria/tinek");
({ text } = await get("/termek/31-destined-rivals-booster"));
assert.equal(head(text, /<title>([^<]*)<\/title>/), "Destined Rivals booster – bontatlan");
assert.match(head(text, /<meta name="description" content="([^"]*)"/), /^Saját SEO leírás/);
assert.equal(graph(text).find(x => x["@type"] === "Product").offers.availability, "https://schema.org/OutOfStock");
({ text } = await get("/termek/41-ascended-heroes-elite-trainer-box"));
const pre = graph(text).find(x => x["@type"] === "Product").offers;
assert.equal(pre.availability, "https://schema.org/PreOrder");
assert.equal(pre.availabilityStarts, "2027-01-30");
({ res, text } = await get("/termek/40-rejtett-termek"));
assert.equal(res.status, 404);
assert.match(text, /noindex/);

// kategóriák
({ res } = await get("/products?cat=booster&sort=price"));
assert.equal(res.status, 301);
assert.equal(res.headers.get("location"), "https://www.nscard.hu/kategoria/booster?sort=price");
({ res, text } = await get("/kategoria/tinek"));
assert.equal(res.status, 200);
assert.equal(head(text, /<title>([^<]*)<\/title>/), "Pokémon Tin dobozok");
assert.equal(head(text, /<meta name="description" content="([^"]*)"/), "Tin dobozok saját leírással.");
assert.match(text, /data-list-title>Tin</);
assert.match(text, /href="\/termek\/33-prismatic-evolution-mini-tin"/);
g = graph(text);
assert.equal(g.find(x => x["@type"] === "CollectionPage").mainEntity.numberOfItems, 1);
({ text } = await get("/kategoria/booster"));
assert.match(head(text, /<meta name="description" content="([^"]*)"/), /^Booster Pack: 1 eredeti Pokémon TCG termék/);
assert.doesNotMatch(text, /Rejtett termék/);
({ text } = await get("/kategoria/booster?instock=1"));
assert.match(text, /noindex,follow/);
({ text } = await get("/kategoria/booster?srsltid=abc"));
assert.match(text, /content="index,follow/);
({ res } = await get("/kategoria/nincs-ilyen"));
assert.equal(res.status, 404);
({ res, text } = await get("/products"));
assert.equal(res.status, 200);
assert.match(text, /<link rel="canonical" href="https:\/\/www\.nscard\.hu\/products">/);
assert.match(text, /Összes termék \(3\)/);
({ text } = await get("/products?q=tin"));
assert.match(text, /noindex,follow/);

// tájékoztató oldal, cikkek
({ text } = await get("/info?p=aszf"));
assert.equal(head(text, /<title>([^<]*)<\/title>/), "Általános szerződési feltételek – NS Card");
assert.match(text, /canonical" href="https:\/\/www\.nscard\.hu\/info\?p=aszf"/);
({ text } = await get("/blog"));
assert.equal(graph(text).find(x => x["@type"] === "Blog").blogPost.length, 1);
({ text } = await get("/blog/elso-cikk"));
assert.equal(head(text, /<title>([^<]*)<\/title>/), "Első cikk – NS Card");
assert.match(text, /href="\/termek\/33-prismatic-evolution-mini-tin"/);
assert.equal(graph(text).find(x => x["@type"] === "BlogPosting").datePublished, "2026-11-01");
({ res, text } = await get("/blog/nincs"));
assert.equal(res.status, 404);

// oldaltérkép, feed
({ res, text } = await get("/sitemap.xml"));
assert.match(text, /<loc>https:\/\/www\.nscard\.hu\/termek\/33-prismatic-evolution-mini-tin<\/loc>/);
assert.match(text, /<image:loc>https:\/\/www\.nscard\.hu\/img\/products\/a\.webp<\/image:loc>/);
assert.match(text, /<loc>https:\/\/www\.nscard\.hu\/kategoria\/tinek<\/loc>/);
assert.doesNotMatch(text, /kategoria\/ures|product\?id=|products\?cat=|rejtett/);
({ text } = await get("/feeds/google.xml"));
assert.match(text, /https:\/\/www\.nscard\.hu\/termek\/33-prismatic-evolution-mini-tin/);
const robots = readFileSync(`${ROOT}/public/robots.txt`, "utf8");
assert.match(robots, /Sitemap: https:\/\/www\.nscard\.hu\/sitemap\.xml/);

// IndexNow
const { pingIndexNow, INDEXNOW_KEY, productPath } = await import(`${ROOT}/lib/seo.js`);
assert.equal(readFileSync(`${ROOT}/public/${INDEXNOW_KEY}.txt`, "utf8").trim(), INDEXNOW_KEY);
const r = await pingIndexNow(catalog);
assert.equal(r.ok, true);
assert.equal(pings[0].host, "www.nscard.hu");
assert.ok(pings[0].urlList.includes("https://www.nscard.hu/termek/41-ascended-heroes-elite-trainer-box"));
assert.ok(!pings[0].urlList.some(u => /rejtett/.test(u)));
assert.equal(productPath({ id: 7, name: "Ünnepi Kollekció – Mega Évolúció!" }), "/termek/7-unnepi-kollekcio-mega-evolucio");

globalThis.fetch = realFetch;
console.log(`OK – SEO: ${pings[0].urlList.length} oldal az IndexNow listában`);
