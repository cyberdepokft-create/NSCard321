/* NS Card admin – Vásárlók és értesítések: push értesítés küldése (új szett, beérkezés, akció), értesítés új rendelésről
 * az admin eszközére, elhagyott kosár emlékeztető (statisztika, beállítások), vásárlói fiókok és hűségpontok. */
(() => {
  "use strict";
  const A = () => window.NSCAdmin;
  const esc = v => A().esc(v);
  const ft = v => A().fmtFt(v);
  const pts = n => `${Math.round(Number(n) || 0).toLocaleString("hu-HU")} pont`;
  const dt = iso => { try { return new Date(iso).toLocaleString("hu-HU", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
  let push = null, carts = null, customers = null, err = {};
  let compose = { topic: "drops", title: "", body: "", url: "/", image: "", pid: "" };
  let sending = null;
  let custQ = "";
  let adjust = null; // email

  const settings = () => A().state.draft.settings;
  async function load(part) {
    if (!A().hasAuth()) { err.all = "Ehhez kösd össze a GitHubot (Publikálás menü)."; render(); return; }
    const jobs = [];
    if (!part || part === "push") jobs.push(A().api("push").then(d => { push = d; delete err.push; }).catch(e => { err.push = e.nodb ? "Adatbázis kell (Cloudflare D1)." : e.message; }));
    if (!part || part === "carts") jobs.push(A().api("carts").then(d => { carts = d; delete err.carts; }).catch(e => { err.carts = e.message; }));
    if (!part || part === "customers") jobs.push(A().api(`customers${custQ ? `?q=${encodeURIComponent(custQ)}` : ""}`).then(d => { customers = d; delete err.customers; }).catch(e => { err.customers = e.message; }));
    await Promise.all(jobs);
    render();
  }

  /* ---------- ezen az eszközön: értesítés új rendelésről ---------- */
  const b64ToBytes = s => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, c => c.charCodeAt(0)); };
  const deviceKey = "nsc.admin.push.v1";
  const deviceOn = () => localStorage.getItem(deviceKey) === "1" && typeof Notification !== "undefined" && Notification.permission === "granted";
  const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  async function deviceToggle(on) {
    try {
      if (!supported()) throw new Error(/iPhone|iPad/.test(navigator.userAgent) ? "iPhone-on előbb tedd az admint a főképernyőre (Megosztás → Főképernyőhöz adás), és onnan nyisd meg." : "Ez a böngésző nem támogatja az értesítéseket.");
      const reg = await navigator.serviceWorker.getRegistration("/") || await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if (on) {
        if (await Notification.requestPermission() !== "granted") throw new Error("Az értesítések le vannak tiltva ebben a böngészőben.");
        const key = push?.publicKey || (await A().api("push")).publicKey;
        const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
        const label = `${/iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : /Mac/.test(navigator.platform) ? "Mac" : "Számítógép"} – ${new Date().toLocaleDateString("hu-HU")}`;
        await A().api("push/device", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON(), label }) });
        localStorage.setItem(deviceKey, "1");
        A().toast("Kész: új rendelésnél értesítést kapsz ezen az eszközön.");
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) await A().api("push/device", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
        localStorage.removeItem(deviceKey);
        A().toast("Ezen az eszközön nem jön több rendelés értesítés.");
      }
      load("push");
    } catch (e) { A().toast(e.message, true); }
  }

  /* ---------- push kampány ---------- */
  function fromProduct(id) {
    const p = A().byId(Number(id));
    if (!p) return;
    const soon = p.availability === "preorder";
    compose.pid = String(p.id);
    compose.title = soon ? `Előrendelhető: ${p.name}` : p.stock > 0 ? `Megérkezett: ${p.name}` : p.name;
    compose.body = `${soon ? "Már előrendelhető" : "Most kapható"} a boltban – ${A().fmtFt(p.price)}.${p.stock > 0 && p.stock <= 5 ? ` Csak ${p.stock} db!` : ""}`;
    compose.url = A().N.productPath ? A().N.productPath(p) : `/product?id=${p.id}`;
    compose.image = p.images?.[0] ? A().imageUrl(p.images[0]) : "";
  }
  async function sendPush(test) {
    if (!compose.title.trim() || !compose.body.trim()) { A().toast("Adj meg címet és szöveget.", true); return; }
    const body = { title: compose.title, body: compose.body, url: compose.url, image: /^https:/.test(compose.image) ? compose.image : "", topic: compose.topic, test };
    if (test) {
      try { const r = await A().api("push/send", { method: "POST", body: JSON.stringify(body) }); A().toast(r.sent ? `Próba elküldve ${r.sent} admin eszközre.` : "Nem sikerült elküldeni a próbát."); }
      catch (e) { A().toast(e.message, true); }
      return;
    }
    const n = compose.topic === "sales" ? push?.sales : push?.drops;
    const ok = await A().confirmDialog({ title: "Értesítés küldése", text: `${n || 0} eszközre megy ki: „${compose.title}”. Biztosan elküldöd?`, yes: "Küldés", danger: false });
    if (!ok) return;
    sending = { sent: 0, total: n || 0, campaign: "" };
    render();
    try {
      for (let i = 0; i < 100; i++) {
        const r = await A().api("push/send", { method: "POST", body: JSON.stringify({ ...body, campaign: sending.campaign }) });
        sending.campaign = r.campaign;
        sending.sent += r.sent || 0;
        render();
        if (r.done) break;
      }
      A().toast(`Elküldve: ${sending.sent} eszközre.`);
      compose = { topic: compose.topic, title: "", body: "", url: "/", image: "", pid: "" };
    } catch (e) { A().toast(e.message, true); }
    sending = null;
    load("push");
  }

  /* publikálás után: új vagy újra kapható termék → felajánljuk az értesítést */
  async function suggestPush({ back = [], fresh = [] }) {
    try {
      const st = push || await A().api("push");
      push = st;
      if (!st?.drops) return;
      const ids = [...fresh, ...back];
      const p = A().byId(ids[0]);
      if (!p) return;
      const names = ids.map(id => A().byId(id)?.name).filter(Boolean);
      const ok = await A().confirmDialog({ title: "Szóljunk a vásárlóknak?", text: `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` és még ${names.length - 3}` : ""} – ${fresh.length ? "új" : "újra kapható"}. ${st.drops} eszközre küldhetsz értesítést.`, yes: "Értesítés megírása", danger: false });
      if (!ok) return;
      compose.topic = "drops";
      fromProduct(p.id);
      if (names.length > 1) { compose.title = fresh.length ? `Új termékek: ${names.length} db` : `Újra kapható: ${names.length} termék`; compose.body = `${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`; compose.url = "/products"; }
      A().go("vasarlok");
    } catch {}
  }

  /* ---------- beállítások (a katalógusba kerülnek, publikálással élesednek) ---------- */
  function saveSettings(form) {
    const s = { ...settings() };
    const fd = new FormData(form);
    for (const [k, v] of fd.entries()) s[k] = v;
    form.querySelectorAll("input[type=checkbox][name]").forEach(x => { s[x.name] = x.checked; });
    A().state.draft.settings = A().N.sanitizeSettings(s);
    A().saveDraft();
    A().renderStatus();
    A().toast(A().isDirty() ? (A().state.gh.autoPublish && A().hasAuth() ? "Mentve, publikálás folyamatban…" : "Mentve. Publikáld, hogy élesedjen.") : "Nincs változás.");
    render();
  }

  /* ---------- nézet ---------- */
  function pushCard() {
    if (err.push) return `<div class="card"><div class="card-head"><h2>Push értesítések</h2></div><p class="notice-err">${esc(err.push)}</p></div>`;
    const p = push || {};
    const prods = A().products().filter(x => !x.hidden).sort((a, b) => b.id - a.id).slice(0, 80);
    return `<div class="card gr-push">
      <div class="card-head"><h2>Push értesítések</h2><span class="hint">${p.total ?? "…"} eszköz</span></div>
      <div class="gr-stats"><div><strong>${p.drops ?? "–"}</strong><span>új szett / beérkezés</span></div><div><strong>${p.sales ?? "–"}</strong><span>akciók</span></div><div><strong>${p.admins ?? "–"}</strong><span>admin eszköz</span></div></div>
      <label class="toggle gr-device"><input type="checkbox" data-gr-device ${deviceOn() ? "checked" : ""}><span class="switch"></span><span><strong>Értesítés új rendelésről ezen az eszközön</strong><small>Rendeléskor (kártyás fizetésnél a fizetés után) azonnal jelez a telefonod vagy a géped.</small></span></label>
      <form class="gr-compose" data-gr-compose>
        <h3>Új értesítés</h3>
        <div class="form-grid">
          <div class="field"><label for="gr-topic">Kinek</label><select class="select" id="gr-topic" name="topic"><option value="drops" ${compose.topic === "drops" ? "selected" : ""}>Új szettek és beérkezések (${p.drops ?? 0})</option><option value="sales" ${compose.topic === "sales" ? "selected" : ""}>Akciók és kuponok (${p.sales ?? 0})</option></select></div>
          <div class="field"><label for="gr-prod">Termékről (kitölti a többit)</label><select class="select" id="gr-prod" data-gr-prod><option value="">– válassz terméket –</option>${prods.map(x => `<option value="${x.id}" ${compose.pid === String(x.id) ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
          <div class="field full"><label for="gr-title">Cím</label><input class="input" id="gr-title" name="title" maxlength="80" value="${esc(compose.title)}" placeholder="Pl. Megérkezett az Ascended Heroes!"></div>
          <div class="field full"><label for="gr-body">Szöveg</label><textarea class="textarea" id="gr-body" name="body" rows="2" maxlength="220" placeholder="Pl. Boosterek és ETB-k készleten – amíg a készlet tart.">${esc(compose.body)}</textarea></div>
          <div class="field"><label for="gr-url">Hova vigyen</label><input class="input" id="gr-url" name="url" value="${esc(compose.url)}" placeholder="/products"></div>
          <div class="field"><label for="gr-img">Kép (nem kötelező)</label><input class="input" id="gr-img" name="image" value="${esc(compose.image)}" placeholder="https://…"></div>
        </div>
        <div class="gr-preview"><img src="/favicon-192.png" alt=""><div><strong>${esc(compose.title || "Cím")}</strong><span>${esc(compose.body || "Az értesítés szövege")}</span></div>${/^https:/.test(compose.image) ? `<img class="gr-prev-img" src="${esc(compose.image)}" alt="">` : ""}</div>
        ${sending ? `<p class="hint"><span class="spin"></span> Küldés… ${sending.sent} / ${sending.total}</p>` : ""}
        <div class="gr-actions"><button class="btn btn-ghost" type="button" data-gr-test ${sending ? "disabled" : ""}>Próba a saját eszközeimre</button><button class="btn btn-primary" type="submit" ${sending || !(compose.topic === "sales" ? p.sales : p.drops) ? "disabled" : ""}>Küldés mindenkinek</button></div>
        <p class="hint">A vásárlók a boltban (a kezdőlapon, a menüben és a fiókjukban) kapcsolhatják be. iPhone-on akkor működik, ha a boltot a főképernyőre tették. Publikálás után, ha új vagy újra kapható termék van, magától felajánljuk.</p>
      </form>
    </div>`;
  }
  function cartsCard() {
    const s = settings();
    const c = carts || {};
    return `<div class="card">
      <div class="card-head"><h2>Elhagyott kosár emlékeztető</h2>${s.cartReminder !== false ? '<span class="pill in">Bekapcsolva</span>' : '<span class="pill out">Kikapcsolva</span>'}</div>
      ${err.carts ? `<p class="notice-err">${esc(err.carts)}</p>` : `<div class="gr-stats"><div><strong>${c.saved ?? "–"}</strong><span>mentett kosár (30 nap)</span></div><div><strong>${c.reminded ?? "–"}</strong><span>emlékeztető ment ki</span></div><div><strong>${c.recovered ?? "–"}</strong><span>visszahozott rendelés</span></div><div><strong>${c.recoveredRevenue != null ? ft(c.recoveredRevenue) : "–"}</strong><span>visszahozott forgalom</span></div></div>`}
      <form class="gr-settings" data-gr-settings>
        <label class="check"><input type="checkbox" name="cartReminder" ${s.cartReminder !== false ? "checked" : ""}> <span>Emlékeztető küldése, ha a pénztárban megadott e-mail címmel nem rendelnek</span></label>
        <div class="form-grid">
          <div class="field"><label for="gr-ch">Ennyi idő után</label><div class="unit-input"><input class="input" id="gr-ch" name="cartReminderHours" type="number" min="1" max="72" value="${s.cartReminderHours ?? 3}"><span>óra</span></div></div>
          <div class="field"><label for="gr-cp">Kupon a levélben</label><div class="unit-input"><input class="input" id="gr-cp" name="cartCouponPercent" type="number" min="0" max="30" value="${s.cartCouponPercent ?? 0}"><span>%</span></div><span class="hint">0 = kupon nélkül</span></div>
          <div class="field"><label for="gr-cd">A kupon érvényes</label><div class="unit-input"><input class="input" id="gr-cd" name="cartCouponDays" type="number" min="1" max="14" value="${s.cartCouponDays ?? 3}"><span>nap</span></div></div>
        </div>
        <p class="hint">Egy kosárra egy levél megy (a beállított idő után, ha addig nem rendelt), benne egy link, ami visszatölti a kosarat. A pénztárban jelezzük, és egy pipával kikapcsolható; a levélben is van leiratkozás. 7 napnál régebbi kosárra nem megy levél.</p>
        <button class="btn btn-primary btn-sm" type="submit">Mentés</button>
      </form>
      ${c.recent?.length ? `<details class="gr-list"><summary>Legutóbbi kosarak (${c.recent.length})</summary><div class="rep-wrap"><table class="rep-table"><thead><tr><th>Vásárló</th><th class="num">Érték</th><th>Utoljára</th><th>Állapot</th></tr></thead><tbody>
        ${c.recent.map(x => `<tr><td>${esc(x.name || x.email)}<small class="muted"> ${esc(x.name ? x.email : "")}</small></td><td class="num">${ft(x.total)}</td><td>${esc(dt(x.updatedAt))}</td><td>${x.recovered ? `<span class="rep-pill ok">Visszahozva: ${esc(x.recovered)}</span>` : x.orderedAt ? '<span class="rep-pill ok">Rendelt</span>' : x.optout ? '<span class="rep-pill">Nem kér levelet</span>' : x.remindedAt ? `<span class="rep-pill warn">Emlékeztetve${x.coupon ? ` (${esc(x.coupon)})` : ""}</span>` : '<span class="rep-pill">Várakozik</span>'}</td></tr>`).join("")}
      </tbody></table></div></details>` : ""}
    </div>`;
  }
  function pointsCard() {
    const s = settings();
    const mode = s.loyaltyMode || "points";
    const c = customers || {};
    return `<div class="card">
      <div class="card-head"><h2>Vásárlói fiókok és hűségpontok</h2></div>
      ${err.customers ? `<p class="notice-err">${esc(err.customers)}</p>` : `<div class="gr-stats"><div><strong>${c.totals?.customers ?? "–"}</strong><span>vásárló</span></div><div><strong>${c.totals?.accounts ?? "–"}</strong><span>belépett már</span></div><div><strong>${c.totals ? pts(c.totals.points) : "–"}</strong><span>kint lévő pont (= ${c.totals ? ft(c.totals.points) : "–"})</span></div></div>`}
      <form class="gr-settings" data-gr-settings>
        <div class="field"><span class="label">Hűségprogram</span><div class="segmented"><label><input type="radio" name="loyaltyMode" value="points" ${mode === "points" ? "checked" : ""}><span>Gyűjthető pontok</span></label><label><input type="radio" name="loyaltyMode" value="coupon" ${mode === "coupon" ? "checked" : ""}><span>Egyszeri kupon</span></label><label><input type="radio" name="loyaltyMode" value="off" ${mode === "off" ? "checked" : ""}><span>Ki</span></label></div></div>
        <div class="form-grid">
          <div class="field"><label for="gr-pr">Visszajár pontban</label><div class="unit-input"><input class="input" id="gr-pr" name="pointsRate" type="number" min="0" max="20" value="${s.pointsRate ?? 1}"><span>%</span></div><span class="hint">1% = 100 Ft után 1 pont (1 pont = 1 Ft)</span></div>
          <div class="field"><label for="gr-pm">Beváltható ettől</label><div class="unit-input"><input class="input" id="gr-pm" name="pointsMinRedeem" type="number" min="0" step="50" value="${s.pointsMinRedeem ?? 500}"><span>pont</span></div></div>
          <div class="field"><label for="gr-px">Legfeljebb a termékek</label><div class="unit-input"><input class="input" id="gr-px" name="pointsMaxPercent" type="number" min="1" max="100" value="${s.pointsMaxPercent ?? 50}"><span>%-a</span></div></div>
          <div class="field"><label for="gr-pw">Ajándék az első belépéskor</label><div class="unit-input"><input class="input" id="gr-pw" name="pointsWelcome" type="number" min="0" step="50" value="${s.pointsWelcome ?? 0}"><span>pont</span></div></div>
        </div>
        <p class="hint">A pont a rendelés feladásakor (vagy teljesítésekor) jár, a termékek kedvezmények utáni árából; lemondáskor visszavonjuk, a beváltott pont pedig visszakerül. Beváltani a pénztárban lehet, belépve, a fiók e-mail címével. Az egyszeri kupon (${s.loyaltyPercent ?? 5}%, Beállítások → Hűségkupon) helyett jár.</p>
        <button class="btn btn-primary btn-sm" type="submit">Mentés</button>
      </form>
      <div class="gr-cust">
        <div class="gr-cust-bar"><input class="input" type="search" placeholder="Vásárló keresése (név, e-mail)" value="${esc(custQ)}" data-gr-cust-q></div>
        ${c.customers?.length ? `<div class="rep-wrap"><table class="rep-table"><thead><tr><th>Vásárló</th><th class="num">Rendelés</th><th class="num">Költött</th><th class="num">Pont</th><th></th></tr></thead><tbody>
          ${c.customers.map(x => `<tr><td>${esc(x.name || "–")}<small class="muted"> ${esc(x.email)}</small>${x.lastLogin ? ' <span class="rep-pill ok">fiók</span>' : ""}</td><td class="num">${x.orders}</td><td class="num">${ft(x.spent)}</td><td class="num"><strong>${x.points.toLocaleString("hu-HU")}</strong></td><td class="num"><button class="btn btn-ghost btn-sm" type="button" data-gr-adjust="${esc(x.email)}">± pont</button></td></tr>
            ${adjust === x.email ? `<tr class="gr-adj"><td colspan="5"><form data-gr-adjform="${esc(x.email)}" class="gr-adj-form"><input class="input" name="delta" type="number" step="1" placeholder="+500 vagy -200" required aria-label="Pont változás"><input class="input" name="reason" maxlength="100" placeholder="Indoklás (pl. nyereményjáték)" aria-label="Indoklás"><button class="btn btn-primary btn-sm" type="submit">Mentés</button><button class="btn btn-ghost btn-sm" type="button" data-gr-adjust="">Mégse</button></form></td></tr>` : ""}`).join("")}
        </tbody></table></div>` : `<p class="muted">${customers ? "Még nincs vásárló. Az első rendelés után itt jelenik meg." : "Betöltés…"}</p>`}
      </div>
    </div>`;
  }

  function render() {
    const root = A().$("[data-growth]");
    if (!root) return;
    if (err.all) { root.innerHTML = `<div class="card"><p class="notice-err">${esc(err.all)}</p></div>`; return; }
    root.innerHTML = `<div class="gr-grid"><div class="gr-col">${pushCard()}</div><div class="gr-col">${cartsCard()}${pointsCard()}</div></div>`;
  }

  function bind() {
    document.addEventListener("change", e => {
      const t = e.target;
      if (!t.closest("[data-growth]")) return;
      if (t.matches("[data-gr-device]")) { deviceToggle(t.checked); return; }
      if (t.matches("[data-gr-prod]")) { if (t.value) fromProduct(t.value); else compose.pid = ""; render(); return; }
      if (t.closest("[data-gr-compose]") && t.name === "topic") { compose.topic = t.value; render(); }
    });
    document.addEventListener("input", e => {
      const t = e.target;
      if (!t.closest("[data-growth]")) return;
      const f = t.closest("[data-gr-compose]");
      if (f && ["title", "body", "url", "image"].includes(t.name)) {
        compose[t.name] = t.value;
        const pv = A().$(".gr-preview");
        if (pv) pv.innerHTML = `<img src="/favicon-192.png" alt=""><div><strong>${esc(compose.title || "Cím")}</strong><span>${esc(compose.body || "Az értesítés szövege")}</span></div>${/^https:/.test(compose.image) ? `<img class="gr-prev-img" src="${esc(compose.image)}" alt="">` : ""}`;
        return;
      }
      if (t.matches("[data-gr-cust-q]")) {
        custQ = t.value;
        clearTimeout(bind.t);
        bind.t = setTimeout(async () => { await load("customers"); const q = A().$("[data-gr-cust-q]"); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 350);
      }
    });
    document.addEventListener("submit", async e => {
      const f = e.target;
      if (!f.closest("[data-growth]")) return;
      e.preventDefault();
      if (f.matches("[data-gr-compose]")) return sendPush(false);
      if (f.matches("[data-gr-settings]")) return saveSettings(f);
      if (f.matches("[data-gr-adjform]")) {
        try {
          await A().api("points", { method: "POST", body: JSON.stringify({ email: f.dataset.grAdjform, delta: Number(f.elements.delta.value), reason: f.elements.reason.value }) });
          A().toast("A pontok módosítva.");
          adjust = null;
          load("customers");
        } catch (er) { A().toast(er.message, true); }
      }
    });
    document.addEventListener("click", e => {
      const t = e.target.closest("button");
      if (!t || !t.closest("[data-growth]")) return;
      if (t.matches("[data-gr-test]")) return sendPush(true);
      if (t.dataset.grAdjust !== undefined) { adjust = t.dataset.grAdjust || null; render(); A().$(`[data-gr-adjform] input`)?.focus(); }
    });
  }

  let started = false;
  function start() { if (started) return; started = true; bind(); }
  function renderView() { start(); render(); load(); }

  window.NSCAdminGrowth = { render: renderView, start, suggestPush };
})();
