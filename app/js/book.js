/* The book: every rule the store's money and stock obey.

   No DOM, no storage and no clock of its own. The caller passes the state and
   the time in, so each rule here can be run and checked in Node (tests/).

   Written in ES2015 on purpose. Android 7's factory WebView is Chrome 51, and
   one `async` or `padStart` in here would stop the whole app from opening. */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.Book = make();
})(this, function () {
  "use strict";

  const ENT = "ENT";                          /* the Master Entertainment account */
  const ENT_NAME = "MASTER ENTERTAINMENT";
  const LOW = 5;                              /* "running low" unless a product says otherwise */
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

  /* ------------------------------------------------------------ small things */
  const num = x => { const n = +x; return isFinite(n) ? n : 0; };
  const r2 = n => Math.round(num(n) * 100) / 100;
  const whole = x => Math.max(0, Math.floor(num(x)));
  const text = x => (x == null ? "" : String(x));
  /* It goes in front of every price on the page, so it is kept to plain characters. */
  const currency = x => text(x).replace(/[<>&"'`]/g, "").trim().slice(0, 4) || "$";
  function pad(n, width) {
    let s = String(n);
    while (s.length < (width || 2)) s = "0" + s;
    return s;
  }
  function uid(p) { return p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6); }

  /* ------------------------------------------------------------ time, all UTC
     The ship crosses zones mid-month. A sale must not change month because the
     clocks went back an hour. */
  const monthOfTs = ts => String(ts).slice(0, 7);                    /* "2026-09" */
  function nextMonth(m) {
    const y = +m.slice(0, 4), mm = +m.slice(5, 7);
    return mm === 12 ? (y + 1) + "-01" : y + "-" + pad(mm + 1);
  }
  const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  const monthName = m => MON[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
  function stamp(ts) {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    return pad(d.getUTCDate()) + " " + MON[d.getUTCMonth()] + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + "z";
  }

  /* ------------------------------------------------------------ the state */
  function blank() {
    return {
      v: 2,
      store: { name: "BONDED STORE", cur: "$" },
      people: [],        /* { id, no, name, rank, off, offAt } */
      items: [],         /* { id, code, name, price, qty, unit, low? } */
      sales: [],         /* { id, ts, m, pid, pname, pno, prank, iid, code, iname, qty, price,
                              movedFrom?, fromPid?, movedAt?, exp? } */
      moves: [],         /* { id, ts, m, iid, iname, kind: open|in|count, qty, cost? } */
      months: {},        /* "2026-09": { carryCash, carryWorth, restock, closed, closedAt, closeCash, closeWorth } */
      seq: { p: 0, i: 0 }
    };
  }

  const looksLikeLedger = o => !!o && typeof o === "object" && Array.isArray(o.items) && Array.isArray(o.sales);

  /* Open any ledger this app has ever written. Version 1 differs only in what it
     lacks, so everything it holds is kept as it is and the gaps are filled. */
  function open(o) {
    const S = blank();
    if (!o || typeof o !== "object" || Array.isArray(o)) return S;
    Object.keys(o).forEach(k => { S[k] = o[k]; });
    S.v = 2;
    S.store = Object.assign(blank().store, o.store);
    S.store.name = text(S.store.name); S.store.cur = currency(S.store.cur);
    S.seq = Object.assign(blank().seq, o.seq);
    ["people", "items", "sales", "moves"].forEach(k => {
      S[k] = (Array.isArray(o[k]) ? o[k] : []).filter(x => x && typeof x === "object");
    });
    S.people.forEach(p => { p.id = text(p.id) || uid("P"); p.no = text(p.no).trim(); p.name = text(p.name); p.rank = text(p.rank); p.off = !!p.off; p.offAt = text(p.offAt); });
    S.items.forEach(i => { i.id = text(i.id) || uid("I"); i.code = text(i.code); i.name = text(i.name); i.price = r2(i.price); i.qty = num(i.qty); i.unit = text(i.unit) || "pcs"; });
    S.sales.forEach(s => { s.id = text(s.id) || uid("S"); s.ts = text(s.ts); s.pid = text(s.pid); s.pname = text(s.pname); s.iid = text(s.iid); s.iname = text(s.iname); s.code = text(s.code); s.qty = num(s.qty); s.price = r2(s.price); });
    S.months = {};
    Object.keys(o.months || {}).forEach(m => { if (isMonth(m) && o.months[m]) S.months[m] = Object.assign(blankMonth(), o.months[m]); });
    return S;
  }

  /* ------------------------------------------------------------ lookups */
  function person(S, id) {
    if (id === ENT) return { id: ENT, no: "", name: ENT_NAME, rank: "Ship account", off: false };
    return S.people.find(p => p.id === id) || null;
  }
  const item = (S, id) => S.items.find(i => i.id === id) || null;
  /* Signed-off people stay on the list, last, until the month they left in is
     closed: what they bought is still coming off the final wage. */
  function sortedPeople(S) {
    return S.people.slice().sort((a, b) => (a.off - b.off) || (num(a.no) - num(b.no)) || a.name.localeCompare(b.name));
  }
  const byName = (a, b) => a.name.localeCompare(b.name);
  const isLow = i => num(i.qty) <= (i.low == null || i.low === "" ? LOW : num(i.low));

  /* ------------------------------------------------------------ months
     A sale belongs to the month it was booked in, which is nearly always the
     month it happened in. The exception is a month closed early: whatever is
     sold after that goes on the next one, so a closed month never moves. */
  function blankMonth() { return { carryCash: 0, carryWorth: 0, restock: 0, closed: false, closedAt: "" }; }
  const monthRec = (S, m) => S.months[m] || blankMonth();              /* reading never creates one */
  function ownMonth(S, m) { return S.months[m] || (S.months[m] = blankMonth()); }
  const isClosed = (S, m) => !!monthRec(S, m).closed;
  const monthOf = x => x.m || monthOfTs(x.ts);
  function bookMonth(S, now) {
    let m = monthOfTs(now);
    while (isClosed(S, m)) m = nextMonth(m);
    return m;
  }
  const salesIn = (S, m) => S.sales.filter(s => monthOf(s) === m);
  const salesOf = (S, pid, m) => salesIn(S, m).filter(s => s.pid === pid);

  /* Every month with something to show, newest first. */
  function knownMonths(S, now) {
    const set = new Set(S.sales.map(monthOf).filter(isMonth));
    Object.keys(S.months).forEach(m => {
      const r = S.months[m];
      if (r.closed || num(r.carryCash) || num(r.carryWorth) || num(r.restock)) set.add(m);
    });
    set.add(bookMonth(S, now));
    return Array.from(set).sort().reverse();
  }

  /* ------------------------------------------------------------ money */
  const lineTotal = s => r2(s.qty * s.price);
  const sum = rows => r2(rows.reduce((t, s) => t + lineTotal(s), 0));
  const stockWorth = S => r2(S.items.reduce((t, i) => t + num(i.qty) * num(i.price), 0));
  const sold = (S, m) => sum(salesIn(S, m));
  const crewSold = (S, m) => sum(salesIn(S, m).filter(s => s.pid !== ENT));
  const entSold = (S, m) => sum(salesIn(S, m).filter(s => s.pid === ENT));
  const spend = (S, pid, m) => sum(salesOf(S, pid, m));
  /* Cash the account should be holding: carried in, plus charged to crew, less
     spent restocking. Entertainment is stock issued on the Master's account and
     never becomes cash. */
  function cash(S, m) {
    const r = monthRec(S, m);
    return r2(num(r.carryCash) + crewSold(S, m) - num(r.restock));
  }
  /* What the shelf was worth when month m ended, worked back from what is there
     now. Closing September on 3 October must not count October's trade. */
  function worthAtEnd(S, m) {
    const later = {};
    S.sales.forEach(s => { if (monthOf(s) > m) later[s.iid] = num(later[s.iid]) + s.qty; });
    S.moves.forEach(v => { if (monthOf(v) > m) later[v.iid] = num(later[v.iid]) - v.qty; });
    return r2(S.items.reduce((t, i) => t + (num(i.qty) + num(later[i.id])) * num(i.price), 0));
  }

  /* ------------------------------------------------------------ selling */
  /* basket: { itemId: qty }. Every line of one basket shares a timestamp. */
  function basketLines(S, basket) {
    return Object.keys(basket).map(id => ({ it: item(S, id), qty: whole(basket[id]) })).filter(l => l.it && l.qty > 0);
  }
  const basketTotal = (S, basket) => r2(basketLines(S, basket).reduce((t, l) => t + r2(l.qty * l.it.price), 0));

  function charge(S, pid, basket, now) {
    const p = person(S, pid), lines = basketLines(S, basket);
    if (!p || !lines.length) return [];
    const m = bookMonth(S, now);
    return lines.map(l => {
      const s = {
        id: uid("S"), ts: now, m: m,
        pid: p.id, pname: p.name, pno: p.no, prank: p.id === ENT ? "" : p.rank,
        iid: l.it.id, code: l.it.code, iname: l.it.name, qty: l.qty, price: r2(l.it.price)
      };
      S.sales.push(s);
      l.it.qty = num(l.it.qty) - l.qty;                  /* stock follows the sale, always */
      return s;
    });
  }

  /* A closed month is settled. Its lines cannot be removed or moved until it is
     reopened, so these refuse them and report how many they changed. */
  function editable(S, ids) {
    return S.sales.filter(s => ids.indexOf(s.id) >= 0 && !isClosed(S, monthOf(s)));
  }
  function removeSales(S, ids) {
    const rows = editable(S, ids);
    rows.forEach(s => { const it = item(S, s.iid); if (it) it.qty = num(it.qty) + s.qty; });
    S.sales = S.sales.filter(s => rows.indexOf(s) < 0);
    return rows.length;
  }

  /* The goods left the store either way, so stock is untouched. Only who pays
     changes, and the line remembers whose it was. */
  function moveToEnt(S, ids, now) {
    const rows = editable(S, ids).filter(s => s.pid !== ENT);
    rows.forEach(s => {
      s.movedFrom = s.pname; s.fromPid = s.pid; s.movedAt = now;
      s.pid = ENT; s.pname = ENT_NAME;
    });
    return rows.length;
  }
  /* Version 1 kept only a name for where a line came from. That is enough when
     one person has that name; with two, guessing would charge the wrong one. */
  function moveBack(S, ids) {
    let n = 0;
    editable(S, ids).filter(s => s.pid === ENT && s.movedFrom).forEach(s => {
      let pid = s.fromPid, name = s.movedFrom;
      if (!pid) {
        const same = S.people.filter(p => p.name === s.movedFrom);
        if (same.length !== 1) return;
        pid = same[0].id;
      }
      const p = person(S, pid);
      s.pid = pid; s.pname = p ? p.name : name;
      delete s.movedFrom; delete s.fromPid; delete s.movedAt;
      n++;
    });
    return n;
  }

  /* ------------------------------------------------------------ stock */
  function logMove(S, it, kind, qty, now, cost) {
    const v = { id: uid("V"), ts: now, m: bookMonth(S, now), iid: it.id, iname: it.name, kind: kind, qty: qty };
    if (cost) v.cost = r2(cost);
    S.moves.push(v);
    return v;
  }
  const codeClash = (S, code, id) => (code && S.items.find(i => i.id !== id && i.code.toUpperCase() === code.toUpperCase())) || null;

  function addItem(S, f, now) {
    S.seq.i = num(S.seq.i) + 1;
    let code = text(f.code).trim().toUpperCase();
    while (!code || codeClash(S, code)) { code = "P" + pad(S.seq.i, 3); if (codeClash(S, code)) S.seq.i++; }
    const it = { id: uid("I"), code: code, name: text(f.name).trim(), price: r2(f.price), qty: whole(f.qty), unit: text(f.unit).trim() || "pcs" };
    if (text(f.low) !== "") it.low = whole(f.low);
    S.items.push(it);
    if (it.qty) logMove(S, it, "open", it.qty, now);
    return it;
  }
  function editItem(S, id, f) {
    const it = item(S, id);
    if (!it) return null;
    it.name = text(f.name).trim(); it.price = r2(f.price);
    it.code = text(f.code).trim().toUpperCase() || it.code; it.unit = text(f.unit).trim() || "pcs";
    if (text(f.low) === "") delete it.low; else it.low = whole(f.low);
    return it;
  }
  function receive(S, id, qty, cost, now) {
    const it = item(S, id), n = whole(qty);
    if (!it || !n) return 0;
    it.qty = num(it.qty) + n;
    const v = logMove(S, it, "in", n, now, cost), r = ownMonth(S, v.m);
    r.restock = r2(num(r.restock) + num(cost));
    return n;
  }
  /* A count that disagrees with the book is a loss or a find. Keep the difference. */
  function setCount(S, id, counted, now) {
    const it = item(S, id);
    if (!it) return 0;
    const d = whole(counted) - num(it.qty);
    if (d) { it.qty = whole(counted); logMove(S, it, "count", d, now); }
    return d;
  }
  /* Everything that ever moved one product, newest first. */
  function history(S, id) {
    const out = S.sales.filter(s => s.iid === id).map(s => ({ ts: s.ts, kind: "sold", qty: -s.qty, who: s.pname }))
      .concat(S.moves.filter(v => v.iid === id).map(v => ({ ts: v.ts, kind: v.kind, qty: v.qty, cost: v.cost })));
    return out.sort((a, b) => b.ts.localeCompare(a.ts));
  }

  /* ------------------------------------------------------------ people */
  /* Leaving the list must not cost their lines the number that Crew Data Master
     files them under, so it is stamped on before they go. */
  function dropPeople(S, gone) {
    gone.forEach(p => S.sales.forEach(s => {
      if (s.pid === p.id || s.fromPid === p.id) { s.pno = p.no; s.prank = p.rank; }
    }));
    S.people = S.people.filter(p => gone.indexOf(p) < 0);
  }

  /* ------------------------------------------------------------ closing */
  function closable(S, m, now) {
    return !isClosed(S, m) && m <= bookMonth(S, now) && !isClosed(S, nextMonth(m));
  }
  function closePlan(S, m) {
    const next = nextMonth(m), r = monthRec(S, next);
    return {
      cash: cash(S, m), worth: worthAtEnd(S, m), next: next,
      /* figures already typed into next month that closing would replace */
      replaces: num(r.carryCash) || num(r.carryWorth) ? { cash: r2(r.carryCash), worth: r2(r.carryWorth) } : null,
      leaving: S.people.filter(p => p.off && (!p.offAt || monthOfTs(p.offAt) <= m)
        && !S.sales.some(s => s.pid === p.id && monthOf(s) > m))
    };
  }
  function closeMonth(S, m, now) {
    if (!closable(S, m, now)) return null;
    const plan = closePlan(S, m), r = ownMonth(S, m), n = ownMonth(S, plan.next);
    r.closed = true; r.closedAt = now; r.closeCash = plan.cash; r.closeWorth = plan.worth;
    n.carryCash = plan.cash; n.carryWorth = plan.worth;   /* anything already spent there stays spent */
    dropPeople(S, plan.leaving);
    return plan;
  }
  const reopenable = (S, m) => isClosed(S, m) && !isClosed(S, nextMonth(m));
  function reopenMonth(S, m) {
    if (!reopenable(S, m)) return false;
    const r = ownMonth(S, m);
    r.closed = false; r.closedAt = ""; delete r.closeCash; delete r.closeWorth;
    return true;
  }
  /* The latest month that should have been closed by now and was not. */
  function overdue(S, now) {
    const cur = bookMonth(S, now);
    const past = knownMonths(S, now).filter(m => m < cur);
    return past.length && closable(S, past[0], now) ? past[0] : "";
  }

  /* ------------------------------------------------------------ QR labels
     The id is minted once and never reused, so a label on a shelf keeps meaning
     the same product through renames and price changes. The rest is there for a
     person reading it with an ordinary scanner. */
  function qrPayload(it) {
    return ["BS1", it.id, it.code || "", it.name, r2(it.price).toFixed(2)].join("|");
  }
  function parseScan(S, raw) {
    const t = text(raw).trim(), parts = t.split("|"), up = t.toUpperCase();
    if (parts[0] === "BS1" && parts[1]) {
      const code = text(parts[2]).toUpperCase();
      return item(S, parts[1]) || (code && S.items.find(i => i.code.toUpperCase() === code)) || null;
    }
    return (up && S.items.find(i => i.code.toUpperCase() === up || i.id === t)) || null;
  }

  /* ------------------------------------------------------------ CSV */
  function csvCell(v) {
    let s = text(v);
    if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s;       /* a name is not a formula */
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csv(S, m) {
    const f = n => r2(n).toFixed(2), r = monthRec(S, m);
    const out = [["utc_date", "utc_time", "account", "rank", "product", "code", "qty", "unit_price", "amount", "moved_from", "crew_no"]];
    salesIn(S, m).sort((a, b) => a.ts.localeCompare(b.ts)).forEach(s => {
      const p = s.pid === ENT ? null : person(S, s.pid);
      out.push([s.ts.slice(0, 10), s.ts.slice(11, 19), s.pname, s.pid === ENT ? "" : p ? p.rank : text(s.prank), s.iname, s.code,
        s.qty, { n: f(s.price) }, { n: f(lineTotal(s)) }, s.movedFrom || "", s.pid === ENT ? "" : p ? p.no : text(s.pno)]);
    });
    const total = (k, v) => out.push([k, "", "", "", "", "", "", "", { n: f(v) }]);
    out.push([]);
    total("Charged to crew", crewSold(S, m));
    total("Master entertainment", entSold(S, m));
    total("Month total", sold(S, m));
    total("Cash carried in", r.carryCash);
    total("Item worth carried in", r.carryWorth);
    total("Spent restocking", r.restock);
    total(r.closed ? "Cash at close" : "Cash in hand", r.closed && r.closeCash != null ? r.closeCash : cash(S, m));
    total(r.closed ? "Stock worth at close" : "Stock worth now", r.closed && r.closeWorth != null ? r.closeWorth : worthAtEnd(S, m));
    /* The mark tells Excel it is UTF-8. Without it Ş and Ğ arrive as noise. */
    return "\ufeff" + out.map(row => row.map(c => (c && c.n != null ? c.n : csvCell(c))).join(",")).join("\r\n") + "\r\n";
  }

  /* ------------------------------------------------------------ Crew Data Master
     The ship PC's slop chest reads the slopx payload slop-mobile.html produces.

     Its merge is additive: importing a line twice charges the crew twice. So
     each line records when it went, and only unsent lines go by default.

     Shape (v2):
       entries : { crewNo: [ [product, qty, tsISO], ... ] }   price resolved by name
       ent     : [ [item, qty, unitPrice, note, tsISO], ... ] price carried
       products: [ [name, unit, price, "", "", code], ... ]   index 5 is the SKU */

  /* Crew are matched by number there. A line goes only when exactly one person
     can be meant by it: no number, or a number that somebody else on the list
     also holds (the relief who took over No. 7), and it stays here. */
  function crewNo(S, s) {
    const p = person(S, s.pid), no = text(p ? p.no : s.pno).trim();
    if (!no) return { no: "", why: "no crew number" };
    const other = S.people.find(q => q.id !== s.pid && q.no === no);
    return other ? { no: "", why: "No. " + no + " is also " + other.name } : { no: no, why: "" };
  }
  function slopx(S, m, all) {
    const rows = salesIn(S, m).filter(s => all || !s.exp).sort((a, b) => a.ts.localeCompare(b.ts));
    const send = [], held = {};
    rows.forEach(s => {
      const c = s.pid === ENT ? { why: "" } : crewNo(S, s);
      if (c.why) held[s.pname || "?"] = c.why; else send.push(s);
    });
    return { send: send, held: Object.keys(held).map(k => ({ name: k, why: held[k] })), sent: salesIn(S, m).filter(s => s.exp).length };
  }
  function slopxPayload(S, rows, nowMs) {
    const entries = {}, ent = [];
    rows.forEach(s => {
      if (s.pid === ENT) { ent.push([s.iname, s.qty, r2(s.price), s.movedFrom ? "from " + s.movedFrom : "", s.ts]); return; }
      const no = crewNo(S, s).no;
      (entries[no] = entries[no] || []).push([s.iname, s.qty, s.ts]);
    });
    return {
      t: "slopx", v: 2, ts: nowMs, vessel: S.store.name || "BONDED STORE", entries: entries, ent: ent,
      products: S.items.filter(i => i.name).map(i => [i.name, (i.unit || "pcs").toUpperCase(), r2(i.price), "", "", i.code || ""])
    };
  }
  /* Only lines going for the first time are stamped, so taking a send back
     never forgets an earlier one that did arrive. */
  function markSent(rows, now) { rows.forEach(s => { if (!s.exp) s.exp = now; }); }
  function lastSend(S, m) {
    const at = salesIn(S, m).reduce((t, s) => (s.exp && s.exp > t ? s.exp : t), "");
    return at ? { at: at, n: salesIn(S, m).filter(s => s.exp === at).length } : null;
  }
  function takeBackSend(S, m, at) {
    const rows = salesIn(S, m).filter(s => s.exp === at);
    rows.forEach(s => { delete s.exp; });
    return rows.length;
  }

  return {
    ENT, ENT_NAME, LOW, r2, num, whole, currency, uid, pad, blank, open, looksLikeLedger,
    monthName, nextMonth, monthOf, bookMonth, knownMonths, stamp,
    person, item, sortedPeople, byName, isLow, monthRec, ownMonth, isClosed,
    salesIn, salesOf, lineTotal, sum, stockWorth, sold, crewSold, entSold, spend, cash, worthAtEnd,
    basketLines, basketTotal, charge, removeSales, moveToEnt, moveBack,
    codeClash, addItem, editItem, receive, setCount, history, dropPeople,
    closable, closePlan, closeMonth, reopenable, reopenMonth, overdue,
    qrPayload, parseScan, csv, slopx, slopxPayload, markSent, lastSend, takeBackSend
  };
});
