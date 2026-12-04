/* Levelezés az adminban: a bolt Gmail fiókjának levelei (IMAP-on olvasva), küldés SMTP-n,
 * aláírás és sablonok (D1-ben, a „meta” táblában), vásárlói előzmények a feladóhoz. */
import { json, esc, nowIso, SITE } from "./core.js";
import { withImap, imapReady } from "./imap.js";
import { sendMail, mailReady, fromOf, shopEmail, htmlToText } from "./mail.js";
import { parseList, validAddr } from "./smtp.js";

const SETTINGS_KEY = "mail:settings";
const MAX_ATTACH = 18 * 1024 * 1024; /* nyers bájt; base64-ben ~24 MB – a Gmail 25 MB-os korlátja alatt */

export function defaultSignature(s = {}, env = {}) {
  const email = String(s.email || env.SMTP_USER || "infonscard@gmail.com");
  const phone = String(s.phone || "").trim();
  return `<table cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#1d2433;margin-top:6px">
<tr>
<td style="padding:0 14px 0 0;vertical-align:middle"><a href="${SITE}"><img src="${SITE}/img/brand/email-logo.png" width="72" height="72" alt="NS Card" style="display:block;border:0;border-radius:12px"></a></td>
<td style="padding:0 0 0 14px;vertical-align:middle;border-left:3px solid #ffcb3d">
<strong style="font-size:15px;color:#0b1530">NS Card csapata</strong><br>
<span style="color:#5b6477">Pokémon TCG webshop – boosterek, ETB-k, tinek, kollekciók</span><br>
<a href="${SITE}" style="color:#0b1530;font-weight:bold;text-decoration:none">www.nscard.hu</a>
&nbsp;·&nbsp; <a href="mailto:${esc(email)}" style="color:#0b1530;text-decoration:none">${esc(email)}</a>${phone ? `&nbsp;·&nbsp; <a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}" style="color:#0b1530;text-decoration:none">${esc(phone)}</a>` : ""}
</td>
</tr>
</table>`;
}

export const DEFAULT_TEMPLATES = [
  {
    id: "erdeklodes", name: "Válasz érdeklődésre (készlet, ár)", subject: "Re: Érdeklődés",
    html: `<p>Kedves {nev}!</p>
<p>Köszönjük, hogy írtál nekünk, és örülünk, hogy az NS Cardot választanád!</p>
<p>A kérdezett termék [jelenleg készleten van / várhatóan ekkor érkezik: …]. Az ára [… Ft]. A <a href="https://www.nscard.hu/products">www.nscard.hu</a> oldalon azonnal megrendelheted; a hétköznap délelőtt leadott rendeléseket általában még aznap feladjuk.</p>
<p>Ha előre szeretnéd lefoglalni, vagy több darabot vinnél, válaszolj erre a levélre, és egyeztetünk.</p>
<p>Üdvözlettel:</p>`
  },
  {
    id: "rendeles", name: "Tájékoztatás a rendelésről", subject: "Tájékoztatás a(z) {rendeles} számú rendelésedről",
    html: `<p>Kedves {nev}!</p>
<p>Köszönjük a rendelésedet! A(z) <strong>{rendeles}</strong> számú rendeléseddel kapcsolatban írunk:</p>
<p>[Ide írd a tájékoztatást – pl. a csomag feladásának időpontja, egy termék késése vagy a cserelehetőség.]</p>
<p>A rendelésed állapotát bármikor megnézheted itt: <a href="https://www.nscard.hu/rendeles">www.nscard.hu/rendeles</a>.</p>
<p>Ha kérdésed van, csak válaszolj erre a levélre – szívesen segítünk.</p>
<p>Üdvözlettel:</p>`
  }
];

const cleanHtml = (h, n = 60000) => String(h || "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "").replace(/javascript:/gi, "").slice(0, n);
function sanitizeSettings(raw, s, env) {
  const templates = (Array.isArray(raw?.templates) ? raw.templates : []).slice(0, 30).map((t, i) => ({
    id: String(t?.id || `t${Date.now()}${i}`).replace(/[^\w-]/g, "").slice(0, 40) || `t${i}`,
    name: String(t?.name || "Sablon").slice(0, 80), subject: String(t?.subject || "").slice(0, 200), html: cleanHtml(t?.html)
  })).filter(t => t.name && t.html);
  return {
    signature: typeof raw?.signature === "string" ? cleanHtml(raw.signature, 20000) : defaultSignature(s, env),
    signatureOn: raw?.signatureOn !== false,
    templates: raw && Array.isArray(raw.templates) ? templates : DEFAULT_TEMPLATES.map(t => ({ ...t })),
    updatedAt: raw?.updatedAt || ""
  };
}
export async function mailSettings(DB, s, env) {
  let raw = null;
  try { const v = (await DB?.prepare("SELECT v FROM meta WHERE k = ?").bind(SETTINGS_KEY).first())?.v; raw = v ? JSON.parse(v) : null; } catch {}
  return sanitizeSettings(raw, s, env);
}

const folderOk = f => typeof f === "string" && f.length > 0 && f.length < 200 && !/[\r\n]/.test(f);

/* /api/admin/mail/... */
export async function handleMail({ request, env, DB, s, base, rest, method, readJson }) {
  const sub = rest[0] || "";
  const u = new URL(request.url);
  const q = k => u.searchParams.get(k) || "";

  if (sub === "settings" && method === "GET") return json(await mailSettings(DB, s, env));
  if (sub === "settings" && method === "PUT") {
    if (!DB) return json({ error: "Nincs adatbázis." }, 503);
    const b = await readJson(request, 400 * 1024);
    const clean = sanitizeSettings({ ...b, updatedAt: nowIso() }, s, env);
    await DB.prepare("INSERT OR REPLACE INTO meta (k, v, at) VALUES (?, ?, ?)").bind(SETTINGS_KEY, JSON.stringify(clean), nowIso()).run();
    return json(clean);
  }

  /* vásárlói előzmény a feladóhoz és címzett-javaslatok */
  if (sub === "contact" && method === "GET") {
    const email = q("email").trim().toLowerCase();
    if (!DB || !validAddr(email)) return json({ orders: [] });
    const { results } = await DB.prepare("SELECT id, created_at, status, total, name FROM orders WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 8").bind(email).all();
    const sub2 = await DB.prepare("SELECT confirmed, unsubscribed FROM subscribers WHERE lower(email) = ?").bind(email).first().catch(() => null);
    return json({ orders: results || [], subscriber: !!(sub2 && sub2.confirmed && !sub2.unsubscribed) });
  }
  if (sub === "contacts" && method === "GET") {
    const term = q("q").trim().toLowerCase().slice(0, 60);
    if (!DB || term.length < 2) return json({ contacts: [] });
    const like = `%${term.replace(/[%_]/g, "")}%`;
    const { results } = await DB.prepare(`SELECT email, MAX(name) AS name, MAX(at) AS at FROM (
      SELECT lower(email) AS email, name, created_at AS at FROM orders
      UNION ALL SELECT lower(email), name, created_at FROM messages
      UNION ALL SELECT lower(email), '' , created_at FROM subscribers
    ) WHERE email LIKE ? OR lower(name) LIKE ? GROUP BY email ORDER BY at DESC LIMIT 8`).bind(like, like).all();
    return json({ contacts: (results || []).map(r => ({ email: r.email, name: r.name || "" })) });
  }

  if (sub === "send" && method === "POST") {
    if (!mailReady(env)) return json({ error: "Az e-mail küldés nincs beállítva." }, 503);
    const b = await readJson(request, 32 * 1024 * 1024);
    const to = parseList(b?.to), cc = parseList(b?.cc), bcc = parseList(b?.bcc);
    const all = [...to, ...cc, ...bcc];
    if (!to.length) return json({ error: "Adj meg legalább egy címzettet." }, 400);
    const bad = all.find(a => !validAddr(a.addr));
    if (bad) return json({ error: `Hibás e-mail cím: ${bad.addr}` }, 400);
    if (all.length > 50) return json({ error: "Egy levélben legfeljebb 50 címzett lehet. Sok címzettnek a Hírlevél menüből küldj." }, 400);
    const subject = String(b?.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 250);
    if (!subject) return json({ error: "Add meg a levél tárgyát." }, 400);
    const html = cleanHtml(b?.html, 2_000_000);
    if (!htmlToText(html).trim() && !(b?.attachments || []).length) return json({ error: "A levél üres." }, 400);
    const attachments = (Array.isArray(b?.attachments) ? b.attachments : []).slice(0, 20).map(a => ({
      filename: String(a?.filename || "csatolmany").replace(/[\r\n"\\/]/g, "_").slice(0, 150),
      type: /^[\w.+-]+\/[\w.+-]+$/.test(String(a?.type || "")) ? String(a.type) : "application/octet-stream",
      base64: String(a?.base64 || "").replace(/^data:[^,]*,/, "").replace(/[^A-Za-z0-9+/=]/g, "")
    })).filter(a => a.base64);
    const bytes = attachments.reduce((n, a) => n + Math.floor(a.base64.length * 3 / 4), 0);
    if (bytes > MAX_ATTACH) return json({ error: "A csatolmányok együtt legfeljebb 18 MB-osak lehetnek (Gmail korlát). Nagyobb fájlhoz küldj megosztott linket." }, 413);
    const headers = {};
    const ref = String(b?.inReplyTo || "").replace(/[^\x21-\x7e]/g, "").slice(0, 300);
    if (ref) { headers["In-Reply-To"] = ref; headers.References = `${String(b?.references || "").replace(/[^\x20-\x7e]/g, "").slice(0, 1800)} ${ref}`.trim(); }
    const doc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1d2433">${html}</body></html>`;
    const r = await sendMail(env, s, { to, cc, bcc, subject, html: doc, text: htmlToText(html), attachments, headers, replyTo: shopEmail(env, s) || undefined });
    if (!r.ok) return json({ error: r.error || "A levél nem ment ki." }, 502);
    /* válasznál a régi levél „megválaszolt” jelölést kap (ha nem sikerül, nem baj) */
    if (b?.replyUid && folderOk(b?.replyFolder) && imapReady(env)) {
      try { await withImap(env, async m => { await m.open(b.replyFolder, true); await m.c.run(`UID STORE ${Number(b.replyUid)} +FLAGS.SILENT (\\Answered)`); }); } catch {}
    }
    return json({ ok: true, from: fromOf(env, s), to: to.map(a => a.addr), sentAt: nowIso() });
  }

  /* --- olvasás (IMAP) --- */
  if (!imapReady(env)) return json({ error: "A levelek olvasásához Gmail fiók kell (SMTP_USER + alkalmazásjelszó az SMTP_PASS-ban).", setup: true }, 503);
  try {
    if (sub === "status" && method === "GET") {
      return json(await withImap(env, async m => ({ user: String(env.IMAP_USER || env.SMTP_USER), from: fromOf(env, s), ...(await m.unseen("INBOX")) })));
    }
    if (sub === "folders" && method === "GET") {
      return json(await withImap(env, async m => {
        const folders = await m.folders();
        const inbox = folders.find(f => f.role === "inbox");
        if (inbox) Object.assign(inbox, await m.unseen(inbox.id));
        const junk = folders.find(f => f.role === "junk");
        if (junk) { try { Object.assign(junk, await m.unseen(junk.id)); } catch {} }
        return { folders, user: String(env.IMAP_USER || env.SMTP_USER) };
      }));
    }
    if (sub === "list" && method === "GET") {
      const folder = q("folder") || "INBOX";
      if (!folderOk(folder)) return json({ error: "Hibás mappa." }, 400);
      const page = Math.max(0, Math.min(500, Number(q("page")) || 0));
      return json(await withImap(env, m => m.list(folder, { page, size: 30, q: q("q").slice(0, 200) })));
    }
    if (sub === "message" && method === "GET") {
      const folder = q("folder") || "INBOX", uid = Number(q("uid"));
      if (!folderOk(folder) || !uid) return json({ error: "Hibás kérés." }, 400);
      return json(await withImap(env, m => m.message(folder, uid, { markSeen: q("peek") !== "1" })));
    }
    if (sub === "attachment" && method === "GET") {
      const folder = q("folder") || "INBOX", uid = Number(q("uid"));
      if (!folderOk(folder) || !uid) return json({ error: "Hibás kérés." }, 400);
      return json(await withImap(env, m => m.attachment(folder, uid, q("part"))));
    }
    if (sub === "flag" && method === "POST") {
      const b = await readJson(request, 4096);
      if (!folderOk(b?.folder) || !Number(b?.uid)) return json({ error: "Hibás kérés." }, 400);
      await withImap(env, m => m.flag(b.folder, b.uid, { seen: typeof b.seen === "boolean" ? b.seen : undefined, flagged: typeof b.flagged === "boolean" ? b.flagged : undefined }));
      return json({ ok: true });
    }
    if (sub === "move" && method === "POST") {
      const b = await readJson(request, 4096);
      if (!folderOk(b?.folder) || !Number(b?.uid) || !["trash", "inbox", "junk", "all"].includes(b?.to)) return json({ error: "Hibás kérés." }, 400);
      await withImap(env, async m => {
        const folders = await m.folders();
        const target = folders.find(f => f.role === b.to);
        if (!target) throw new Error("A célmappa nem található.");
        if (target.id === b.folder) return;
        await m.move(b.folder, b.uid, target.id);
      });
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e?.message || "A levelezőszerver nem érhető el." }, 502);
  }
  return json({ error: "Ismeretlen levelezés kérés." }, 404);
}
