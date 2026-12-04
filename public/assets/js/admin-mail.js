/* NS Card – admin: levelezés. A bolt Gmail fiókjának levelei (beérkezett, elküldött, csillagozott, spam, kuka…),
 * olvasás, keresés, csatolmányok, írás/válasz/továbbítás másolattal, titkos másolattal, csatolmánnyal,
 * aláírással és sablonokkal. A szerver oldal: functions/api/admin/[[path]].js → lib/mailbox.js, lib/imap.js. */
(() => {
  "use strict";
  const A = window.NSCAdmin;
  if (!A) return;
  const { $, $$, esc, toast, confirmDialog, api, state } = A;

  const M = {
    folders: null, folder: "INBOX", user: "", page: 0, q: "", list: null, total: 0, loading: false, err: null,
    open: null, openUid: 0, msgErr: null, msgLoading: false, showImages: false, contact: null,
    settings: null, tab: "mail", compose: null, at: 0, unseen: 0
  };
  const DRAFT_KEY = "nsc.mail.draft.v1";
  const MAX_BYTES = 18 * 1024 * 1024;

  const ICO = {
    pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13h4l1.5 3h5L16 13h4M5 5h14l1 8v6H4v-6l1-8Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    sent: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-6 16-3-7-7-1Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    starOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    draft: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm7 0v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    all: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    junk: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3 19h18L12 3Zm0 6v5m0 3h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    label: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h11l5 7-5 7H4V5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    reply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 8 5 12l5 4M5 12h9a5 5 0 0 1 5 5v1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    replyAll: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8 3 12l5 4M13 8l-5 4 5 4M8 12h7a5 5 0 0 1 5 5v1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    fwd: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 8 5 4-5 4M19 12h-9a5 5 0 0 0-5 5v1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    unread: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    img: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="10" r="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="m4 18 5-5 4 4 3-3 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm7 0v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'
  };
  const FOLDER_ICO = { inbox: ICO.inbox, sent: ICO.sent, flagged: ICO.star, drafts: ICO.draft, all: ICO.all, junk: ICO.junk, trash: ICO.trash };

  /* ---------- segédek ---------- */
  const fmtSize = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace(".", ",")} MB` : n >= 1024 ? `${Math.round(n / 1024)} kB` : `${n} B`);
  function when(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" });
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "tegnap";
    return d.toLocaleDateString("hu-HU", d.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
  }
  const whenLong = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("hu-HU", { year: "numeric", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" }); };
  const who = a => (a ? a.name || a.addr : "");
  const addrStr = list => (list || []).map(a => (a.name ? `${a.name} <${a.addr}>` : a.addr)).join(", ");
  const initial = a => (who(a).replace(/[^\p{L}\p{N}]/gu, "")[0] || "?").toUpperCase();
  const hue = s => [...String(s || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 210);
  const firstName = full => { const parts = String(full || "").trim().split(/\s+/).filter(Boolean); return parts.length ? parts[parts.length - 1] : ""; };
  const folderObj = () => (M.folders || []).find(f => f.id === M.folder) || { id: M.folder, role: M.folder === "INBOX" ? "inbox" : "", label: M.folder };
  const isSentFolder = () => folderObj().role === "sent" || folderObj().role === "drafts";

  /* a levél HTML-jéből biztonságos tartalom (idézéshez és megjelenítéshez) */
  function cleanDoc(html) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    doc.querySelectorAll("script, iframe, object, embed, form, base, meta[http-equiv], link[rel=import]").forEach(n => n.remove());
    doc.querySelectorAll("*").forEach(el => {
      for (const at of [...el.attributes]) {
        if (/^on/i.test(at.name)) el.removeAttribute(at.name);
        else if (/^(href|src|action|formaction|xlink:href)$/i.test(at.name) && /^\s*(javascript|vbscript|data:text\/html)/i.test(at.value)) el.removeAttribute(at.name);
      }
    });
    return doc;
  }
  const textToHtml = t => esc(String(t || "")).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, "<br>");

  /* ---------- adatok ---------- */
  async function loadFolders() {
    try {
      const r = await api("mail/folders");
      M.folders = r.folders; M.user = r.user; M.err = null;
      const inbox = r.folders.find(f => f.role === "inbox");
      setBadge(inbox?.unseen || 0);
      if (!r.folders.some(f => f.id === M.folder)) M.folder = inbox?.id || "INBOX";
    } catch (e) { M.err = e; }
  }
  async function loadList({ more = false } = {}) {
    M.loading = true;
    if (!more) { M.page = 0; }
    renderList();
    try {
      const r = await api(`mail/list?folder=${encodeURIComponent(M.folder)}&page=${M.page}&q=${encodeURIComponent(M.q)}`);
      M.list = more && M.list ? [...M.list, ...r.items.filter(x => !M.list.some(y => y.uid === x.uid))] : r.items;
      M.total = r.total; M.err = null; M.at = Date.now();
    } catch (e) { M.err = e; if (!more) M.list = []; }
    M.loading = false;
    renderList();
  }
  async function openMessage(uid) {
    M.openUid = uid; M.open = null; M.msgErr = null; M.msgLoading = true; M.showImages = false; M.contact = null;
    renderReader(); document.body.classList.add("mail-reading");
    try {
      const msg = await api(`mail/message?folder=${encodeURIComponent(M.folder)}&uid=${uid}`);
      if (M.openUid !== uid) return;
      M.open = msg;
      const row = (M.list || []).find(x => x.uid === uid);
      if (row && !row.seen) { row.seen = true; const f = folderObj(); if (f.role === "inbox" && f.unseen) { f.unseen--; setBadge(f.unseen); } renderFolders(); }
      renderList();
      const peer = isSentFolder() ? msg.to?.[0] : msg.from?.[0];
      if (peer?.addr) api(`mail/contact?email=${encodeURIComponent(peer.addr)}`).then(c => { if (M.openUid === uid) { M.contact = c; renderContact(); } }).catch(() => {});
    } catch (e) { M.msgErr = e; }
    M.msgLoading = false;
    renderReader();
  }
  async function loadSettings() {
    if (M.settings) return M.settings;
    try { M.settings = await api("mail/settings"); } catch (e) { M.settings = { signature: "", signatureOn: true, templates: [] }; toast(e.message, true); }
    return M.settings;
  }
  function setBadge(n) {
    M.unseen = n;
    $$("[data-nav-mail]").forEach(b => { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); });
    $$("[data-nav-mail-dot]").forEach(b => { b.hidden = !n; });
  }

  /* ---------- megjelenítés ---------- */
  function render() {
    const root = $("[data-mail]");
    if (!root) return;
    if (!root.dataset.ready) {
      root.dataset.ready = "1";
      root.innerHTML = `
        <div class="mail" data-mail-root>
          <aside class="mail-side">
            <button class="btn btn-primary mail-new" type="button" data-mail-compose>${ICO.pen}<span>Új levél</span></button>
            <nav class="mail-folders" data-mail-folders aria-label="Mappák"></nav>
            <button class="mail-setlink" type="button" data-mail-tab="settings">${ICO.gear}<span>Aláírás és sablonok</span></button>
          </aside>
          <section class="mail-listpane" aria-label="Levelek">
            <form class="mail-search" data-mail-search role="search">
              <span class="mail-search-ico">${ICO.search}</span>
              <input class="input" type="search" name="q" placeholder="Keresés: név, tárgy, from:anna, has:attachment…" aria-label="Keresés a levelekben" autocomplete="off">
              <button class="icon-btn" type="button" data-mail-refresh aria-label="Frissítés" title="Frissítés">${ICO.refresh}</button>
            </form>
            <div class="mail-list" data-mail-list></div>
          </section>
          <article class="mail-reader" data-mail-reader aria-live="polite"></article>
          <section class="mail-settings" data-mail-settings hidden></section>
        </div>
        <div class="mail-compose" data-mail-composer hidden role="dialog" aria-modal="true" aria-labelledby="mc-title"></div>`;
      bind(root);
    }
    renderFolders();
    if (M.tab === "settings") { showSettings(); return; }
    if (!M.folders || !M.list || Date.now() - M.at > 60000) refresh();
    else { renderList(); renderReader(); }
  }
  async function refresh() {
    if (!M.folders) { renderList(); await loadFolders(); renderFolders(); }
    if (M.err && !M.folders) { renderList(); return; }
    await loadList();
  }

  function renderFolders() {
    const box = $("[data-mail-folders]");
    if (!box) return;
    if (!M.folders) { box.innerHTML = M.err ? "" : '<span class="mail-skel"></span><span class="mail-skel"></span><span class="mail-skel"></span>'; return; }
    box.innerHTML = M.folders.map(f => `
      <button type="button" class="mail-folder${f.id === M.folder && M.tab === "mail" ? " on" : ""}" data-mail-folder="${esc(f.id)}" ${f.id === M.folder ? 'aria-current="true"' : ""}>
        ${FOLDER_ICO[f.role] || ICO.label}<span>${esc(f.label)}</span>${f.unseen ? `<b>${f.unseen}</b>` : ""}
      </button>`).join("");
  }

  function setupHTML(e) {
    if (e?.notoken || e?.status === 401) return `<div class="setup"><h2>Belépés szükséges</h2><p class="muted">A levelezés a szerveres (Cloudflare) belépéssel működik.</p></div>`;
    if (e?.local) return `<div class="setup"><h2>Csak az élő boltban érhető el</h2><p class="muted">A levelezés a Cloudflare-en futó webshopban (nscard.hu) működik.</p></div>`;
    return `<div class="setup"><h2>A levelek most nem tölthetők be</h2><p class="muted">${esc(e?.message || "Ismeretlen hiba")}</p>
      <p class="muted">A levelezés a bolt Gmail fiókját használja ugyanazzal az alkalmazásjelszóval, amivel a webshop leveleket küld (Cloudflare: <code>SMTP_USER</code>, <code>SMTP_PASS</code>). Az IMAP a Gmailben alapból be van kapcsolva.</p>
      <button class="btn btn-ghost btn-sm" type="button" data-mail-retry>Újrapróbálás</button></div>`;
  }

  function renderList() {
    const box = $("[data-mail-list]");
    if (!box) return;
    const f = folderObj();
    if (M.err && !(M.list || []).length) { box.innerHTML = setupHTML(M.err); return; }
    if (!M.list) { box.innerHTML = Array.from({ length: 7 }, () => '<div class="mail-row skel"><i></i><span></span></div>').join(""); return; }
    if (!M.list.length && !M.loading) { box.innerHTML = `<p class="mail-empty">${M.q ? "Nincs találat a keresésre." : f.role === "inbox" ? "A beérkezett levelek mappája üres." : "Ebben a mappában nincs levél."}</p>`; return; }
    const sent = isSentFolder();
    box.innerHTML = `
      <div class="mail-count">${M.q ? `Találatok: ${M.total}` : `${esc(f.label)} · ${M.total} levél`}${M.loading ? ' <span class="spin" aria-hidden="true"></span>' : ""}</div>
      ${M.list.map(m => {
        const peer = sent ? (m.to || [])[0] : m.from;
        const name = sent ? `Címzett: ${who(peer)}` : who(peer);
        return `
        <div class="mail-row${m.seen ? "" : " unread"}${m.uid === M.openUid ? " on" : ""}" data-mail-open="${m.uid}" role="button" tabindex="0" aria-label="${esc(`${m.seen ? "" : "Olvasatlan. "}${name}: ${m.subject || "(nincs tárgy)"}`)}">
          <span class="mail-av" style="--h:${hue(peer?.addr)}" aria-hidden="true">${esc(initial(peer))}</span>
          <span class="mail-main">
            <span class="mail-top"><b class="mail-from">${esc(name)}</b><time>${esc(when(m.date))}</time></span>
            <span class="mail-subj">${m.answered ? '<i class="mail-replied" title="Megválaszolva">↩</i>' : ""}${esc(m.subject || "(nincs tárgy)")}</span>
            <span class="mail-snip">${esc(m.snippet || "")}</span>
          </span>
          <span class="mail-flags">
            <button type="button" class="mail-star${m.flagged ? " on" : ""}" data-mail-star="${m.uid}" aria-label="${m.flagged ? "Csillag levétele" : "Csillagozás"}" aria-pressed="${m.flagged}">${m.flagged ? ICO.starOn : ICO.star}</button>
            ${m.attach ? `<span class="mail-clip" title="Csatolmány">${ICO.clip}</span>` : ""}
          </span>
        </div>`;
      }).join("")}
      ${M.list.length < M.total ? `<button class="btn btn-ghost btn-sm mail-more" type="button" data-mail-more ${M.loading ? "disabled" : ""}>Régebbi levelek (${M.total - M.list.length})</button>` : ""}`;
  }

  function renderReader() {
    const box = $("[data-mail-reader]");
    if (!box) return;
    if (!M.openUid) {
      box.innerHTML = `<div class="mail-blank">${ICO.unread}<p>Válassz egy levelet a listából,<br>vagy írj újat.</p>${M.user ? `<small>${esc(M.user)}</small>` : ""}</div>`;
      document.body.classList.remove("mail-reading");
      return;
    }
    const head = `<div class="mail-rbar"><button class="icon-btn mail-back" type="button" data-mail-close aria-label="Vissza a listához">${ICO.back}</button><span class="mail-rbar-sp"></span>`;
    if (M.msgLoading) { box.innerHTML = `${head}</div><div class="mail-loading"><span class="spin"></span> Levél betöltése…</div>`; return; }
    if (M.msgErr) { box.innerHTML = `${head}</div><div class="setup"><p>${esc(M.msgErr.message)}</p><button class="btn btn-ghost btn-sm" type="button" data-mail-open="${M.openUid}">Újra</button></div>`; return; }
    const m = M.open;
    if (!m) { box.innerHTML = ""; return; }
    const flagged = m.flags.some(f => /Flagged/i.test(f));
    const f = folderObj();
    box.innerHTML = `${head}
        <button class="icon-btn" type="button" data-mail-act="reply" aria-label="Válasz" title="Válasz">${ICO.reply}</button>
        <button class="icon-btn" type="button" data-mail-act="replyAll" aria-label="Válasz mindenkinek" title="Válasz mindenkinek">${ICO.replyAll}</button>
        <button class="icon-btn" type="button" data-mail-act="forward" aria-label="Továbbítás" title="Továbbítás">${ICO.fwd}</button>
        <button class="icon-btn${flagged ? " on" : ""}" type="button" data-mail-act="star" aria-label="${flagged ? "Csillag levétele" : "Csillagozás"}" title="Csillag">${flagged ? ICO.starOn : ICO.star}</button>
        <button class="icon-btn" type="button" data-mail-act="unread" aria-label="Olvasatlannak jelölés" title="Olvasatlannak jelölés">${ICO.unread}</button>
        ${f.role !== "junk" ? `<button class="icon-btn" type="button" data-mail-act="junk" aria-label="Spam" title="Spam">${ICO.junk}</button>` : `<button class="icon-btn" type="button" data-mail-act="inbox" aria-label="Nem spam" title="Nem spam – vissza a Beérkezettbe">${ICO.inbox}</button>`}
        ${f.role !== "trash" ? `<button class="icon-btn danger" type="button" data-mail-act="trash" aria-label="Törlés (kukába)" title="Törlés (kukába)">${ICO.trash}</button>` : ""}
      </div>
      <div class="mail-rhead">
        <h2>${esc(m.subject || "(nincs tárgy)")}</h2>
        <div class="mail-meta">
          <span class="mail-av big" style="--h:${hue(m.from?.[0]?.addr)}" aria-hidden="true">${esc(initial(m.from?.[0]))}</span>
          <div>
            <div><b>${esc(who(m.from?.[0]) || "Ismeretlen feladó")}</b> <span class="muted">&lt;${esc(m.from?.[0]?.addr || "")}&gt;</span></div>
            <div class="muted small">Címzett: ${esc(addrStr(m.to) || "–")}${m.cc?.length ? ` · Másolat: ${esc(addrStr(m.cc))}` : ""}</div>
            <div class="muted small">${esc(whenLong(m.date))}</div>
          </div>
        </div>
        <div data-mail-contact></div>
      </div>
      ${m.attachments.length ? `<div class="mail-atts">${m.attachments.map(a => `<button type="button" class="mail-att" data-mail-att="${esc(a.part)}" title="Letöltés">${/^image\//.test(a.type) ? ICO.img : ICO.file}<span><b>${esc(a.filename)}</b><small>${esc(fmtSize(a.size))}</small></span></button>`).join("")}</div>` : ""}
      ${m.html && hasRemoteImages(m.html) && !M.showImages ? `<div class="mail-imgbar">A levélben lévő külső képek el vannak rejtve (adatvédelem). <button class="link" type="button" data-mail-images>Képek megjelenítése</button></div>` : ""}
      <div class="mail-body"><iframe data-mail-frame title="A levél tartalma" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe></div>
      <div class="mail-quick">
        <button class="btn btn-ghost btn-sm" type="button" data-mail-act="reply">${ICO.reply} Válasz</button>
        <button class="btn btn-ghost btn-sm" type="button" data-mail-act="forward">${ICO.fwd} Továbbítás</button>
      </div>`;
    fillFrame();
    renderContact();
  }
  const hasRemoteImages = html => /<img[^>]+src\s*=\s*["']?https?:/i.test(html) || /url\(\s*["']?https?:/i.test(html);
  function fillFrame() {
    const fr = $("[data-mail-frame]");
    const m = M.open;
    if (!fr || !m) return;
    let html;
    if (m.html) {
      const doc = cleanDoc(m.html);
      doc.querySelectorAll("img[src^='cid:'], img[src^='CID:']").forEach(img => {
        const cid = img.getAttribute("src").slice(4).replace(/^<|>$/g, "");
        const inl = m.inline?.[cid];
        if (inl) img.setAttribute("src", `data:${inl.type};base64,${inl.base64}`);
      });
      doc.querySelectorAll("a[href]").forEach(a => { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); });
      /* külső képek: amíg nem kéred, nem töltjük le (követőpixelek), és törött kép ikon sem látszik */
      if (!M.showImages) doc.querySelectorAll("img[src^='http'], img[src^='//']").forEach(img => { img.removeAttribute("src"); img.removeAttribute("srcset"); img.style.display = "none"; });
      html = doc.documentElement.outerHTML;
    } else html = `<html><body><div class="plain">${textToHtml(m.text)}</div></body></html>`;
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${M.showImages ? "https: http:" : ""}; style-src 'unsafe-inline' ${M.showImages ? "https:" : ""}; font-src data: ${M.showImages ? "https:" : ""}">`;
    const base = `<base target="_blank"><style>html,body{margin:0;padding:0}body{padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d2433;background:#fff;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}.plain{white-space:normal}blockquote{margin:0 0 0 6px;padding-left:12px;border-left:3px solid #d5dbea;color:#4b5568}a{color:#1a56db}</style>`;
    fr.srcdoc = html.replace(/<head([^>]*)>/i, `<head$1>${csp}${base}`).replace(/^(?![\s\S]*<head)/, `<head>${csp}${base}</head>`);
    fr.onload = () => {
      try {
        const d = fr.contentDocument;
        const fit = () => { fr.style.height = `${Math.max(160, d.documentElement.scrollHeight + 4)}px`; };
        fit();
        d.querySelectorAll("img").forEach(i => i.addEventListener("load", fit));
        setTimeout(fit, 400);
      } catch { fr.style.height = "70vh"; }
    };
  }
  function renderContact() {
    const box = $("[data-mail-contact]");
    if (!box) return;
    const c = M.contact;
    if (!c || (!c.orders?.length && !c.subscriber)) { box.innerHTML = ""; return; }
    const ST = { new: "Új", pending_payment: "Fizetésre vár", paid: "Fizetve", packed: "Csomagolva", shipped: "Feladva", done: "Teljesítve", cancelled: "Lemondva" };
    box.innerHTML = `<div class="mail-cust">
      <b>Vásárló</b>${c.subscriber ? '<span class="pill in">Hírlevél feliratkozó</span>' : ""}
      ${c.orders.length ? `<span class="muted small">${c.orders.length} rendelés:</span> ${c.orders.slice(0, 4).map(o => `<a class="mail-ord" href="#rendelesek" data-mail-order="${esc(o.id)}">${esc(o.id)} · ${esc(ST[o.status] || o.status)} · ${Number(o.total || 0).toLocaleString("hu-HU")} Ft</a>`).join("")}` : ""}
    </div>`;
  }

  /* ---------- műveletek ---------- */
  async function act(kind) {
    const m = M.open;
    if (!m) return;
    if (kind === "reply" || kind === "replyAll" || kind === "forward") { compose({ mode: kind, msg: m }); return; }
    if (kind === "star") {
      const on = !m.flags.some(f => /Flagged/i.test(f));
      try {
        await api("mail/flag", { method: "POST", body: JSON.stringify({ folder: M.folder, uid: m.uid, flagged: on }) });
        m.flags = on ? [...m.flags, "\\Flagged"] : m.flags.filter(f => !/Flagged/i.test(f));
        const row = (M.list || []).find(x => x.uid === m.uid); if (row) row.flagged = on;
        renderReader(); renderList();
      } catch (e) { toast(e.message, true); }
      return;
    }
    if (kind === "unread") {
      try {
        await api("mail/flag", { method: "POST", body: JSON.stringify({ folder: M.folder, uid: m.uid, seen: false }) });
        const row = (M.list || []).find(x => x.uid === m.uid); if (row) row.seen = false;
        const f = folderObj(); if (f.role === "inbox") { f.unseen = (f.unseen || 0) + 1; setBadge(f.unseen); }
        closeReader(); renderFolders(); renderList(); toast("Olvasatlannak jelölve.");
      } catch (e) { toast(e.message, true); }
      return;
    }
    if (kind === "trash" || kind === "junk" || kind === "inbox") {
      if (kind === "trash" && !await confirmDialog({ title: "Levél törlése", text: "A levél a Kuka mappába kerül (a Gmail 30 nap múlva véglegesen törli). Folytatod?", yes: "Kukába" })) return;
      try {
        await api("mail/move", { method: "POST", body: JSON.stringify({ folder: M.folder, uid: m.uid, to: kind }) });
        M.list = (M.list || []).filter(x => x.uid !== m.uid); M.total = Math.max(0, M.total - 1);
        closeReader(); renderList();
        toast(kind === "trash" ? "A levél a kukába került." : kind === "junk" ? "Spamként megjelölve." : "Visszakerült a Beérkezettbe.");
      } catch (e) { toast(e.message, true); }
    }
  }
  function closeReader() {
    M.openUid = 0; M.open = null;
    document.body.classList.remove("mail-reading");
    renderReader(); renderList();
  }
  async function download(part) {
    const m = M.open;
    if (!m) return;
    const t = toast("Csatolmány letöltése…");
    try {
      const a = await api(`mail/attachment?folder=${encodeURIComponent(M.folder)}&uid=${m.uid}&part=${encodeURIComponent(part)}`);
      const bin = atob(a.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: a.type || "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url; link.download = a.filename || "csatolmany";
      if (/^(image\/|application\/pdf)/.test(a.type)) link.target = "_blank";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) { toast(e.message, true); }
    void t;
  }

  /* ---------- levélírás ---------- */
  const SUBJ_RE = /^\s*((re|vá|válasz|fw|fwd|továbbítva)\s*:\s*)+/i;
  function quoteBlock(m, label) {
    const body = m.html ? cleanDoc(m.html).body?.innerHTML || "" : textToHtml(m.text);
    return `<div class="nsc-quote"><p style="color:#5b6477;font-size:13px;margin:16px 0 6px">${esc(label)}</p><blockquote style="margin:0 0 0 6px;padding-left:12px;border-left:3px solid #d5dbea;color:#4b5568">${body}</blockquote></div>`;
  }
  async function compose({ mode = "new", msg = null, to = "", subject = "" } = {}) {
    const s = await loadSettings();
    const draft = mode === "new" && !to ? readDraft() : null;
    const c = { mode, ref: msg, to, cc: "", bcc: "", subject, attachments: [], showCc: false, busy: false };
    let body = "<p><br></p>";
    if (msg && mode !== "forward") {
      const sentByUs = isSentFolder();
      const replyTo = sentByUs ? msg.to : (msg.replyTo?.length ? msg.replyTo : msg.from);
      c.to = addrStr(replyTo);
      if (mode === "replyAll") {
        const me = (M.user || "").toLowerCase();
        const others = [...(msg.to || []), ...(msg.cc || [])].filter(a => a.addr && a.addr.toLowerCase() !== me && !replyTo.some(r => r.addr === a.addr));
        if (others.length) { c.cc = addrStr(others); c.showCc = true; }
      }
      c.subject = `Re: ${String(msg.subject || "").replace(SUBJ_RE, "")}`;
      c.inReplyTo = msg.messageId; c.references = msg.references;
      body = `<p><br></p>${s.signatureOn ? `<div data-signature><p>--</p>${s.signature}</div>` : ""}${quoteBlock(msg, `${whenLong(msg.date)}, ${who(msg.from?.[0])} írta:`)}`;
    } else if (msg && mode === "forward") {
      c.subject = `Továbbítva: ${String(msg.subject || "").replace(SUBJ_RE, "")}`;
      body = `<p><br></p>${s.signatureOn ? `<div data-signature><p>--</p>${s.signature}</div>` : ""}<div class="nsc-quote"><p style="color:#5b6477;font-size:13px;margin:16px 0 6px">---------- Továbbított levél ----------<br>Feladó: ${esc(addrStr(msg.from))}<br>Dátum: ${esc(whenLong(msg.date))}<br>Tárgy: ${esc(msg.subject || "")}<br>Címzett: ${esc(addrStr(msg.to))}</p>${msg.html ? cleanDoc(msg.html).body?.innerHTML || "" : textToHtml(msg.text)}</div>`;
      c.pendingAtts = msg.attachments.slice();
    } else if (draft) {
      Object.assign(c, { to: draft.to || "", cc: draft.cc || "", bcc: draft.bcc || "", subject: draft.subject || "", showCc: !!(draft.cc || draft.bcc) });
      body = draft.html || body;
    } else if (s.signatureOn && s.signature) body = `<p><br></p><div data-signature><p>--</p>${s.signature}</div>`;
    M.compose = c;
    renderCompose(body);
    if (c.pendingAtts?.length) {
      for (const a of c.pendingAtts) {
        try {
          const d = await api(`mail/attachment?folder=${encodeURIComponent(M.folder)}&uid=${msg.uid}&part=${encodeURIComponent(a.part)}`);
          if (M.compose !== c) return;
          c.attachments.push({ filename: d.filename, type: d.type, base64: d.base64, size: Math.floor(d.base64.length * 3 / 4) });
          renderAtts();
        } catch (e) { toast(`${a.filename}: ${e.message}`, true); }
      }
    }
    if (draft) toast("Visszatöltöttük a félbehagyott levelet.");
  }
  function renderCompose(body) {
    const box = $("[data-mail-composer]");
    const c = M.compose;
    const s = M.settings || { templates: [] };
    box.hidden = false;
    document.body.classList.add("lock");
    const title = c.mode === "forward" ? "Továbbítás" : c.mode === "new" ? "Új levél" : "Válasz";
    box.innerHTML = `
      <form class="mc" data-mc novalidate>
        <header class="mc-head">
          <h2 id="mc-title">${title}</h2>
          <button class="icon-btn" type="button" data-mc-close aria-label="Bezárás">${ICO.close}</button>
        </header>
        <div class="mc-fields">
          <label class="mc-row"><span>Címzett</span><input class="mc-in" name="to" value="${esc(c.to)}" autocomplete="off" inputmode="email" placeholder="nev@pelda.hu, több címzett vesszővel" data-mc-addr required>
            ${c.showCc ? "" : '<button class="mc-cc" type="button" data-mc-cc>Másolat / Titkos</button>'}</label>
          <div class="mc-suggest" data-mc-suggest hidden></div>
          <label class="mc-row" ${c.showCc ? "" : "hidden"} data-mc-ccrow><span>Másolat</span><input class="mc-in" name="cc" value="${esc(c.cc)}" autocomplete="off" inputmode="email" data-mc-addr></label>
          <label class="mc-row" ${c.showCc ? "" : "hidden"} data-mc-ccrow><span>Titkos</span><input class="mc-in" name="bcc" value="${esc(c.bcc)}" autocomplete="off" inputmode="email" data-mc-addr></label>
          <label class="mc-row"><span>Tárgy</span><input class="mc-in" name="subject" value="${esc(c.subject)}" autocomplete="off" required></label>
        </div>
        <div class="mc-tools" role="toolbar" aria-label="Formázás">
          <button type="button" data-cmd="bold" aria-label="Félkövér" title="Félkövér (Ctrl+B)"><b>B</b></button>
          <button type="button" data-cmd="italic" aria-label="Dőlt" title="Dőlt (Ctrl+I)"><i>I</i></button>
          <button type="button" data-cmd="underline" aria-label="Aláhúzott" title="Aláhúzott (Ctrl+U)"><u>U</u></button>
          <button type="button" data-cmd="insertUnorderedList" aria-label="Felsorolás" title="Felsorolás">•≡</button>
          <button type="button" data-cmd="insertOrderedList" aria-label="Számozott lista" title="Számozott lista">1≡</button>
          <button type="button" data-cmd="createLink" aria-label="Link" title="Link beszúrása">🔗</button>
          <button type="button" data-cmd="removeFormat" aria-label="Formázás törlése" title="Formázás törlése">T̸</button>
          <span class="mc-sep"></span>
          <select class="mc-tpl" data-mc-tpl aria-label="Sablon beszúrása"><option value="">Sablon…</option>${(s.templates || []).map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>
          <label class="mc-sig"><input type="checkbox" data-mc-sig ${s.signatureOn && s.signature ? "checked" : ""}> Aláírás</label>
        </div>
        <div class="mc-editor" contenteditable="true" data-mc-editor aria-label="A levél szövege" role="textbox" aria-multiline="true"></div>
        <div class="mc-atts" data-mc-atts></div>
        <footer class="mc-foot">
          <button class="btn btn-primary" type="submit" data-mc-send>${ICO.sent}<span>Küldés</span></button>
          <label class="btn btn-ghost btn-sm mc-attach">${ICO.clip}<span>Fájl csatolása</span><input type="file" multiple data-mc-file hidden></label>
          <span class="mc-hint muted small" data-mc-hint>Ctrl + Enter: küldés</span>
          <button class="icon-btn danger mc-discard" type="button" data-mc-discard aria-label="Elvetés" title="Elvetés">${ICO.trash}</button>
        </footer>
      </form>`;
    const ed = $("[data-mc-editor]", box);
    ed.innerHTML = body;
    renderAtts();
    const first = !c.to ? $("[name=to]", box) : !c.subject ? $("[name=subject]", box) : ed;
    setTimeout(() => { first.focus(); if (first === ed) { const r = document.createRange(); r.setStart(ed, 0); r.collapse(true); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } }, 50);
  }
  function renderAtts() {
    const box = $("[data-mc-atts]");
    const c = M.compose;
    if (!box || !c) return;
    const total = c.attachments.reduce((n, a) => n + a.size, 0);
    box.innerHTML = c.attachments.map((a, i) => `<span class="mc-att">${/^image\//.test(a.type) ? ICO.img : ICO.file}<span><b>${esc(a.filename)}</b><small>${fmtSize(a.size)}</small></span><button type="button" data-mc-rm="${i}" aria-label="${esc(a.filename)} eltávolítása">${ICO.close}</button></span>`).join("")
      + (c.attachments.length ? `<span class="mc-total muted small">${fmtSize(total)} / 18 MB</span>` : "")
      + (c.pendingAtts?.length && c.attachments.length < c.pendingAtts.length ? '<span class="muted small"><span class="spin"></span> Csatolmányok átvétele…</span>' : "");
  }
  function closeCompose({ keepDraft = false } = {}) {
    const box = $("[data-mail-composer]");
    if (keepDraft) saveDraft(); else localStorage.removeItem(DRAFT_KEY);
    M.compose = null;
    box.hidden = true; box.innerHTML = "";
    document.body.classList.remove("lock");
  }
  function readDraft() { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); return d && Date.now() - d.at < 7 * 86400000 ? d : null; } catch { return null; } }
  function saveDraft() {
    const box = $("[data-mail-composer]");
    const c = M.compose;
    if (!box || !c || c.mode !== "new") return;
    const f = $("[data-mc]", box);
    const html = $("[data-mc-editor]", box).innerHTML;
    const d = { to: f.to.value, cc: f.cc.value, bcc: f.bcc.value, subject: f.subject.value, html, at: Date.now() };
    if (d.to || d.subject || htmlText(html).length > 3) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch {} }
  }
  const htmlText = h => { const d = document.createElement("div"); d.innerHTML = h; d.querySelectorAll("[data-signature]").forEach(n => n.remove()); return d.textContent.trim(); };
  function fillTemplate(t, c) {
    const first = addrList(c.to)[0];
    const name = firstName(first?.name || (M.open?.from?.[0]?.addr === first?.addr ? M.open.from[0].name : "")) || "Vásárlónk";
    const ordMatch = /NSC-\d{6}-\d+/i.exec(`${c.subject} ${M.open?.subject || ""} ${htmlText(M.open?.html || "")} ${M.open?.text || ""}`);
    const shop = A.state?.draft?.settings?.shopName || "NS Card";
    const rep = str => String(str || "").replace(/\{nev\}/g, esc(name)).replace(/\{rendeles\}/g, ordMatch ? ordMatch[0].toUpperCase() : "[rendelésszám]").replace(/\{bolt\}/g, esc(shop)).replace(/\{datum\}/g, new Date().toLocaleDateString("hu-HU"));
    return { html: rep(t.html), subject: rep(t.subject).replace(/</g, "") };
  }
  const addrList = v => String(v || "").split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => { const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(x); return m ? { name: m[1].trim(), addr: m[2].trim() } : { name: "", addr: x }; });

  async function addFiles(files) {
    const c = M.compose;
    for (const f of files) {
      const total = c.attachments.reduce((n, a) => n + a.size, 0);
      if (total + f.size > MAX_BYTES) { toast(`${f.name}: a csatolmányok együtt legfeljebb 18 MB-osak lehetnek (Gmail korlát).`, true); continue; }
      const base64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = no; r.readAsDataURL(f); });
      c.attachments.push({ filename: f.name, type: f.type || "application/octet-stream", base64, size: f.size });
    }
    renderAtts();
  }

  async function send(form) {
    const c = M.compose;
    if (!c || c.busy) return;
    const ed = $("[data-mc-editor]", form);
    const to = form.to.value.trim(), subject = form.subject.value.trim();
    if (!to) { toast("Add meg a címzettet.", true); form.to.focus(); return; }
    const bad = [form.to.value, form.cc.value, form.bcc.value].flatMap(addrList).find(a => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.addr));
    if (bad) { toast(`Hibás e-mail cím: ${bad.addr}`, true); return; }
    if (!subject && !await confirmDialog({ title: "Tárgy nélkül?", text: "A levélnek nincs tárgya. Így is elküldöd?", yes: "Küldés", danger: false })) { form.subject.focus(); return; }
    if (c.pendingAtts?.length && c.attachments.length < c.pendingAtts.length) { toast("Várj, amíg a továbbított csatolmányok betöltődnek.", true); return; }
    if (/csatol|mellékel|attach/i.test(htmlText(ed.innerHTML).replace(/Továbbított levél[\s\S]*$/, "")) && !c.attachments.length && !await confirmDialog({ title: "Csatolmány?", text: "A levélben csatolmányt említesz, de nincs csatolva fájl. Így is elküldöd?", yes: "Küldés csatolmány nélkül", danger: false })) return;
    c.busy = true;
    const btn = $("[data-mc-send]", form);
    btn.disabled = true; btn.querySelector("span").textContent = "Küldés…";
    try {
      const html = ed.innerHTML.replace(/<div data-signature="?"?>/g, '<div class="nsc-signature">');
      await api("mail/send", { method: "POST", body: JSON.stringify({ to, cc: form.cc.value, bcc: form.bcc.value, subject: subject || "(nincs tárgy)", html, attachments: c.attachments.map(({ filename, type, base64 }) => ({ filename, type, base64 })), inReplyTo: c.inReplyTo || "", references: c.references || "", replyFolder: c.ref && c.mode !== "forward" ? M.folder : "", replyUid: c.ref && c.mode !== "forward" ? c.ref.uid : 0 }) });
      if (c.ref && c.mode !== "forward") { const row = (M.list || []).find(x => x.uid === c.ref.uid); if (row) row.answered = true; renderList(); }
      closeCompose();
      toast(`Elküldve: ${addrList(to).map(a => a.addr).join(", ")}`);
      if (isSentFolder()) setTimeout(() => loadList(), 1500);
    } catch (e) {
      toast(e.message, true);
      c.busy = false; btn.disabled = false; btn.querySelector("span").textContent = "Küldés";
    }
  }

  /* ---------- aláírás és sablonok ---------- */
  async function showSettings() {
    M.tab = "settings";
    const root = $("[data-mail-root]");
    root.classList.add("show-settings");
    $("[data-mail-settings]").hidden = false;
    renderFolders();
    const s = await loadSettings();
    const box = $("[data-mail-settings]");
    box.innerHTML = `
      <div class="mail-set-head"><button class="btn btn-ghost btn-sm" type="button" data-mail-tab="mail">${ICO.back} Vissza a levelekhez</button><button class="btn btn-primary btn-sm" type="button" data-ms-save>Mentés</button></div>
      <div class="card">
        <div class="card-head"><h2>Aláírás</h2></div>
        <p class="muted">Minden új levél, válasz és továbbítás aljára kerül (íráskor egy kattintással kivehető). Képet, linket, formázást is tartalmazhat.</p>
        <label class="toggle"><input type="checkbox" data-ms-sigon ${s.signatureOn ? "checked" : ""}><span class="switch"></span><span><strong>Aláírás automatikusan</strong><small>Új levélnél és válasznál.</small></span></label>
        ${toolsHTML("sig")}
        <div class="mc-editor ms-editor" contenteditable="true" data-ms-sig aria-label="Aláírás">${s.signature}</div>
        <div class="row-actions"><button class="btn btn-ghost btn-sm" type="button" data-ms-sigreset>Alap NS Card aláírás visszaállítása</button></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Sablonok</h2><button class="btn btn-ghost btn-sm" type="button" data-ms-add>Új sablon</button></div>
        <p class="muted">Íráskor a „Sablon…” menüből szúrhatod be. Helyettesítők: <code>{nev}</code> – a címzett keresztneve, <code>{rendeles}</code> – rendelésszám (ha a levélben szerepel), <code>{bolt}</code>, <code>{datum}</code>.</p>
        <div class="ms-tpls" data-ms-tpls>${s.templates.map((t, i) => tplHTML(t, i)).join("") || '<p class="muted">Nincs sablon.</p>'}</div>
      </div>`;
  }
  const toolsHTML = k => `<div class="mc-tools" role="toolbar" data-tools="${k}"><button type="button" data-cmd="bold" aria-label="Félkövér"><b>B</b></button><button type="button" data-cmd="italic" aria-label="Dőlt"><i>I</i></button><button type="button" data-cmd="underline" aria-label="Aláhúzott"><u>U</u></button><button type="button" data-cmd="insertUnorderedList" aria-label="Felsorolás">•≡</button><button type="button" data-cmd="createLink" aria-label="Link">🔗</button><button type="button" data-cmd="removeFormat" aria-label="Formázás törlése">T̸</button></div>`;
  const tplHTML = (t, i) => `
    <details class="ms-tpl" data-ms-tpl="${i}" ${t._open ? "open" : ""}>
      <summary><b>${esc(t.name)}</b><span class="muted small">${esc(t.subject || "")}</span></summary>
      <div class="ms-tpl-body">
        <div class="form-grid two"><div class="field"><label>Név</label><input class="input" data-ms-name value="${esc(t.name)}"></div><div class="field"><label>Tárgy (új levélnél)</label><input class="input" data-ms-subj value="${esc(t.subject || "")}"></div></div>
        ${toolsHTML("tpl")}
        <div class="mc-editor ms-editor" contenteditable="true" data-ms-html aria-label="Sablon szövege">${t.html}</div>
        <div class="row-actions"><button class="btn btn-ghost btn-sm danger" type="button" data-ms-del="${i}">Sablon törlése</button></div>
      </div>
    </details>`;
  function collectSettings() {
    const box = $("[data-mail-settings]");
    return {
      signatureOn: $("[data-ms-sigon]", box).checked,
      signature: $("[data-ms-sig]", box).innerHTML,
      templates: $$("[data-ms-tpl]", box).map((el, i) => ({ id: M.settings.templates[i]?.id || `t${Date.now()}${i}`, name: $("[data-ms-name]", el).value.trim() || "Sablon", subject: $("[data-ms-subj]", el).value.trim(), html: $("[data-ms-html]", el).innerHTML }))
    };
  }
  async function saveSettings() {
    try {
      M.settings = await api("mail/settings", { method: "PUT", body: JSON.stringify(collectSettings()) });
      toast("Az aláírás és a sablonok elmentve.");
      showSettings();
    } catch (e) { toast(e.message, true); }
  }

  /* ---------- események ---------- */
  function bind(root) {
    root.addEventListener("click", async e => {
      const t = e.target;
      const fol = t.closest("[data-mail-folder]");
      if (fol) {
        M.folder = fol.dataset.mailFolder; M.q = ""; M.list = null; M.tab = "mail";
        $("[data-mail-root]").classList.remove("show-settings"); $("[data-mail-settings]").hidden = true;
        const inp = $("[data-mail-search] input"); if (inp) inp.value = "";
        closeReader(); renderFolders(); loadList(); return;
      }
      const star = t.closest("[data-mail-star]");
      if (star) {
        e.stopPropagation();
        const uid = Number(star.dataset.mailStar);
        const row = M.list.find(x => x.uid === uid);
        try { await api("mail/flag", { method: "POST", body: JSON.stringify({ folder: M.folder, uid, flagged: !row.flagged }) }); row.flagged = !row.flagged; if (M.open?.uid === uid) M.open.flags = row.flagged ? [...M.open.flags, "\\Flagged"] : M.open.flags.filter(f => !/Flagged/i.test(f)); renderList(); if (M.open?.uid === uid) renderReader(); }
        catch (err) { toast(err.message, true); }
        return;
      }
      const op = t.closest("[data-mail-open]");
      if (op) { openMessage(Number(op.dataset.mailOpen)); return; }
      if (t.closest("[data-mail-more]")) { M.page++; loadList({ more: true }); return; }
      if (t.closest("[data-mail-refresh]") || t.closest("[data-mail-retry]")) { M.at = 0; M.folders = M.folders && !M.err ? M.folders : null; await loadFolders(); renderFolders(); loadList(); return; }
      if (t.closest("[data-mail-compose]")) { compose(); return; }
      if (t.closest("[data-mail-close]")) { closeReader(); return; }
      const a = t.closest("[data-mail-act]");
      if (a) { act(a.dataset.mailAct); return; }
      const att = t.closest("[data-mail-att]");
      if (att) { download(att.dataset.mailAtt); return; }
      if (t.closest("[data-mail-images]")) { M.showImages = true; renderReader(); return; }
      const ord = t.closest("[data-mail-order]");
      if (ord) { try { sessionStorage.setItem("nsc.admin.orderq", ord.dataset.mailOrder); } catch {} return; }
      const tab = t.closest("[data-mail-tab]");
      if (tab) {
        if (tab.dataset.mailTab === "settings") showSettings();
        else { M.tab = "mail"; $("[data-mail-root]").classList.remove("show-settings"); $("[data-mail-settings]").hidden = true; renderFolders(); renderList(); renderReader(); }
        return;
      }
      if (t.closest("[data-ms-save]")) { saveSettings(); return; }
      if (t.closest("[data-ms-add]")) {
        M.settings = { ...M.settings, ...collectSettings() };
        M.settings.templates.push({ id: `t${Date.now()}`, name: "Új sablon", subject: "", html: "<p>Kedves {nev}!</p><p><br></p><p>Üdvözlettel:</p>", _open: true });
        $("[data-ms-tpls]").innerHTML = M.settings.templates.map(tplHTML).join("");
        return;
      }
      const del = t.closest("[data-ms-del]");
      if (del) {
        if (!await confirmDialog({ title: "Sablon törlése", text: "Biztosan törlöd ezt a sablont? (A Mentés után végleges.)", yes: "Törlés" })) return;
        M.settings = { ...M.settings, ...collectSettings() };
        M.settings.templates.splice(Number(del.dataset.msDel), 1);
        $("[data-ms-tpls]").innerHTML = M.settings.templates.map(tplHTML).join("") || '<p class="muted">Nincs sablon.</p>';
        return;
      }
      if (t.closest("[data-ms-sigreset]")) {
        if (!await confirmDialog({ title: "Alap aláírás", text: "Visszaállítod az NS Card alap aláírást? A jelenlegi elvész.", yes: "Visszaállítás" })) return;
        try { const d = await api("mail/settings", { method: "PUT", body: JSON.stringify({ ...collectSettings(), signature: undefined }) }); M.settings = d; showSettings(); toast("Alap aláírás visszaállítva."); }
        catch (err) { toast(err.message, true); }
        return;
      }
      const cmd = t.closest("[data-cmd]");
      if (cmd && cmd.closest("[data-mail-settings]")) { execCmd(cmd.dataset.cmd, cmd.closest(".card, .ms-tpl-body").querySelector("[contenteditable]")); }
    });
    root.addEventListener("keydown", e => {
      const row = e.target.closest?.("[data-mail-open]");
      if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openMessage(Number(row.dataset.mailOpen)); }
    });
    root.addEventListener("submit", e => {
      if (!e.target.matches("[data-mail-search]")) return;
      e.preventDefault();
      M.q = e.target.q.value.trim(); M.list = null;
      closeReader(); loadList();
    });

    const comp = $("[data-mail-composer]");
    comp.addEventListener("click", async e => {
      const t = e.target;
      if (t === comp) return;
      if (t.closest("[data-mc-close]")) { closeCompose({ keepDraft: true }); return; }
      if (t.closest("[data-mc-discard]")) { if (await confirmDialog({ title: "Levél elvetése", text: "Biztosan elveted ezt a levelet?", yes: "Elvetés" })) closeCompose(); return; }
      if (t.closest("[data-mc-cc]")) { $$("[data-mc-ccrow]", comp).forEach(r => { r.hidden = false; }); t.closest("[data-mc-cc]").remove(); $("[name=cc]", comp).focus(); return; }
      const rm = t.closest("[data-mc-rm]");
      if (rm) { M.compose.attachments.splice(Number(rm.dataset.mcRm), 1); renderAtts(); return; }
      const sug = t.closest("[data-mc-pick]");
      if (sug) {
        const inp = comp.querySelector(`[name="${sug.dataset.field}"]`);
        const parts = inp.value.split(",").slice(0, -1).map(x => x.trim()).filter(Boolean);
        parts.push(sug.dataset.mcPick);
        inp.value = parts.join(", ") + ", ";
        $("[data-mc-suggest]", comp).hidden = true;
        inp.focus();
        return;
      }
      const cmd = t.closest("[data-cmd]");
      if (cmd) execCmd(cmd.dataset.cmd, $("[data-mc-editor]", comp));
    });
    comp.addEventListener("mousedown", e => { if (e.target.closest("[data-cmd]")) e.preventDefault(); });
    root.addEventListener("mousedown", e => { if (e.target.closest("[data-cmd]")) e.preventDefault(); });
    comp.addEventListener("change", e => {
      const t = e.target;
      if (t.matches("[data-mc-file]")) { addFiles([...t.files]); t.value = ""; return; }
      if (t.matches("[data-mc-tpl]")) {
        const tpl = (M.settings.templates || []).find(x => x.id === t.value);
        t.value = "";
        if (!tpl) return;
        const f = $("[data-mc]", comp);
        const filled = fillTemplate(tpl, { to: f.to.value, subject: f.subject.value });
        const ed = $("[data-mc-editor]", comp);
        const sig = ed.querySelector("[data-signature]");
        const holder = document.createElement("div");
        holder.innerHTML = filled.html;
        const quote = ed.querySelector(".nsc-quote");
        const hasText = htmlText(ed.innerHTML.replace(/<div class="nsc-quote">[\s\S]*$/, "")).length > 0;
        if (!hasText) {
          [...ed.childNodes].forEach(n => { if (n !== sig && n !== quote) n.remove(); });
          ed.insertBefore(holder, sig || quote || null);
        } else ed.insertBefore(holder, sig || quote || null);
        if (!f.subject.value.trim() && filled.subject) f.subject.value = filled.subject;
        toast(`Sablon beszúrva: ${tpl.name}`);
        return;
      }
      if (t.matches("[data-mc-sig]")) {
        const ed = $("[data-mc-editor]", comp);
        const cur = ed.querySelector("[data-signature]");
        if (!t.checked) cur?.remove();
        else if (!cur && M.settings?.signature) {
          const d = document.createElement("div");
          d.setAttribute("data-signature", "");
          d.innerHTML = `<p>--</p>${M.settings.signature}`;
          ed.insertBefore(d, ed.querySelector(".nsc-quote"));
        }
      }
    });
    let sugTimer;
    comp.addEventListener("input", e => {
      const t = e.target;
      if (M.compose?.mode === "new") { clearTimeout(M.draftTimer); M.draftTimer = setTimeout(saveDraft, 800); }
      if (!t.matches("[data-mc-addr]")) return;
      clearTimeout(sugTimer);
      const term = t.value.split(",").pop().trim();
      const sug = $("[data-mc-suggest]", comp);
      if (term.length < 2) { sug.hidden = true; return; }
      sugTimer = setTimeout(async () => {
        try {
          const r = await api(`mail/contacts?q=${encodeURIComponent(term)}`);
          if (!r.contacts.length) { sug.hidden = true; return; }
          sug.innerHTML = r.contacts.map(c => `<button type="button" data-mc-pick="${esc(c.name ? `${c.name} <${c.email}>` : c.email)}" data-field="${t.name}"><b>${esc(c.name || c.email)}</b>${c.name ? `<small>${esc(c.email)}</small>` : ""}</button>`).join("");
          sug.hidden = false;
        } catch { sug.hidden = true; }
      }, 220);
    });
    comp.addEventListener("submit", e => { e.preventDefault(); send(e.target); });
    comp.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); send($("[data-mc]", comp)); }
      if (e.key === "Escape") { e.preventDefault(); closeCompose({ keepDraft: true }); }
    });
    comp.addEventListener("dragover", e => { if (M.compose) { e.preventDefault(); comp.classList.add("drop"); } });
    comp.addEventListener("dragleave", () => comp.classList.remove("drop"));
    comp.addEventListener("drop", e => { if (!M.compose) return; e.preventDefault(); comp.classList.remove("drop"); addFiles([...(e.dataTransfer?.files || [])]); });
    comp.addEventListener("paste", e => {
      if (!e.target.closest("[data-mc-editor]")) return;
      const html = e.clipboardData?.getData("text/html");
      if (html) { e.preventDefault(); const doc = cleanDoc(html); document.execCommand("insertHTML", false, doc.body.innerHTML); }
    });
  }
  function execCmd(cmd, editor) {
    editor?.focus();
    if (cmd === "createLink") {
      const url = prompt("Link címe (https://…):", "https://");
      if (!url || !/^(https?:\/\/|mailto:)/i.test(url)) return;
      document.execCommand("createLink", false, url);
      return;
    }
    document.execCommand(cmd, false, null);
  }

  /* olvasatlan levelek száma a menüben (3 percenként, ha látható a lap) */
  let pollT = 0;
  async function poll() {
    if (document.hidden || !A.hasAuth?.()) return;
    if (Date.now() - pollT < 170000) return;
    pollT = Date.now();
    try { const s = await api("mail/status"); setBadge(s.unseen || 0); const f = (M.folders || []).find(x => x.role === "inbox"); if (f && f.unseen !== s.unseen) { f.unseen = s.unseen; renderFolders(); if (state.view === "levelek" && M.folder === f.id && !M.q && !M.openUid) loadList(); } } catch {}
  }
  function start() {
    setTimeout(poll, 4000);
    setInterval(poll, 60000);
    document.addEventListener("visibilitychange", poll);
  }

  window.NSCAdminMail = { render, compose, start, setBadge };
})();
