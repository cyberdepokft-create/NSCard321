/* Egyszerű IMAP kliens Cloudflare Workers TCP socketekkel (Gmail: imap.gmail.com:993, ugyanazzal az alkalmazásjelszóval,
 * mint az SMTP). A levelezés oldal ezzel olvassa a beérkezett és elküldött leveleket. Csak a szükséges parancsok:
 * LOGIN, LIST, STATUS, EXAMINE/SELECT, UID SEARCH (Gmail keresővel), UID FETCH, UID STORE, UID MOVE. */
import { connect } from "cloudflare:sockets";
import { decodeWords, decodeCharset, decodeTransfer, paramsOf, htmlToText, snippetOf, decodeMUtf7, bytesToBin } from "./mime.js";

const enc = new TextEncoder();
const TIMEOUT = 25000;

export const imapReady = env => !!(String(env.IMAP_USER || env.SMTP_USER || "").trim() && String(env.IMAP_PASS || env.SMTP_PASS || "").trim()) && env.MAIL_TRANSPORT !== "resend";

export class ImapError extends Error {}

class Conn {
  constructor(socket) {
    this.socket = socket;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
    this.buf = "";
    this.n = 0;
  }
  async fill() {
    let timer;
    const chunk = await Promise.race([this.reader.read(), new Promise((_, rej) => { timer = setTimeout(() => rej(new ImapError("A levelezőszerver nem válaszolt időben.")), TIMEOUT); })]);
    clearTimeout(timer);
    if (chunk.done) throw new ImapError("A levelezőszerver bontotta a kapcsolatot.");
    this.buf += bytesToBin(chunk.value);
  }
  async line() {
    for (;;) {
      const i = this.buf.indexOf("\r\n");
      if (i >= 0) { const l = this.buf.slice(0, i); this.buf = this.buf.slice(i + 2); return l; }
      await this.fill();
    }
  }
  async bytes(n) {
    while (this.buf.length < n) await this.fill();
    const b = this.buf.slice(0, n); this.buf = this.buf.slice(n); return b;
  }
  /* egy teljes válasz (a {N} literálokkal együtt, beágyazva) */
  async response() {
    let out = "";
    for (;;) {
      const l = await this.line();
      out += l;
      const m = /\{(\d+)\}$/.exec(l);
      if (!m) return out;
      out += "\r\n" + await this.bytes(Number(m[1]));
    }
  }
  send(s) { return this.writer.write(typeof s === "string" ? binToU8(s) : s); }
  /* parts: sztringek és { lit: bájt-sztring } literálok */
  async run(parts) {
    const list = Array.isArray(parts) ? parts : [parts];
    const tag = `A${++this.n}`;
    let head = `${tag} `;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (typeof p === "string") { head += p; continue; }
      await this.send(`${head}{${p.lit.length}}\r\n`);
      head = "";
      for (;;) { const r = await this.response(); if (r.startsWith("+")) break; if (r.startsWith(tag + " ")) throw new ImapError(r.slice(tag.length + 1)); }
      await this.send(p.lit);
    }
    await this.send(head + "\r\n");
    const untagged = [];
    for (;;) {
      const r = await this.response();
      if (r.startsWith(tag + " ")) {
        const st = r.slice(tag.length + 1);
        if (!/^OK\b/i.test(st)) throw new ImapError(st.replace(/^(NO|BAD)\s*/i, "") || "IMAP hiba");
        return untagged;
      }
      if (r.startsWith("* ")) untagged.push(r.slice(2));
    }
  }
  /* több parancs egyszerre elküldve (pipelining), a válaszok sorban */
  async runMany(cmds) {
    const tags = cmds.map(() => `A${++this.n}`);
    await this.send(cmds.map((c, i) => `${tags[i]} ${c}\r\n`).join(""));
    const out = [];
    for (const tag of tags) {
      const untagged = [];
      for (;;) {
        const r = await this.response();
        if (r.startsWith(tag + " ")) { out.push(/^OK\b/i.test(r.slice(tag.length + 1)) ? untagged : null); break; }
        if (r.startsWith("* ")) untagged.push(r.slice(2));
      }
    }
    return out;
  }
}
const binToU8 = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };

/* idézett sztring vagy (ha kell) literál */
export function astr(s) {
  const v = String(s ?? "");
  if (/^[\x20-\x7e]*$/.test(v) && !/[\r\n]/.test(v)) return `"${v.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
  return { lit: bytesToBin(enc.encode(v)) };
}
/* parancs összerakása: sztringek és astr() értékek → run() részek */
function cmd(...parts) {
  const out = [];
  for (const p of parts) {
    if (typeof p === "string" && typeof out[out.length - 1] === "string") out[out.length - 1] += p;
    else out.push(p);
  }
  return out;
}

/* ---------- válasz-értelmező ---------- */
export function parse(s, pos = 0) {
  const items = [];
  const ws = () => { while (pos < s.length && s[pos] === " ") pos++; };
  function value() {
    ws();
    const c = s[pos];
    if (c === "(") {
      pos++;
      const arr = [];
      for (;;) { ws(); if (pos >= s.length) return arr; if (s[pos] === ")") { pos++; return arr; } arr.push(value()); }
    }
    if (c === "\"") {
      pos++;
      let out = "";
      while (pos < s.length && s[pos] !== "\"") { if (s[pos] === "\\") pos++; out += s[pos++]; }
      pos++;
      return out;
    }
    if (c === "{") {
      const end = s.indexOf("}", pos);
      const n = Number(s.slice(pos + 1, end));
      pos = end + 3; /* "}\r\n" */
      const v = s.slice(pos, pos + n);
      pos += n;
      return v;
    }
    let start = pos;
    while (pos < s.length && s[pos] !== " " && s[pos] !== ")" && s[pos] !== "(") {
      if (s[pos] === "[") { const e = s.indexOf("]", pos); pos = e < 0 ? s.length : e + 1; continue; }
      pos++;
    }
    const atom = s.slice(start, pos);
    return atom.toUpperCase() === "NIL" ? null : atom;
  }
  while (pos < s.length) { ws(); if (pos >= s.length) break; items.push(value()); }
  return items;
}

/* „* 12 FETCH (UID 5 FLAGS (\Seen) …)” → { seq, UID: "5", FLAGS: [...], ... } */
export function fetchData(untagged) {
  const out = [];
  for (const u of untagged) {
    const m = /^(\d+) FETCH /i.exec(u);
    if (!m) continue;
    const [list] = parse(u.slice(m[0].length));
    const o = { seq: Number(m[1]) };
    if (Array.isArray(list)) for (let i = 0; i + 1 < list.length; i += 2) o[String(list[i]).toUpperCase().replace(/\.PEEK/, "")] = list[i + 1];
    out.push(o);
  }
  return out;
}

const addrList = l => (Array.isArray(l) ? l : []).filter(Array.isArray).map(a => ({ name: decodeWords(a[0] || ""), addr: a[2] && a[3] ? `${a[2]}@${a[3]}` : String(a[2] || "") })).filter(a => a.addr || a.name);
export function envelopeOf(e) {
  if (!Array.isArray(e)) return {};
  return { date: e[0] || "", subject: decodeWords(e[1] || ""), from: addrList(e[2]), replyTo: addrList(e[4]), to: addrList(e[5]), cc: addrList(e[6]), bcc: addrList(e[7]), inReplyTo: e[8] || "", messageId: e[9] || "" };
}

/* BODYSTRUCTURE → lapos részlista: { part, type, params, encoding, size, disposition, filename, cid } */
export function partsOf(bs, path = "") {
  const out = [];
  if (!Array.isArray(bs)) return out;
  if (Array.isArray(bs[0])) {
    let i = 0;
    for (; i < bs.length && Array.isArray(bs[i]); i++) out.push(...partsOf(bs[i], path ? `${path}.${i + 1}` : `${i + 1}`));
    return out;
  }
  const type = `${String(bs[0] || "").toLowerCase()}/${String(bs[1] || "").toLowerCase()}`;
  const params = paramsOf(bs[2]);
  const isText = type.startsWith("text/"), isMsg = type === "message/rfc822";
  const ext = isText ? 8 : isMsg ? 10 : 7;
  const disp = Array.isArray(bs[ext + 1]) ? bs[ext + 1] : null;
  const dparams = disp ? paramsOf(disp[1]) : {};
  const filename = dparams.filename || params.name || (isMsg ? "továbbított-levél.eml" : "");
  out.push({
    part: path || "1", type, params, cid: String(bs[3] || "").replace(/^<|>$/g, ""), encoding: String(bs[5] || "7bit").toLowerCase(),
    size: Number(bs[6]) || 0, disposition: disp ? String(disp[0]).toLowerCase() : "", filename
  });
  return out;
}
/* csatolmány-e: a fájlnév nélküli szöveg/HTML a levél törzse, a cid-del hivatkozott kép beágyazott kép */
export function isAttachment(p) {
  if (p.disposition === "attachment") return true;
  if ((p.type === "text/plain" || p.type === "text/html") && !p.filename) return false;
  if (p.cid && p.type.startsWith("image/")) return false;
  return true;
}

/* ---------- munkamenet ---------- */
export async function withImap(env, fn, { connectFn } = {}) {
  const host = env.IMAP_HOST || "imap.gmail.com";
  const port = Number(env.IMAP_PORT || 993);
  const user = String(env.IMAP_USER || env.SMTP_USER || "").trim();
  const pass = String(env.IMAP_PASS || env.SMTP_PASS || "").replace(/\s+/g, "");
  const socket = (connectFn || env.__imapConnect || connect)({ hostname: host, port }, { secureTransport: "on", allowHalfOpen: false });
  const c = new Conn(socket);
  try {
    const hello = await c.response();
    if (!/^\* (OK|PREAUTH)/i.test(hello)) throw new ImapError("A levelezőszerver nem fogadta a kapcsolatot.");
    try { await c.run(cmd("LOGIN ", astr(user), " ", astr(pass))); }
    catch (e) { throw new ImapError(/AUTHENTICATIONFAILED|Invalid credentials|LOGIN failed/i.test(e.message) ? "A Gmail nem fogadta el a belépést a levelek olvasásához: ellenőrizd az alkalmazásjelszót (SMTP_PASS)." : `Belépés sikertelen: ${e.message}`); }
    return await fn(new Mailbox(c));
  } finally {
    let t;
    try { await Promise.race([c.run("LOGOUT"), new Promise(r => { t = setTimeout(r, 1500); })]); } catch {}
    clearTimeout(t);
    try { socket.close(); } catch {}
  }
}

const SPECIAL = [["\\Inbox", "inbox", "Beérkezett"], ["\\Flagged", "flagged", "Csillagozott"], ["\\Sent", "sent", "Elküldött"], ["\\Drafts", "drafts", "Piszkozatok"], ["\\All", "all", "Összes levél"], ["\\Junk", "junk", "Spam"], ["\\Trash", "trash", "Kuka"]];
const IMAP_DATE = d => { const x = new Date(d); return isNaN(x) ? "" : x.toISOString(); };
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function internalDate(v) {
  const m = /^\s*(\d{1,2})-(\w{3})-(\d{4}) (\d\d):(\d\d):(\d\d) ([+-])(\d\d)(\d\d)/.exec(String(v || ""));
  if (!m) return IMAP_DATE(v);
  const t = Date.UTC(+m[3], MONTHS[m[2].toLowerCase()] ?? 0, +m[1], +m[4], +m[5], +m[6]) - (m[7] === "-" ? -1 : 1) * ((+m[8]) * 60 + (+m[9])) * 60000;
  return new Date(t).toISOString();
}

class Mailbox {
  constructor(c) { this.c = c; this.selected = ""; }

  async folders() {
    const lines = await this.c.run('LIST "" "*"');
    const out = [];
    for (const l of lines) {
      const m = /^LIST /i.exec(l);
      if (!m) continue;
      const [flags, , name] = parse(l.slice(5));
      const f = (Array.isArray(flags) ? flags : []).map(String);
      if (f.some(x => /\\Noselect|\\NonExistent/i.test(x))) continue;
      const raw = String(name);
      const sp = raw.toUpperCase() === "INBOX" ? SPECIAL[0] : SPECIAL.find(([flag]) => f.some(x => x.toLowerCase() === flag.toLowerCase()));
      if (f.some(x => /\\Important/i.test(x))) continue;
      out.push({ id: raw, role: sp ? sp[1] : "", label: sp ? sp[2] : decodeMUtf7(raw).replace(/^\[Gmail\]\//, "") });
    }
    const order = r => { const i = SPECIAL.findIndex(s => s[1] === r); return i < 0 ? 99 : i; };
    return out.sort((a, b) => order(a.role) - order(b.role) || a.label.localeCompare(b.label, "hu"));
  }

  async unseen(folder = "INBOX") {
    const r = await this.c.run(cmd("STATUS ", astr(folder), " (UNSEEN MESSAGES)"));
    const l = r.find(x => /^STATUS /i.test(x)) || "";
    return { unseen: Number(/UNSEEN (\d+)/i.exec(l)?.[1] || 0), total: Number(/MESSAGES (\d+)/i.exec(l)?.[1] || 0) };
  }

  async open(folder, write = false) {
    const key = `${write ? "W" : "R"}:${folder}`;
    if (this.selected === key) return;
    await this.c.run(cmd(write ? "SELECT " : "EXAMINE ", astr(folder)));
    this.selected = key;
  }

  /* lista: legújabb elöl; q = Gmail keresőkifejezés (pl. from:anna rendelés) */
  async list(folder, { page = 0, size = 30, q = "" } = {}) {
    await this.open(folder);
    const search = q ? await this.c.run(cmd("UID SEARCH CHARSET UTF-8 X-GM-RAW ", astr(q))) : await this.c.run("UID SEARCH ALL");
    const uids = (search.find(x => /^SEARCH/i.test(x)) || "").replace(/^SEARCH\s*/i, "").split(/\s+/).filter(Boolean).map(Number).sort((a, b) => b - a);
    const slice = uids.slice(page * size, page * size + size);
    if (!slice.length) return { total: uids.length, items: [] };
    const rows = fetchData(await this.c.run(`UID FETCH ${slice.join(",")} (UID FLAGS INTERNALDATE RFC822.SIZE ENVELOPE BODYSTRUCTURE)`));
    const items = rows.map(r => {
      const env = envelopeOf(r.ENVELOPE);
      const parts = partsOf(r.BODYSTRUCTURE);
      const flags = (Array.isArray(r.FLAGS) ? r.FLAGS : []).map(String);
      const textPart = parts.find(p => p.type === "text/plain" && !isAttachment(p)) || parts.find(p => p.type === "text/html" && !isAttachment(p));
      return {
        uid: Number(r.UID), date: internalDate(r.INTERNALDATE) || IMAP_DATE(env.date), size: Number(r["RFC822.SIZE"]) || 0,
        subject: env.subject, from: env.from[0] || null, to: env.to, seen: flags.some(f => /\\Seen/i.test(f)), flagged: flags.some(f => /\\Flagged/i.test(f)),
        answered: flags.some(f => /\\Answered/i.test(f)), attach: parts.some(isAttachment), _text: textPart
      };
    }).sort((a, b) => b.uid - a.uid);
    /* előnézet: minden levél első szöveges részének eleje, egy menetben lekérve */
    const want = items.filter(i => i._text);
    if (want.length) {
      const res = await this.c.runMany(want.map(i => `UID FETCH ${i.uid} (BODY.PEEK[${i._text.part}]<0.700>)`));
      want.forEach((i, k) => {
        const d = fetchData(res[k] || [])[0] || {};
        const key = Object.keys(d).find(x => x.startsWith("BODY["));
        if (!key) return;
        let txt = decodeCharset(decodeTransfer(String(d[key] || ""), i._text.encoding), i._text.params.charset);
        if (i._text.type === "text/html") txt = htmlToText(txt);
        i.snippet = snippetOf(txt);
      });
    }
    items.forEach(i => delete i._text);
    return { total: uids.length, items };
  }

  /* egy levél: fejléc, szöveg/HTML, csatolmányok listája, beágyazott (cid) képek base64-ben */
  async message(folder, uid, { markSeen = true } = {}) {
    await this.open(folder, markSeen);
    const [r] = fetchData(await this.c.run(`UID FETCH ${Number(uid)} (UID FLAGS INTERNALDATE ENVELOPE BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (REFERENCES LIST-UNSUBSCRIBE)])`));
    if (!r) throw new ImapError("A levél nem található (lehet, hogy közben törölték).");
    const env = envelopeOf(r.ENVELOPE);
    const parts = partsOf(r.BODYSTRUCTURE);
    const headerKey = Object.keys(r).find(k => k.startsWith("BODY[HEADER"));
    const hdr = String(r[headerKey] || "").replace(/\r\n[ \t]+/g, " ");
    const references = (/^References:\s*(.*)$/im.exec(hdr)?.[1] || "").trim();
    const html = parts.find(p => p.type === "text/html" && !isAttachment(p));
    const text = parts.find(p => p.type === "text/plain" && !isAttachment(p));
    const inline = parts.filter(p => !isAttachment(p) && p.cid && p.size < 3_000_000);
    const need = [html, text, ...inline].filter(Boolean);
    const res = need.length ? await this.c.runMany(need.map(p => `UID FETCH ${Number(uid)} (BODY.PEEK[${p.part}])`)) : [];
    const bodyOf = k => { const d = fetchData(res[k] || [])[0] || {}; const key = Object.keys(d).find(x => x.startsWith("BODY[")); return key ? String(d[key] || "") : ""; };
    const out = {
      uid: Number(uid), folder, date: internalDate(r.INTERNALDATE) || IMAP_DATE(env.date), ...env, references,
      flags: (Array.isArray(r.FLAGS) ? r.FLAGS : []).map(String), html: "", text: "", inline: {},
      attachments: parts.filter(isAttachment).map(p => ({ part: p.part, filename: p.filename || `csatolmany-${p.part}`, type: p.type, size: approxSize(p) }))
    };
    need.forEach((p, k) => {
      const raw = bodyOf(k);
      if (p === html) out.html = decodeCharset(decodeTransfer(raw, p.encoding), p.params.charset);
      else if (p === text) out.text = decodeCharset(decodeTransfer(raw, p.encoding), p.params.charset);
      else out.inline[p.cid] = { type: p.type, base64: p.encoding === "base64" ? raw.replace(/\s+/g, "") : btoa(decodeTransfer(raw, p.encoding)) };
    });
    if (markSeen && !out.flags.some(f => /\\Seen/i.test(f))) { await this.c.run(`UID STORE ${Number(uid)} +FLAGS.SILENT (\\Seen)`); out.flags.push("\\Seen"); }
    return out;
  }

  /* csatolmány base64-ben (a böngésző fejti vissza, így a szervernek nem kell) */
  async attachment(folder, uid, part) {
    if (!/^\d+(\.\d+)*$/.test(String(part))) throw new ImapError("Hibás csatolmány.");
    await this.open(folder);
    const [r] = fetchData(await this.c.run(`UID FETCH ${Number(uid)} (BODYSTRUCTURE)`));
    const p = partsOf(r?.BODYSTRUCTURE).find(x => x.part === String(part));
    if (!p) throw new ImapError("A csatolmány nem található.");
    const [d] = fetchData(await this.c.run(`UID FETCH ${Number(uid)} (BODY.PEEK[${p.part}])`));
    const key = Object.keys(d || {}).find(x => x.startsWith("BODY["));
    const raw = String(d?.[key] || "");
    const base64 = p.encoding === "base64" ? raw.replace(/\s+/g, "") : btoa(decodeTransfer(raw, p.encoding));
    return { filename: p.filename || `csatolmany-${p.part}`, type: p.type, base64 };
  }

  async flag(folder, uid, { seen, flagged } = {}) {
    await this.open(folder, true);
    const cmds = [];
    if (seen !== undefined) cmds.push(`UID STORE ${Number(uid)} ${seen ? "+" : "-"}FLAGS.SILENT (\\Seen)`);
    if (flagged !== undefined) cmds.push(`UID STORE ${Number(uid)} ${flagged ? "+" : "-"}FLAGS.SILENT (\\Flagged)`);
    for (const c of cmds) await this.c.run(c);
  }

  async move(folder, uid, target) {
    await this.open(folder, true);
    await this.c.run(cmd(`UID MOVE ${Number(uid)} `, astr(target)));
  }
}
/* base64 rész valódi mérete kb. 3/4 */
const approxSize = p => (p.encoding === "base64" ? Math.round(p.size * 0.74) : p.size);
