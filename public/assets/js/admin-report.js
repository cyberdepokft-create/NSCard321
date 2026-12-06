/* NS Card admin – Kimutatás: forgalom, beszerzési költség, haszon és árrés, havi bontás, legjobban fogyó termékek,
 * készlet előrejelzés (mikor fogy el, mennyit rendelj), beszerzési árak szerkesztése.
 * A beszerzési ár csak a szerveren (adatbázisban) van, a nyilvános katalógusba nem kerül. */
(() => {
  "use strict";
  const A = () => window.NSCAdmin;
  const esc = v => A().esc(v);
  const ft = v => A().fmtFt(v);
  const pct = v => (v == null ? "–" : `${String(v).replace(".", ",")}%`);
  let costs = null;          // {id: {cost, at}}
  let costsLoading = null;
  let report = null;
  let loading = false;
  let error = "";
  let period = "30";
  let custom = { from: "", to: "" };
  let tab = "attekintes";
  let costFilter = "";
  let dirtyCosts = {};

  async function loadCosts(force = false) {
    if (costs && !force) return costs;
    if (costsLoading) return costsLoading;
    costsLoading = A().api("costs").then(d => { costs = d.costs || {}; return costs; }).catch(() => { costs = costs || {}; return costs; }).finally(() => { costsLoading = null; });
    return costsLoading;
  }
  const costOf = id => costs?.[id]?.cost ?? null;

  function range() {
    const now = new Date();
    const day = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const start = new Date(now);
    if (period === "month") { start.setDate(1); return { from: day(start), to: "" }; }
    if (period === "prev") { const s = new Date(now.getFullYear(), now.getMonth() - 1, 1); const e = new Date(now.getFullYear(), now.getMonth(), 1); return { from: day(s), to: day(e) }; }
    if (period === "year") return { from: `${now.getFullYear()}-01-01`, to: "" };
    if (period === "custom" && custom.from) { const e = custom.to ? new Date(custom.to) : null; if (e) e.setDate(e.getDate() + 1); return { from: custom.from, to: e ? day(e) : "" }; }
    start.setDate(start.getDate() - Number(period || 30));
    return { from: day(start), to: "" };
  }
  async function load() {
    if (!A().hasAuth()) { error = "A kimutatáshoz kösd össze a GitHubot (Publikálás menü)."; render(); return; }
    loading = true; error = ""; render();
    try {
      const r = range();
      const [rep] = await Promise.all([A().api(`report?from=${r.from}${r.to ? `&to=${r.to}` : ""}`), loadCosts(true)]);
      report = rep;
    } catch (e) { error = e.nodb ? "A kimutatáshoz adatbázis kell (Cloudflare D1)." : e.message; }
    loading = false;
    render();
  }

  /* havi oszlopdiagram: forgalom és haszon */
  function chart(months) {
    if (!months?.length) return "";
    const max = Math.max(1, ...months.map(m => m.revenue));
    const W = 640, H = 200, pad = 26, bw = (W - pad) / months.length;
    const name = m => ["jan", "feb", "már", "ápr", "máj", "jún", "júl", "aug", "szep", "okt", "nov", "dec"][Number(m.slice(5, 7)) - 1];
    const bars = months.map((m, i) => {
      const x = pad + i * bw + bw * 0.14, w = bw * 0.72;
      const h1 = m.revenue / max * (H - 30), h2 = Math.max(0, m.profit) / max * (H - 30);
      return `<g><title>${esc(m.month)}: ${ft(m.revenue)} forgalom · ${m.orders} rendelés${m.costed ? ` · ${ft(m.profit)} haszon` : ""}</title>
        <rect x="${x}" y="${H - 18 - h1}" width="${w}" height="${Math.max(h1, m.revenue ? 2 : 0)}" rx="4" class="bar-rev"/>
        <rect x="${x + w * 0.22}" y="${H - 18 - h2}" width="${w * 0.56}" height="${h2}" rx="3" class="bar-pro"/>
        <text x="${x + w / 2}" y="${H - 4}" text-anchor="middle">${name(m.month)}</text></g>`;
    }).join("");
    return `<svg class="rep-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Havi forgalom és haszon az elmúlt 12 hónapban"><line x1="${pad}" x2="${W}" y1="${H - 18}" y2="${H - 18}" class="axis"/>${bars}</svg>
      <div class="rep-legend"><span><i class="bar-rev"></i>Forgalom</span><span><i class="bar-pro"></i>Haszon (ahol van beszerzési ár)</span></div>`;
  }

  function kpis(t) {
    const tiles = [
      ["Forgalom", ft(t.revenue), `${t.orders} rendelés · átlag ${ft(t.avgOrder)}`],
      ["Termékbevétel", ft(t.products), `kedvezmény −${ft(t.discounts + t.points)} · szállítás ${ft(t.shipping)}`],
      ["Beszerzési költség", ft(t.cost), t.costCoverage < 100 ? `a termékbevétel ${t.costCoverage}%-ánál ismert` : "minden tételnél ismert"],
      ["Haszon", ft(t.profit), t.vatRate ? `ÁFA nélkül kb. ${ft(t.netProfit)}` : "alanyi adómentes"],
      ["Árrés", pct(t.margin), "a haszon a termékbevétel arányában"]
    ];
    return `<div class="rep-kpis">${tiles.map(([k, v, s], i) => `<div class="rep-kpi${i === 3 ? " hi" : ""}"><span>${k}</span><strong>${v}</strong><small>${esc(s)}</small></div>`).join("")}</div>`;
  }

  function topTable(list, { profit = false } = {}) {
    if (!list?.length) return '<p class="muted">Ebben az időszakban nem volt eladás.</p>';
    return `<div class="rep-wrap"><table class="rep-table"><thead><tr><th>Termék</th><th class="num">Db</th><th class="num">Bevétel</th><th class="num">Haszon</th><th class="num">Árrés</th></tr></thead><tbody>
      ${list.map(p => `<tr><td><button class="link" type="button" data-edit="${p.id}">${esc(p.name)}</button></td><td class="num">${p.qty}</td><td class="num">${ft(p.revenue)}</td><td class="num">${p.costedRevenue ? ft(p.profit) : '<span class="muted">nincs ár</span>'}</td><td class="num">${pct(p.margin)}</td></tr>`).join("")}
    </tbody></table></div>`;
  }

  function forecastTable(list) {
    const rows = (list || []).filter(x => x.sold90 > 0);
    if (!rows.length) return '<p class="muted">Az elmúlt 90 napban még nem volt eladás, amiből előre lehetne jelezni.</p>';
    const urgency = x => x.stock === 0 ? ["out", "Elfogyott"] : x.daysLeft != null && x.daysLeft <= 7 ? ["bad", `${x.daysLeft} nap`] : x.daysLeft != null && x.daysLeft <= 21 ? ["warn", `${x.daysLeft} nap`] : ["ok", x.daysLeft == null ? "–" : `${x.daysLeft} nap`];
    return `<div class="rep-wrap"><table class="rep-table"><thead><tr><th>Termék</th><th class="num">Készlet</th><th class="num">Eladva (30 / 90 nap)</th><th class="num">Napi átlag</th><th>Elfogy</th><th class="num">Rendelj 30 napra</th></tr></thead><tbody>
      ${rows.map(x => { const [cls, txt] = urgency(x); return `<tr><td><button class="link" type="button" data-edit="${x.id}">${esc(x.name)}</button></td><td class="num">${x.stock}</td><td class="num">${x.sold30} / ${x.sold90}</td><td class="num">${String(x.perDay).replace(".", ",")}</td><td><span class="rep-pill ${cls}">${txt}</span></td><td class="num">${x.reorder ? `<strong>${x.reorder} db</strong>${x.cost ? `<small class="muted"> · ${ft(x.reorder * x.cost)}</small>` : ""}` : "–"}</td></tr>`; }).join("")}
    </tbody></table></div><p class="hint">A napi átlag az elmúlt 30 és 90 nap eladásaiból számol (a nagyobbal). A „Rendelj” oszlop annyit mutat, amennyi 30 napra elég a mostani készlet mellé.</p>`;
  }

  function costsEditor() {
    const all = A().products().filter(p => !costFilter || p.name.toLowerCase().includes(costFilter.toLowerCase()));
    const vat = A().state.draft.settings.vatRate !== "AAM";
    return `<div class="rep-costs">
      <div class="rep-costs-bar"><input class="input" type="search" placeholder="Keresés a termékek között" value="${esc(costFilter)}" data-cost-filter><button class="btn btn-primary" type="button" data-cost-save ${Object.keys(dirtyCosts).length ? "" : "disabled"}>Mentés${Object.keys(dirtyCosts).length ? ` (${Object.keys(dirtyCosts).length})` : ""}</button></div>
      <p class="hint">Írd be, mennyiért vetted darabonként${vat ? " (bruttó, ÁFÁ-val, ahogy a számlán van)" : ""}. Ez csak itt, a szerveren tárolódik – a vásárlók nem látják. Az új rendeléseknél a rendelés pillanatában érvényes beszerzési ár számít.</p>
      <div class="rep-wrap"><table class="rep-table"><thead><tr><th>Termék</th><th class="num">Eladási ár</th><th class="num">Beszerzési ár</th><th class="num">Árrés</th></tr></thead><tbody>
      ${all.map(p => {
        const v = p.id in dirtyCosts ? dirtyCosts[p.id] : costOf(p.id);
        const m = v ? Math.round((p.price - v) / p.price * 1000) / 10 : null;
        return `<tr${p.hidden ? ' class="muted"' : ""}><td><span class="rep-pname">${esc(p.name)}</span></td><td class="num">${ft(p.price)}</td>
          <td class="num"><div class="unit-input sm"><input class="input" type="number" min="0" step="1" inputmode="numeric" value="${v ?? ""}" data-cost-id="${p.id}" aria-label="${esc(p.name)} beszerzési ára"><span>Ft</span></div></td>
          <td class="num" data-cost-margin="${p.id}">${m == null ? "–" : `<span class="${m < 10 ? "neg" : m < 25 ? "warnc" : "pos"}">${pct(m)}</span>`}</td></tr>`;
      }).join("")}
      </tbody></table></div></div>`;
  }

  function render() {
    const root = A().$("[data-report]");
    if (!root) return;
    const periods = [["30", "30 nap"], ["month", "Ez a hónap"], ["prev", "Előző hónap"], ["90", "90 nap"], ["year", "Idén"], ["custom", "Egyedi"]];
    const t = report?.totals;
    const tabs = [["attekintes", "Áttekintés"], ["keszlet", "Készlet előrejelzés"], ["arak", `Beszerzési árak${report?.missingCosts?.length ? ` · ${report.missingCosts.length} hiányzik` : ""}`]];
    root.innerHTML = `
      <div class="rep-head">
        <div class="seg rep-periods" role="group" aria-label="Időszak">${periods.map(([k, l]) => `<button type="button" data-rep-period="${k}" aria-pressed="${period === k}">${l}</button>`).join("")}</div>
        ${period === "custom" ? `<div class="rep-custom"><input class="input" type="date" value="${esc(custom.from)}" data-rep-from aria-label="Kezdete"><span>–</span><input class="input" type="date" value="${esc(custom.to)}" data-rep-to aria-label="Vége"><button class="btn btn-ghost btn-sm" type="button" data-rep-apply>Mutasd</button></div>` : ""}
      </div>
      <div class="rep-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-rep-tab="${k}">${l}</button>`).join("")}</div>
      ${error ? `<div class="card"><p class="notice-err">${esc(error)}</p></div>` : ""}
      ${loading && !report ? '<div class="card"><p class="muted"><span class="spin"></span> Számolás…</p></div>' : ""}
      ${report && tab === "attekintes" ? `
        ${kpis(t)}
        ${t.uncosted > 0 ? `<div class="rep-warn">Néhány eladott terméknél nincs megadva beszerzési ár (${ft(t.uncosted)} bevétel), ezeket a haszonból kihagytuk. <button class="btn btn-ghost btn-sm" type="button" data-rep-tab="arak">Beszerzési árak megadása</button></div>` : ""}
        <div class="card"><div class="card-head"><h2>Az elmúlt 12 hónap</h2></div>${chart(report.months)}</div>
        <div class="rep-grid">
          <div class="card"><div class="card-head"><h2>Legjobban fogyó termékek</h2></div>${topTable(report.top)}</div>
          <div class="card"><div class="card-head"><h2>Kategóriák</h2></div>${report.categories.length ? `<div class="rep-wrap"><table class="rep-table"><thead><tr><th>Kategória</th><th class="num">Db</th><th class="num">Bevétel</th><th class="num">Árrés</th></tr></thead><tbody>${report.categories.map(c => `<tr><td>${esc(c.label)}</td><td class="num">${c.qty}</td><td class="num">${ft(c.revenue)}</td><td class="num">${pct(c.margin)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Nincs adat.</p>'}
            ${report.topProfit.length ? `<h3 class="rep-sub">A legtöbb hasznot hozta</h3>${report.topProfit.slice(0, 5).map(p => `<div class="rep-line"><span>${esc(p.name)}</span><strong>${ft(p.profit)}</strong></div>`).join("")}` : ""}
          </div>
        </div>` : ""}
      ${report && tab === "keszlet" ? `<div class="card"><div class="card-head"><h2>Mikor fogy el, mennyit rendelj?</h2></div>${forecastTable(report.forecast)}</div>` : ""}
      ${tab === "arak" ? `<div class="card"><div class="card-head"><h2>Beszerzési árak</h2></div>${costs ? costsEditor() : '<p class="muted"><span class="spin"></span> Betöltés…</p>'}</div>` : ""}`;
  }

  async function saveCosts(btn) {
    const map = { ...dirtyCosts };
    if (!Object.keys(map).length) return;
    if (btn) btn.disabled = true;
    try {
      const d = await A().api("costs", { method: "PUT", body: JSON.stringify({ costs: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v === "" ? null : Number(v)])) }) });
      costs = d.costs || costs;
      dirtyCosts = {};
      A().toast("Beszerzési árak elmentve.");
      load();
    } catch (e) { A().toast(e.message, true); if (btn) btn.disabled = false; }
  }

  /* termékszerkesztő: beszerzési ár mező + árrés */
  async function fillCost(id) {
    const inp = A().$("[data-e-cost]");
    if (!inp) return;
    inp.value = "";
    inp.dataset.orig = "";
    editorMargin();
    if (!A().hasAuth()) { inp.disabled = true; inp.placeholder = "GitHub kell"; return; }
    inp.disabled = false;
    await loadCosts();
    const v = id ? costOf(id) : null;
    inp.value = v ?? "";
    inp.dataset.orig = v ?? "";
    editorMargin();
  }
  function editorMargin() {
    const out = A().$("[data-e-margin]");
    const inp = A().$("[data-e-cost]");
    const price = Number(A().$("#e-price")?.value) || 0;
    const c = Number(inp?.value) || 0;
    if (!out) return;
    if (!c || !price) { out.textContent = "Csak te látod – a haszon kimutatáshoz."; out.className = "hint"; return; }
    const m = Math.round((price - c) / price * 1000) / 10;
    out.textContent = `Árrés: ${pct(m)} · ${ft(price - c)} / db`;
    out.className = `hint ${m < 10 ? "neg" : m < 25 ? "warnc" : "pos"}`;
  }
  async function saveCost(id) {
    const inp = A().$("[data-e-cost]");
    if (!inp || inp.disabled || inp.value === (inp.dataset.orig ?? "")) return;
    try {
      const d = await A().api("costs", { method: "PUT", body: JSON.stringify({ costs: { [id]: inp.value === "" ? null : Number(inp.value) } }) });
      costs = d.costs || costs;
    } catch (e) { A().toast(`A beszerzési ár nem mentődött: ${e.message}`, true); }
  }

  function bind() {
    document.addEventListener("click", e => {
      const t = e.target.closest("button");
      if (!t || !t.closest("[data-report]")) return;
      if (t.dataset.repPeriod) { period = t.dataset.repPeriod; if (period !== "custom") load(); else render(); return; }
      if (t.matches("[data-rep-apply]")) { custom.from = A().$("[data-rep-from]").value; custom.to = A().$("[data-rep-to]").value; if (custom.from) load(); return; }
      if (t.dataset.repTab) { tab = t.dataset.repTab; render(); return; }
      if (t.matches("[data-cost-save]")) saveCosts(t);
    });
    document.addEventListener("input", e => {
      const el = e.target;
      if (el.matches("[data-cost-filter]")) {
        costFilter = el.value;
        const pos = el.selectionStart;
        render();
        const f = A().$("[data-cost-filter]"); f?.focus(); try { f?.setSelectionRange(pos, pos); } catch {}
        return;
      }
      if (el.matches("[data-cost-id]")) {
        const id = Number(el.dataset.costId);
        const orig = costOf(id);
        if (String(orig ?? "") === el.value) delete dirtyCosts[id]; else dirtyCosts[id] = el.value;
        const p = A().byId(id);
        const cell = A().$(`[data-cost-margin="${id}"]`);
        const v = Number(el.value);
        if (cell && p) { const m = v ? Math.round((p.price - v) / p.price * 1000) / 10 : null; cell.innerHTML = m == null ? "–" : `<span class="${m < 10 ? "neg" : m < 25 ? "warnc" : "pos"}">${pct(m)}</span>`; }
        const btn = A().$("[data-cost-save]");
        if (btn) { const n = Object.keys(dirtyCosts).length; btn.disabled = !n; btn.textContent = n ? `Mentés (${n})` : "Mentés"; }
        return;
      }
      if (el.matches("[data-e-cost]") || el.id === "e-price") editorMargin();
    });
  }

  let started = false;
  function start() { if (started) return; started = true; bind(); }
  function renderView() { start(); if (!report && !loading) load(); else render(); }

  window.NSCAdminReport = { render: renderView, start, fillCost, saveCost, loadCosts, costOf: id => costOf(id) };
})();
