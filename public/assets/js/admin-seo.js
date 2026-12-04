/* NS Card admin – SEO és Google: keresőben megjelenő címek és leírások, Google-előnézet, ellenőrző kódok,
 * kategóriák SEO adatai, SEO ellenőrzés (hiányzó leírás, kép…), élő ellenőrzés és a Google-be kerülés lépései. */
(() => {
  "use strict";
  const A = () => window.NSCAdmin;
  const SITE = "https://www.nscard.hu";
  const HOST = "www.nscard.hu";
  const TITLE_MAX = 60;
  const DESC_MAX = 158;
  let liveCheck = null;
  let checking = false;
  let pinging = false;

  const esc = v => A().esc(v);
  const settings = () => A().state.draft.settings;
  const shop = () => settings().shopName || "NS Card";
  const suffix = () => ` – ${shop()}`;

  /* ugyanazok az alapértékek, mint a szerveren (lib/seo.js) */
  const DEF = {
    seoTitle: () => `${shop()} – Pokémon TCG webshop: booster, ETB, tin, kollekció`,
    seoDesc: () => "Eredeti Pokémon TCG termékek raktárról: boosterek, Elite Trainer Boxok, tinek, kollekciók, single kártyák. Gyors szállítás, csomagautomata, biztos fizetés.",
    seoProductsTitle: () => `Pokémon TCG termékek – booster, ETB, tin | ${shop()}`,
    seoProductsDesc: () => "Az NS Card teljes kínálata: Pokémon TCG booster csomagok, Elite Trainer Boxok, tinek, kollekciók és kiegészítők, valós készlettel és gyors szállítással.",
    seoBlogTitle: () => `Pokémon TCG cikkek és útmutatók – ${shop()}`,
    seoBlogDesc: () => "Pokémon TCG útmutatók, megjelenések, gyűjtési és tárolási tippek az NS Card csapatától."
  };
  const plain = t => String(t || "").replace(/[#*_>`\[\]()|]/g, "").replace(/\s+/g, " ").trim();
  function metaDesc(t, n = DESC_MAX) {
    const s = plain(t).slice(0, 600);
    if (s.length <= n) return s;
    const cut = s.slice(0, n);
    const dot = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    return dot > 80 ? cut.slice(0, dot + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
  }
  const productTitle = p => p.seoTitle || `${/pok[eé]mon/i.test(p.name) ? p.name : `${p.name} – Pokémon TCG`}${suffix()}`;
  const productDesc = p => metaDesc(p.seoDesc || p.description || p.line || `${p.name} (${A().catLabel(p.category)}) az NS Card webshopban: ${A().fmtFt(p.price)}. Eredeti, bontatlan termék, gyors szállítás.`);
  const visible = () => A().state.draft.products.filter(p => !p.hidden && p.name);
  const catDefaultDesc = (c, n) => `${c.label}: ${n} eredeti Pokémon TCG termék raktárról az ${shop()} webshopban. Gyors szállítás, csomagautomata, biztonságos fizetés.`;

  /* Google találat előnézet */
  function serp({ title, desc, path, date = "" }) {
    const crumbs = String(path || "/").split(/[?#]/)[0].split("/").filter(Boolean).map(decodeURIComponent);
    const t = String(title || "");
    const d = String(desc || "");
    return `<div class="serp" aria-label="Előnézet a Google találati listában">
      <div class="serp-site"><img src="/favicon.png" alt="" width="18" height="18"><span><b>${esc(shop())}</b><small>${esc(`https://${HOST}${crumbs.length ? ` › ${crumbs.join(" › ")}` : ""}`)}</small></span></div>
      <div class="serp-title">${esc(t.length > TITLE_MAX + 4 ? `${t.slice(0, TITLE_MAX + 2).replace(/\s+\S*$/, "")} …` : t)}</div>
      <div class="serp-desc">${date ? `<span>${esc(date)} — </span>` : ""}${esc(d.length > DESC_MAX + 2 ? `${d.slice(0, DESC_MAX).replace(/\s+\S*$/, "")} …` : d)}</div>
    </div>`;
  }
  function count(len, max, min = 0) {
    const cls = !len ? "" : len > max ? "bad" : len < min ? "warn" : "ok";
    return `<span class="seo-count ${cls}">${len} / ${max}${len > max ? " – túl hosszú, a Google levágja" : min && len && len < min ? " – lehetne hosszabb" : ""}</span>`;
  }

  /* --- SEO ellenőrzés --- */
  function issues() {
    const s = settings();
    const out = [];
    const add = (sev, text, fix = "", pid = 0) => out.push({ sev, text, fix, pid });
    if (!s.seoGoogle) add(3, "A Google Search Console nincs összekötve – enélkül nem látod, hogyan szerepel a bolt a Google-ben, és nem tudod beküldeni az oldaltérképet.", "google");
    const social = ["instagram", "facebook", "tiktok", "youtube", "discord", "x"].filter(k => s[k]);
    if (!social.length) add(2, "Nincs megadva közösségi oldal. A Google ezekből is tudja, hogy az „NS Card” egy valódi bolt (a márkanévre keresésnél segít).", "social");
    if (!s.email || !s.phone) add(1, "Hiányzik a bolt e-mail címe vagy telefonszáma (a Google a kapcsolati adatokat is figyeli).", "social");
    const items = visible();
    const names = new Map();
    for (const p of items) {
      const k = p.name.trim().toLowerCase();
      names.set(k, (names.get(k) || 0) + 1);
    }
    for (const p of items) {
      const desc = p.seoDesc || p.description;
      if (!p.images?.length) add(3, `${p.name}: nincs képe – kép nélkül nem jelenik meg a Google Képekben és a Shopping találatok között.`, "edit", p.id);
      if (!desc) add(2, `${p.name}: nincs leírása. Írj 2–4 mondatot (mi van a dobozban, melyik szett, kinek ajánlod) – ez a legfontosabb a keresésekhez.`, "edit", p.id);
      else if (plain(desc).length < 70) add(1, `${p.name}: nagyon rövid a leírása (${plain(desc).length} karakter).`, "edit", p.id);
      if (productTitle(p).length > TITLE_MAX + 10) add(1, `${p.name}: túl hosszú a keresőben megjelenő cím (${productTitle(p).length} karakter) – adj meg rövidebb SEO címet.`, "edit", p.id);
      if (names.get(p.name.trim().toLowerCase()) > 1) add(1, `${p.name}: több termék neve is pontosan ez – a Google nehezen különbözteti meg őket (írd bele pl. a kiadást, nyelvet).`, "edit", p.id);
    }
    /* apró tippek összevonva, hogy ne nyomják el a fontosakat */
    const noEan = items.filter(p => !p.ean && p.category !== "single");
    if (noEan.length === 1) add(0, `${noEan[0].name}: nincs EAN (vonalkód) – a Google Shopping és az ár-összehasonlítók jobban kezelik, ha van.`, "edit", noEan[0].id);
    else if (noEan.length) add(0, `${noEan.length} terméknél nincs EAN (vonalkód): ${noEan.slice(0, 3).map(p => p.name).join(", ")}${noEan.length > 3 ? "…" : ""} – a Google Shopping és az ár-összehasonlítók jobban kezelik, ha van (a doboz vonalkódja).`, "edit", noEan[0].id);
    const noCatDesc = (s.categories || []).filter(c => !c.hidden && !c.seoDesc && !c.desc && items.some(p => p.category === c.value));
    if (noCatDesc.length) add(0, `${noCatDesc.map(c => c.label).join(", ")}: nincs saját kategória leírás (most automatikus szöveg megy ki).`, "cats");
    const posts = (s.posts || []).filter(p => p.published !== false);
    if (posts.length < 4) add(1, `Csak ${posts.length} cikk van. A rendszeres, hasznos cikkek (pl. „Melyik boostert vegyem?”, megjelenések) hozzák a legtöbb új látogatót a Google-ből.`, "blog");
    return out.sort((a, b) => b.sev - a.sev);
  }
  function score(list) {
    const pen = list.reduce((sum, i) => sum + [0.5, 2, 4, 9][i.sev], 0);
    return Math.max(0, Math.min(100, Math.round(100 - pen)));
  }

  /* --- élő ellenőrzés: a már publikált oldalt nézi meg (ugyanazt, amit a Google lát) --- */
  async function runLiveCheck() {
    if (checking) return;
    checking = true;
    renderLive();
    const res = [];
    const ok = (good, label, detail = "") => res.push({ good, label, detail });
    try {
      const parse = html => new DOMParser().parseFromString(html, "text/html");
      const home = await fetch("/", { cache: "no-store" });
      const doc = parse(await home.text());
      const meta = sel => doc.querySelector(sel)?.getAttribute("content") || "";
      const title = doc.title || "";
      ok(!!title && title.length <= TITLE_MAX + 10, "Kezdőlap címe", title || "nincs");
      ok(meta('meta[name="description"]').length >= 50, "Kezdőlap leírása", meta('meta[name="description"]') || "nincs");
      ok(doc.querySelector('link[rel="canonical"]')?.href === `${SITE}/`, "Kanonikus cím", doc.querySelector('link[rel="canonical"]')?.getAttribute("href") || "nincs");
      ok(/^https:\/\//.test(meta('meta[property="og:image"]')), "Megosztási kép (Facebook, Messenger)", meta('meta[property="og:image"]') || "nincs");
      const ld = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(x => { try { return JSON.parse(x.textContent); } catch { return null; } }).filter(Boolean);
      ok(ld.length > 0, "Strukturált adatok (schema.org)", ld.length ? "OnlineStore, WebSite – rendben" : "nincs");
      const gv = meta('meta[name="google-site-verification"]');
      ok(!!gv, "Google ellenőrző kód az oldalon", gv ? `megvan (${gv.slice(0, 12)}…)` : settings().seoGoogle ? "megadtad, de még nincs publikálva" : "nincs megadva");
      ok(!/noindex/i.test(meta('meta[name="robots"]')), "A Google indexelheti a kezdőlapot", meta('meta[name="robots"]') || "igen");
      const p = visible()[0];
      if (p) {
        const r = await fetch(A().N.productPath(p), { cache: "no-store" });
        const pd = parse(await r.text());
        const pld = [...pd.querySelectorAll('script[type="application/ld+json"]')].map(x => x.textContent).join(" ");
        ok(r.ok && /"Product"/.test(pld), "Termékoldal (ár, készlet a Google-nek)", r.ok ? `${A().N.productPath(p)} – ${pd.title}` : `hiba: ${r.status}`);
      }
      const sm = await fetch("/sitemap.xml", { cache: "no-store" });
      const smText = sm.ok ? await sm.text() : "";
      const n = (smText.match(/<url>/g) || []).length;
      ok(sm.ok && n > 0, "Oldaltérkép (sitemap.xml)", sm.ok ? `${n} oldal` : `hiba: ${sm.status}`);
      const rb = await fetch("/robots.txt", { cache: "no-store" });
      ok(rb.ok && /Sitemap:/i.test(await rb.text()), "robots.txt", rb.ok ? "rendben, az oldaltérképre mutat" : "hiányzik");
      const feed = await fetch("/feeds/google.xml", { cache: "no-store" });
      ok(feed.ok, "Google Shopping termékfeed", feed.ok ? "/feeds/google.xml elérhető" : `hiba: ${feed.status}`);
    } catch (err) {
      ok(false, "Élő ellenőrzés", "Nem sikerült lekérni az oldalt. Helyi előnézetben ez nem működik, csak az élő boltban.");
    }
    liveCheck = { at: new Date(), res };
    checking = false;
    renderLive();
  }
  function renderLive() {
    const box = A().$("[data-seo-live]");
    if (!box) return;
    if (checking) { box.innerHTML = '<p class="muted"><span class="spin"></span> Ellenőrzés…</p>'; return; }
    if (!liveCheck) { box.innerHTML = '<p class="muted">Megnézi a publikált oldalt úgy, ahogy a Google látja: cím, leírás, ellenőrző kód, strukturált adatok, oldaltérkép.</p>'; return; }
    const good = liveCheck.res.filter(r => r.good).length;
    box.innerHTML = `<p class="hint">${good} / ${liveCheck.res.length} rendben · ${esc(liveCheck.at.toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" }))}</p>
      <ul class="seo-checks">${liveCheck.res.map(r => `<li class="${r.good ? "ok" : "bad"}"><b>${r.good ? "✓" : "✕"}</b><span><strong>${esc(r.label)}</strong><small>${esc(r.detail)}</small></span></li>`).join("")}</ul>`;
  }

  async function pingSearch(btn) {
    if (pinging) return;
    if (A().isDirty()) { A().toast("Előbb publikáld a változásokat, utána értesítsd a keresőket.", true); return; }
    pinging = true;
    if (btn) btn.disabled = true;
    try {
      const r = await A().api("seo/indexnow", { method: "POST" });
      if (r.ok) A().toast(`A Bing és a többi IndexNow kereső értesítve: ${r.count} oldal.`);
      else A().toast(r.error || "Nem sikerült értesíteni a keresőket.", true);
      try { localStorage.setItem("nsc.seo.ping", String(Date.now())); } catch {}
    } catch (err) {
      A().toast(err.message || "Nem sikerült értesíteni a keresőket.", true);
    } finally {
      pinging = false;
      if (btn) btn.disabled = false;
    }
  }
  /* publikálás után naponta legfeljebb egyszer magától is szól a keresőknek */
  function autoPing() {
    try {
      const last = Number(localStorage.getItem("nsc.seo.ping")) || 0;
      if (Date.now() - last < 20 * 3600000 || !A().hasAuth() || location.hostname !== HOST) return;
      localStorage.setItem("nsc.seo.ping", String(Date.now()));
      A().api("seo/indexnow", { method: "POST" }).catch(() => {});
    } catch {}
  }

  /* --- nézet --- */
  const field = (name, label, { area = false, max = 90, min = 0, ph = "", hint = "", counter = true } = {}) => {
    const v = settings()[name] || "";
    const lim = area ? DESC_MAX : TITLE_MAX;
    return `<div class="field full"><label for="seo-${name}">${label}</label>
      ${area ? `<textarea class="textarea" id="seo-${name}" name="${name}" rows="3" maxlength="${max}" placeholder="${esc(ph)}">${esc(v)}</textarea>` : `<input class="input" id="seo-${name}" name="${name}" maxlength="${max}" value="${esc(v)}" placeholder="${esc(ph)}">`}
      ${counter ? `<span class="seo-meta" data-count="${name}" data-lim="${lim}" data-min="${min}">${count((v || ph).length, lim, min)}</span>` : ""}${hint ? `<span class="hint">${hint}</span>` : ""}</div>`;
  };

  function render() {
    const root = A().$("[data-seo]");
    if (!root) return;
    const s = settings();
    const list = issues();
    const sc = score(list);
    const items = visible();
    const cats = (s.categories || []).filter(c => !c.hidden);
    const sevLabel = ["Tipp", "Javasolt", "Fontos", "Sürgős"];
    root.innerHTML = `
      <div class="seo-hero card">
        <div class="seo-score" style="--p:${sc}" data-level="${sc >= 85 ? "ok" : sc >= 60 ? "warn" : "bad"}"><b>${sc}</b><small>/ 100</small></div>
        <div class="seo-hero-txt">
          <h2>SEO pontszám</h2>
          <p class="muted">${list.filter(i => i.sev >= 2).length ? `${list.filter(i => i.sev >= 2).length} fontos teendő van – lent a listában egy kattintással javíthatod őket.` : "A legfontosabb dolgok rendben vannak. A további tippekkel még előrébb kerülhetsz."}</p>
          <div class="seo-hero-btns">
            <button class="btn btn-primary btn-sm" type="button" data-seo-live-run>Élő ellenőrzés</button>
            <button class="btn btn-ghost btn-sm" type="button" data-seo-ping>Keresők értesítése (Bing)</button>
            <a class="btn btn-ghost btn-sm" href="https://search.google.com/search-console" target="_blank" rel="noopener">Search Console ↗</a>
          </div>
        </div>
      </div>

      <form class="seo-form" data-seo-form novalidate>
        <div class="seo-cols">
          <div class="seo-col">
            <div class="card">
              <div class="card-head"><h2>Kezdőlap a Google-ben</h2></div>
              <div data-serp="home">${serp({ title: s.seoTitle || DEF.seoTitle(), desc: metaDesc(s.seoDesc || DEF.seoDesc()), path: "/" })}</div>
              ${field("seoTitle", "Cím (title)", { ph: DEF.seoTitle(), min: 30, hint: "A legfontosabb kulcsszavak legyenek elöl: <em>Pokémon kártya, booster, webshop</em>. Kb. 50–60 karakter." })}
              ${field("seoDesc", "Leírás (meta description)", { area: true, max: 320, ph: DEF.seoDesc(), min: 110, hint: "Ez jelenik meg a cím alatt. Mondd el, miért nálad vegyenek: eredeti termék, gyors szállítás, csomagautomata. Kb. 120–158 karakter." })}
            </div>
            <div class="card">
              <div class="card-head"><h2>Termékek és cikkek oldal</h2></div>
              <div data-serp="products">${serp({ title: s.seoProductsTitle || DEF.seoProductsTitle(), desc: metaDesc(s.seoProductsDesc || DEF.seoProductsDesc()), path: "/products" })}</div>
              ${field("seoProductsTitle", "Termékek oldal címe", { ph: DEF.seoProductsTitle() })}
              ${field("seoProductsDesc", "Termékek oldal leírása", { area: true, max: 320, ph: DEF.seoProductsDesc() })}
              ${field("seoBlogTitle", "Cikkek oldal címe", { ph: DEF.seoBlogTitle() })}
              ${field("seoBlogDesc", "Cikkek oldal leírása", { area: true, max: 320, ph: DEF.seoBlogDesc() })}
            </div>
            <div class="card">
              <div class="card-head"><h2>Kategóriák a Google-ben</h2></div>
              <p class="hint">Minden kategóriának saját, kereshető oldala van (pl. <code>${esc(SITE)}/kategoria/booster</code>). Ha üresen hagyod, automatikus cím és leírás megy ki.</p>
              <div class="seo-cats">${cats.map(c => {
                const n = items.filter(p => p.category === c.value).length;
                return `<details class="seo-cat"><summary><b>${esc(c.label)}</b><small>${n} termék · /kategoria/${esc(c.value)}${c.seoTitle || c.seoDesc ? " · saját SEO" : ""}</small></summary>
                  <div class="field"><label for="sc-t-${esc(c.value)}">Cím</label><input class="input" id="sc-t-${esc(c.value)}" maxlength="90" data-seo-cat-title="${esc(c.value)}" value="${esc(c.seoTitle || "")}" placeholder="${esc(`${c.label} – Pokémon TCG${suffix()}`)}"></div>
                  <div class="field"><label for="sc-d-${esc(c.value)}">Leírás</label><textarea class="textarea" rows="2" id="sc-d-${esc(c.value)}" maxlength="320" data-seo-cat-desc="${esc(c.value)}" placeholder="${esc(c.desc || catDefaultDesc(c, n))}">${esc(c.seoDesc || "")}</textarea></div>
                </details>`;
              }).join("") || '<p class="muted">Nincs kategória.</p>'}</div>
            </div>
          </div>

          <div class="seo-col">
            <div class="card">
              <div class="card-head"><h2>Google és Bing összekötés</h2>${s.seoGoogle ? '<span class="pill in">Kód megadva</span>' : '<span class="pill out">Nincs összekötve</span>'}</div>
              <ol class="seo-steps">
                <li>Nyisd meg a <a class="link" href="https://search.google.com/search-console/welcome" target="_blank" rel="noopener">Google Search Console</a>-t (a bolt Google fiókjával), és válaszd az <strong>URL-előtag</strong> lehetőséget: <code>${esc(SITE)}</code></li>
                <li>Ellenőrzési módnak válaszd a <strong>HTML-címke</strong> lehetőséget, másold ki a kódot (elég a teljes &lt;meta …&gt; sor is), és illeszd be ide. Mentsd és publikáld.</li>
                <li>Pár perc múlva a Search Console-ban nyomd meg az <strong>Ellenőrzés</strong> gombot.</li>
                <li>Bal oldalt <strong>Webhelytérképek</strong> → írd be: <code>sitemap.xml</code> → Beküldés. <button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(SITE)}/sitemap.xml">Cím másolása</button></li>
              </ol>
              ${field("seoGoogle", "Google ellenőrző kód (google-site-verification)", { max: 200, counter: false, ph: "pl. <meta name=\"google-site-verification\" content=\"…\" />" })}
              ${field("seoBing", "Bing ellenőrző kód (msvalidate.01) – nem kötelező", { max: 200, counter: false, ph: "msvalidate.01 kód (nem kötelező)" })}
              <p class="hint">A <a class="link" href="https://www.bing.com/webmasters" target="_blank" rel="noopener">Bing Webmaster Tools</a>-ban a Google Search Console fiókkal egy kattintással importálható a bolt – ott nem kell kód.</p>
            </div>
            <div class="card">
              <div class="card-head"><h2>Megosztási kép</h2></div>
              <p class="hint">Ez a kép jelenik meg, ha valaki Facebookon, Messengerben, Viberen megosztja a kezdőlapot (a termékoldalaknál a termék képe). Ajánlott méret: 1200×630 px.</p>
              <div class="seo-og"><img src="${esc(A().imageUrl(s.seoImage || "/img/brand/og.jpg"))}" alt="" data-seo-og-img></div>
              <div class="field full"><label for="seo-seoImage">Kép webcíme (üresen: az alap NS Card kép)</label><input class="input" id="seo-seoImage" name="seoImage" maxlength="600" value="${esc(s.seoImage || "")}" placeholder="/img/brand/og.jpg vagy https://…"></div>
              ${items.some(p => p.images?.length) ? `<div class="seo-og-pick">${items.filter(p => p.images?.length).slice(0, 8).map(p => `<button type="button" data-seo-og="${esc(p.images[0])}" title="${esc(p.name)}"><img src="${esc(A().imageUrl(p.images[0]))}" alt=""></button>`).join("")}</div>` : ""}
            </div>
            <div class="card">
              <div class="card-head"><h2>Élő ellenőrzés</h2></div>
              <div data-seo-live></div>
            </div>
          </div>
        </div>
        <div class="seo-save"><span class="muted" data-seo-note></span><button class="btn btn-primary" type="submit">Mentés</button></div>
      </form>

      <div class="card">
        <div class="card-head"><h2>SEO ellenőrzés</h2><span class="hint">${list.length} észrevétel</span></div>
        ${list.length ? `<ul class="seo-issues">${list.slice(0, 60).map(i => `<li class="sev-${i.sev}"><span class="seo-sev">${sevLabel[i.sev]}</span><span class="seo-it">${esc(i.text)}</span>${
          i.fix === "edit" ? `<button class="btn btn-ghost btn-sm" type="button" data-edit="${i.pid}" data-seo-open>Javítás</button>`
          : i.fix === "social" ? `<a class="btn btn-ghost btn-sm" href="#beallitasok">Beállítások</a>`
          : i.fix === "blog" ? `<a class="btn btn-ghost btn-sm" href="#tartalom">Új cikk</a>`
          : i.fix === "google" ? `<button class="btn btn-ghost btn-sm" type="button" data-seo-focus="seoGoogle">Megadom</button>`
          : i.fix === "cats" ? `<button class="btn btn-ghost btn-sm" type="button" data-seo-focus="cats">Megadom</button>` : ""
        }</li>`).join("")}</ul>${list.length > 60 ? `<p class="hint">…és még ${list.length - 60}.</p>` : ""}` : '<p class="muted">Nincs észrevétel – szép munka!</p>'}
      </div>

      <div class="card seo-guide">
        <div class="card-head"><h2>Hogyan kerülj előrébb a Google-ben?</h2></div>
        <p class="muted">Az első helyet senki nem tudja garantálni (a fizetett hirdetéseken kívül), de ezekkel a lépésekkel a „NS Card” névre keresve néhány héten belül az első helyen lehetsz, a termékekre és a „pokémon kártya” jellegű keresésekre pedig folyamatosan egyre előrébb kerülsz. A technikai rész (gyors oldal, mobilbarát, szép címek, oldaltérkép, termék adatok a Google-nek) már kész.</p>
        <ol class="seo-guide-list">
          <li><strong>Search Console összekötés + oldaltérkép beküldése</strong> (fent, 5 perc). Ez a legfontosabb: enélkül a Google lassan, magától talál rá az oldalra.</li>
          <li><strong>Ingyenes Google Shopping megjelenés</strong>: a <a class="link" href="https://merchants.google.com/" target="_blank" rel="noopener">Google Merchant Center</a>-ben vedd fel a termékfeedet: <code>${esc(SITE)}/feeds/google.xml</code> <button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(SITE)}/feeds/google.xml">Másolás</button> – a termékek ár és kép mellett megjelennek a Shopping fülön, ingyen.</li>
          <li><strong>Google Cégprofil</strong> (<a class="link" href="https://www.google.com/business/" target="_blank" rel="noopener">business.google.com</a>): „online bolt” típusú profil a webcímmel – a márkanévre keresve jobb oldalt megjelenik a bolt adatlapja.</li>
          <li><strong>Közösségi oldalak</strong>: add meg őket a Beállításokban, és a profilokban linkeld a <code>www.nscard.hu</code> címet. A Google így összeköti őket a bolttal.</li>
          <li><strong>Egyedi termékleírások</strong>: minden termékhez 2–4 saját mondat (ne a gyártói szöveg másolata). Írd bele, amit az emberek keresnek: magyar név is („Elite Trainer Box”, „booster csomag”), szett neve, mit tartalmaz.</li>
          <li><strong>Rendszeres cikkek</strong>: havonta 2–4 rövid cikk (új szett megjelenés, „melyik boostert vegyem”, kezdő útmutató). Ezekre jönnek a legtöbben a Google-ből, és a cikkből a termékre lépnek.</li>
          <li><strong>Vélemények</strong>: a vásárlás után kiküldött értékelő levél már megy. Minél több értékelés, annál több csillag jelenik meg a találatok mellett.</li>
          <li><strong>Hivatkozások</strong>: Pokémon TCG Facebook csoportok, fórumok, Árukereső / Árgép (a feedek már készen vannak a Beállításokban) – minden link a boltra erősíti a helyezést.</li>
        </ol>
      </div>`;
    renderLive();
  }

  function readForm(f) {
    const s = { ...settings() };
    for (const k of ["seoTitle", "seoDesc", "seoProductsTitle", "seoProductsDesc", "seoBlogTitle", "seoBlogDesc", "seoImage", "seoGoogle", "seoBing"]) if (f.elements[k]) s[k] = f.elements[k].value.trim();
    s.categories = (s.categories || []).map(c => {
      const t = f.querySelector(`[data-seo-cat-title="${CSS.escape(c.value)}"]`);
      const d = f.querySelector(`[data-seo-cat-desc="${CSS.escape(c.value)}"]`);
      return t || d ? { ...c, seoTitle: t ? t.value.trim() : c.seoTitle, seoDesc: d ? d.value.trim() : c.seoDesc } : c;
    });
    return s;
  }
  function save(f) {
    const ad = A();
    const next = ad.N.sanitizeSettings(readForm(f));
    if (f.elements.seoGoogle.value.trim() && !next.seoGoogle) { ad.toast("A Google ellenőrző kód formátuma nem jó – másold be újra a Search Console-ból.", true); return; }
    ad.state.draft.settings = next;
    ad.saveDraft();
    ad.renderStatus();
    const auto = ad.state.gh.autoPublish && ad.hasAuth();
    ad.toast(ad.isDirty() ? (auto ? "SEO beállítások mentve, publikálás folyamatban…" : "SEO beállítások mentve. Publikáld, hogy élesedjen.") : "Nincs változás.");
    render();
  }
  function livePreview(f, el) {
    const s = readForm(f);
    const name = el?.name;
    if (name) {
      const meta = f.querySelector(`[data-count="${name}"]`);
      if (meta) meta.innerHTML = count((el.value || el.placeholder).length, Number(meta.dataset.lim), Number(meta.dataset.min));
    }
    const home = f.querySelector('[data-serp="home"]');
    if (home && /^seo(Title|Desc)$/.test(name || "")) home.innerHTML = serp({ title: s.seoTitle || DEF.seoTitle(), desc: metaDesc(s.seoDesc || DEF.seoDesc()), path: "/" });
    const prods = f.querySelector('[data-serp="products"]');
    if (prods && /^seoProducts/.test(name || "")) prods.innerHTML = serp({ title: s.seoProductsTitle || DEF.seoProductsTitle(), desc: metaDesc(s.seoProductsDesc || DEF.seoProductsDesc()), path: "/products" });
    if (name === "seoImage") { const img = f.querySelector("[data-seo-og-img]"); if (img) img.src = A().imageUrl(el.value.trim() || "/img/brand/og.jpg"); }
    const note = A().$("[data-seo-note]");
    if (note) note.textContent = "Nem mentett változás";
  }

  /* --- termékszerkesztő: Google-előnézet és SEO mezők --- */
  function editorPreview() {
    const f = A().$("[data-editor-form]");
    const box = A().$("[data-e-serp]");
    if (!f || !box || !f.elements.seoTitle) return;
    const id = A().state.edit?.id || "ID";
    const p = { id, name: f.elements.name.value.trim() || "Termék neve", category: f.elements.category.value, price: Number(f.elements.price.value) || 0,
      description: f.elements.description.value, line: f.elements.line.value, seoTitle: f.elements.seoTitle.value.trim(), seoDesc: f.elements.seoDesc.value.trim() };
    const slug = A().N.urlSlug(f.elements.slug.value) || A().N.urlSlug(p.name) || "termek";
    box.innerHTML = serp({ title: productTitle(p), desc: productDesc(p), path: `/termek/${id}-${slug}` });
    const tc = A().$("[data-e-seo-count=title]");
    if (tc) tc.innerHTML = count(productTitle(p).length, TITLE_MAX, 25);
    const dc = A().$("[data-e-seo-count=desc]");
    if (dc) dc.innerHTML = count(productDesc(p).length, DESC_MAX, 90);
    const pre = A().$("[data-e-slug-pre]");
    if (pre) pre.textContent = `/termek/${id}-`;
  }

  function bind() {
    document.addEventListener("input", e => {
      const f = e.target.closest("[data-seo-form]");
      if (f) return livePreview(f, e.target);
      if (e.target.closest("[data-editor-form]") && /^(name|description|line|seoTitle|seoDesc|slug|price|category)$/.test(e.target.name || "")) editorPreview();
    });
    document.addEventListener("change", e => { if (e.target.closest("[data-editor-form]") && e.target.name === "category") editorPreview(); });
    document.addEventListener("submit", e => {
      const f = e.target.closest("[data-seo-form]");
      if (!f) return;
      e.preventDefault();
      save(f);
    });
    document.addEventListener("click", e => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.matches("[data-seo-live-run]")) return runLiveCheck();
      if (t.matches("[data-seo-ping]")) return pingSearch(t);
      if (t.matches("[data-seo-og]")) {
        const inp = A().$("#seo-seoImage");
        if (inp) { inp.value = t.dataset.seoOg; livePreview(inp.form, inp); }
        return;
      }
      if (t.matches("[data-seo-focus]")) {
        const k = t.dataset.seoFocus;
        const el = k === "cats" ? A().$(".seo-cat") : A().$(`#seo-${k}`);
        if (el) { if (el.tagName === "DETAILS") el.open = true; el.scrollIntoView({ behavior: "smooth", block: "center" }); (el.querySelector?.("input") || el).focus?.({ preventScroll: true }); }
        return;
      }
      if (t.matches("[data-seo-open]")) {
        setTimeout(() => {
          const d = A().$("[data-e-seo]");
          if (d) { d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); }
        }, 120);
      }
    });
  }

  let started = false;
  function start() {
    if (started) return;
    started = true;
    bind();
  }

  window.NSCAdminSeo = { render, start, editorPreview, autoPing, serp };
})();
