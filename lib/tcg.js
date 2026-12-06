/* Single kártya adatok a TCGdex nyílt adatbázisából (https://tcgdex.dev, kulcs nélkül): név, szett, sorszám, ritkaság,
 * kép és Cardmarket ár (EUR) → javasolt ár forintban (az aktuális EUR/HUF árfolyammal, az MNB-hez közeli ECB árfolyam). */
import { nowIso, clean } from "./core.js";
import { metaGet, metaSet } from "./backup.js";

const API = "https://api.tcgdex.net/v2";
export const TCG_LANGS = ["en", "ja", "de", "fr", "it", "es", "pt-br", "zh-tw", "id", "th", "ko", "nl", "pl", "ru"];
const langOf = l => (TCG_LANGS.includes(String(l)) ? String(l) : "en");

async function getJson(url, fetchFn = fetch) {
  const res = await fetchFn(url, { headers: { Accept: "application/json", "User-Agent": "nscard-webshop" }, cf: { cacheTtl: 3600, cacheEverything: true } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`A kártya adatbázis most nem érhető el (${res.status}).`);
  return res.json();
}

/* szettek listája (naponta frissítve, az adatbázisban tárolva) */
export async function tcgSets(DB, lang = "en", fetchFn = fetch) {
  const l = langOf(lang);
  const key = `tcg:sets:${l}`;
  if (DB) {
    const raw = await metaGet(DB, key);
    if (raw) { try { const c = JSON.parse(raw); if (Date.now() - c.at < 86400000 && Array.isArray(c.sets)) return c.sets; } catch {} }
  }
  const list = await getJson(`${API}/${l}/sets`, fetchFn) || [];
  const sets = list.map(x => ({ id: String(x.id), name: String(x.name || x.id), total: Number(x.cardCount?.official || x.cardCount?.total) || 0 }));
  if (DB && sets.length) await metaSet(DB, key, JSON.stringify({ at: Date.now(), sets }));
  return sets;
}

const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");
/* szett felismerése: TCGdex azonosító (sv03), név („Obsidian Flames”), vagy a szokásos rövidítés (OBF, PAF, SVI…) */
const ABBR = { svi: "sv01", pal: "sv02", obf: "sv03", mew: "sv03.5", "151": "sv03.5", par: "sv04", paf: "sv04.5", tef: "sv05", twm: "sv06", sfa: "sv06.5", scr: "sv07", ssp: "sv08", pre: "sv08.5",
  crz: "swsh12.5", sit: "swsh12", lor: "swsh11", asr: "swsh10", brs: "swsh9", fst: "swsh8", cel: "cel25", evs: "swsh7", cre: "swsh6", bst: "swsh5", shf: "swsh4.5", viv: "swsh4", cpa: "swsh3.5", daa: "swsh3", rcl: "swsh2", ssh: "swsh1" };
export function findSet(sets, q) {
  const n = norm(q);
  if (!n) return null;
  if (ABBR[n]) { const s = sets.find(x => x.id === ABBR[n]); if (s) return s; }
  return sets.find(x => norm(x.id) === n) || sets.find(x => norm(x.name) === n) || sets.find(x => norm(x.name).startsWith(n)) || sets.find(x => norm(x.name).includes(n)) || null;
}

const imgOf = (base, q = "high") => (base ? `${base}/${q}.webp` : "");

/* keresés: „Charizard ex” (név) vagy „OBF 125”, „sv03 125”, „Obsidian Flames 125/197” (szett + sorszám) */
export async function tcgSearch(DB, q, lang = "en", fetchFn = fetch) {
  const l = langOf(lang);
  const query = clean(q, 80);
  if (query.length < 2) return { cards: [] };
  const sets = await tcgSets(DB, l, fetchFn).catch(() => []);
  const setName = id => sets.find(s => s.id === id)?.name || id;
  const m = /^(.+?)\s*[#\s]\s*(\w{1,6})(?:\s*\/\s*\d+)?$/.exec(query);
  if (m && /\d/.test(m[2])) {
    const set = findSet(sets, m[1]);
    if (set) {
      const raw = m[2].replace(/^0+(?=\d)/, "");
      for (const local of [...new Set([raw, raw.padStart(3, "0"), m[2]])]) {
        const c = await getJson(`${API}/${l}/sets/${encodeURIComponent(set.id)}/${encodeURIComponent(local)}`, fetchFn).catch(() => null);
        if (c?.id) return { cards: [brief(c, set.name)], set };
      }
      return { cards: [], set, error: `A(z) ${set.name} szettben nincs ${m[2]} sorszámú kártya.` };
    }
  }
  const list = await getJson(`${API}/${l}/cards?name=${encodeURIComponent(query)}&pagination:page=1&pagination:itemsPerPage=36`, fetchFn) || [];
  return { cards: list.filter(c => c?.id).map(c => ({ id: c.id, name: c.name, localId: c.localId, setId: c.id.slice(0, c.id.lastIndexOf("-")), set: setName(c.id.slice(0, c.id.lastIndexOf("-"))), image: imgOf(c.image, "low") })).slice(0, 36) };
}
const brief = (c, setName = "") => ({ id: c.id, name: c.name, localId: c.localId, setId: c.set?.id || "", set: c.set?.name || setName, image: imgOf(c.image, "low") });

/* egy kártya minden adata + javasolt ár */
export async function tcgCard(DB, id, lang = "en", fetchFn = fetch) {
  const l = langOf(lang);
  const c = await getJson(`${API}/${l}/cards/${encodeURIComponent(String(id).slice(0, 60))}`, fetchFn);
  if (!c) return null;
  const cm = c.pricing?.cardmarket || null;
  const pick = (k, holo) => { const v = Number(cm?.[holo ? `${k}-holo` : k]); return Number.isFinite(v) && v > 0 ? v : null; };
  const variants = c.variants || {};
  const prices = cm ? {
    normal: { trend: pick("trend"), avg30: pick("avg30"), avg7: pick("avg7"), low: pick("low"), avg: pick("avg") },
    holo: { trend: pick("trend", true), avg30: pick("avg30", true), avg7: pick("avg7", true), low: pick("low", true), avg: pick("avg", true) },
    updated: cm.updated || "", unit: cm.unit || "EUR"
  } : null;
  return {
    id: c.id, name: c.name, localId: String(c.localId || ""), rarity: c.rarity || "", category: c.category || "", hp: c.hp || null, types: c.types || [],
    illustrator: c.illustrator || "", stage: c.stage || "", regulationMark: c.regulationMark || "",
    set: { id: c.set?.id || "", name: c.set?.name || "", official: Number(c.set?.cardCount?.official) || 0, total: Number(c.set?.cardCount?.total) || 0 },
    variants: { normal: !!variants.normal, reverse: !!variants.reverse, holo: !!variants.holo, firstEdition: !!variants.firstEdition },
    image: imgOf(c.image, "high"), thumb: imgOf(c.image, "low"),
    prices,
    cardmarketUrl: `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodeURIComponent(`${c.name} ${c.localId || ""}`.trim())}`
  };
}

/* EUR → HUF árfolyam (Frankfurter / ECB, 12 óráig tárolva); ha nem elérhető, a beállításban megadott vagy 395 */
export async function eurHuf(DB, s = {}, fetchFn = fetch) {
  const fallback = Number(s.eurHuf) > 200 ? Number(s.eurHuf) : 395;
  if (DB) {
    const raw = await metaGet(DB, "fx:eurhuf");
    if (raw) { try { const c = JSON.parse(raw); if (Date.now() - c.at < 12 * 3600000 && c.rate > 200) return { rate: c.rate, date: c.date, source: "ECB" }; } catch {} }
  }
  try {
    const res = await fetchFn("https://api.frankfurter.app/latest?from=EUR&to=HUF", { headers: { Accept: "application/json" } });
    const d = await res.json();
    const rate = Number(d?.rates?.HUF);
    if (rate > 200) {
      if (DB) await metaSet(DB, "fx:eurhuf", JSON.stringify({ at: Date.now(), rate, date: d.date || nowIso().slice(0, 10) }));
      return { rate, date: d.date || "", source: "ECB" };
    }
  } catch {}
  return { rate: fallback, date: "", source: "beállítás" };
}

/* javasolt bolti ár: Cardmarket trend (vagy 30 napos átlag) × árfolyam × (1 + felár), 10 Ft-ra kerekítve, legalább 100 Ft */
export function suggestPrice(eur, rate, markupPercent = 0, minPrice = 100) {
  const v = Number(eur);
  if (!(v > 0)) return 0;
  return Math.max(minPrice, Math.ceil(v * rate * (1 + (Number(markupPercent) || 0) / 100) / 10) * 10);
}
