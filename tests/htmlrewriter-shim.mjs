/* Egyszerű HTMLRewriter a Node-os tesztekhez (a Cloudflare-ben a valódi fut).
 * Csak amit a függvényeink használnak: tag, #id, [attr], [attr="érték"], :not([attr]) szelektorok;
 * setAttribute, getAttribute, setInnerContent, append, remove. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "title", "textarea"]);
const escHtml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function parseSel(sel) {
  const out = { tag: "", id: "", attrs: [], not: [] };
  let s = sel.trim();
  s = s.replace(/:not\(\[([\w-]+)\]\)/g, (m, a) => { out.not.push(a); return ""; });
  s = s.replace(/\[([\w-]+)(?:="([^"]*)")?\]/g, (m, a, v) => { out.attrs.push([a, v ?? null]); return ""; });
  s = s.replace(/#([\w-]+)/, (m, id) => { out.id = id; return ""; });
  out.tag = s.trim().toLowerCase();
  return out;
}
function parseAttrs(str) {
  const attrs = [];
  const re = /([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(str))) attrs.push([m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ""]);
  return attrs;
}
function matches(el, sel) {
  if (sel.tag && el.tag !== sel.tag) return false;
  const get = n => el.attrs.find(a => a[0] === n);
  if (sel.id && get("id")?.[1] !== sel.id) return false;
  for (const [a, v] of sel.attrs) { const at = get(a); if (!at || (v !== null && at[1] !== v)) return false; }
  for (const a of sel.not) if (get(a)) return false;
  return true;
}
function parse(html) {
  const els = [];
  const stack = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) { const el = stack[i]; el.end = m.index; el.closeEnd = re.lastIndex; stack.length = i; break; }
      }
      continue;
    }
    const el = { tag, attrs: parseAttrs(m[3] || ""), start: m.index, startEnd: re.lastIndex, end: null, closeEnd: null };
    els.push(el);
    if (VOID.has(tag) || m[4]) { el.end = el.startEnd; el.closeEnd = el.startEnd; el.void = true; continue; }
    if (RAW.has(tag)) {
      const close = html.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
      const closeEnd = html.indexOf(">", close) + 1;
      el.end = close; el.closeEnd = closeEnd;
      re.lastIndex = closeEnd;
      continue;
    }
    stack.push(el);
  }
  return els;
}

export class HTMLRewriter {
  constructor() { this.handlers = []; }
  on(sel, handler) { this.handlers.push([parseSel(sel), handler]); return this; }
  run(html) {
    const els = parse(html);
    const ops = [];
    for (const [sel, h] of this.handlers) {
      for (const el of els) {
        if (!matches(el, sel) || el.removed) continue;
        const api = {
          tagName: el.tag,
          getAttribute: n => el.attrs.find(a => a[0] === n)?.[1] ?? null,
          hasAttribute: n => el.attrs.some(a => a[0] === n),
          setAttribute(n, v) { const a = el.attrs.find(x => x[0] === n); if (a) a[1] = String(v); else el.attrs.push([n, String(v)]); el.attrsChanged = true; },
          setInnerContent(c, o = {}) { el.inner = o.html ? String(c) : escHtml(c); },
          append(c, o = {}) { (el.appends ||= []).push(o.html ? String(c) : escHtml(c)); },
          remove() { el.removed = true; }
        };
        h.element?.(api);
      }
    }
    for (const el of els) {
      if (el.removed) { ops.push([el.start, el.closeEnd, ""]); continue; }
      if (el.attrsChanged) ops.push([el.start, el.startEnd, `<${el.tag}${el.attrs.map(([n, v]) => ` ${n}="${String(v).replace(/"/g, "&quot;")}"`).join("")}${el.void ? "" : ""}>`]);
      if (el.inner !== undefined) ops.push([el.startEnd, el.end, el.inner + (el.appends || []).join("")]);
      else if (el.appends) ops.push([el.end, el.end, el.appends.join("")]);
    }
    /* hátulról előre, hogy a pozíciók ne csússzanak el; a beágyazott (eltávolított) elemek műveleteit kihagyjuk */
    ops.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    let out = html;
    let lastStart = Infinity;
    for (const [s, e, txt] of ops) {
      if (e > lastStart) continue;
      out = out.slice(0, s) + txt + out.slice(e);
      lastStart = s;
    }
    return out;
  }
  transform(res) {
    const self = this;
    const text = res.text().then(t => self.run(t));
    const body = new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(await text)); c.close(); } });
    return new Response(body, { status: res.status, headers: res.headers });
  }
}
