/* Beszerzési árak és haszon kimutatás.
 * A beszerzési ár csak az adatbázisban van (a katalógus nyilvános, abba nem kerülhet). Rendeléskor a tételek
 * mellé elmentjük az akkori beszerzési árat, így a régi rendelések haszna később sem változik.
 * Számítás: termékbevétel = tételek ára − kedvezmények (arányosan) − beváltott pontok; haszon = termékbevétel − beszerzési költség.
 * ÁFA-s boltnál (27%) a bruttó árakból nettó hasznot is számolunk (a beszerzési árat bruttóban kell megadni). */
import { int, nowIso } from "./core.js";
import { soldSince } from "./db.js";

export async function costMap(DB) {
  const { results } = await DB.prepare("SELECT product_id, cost, updated_at FROM product_costs").all();
  const out = {};
  for (const r of results || []) out[r.product_id] = { cost: Number(r.cost) || 0, at: r.updated_at };
  return out;
}
/* {id: cost} – üres / null érték törli */
export async function saveCosts(DB, map) {
  const stmts = [];
  for (const [k, v] of Object.entries(map || {}).slice(0, 2000)) {
    const id = Number(k);
    if (!id) continue;
    if (v === null || v === "" || v === undefined) stmts.push(DB.prepare("DELETE FROM product_costs WHERE product_id = ?").bind(id));
    else stmts.push(DB.prepare("INSERT OR REPLACE INTO product_costs (product_id, cost, updated_at) VALUES (?, ?, ?)").bind(id, Math.min(100000000, int(v)), nowIso()));
  }
  for (let i = 0; i < stmts.length; i += 90) await DB.batch(stmts.slice(i, i + 90));
  return stmts.length;
}

const COUNTED = "status NOT IN ('cancelled','pending_payment')";
const bpMonth = iso => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit" }).format(new Date(iso)).slice(0, 7);
const parse = t => { try { return JSON.parse(t || "{}") || {}; } catch { return {}; } };

/* egy rendelés tételei a kedvezmények arányos levonásával */
export function orderLines(d, costs = {}) {
  const lines = Array.isArray(d.lines) ? d.lines : [];
  const gross = lines.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0);
  const off = (Number(d.discount) || 0) + (Number(d.packDiscount) || 0) + (Number(d.bulkDiscount) || 0) + (Number(d.pointsDiscount) || 0);
  const ratio = gross > 0 ? Math.max(0, 1 - off / gross) : 1;
  return lines.map(l => {
    const qty = Number(l.qty) || 0;
    const revenue = Math.round((Number(l.price) || 0) * qty * ratio);
    const unitCost = l.cost != null ? Number(l.cost) : costs[l.id]?.cost;
    return { id: Number(l.id), name: String(l.name || ""), category: String(l.category || ""), qty, revenue, cost: unitCost != null ? Math.round(unitCost * qty) : null, hasCost: unitCost != null };
  });
}

/* időszakos kimutatás + 12 havi bontás + készlet előrejelzés */
export async function buildReport(DB, catalog, { from, to, vat = "27%" }) {
  const costs = await costMap(DB);
  const vatRate = vat === "AAM" ? 0 : 27;
  const net = v => Math.round(v / (1 + vatRate / 100));
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  const byId = new Map(products.map(p => [Number(p.id), p]));
  const cats = new Map((catalog?.settings?.categories || []).map(c => [c.value, c.label]));

  const { results } = await DB.prepare(`SELECT id, created_at, total, data FROM orders WHERE ${COUNTED} AND created_at >= ? AND created_at < ? ORDER BY created_at`).bind(from, to).all();
  const tot = { orders: 0, revenue: 0, products: 0, shipping: 0, fees: 0, cost: 0, costed: 0, uncosted: 0, discounts: 0, points: 0 };
  const per = new Map();
  const perCat = new Map();
  for (const r of results || []) {
    const d = parse(r.data);
    tot.orders++;
    tot.revenue += Number(r.total) || 0;
    tot.shipping += Number(d.shipping) || 0;
    tot.fees += (Number(d.cod) || 0) + (Number(d.giftFee) || 0);
    tot.discounts += (Number(d.discount) || 0) + (Number(d.packDiscount) || 0) + (Number(d.bulkDiscount) || 0);
    tot.points += Number(d.pointsDiscount) || 0;
    for (const l of orderLines(d, costs)) {
      tot.products += l.revenue;
      const p = per.get(l.id) || { id: l.id, name: byId.get(l.id)?.name || l.name, category: byId.get(l.id)?.category || l.category, qty: 0, revenue: 0, cost: 0, costedRevenue: 0, missingCost: false };
      p.qty += l.qty;
      p.revenue += l.revenue;
      if (l.hasCost) { p.cost += l.cost; p.costedRevenue += l.revenue; tot.cost += l.cost; tot.costed += l.revenue; }
      else { p.missingCost = true; tot.uncosted += l.revenue; }
      per.set(l.id, p);
      const ck = p.category || "egyeb";
      const c = perCat.get(ck) || { category: ck, label: cats.get(ck) || ck, qty: 0, revenue: 0, cost: 0, costedRevenue: 0 };
      c.qty += l.qty; c.revenue += l.revenue;
      if (l.hasCost) { c.cost += l.cost; c.costedRevenue += l.revenue; }
      perCat.set(ck, c);
    }
  }
  const profitOf = x => x.costedRevenue - x.cost;
  const items = [...per.values()].map(p => ({ ...p, profit: profitOf(p), netProfit: net(profitOf(p)), margin: p.costedRevenue ? Math.round(profitOf(p) / p.costedRevenue * 1000) / 10 : null }));
  const categories = [...perCat.values()].map(c => ({ ...c, profit: profitOf(c), margin: c.costedRevenue ? Math.round(profitOf(c) / c.costedRevenue * 1000) / 10 : null })).sort((a, b) => b.revenue - a.revenue);
  const profit = tot.costed - tot.cost;
  const totals = {
    ...tot, profit, netProfit: net(profit), vatRate,
    margin: tot.costed ? Math.round(profit / tot.costed * 1000) / 10 : null,
    avgOrder: tot.orders ? Math.round(tot.revenue / tot.orders) : 0,
    costCoverage: tot.products ? Math.round(tot.costed / tot.products * 100) : 100
  };
  return {
    from, to, totals,
    top: [...items].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 15),
    topProfit: [...items].filter(x => x.margin != null).sort((a, b) => b.profit - a.profit).slice(0, 10),
    categories,
    months: await monthly(DB, costs, net),
    forecast: await forecast(DB, catalog, costs),
    missingCosts: products.filter(p => !p.hidden && !costs[p.id]).map(p => ({ id: p.id, name: p.name, price: p.price, stock: p.stock }))
  };
}

/* az utolsó 12 hónap (budapesti idő szerint) */
async function monthly(DB, costs, net) {
  const since = new Date(Date.now() - 370 * 86400000).toISOString();
  const { results } = await DB.prepare(`SELECT created_at, total, data FROM orders WHERE ${COUNTED} AND created_at >= ?`).bind(since).all();
  const map = new Map();
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15));
    map.set(d.toISOString().slice(0, 7), { month: d.toISOString().slice(0, 7), orders: 0, revenue: 0, products: 0, cost: 0, costed: 0 });
  }
  for (const r of results || []) {
    const m = map.get(bpMonth(r.created_at));
    if (!m) continue;
    const d = parse(r.data);
    m.orders++;
    m.revenue += Number(r.total) || 0;
    for (const l of orderLines(d, costs)) { m.products += l.revenue; if (l.hasCost) { m.cost += l.cost; m.costed += l.revenue; } }
  }
  return [...map.values()].map(m => ({ ...m, profit: m.costed - m.cost, netProfit: net(m.costed - m.cost) }));
}

/* készlet előrejelzés: az utolsó 30 / 90 nap eladásaiból napi átlag → mikor fogy el, mennyit érdemes rendelni */
export async function forecast(DB, catalog, costs = {}, { days = 30 } = {}) {
  const products = (Array.isArray(catalog?.products) ? catalog.products : []).filter(p => !p.hidden);
  const since90 = new Date(Date.now() - 90 * 86400000).toISOString();
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const { results } = await DB.prepare(`SELECT oi.product_id AS id, SUM(oi.qty) AS q90, SUM(CASE WHEN oi.created_at >= ? THEN oi.qty ELSE 0 END) AS q30, MIN(oi.created_at) AS first
    FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.active = 1 AND oi.created_at >= ? AND o.${COUNTED} GROUP BY oi.product_id`).bind(since30, since90).all();
  const sales = new Map((results || []).map(r => [Number(r.id), r]));
  const sold = await soldSince(DB, catalog?.settings?.stockSyncedAt);
  return products.map(p => {
    const r = sales.get(Number(p.id));
    const q30 = Number(r?.q30) || 0, q90 = Number(r?.q90) || 0;
    /* ha a termék 90 napnál frissebb, a tényleges napok számával osztunk */
    const firstDays = r?.first ? Math.max(7, Math.min(90, (Date.now() - Date.parse(r.first)) / 86400000)) : 90;
    const perDay = Math.max(q30 / 30, q90 / firstDays);
    const stock = Math.max(0, int(p.stock) - int(sold[p.id]));
    const daysLeft = perDay > 0 ? Math.floor(stock / perDay) : null;
    const reorder = perDay > 0 ? Math.max(0, Math.ceil(perDay * days) - stock) : 0;
    return { id: p.id, name: p.name, category: p.category, stock, sold30: q30, sold90: q90, perDay: Math.round(perDay * 100) / 100, daysLeft, reorder, cost: costs[p.id]?.cost ?? null, price: int(p.price), preorder: String(p.availability || "") === "preorder" };
  }).filter(x => x.sold90 > 0 || x.stock === 0).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || b.sold30 - a.sold30);
}
