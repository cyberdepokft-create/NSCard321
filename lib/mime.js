/* MIME segédfüggvények a levelezéshez: kódolt fejlécek (RFC 2047/2231), base64, quoted-printable, karakterkészletek.
 * A „bináris” szövegek latin1 sztringek (egy karakter = egy bájt), így a bájtok érintetlenek maradnak a dekódolásig. */

export function binToBytes(bin) {
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 255;
  return out;
}
export function bytesToBin(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

const ALIAS = { "utf8": "utf-8", "latin2": "iso-8859-2", "latin1": "windows-1252", "iso-8859-1": "windows-1252", "us-ascii": "utf-8", "ascii": "utf-8", "cp1250": "windows-1250", "cp1252": "windows-1252", "ks_c_5601-1987": "euc-kr" };
/* bájtok → szöveg a megadott karakterkészlettel; ismeretlennél UTF-8, ha az sem jó, latin2 */
export function decodeCharset(bin, charset = "utf-8") {
  const label = ALIAS[String(charset || "utf-8").trim().toLowerCase()] || String(charset || "utf-8").trim().toLowerCase();
  const bytes = binToBytes(bin);
  try { return new TextDecoder(label, { fatal: label === "utf-8" }).decode(bytes); }
  catch {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { try { return new TextDecoder("iso-8859-2").decode(bytes); } catch { return new TextDecoder("utf-8").decode(bytes); } }
  }
}

export function decodeQP(s, header = false) {
  let t = String(s);
  if (header) t = t.replace(/_/g, " ");
  return t.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}
export function decodeB64(s) {
  let t = String(s).replace(/[^A-Za-z0-9+/=]/g, "");
  t = t.replace(/=+$/, "");
  t = t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0));
  while (t.length % 4) t += "=";
  try { return atob(t); } catch { return ""; }
}
/* tartalom-átviteli kódolás visszafejtése (bináris sztring marad) */
export function decodeTransfer(bin, encoding = "") {
  const e = String(encoding || "").toLowerCase();
  if (e === "base64") return decodeB64(bin);
  if (e === "quoted-printable") return decodeQP(bin);
  return bin;
}

/* RFC 2047: =?charset?B?…?= és =?charset?Q?…?= (a szomszédos kódolt szavak közti szóköz elhagyandó) */
export function decodeWords(v) {
  if (v == null) return "";
  const s = String(v);
  if (!/=\?[^?]+\?[bBqQ]\?/.test(s)) return /[\x80-\xff]/.test(s) ? decodeCharset(s, "utf-8") : s;
  return s.replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?[^?]+\?[bBqQ]\?)/g, "$1")
    .replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bBqQ])\?([^?]*)\?=/g, (m, cs, enc, text) => decodeCharset(enc.toUpperCase() === "B" ? decodeB64(text) : decodeQP(text, true), cs));
}

/* paraméterlista (IMAP: ["NAME", "x.pdf", "CHARSET", "UTF-8"]) → objektum; RFC 2231 (name*=utf-8''…, name*0*=…) is */
export function paramsOf(list) {
  const raw = {};
  if (Array.isArray(list)) for (let i = 0; i + 1 < list.length; i += 2) raw[String(list[i]).toLowerCase()] = list[i + 1] == null ? "" : String(list[i + 1]);
  const out = {}, cont = {};
  for (const [k, v] of Object.entries(raw)) {
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(k);
    if (!m) { out[k] = decodeWords(v); continue; }
    (cont[m[1]] ||= []).push({ n: Number(m[2] || 0), v, enc: !!m[3] || (!m[2] && k.endsWith("*")) });
  }
  for (const [k, parts] of Object.entries(cont)) {
    parts.sort((a, b) => a.n - b.n);
    let charset = "utf-8", bin = "";
    parts.forEach((p, i) => {
      let v = p.v;
      if (p.enc) {
        if (i === 0) { const m = /^([^']*)'[^']*'(.*)$/.exec(v); if (m) { charset = m[1] || "utf-8"; v = m[2]; } }
        bin += v.replace(/%([0-9A-Fa-f]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16)));
      } else bin += v;
    });
    out[k] = decodeCharset(bin, charset);
  }
  return out;
}

/* HTML → rövid szöveges előnézet */
export function htmlToText(html) {
  return String(html || "")
    .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, "\"").replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t ]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}
export function snippetOf(text, n = 140) {
  return String(text || "").replace(/^>.*$/gm, "").replace(/\s+/g, " ").trim().slice(0, n);
}

/* módosított UTF-7 (IMAP mappanevek, pl. „[Gmail]/Elk&APw-ld&APY-tt levelek”) */
export function decodeMUtf7(s) {
  return String(s || "").replace(/&([^-]*)-/g, (m, b) => {
    if (!b) return "&";
    const bin = atob(b.replace(/,/g, "/") + "===".slice((b.length + 3) % 4));
    let out = "";
    for (let i = 0; i + 1 < bin.length; i += 2) out += String.fromCharCode((bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1));
    return out;
  });
}
