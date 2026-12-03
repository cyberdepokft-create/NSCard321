import fs from "node:fs";
const src = fs.readFileSync("public/assets/js/admin.js", "utf8");
const a = src.indexOf("  const same = (a, b)"), b = src.indexOf("  const listNames");
const { mergeCatalog } = new Function(src.slice(a, b) + "\nreturn { mergeCatalog };")();
const P = (id, o = {}) => ({ id, name: "P" + id, price: 1000, stock: 5, ...o });
const base = { products: [P(1), P(2), P(3)], settings: { shippingHome: 2500, faq: [] } };
// Norbert: stock of P1 -> 2, new product id 4 "Norbert új", shipping 3000
const remote = { products: [P(1, { stock: 2 }), P(2), P(3), P(4, { name: "Norbert új" })], settings: { shippingHome: 3000, faq: [] } };
// Bence: price of P1 -> 1200, deleted P3, new product id 4 "Bence új", faq changed
const draft = { products: [P(4, { name: "Bence új" }), P(1, { price: 1200 }), P(2)], settings: { shippingHome: 2500, faq: [{ q: "x" }] } };
const m = mergeCatalog(base, remote, draft);
const byName = Object.fromEntries(m.products.map(p => [p.name, p]));
const ok = (c, msg) => { if (!c) { console.error("FAIL", msg, JSON.stringify(m.products)); process.exit(1); } };
ok(byName.P1.stock === 2 && byName.P1.price === 1200, "field merge");
ok(!byName.P3, "draft delete kept");
ok(byName["Norbert új"]?.id === 4, "remote new kept id");
ok(byName["Bence új"]?.id === 5, "draft new renumbered");
ok(m.settings.shippingHome === 3000 && m.settings.faq.length === 1, "settings merge");
ok(m.report.renumbered.includes("Bence új") && m.report.changed.has("P1"), "report");
// conflict: both changed price
const m2 = mergeCatalog(base, { ...remote, products: [P(1, { price: 900 }), P(2), P(3)] }, { ...draft, products: [P(1, { price: 1200 }), P(2), P(3)] });
ok(m2.products[0].price === 1200 && m2.report.conflicts.has("P1"), "conflict");
console.log("OK – admin összefésülés");
