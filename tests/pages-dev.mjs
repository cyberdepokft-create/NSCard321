/* Cloudflare Pages utánzat a tesztekhez: statikus fájlok (public/, „pretty URL”-ekkel) + a functions/ útvonalai.
 * HTMLRewriter: a tests/htmlrewriter-shim.mjs. A GitHubról olvasott katalógust a hívó adja (catalogFn). */
import { readFile, stat } from "node:fs/promises";
import { HTMLRewriter } from "./htmlrewriter-shim.mjs";
globalThis.HTMLRewriter ||= HTMLRewriter;

const TYPES = { html: "text/html; charset=utf-8", css: "text/css", js: "application/javascript", json: "application/json", xml: "application/xml", txt: "text/plain; charset=utf-8", webp: "image/webp", png: "image/png", jpg: "image/jpeg", ico: "image/x-icon", svg: "image/svg+xml", woff: "font/woff", woff2: "font/woff2", webmanifest: "application/manifest+json" };

export function pagesDev(root) {
  const pub = `${root}/public`;
  const file = async p => { try { const s = await stat(p); return s.isFile() ? p : null; } catch { return null; } };
  const ASSETS = {
    async fetch(input) {
      const url = new URL(input instanceof Request ? input.url : String(input));
      let p = decodeURIComponent(url.pathname);
      if (p.endsWith(".html") && p !== "/admin.html") return new Response(null, { status: 308, headers: { Location: p.replace(/(index)?\.html$/, "") } });
      const f = await file(pub + p) || await file(`${pub}${p === "/" ? "/index" : p}.html`) || await file(`${pub}${p}/index.html`);
      if (!f) return new Response(await readFile(`${pub}/404.html`), { status: 404, headers: { "Content-Type": TYPES.html } });
      return new Response(await readFile(f), { headers: { "Content-Type": TYPES[f.split(".").pop()] || "application/octet-stream" } });
    }
  };
  const ROUTES = [
    [/^\/$/, "functions/index.js"],
    [/^\/product$/, "functions/product.js"],
    [/^\/products$/, "functions/products.js"],
    [/^\/info$/, "functions/info.js"],
    [/^\/sitemap\.xml$/, "functions/sitemap.xml.js"],
    [/^\/termek(?:\/(.*))?$/, "functions/termek/[[path]].js", "path"],
    [/^\/kategoria(?:\/(.*))?$/, "functions/kategoria/[[path]].js", "path"],
    [/^\/blog$/, "functions/blog/index.js"],
    [/^\/blog\/([^/]+)$/, "functions/blog/[slug].js", "slug"],
    [/^\/feeds\/(google|arukereso|argep)\.xml$/, null]
  ];
  return {
    ASSETS,
    async handle(request, env) {
      const url = new URL(request.url);
      for (const [re, mod, param] of ROUTES) {
        const m = re.exec(url.pathname);
        if (!m) continue;
        const path = mod || `functions/feeds/${m[1]}.xml.js`;
        const fn = await import(`${root}/${path}`);
        const h = (request.method === "GET" && fn.onRequestGet) || fn.onRequest;
        if (!h) break;
        const params = param === "path" ? { path: m[1] ? m[1].split("/") : [] } : param ? { [param]: m[1] } : {};
        return h({ request, env: { ...env, ASSETS }, params, waitUntil() {}, next: () => ASSETS.fetch(request) });
      }
      return ASSETS.fetch(request);
    }
  };
}
