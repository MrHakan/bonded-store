/* Writes a ledger exactly as version 1.0.0 stored one, for a made-up ship:
     node tests/fixtures/make-v1.js 2026-12-23T14:20:00Z > ledger.json
   ledger-v1.json is this, frozen at that time. */
"use strict";
module.exports = function (nowISO) {
  const now = new Date(nowISO).getTime(), DAY = 864e5;
  const people = [["1", "A. YILMAZ", "MASTER"], ["2", "K. ŞAHİN", "CH. OFF"], ["4", "M. ÖZTÜRK", "2ND OFF"], ["7", "R. SANTOS", "BOSUN"],
    ["9", "J. DELA CRUZ", "AB"], ["10", "E. BAUTISTA", "AB"], ["12", "O. KOVALENKO", "FITTER"], ["15", "D. REYES", "OILER"], ["18", "I. ĞÜLER", "COOK"]]
    .map((p, i) => ({ id: "P" + (i + 1), no: p[0], name: p[1], rank: p[2], off: false, offAt: "" }));
  people[5].off = true; people[5].offAt = new Date(now - 4 * DAY).toISOString();
  const items = [["CIG-01", "WINSTON RED", 18.5, 42, "ctn"], ["CIG-02", "MARLBORO GOLD", 21, 17, "ctn"], ["BEV-01", "COCA-COLA 330 ML", 0.6, 188, "can"],
    ["BEV-02", "SAN MIGUEL 330 ML", 1.1, 96, "can"], ["SNK-01", "SNICKERS", 0.9, 4, "pcs"], ["SNK-02", "PRINGLES ORIGINAL", 2.4, 23, "pcs"],
    ["HYG-01", "COLGATE 100 ML", 2.1, 0, "pcs"], ["HYG-02", "GILLETTE MACH3 BLADES, PACK OF 4", 9.75, 11, "pack"], ["TEL-01", "PHONE CARD 20", 20, 3, "pcs"], ["SNK-03", "ÇAY, RİZE 500 G", 3.25, 14, "pack"]]
    .map((x, i) => ({ id: "I" + (i + 1), code: x[0], name: x[1], price: x[2], qty: x[3], unit: x[4] }));
  const sales = [];
  const sell = (daysAgo, p, i, qty) => {
    const who = p < 0 ? { id: "ENT", name: "MASTER ENTERTAINMENT" } : people[p], it = items[i];
    sales.push({ id: "S" + (sales.length + 1), ts: new Date(now - daysAgo * DAY + sales.length * 61000).toISOString(), pid: who.id, pname: who.name, iid: it.id, code: it.code, iname: it.name, qty: qty, price: it.price });
  };
  [[38, 3, 0, 2], [37, 4, 2, 24], [35, -1, 3, 24], [33, 6, 0, 4], [31, 1, 8, 1], [18, 3, 0, 2], [18, 3, 4, 6], [16, 4, 1, 1], [16, 4, 8, 1], [14, -1, 3, 48], [14, -1, 5, 6],
    [12, 6, 0, 4], [12, 6, 2, 24], [9, 7, 7, 1], [9, 8, 9, 2], [7, 5, 0, 3], [7, 5, 8, 2], [5, 2, 5, 3], [3, 1, 2, 12], [2, 3, 8, 1], [1, 0, 1, 1]].forEach(a => sell(...a));
  const moved = sales[18];
  moved.movedFrom = moved.pname; moved.movedAt = new Date(now - DAY).toISOString(); moved.pid = "ENT"; moved.pname = "MASTER ENTERTAINMENT";
  const m = nowISO.slice(0, 7);
  return { v: 1, store: { name: "MT EXAMPLE", cur: "$" }, people: people, items: items, sales: sales,
    months: { [m]: { carryCash: 312.4, carryWorth: 1604.25, restock: 420, closed: false, closedAt: "" } }, seq: { p: 9, i: 10 } };
};
if (require.main === module) process.stdout.write(JSON.stringify(module.exports(process.argv[2])) + "\n");
