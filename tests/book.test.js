/* The rules that decide what somebody pays. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const B = require("../app/js/book.js"), ENT = B.ENT;

const at = (d, t) => `${d}T${t || "10:00:00.000"}Z`;
function shop() {
  const S = B.blank();
  S.people.push({ id: "P1", no: "1", name: "A. YILMAZ", rank: "MASTER", off: false, offAt: "" }, { id: "P7", no: "7", name: "R. SANTOS", rank: "BOSUN", off: false, offAt: "" });
  S.items.push({ id: "I1", code: "CIG-01", name: "WINSTON RED", price: 18.5, qty: 40, unit: "ctn" }, { id: "I2", code: "SNK-01", name: "SNICKERS", price: 0.9, qty: 10, unit: "pcs" });
  return S;
}
const v1 = () => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/ledger-v1.json"), "utf8"));

/* ---------- upgrading ---------- */
test("a version 1 ledger opens with nothing lost and nothing changed", () => {
  const o = v1(), S = B.open(v1());
  assert.equal(S.v, 2);
  for (const k of ["people", "items", "sales"]) assert.deepEqual(S[k], o[k], k);
  assert.deepEqual(S.store, o.store); assert.deepEqual(S.seq, o.seq); assert.deepEqual(S.months, o.months);
  assert.deepEqual(S.moves, []);
  assert.equal(B.cash(S, "2026-12"), 224.15, "312.40 carried + 331.75 crew − 420.00 restocked");
});
test("opening twice is the same as opening once", () => {
  const once = B.open(v1()), twice = B.open(JSON.parse(JSON.stringify(once)));
  assert.deepEqual(twice, once);
});
test("damaged or foreign input never throws", () => {
  for (const x of [null, undefined, 3, "x", [], {}, { items: null, sales: [null, 4, {}], people: [{}], months: { rubbish: 1, "2026-09": null } }]) assert.equal(B.open(x).v, 2);
  assert.equal(B.looksLikeLedger({ items: [] }), false);
});

/* ---------- selling ---------- */
test("a basket becomes one line per product, and the stock follows", () => {
  const S = shop(), rows = B.charge(S, "P7", { I1: 2, I2: 3, gone: 4, I9: 0 }, at("2026-09-10"));
  assert.equal(rows.length, 2);
  assert.equal(B.spend(S, "P7", "2026-09"), 39.7);
  assert.deepEqual(S.items.map(i => i.qty), [38, 7]);
  assert.deepEqual([rows[0].pno, rows[0].prank, rows[0].price, rows[0].m], ["7", "BOSUN", 18.5, "2026-09"]);
});
test("nobody and nothing are both refused", () => {
  const S = shop();
  assert.deepEqual(B.charge(S, "P99", { I1: 1 }, at("2026-09-10")), []);
  assert.deepEqual(B.charge(S, "P7", {}, at("2026-09-10")), []);
  assert.equal(S.sales.length, 0); assert.equal(S.items[0].qty, 40);
});
test("a price change does not touch what is already sold", () => {
  const S = shop(); B.charge(S, "P7", { I1: 1 }, at("2026-09-10"));
  B.editItem(S, "I1", { name: "WINSTON RED", price: 25, code: "CIG-01", unit: "ctn" });
  assert.equal(B.spend(S, "P7", "2026-09"), 18.5);
});
test("removing a line puts the stock back", () => {
  const S = shop(), [a] = B.charge(S, "P7", { I1: 2 }, at("2026-09-10"));
  assert.equal(B.removeSales(S, [a.id]), 1);
  assert.equal(S.items[0].qty, 40); assert.equal(S.sales.length, 0);
});

/* ---------- Master Entertainment ---------- */
test("moving a line changes who pays, not the stock, and it can go back", () => {
  const S = shop(), [a] = B.charge(S, "P7", { I1: 2 }, at("2026-09-10"));
  B.moveToEnt(S, [a.id], at("2026-09-11"));
  assert.deepEqual([B.crewSold(S, "2026-09"), B.entSold(S, "2026-09"), B.cash(S, "2026-09"), S.items[0].qty], [0, 37, 0, 38]);
  B.moveBack(S, [a.id]);
  assert.deepEqual([a.pid, a.pname, a.movedFrom, a.fromPid], ["P7", "R. SANTOS", undefined, undefined]);
  assert.equal(B.crewSold(S, "2026-09"), 37);
});
test("a line goes back to the right one of two people with the same name", () => {
  const S = shop(); S.people.push({ id: "P8", no: "8", name: "R. SANTOS", rank: "AB", off: false, offAt: "" });
  const [a] = B.charge(S, "P8", { I1: 1 }, at("2026-09-10"));
  B.moveToEnt(S, [a.id], at("2026-09-11")); B.moveBack(S, [a.id]);
  assert.equal(a.pid, "P8");
});
test("a version 1 line that only kept a name is not guessed at", () => {
  const S = B.open(v1()), s = S.sales.find(x => x.movedFrom);
  S.people.push(Object.assign({}, S.people.find(p => p.name === s.movedFrom), { id: "twin", no: "77" }));
  assert.equal(B.moveBack(S, [s.id]), 0); assert.equal(s.pid, ENT);
  S.people.pop();
  assert.equal(B.moveBack(S, [s.id]), 1); assert.equal(s.pid, "P2");
});

/* ---------- stock ---------- */
test("a delivery adds stock and its cost to the month", () => {
  const S = shop(); B.receive(S, "I1", 20, 300, at("2026-09-05"));
  assert.equal(S.items[0].qty, 60); assert.equal(B.monthRec(S, "2026-09").restock, 300); assert.equal(B.cash(S, "2026-09"), -300);
});
test("a recount keeps the difference in the product's history", () => {
  const S = shop(); B.charge(S, "P7", { I1: 1 }, at("2026-09-05")); B.receive(S, "I1", 5, 0, at("2026-09-06"));
  assert.equal(B.setCount(S, "I1", 41, at("2026-09-07")), -3);
  assert.deepEqual(B.history(S, "I1").map(h => [h.kind, h.qty]), [["count", -3], ["in", 5], ["sold", -1]]);
  assert.equal(B.setCount(S, "I1", 41, at("2026-09-08")), 0);
});
test("a new product always gets a code nobody else has", () => {
  const S = shop(); S.items[0].code = "P001";
  assert.equal(B.addItem(S, { name: "A" }, at("2026-09-01")).code, "P002");
  assert.equal(B.addItem(S, { name: "B", code: "p002" }, at("2026-09-01")).code, "P003");
});

/* ---------- closing ---------- */
test("September can be closed in October, at September's figures", () => {
  const S = shop();
  B.charge(S, "P7", { I1: 2 }, at("2026-09-28"));
  B.charge(S, "P7", { I1: 4 }, at("2026-10-01")); B.receive(S, "I1", 10, 150, at("2026-10-02"));
  B.addItem(S, { name: "NEW", price: 100, qty: 1 }, at("2026-10-02"));
  const p = B.closeMonth(S, "2026-09", at("2026-10-03"));
  assert.equal(p.cash, 37); assert.equal(p.worth, 38 * 18.5 + 9, "38 cartons, not October's 44, and not the new product");
  const oct = B.monthRec(S, "2026-10");
  assert.deepEqual([oct.carryCash, oct.carryWorth, oct.restock, oct.closed], [37, 712, 150, false]);
  assert.equal(B.cash(S, "2026-10"), 37 + 74 - 150);
});
test("a sale after an early close goes on the next month, and the closed one does not move", () => {
  const S = shop();
  B.charge(S, "P7", { I1: 1 }, at("2026-09-20")); B.closeMonth(S, "2026-09", at("2026-09-25"));
  const [late] = B.charge(S, "P7", { I1: 1 }, at("2026-09-26"));
  assert.equal(late.m, "2026-10"); assert.equal(late.ts.slice(0, 7), "2026-09", "it still says when it really happened");
  assert.equal(B.sold(S, "2026-09"), 18.5); assert.equal(B.sold(S, "2026-10"), 18.5); assert.equal(B.cash(S, "2026-10"), 37);
});
test("a closed month refuses changes until it is reopened", () => {
  const S = shop(), [a] = B.charge(S, "P7", { I1: 1 }, at("2026-09-20"));
  B.closeMonth(S, "2026-09", at("2026-09-30"));
  assert.equal(B.removeSales(S, [a.id]), 0); assert.equal(B.moveToEnt(S, [a.id], at("2026-10-01")), 0);
  assert.equal(B.closeMonth(S, "2026-09", at("2026-10-01")), null, "nor can it be closed twice");
  assert.ok(B.reopenMonth(S, "2026-09")); assert.equal(B.moveToEnt(S, [a.id], at("2026-10-01")), 1);
  assert.equal(B.closeMonth(S, "2026-09", at("2026-10-01")).cash, 0); assert.equal(B.monthRec(S, "2026-10").carryCash, 0);
});
test("a month cannot be reopened under a closed one, or closed before it starts", () => {
  const S = shop(); B.closeMonth(S, "2026-09", at("2026-10-05")); B.closeMonth(S, "2026-10", at("2026-11-01"));
  assert.equal(B.reopenMonth(S, "2026-09"), false); assert.equal(B.reopenMonth(S, "2026-10"), true);
  assert.equal(B.closable(S, "2026-12", at("2026-11-01")), false);
});
test("December closes into January", () => {
  const S = shop(); B.charge(S, "P7", { I2: 1 }, at("2026-12-31", "23:59:59.000"));
  assert.equal(B.closeMonth(S, "2026-12", at("2027-01-01")).next, "2027-01"); assert.equal(B.monthRec(S, "2027-01").carryCash, 0.9);
});
test("closing drops who signed off that month, and nobody else", () => {
  const S = shop(); S.people[0].off = true; S.people[0].offAt = at("2026-09-20"); S.people[1].off = true; S.people[1].offAt = at("2026-10-02");
  B.closeMonth(S, "2026-09", at("2026-10-03"));
  assert.deepEqual(S.people.map(p => p.id), ["P7"]);
});
test("only a past month still open is overdue", () => {
  const S = shop(); assert.equal(B.overdue(S, at("2026-10-01")), "");
  B.charge(S, "P7", { I2: 1 }, at("2026-09-20"));
  assert.equal(B.overdue(S, at("2026-09-21")), ""); assert.equal(B.overdue(S, at("2026-10-01")), "2026-09");
  B.closeMonth(S, "2026-09", at("2026-10-01")); assert.equal(B.overdue(S, at("2026-10-01")), "");
});

/* ---------- Crew Data Master ---------- */
test("the payload is the shape slop-mobile.html produces", () => {
  const S = shop(); S.store.name = "MT EXAMPLE";
  const [a] = B.charge(S, "P7", { I1: 2 }, at("2026-09-10")), [b] = B.charge(S, "P1", { I2: 1 }, at("2026-09-11"));
  B.moveToEnt(S, [b.id], at("2026-09-12"));
  assert.deepEqual(B.slopxPayload(S, B.slopx(S, "2026-09").send, 5), {
    t: "slopx", v: 2, ts: 5, vessel: "MT EXAMPLE",
    entries: { 7: [["WINSTON RED", 2, a.ts]] }, ent: [["SNICKERS", 1, 0.9, "from A. YILMAZ", b.ts]],
    products: [["WINSTON RED", "CTN", 18.5, "", "", "CIG-01"], ["SNICKERS", "PCS", 0.9, "", "", "SNK-01"]]
  });
});
test("a line goes once, and a send that never arrived can be taken back", () => {
  const S = shop(); B.charge(S, "P7", { I1: 1 }, at("2026-09-10")); B.markSent(B.slopx(S, "2026-09").send, "A");
  B.charge(S, "P7", { I2: 1 }, at("2026-09-11"));
  let x = B.slopx(S, "2026-09"); assert.equal(x.send.length, 1);
  x = B.slopx(S, "2026-09", true); assert.equal(x.send.length, 2); B.markSent(x.send, "B");
  assert.deepEqual(B.lastSend(S, "2026-09"), { at: "B", n: 1 });
  B.takeBackSend(S, "2026-09", "B");
  assert.deepEqual(B.slopx(S, "2026-09").send.map(s => s.iname), ["SNICKERS"], "the first send stays sent");
});
test("somebody who left the ship can still be sent under their number", () => {
  const S = shop(); B.charge(S, "P7", { I1: 1 }, at("2026-09-10"));
  S.sales[0].pno = undefined;                                     /* as version 1 stored it */
  S.people[1].off = true; S.people[1].offAt = at("2026-09-20"); B.closeMonth(S, "2026-09", at("2026-09-30"));
  assert.equal(B.person(S, "P7"), null);
  const x = B.slopx(S, "2026-09"); assert.deepEqual(x.held, []);
  assert.deepEqual(Object.keys(B.slopxPayload(S, x.send, 0).entries), ["7"]);
});
test("but never once somebody else has that number", () => {
  const S = shop(); B.charge(S, "P7", { I1: 1 }, at("2026-09-10")); B.dropPeople(S, [S.people[1]]);
  S.people.push({ id: "P9", no: "7", name: "THE RELIEF", rank: "BOSUN", off: false, offAt: "" });
  const x = B.slopx(S, "2026-09"); assert.equal(x.send.length, 0); assert.deepEqual(x.held, [{ name: "R. SANTOS", why: "No. 7 is also THE RELIEF" }]);
});
test("no number, no send", () => {
  const S = shop(); S.people[1].no = ""; B.charge(S, "P7", { I1: 1 }, at("2026-09-10"));
  assert.deepEqual(B.slopx(S, "2026-09"), { send: [], held: [{ name: "R. SANTOS", why: "no crew number" }], sent: 0 });
});

/* ---------- CSV ---------- */
test("the CSV opens cleanly in Excel and its totals agree", () => {
  const S = shop(); S.people[1].name = 'O"NEIL, =CMD'; S.people[0].name = "=1+1";
  B.charge(S, "P7", { I1: 2 }, at("2026-09-10")); B.charge(S, "P1", { I2: 1 }, at("2026-09-11")); B.receive(S, "I2", 1, 50, at("2026-09-12"));
  const rows = B.csv(S, "2026-09"); assert.equal(rows.charCodeAt(0), 0xFEFF);
  const lines = rows.slice(1).split("\r\n");
  assert.equal(lines[0], "utc_date,utc_time,account,rank,product,code,qty,unit_price,amount,moved_from,crew_no");
  assert.equal(lines[1], '2026-09-10,10:00:00,"O""NEIL, =CMD",BOSUN,WINSTON RED,CIG-01,2,18.50,37.00,,7');
  assert.ok(lines[2].includes(",'=1+1,"), "a name is text, never a formula");
  assert.ok(lines.includes("Cash in hand,,,,,,,,-12.10"));
});
