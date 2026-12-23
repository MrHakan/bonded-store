/* The four screens and the sheets that open from them. Each view is a function
   of the ledger (S) and what is being looked at (V); actions change one of the
   two and redraw. */
"use strict";

const month = () => Book.bookMonth(S, nowUTC());
const who = id => Book.person(S, id);
const rankLine = p => [p.rank, p.no && "No. " + p.no].filter(Boolean).map(esc).join(" · ");
const hit = (q, ...parts) => !q || parts.join(" ").toUpperCase().indexOf(q.trim().toUpperCase()) >= 0;

/* ============================================================ SELL */
function vSell() {
  if (!S.items.length || !S.people.length) return `<div class="start">
    <h2>Set the store up</h2>
    <p>Two lists, once. After that a sale is a name and a tap.</p>
    <button class="step ${S.people.length ? "done" : ""}" data-act="${S.people.length ? "go" : "editPerson"}" data-arg="${S.people.length ? "people" : ""}">
      <b>${S.people.length ? plural(S.people.length, "person", "people") + " on the list" : "Add the first person"}</b><span>Name, rank and crew number</span></button>
    <button class="step ${S.items.length ? "done" : ""}" data-act="${S.items.length ? "go" : "editItem"}" data-arg="${S.items.length ? "stock" : ""}">
      <b>${S.items.length ? plural(S.items.length, "product") + " in stock" : "Add the first product"}</b><span>Name, price and how many you have</span></button>
    <p class="fine">Moving from another phone? <button class="link" data-act="storeSheet">Restore a backup</button></p>
  </div>`;
  const p = V.buyer && who(V.buyer), m = month(), late = m !== nowUTC().slice(0, 7);
  return `
  <div class="plate ${!p ? "blank" : p.id === Book.ENT ? "ent" : ""}">
    <button class="plate-who" data-act="pickBuyer">
      <span class="plate-t"><small>${p ? "Selling to" : "Nobody chosen yet"}</small>
      <b>${p ? esc(p.name) : "Who is buying?"}</b>
      ${p ? `<small>${rankLine(p)}</small>` : ""}</span>${icon("down")}
    </button>
    ${p ? `<button class="plate-sofar" data-act="person" data-arg="${esc(p.id)}"><span>${Book.monthName(m)} so far</span><b>${money(Book.spend(S, p.id, m))}</b>${icon("right")}</button>` : ""}
  </div>
  ${late ? `<p class="note">${Book.monthName(nowUTC().slice(0, 7))} is closed, so sales go on ${Book.monthName(m)}.</p>` : ""}
  ${searchBox("findSell", V.findSell, "Find a product", "sell")}
  <div id="sellList">${sellList()}</div>`;
}
function sellList() {
  const list = S.items.filter(i => hit(V.findSell, i.name, i.code))
    .sort((a, b) => ((a.qty <= 0) - (b.qty <= 0)) || Book.byName(a, b));
  return list.length ? `<div class="list">${list.map(sellRow).join("")}</div>`
    : empty("Nothing matches", "Check the spelling, or search by code.");
}
function sellRow(i) {
  const n = V.basket[i.id] || 0, over = n > i.qty;
  return `<div class="row prod ${n ? "in-basket" : ""} ${i.qty <= 0 && !n ? "none" : ""}" id="r-${esc(i.id)}">
    <button class="main" data-act="add" data-arg="${esc(i.id)}" aria-label="Add one ${esc(i.name)}">
      <b>${esc(i.name)}</b>
      <span class="under"><span>${money(i.price)}</span>${n
        ? (over ? `<em class="short">${i.qty > 0 ? "only " + i.qty : "none"} left</em>` : tally(n, V.fresh === i.id))
        : `<span>${i.qty > 0 ? esc(i.qty + " " + i.unit) + " left" : "none left"}</span>`}</span>
    </button>
    ${n ? `<button class="round" data-act="less" data-arg="${esc(i.id)}" aria-label="One less">${icon("minus")}</button>
      <button class="count" data-act="setQty" data-arg="${esc(i.id)}" aria-label="${n} ${esc(i.name)}. Type a number">${n}</button>` : ""}
    <button class="round ${n ? "" : "faint"}" data-act="add" data-arg="${esc(i.id)}" aria-label="${n ? "One more" : "Add"}">${icon("plus")}</button>
  </div>`;
}
/* The bar that commits the sale. The name is on the button because charging the
   wrong person is the one mistake here that costs somebody money. */
function vTill() {
  const lines = Book.basketLines(S, V.basket);
  if (V.view !== "sell" || !lines.length) return "";
  const n = lines.reduce((t, l) => t + l.qty, 0), p = V.buyer && who(V.buyer);
  return `<div class="till">
    <button class="till-sum" data-act="basket"><b>${money(Book.basketTotal(S, V.basket))}</b><span>${plural(n, "item")}</span></button>
    <button class="btn charge ${p && p.id === Book.ENT ? "ent" : ""}" data-act="${p ? "charge" : "pickBuyer"}">${p ? "Charge " + esc(p.id === Book.ENT ? "Master Ent." : p.name) : "Choose who is buying"}</button></div>`;
}
function basketSheet() {
  const lines = Book.basketLines(S, V.basket);
  if (!lines.length) return "";
  const p = V.buyer && who(V.buyer);
  return `${sheetHead("Basket", p ? "For " + esc(p.name) : "Nobody chosen yet")}
    <div class="list">${lines.map(l => sellRow(l.it).replace('id="r-', 'id="b-')).join("")}</div>
    <div class="total"><span>Total</span><b>${money(Book.basketTotal(S, V.basket))}</b></div>
    <button class="btn quiet" data-act="emptyBasket">Empty the basket</button>`;
}
function buyerSheet() {
  return `${sheetHead("Who is buying?")}
    ${S.people.length > 7 ? searchBox("findBuyer", V.findBuyer, "Name, rank or number") : ""}
    <div id="buyerList">${buyerList()}</div>`;
}
function buyerList() {
  const m = month(), q = V.findBuyer;
  const row = p => `<button class="row pick ${p.id === Book.ENT ? "ent" : ""}" data-act="setBuyer" data-arg="${esc(p.id)}" aria-pressed="${p.id === V.buyer}">
    <span class="main"><b>${esc(p.name)}</b><span class="under">${rankLine(p)}</span></span><span class="amt">${money(Book.spend(S, p.id, m))}</span></button>`;
  const list = Book.sortedPeople(S).filter(p => !p.off && hit(q, p.name, p.rank, p.no));
  return `<div class="list">${list.map(row).join("")}${hit(q, Book.ENT_NAME) ? row(who(Book.ENT)) : ""}</div>`;
}

/* ============================================================ STOCK */
function vStock() {
  const low = S.items.filter(i => i.qty > 0 && Book.isLow(i)).length, out = S.items.filter(i => i.qty <= 0).length;
  if (!S.items.length) return empty("No products yet", "Each one gets its own QR label as you add it.", '<button class="btn" data-act="editItem" data-arg="">Add a product</button>');
  return `
  <div class="figure"><span>Stock worth</span><b>${money(Book.stockWorth(S))}</b></div>
  ${searchBox("findStock", V.findStock, "Product or code", "stock")}
  ${segs("stockShow", V.stockShow, [["all", "All " + S.items.length], ["low", "Low " + low], ["out", "Out " + out]])}
  <div id="stockList">${stockList()}</div>
  <div class="pair"><button class="btn" data-act="editItem" data-arg="">Add a product</button>
    <button class="btn quiet" data-act="labels">Print QR labels</button></div>`;
}
function stockList() {
  const show = { all: () => true, low: i => i.qty > 0 && Book.isLow(i), out: i => i.qty <= 0 }[V.stockShow];
  const list = S.items.filter(i => show(i) && hit(V.findStock, i.name, i.code)).sort(Book.byName);
  return list.length ? `<div class="list">${list.map(i => `
    <button class="row" data-act="product" data-arg="${esc(i.id)}">
      <span class="main"><b>${esc(i.name)}</b><span class="under"><span>${esc(i.code)}</span><span>${money(i.price)}</span><span>${money(i.qty * i.price)} worth</span></span></span>
      <span class="left ${i.qty <= 0 ? "out" : Book.isLow(i) ? "low" : ""}"><b>${i.qty}</b><small>${esc(i.unit)}</small></span>
    </button>`).join("")}</div>`
    : empty(V.findStock ? "Nothing matches" : V.stockShow === "low" ? "Nothing is running low" : "Nothing is out", V.findStock ? "Check the spelling, or clear the search." : "Each product can have its own warning level.");
}
const KIND = { sold: "Sold to ", open: "First count", in: "Received", count: "Recounted" };
function productSheet(id) {
  const i = Book.item(S, id);
  if (!i) return "";
  const past = Book.history(S, id);
  return `${sheetHead(i.name, `${esc(i.code)} · ${money(i.price)} each`)}
    <div class="figure ${i.qty <= 0 ? "out" : Book.isLow(i) ? "low" : ""}"><span>${i.qty <= 0 ? "None left" : Book.isLow(i) ? "Running low" : "On the shelf"}</span><b>${i.qty} <small>${esc(i.unit)}</small></b></div>
    <button class="btn" data-act="receiveForm" data-arg="${esc(id)}">Receive stock</button>
    <div class="pair trio"><button class="btn quiet" data-act="count" data-arg="${esc(id)}">Recount</button>
      <button class="btn quiet" data-act="label" data-arg="${esc(id)}">QR label</button>
      <button class="btn quiet" data-act="editItem" data-arg="${esc(id)}">Edit</button></div>
    <h3>What moved it</h3>
    ${past.length ? `<div class="list plain">${past.slice(0, 40).map(h => `<div class="row"><span class="main"><b>${h.kind === "sold" ? "Sold to " + esc(h.who) : KIND[h.kind]}</b>
        <span class="under"><span>${Book.stamp(h.ts)}</span>${h.cost ? `<span>cost ${money(h.cost)}</span>` : ""}</span></span>
        <span class="amt ${h.qty > 0 ? "plus" : ""}">${h.qty > 0 ? "+" : "−"}${Math.abs(h.qty)}</span></div>`).join("")}</div>`
      : '<p class="fine">No sales or deliveries yet.</p>'}
    ${past.length > 40 ? `<p class="fine">${past.length - 40} older not shown.</p>` : ""}`;
}
function receiveSheet(id) {
  const i = Book.item(S, id);
  return `${sheetHead("Receive " + i.name, `${i.qty} ${esc(i.unit)} on the shelf now`)}
    <form data-submit="receive" data-arg="${esc(id)}" novalidate>
      <div class="pair">${field("How many " + i.unit, "qty", "", { type: "number", mode: "numeric", focus: true, ph: "0" })}
      ${field("What it cost", "cost", "", { type: "number", mode: "decimal", ph: "0.00" })}</div>
      <p class="fine">The cost is added to what ${Book.monthName(month())} spent on restocking. Leave it empty if it is already counted.</p>
      <button class="btn">Add to stock</button></form>`;
}
function itemSheet(id) {
  const i = id ? Book.item(S, id) : null;
  return `${sheetHead(i ? "Edit product" : "New product", i ? esc(i.name) : "")}
    <form data-submit="item" data-arg="${esc(id)}" novalidate>
      ${field("Name", "name", i && i.name, { focus: !i, ph: "WINSTON RED", caps: true })}
      <div class="pair">${field("Price", "price", i && i.price, { type: "number", mode: "decimal", ph: "0.00" })}
        ${i ? field("Unit", "unit", i.unit) : field("How many now", "qty", "", { type: "number", mode: "numeric", ph: "0" })}</div>
      <div class="pair">${i ? "" : field("Unit", "unit", "pcs")}
        ${field("Code", "code", i && i.code, { ph: i ? "" : "Set for you", caps: true })}
        ${field("Warn at", "low", i && i.low != null ? i.low : "", { type: "number", mode: "numeric", ph: String(Book.LOW) })}</div>
      <button class="btn">${i ? "Save" : "Add product"}</button>
      ${i ? `<button type="button" class="btn danger" data-act="delItem" data-arg="${esc(id)}">Delete product</button>` : ""}
    </form>`;
}
const labelHTML = (i, scale) => `<div class="label"><canvas data-qr="${esc(Book.qrPayload(i))}" data-scale="${scale}"></canvas>
  <b>${esc(i.name)}</b><span>${esc(i.code)} · ${money(i.price)}</span></div>`;
function labelSheet(id) {
  const list = id ? [Book.item(S, id)] : S.items.slice().sort(Book.byName);
  return `${sheetHead(id ? "QR label" : "QR labels", id ? "" : plural(list.length, "product"))}
    <div class="labels ${id ? "one" : ""}">${list.map(i => labelHTML(i, id ? 8 : 4)).join("")}</div>
    <button class="btn" data-act="printLabels" data-arg="${esc(id || "")}">Print or save as PDF</button>
    <p class="fine">A label keeps working after a new name or price. Only deleting the product ends it.</p>`;
}

/* ============================================================ PEOPLE */
function vPeople() {
  const m = month(), all = Book.sortedPeople(S), ent = who(Book.ENT);
  const row = p => `<button class="row ${p.off ? "off" : ""} ${p.id === Book.ENT ? "ent" : ""}" data-act="person" data-arg="${esc(p.id)}">
    ${p.id === Book.ENT ? "" : `<span class="no">${esc(p.no || "–")}</span>`}
    <span class="main"><b>${esc(p.name)}</b><span class="under">${p.off ? `<span>Signed off ${Book.stamp(p.offAt).slice(0, 6)}</span>` : `<span>${esc(p.id === Book.ENT ? "Ship account, always here" : p.rank)}</span>`}</span></span>
    <span class="amt">${money(Book.spend(S, p.id, m))}</span></button>`;
  if (!all.length) return empty("Nobody on the list yet", "Add everyone who can buy. The number is the one Crew Data Master knows them by.", '<button class="btn" data-act="editPerson" data-arg="">Add a person</button>');
  return `${all.length > 7 ? searchBox("findPeople", V.findPeople, "Name, rank or number") : ""}
    <div class="cap"><span>${plural(all.filter(p => !p.off).length, "person", "people")} aboard</span><span>${Book.monthName(m)}</span></div>
    <div class="list">${all.filter(p => hit(V.findPeople, p.name, p.rank, p.no)).map(row).join("")}${hit(V.findPeople, ent.name) ? row(ent) : ""}</div>
    <button class="btn" data-act="editPerson" data-arg="">Add a person</button>`;
}
function editPersonSheet(id) {
  const p = id ? who(id) : null;
  return `${sheetHead(p ? "Edit person" : "New person", p ? esc(p.name) : "")}
    <form data-submit="person" data-arg="${esc(id)}" novalidate>
      ${field("Name", "name", p && p.name, { focus: !p, caps: true })}
      <div class="pair">${field("Crew number", "no", p ? p.no : Math.max(0, ...S.people.map(x => Book.num(x.no))) + 1, { mode: "numeric" })}
        ${field("Rank", "rank", p && p.rank, { ph: "2ND OFF", caps: true })}</div>
      <button class="btn">${p ? "Save" : "Add person"}</button>
      ${p ? `<button type="button" class="btn quiet" data-act="signOff" data-arg="${esc(id)}">${p.off ? "Cancel the sign-off" : "Sign off"}</button>
      <p class="fine">Signing off keeps them on the list until the month is closed, so the final wage can still be settled.</p>
      <button type="button" class="btn danger" data-act="delPerson" data-arg="${esc(id)}">Delete person</button>` : ""}
    </form>`;
}

/* One person's month: opened from Sell, People and Month alike. Lines are ticked
   first and then moved or removed, so nothing happens on a stray tap. */
function personSheet(pid, m) {
  const p = who(pid), rows = Book.salesOf(S, pid, m).sort((a, b) => b.ts.localeCompare(a.ts));
  if (!p && !rows.length) return "";
  const ent = pid === Book.ENT, shut = Book.isClosed(S, m), name = p ? p.name : rows[0].pname;
  const ids = rows.map(s => s.id);
  V.picked = V.picked.filter(id => ids.indexOf(id) >= 0);
  const picked = rows.filter(s => V.picked.indexOf(s.id) >= 0), n = picked.length;
  const backable = picked.filter(s => s.movedFrom).length;
  return `${sheetHead(name, ent ? "Issued on the ship's account" : p ? rankLine(p) || "No rank or number" : "No longer on the list")}
    <div class="figure ${ent ? "ent" : ""}"><span>${Book.monthName(m)}${shut ? ", closed" : ""}</span><b>${money(Book.sum(rows))}</b></div>
    ${rows.length ? `<div class="cap"><span>${plural(rows.length, "line")}, times in UTC</span>${shut ? "" : `<button class="link" data-act="pickAll" data-arg="${n === rows.length ? "" : esc(ids.join(" "))}">${n === rows.length ? "Clear" : "Select all"}</button>`}</div>
    <div class="list">${rows.map(s => `
      <button class="row line" ${shut ? "disabled" : `data-act="pickLine" data-arg="${esc(s.id)}" aria-pressed="${V.picked.indexOf(s.id) >= 0}"`}>
        ${shut ? "" : `<span class="tick">${icon("tick")}</span>`}
        <span class="main"><b>${esc(s.iname)}</b><span class="under"><span>${s.qty} × ${money(s.price)}</span><span>${Book.stamp(s.ts)}</span>${s.exp ? "<span>sent</span>" : ""}${s.movedFrom ? `<span>from ${esc(s.movedFrom)}</span>` : ""}</span></span>
        <span class="amt">${money(Book.lineTotal(s))}</span></button>`).join("")}</div>` : '<p class="fine">Nothing bought this month.</p>'}
    ${n ? `<div class="picked">
        ${picked.some(s => s.exp) ? '<p class="note warn">Some of these already went to Crew Data Master. Change them on the ship PC too.</p>' : ""}
        ${ent ? (backable ? `<button class="btn" data-act="sendBack">Send ${plural(backable, "line")} back to the buyer</button>` : "")
          : `<button class="btn ent" data-act="toEnt">Move ${plural(n, "line")} to Master Entertainment</button>`}
        <button class="btn danger" data-act="removeLines">Remove ${plural(n, "line")} and restock</button></div>` : ""}
    ${shut ? `<p class="fine">${Book.monthName(m)} is closed. Reopen it on the Month screen to change these.</p>`
      : rows.length && !n ? `<p class="fine">Tick a line to ${ent ? "send it back" : "move it to Master Entertainment"} or remove it.</p>` : ""}
    ${p && !ent ? `<button class="btn quiet" data-act="editPerson" data-arg="${esc(pid)}">Edit, sign off or delete</button>` : ""}`;
}

/* ============================================================ MONTH */
function vMonth() {
  const months = Book.knownMonths(S, nowUTC());
  if (months.indexOf(V.month) < 0) V.month = month();
  const m = V.month, at = months.indexOf(m), r = Book.monthRec(S, m), shut = r.closed;
  const total = Book.sold(S, m), crew = Book.crewSold(S, m), ent = Book.entSold(S, m);
  const cash = Book.cash(S, m), late = Book.overdue(S, nowUTC());
  const drift = shut && r.closeCash != null ? Book.r2(cash - r.closeCash) : 0;
  const line = (label, v, sign, key) => {
    const inner = `<span>${label}</span><b>${sign}${money(v)}</b>`;
    return key && !shut ? `<button class="acc" data-act="figure" data-arg="${key}">${inner}${icon("right")}</button>` : `<div class="acc">${inner}</div>`;
  };
  return `
  <div class="months">
    <button class="icon-btn" data-act="showMonth" data-arg="${months[at + 1] || ""}" ${months[at + 1] ? "" : "disabled"} aria-label="Earlier month">${icon("left")}</button>
    <label><select data-change="month" aria-label="Month">${months.map(x => `<option value="${x}"${x === m ? " selected" : ""}>${Book.monthName(x)}${Book.isClosed(S, x) ? ", closed" : ""}</option>`).join("")}</select></label>
    <button class="icon-btn" data-act="showMonth" data-arg="${months[at - 1] || ""}" ${months[at - 1] ? "" : "disabled"} aria-label="Later month">${icon("right")}</button>
  </div>
  ${late && late !== m ? `<div class="note warn">${Book.monthName(late)} is still open. Close it to carry its cash and stock into ${Book.monthName(Book.nextMonth(late))}. <button class="link" data-act="showMonth" data-arg="${late}">Go to ${Book.monthName(late)}</button></div>` : ""}
  <div class="figure"><span>Sold</span><b>${money(total)}</b></div>
  <div class="split" aria-hidden="true"><i style="width:${total ? 100 * crew / total : 0}%"></i><i class="ent" style="width:${total ? 100 * ent / total : 0}%"></i></div>
  <div class="split-key"><span><i></i>Crew ${money(crew)}</span><span><i class="ent"></i>Master Ent. ${money(ent)}</span></div>

  <h3>The account</h3>
  <div class="account">
    ${line("Cash carried in", r.carryCash, "", "carryCash")}
    ${line("Charged to crew", crew, "+ ")}
    ${line("Spent restocking", r.restock, "− ", "restock")}
    <div class="acc sum"><span>${shut ? "Cash at close" : "Cash in hand"}</span><b>${money(shut && r.closeCash != null ? r.closeCash : cash)}</b></div>
    ${line("Stock worth carried in", r.carryWorth, "", "carryWorth")}
    <div class="acc sum"><span>${shut ? "Stock worth at close" : m === month() ? "Stock worth now" : "Stock worth at month end"}</span><b>${money(shut && r.closeWorth != null ? r.closeWorth : Book.worthAtEnd(S, m))}</b></div>
  </div>
  ${drift ? `<p class="note warn">Its lines now add up to ${money(cash)}, not the ${money(r.closeCash)} it was closed at. Reopen it and close it again to carry the right figure.</p>` : ""}
  ${shut ? `<p class="fine">Closed ${Book.stamp(r.closedAt)}. ${Book.reopenable(S, m) ? '<button class="link" data-act="reopen">Reopen it</button>' : ""}</p>`
    : Book.closable(S, m, nowUTC()) ? `<button class="btn" data-act="closeMonth">Close ${Book.monthName(m)}</button>` : ""}

  <div class="h3-row"><h3>${V.by === "people" ? "Who bought" : "What sold"}</h3>${segs("by", V.by, [["people", "People"], ["products", "Products"]])}</div>
  ${V.by === "people" ? whoBought(m) : whatSold(m)}

  <h3>Send it on</h3>
  <button class="btn quiet" data-act="slopxSheet">To Crew Data Master</button>
  <button class="btn quiet" data-act="csv">As a CSV spreadsheet</button>`;
}
function whoBought(m) {
  const rows = Book.salesIn(S, m), by = {};
  rows.forEach(s => { (by[s.pid] = by[s.pid] || []).push(s); });
  if (!rows.length) return '<p class="fine">Nothing sold this month.</p>';
  const list = Object.keys(by).map(id => ({ id: id, p: who(id), name: (who(id) || {}).name || by[id][0].pname, total: Book.sum(by[id]), n: by[id].length }))
    .sort((a, b) => ((b.id === Book.ENT) - (a.id === Book.ENT)) || b.total - a.total);
  return `<div class="list">${list.map(x => `<button class="row ${x.id === Book.ENT ? "ent" : !x.p || x.p.off ? "off" : ""}" data-act="person" data-arg="${esc(x.id)}">
    <span class="main"><b>${esc(x.name)}</b><span class="under"><span>${plural(x.n, "line")}</span>${!x.p ? "<span>left the ship</span>" : x.p.off ? "<span>signed off</span>" : ""}</span></span>
    <span class="amt">${money(x.total)}</span></button>`).join("")}</div>`;
}
function whatSold(m) {
  const by = {};
  Book.salesIn(S, m).forEach(s => { const x = by[s.iid] = by[s.iid] || { name: s.iname, n: 0, total: 0 }; x.n += s.qty; x.total += Book.lineTotal(s); });
  const list = Object.keys(by).map(k => by[k]).sort((a, b) => b.total - a.total);
  if (!list.length) return '<p class="fine">Nothing sold this month.</p>';
  return `<div class="list plain">${list.map(x => `<div class="row"><span class="main"><b>${esc(x.name)}</b><span class="under">${x.n} sold</span></span><span class="amt">${money(x.total)}</span></div>`).join("")}</div>`;
}
function closedSheet(plan, m) {
  return `${sheetHead(Book.monthName(m) + " is closed", "Carried into " + Book.monthName(plan.next))}
    <div class="account"><div class="acc sum"><span>Cash</span><b>${money(plan.cash)}</b></div><div class="acc sum"><span>Stock worth</span><b>${money(plan.worth)}</b></div></div>
    ${plan.leaving.length ? `<p class="fine">Off the list: ${esc(plan.leaving.map(p => p.name).join(", "))}. Their purchases stay on the reports.</p>` : ""}
    <p>A good moment to get a copy off this ${Disk.hasFile ? "phone" : "computer"}.</p>
    <button class="btn" data-act="backup">Save a backup file</button>
    <button class="btn quiet" data-act="slopxSheet">Send to Crew Data Master</button>`;
}

/* ---------- Crew Data Master ---------- */
function slopxSheet() {
  const m = V.month || month(), x = Book.slopx(S, m, V.sendAll), last = Book.lastSend(S, m);
  const crew = x.send.filter(s => s.pid !== Book.ENT).length, ent = x.send.length - crew;
  return `${sheetHead("Send to Crew Data Master", Book.monthName(m))}
    <label class="f"><span>Vessel name on the export</span><input class="in" data-change="vessel" value="${esc(S.store.name)}" autocomplete="off"></label>
    <div class="figure"><span>${V.sendAll ? "Every line this month" : "Not sent yet"}</span><b>${x.send.length} <small>${x.send.length === 1 ? "line" : "lines"}</small></b></div>
    ${x.send.length ? `<p class="fine">${plural(crew, "crew purchase")} and ${ent} for Master Entertainment.</p>` : ""}
    ${x.held.length ? `<div class="note warn">Staying here, because the ship PC could not tell whose they are:<ul>${x.held.map(h => `<li>${esc(h.name)}: ${esc(h.why)}</li>`).join("")}</ul></div>` : ""}
    ${V.sendAll && x.sent ? `<div class="note warn">The ship PC adds whatever it is given. The ${plural(x.sent, "line")} already sent would be charged twice.</div>` : ""}
    ${x.send.length ? `<button class="btn" data-act="slopxFile">Share as a file</button>
      <button class="btn quiet" data-act="slopxCode">Copy as a code</button>
      <textarea class="in code" id="slopxOut" readonly rows="3" aria-label="Export code" hidden></textarea>
      <p class="fine">On the ship PC: Slop Chest · Sales, then Import phone entries. Load the file or paste the code.</p>`
      : `<p class="note">${x.held.length ? "Nothing else is waiting." : x.sent ? "Every line this month has gone." : "Nothing sold this month."}</p>`}
    ${last ? `<div class="note">Last sent ${Book.stamp(last.at)}, ${plural(last.n, "line")}. <button class="link" data-act="takeBack" data-arg="${esc(last.at)}">It never arrived</button></div>` : ""}
    ${V.sendAll || x.sent ? `<button class="btn quiet" data-act="sendAll" data-arg="${V.sendAll ? "" : "1"}">${V.sendAll ? "Only the unsent lines" : "Send the whole month again"}</button>` : ""}`;
}

/* ============================================================ STORE */
function storeSheet() {
  const f = Disk.info(), list = Disk.backups(), v = Disk.version();
  return `${sheetHead("Store", [plural(S.items.length, "product"), plural(S.people.length, "person", "people"), plural(S.sales.length, "sale")].join(" · "))}
    ${Disk.hasFile
      ? `<p class="note">Kept in a file on this phone, last written ${f.savedAt ? Book.stamp(new Date(f.savedAt).toISOString()) : "never"}.</p>`
      : '<p class="note warn">Kept only in this browser. Clearing its data erases the store, so save a backup file often.</p>'}
    <button class="btn" data-act="backup">Save a backup file</button>
    <h3>Restore</h3>
    <label class="btn quiet file">From a backup file<input type="file" data-change="restoreFile" aria-label="Choose a backup file"></label>
    ${list.length ? `<details><summary>From this phone's own copies (${list.length})</summary><div class="list plain">${list.map(b => `
      <button class="row" data-act="restoreCopy" data-arg="${esc(b.name)}"><span class="main"><b>${Book.stamp(new Date(b.at).toISOString())}</b><span class="under">${new Date(b.at).getUTCFullYear()} · ${Math.max(1, Math.round(b.bytes / 1024))} KB</span></span>${icon("right")}</button>`).join("")}</div></details>` : ""}
    <details><summary>From copied text</summary><form data-submit="restoreText">
      <textarea class="in code" name="text" rows="4" aria-label="Backup text" placeholder='{"v":2, …'></textarea><button class="btn quiet">Check it</button></form></details>
    <h3>Settings</h3>
    <div class="pair"><label class="f"><span>Store or vessel name</span><input class="in" data-change="vessel" value="${esc(S.store.name)}" autocomplete="off"></label>
      <label class="f narrow"><span>Currency</span><input class="in" data-change="cur" value="${esc(S.store.cur)}" maxlength="4" autocomplete="off"></label></div>
    <div class="f"><span>Look</span>${segs("look", S.store.look || "auto", [["auto", "Like the phone"], ["day", "Day"], ["night", "Night"]])}</div>
    <p class="fine">${v ? "Version " + esc(v) + ". " : ""}Works offline. Nothing leaves unless you share it.</p>`;
}
