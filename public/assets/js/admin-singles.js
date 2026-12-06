/* NS Card admin – Single kártya gyorsfeltöltő.
 * Keresés név vagy szett + sorszám alapján a TCGdex adatbázisban → kép, név, szett, sorszám, ritkaság kitöltve,
 * javasolt ár a Cardmarket árból (EUR → Ft, felárral), állapot, nyelv, készlet; egymás után több kártya is felvehető. */
(() => {
  "use strict";
  const A = () => window.NSCAdmin;
  const esc = v => A().esc(v);
  const ft = v => A().fmtFt(v);
  const PREF = "nsc.singles.v1";
  const LANGS = [["en", "Angol"], ["ja", "Japán"], ["de", "Német"], ["fr", "Francia"], ["it", "Olasz"], ["es", "Spanyol"]];
  let st = { q: "", lang: "en", setId: "", num: "", results: [], card: null, fx: null, busy: false, err: "", added: [], sets: null };
  let pref = { markup: 10, cond: "NM", stock: 1, variant: "normal", basis: "trend" };
  try { pref = { ...pref, ...JSON.parse(localStorage.getItem(PREF) || "{}") }; } catch {}
  const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch {} };

  const singleCat = () => (A().state.draft.settings.categories || []).find(c => /single|kartya|kártya/i.test(`${c.value} ${c.label}`));
  const eurOf = card => {
    const v = card?.prices?.[pref.variant === "holo" ? "holo" : "normal"] || {};
    return v[pref.basis] || v.trend || v.avg30 || v.avg7 || v.avg || v.low || null;
  };
  const suggested = card => {
    const eur = eurOf(card);
    const rate = st.fx?.rate || 395;
    return eur ? Math.max(100, Math.ceil(eur * rate * (1 + (Number(pref.markup) || 0) / 100) / 10) * 10) : 0;
  };

  async function api(path) { return A().api(`tcg/${path}`); }
  async function loadSets() {
    if (st.sets) return;
    try { st.sets = (await api(`sets?lang=${st.lang}`)).sets || []; } catch { st.sets = []; }
    render();
  }
  async function search() {
    const q = st.setId ? `${st.setId} ${st.num}` : st.q;
    if (!q.trim() || (st.setId && !st.num.trim())) { st.err = st.setId ? "Add meg a kártya sorszámát." : "Írd be a kártya nevét, vagy válassz szettet és sorszámot."; render(); return; }
    st.busy = true; st.err = ""; st.card = null; render();
    try {
      const d = await api(`search?q=${encodeURIComponent(q)}&lang=${st.lang}`);
      st.results = d.cards || [];
      if (!st.results.length) st.err = d.error || "Nincs találat. Próbáld angol névvel (pl. Charizard ex), vagy szett + sorszámmal.";
      if (st.results.length === 1) return pick(st.results[0].id);
    } catch (e) { st.err = e.message; }
    st.busy = false;
    render();
  }
  async function pick(id) {
    st.busy = true; st.err = ""; render();
    try {
      const d = await api(`card?id=${encodeURIComponent(id)}&lang=${st.lang}`);
      st.card = d.card; st.fx = d.fx;
      if (!st.card.variants.normal && (st.card.variants.holo || st.card.variants.reverse)) pref.variant = "holo";
    } catch (e) { st.err = e.message; }
    st.busy = false;
    render();
    A().$("[data-sg-price]")?.focus();
  }

  function productFrom(card, form) {
    const cat = singleCat();
    const no = card.set.official ? `${card.localId}/${card.set.official}` : card.localId;
    const variant = form.elements.variant?.value || "normal";
    const vtxt = variant === "holo" ? " (Holo)" : variant === "reverse" ? " (Reverse Holo)" : "";
    const lang = form.elements.lang.value;
    const langName = (A().N.LANGS || []).find(l => l.value === lang)?.label || "";
    const cond = (A().N.CONDITIONS || []).find(c => c.value === form.elements.cond.value);
    return {
      id: A().nextId(),
      category: cat?.value || "single",
      name: `${card.name}${vtxt} – ${card.set.name} ${no}`.slice(0, 140),
      set: card.set.name,
      cardNo: no,
      rarity: card.rarity,
      condition: form.elements.cond.value,
      lang,
      grade: form.elements.grade.value.trim(),
      price: Number(form.elements.price.value) || 0,
      stock: Math.max(0, Number(form.elements.stock.value) || 0),
      availability: "in_stock",
      images: [card.image],
      line: [card.rarity, cond?.label, langName].filter(Boolean).join(" · "),
      description: `Pokémon TCG single kártya: ${card.name}, ${card.set.name} (${no})${card.rarity ? `, ${card.rarity}` : ""}${vtxt ? `,${vtxt.replace(/[()]/g, "").toLowerCase()} változat` : ""}.\nÁllapot: ${cond ? cond.label : "–"}${langName ? ` · Nyelv: ${langName}` : ""}${form.elements.grade.value.trim() ? ` · Graded: ${form.elements.grade.value.trim()}` : ""}.\nA képen a kártya hivatalos képe látható; a pontos állapotról kérésre fotót küldünk.`,
      flags: []
    };
  }
  async function add(form) {
    const card = st.card;
    if (!card) return;
    /* ha még nincs single kategória, létrehozzuk (a menüben és a szűrőkben is megjelenik) */
    if (!singleCat()) {
      const s = A().state.draft.settings;
      A().state.draft.settings = A().N.sanitizeSettings({ ...s, categories: [...(s.categories || []), { value: "single", label: "Single kártyák", desc: "Egyedi Pokémon TCG kártyák állapot és nyelv szerint." }] });
      A().toast("Létrehoztuk a „Single kártyák” kategóriát.");
    }
    const raw = productFrom(card, form);
    if (!(raw.price > 0)) { A().toast("Adj meg árat.", true); form.elements.price.focus(); return; }
    const p = A().N.sanitizeProduct(raw);
    A().state.draft.products.unshift(p);
    A().saveDraft();
    const cost = form.elements.cost.value;
    if (cost !== "" && A().hasAuth()) A().api("costs", { method: "PUT", body: JSON.stringify({ costs: { [p.id]: Number(cost) } }) }).catch(() => {});
    pref.cond = form.elements.cond.value; pref.stock = Number(form.elements.stock.value) || 1; savePref();
    st.added.unshift({ id: p.id, name: p.name, price: p.price, img: card.thumb });
    st.card = null; st.results = []; st.num = ""; st.q = "";
    A().toast(`Hozzáadva: ${p.name}`);
    A().renderAll();
    render();
    A().$(st.setId ? "[data-sg-num]" : "[data-sg-q]")?.focus();
  }

  function cardForm(c) {
    const sug = suggested(c);
    const eur = eurOf(c);
    const v = c.variants;
    const variants = [v.normal ? ["normal", "Normál"] : null, v.holo ? ["holo", "Holo"] : null, v.reverse ? ["reverse", "Reverse holo"] : null].filter(Boolean);
    const prices = c.prices;
    const row = (k, l) => { const n = prices?.normal?.[k], h = prices?.holo?.[k]; return n || h ? `<tr><td>${l}</td><td>${n ? `${n.toFixed(2)} €` : "–"}</td><td>${h ? `${h.toFixed(2)} €` : "–"}</td></tr>` : ""; };
    return `<form class="sg-card" data-sg-form>
      <img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy">
      <div class="sg-fields">
        <h3>${esc(c.name)}</h3>
        <p class="muted">${esc(c.set.name)} · ${esc(c.localId)}${c.set.official ? `/${c.set.official}` : ""}${c.rarity ? ` · ${esc(c.rarity)}` : ""}${c.illustrator ? ` · ill.: ${esc(c.illustrator)}` : ""}</p>
        ${prices ? `<details class="sg-prices"><summary>Cardmarket árak${prices.updated ? ` (${esc(String(prices.updated).slice(0, 10))})` : ""} – ${eur ? `${eur.toFixed(2)} € ≈ ${ft(eur * (st.fx?.rate || 395))}` : "nincs ár"}</summary>
          <table><thead><tr><th></th><th>Normál</th><th>Holo/reverse</th></tr></thead><tbody>${row("trend", "Trend")}${row("avg30", "30 napos átlag")}${row("avg7", "7 napos átlag")}${row("low", "Legalacsonyabb")}</tbody></table>
          <p class="hint">Árfolyam: 1 € = ${String(st.fx?.rate || 395).replace(".", ",")} Ft (${esc(st.fx?.source || "")}${st.fx?.date ? `, ${esc(st.fx.date)}` : ""}). <a class="link" href="${esc(c.cardmarketUrl)}" target="_blank" rel="noopener">Megnézem a Cardmarketen ↗</a></p></details>` : '<p class="hint">Ehhez a kártyához nincs Cardmarket ár – add meg kézzel.</p>'}
        <div class="form-grid">
          ${variants.length > 1 ? `<div class="field"><label for="sg-var">Változat</label><select class="select" id="sg-var" name="variant" data-sg-pref="variant">${variants.map(([k, l]) => `<option value="${k}" ${pref.variant === k || (k === "reverse" && pref.variant === "holo" && !v.holo) ? "selected" : ""}>${l}</option>`).join("")}</select></div>` : `<input type="hidden" name="variant" value="${variants[0]?.[0] || "normal"}">`}
          <div class="field"><label for="sg-cond">Állapot</label><select class="select" id="sg-cond" name="cond">${(A().N.CONDITIONS || []).map(x => `<option value="${x.value}" ${pref.cond === x.value ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select></div>
          <div class="field"><label for="sg-lang">Nyelv</label><select class="select" id="sg-lang" name="lang">${(A().N.LANGS || []).map(x => `<option value="${x.value}" ${x.value === (st.lang === "ja" ? "ja" : st.lang === "en" ? "en" : st.lang) ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select></div>
          <div class="field"><label for="sg-grade">Gradálás (nem kötelező)</label><input class="input" id="sg-grade" name="grade" maxlength="24" placeholder="pl. PSA 10"></div>
          <div class="field"><label for="sg-markup">Felár a Cardmarkethez</label><div class="unit-input"><input class="input" id="sg-markup" type="number" step="1" value="${Number(pref.markup) || 0}" data-sg-pref="markup"><span>%</span></div></div>
          <div class="field"><label for="sg-price">Eladási ár</label><div class="unit-input"><input class="input" id="sg-price" name="price" type="number" min="0" step="10" value="${sug || ""}" data-sg-price required><span>Ft</span></div>${sug ? `<span class="hint">Javasolt: ${ft(sug)}</span>` : ""}</div>
          <div class="field"><label for="sg-cost">Beszerzési ár (csak te látod)</label><div class="unit-input"><input class="input" id="sg-cost" name="cost" type="number" min="0" step="10"><span>Ft</span></div></div>
          <div class="field"><label for="sg-stock">Készlet</label><div class="unit-input"><input class="input" id="sg-stock" name="stock" type="number" min="0" step="1" value="${Number(pref.stock) || 1}"><span>db</span></div></div>
        </div>
        <div class="sg-actions"><button class="btn btn-primary" type="submit">Hozzáadás a termékekhez</button><button class="btn btn-ghost" type="button" data-sg-back>Másik kártya</button></div>
      </div>
    </form>`;
  }

  function render() {
    const box = A().$("[data-singles]");
    if (!box) return;
    const cat = singleCat();
    const sets = st.sets || [];
    box.innerHTML = `
      <div class="sg-head"><h2>Single kártya felvétele</h2><button class="icon-btn" type="button" data-sg-close aria-label="Bezárás"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
      <div class="sg-body">
        ${!cat ? '<p class="notice-warn">Még nincs „Single kártyák” kategóriád – az első kártya hozzáadásakor létrehozzuk.</p>' : ""}
        <form class="sg-search" data-sg-search>
          <div class="field sg-q"><label for="sg-q">Kártya neve</label><input class="input" id="sg-q" data-sg-q value="${esc(st.q)}" placeholder="pl. Charizard ex, Pikachu" autocomplete="off" ${st.setId ? "disabled" : ""}></div>
          <span class="sg-or">vagy</span>
          <div class="field"><label for="sg-set">Szett</label><input class="input" id="sg-set" list="sg-sets" data-sg-set value="${esc(sets.find(x => x.id === st.setId)?.name || st.setId)}" placeholder="pl. Obsidian Flames" autocomplete="off"><datalist id="sg-sets">${sets.map(x => `<option value="${esc(x.name)}">${esc(x.id)}${x.total ? ` · ${x.total} lap` : ""}</option>`).join("")}</datalist></div>
          <div class="field sg-num"><label for="sg-num">Sorszám</label><input class="input" id="sg-num" data-sg-num value="${esc(st.num)}" placeholder="125" inputmode="numeric"></div>
          <div class="field sg-lang"><label for="sg-dlang">Adatbázis</label><select class="select" id="sg-dlang" data-sg-lang>${LANGS.map(([k, l]) => `<option value="${k}" ${st.lang === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <button class="btn btn-primary" type="submit" ${st.busy ? "disabled" : ""}>${st.busy ? "Keresés…" : "Keresés"}</button>
        </form>
        ${st.err ? `<p class="notice-err">${esc(st.err)}</p>` : ""}
        ${st.card ? cardForm(st.card) : st.results.length ? `<div class="sg-results">${st.results.map(r => `<button type="button" class="sg-res" data-sg-pick="${esc(r.id)}"><img src="${esc(r.image)}" alt="" loading="lazy"><span><strong>${esc(r.name)}</strong><small>${esc(r.set)} · ${esc(r.localId)}</small></span></button>`).join("")}</div>` : !st.busy ? `<p class="hint">Írd be a kártya (angol) nevét, vagy válaszd ki a szettet és írd be a kártya alján lévő sorszámot (pl. 125/197 → 125). Az adatok és a képek a <a class="link" href="https://tcgdex.dev" target="_blank" rel="noopener">TCGdex</a> nyílt adatbázisából jönnek, az ár a Cardmarket trend árából, mai árfolyamon.</p>` : ""}
        ${st.added.length ? `<div class="sg-added"><h3>Most felvett kártyák (${st.added.length})</h3>${st.added.map(a => `<div class="sg-added-row"><img src="${esc(a.img)}" alt=""><span>${esc(a.name)}</span><strong>${ft(a.price)}</strong><button class="btn btn-ghost btn-sm" type="button" data-edit="${a.id}">Szerkesztés</button></div>`).join("")}<p class="hint">A kártyák a piszkozatba kerültek – a publikálással jelennek meg a boltban.</p></div>` : ""}
      </div>`;
  }

  function open() {
    let dlg = A().$("[data-singles-dlg]");
    if (!dlg) {
      dlg = document.createElement("div");
      dlg.className = "sg-dlg";
      dlg.dataset.singlesDlg = "";
      dlg.setAttribute("role", "dialog");
      dlg.setAttribute("aria-modal", "true");
      dlg.setAttribute("aria-label", "Single kártya felvétele");
      dlg.innerHTML = '<div class="sg-panel" data-singles></div>';
      document.body.appendChild(dlg);
    }
    dlg.hidden = false;
    document.body.classList.add("sg-open");
    render();
    loadSets();
    A().$("[data-sg-q]")?.focus();
  }
  function close() {
    const dlg = A().$("[data-singles-dlg]");
    if (dlg) dlg.hidden = true;
    document.body.classList.remove("sg-open");
  }

  function bind() {
    document.addEventListener("click", e => {
      const t = e.target.closest("button");
      if (e.target.matches("[data-singles-dlg]")) { close(); return; }
      if (!t) return;
      if (t.matches("[data-open-singles]")) { open(); return; }
      if (!t.closest("[data-singles]")) return;
      if (t.matches("[data-sg-close]")) { close(); return; }
      if (t.matches("[data-sg-back]")) { st.card = null; render(); return; }
      if (t.dataset.sgPick) { pick(t.dataset.sgPick); return; }
      if (t.matches("[data-edit]")) close();
    });
    document.addEventListener("input", e => {
      const t = e.target;
      if (!t.closest?.("[data-singles]")) return;
      if (t.matches("[data-sg-q]")) st.q = t.value;
      if (t.matches("[data-sg-num]")) st.num = t.value;
      if (t.matches("[data-sg-set]")) {
        const v = t.value.trim().toLowerCase();
        const hit = (st.sets || []).find(x => x.name.toLowerCase() === v || x.id.toLowerCase() === v);
        st.setId = hit ? hit.id : v ? t.value.trim() : "";
        const q = A().$("[data-sg-q]");
        if (q) q.disabled = !!st.setId;
      }
      if (t.dataset.sgPref === "markup") {
        pref.markup = Number(t.value) || 0; savePref();
        const pr = A().$("[data-sg-price]");
        if (pr && st.card) { const s = suggested(st.card); pr.value = s || pr.value; const h = pr.closest(".field").querySelector(".hint"); if (h) h.textContent = s ? `Javasolt: ${ft(s)}` : ""; }
      }
    });
    document.addEventListener("change", e => {
      const t = e.target;
      if (!t.closest?.("[data-singles]")) return;
      if (t.matches("[data-sg-lang]")) { st.lang = t.value; st.sets = null; loadSets(); }
      if (t.dataset.sgPref === "variant") { pref.variant = t.value === "normal" ? "normal" : "holo"; savePref(); const pr = A().$("[data-sg-price]"); const s = suggested(st.card); if (pr && s) pr.value = s; }
    });
    document.addEventListener("submit", e => {
      const f = e.target;
      if (f.matches("[data-sg-search]")) { e.preventDefault(); search(); }
      if (f.matches("[data-sg-form]")) { e.preventDefault(); add(f); }
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !A().$("[data-singles-dlg]")?.hidden && document.body.classList.contains("sg-open")) close(); });
  }

  let started = false;
  function start() { if (started) return; started = true; bind(); }
  start();
  window.NSCAdminSingles = { open, close };
})();
