/* What the page is holding, what every button does, and starting up. */
"use strict";

/* ------------------------------------------------------------ state */
const opened = Disk.load();
let S = Book.open(opened.state);                       /* the ledger */
let trouble = opened.trouble, saved = true;

const old = Disk.draft.get();
const V = {                                            /* what is being looked at */
  view: "sell", buyer: "", basket: {}, fresh: "",
  findSell: "", findBuyer: "", findStock: "", findPeople: "",
  stockShow: "all", month: "", by: "people", picked: [], sendAll: false
};
if (old.buyer && Book.person(S, old.buyer) && !Book.person(S, old.buyer).off) V.buyer = old.buyer;
Object.keys(old.basket || {}).forEach(id => { if (Book.item(S, id)) V.basket[id] = Book.whole(old.basket[id]); });

/* ------------------------------------------------------------ drawing */
const TITLES = { sell: "Sell", stock: "Stock", people: "People", month: "Month" };
const VIEWS = { sell: vSell, stock: vStock, people: vPeople, month: vMonth };
let drawnFor = "";
function render() { draw(); refreshSheet(); }
/* The screen without the sheet on top of it. A sheet is redrawn only when the
   ledger changed under it: doing it at any other time would empty a half-filled
   form, or pull a button out from under the finger pressing it. */
function draw() {
  drawnFor = month();
  $("title").textContent = TITLES[V.view];
  paint($("scr"), VIEWS[V.view]());
  paint($("till"), vTill());
  Array.from(document.querySelectorAll("#nav button")).forEach(b => {
    if (b.dataset.arg === V.view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $("alert").innerHTML = !saved
    ? `<div class="alarm"><b>Not saved</b><p>The last change is on this screen only. Free some space on the phone, then try again.</p><div><button data-act="saveAgain">Try again</button><button data-act="backup">Save a backup file</button></div></div>`
    : trouble ? `<div class="alarm"><b>The store's file was damaged</b><p>${trouble.from ? "Opened " + esc(trouble.from) + " instead. Check the last few sales." : "No good copy was found on this device. Restore a backup file."} The damaged file is kept.</p><div><button data-act="calm">${trouble.from ? "I have checked" : "Start again"}</button><button data-act="storeSheet">Restore</button></div></div>` : "";
}
function tick() {
  $("clock").textContent = Book.stamp(nowUTC());
  if (month() !== drawnFor) draw();                    /* midnight UTC on the last of the month */
}
function keepDraft() { Disk.draft.set({ buyer: V.buyer, basket: V.basket }); }

/* ------------------------------------------------------------ changing the ledger
   Every change goes through here: do it, write it, redraw, and offer it back.
   `say` gets the result and returns the message; nothing changed, nothing said.
   `also` runs if it is undone, to put back what the ledger does not hold. */
let undoAlso = null;
function change(fn, say, noUndo, also) {
  const before = noUndo ? "" : JSON.stringify(S);
  const out = fn();
  saved = Disk.save(S);
  render();
  const msg = say && say(out);
  if (msg) toast(msg, before); else hideToast();
  undoAlso = also || null;
  return out;
}
ACT.undo = () => {
  if (!undoTo) return;
  const back = undoTo, also = undoAlso;
  change(() => { S = Book.open(JSON.parse(back)); if (also) also(); }, () => "Undone", true);
};
/* A setting typed into an open sheet: save it and leave the sheet alone. */
function setting(fn, msg) { fn(); saved = Disk.save(S); draw(); toast(msg()); }
ACT.saveAgain = () => change(() => {}, () => (saved ? "Saved" : ""), true);
ACT.calm = () => { trouble = null; change(() => {}, null, true); };

/* ------------------------------------------------------------ getting about */
function go(v) { V.view = v; closeSheet(); render(); $("scr").scrollTop = 0; }
ACT.go = go;
/* Android's back button and Escape: close the top thing, then go home, then leave. */
function goBack() {
  if (askDone) { askDone(null); return true; }
  if (Scan.on) { stopScan(); return true; }
  if (sheetView) { closeSheet(); return true; }
  return false;
}
window.addEventListener("bs-back", () => {
  if (goBack()) return;
  if (V.view !== "sell") go("sell"); else Disk.exit();
});

/* ------------------------------------------------------------ sell */
function setBasket(id, n) {
  if (n > 0) V.basket[id] = n; else delete V.basket[id];
  keepDraft();
  const row = $("r-" + id), it = Book.item(S, id);
  if (row && it) { row.outerHTML = sellRow(it); }
  paint($("till"), vTill());
  refreshSheet();
}
ACT.add = (id, el) => {
  V.fresh = id;
  setBasket(id, (V.basket[id] || 0) + 1);
  V.fresh = "";
  const again = $("r-" + id);
  if (again && el && !el.isConnected && !sheetView) again.lastElementChild.focus({ preventScroll: true });
};
ACT.less = id => setBasket(id, (V.basket[id] || 0) - 1);
ACT.setQty = id => {
  const it = Book.item(S, id);
  ask({ title: it.name, input: { label: "How many " + it.unit, value: V.basket[id] || 1, hint: it.qty + " on the shelf" }, yes: "Set" })
    .then(v => { if (v !== null) setBasket(id, Book.whole(v)); });
};
ACT.basket = () => openSheet(basketSheet);
ACT.emptyBasket = () => { V.basket = {}; keepDraft(); closeSheet(); render(); };
ACT.pickBuyer = () => { V.findBuyer = ""; openSheet(buyerSheet); };
ACT.setBuyer = id => { V.buyer = id; keepDraft(); closeSheet(); render(); };
ACT.charge = () => {
  const p = who(V.buyer), lines = Book.basketLines(S, V.basket), total = Book.basketTotal(S, V.basket);
  if (!p || !lines.length) return;
  const over = lines.filter(l => l.qty > l.it.qty);
  const done = () => {
    const buyer = V.buyer, basket = V.basket;
    change(() => {
      Book.charge(S, buyer, basket, nowUTC());
      /* The next customer is somebody else. Leaving this name up is how the
         wrong person gets charged. */
      V.buyer = ""; V.basket = {}; V.findSell = ""; keepDraft();
    }, () => p.name + " charged " + money(total), false,
    () => { V.buyer = buyer; V.basket = basket; keepDraft(); });
    $("scr").scrollTop = 0;
    deafUntil = Date.now() + 500;
  };
  if (!over.length) { done(); return; }
  ask({
    title: "Not enough on the shelf", yes: "Charge anyway",
    body: `<ul>${over.map(l => `<li>${esc(l.it.name)}: selling ${l.qty}, the book says ${l.it.qty}</li>`).join("")}</ul><p>The stock will go below zero until somebody recounts it.</p>`
  }).then(yes => { if (yes) done(); });
};
const findIn = (key, box, view) => v => { V[key] = v; $(box).innerHTML = view(); };
INPUT.findSell = findIn("findSell", "sellList", sellList);
INPUT.findBuyer = findIn("findBuyer", "buyerList", buyerList);
INPUT.findStock = findIn("findStock", "stockList", stockList);
INPUT.findPeople = v => { V.findPeople = v; const at = document.activeElement.selectionStart; render(); const i = $("scr").querySelector("input"); i.focus(); try { i.setSelectionRange(at, at); } catch (e) {} };

/* ------------------------------------------------------------ scanning */
ACT.startScan = mode => {
  if (mode === "stock") {
    startScan(t => {
      const it = Book.parseScan(S, t);
      if (!it) return { ok: false, say: "That label is not in this store" };
      ACT.product(it.id);
      return { ok: true, say: it.name, close: true };
    }, "Point the camera at a label to open the product");
    return;
  }
  startScan(t => {
    const it = Book.parseScan(S, t);
    if (!it) return { ok: false, say: "That label is not in this store" };
    ACT.add(it.id);
    return { ok: true, say: it.name + ", " + V.basket[it.id] + " in the basket" };
  }, "Point the camera at a label. Each pass adds one.");
};

/* ------------------------------------------------------------ stock */
ACT.stockShow = v => { V.stockShow = v; render(); };
ACT.product = id => openSheet(() => productSheet(id));
ACT.editItem = id => openSheet(() => itemSheet(id || ""));
ACT.receiveForm = id => openSheet(() => receiveSheet(id));
SUBMIT.receive = (v, id) => {
  if (!Book.whole(v.qty)) { toast("How many arrived?"); return; }
  openSheet(() => productSheet(id));
  change(() => Book.receive(S, id, v.qty, v.cost, nowUTC()), n => n + " " + Book.item(S, id).unit + " added to " + Book.item(S, id).name);
};
ACT.count = id => {
  const it = Book.item(S, id);
  ask({ title: "Recount " + it.name, body: `<p>The book says ${it.qty} ${esc(it.unit)}. The difference is kept in its history.</p>`, input: { label: "Counted on the shelf", value: Math.max(0, it.qty) }, yes: "Save the count" })
    .then(v => { if (v !== null) change(() => Book.setCount(S, id, v, nowUTC()), d => (d ? "Corrected by " + (d > 0 ? "+" : "−") + Math.abs(d) : "The count was already right")); });
};
SUBMIT.item = (v, id) => {
  if (!v.name) { toast("The product needs a name"); return; }
  const clash = Book.codeClash(S, v.code, id);
  if (clash) { toast("Code " + v.code.toUpperCase() + " is already on " + clash.name); return; }
  if (id) {
    openSheet(() => productSheet(id));
    change(() => Book.editItem(S, id, v), it => it.name + " saved");
  } else {
    closeSheet();
    change(() => Book.addItem(S, v, nowUTC()), it => it.name + " added");
  }
};
ACT.delItem = id => {
  const it = Book.item(S, id), n = S.sales.filter(s => s.iid === id).length;
  ask({
    title: "Delete " + it.name + "?", danger: true, yes: "Delete",
    body: `<p>${it.qty > 0 ? `${it.qty} ${esc(it.unit)} worth ${money(it.qty * it.price)} go with it. ` : ""}Its label stops working.${n ? " Past sales stay on the reports." : ""}</p>`
  }).then(yes => {
    if (!yes) return;
    closeSheet(); delete V.basket[id]; keepDraft();
    change(() => { S.items = S.items.filter(i => i.id !== id); }, () => it.name + " deleted");
  });
};
ACT.label = id => openSheet(() => labelSheet(id));
ACT.labels = () => openSheet(() => labelSheet(""));
/* The print copy stays on the page: Android lays it out after this returns. */
ACT.printLabels = id => {
  const list = id ? [Book.item(S, id)] : S.items.slice().sort(Book.byName);
  $("print").innerHTML = `<div class="labels">${list.map(i => labelHTML(i, 6)).join("")}</div>`;
  paintQRs($("print"));
  Disk.print();
};

/* ------------------------------------------------------------ people */
ACT.person = id => { V.picked = []; const m = V.view === "month" ? V.month : month(); openSheet(() => personSheet(id, m)); };
ACT.editPerson = id => openSheet(() => editPersonSheet(id || ""));
SUBMIT.person = (v, id) => {
  if (!v.name) { toast("They need a name"); return; }
  const same = v.no && S.people.find(p => p.id !== id && p.no === v.no);
  const save = () => {
    closeSheet();
    change(() => {
      const f = { name: v.name, no: v.no, rank: v.rank.toUpperCase() };
      if (id) Object.assign(Book.person(S, id), f);
      else { S.seq.p = Book.num(S.seq.p) + 1; S.people.push(Object.assign({ id: Book.uid("P"), off: false, offAt: "" }, f)); }
    }, () => v.name + (id ? " saved" : " added"));
  };
  if (!same) { save(); return; }
  ask({ title: "No. " + v.no + " is taken", yes: "Use it anyway", body: `<p>${esc(same.name)} has it. Crew Data Master files purchases by number, so neither person's lines can be sent while they share one.</p>` })
    .then(yes => { if (yes) save(); });
};
ACT.signOff = id => {
  closeSheet();
  if (V.buyer === id) { V.buyer = ""; keepDraft(); }
  change(() => { const p = Book.person(S, id); p.off = !p.off; p.offAt = p.off ? nowUTC() : ""; return p; },
    p => p.name + (p.off ? " signed off" : " is back on the list"));
};
ACT.delPerson = id => {
  const p = Book.person(S, id), n = S.sales.filter(s => s.pid === id).length;
  ask({
    title: "Delete " + p.name + "?", danger: true, yes: "Delete",
    body: `<p>${n ? "Their purchases stay on the reports under their name. If they are leaving the ship, sign them off instead." : "They have bought nothing."}</p>`
  }).then(yes => {
    if (!yes) return;
    closeSheet();
    if (V.buyer === id) { V.buyer = ""; keepDraft(); }
    change(() => Book.dropPeople(S, [p]), () => p.name + " deleted");
  });
};
ACT.pickLine = id => { const i = V.picked.indexOf(id); if (i < 0) V.picked.push(id); else V.picked.splice(i, 1); refreshSheet(); };
ACT.pickAll = ids => { V.picked = ids ? ids.split(" ") : []; refreshSheet(); };
const takePicked = () => { const ids = V.picked; V.picked = []; return ids; };
ACT.toEnt = () => { const ids = takePicked(); change(() => Book.moveToEnt(S, ids, nowUTC()), n => plural(n, "line") + " moved to Master Ent."); };
ACT.sendBack = () => {
  const ids = takePicked(), want = S.sales.filter(s => ids.indexOf(s.id) >= 0 && s.movedFrom).length;
  change(() => Book.moveBack(S, ids), n => (n < want ? plural(want - n, "line") + " stayed: no single person on the list has that name" : plural(n, "line") + " sent back"));
};
ACT.removeLines = () => { const ids = takePicked(); change(() => Book.removeSales(S, ids), n => plural(n, "line") + " removed, stock put back"); };

/* ------------------------------------------------------------ month */
ACT.showMonth = m => { V.month = m; V.sendAll = false; render(); $("scr").scrollTop = 0; };
CHANGE.month = m => ACT.showMonth(m);
ACT.by = v => { V.by = v; render(); };
const FIGURES = {
  carryCash: ["Cash carried in", "What the account held when the month began."],
  carryWorth: ["Stock worth carried in", "What the shelf was worth when the month began."],
  restock: ["Spent restocking", "Receiving stock adds to this by itself. Change it here if a receipt was missed."]
};
ACT.figure = k => {
  const m = V.month;
  ask({ title: FIGURES[k][0], body: `<p>${FIGURES[k][1]}</p>`, input: { label: Book.monthName(m), value: Book.monthRec(S, m)[k], decimal: true }, yes: "Save" })
    .then(v => { if (v !== null) change(() => { Book.ownMonth(S, m)[k] = Book.r2(v); }, () => FIGURES[k][0] + " set to " + money(v)); });
};
ACT.closeMonth = () => {
  const m = V.month, p = Book.closePlan(S, m), next = Book.monthName(p.next);
  ask({
    title: "Close " + Book.monthName(m) + "?", yes: "Close it",
    body: `<p>${next} opens with ${money(p.cash)} cash and ${money(p.worth)} of stock.${p.replaces ? ` That replaces the ${money(p.replaces.cash)} and ${money(p.replaces.worth)} entered there now.` : ""}</p>
      ${m === nowUTC().slice(0, 7) ? `<p>Anything sold after this goes on ${next}.</p>` : ""}
      ${p.leaving.length ? `<p>${esc(p.leaving.map(x => x.name).join(", "))} signed off and will leave the list.</p>` : ""}`
  }).then(yes => {
    if (!yes) return;
    change(() => Book.closeMonth(S, m, nowUTC()), () => Book.monthName(m) + " closed");
    openSheet(() => closedSheet(p, m));
  });
};
ACT.reopen = () => {
  const m = V.month;
  ask({ title: "Reopen " + Book.monthName(m) + "?", yes: "Reopen", body: `<p>Its lines can be changed again. ${Book.monthName(Book.nextMonth(m))} keeps the figures it opened with until this month is closed once more.</p>` })
    .then(yes => { if (yes) change(() => Book.reopenMonth(S, m), () => Book.monthName(m) + " reopened"); });
};
ACT.csv = () => { Disk.give("bonded-store-" + V.month + ".csv", Book.csv(S, V.month), "text/csv"); };

/* ---------- Crew Data Master ---------- */
ACT.slopxSheet = () => { V.sendAll = false; if (V.view !== "month") V.month = month(); openSheet(slopxSheet); };
ACT.sendAll = v => { V.sendAll = !!v; refreshSheet(); };
function slopxOut(send) {
  const rows = Book.slopx(S, V.month, V.sendAll).send;
  if (!rows.length) return;
  send(Book.slopxPayload(S, rows, Date.now()));
  change(() => Book.markSent(rows, nowUTC()), () => plural(rows.length, "line") + " marked as sent");
}
ACT.slopxFile = () => slopxOut(p => Disk.give("slop_phone_" + V.month + ".json", JSON.stringify(p, null, 2), "application/json"));
ACT.slopxCode = () => {
  let code = "";
  /* The ship PC reads this back with decodeURIComponent(escape(atob(x))). */
  slopxOut(p => { code = btoa(unescape(encodeURIComponent(JSON.stringify(p)))); });
  if (!code) return;
  /* Marking the lines redrew the sheet, so the code is shown after that. */
  let box = $("slopxOut");
  if (!box) {
    box = document.createElement("textarea");
    box.id = "slopxOut"; box.className = "in code"; box.readOnly = true; box.rows = 3; box.setAttribute("aria-label", "Export code");
    $("sheet").querySelector(".figure").insertAdjacentElement("afterend", box);
  }
  box.hidden = false; box.value = code; box.focus(); box.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) {}
  toast(ok ? "Code copied, and its lines marked as sent" : "Copy the code from the box. Its lines are marked as sent.");
};
ACT.takeBack = at => {
  const m = V.month, last = Book.lastSend(S, m);
  ask({ title: "Mark them as not sent?", yes: "Mark as not sent", body: `<p>${plural(last.n, "line")} will go out again with the next send. Only do this if the ship PC never imported them, or the crew are charged twice.</p>` })
    .then(yes => { if (yes) change(() => Book.takeBackSend(S, m, at), n => plural(n, "line") + " waiting to be sent"); });
};

/* ------------------------------------------------------------ store */
ACT.storeSheet = () => openSheet(storeSheet);
CHANGE.vessel = v => setting(() => { S.store.name = v.trim() || "BONDED STORE"; }, () => "Name saved");
CHANGE.cur = v => setting(() => { S.store.cur = Book.currency(v); }, () => "Prices are in " + S.store.cur);
ACT.look = v => { change(() => { S.store.look = v; }, null, true); dress(); };
ACT.backup = () => Disk.give("bonded-store-backup-" + nowUTC().slice(0, 10) + ".json", JSON.stringify(S, null, 2), "application/json");

function restoreFrom(o, what) {
  if (!o) { toast("There is no store backup in " + what); return; }
  const n = Book.open(o), last = n.sales.reduce((t, s) => (s.ts > t ? s.ts : t), "");
  ask({
    title: "Replace everything with this?", danger: true, yes: "Replace",
    body: `<p>It has ${plural(n.items.length, "product")}, ${plural(n.people.length, "person", "people")} and ${plural(n.sales.length, "sale")}${last ? ", the last on " + Book.stamp(last) + " " + last.slice(0, 4) : ""}.</p>
      <p>Now: ${plural(S.items.length, "product")}, ${plural(S.people.length, "person", "people")}, ${plural(S.sales.length, "sale")}.${Disk.hasFile ? " A copy of that is kept on this phone first." : ""}</p>`
  }).then(yes => {
    if (!yes) return;
    Disk.snapshot();
    closeSheet();
    trouble = null; V.buyer = ""; V.basket = {}; V.month = ""; keepDraft();
    change(() => { S = n; }, () => "Restored");
    dress();
  });
}
CHANGE.restoreFile = (v, el) => {
  const f = el.files && el.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => restoreFrom(Disk.parse(String(r.result).replace(/^\ufeff/, "")), f.name);
  r.onerror = () => toast("That file would not open");
  r.readAsText(f);
  el.value = "";
};
ACT.restoreCopy = name => restoreFrom(Disk.backup(name), "that copy");
SUBMIT.restoreText = v => restoreFrom(Disk.parse(v.text), "that text");

/* ------------------------------------------------------------ day and night */
const dark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
function dress() {
  const look = S.store.look || "auto", night = look === "night" || (look === "auto" && !!dark && dark.matches);
  document.documentElement.setAttribute("data-look", night ? "night" : "day");
  const css = getComputedStyle(document.documentElement), c = k => css.getPropertyValue(k).trim();
  document.querySelector("meta[name=theme-color]").content = c("--wall");
  Disk.bars(c("--wall"), c("--panel"), !night);
}
if (dark) { if (dark.addEventListener) dark.addEventListener("change", dress); else dark.addListener(dress); }

/* ------------------------------------------------------------ start */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { if (Scan.on) stopScan(); return; }
  tick();
});
/* Another tab of the same store, on a desktop: take its version, never overwrite it. */
window.addEventListener("storage", e => {
  if (Disk.hasFile || e.key !== Disk.KEY) return;
  const o = Disk.parse(e.newValue);
  if (o) { S = Book.open(o); hideToast(); render(); }
});

dress();
if (opened.state && !trouble) saved = Disk.save(S);    /* bring an older ledger, or the mirror, into the file */
render();
tick(); setInterval(tick, 10000);
document.documentElement.setAttribute("data-ready", "1");
