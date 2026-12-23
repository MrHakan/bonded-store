/* The kit the screens are built from: markup helpers, the tally, the sheet, the
   question box, the toast, and one click handler for the whole page. */
"use strict";

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const icon = name => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
const nowUTC = () => new Date().toISOString();

function money(n) {
  const v = Book.r2(n), s = Math.abs(v).toFixed(2).split(".");
  return (v < 0 ? "−" : "") + S.store.cur + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + s[1];
}

/* ------------------------------------------------------------ the tally
   Four strokes and a slash, the way a slop chest was always counted. It lets an
   eye check a quantity without reading a number. Past fifteen it stops helping,
   so it stops. The tilt comes from the stroke's place, so nothing jitters. */
const TALLY_MAX = 15;
const TILT = [[-0.6, 0.5], [0.4, -0.5], [-0.2, 0.7], [0.7, -0.3]];
function tally(n, fresh) {
  if (n < 1 || n > TALLY_MAX) return "";
  let d = "", x = 2, last = "";
  for (let i = 0; i < n; i++) {
    const k = i % 5;
    let stroke;
    if (k === 4) { stroke = `M${x - 24} 14.5 L${x - 1} 4.5`; x += 5; }
    else { stroke = `M${x + TILT[k][0]} 2 L${x + TILT[k][1]} 17`; x += 5.4; }
    if (i === n - 1) last = stroke; else d += stroke;
  }
  const w = Math.ceil(x);
  return `<svg class="tally" width="${w}" height="19" viewBox="0 0 ${w} 19" aria-hidden="true"><path d="${d}"/><path class="${fresh ? "fresh" : ""}" d="${last}"/></svg>`;
}

/* ------------------------------------------------------------ actions
   Markup names what it does (data-act, data-arg) and this finds it. No inline
   handlers, so nothing from a restored backup can ever end up as script. */
/* Charging takes the bar away, so the second half of a double tap would land on
   the product behind it and start the next customer's basket. */
let deafUntil = 0;
const ACT = {}, INPUT = {}, CHANGE = {}, SUBMIT = {};
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  if (Date.now() < deafUntil && $("scr").contains(el)) return;
  if (el.classList.contains("veil") && e.target !== el) return;   /* a tap inside the box is not on the veil */
  ACT[el.dataset.act](el.dataset.arg, el);
});
document.addEventListener("input", e => { const f = INPUT[e.target.dataset.input]; if (f) f(e.target.value, e.target); });
document.addEventListener("change", e => { const f = CHANGE[e.target.dataset.change]; if (f) f(e.target.value, e.target); });
document.addEventListener("submit", e => {
  e.preventDefault();
  const f = SUBMIT[e.target.dataset.submit];
  if (!f) return;
  const v = {};
  Array.from(e.target.elements).forEach(x => { if (x.name) v[x.name] = x.value.trim(); });
  f(v, e.target.dataset.arg, e.target);
});

/* Replace a part of the page without losing the keyboard user's place in it. */
function paint(root, html) {
  const a = document.activeElement, had = a && root.contains(a) && a.dataset ? a.dataset : null;
  const act = had && had.act, arg = had && had.arg;
  root.innerHTML = html;
  if (!act) return;
  const again = Array.from(root.querySelectorAll("[data-act]")).find(x => x.dataset.act === act && x.dataset.arg === arg);
  if (again) again.focus({ preventScroll: true });
}

/* ------------------------------------------------------------ layers
   The sheet is given a function, not markup, so it can redraw itself when the
   ledger changes underneath it. Returning nothing closes it. */
let sheetView = null, sheetFrom = null;
function openSheet(view) {
  const box = $("sheet").firstElementChild;
  if (!sheetView) sheetFrom = document.activeElement;
  sheetView = view;
  const html = view();
  if (!html) { closeSheet(); return; }
  box.innerHTML = html;
  box.scrollTop = 0;
  $("sheet").classList.add("open");
  paintQRs(box);
  const first = box.querySelector("[data-focus]");
  /* At once, never on a timer: a late focus lands after somebody has tapped the
     next field, and the price is typed into the name. */
  if (first) first.focus(); else box.focus({ preventScroll: true });
}
function refreshSheet() {
  if (!sheetView) return;
  const box = $("sheet").firstElementChild, html = sheetView();
  if (!html) { closeSheet(); return; }
  const at = box.scrollTop;
  paint(box, html); paintQRs(box);
  box.scrollTop = at;
}
function closeSheet() {
  if (!sheetView) return;
  sheetView = null;
  $("sheet").classList.remove("open");
  $("sheet").firstElementChild.innerHTML = "";
  if (sheetFrom && document.contains(sheetFrom)) sheetFrom.focus({ preventScroll: true });
}
ACT.closeSheet = closeSheet;

const sheetHead = (title, sub) => `
  <div class="sheet-head"><div><h2 id="sheetTitle">${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ""}</div>
    <button class="icon-btn" data-act="closeSheet" aria-label="Close">${icon("close")}</button></div>`;

/* A question that has to be answered. Resolves true or false, or the typed value
   when it has an input. */
let askDone = null, askFrom = null;
function ask(o) {
  if (askDone) askDone(null);
  askFrom = document.activeElement;
  const box = $("ask").firstElementChild, i = o.input;
  box.innerHTML = `<form data-submit="ask" novalidate>
    <h2 id="askTitle">${esc(o.title)}</h2>
    ${o.body ? `<div class="ask-body">${o.body}</div>` : ""}
    ${i ? field(i.label, "value", i.value, { type: "number", mode: i.decimal ? "decimal" : "numeric", hint: i.hint }) : ""}
    <div class="ask-btns"><button type="button" class="btn quiet" data-act="askNo">${esc(o.no || "Cancel")}</button>
      <button class="btn ${o.danger ? "danger" : ""}">${esc(o.yes)}</button></div></form>`;
  $("ask").classList.add("open");
  const f = box.querySelector("input") || box.querySelector(".ask-btns button:last-child");
  f.focus(); if (f.select) f.select();
  return new Promise(done => {
    askDone = v => {
      askDone = null;
      $("ask").classList.remove("open"); box.innerHTML = "";
      if (askFrom && document.contains(askFrom)) askFrom.focus({ preventScroll: true });
      done(i ? (v && v.value !== "" ? v.value : null) : !!v);
    };
  });
}
SUBMIT.ask = v => { if (askDone) askDone(v); };
ACT.askNo = () => { if (askDone) askDone(null); };

/* Keep Tab inside whatever is on top. */
document.addEventListener("keydown", e => {
  if (e.key === "Escape") { goBack(); return; }
  if (e.key !== "Tab") return;
  const top = askDone ? $("ask") : sheetView ? $("sheet") : null;
  if (!top) return;
  const all = Array.from(top.querySelectorAll("button,input,select,textarea,summary")).filter(x => !x.disabled && x.offsetParent);
  if (!all.length) return;
  const first = all[0], last = all[all.length - 1], a = document.activeElement;
  if (e.shiftKey ? (a === first || !top.contains(a)) : a === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (!top.contains(a)) { e.preventDefault(); first.focus(); }
});

/* ------------------------------------------------------------ toast */
let toastTimer = null, undoTo = "";
function toast(msg, before) {
  undoTo = before || "";
  $("toast").innerHTML = `<span>${esc(msg)}</span>${before ? '<button data-act="undo">Undo</button>' : ""}`;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, before ? 8000 : 3200);
}
function hideToast() { clearTimeout(toastTimer); undoTo = ""; $("toast").classList.remove("show"); }

/* ------------------------------------------------------------ pieces */
function field(label, name, value, o) {
  o = o || {};
  const type = o.type || "text";
  return `<label class="f ${o.cls || ""}"><span>${esc(label)}</span>
    <input class="in" name="${name}" type="${type}" value="${esc(value == null ? "" : value)}" autocomplete="off"
      ${o.mode ? `inputmode="${o.mode}"` : ""} ${type === "number" ? `step="${o.mode === "decimal" ? "0.01" : "1"}"` : ""}
      ${o.ph ? `placeholder="${esc(o.ph)}"` : ""} ${o.focus ? "data-focus" : ""} ${o.caps ? 'autocapitalize="characters"' : ""}>
    ${o.hint ? `<small>${esc(o.hint)}</small>` : ""}</label>`;
}
function searchBox(name, value, ph, scan) {
  return `<div class="find"><label class="search">${icon("search")}<input type="search" data-input="${name}" value="${esc(value)}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off" enterkeyhint="search"></label>
    ${scan && CAN_SCAN ? `<button class="tool" data-act="startScan" data-arg="${scan}">${icon("scan")}<span>Scan</span></button>` : ""}</div>`;
}
const empty = (title, body, btn) => `<div class="empty"><b>${title}</b><p>${body}</p>${btn || ""}</div>`;
const segs = (act, now, list) => `<div class="segs" role="group">${list.map(s =>
  `<button data-act="${act}" data-arg="${s[0]}" aria-pressed="${s[0] === now}">${s[1]}</button>`).join("")}</div>`;

/* Canvases are drawn once they are on the page, so one label that cannot be
   encoded says so by itself and the rest still print. */
function paintQRs(root) {
  Array.from(root.querySelectorAll("canvas[data-qr]")).forEach(c => {
    try {
      const q = QR.encode(c.dataset.qr), quiet = 4, s = +c.dataset.scale || 6, px = (q.size + quiet * 2) * s, g = c.getContext("2d");
      c.width = c.height = px;
      g.fillStyle = "#fff"; g.fillRect(0, 0, px, px); g.fillStyle = "#000";
      for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++)
        if (q.mods[y * q.size + x]) g.fillRect((x + quiet) * s, (y + quiet) * s, s, s);
    } catch (e) {
      const p = document.createElement("p");
      p.className = "qr-bad"; p.textContent = "The name is too long for a label. Shorten it.";
      c.parentNode.replaceChild(p, c);
    }
  });
}
