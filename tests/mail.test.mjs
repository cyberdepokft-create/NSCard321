// Levelezés teszt: álcázott Gmail IMAP szerver (Gmail-szerű válaszokkal) és SMTP szerver, az admin API-n keresztül.
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { if (s === "cloudflare:sockets") return { url: "data:text/javascript,export const connect = (...a) => globalThis.__connect(...a);", shortCircuit: true }; return n(s, c); }`));

const ROOT = process.argv[2] || new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const imp = p => import(`${ROOT}/${p}`);

class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...a) { const s = new Stmt(this.db, this.sql); s.args = a.map(v => v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v); return s; }
  _p() { return this.db.prepare(this.sql); }
  async first() { const r = this._p().get(...this.args); return r ? { ...r } : null; }
  async all() { return { results: this._p().all(...this.args).map(r => ({ ...r })) }; }
  async run() { const r = this._p().run(...this.args); return { meta: { changes: Number(r.changes) } }; }
}
class D1 {
  constructor() { this.db = new DatabaseSync(":memory:"); }
  prepare(sql) { return new Stmt(this.db, sql); }
  async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; }
}

const catalog = { updatedAt: "2026-12-04T10:00:00.000Z", settings: { shopName: "NS Card", email: "infonscard@gmail.com", phone: "+36 30 123 4567", categories: [] }, products: [] };
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const j = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
  if (url.startsWith("https://raw.githubusercontent.com/")) return j(catalog);
  if (url.startsWith("https://api.github.com/repos/")) return init.headers.Authorization === "Bearer good-token-0123456789abcdef" ? j({ permissions: { push: true } }) : j({ message: "Bad" }, 401);
  throw new Error("Váratlan fetch: " + url);
};

/* ---------------- álcázott IMAP szerver ---------------- */
const b64 = s => Buffer.from(s, "utf8").toString("base64");
const latin = buf => Buffer.from(buf).toString("latin1");
const PDF = Buffer.from("%PDF-1.4 teszt számla").toString("base64");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString("base64");
const qp = s => [...Buffer.from(s, "utf8")].map(c => (c > 126 || c === 61 ? "=" + c.toString(16).toUpperCase().padStart(2, "0") : String.fromCharCode(c))).join("");
const iso2 = s => Buffer.from(s.replace(/ő/g, "õ").replace(/ű/g, "û"), "latin1"); /* durva iso-8859-2 közelítés a tesztben nem kell: ASCII-t használunk */

const mailboxes = {
  INBOX: { flags: "(\\HasNoChildren)", msgs: [
    { uid: 101, flags: [], date: "04-Dec-2026 09:15:00 +0100", size: 2400,
      env: `("Fri, 4 Dec 2026 09:15:00 +0100" "=?UTF-8?B?${b64("Érdeklődés ETB-ről")}?=" (("=?UTF-8?Q?Kov=C3=A1cs_Anna?=" NIL "anna" "example.com")) (("Kovács Anna" NIL "anna" "example.com")) (("Kovács Anna" NIL "anna" "example.com")) ((NIL NIL "infonscard" "gmail.com")) NIL NIL NIL "<abc@example.com>")`,
      bs: `(("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "QUOTED-PRINTABLE" 120 3 NIL NIL NIL NIL)("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "BASE64" 200 3 NIL NIL NIL NIL) "ALTERNATIVE" ("BOUNDARY" "b1") NIL NIL NIL)`,
      parts: { "1": qp("Szia! Van még Prismatic ETB készleten? Köszönöm, Anna"), "2": b64("<p>Szia! Van még <b>Prismatic ETB</b> készleten?</p><img src=\"https://tracker.example/x.png\"><script>alert(1)</script>") },
      header: "References: <elozo@example.com>\r\n\r\n" },
    { uid: 102, flags: ["\\Seen"], date: "03-Dec-2026 18:40:00 +0100", size: 51000,
      env: `("Thu, 3 Dec 2026 18:40:00 +0100" "Szamla" (("Bolt Bela" NIL "bela" "example.com")) NIL NIL ((NIL NIL "infonscard" "gmail.com")) (("Masolat" NIL "cc" "example.com")) NIL NIL "<szamla@example.com>")`,
      bs: `((("TEXT" "PLAIN" ("CHARSET" "ISO-8859-2") NIL NIL "QUOTED-PRINTABLE" 40 1 NIL NIL NIL NIL)("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "7BIT" 80 1 NIL NIL NIL NIL) "ALTERNATIVE" ("BOUNDARY" "b2") NIL NIL NIL)("IMAGE" "PNG" ("NAME" "logo.png") "<logo1>" NIL "BASE64" 12 NIL ("INLINE" ("FILENAME" "logo.png")) NIL NIL)("APPLICATION" "PDF" ("NAME" "x.pdf") NIL NIL "BASE64" 40000 NIL ("ATTACHMENT" ("FILENAME*" "utf-8''sz%C3%A1mla%202026.pdf")) NIL NIL) "MIXED" ("BOUNDARY" "b3") NIL NIL NIL)`,
      parts: { "1.1": "Csatolom a sz=E1ml=E1t.", "1.2": "<p>Csatolom a számlát.</p><img src=\"cid:logo1\">", "2": PNG, "3": PDF }, header: "\r\n" },
    { uid: 103, flags: ["\\Seen", "\\Flagged"], date: "01-Dec-2026 08:00:00 +0000", size: 300,
      env: `("Tue, 1 Dec 2026 08:00:00 +0000" "Egyszeru level" ((NIL NIL "noreply" "pelda.hu")) NIL NIL ((NIL NIL "infonscard" "gmail.com")) NIL NIL NIL "<egy@pelda.hu>")`,
      bs: `("TEXT" "PLAIN" ("CHARSET" "US-ASCII") NIL NIL "7BIT" 30 1 NIL NIL NIL NIL)`,
      parts: { "1": "Ez egy egyszeru szoveges level." }, header: "\r\n" }
  ] },
  "[Gmail]": { flags: "(\\HasChildren \\Noselect)", msgs: [] },
  "[Gmail]/Elk&APw-ld&APY-tt levelek": { flags: "(\\HasNoChildren \\Sent)", msgs: [] },
  "[Gmail]/Kuka": { flags: "(\\HasNoChildren \\Trash)", msgs: [] },
  "[Gmail]/Spam": { flags: "(\\HasNoChildren \\Junk)", msgs: [] },
  "[Gmail]/Fontos": { flags: "(\\HasNoChildren \\Important)", msgs: [] },
  "Vasarlok": { flags: "(\\HasNoChildren)", msgs: [] }
};
const imapLog = [];
let loginOk = true;

function imapServer() {
  const enc = new TextEncoder();
  let push;
  const readable = new ReadableStream({ start(c) { push = s => c.enqueue(typeof s === "string" ? new Uint8Array(Buffer.from(s, "latin1")) : s); } });
  let buf = "", selected = null, pendingLit = null;
  const reply = s => push(s);
  const quoteBody = s => `{${Buffer.byteLength(s, "latin1")}}\r\n${s}`;
  function fetchItems(m, items) {
    const out = [`UID ${m.uid}`];
    if (/FLAGS/.test(items)) out.push(`FLAGS (${m.flags.join(" ")})`);
    if (/INTERNALDATE/.test(items)) out.push(`INTERNALDATE "${m.date}"`);
    if (/RFC822\.SIZE/.test(items)) out.push(`RFC822.SIZE ${m.size}`);
    if (/ENVELOPE/.test(items)) out.push(`ENVELOPE ${m.env}`);
    if (/BODYSTRUCTURE/.test(items)) out.push(`BODYSTRUCTURE ${m.bs}`);
    let r;
    const re = /BODY\.PEEK\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/g;
    while ((r = re.exec(items))) {
      const sec = r[1];
      if (/^HEADER\.FIELDS/.test(sec)) { out.push(`BODY[${sec}] ${quoteBody(m.header)}`); continue; }
      let body = m.parts[sec] ?? "";
      if (r[2] !== undefined) { body = body.slice(Number(r[2]), Number(r[2]) + Number(r[3])); out.push(`BODY[${sec}]<${r[2]}> ${quoteBody(body)}`); }
      else out.push(`BODY[${sec}] ${quoteBody(body)}`);
    }
    return `* ${m.uid - 100} FETCH (${out.join(" ")})\r\n`;
  }
  function handle(line) {
    imapLog.push(line);
    const m = /^(\S+) (.*)$/.exec(line);
    const [_, tag, rest] = m;
    const ok = (t = "OK done") => reply(`${tag} ${t}\r\n`);
    const name = s => s.replace(/^"|"$/g, "").replace(/\\"/g, "\"");
    if (/^LOGIN /i.test(rest)) return loginOk ? ok("OK infonscard@gmail.com authenticated (Success)") : reply(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
    if (/^LIST /i.test(rest)) { for (const [n, b] of Object.entries(mailboxes)) reply(`* LIST ${b.flags} "/" "${n}"\r\n`); return ok("OK Success"); }
    if (/^STATUS /i.test(rest)) { const n = name(/^STATUS ("[^"]*"|\S+)/i.exec(rest)[1]); const box = mailboxes[n]; reply(`* STATUS "${n}" (UNSEEN ${box.msgs.filter(x => !x.flags.includes("\\Seen")).length} MESSAGES ${box.msgs.length})\r\n`); return ok("OK Success"); }
    if (/^(SELECT|EXAMINE) /i.test(rest)) { const n = name(rest.replace(/^(SELECT|EXAMINE) /i, "")); if (!mailboxes[n]) return reply(`${tag} NO [NONEXISTENT] Unknown Mailbox\r\n`); selected = mailboxes[n]; reply(`* ${selected.msgs.length} EXISTS\r\n`); return ok(`OK [READ-WRITE] ${n} selected. (Success)`); }
    if (/^UID SEARCH/i.test(rest)) {
      let list = selected.msgs;
      const g = /X-GM-RAW (.*)$/i.exec(rest);
      if (g) { const term = name(g[1]).toLowerCase(); list = list.filter(x => (x.env + Object.values(x.parts).join(" ")).toLowerCase().includes(term) || (term === "érdeklődés" && x.uid === 101)); }
      reply(`* SEARCH ${list.map(x => x.uid).join(" ")}\r\n`); return ok("OK SEARCH completed (Success)");
    }
    if (/^UID FETCH /i.test(rest)) {
      const [, set, items] = /^UID FETCH (\S+) \((.*)\)$/i.exec(rest);
      const uids = set.split(",").map(Number);
      for (const x of selected.msgs.filter(x => uids.includes(x.uid))) reply(fetchItems(x, items));
      return ok("OK Success");
    }
    if (/^UID STORE /i.test(rest)) {
      const [, uid, sign, flags] = /^UID STORE (\d+) ([+-])FLAGS\.SILENT \((.*)\)$/i.exec(rest);
      const msg = selected.msgs.find(x => x.uid === Number(uid));
      for (const f of flags.split(" ")) { if (sign === "+") { if (!msg.flags.includes(f)) msg.flags.push(f); } else msg.flags = msg.flags.filter(y => y !== f); }
      return ok("OK Success");
    }
    if (/^UID MOVE /i.test(rest)) {
      const [, uid, target] = /^UID MOVE (\d+) (.*)$/i.exec(rest);
      const i = selected.msgs.findIndex(x => x.uid === Number(uid));
      mailboxes[name(target)].msgs.push(selected.msgs.splice(i, 1)[0]);
      return ok("OK [COPYUID 1 x y] (Success)");
    }
    if (/^LOGOUT/i.test(rest)) { reply("* BYE LOGOUT Requested\r\n"); return ok("OK 73 good day (Success)"); }
    return reply(`${tag} BAD Unknown command\r\n`);
  }
  const writable = new WritableStream({
    write(chunk) {
      buf += latin(chunk);
      for (;;) {
        if (pendingLit) {
          if (buf.length < pendingLit.n) return;
          pendingLit.text += buf.slice(0, pendingLit.n); buf = buf.slice(pendingLit.n);
          const t = pendingLit; pendingLit = null;
          const i = buf.indexOf("\r\n");
          if (i < 0) { pendingLit = { ...t, n: 0, waitLine: true }; return; }
          const restLine = buf.slice(0, i); buf = buf.slice(i + 2);
          handle(t.head + `"${Buffer.from(t.text, "latin1").toString("utf8")}"` + restLine);
          continue;
        }
        const i = buf.indexOf("\r\n");
        if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const lit = /\{(\d+)\}$/.exec(line);
        if (lit) { pendingLit = { head: line.slice(0, -lit[0].length), n: Number(lit[1]), text: "" }; reply("+ go ahead\r\n"); continue; }
        handle(line);
      }
    }
  });
  setTimeout(() => push("* OK Gimap ready for requests from 1.2.3.4\r\n"), 0);
  return { readable, writable, close() {} };
}

/* ---------------- álcázott SMTP szerver ---------------- */
const smtpMails = [];
function smtpServer() {
  let push, buf = "", data = null, cur = { rcpt: [] };
  const readable = new ReadableStream({ start(c) { push = s => c.enqueue(new TextEncoder().encode(s)); } });
  const writable = new WritableStream({
    write(chunk) {
      buf += new TextDecoder().decode(chunk);
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data += buf.slice(0, end); buf = buf.slice(end + 5);
          smtpMails.push({ ...cur, data }); data = null; cur = { rcpt: [] };
          push("250 2.0.0 OK queued\r\n"); continue;
        }
        const i = buf.indexOf("\r\n"); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^EHLO/.test(line)) push("250-smtp.gmail.com\r\n250-AUTH LOGIN PLAIN\r\n250 SMTPUTF8\r\n");
        else if (/^AUTH/.test(line)) push("235 2.7.0 Accepted\r\n");
        else if (/^MAIL FROM/.test(line)) { cur.from = line; push("250 OK\r\n"); }
        else if (/^RCPT TO:<(.+)>/.test(line)) { cur.rcpt.push(/<(.+)>/.exec(line)[1]); push("250 OK\r\n"); }
        else if (line === "DATA") { data = ""; push("354 Go ahead\r\n"); }
        else if (line === "QUIT") push("221 bye\r\n");
        else push("250 OK\r\n");
      }
    }
  });
  setTimeout(() => push("220 smtp.gmail.com ESMTP\r\n"), 0);
  return { readable, writable, close() {}, startTls() { return this; } };
}
globalThis.__connect = ({ hostname }) => (/imap/.test(hostname) ? imapServer() : smtpServer());

const ASSETS = { fetch: async u => { const p = new URL(u).pathname; if (p === "/sync-config.json") return new Response(JSON.stringify({ owner: "o", repo: "r", branch: "main", path: "public/store/catalog.json" })); return new Response("nincs", { status: 404 }); } };
const env = { DB: new D1(), ASSETS, SMTP_USER: "infonscard@gmail.com", SMTP_PASS: "abcd efgh ijkl mnop" };
const ADMIN = { Authorization: "Bearer good-token-0123456789abcdef" };
const api = async (path, { method = "GET", body } = {}) => {
  const m = await imp("functions/api/admin/[[path]].js");
  const request = new Request(`https://www.nscard.hu/api/admin/${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { "Content-Type": "application/json", ...ADMIN } });
  const res = await m.onRequest({ request, env, params: { path: path.split("?")[0].split("/") } });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
};

// mappák: magyar nevek, \Noselect és \Important kimarad, a Beérkezettnél olvasatlan szám
let r = await api("mail/folders");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.deepEqual(r.data.folders.map(f => f.label), ["Beérkezett", "Elküldött", "Spam", "Kuka", "Vasarlok"]);
assert.equal(r.data.folders[0].unseen, 1);
assert.equal(r.data.folders[1].id, "[Gmail]/Elk&APw-ld&APY-tt levelek");

// lista: legújabb elöl, dekódolt tárgy és feladó, előnézet, csatolmány jelzés, jelzők
r = await api("mail/list?folder=INBOX");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.total, 3);
const [m3, m2, m1] = r.data.items; // nagyobb UID = később érkezett → elöl
assert.equal(m1.uid, 101); assert.equal(m1.subject, "Érdeklődés ETB-ről"); assert.equal(m1.from.name, "Kovács Anna"); assert.equal(m1.from.addr, "anna@example.com");
assert.equal(m1.seen, false); assert.equal(m1.attach, false); assert.match(m1.snippet, /^Szia! Van még Prismatic ETB készleten/);
assert.equal(m1.date, "2026-12-04T08:15:00.000Z");
assert.equal(m2.attach, true); assert.equal(m2.snippet, "Csatolom a számlát.");
assert.equal(m3.flagged, true); assert.equal(m3.snippet, "Ez egy egyszeru szoveges level.");
assert.ok(imapLog.some(l => /EXAMINE "INBOX"/.test(l)), "listázáskor csak olvasásra nyitjuk meg");

// keresés ékezetes szóval (UTF-8 literál)
r = await api(`mail/list?folder=INBOX&q=${encodeURIComponent("érdeklődés")}`);
assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual(r.data.items.map(x => x.uid), [101]);
assert.ok(imapLog.some(l => /UID SEARCH CHARSET UTF-8 X-GM-RAW "érdeklődés"/.test(l)));

// egy levél: HTML, szöveg, válaszcímek, olvasottnak jelölés
r = await api("mail/message?folder=INBOX&uid=101");
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.match(r.data.html, /<b>Prismatic ETB<\/b>/); assert.match(r.data.text, /Köszönöm, Anna/);
assert.equal(r.data.messageId, "<abc@example.com>"); assert.equal(r.data.references, "<elozo@example.com>");
assert.equal(r.data.to[0].addr, "infonscard@gmail.com");
assert.ok(mailboxes.INBOX.msgs[0].flags.includes("\\Seen"));
r = await api("mail/folders"); assert.equal(r.data.folders[0].unseen, 0);

// csatolmány és beágyazott kép, ISO-8859-2 szöveg
r = await api("mail/message?folder=INBOX&uid=102");
assert.equal(r.data.text, "Csatolom a számlát.");
assert.deepEqual(r.data.attachments.map(a => [a.part, a.filename, a.type]), [["3", "számla 2026.pdf", "application/pdf"]]);
assert.equal(r.data.inline.logo1.base64, PNG); assert.equal(r.data.cc[0].addr, "cc@example.com");
r = await api("mail/attachment?folder=INBOX&uid=102&part=3");
assert.equal(r.data.filename, "számla 2026.pdf"); assert.equal(Buffer.from(r.data.base64, "base64").toString("utf8"), "%PDF-1.4 teszt számla");
r = await api("mail/attachment?folder=INBOX&uid=102&part=3;DROP"); assert.equal(r.status, 502);

// csillag, olvasatlan, kukába helyezés
r = await api("mail/flag", { method: "POST", body: { folder: "INBOX", uid: 101, flagged: true, seen: false } });
assert.equal(r.status, 200); assert.ok(mailboxes.INBOX.msgs[0].flags.includes("\\Flagged")); assert.ok(!mailboxes.INBOX.msgs[0].flags.includes("\\Seen"));
r = await api("mail/move", { method: "POST", body: { folder: "INBOX", uid: 103, to: "trash" } });
assert.equal(r.status, 200); assert.equal(mailboxes["[Gmail]/Kuka"].msgs[0].uid, 103); assert.equal(mailboxes.INBOX.msgs.length, 2);
r = await api("mail/move", { method: "POST", body: { folder: "INBOX", uid: 101, to: "valahova" } }); assert.equal(r.status, 400);

// aláírás és sablonok: alapértelmezés (az elkészített aláírás + 2 sablon), mentés, szkript kiszűrése
r = await api("mail/settings");
assert.equal(r.data.templates.length, 2); assert.match(r.data.signature, /NS Card csapata/); assert.match(r.data.signature, /\+36 30 123 4567/); assert.equal(r.data.signatureOn, true);
r = await api("mail/settings", { method: "PUT", body: { signature: "<p>Üdv: Norbi</p><script>x()</script>", signatureOn: true, templates: [...r.data.templates, { name: "Új", subject: "Tárgy", html: "<p onclick=\"x()\">Szia {nev}!</p>" }] } });
assert.equal(r.status, 200); assert.equal(r.data.signature, "<p>Üdv: Norbi</p>"); assert.equal(r.data.templates.length, 3); assert.equal(r.data.templates[2].html, "<p>Szia {nev}!</p>");
r = await api("mail/settings"); assert.equal(r.data.templates.length, 3);

// küldés: több címzett, másolat, titkos másolat, csatolmány, válasz-fejlécek, a régi levél „megválaszolt” lesz
r = await api("mail/send", { method: "POST", body: { to: "Kovács Anna <anna@example.com>", cc: "cc@example.com", bcc: ["titkos@example.com"], subject: "Re: Érdeklődés ETB-ről", html: "<p>Szia Anna! Igen, van készleten.</p>", attachments: [{ filename: "árlista.pdf", type: "application/pdf", base64: PDF }], inReplyTo: "<abc@example.com>", references: "<elozo@example.com>", replyFolder: "INBOX", replyUid: 101 } });
assert.equal(r.status, 200, JSON.stringify(r.data));
const sent = smtpMails.at(-1);
assert.deepEqual(sent.rcpt, ["anna@example.com", "cc@example.com", "titkos@example.com"]);
assert.match(sent.data, /^Cc: <cc@example.com>/m); assert.doesNotMatch(sent.data, /titkos@example.com/);
assert.match(sent.data, /^In-Reply-To: <abc@example.com>/m); assert.match(sent.data, /^References: <elozo@example.com> <abc@example.com>/m);
assert.match(sent.data, /Content-Type: multipart\/mixed/); assert.match(sent.data, new RegExp(PDF.slice(0, 20).replace(/[+/]/g, "\\$&")));
assert.ok(mailboxes.INBOX.msgs[0].flags.includes("\\Answered"));
// hibás címzett, üres tárgy, túl nagy csatolmány
r = await api("mail/send", { method: "POST", body: { to: "rossz-cim", subject: "x", html: "<p>x</p>" } }); assert.equal(r.status, 400);
r = await api("mail/send", { method: "POST", body: { to: "a@example.com", subject: "", html: "<p>x</p>" } }); assert.equal(r.status, 400);
r = await api("mail/send", { method: "POST", body: { to: "a@example.com", subject: "x", html: "<p>x</p>", attachments: [{ filename: "nagy.bin", base64: "A".repeat(25 * 1024 * 1024) }] } }); assert.equal(r.status, 413);

// vásárlói előzmény és címzett-javaslat
await env.DB.prepare("INSERT INTO orders (id, created_at, updated_at, status, email, name, total, paid, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind("NSC-1", "2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z", "shipped", "Anna@Example.com", "Kovács Anna", 19990, 1, "{}").run().catch(async e => { throw e; });
r = await api("mail/contact?email=anna@example.com"); assert.equal(r.data.orders[0].id, "NSC-1");
r = await api("mail/contacts?q=kov"); assert.deepEqual(r.data.contacts, [{ email: "anna@example.com", name: "Kovács Anna" }]);

// teljes export: katalógus + adatbázis + levélsablonok
r = await api("export");
assert.equal(r.data.kind, "nscard-export"); assert.equal(r.data.catalog.settings.shopName, "NS Card"); assert.equal(r.data.database.orders[0].id, "NSC-1"); assert.equal(r.data.mail.templates.length, 3);
assert.match(r.headers.get("Content-Disposition"), /nscard-teljes-export-\d{4}-\d{2}-\d{2}\.json/);

// rossz jelszó: érthető hiba
loginOk = false;
r = await api("mail/list?folder=INBOX"); assert.equal(r.status, 502); assert.match(r.data.error, /alkalmazásjelszót/);
loginOk = true;

console.log("OK – levelezés:", imapLog.length, "IMAP parancs,", smtpMails.length, "elküldött levél");
