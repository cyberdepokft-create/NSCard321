/* NS Card – vásárlói fiók (jelszó nélküli belépés, rendelések, pontok, mentett adatok) és push értesítések. */
(() => {
  "use strict";
  const N = window.NSC;
  if (!N) return;
  const { esc, fmtFt, imageUrl, cart } = N;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const page = document.body.dataset.page;
  const toast = msg => {
    const el = $("[data-toast]");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 3600);
  };
  const fmtPts = n => `${Math.round(Number(n) || 0).toLocaleString("hu-HU")} pont`;
  const fmtDate = iso => { try { return new Date(iso).toLocaleDateString("hu-HU", { year: "numeric", month: "short", day: "numeric" }); } catch { return ""; } };
  const ICO = {
    user: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="2"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 20a2 2 0 0 0 4 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7L12 3Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4V7Z M3 7l9 4 9-4M12 11v10" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="9.5" r="2.5" stroke="currentColor" stroke-width="2"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };

  /* ---------------- fiók adatai (rövid ideig tárolva, hogy ne kérdezzük minden oldalon) ---------------- */
  const KEY = "nsc.acct.v1";
  let acct = null;
  let acctLoaded = false;
  try { const c = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (c && Date.now() - c.at < 5 * 60000) { acct = c.data; acctLoaded = true; } } catch {}
  const remember = data => { acct = data; acctLoaded = true; try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })); } catch {} window.dispatchEvent(new CustomEvent("nsc:account")); };
  const forget = () => { acct = null; acctLoaded = true; try { sessionStorage.removeItem(KEY); } catch {} window.dispatchEvent(new CustomEvent("nsc:account")); };
  let pending = null;
  async function me(force = false) {
    if (acctLoaded && !force) return acct;
    if (pending) return pending;
    pending = (async () => {
      try {
        const res = await fetch("/api/account", { headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin" });
        if (res.status === 401 || res.status === 503) { forget(); return null; }
        const d = await res.json();
        if (d.ok) remember(d); else forget();
        return acct;
      } catch { return acct; } finally { pending = null; }
    })();
    return pending;
  }
  async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(`/api/account${path}`, { method, credentials: "same-origin", headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(d.error || "Valami hiba történt. Próbáld újra."); e.status = res.status; throw e; }
    return d;
  }
  const pointsRules = () => {
    const s = N.settings();
    return { on: (s.loyaltyMode || "points") === "points" && Number(s.pointsRate ?? 1) > 0, rate: Number(s.pointsRate ?? 1), minRedeem: Number(s.pointsMinRedeem ?? 500), maxPercent: Number(s.pointsMaxPercent ?? 50) };
  };
  const earnFor = amount => { const P = pointsRules(); return P.on ? Math.floor(Math.max(0, amount) * P.rate / 100) : 0; };

  /* ---------------- fejléc: fiók ikon, menü és alsó sáv ---------------- */
  function chrome() {
    const act = $(".hdr-actions");
    if (act && !$("[data-acct-link]", act)) {
      const a = document.createElement("a");
      a.className = "icon-btn acct-btn";
      a.href = "/fiok";
      a.dataset.acctLink = "";
      a.setAttribute("aria-label", "Fiókom");
      a.innerHTML = `${ICO.user}<span class="acct-dot" hidden></span>`;
      act.insertBefore(a, act.querySelector(".cart-mini") || act.firstChild);
    }
    const extra = $("[data-menu-extra]");
    if (extra && !$("[data-acct-menu]")) extra.insertAdjacentHTML("beforebegin", `<a href="/fiok" data-acct-menu>Fiókom és pontjaim</a>${pushSupport().any ? '<a href="#" data-push-open>Értesítések</a>' : ""}`);
    const tab = $(".tabbar");
    if (tab && !$("[data-acct-tab]", tab)) {
      tab.insertAdjacentHTML("beforeend", `<a href="/fiok" data-acct-tab${page === "account" ? ' aria-current="page"' : ""}>${ICO.user}<span>Fiók</span></a>`);
      tab.classList.add("tabbar-5");
    }
    const help = $("[data-foot-help]");
    if (help && !$("[data-acct-foot]", help)) help.insertAdjacentHTML("beforeend", `<li data-acct-foot><a href="/fiok">Fiókom és pontjaim</a></li>${pushSupport().any ? '<li><a href="#" data-push-open>Értesítések bekapcsolása</a></li>' : ""}`);
  }
  function chromeState() {
    $$("[data-acct-link]").forEach(a => { a.classList.toggle("on", !!acct); a.setAttribute("aria-label", acct ? `Fiókom (${fmtPts(acct.points)})` : "Belépés / fiókom"); });
  }

  /* ---------------- push értesítések ---------------- */
  const PUSH_KEY = "nsc.push.v1";
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  function pushSupport() {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
    return { ok, iosHint: !ok && isIOS && !standalone(), any: ok || (isIOS && !standalone()) };
  }
  const pushState = () => { try { return JSON.parse(localStorage.getItem(PUSH_KEY) || "null"); } catch { return null; } };
  const b64ToBytes = s => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, c => c.charCodeAt(0)); };
  async function swReg() {
    const reg = await navigator.serviceWorker.getRegistration("/") || await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    return reg;
  }
  async function pushOn(topics) {
    const sup = pushSupport();
    if (!sup.ok) throw new Error(sup.iosHint ? "iPhone-on előbb tedd a boltot a főképernyőre, és onnan nyisd meg." : "Ez a böngésző nem támogatja az értesítéseket.");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error("Az értesítések le vannak tiltva. A böngésző (vagy a telefon) beállításaiban engedélyezheted.");
    const reg = await swReg();
    const keyRes = await fetch("/api/push", { headers: { Accept: "application/json" } });
    const { publicKey, error } = await keyRes.json();
    if (!publicKey) throw new Error(error || "Az értesítések most nem kapcsolhatók be.");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
    const res = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ subscription: sub.toJSON(), topics }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || "Az értesítések most nem kapcsolhatók be.");
    localStorage.setItem(PUSH_KEY, JSON.stringify({ topics, at: Date.now() }));
  }
  async function pushOff() {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) await fetch("/api/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      /* a feliratkozást nem szüntetjük meg teljesen: ha ez admin eszköz is, az új rendelés értesítés maradjon */
    } catch {}
    localStorage.removeItem(PUSH_KEY);
  }
  function pushPanelHTML() {
    const sup = pushSupport();
    const st = pushState();
    const on = !!st && typeof Notification !== "undefined" && Notification.permission === "granted";
    const topics = st?.topics || ["drops", "sales"];
    if (sup.iosHint) return `<div class="push-panel"><p>iPhone-on és iPaden a bolt akkor tud értesítést küldeni, ha a <strong>főképernyőre teszed</strong>:</p>
      <ol class="push-steps"><li>Koppints a Safari alján a <strong>Megosztás</strong> gombra (négyzet felfelé nyíllal).</li><li>Válaszd a <strong>Főképernyőhöz adás</strong> lehetőséget.</li><li>Nyisd meg a boltot a főképernyőről, és itt kapcsold be az értesítéseket.</li></ol></div>`;
    if (!sup.ok) return `<div class="push-panel"><p class="muted">Ez a böngésző nem támogatja az értesítéseket.</p></div>`;
    return `<div class="push-panel" data-push-panel>
      <p>Szólunk a telefonodon, ha megjön egy új szett, újra kapható egy elfogyott termék, vagy akció indul. Bármikor kikapcsolhatod.</p>
      <label class="check"><input type="checkbox" data-push-topic="drops" ${topics.includes("drops") ? "checked" : ""}> <span><strong>Új szettek és beérkezések</strong><small>Megjelenések, előrendelés indulása, újra kapható termékek</small></span></label>
      <label class="check"><input type="checkbox" data-push-topic="sales" ${topics.includes("sales") ? "checked" : ""}> <span><strong>Akciók és kuponok</strong><small>Ritkán, csak ha tényleg megéri</small></span></label>
      <div class="push-actions"><button class="btn btn-primary" type="button" data-push-save>${on ? "Mentés" : `${ICO.bell}Értesítések bekapcsolása`}</button>${on ? '<button class="btn btn-ghost" type="button" data-push-disable>Kikapcsolás</button>' : ""}</div>
      ${on ? '<p class="hint ok-text">Az értesítések be vannak kapcsolva ezen az eszközön.</p>' : ""}
    </div>`;
  }
  function openPush() {
    closePush();
    const box = document.createElement("div");
    box.className = "acct-modal";
    box.dataset.pushModal = "";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Értesítések");
    box.innerHTML = `<div class="acct-modal-card"><div class="acct-modal-head"><strong>${ICO.bell}Értesítések</strong><button class="icon-btn" type="button" data-push-close aria-label="Bezárás">${ICO.close}</button></div>${pushPanelHTML()}</div>`;
    document.body.appendChild(box);
    requestAnimationFrame(() => box.classList.add("show"));
    $("[data-push-close]", box).focus();
  }
  function closePush() { $("[data-push-modal]")?.remove(); }
  async function savePush(btn) {
    const panel = btn.closest("[data-push-panel]");
    const topics = $$("[data-push-topic]", panel).filter(x => x.checked).map(x => x.dataset.pushTopic);
    btn.disabled = true;
    try {
      if (!topics.length) { await pushOff(); toast("Az értesítések kikapcsolva."); }
      else { await pushOn(topics); toast("Kész! Szólunk, ha érkezik valami."); }
      refreshPushViews();
    } catch (e) { toast(e.message); }
    btn.disabled = false;
  }
  function refreshPushViews() {
    const m = $("[data-push-modal] .acct-modal-card");
    if (m) m.innerHTML = `<div class="acct-modal-head"><strong>${ICO.bell}Értesítések</strong><button class="icon-btn" type="button" data-push-close aria-label="Bezárás">${ICO.close}</button></div>${pushPanelHTML()}`;
    const inline = $("[data-acct-push]");
    if (inline) inline.innerHTML = pushPanelHTML();
    homeBanner();
  }
  /* kezdőlapi sáv: csak ha támogatott és még nincs bekapcsolva / nem zárta be */
  function homeBanner() {
    if (page !== "home") return;
    const st = pushState();
    const dismissed = localStorage.getItem("nsc.push.hide") === "1";
    let el = $("[data-push-banner]");
    if (!pushSupport().any || st || dismissed) { el?.remove(); return; }
    if (el) return;
    const anchor = $("[data-follow]")?.closest("section") || $("main .wrap") || $("main");
    if (!anchor) return;
    el = document.createElement("div");
    el.className = "push-banner wrap";
    el.dataset.pushBanner = "";
    el.innerHTML = `<span class="push-banner-ico">${ICO.bell}</span><span><strong>Ne maradj le az új szettekről!</strong><small>Értesítést küldünk, ha megjön egy új kiadás vagy újra kapható valami.</small></span><button class="btn btn-primary btn-sm" type="button" data-push-open>Kérem</button><button class="icon-btn" type="button" data-push-hide aria-label="Elrejtés">${ICO.close}</button>`;
    const main = $("main");
    const firstSection = main?.querySelector("section:nth-of-type(2)") || null;
    if (firstSection) firstSection.before(el); else main?.appendChild(el);
  }

  /* ---------------- fiók oldal ---------------- */
  let view = { step: "email", email: "", sentAt: 0, tab: "orders", busy: false, err: "", delAsk: false };
  const back = () => { const v = new URLSearchParams(location.search).get("vissza") || ""; return /^\/[\w\-/?=&.]*$/.test(v) && !v.startsWith("//") ? v : ""; };

  function loginHTML() {
    const P = pointsRules();
    const perks = [
      P.on ? [ICO.star, "Hűségpontok", `Minden vásárlás után ${P.rate}% visszajár pontban, a következő rendelésnél beváltható.`] : null,
      [ICO.pin, "Mentett szállítási adatok", "Nem kell minden rendelésnél újra beírnod a címed vagy a csomagautomatát."],
      [ICO.box, "Rendeléseid egy helyen", "Állapot, csomagkövetés és újrarendelés egy kattintással."]
    ].filter(Boolean);
    const form = view.step === "code"
      ? `<form class="acct-form" data-acct-code novalidate>
          <p>Elküldtük a belépő linket és kódot ide: <strong>${esc(view.email)}</strong>. Kattints a levélben a gombra, vagy írd be a kódot:</p>
          <div class="field"><label for="acct-code">Belépő kód</label><input class="input code-input" id="acct-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="••••••" required></div>
          ${view.err ? `<p class="notice error" role="alert">${esc(view.err)}</p>` : ""}
          <button class="btn btn-primary btn-block" type="submit" ${view.busy ? "disabled" : ""}>${view.busy ? "Belépés…" : "Belépés"}</button>
          <p class="hint">Nem jött meg? Nézd meg a Promóciók és a Spam mappát is. <button class="link-btn" type="button" data-acct-resend ${Date.now() - view.sentAt < 45000 ? "disabled" : ""}>Új kód kérése</button> · <button class="link-btn" type="button" data-acct-change>Másik e-mail cím</button></p>
        </form>`
      : `<form class="acct-form" data-acct-email novalidate>
          <div class="field"><label for="acct-email">E-mail cím</label><input class="input" id="acct-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" value="${esc(view.email)}" required></div>
          ${view.err ? `<p class="notice error" role="alert">${esc(view.err)}</p>` : ""}
          <button class="btn btn-primary btn-block" type="submit" ${view.busy ? "disabled" : ""}>${view.busy ? "Küldés…" : "Belépő link küldése"}</button>
          <p class="hint">Nem kell jelszó, és regisztrálni sem kell: ha még nincs fiókod, az első belépéssel létrejön. Ha már rendeltél ezzel a címmel, a rendeléseid és a pontjaid is ott lesznek.</p>
        </form>`;
    return `<div class="acct-login">
      <div class="panel acct-card">
        <h2>${view.step === "code" ? "Nézd meg a leveleid" : "Belépés vagy regisztráció"}</h2>
        ${form}
      </div>
      <div class="acct-perks">${perks.map(([i, h, t]) => `<div class="acct-perk"><span>${i}</span><div><strong>${h}</strong><small>${t}</small></div></div>`).join("")}</div>
    </div>`;
  }

  const statusTone = st => ({ done: "ok", shipped: "ok", paid: "info", packed: "info", cancelled: "bad" }[st] || "wait");
  function ordersHTML(a) {
    if (!a.orders.length) return `<div class="empty"><strong>Még nincs rendelésed ezzel a címmel.</strong><a class="btn btn-primary" href="/products">Nézz körül a termékek között</a></div>`;
    return `<div class="acct-orders">${a.orders.map(o => {
      const canReorder = o.lines.some(l => N.byId(l.id) && N.isBuyable(N.byId(l.id)));
      return `<article class="acct-order panel">
        <header><div><strong>${esc(o.id)}</strong><small>${esc(fmtDate(o.createdAt))} · ${esc(o.method || "")}</small></div><span class="pill-st ${statusTone(o.status)}">${esc(o.statusLabel)}</span></header>
        <ul class="acct-lines">${o.lines.map(l => { const p = N.byId(l.id); const img = p?.images?.[0] || l.image; return `<li>${img ? `<img src="${esc(imageUrl(img))}" alt="" width="44" height="44" loading="lazy">` : "<i></i>"}<span>${p ? `<a href="${esc(N.productPath ? N.productPath(p) : `/product?id=${p.id}`)}">${esc(l.name)}</a>` : esc(l.name)}<small>${l.qty} db × ${fmtFt(l.price)}</small></span></li>`; }).join("")}</ul>
        <footer><span class="acct-total">${fmtFt(o.total)}${o.points ? ` <small class="pts-plus">+${fmtPts(o.points)}</small>` : ""}${o.pointsUsed ? ` <small class="muted">(${fmtPts(o.pointsUsed)} beváltva)</small>` : ""}</span>
          <span class="acct-order-btns">${o.trackingUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(o.trackingUrl)}" target="_blank" rel="noopener">Csomagkövetés</a>` : ""}<a class="btn btn-ghost btn-sm" href="${esc(o.track)}">Részletek</a>${canReorder ? `<button class="btn btn-primary btn-sm" type="button" data-reorder="${esc(o.id)}">Újrarendelés</button>` : ""}</span></footer>
      </article>`;
    }).join("")}</div>`;
  }
  function pointsHTML(a) {
    const P = a.rules || pointsRules();
    if (!P.on) return `<div class="panel"><p class="muted">A hűségpont program jelenleg szünetel.${a.points ? ` A meglévő ${fmtPts(a.points)} megmarad.` : ""}</p></div>`;
    const pct = P.minRedeem ? Math.min(100, Math.round(a.points / P.minRedeem * 100)) : 100;
    return `<div class="panel acct-points">
      <div class="pts-head"><span class="pts-big">${Math.round(a.points).toLocaleString("hu-HU")}</span><span>pont<small>= ${fmtFt(a.points)} kedvezmény</small></span></div>
      ${a.points < P.minRedeem ? `<div class="pts-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div><p class="hint">Még ${fmtPts(P.minRedeem - a.points)}, és beválthatod (${fmtPts(P.minRedeem)}-tól).</p>` : `<p class="hint ok-text">A pénztárban beválthatod – a termékek árának legfeljebb ${P.maxPercent}%-áig.</p>`}
      <ul class="pts-how"><li>Minden rendelés után a termékek árának <strong>${P.rate}%-a</strong> jár pontban (1 pont = 1 Ft), a feladáskor írjuk jóvá.</li><li>Beváltás a pénztárban, ha be vagy lépve ezzel az e-mail címmel.</li><li>Lemondott rendelésnél a pont visszakerül.</li></ul>
      <h3>Pontmozgások</h3>
      ${a.ledger.length ? `<ul class="pts-ledger">${a.ledger.map(x => `<li><span>${esc(x.reason)}<small>${esc(fmtDate(x.at))}</small></span><strong class="${x.delta > 0 ? "plus" : "minus"}">${x.delta > 0 ? "+" : "−"}${Math.abs(x.delta).toLocaleString("hu-HU")}</strong></li>`).join("")}</ul>` : '<p class="muted">Még nincs pontmozgás. Az első rendelésed feladásakor jóváírjuk a pontokat.</p>'}
    </div>`;
  }
  function profileHTML(a) {
    const p = a.profile || {};
    const ships = N.shippingMethods();
    const f = (name, label, val, attrs = "", cls = "") => `<div class="field${cls ? ` ${cls}` : ""}"><label for="pf-${name}">${label}</label><input class="input" id="pf-${name}" name="${name}" value="${esc(val || "")}" ${attrs}></div>`;
    return `<form class="panel acct-profile" data-acct-profile novalidate>
      <h3>Elérhetőség</h3>
      <div class="form-grid">${f("name", "Név", a.name, 'autocomplete="name"', "full")}${f("phone", "Telefonszám", a.phone, 'type="tel" autocomplete="tel" inputmode="tel"')}<div class="field"><label>E-mail cím</label><input class="input" value="${esc(a.email)}" disabled></div></div>
      <h3>Alapértelmezett szállítás</h3>
      <div class="options">${ships.map(m => `<label class="option"><input type="radio" name="ship" value="${m.value}" ${(p.ship || ships[0]?.value) === m.value ? "checked" : ""}><span><strong>${esc(m.label)}</strong><small>${esc(m.desc || "")}</small></span><span></span></label>`).join("")}</div>
      <div class="form-grid">${f("zip", "Irányítószám", p.zip, 'inputmode="numeric" maxlength="4" autocomplete="postal-code"', "zip")}${f("city", "Település", p.city, 'autocomplete="address-level2"')}${f("address", "Utca, házszám", p.address, 'autocomplete="street-address"', "full")}${f("locker", "Kedvenc csomagautomata", p.locker, 'placeholder="A pénztárban térképen is kiválaszthatod"', "full")}</div>
      <h3>Számlázás</h3>
      <div class="form-grid">${f("billCompany", "Cégnév (ha cégre kéred)", p.billCompany, 'autocomplete="organization"')}${f("billTax", "Adószám", p.billTax, 'inputmode="numeric" placeholder="12345678-1-12"')}</div>
      <div class="acct-profile-foot"><button class="btn btn-primary" type="submit">Mentés</button><span class="hint">A pénztárban ezekkel töltjük ki az űrlapot. Rendeléskor a megadott adatok automatikusan mentődnek.</span></div>
    </form>
    <div class="panel acct-device"><h3>${ICO.bell}Értesítések ezen az eszközön</h3><div data-acct-push>${pushPanelHTML()}</div></div>
    <div class="panel acct-danger">
      <h3>Fiók törlése</h3>
      <p class="muted">A mentett adataid, a pontjaid és a belépéseid törlődnek. A rendeléseid adatait a számviteli szabályok miatt meg kell őriznünk.</p>
      ${view.delAsk ? `<div class="acct-confirm"><strong>Biztosan törlöd a fiókodat és a ${fmtPts(a.points)}-odat?</strong><span><button class="btn btn-danger btn-sm" type="button" data-acct-delete-yes>Igen, törlöm</button><button class="btn btn-ghost btn-sm" type="button" data-acct-delete-no>Mégse</button></span></div>` : '<button class="btn btn-ghost btn-sm" type="button" data-acct-delete>Fiók törlése</button>'}
    </div>`;
  }
  function dashHTML(a) {
    const first = String(a.name || "").trim().split(/\s+/).slice(-1)[0];
    const tabs = [["orders", `Rendeléseim${a.orders.length ? ` (${a.orders.length})` : ""}`], ["points", "Pontjaim"], ["profile", "Adataim"]];
    return `<div class="acct-dash">
      <div class="acct-hello panel">
        <span class="acct-avatar">${esc((first || a.email)[0]?.toUpperCase() || "?")}</span>
        <div><strong>Szia${first ? `, ${esc(first)}` : ""}!</strong><small>${esc(a.email)}</small></div>
        ${(a.rules || pointsRules()).on ? `<button class="acct-pts-chip" type="button" data-acct-tab="points">${ICO.star}${fmtPts(a.points)}</button>` : ""}
        <button class="btn btn-ghost btn-sm" type="button" data-acct-logout>Kilépés</button>
      </div>
      <div class="acct-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${view.tab === k}" data-acct-tab="${k}">${l}</button>`).join("")}</div>
      <div class="acct-body">${view.tab === "points" ? pointsHTML(a) : view.tab === "profile" ? profileHTML(a) : ordersHTML(a)}</div>
    </div>`;
  }
  async function renderAccount() {
    const box = $("[data-account]");
    if (!box) return;
    const token = new URLSearchParams(location.search).get("belep");
    if (token && !view.verifying) {
      view.verifying = true;
      box.innerHTML = '<div class="empty"><strong>Belépés…</strong></div>';
      try {
        const d = await api("/verify", { method: "POST", body: { token } });
        remember(d);
        const to = back();
        history.replaceState(null, "", "/fiok");
        if (to) { location.href = to; return; }
        toast("Sikeres belépés!");
      } catch (e) { view.err = e.message; history.replaceState(null, "", "/fiok"); }
      view.verifying = false;
    }
    if (!acctLoaded) { box.innerHTML = '<div class="empty"><strong>Betöltés…</strong></div>'; await me(); }
    box.innerHTML = acct ? dashHTML(acct) : loginHTML();
    const h = $("[data-account-title]");
    if (h) h.textContent = acct ? "Fiókom" : "Belépés";
  }

  async function onClick(e) {
    const t = e.target.closest("button, a");
    if (!t) return;
    if (t.matches("[data-push-open]")) { e.preventDefault(); openPush(); return; }
    if (t.matches("[data-push-close]") || (e.target.matches("[data-push-modal]"))) { closePush(); return; }
    if (t.matches("[data-push-save]")) { savePush(t); return; }
    if (t.matches("[data-push-disable]")) { await pushOff(); toast("Az értesítések kikapcsolva."); refreshPushViews(); return; }
    if (t.matches("[data-push-hide]")) { localStorage.setItem("nsc.push.hide", "1"); homeBanner(); return; }
    if (t.matches("[data-acct-tab]")) { view.tab = t.dataset.acctTab; view.delAsk = false; renderAccount(); return; }
    if (t.matches("[data-acct-change]")) { view.step = "email"; view.err = ""; renderAccount(); return; }
    if (t.matches("[data-acct-resend]")) { sendLink(view.email); return; }
    if (t.matches("[data-acct-logout]")) {
      try { await api("/logout", { method: "POST" }); } catch {}
      forget(); view = { ...view, step: "email", tab: "orders" }; renderAccount(); toast("Kiléptél."); return;
    }
    if (t.matches("[data-acct-delete]")) { view.delAsk = true; renderAccount(); return; }
    if (t.matches("[data-acct-delete-no]")) { view.delAsk = false; renderAccount(); return; }
    if (t.matches("[data-acct-delete-yes]")) {
      try { await api("", { method: "DELETE" }); forget(); view.delAsk = false; view.step = "email"; renderAccount(); toast("A fiókodat töröltük."); } catch (err) { toast(err.message); }
      return;
    }
    if (t.matches("[data-reorder]")) {
      const o = acct?.orders.find(x => x.id === t.dataset.reorder);
      if (!o) return;
      let added = 0, missing = 0;
      for (const l of o.lines) { const r = cart.add(l.id, l.qty); if (r.ok || r.reason === "max") added++; else missing++; }
      toast(added ? `${added} tétel a kosárban${missing ? `, ${missing} most nem kapható` : ""}.` : "A rendelés termékei most nem kaphatók.");
      if (added) document.querySelector("[data-open-cart]")?.click();
    }
  }
  async function sendLink(email) {
    view.busy = true; view.err = ""; view.email = email; renderAccount();
    try { await api("/login", { method: "POST", body: { email, back: back() } }); view.step = "code"; view.sentAt = Date.now(); }
    catch (e) { view.err = e.message; }
    view.busy = false;
    await renderAccount();
    $("#acct-code")?.focus();
  }
  async function onSubmit(e) {
    const f = e.target;
    if (f.matches("[data-acct-email]")) {
      e.preventDefault();
      const email = f.elements.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { view.err = "Adj meg érvényes e-mail címet."; view.email = email; renderAccount(); return; }
      sendLink(email);
    } else if (f.matches("[data-acct-code]")) {
      e.preventDefault();
      view.busy = true; view.err = ""; renderAccount();
      try {
        const d = await api("/verify", { method: "POST", body: { email: view.email, code: f.elements.code.value } });
        remember(d);
        view.busy = false;
        const to = back();
        if (to) { location.href = to; return; }
        toast("Sikeres belépés!");
      } catch (err) { view.err = err.message; view.busy = false; }
      renderAccount();
    } else if (f.matches("[data-acct-profile]")) {
      e.preventDefault();
      const v = k => f.elements[k]?.value?.trim?.() ?? "";
      const ship = f.querySelector('input[name="ship"]:checked')?.value || "";
      try {
        const d = await api("", { method: "PUT", body: { name: v("name"), phone: v("phone"), profile: { ship, zip: v("zip"), city: v("city"), address: v("address"), locker: v("locker"), billCompany: v("billCompany"), billTax: v("billTax"), wantCompany: v("billCompany") ? "1" : "0" } } });
        remember(d);
        toast("Elmentve.");
      } catch (err) { toast(err.message); }
    }
  }
  /* az automatikus kódkitöltés (iOS) után azonnal belép */
  function onInput(e) {
    if (e.target.id === "acct-code" && e.target.value.replace(/\D/g, "").length === 6) e.target.form?.requestSubmit?.();
  }

  document.addEventListener("click", onClick);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("input", onInput);
  document.addEventListener("keydown", e => { if (e.key === "Escape") closePush(); });
  window.addEventListener("nsc:account", chromeState);

  function start() {
    chrome();
    homeBanner();
    if (page === "account") renderAccount();
    else me().then(chromeState);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.addEventListener("nsc:catalog", () => { if (page === "account" && acct) renderAccount(); homeBanner(); });

  window.NSCAccount = { me, get: () => acct, earnFor, rules: pointsRules, refresh: () => me(true), openPush, pushSupport, pushState };
})();
