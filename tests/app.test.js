/* The app itself, in a browser, driven the way a thumb would.

     npm run test:app          uses the Chrome that is installed
     CHROME_PATH=… npm run test:app                                            */
"use strict";
const { describe, before, after, it: test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const { chromium } = require("playwright-core"), QR = require("../app/js/qr.js"), B = require("../app/js/book.js");

const APP = path.join(__dirname, "../app"), V1 = fs.readFileSync(path.join(__dirname, "fixtures/ledger-v1.json"), "utf8"), NOW = "2026-12-23T14:20:00Z";
const LOCAL = "/opt/pw-browsers/chromium";
const exe = process.env.CHROME_PATH || (fs.existsSync(LOCAL) ? LOCAL : "");
const launch = args => chromium.launch(Object.assign({ args: args || [] }, exe ? { executablePath: exe } : { channel: "chrome" }));

/* Each test has a browser context of its own, so they can run side by side. */
describe("the app", { concurrency: 4 }, () => {
let browser, server, base;
before(async () => {
  const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
  server = http.createServer((q, r) => {
    if (q.url === "/favicon.ico") { r.writeHead(204); r.end(); return; }
    const f = path.join(APP, path.normalize(decodeURIComponent(q.url.split("?")[0])));
    fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": mime[path.extname(f)] || "text/plain" }); r.end(e ? "" : b); });
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}/index.html`;
  browser = await launch();
});
after(async () => { await browser.close(); server.close(); });

/* o.ledger goes in browser storage; o.shell stands in for the Android side. */
async function open(o) {
  o = Object.assign({ width: 390, height: 780, now: NOW }, o);
  const ctx = await (o.browser || browser).newContext({ viewport: { width: o.width, height: o.height }, hasTouch: true, permissions: o.camera ? ["camera"] : [] });
  ctx.setDefaultTimeout(5000);
  const p = await ctx.newPage();
  p.errors = [];
  p.on("pageerror", e => p.errors.push(e.message));
  p.on("console", m => { if (m.type() === "error") p.errors.push(m.text()); });
  if (!o.camera) await p.clock.install({ time: new Date(o.now) });
  await p.addInitScript(o => {
    if (o.ledger && !localStorage.getItem("bonded_store_v1")) localStorage.setItem("bonded_store_v1", o.ledger);
    if (!o.shell) return;
    const f = window.phone = Object.assign({ state: "", backups: {}, aside: [], given: [], snaps: 0, full: false, left: false }, o.shell);
    window.Android = {
      loadState: () => f.state, saveState: s => { if (f.full) return false; f.state = s; return true; },
      storageInfo: () => JSON.stringify({ bytes: f.state.length, savedAt: Date.now(), backups: 0 }),
      listBackups: () => JSON.stringify(Object.keys(f.backups).map((n, i) => ({ name: n, at: Date.UTC(2026, 11, 22 - i, 8), bytes: f.backups[n].length }))),
      loadBackup: n => f.backups[n] || "", snapshot: () => { f.snaps++; return true; }, setAside: () => { f.aside.push(f.state); f.state = ""; return true; },
      saveFile: (n, t, m) => f.given.push([n, t, m]), setBars: () => {}, exitApp: () => { f.left = true; }, version: () => "2.0.0"
    };
  }, { ledger: o.ledger, shell: o.shell });
  await p.goto(o.url || base);
  await p.waitForSelector("[data-ready]");
  p.act = (a, arg) => p.click(a === "closeSheet" ? "#sheet .sheet-head .icon-btn" : `[data-act="${a}"]${arg != null ? `[data-arg="${arg}"]` : ""} >> visible=true`);
  p.kept = () => p.evaluate(() => JSON.parse(window.phone ? phone.state : localStorage.getItem("bonded_store_v1")));
  p.shut = async () => { assert.deepEqual(p.errors, []); await ctx.close(); };
  return p;
}
const text = (p, sel) => p.innerText(sel);

test("a sale: pick, tap, charge, undo, charge", async () => {
  const p = await open({ ledger: V1 });
  await p.click("#r-I1 .main"); await p.click("#r-I1 [aria-label='One more']"); await p.click("#r-I1 [aria-label='One more']"); await p.click("#r-I6 .main");
  assert.equal(await text(p, "#till .btn"), "Choose who is buying", "nobody is charged by default");
  await p.act("pickBuyer"); await p.act("setBuyer", "P4");
  assert.equal(await text(p, "#till .btn"), "Charge R. SANTOS");
  await p.click("#till .charge");
  let S = await p.kept();
  assert.deepEqual(S.sales.slice(-2).map(s => [s.pname, s.iname, s.qty]), [["R. SANTOS", "WINSTON RED", 3], ["R. SANTOS", "PRINGLES ORIGINAL", 1]]);
  assert.equal(S.items[0].qty, 39, "written at once, not later");
  assert.match(await text(p, ".plate"), /Who is buying/, "the next customer starts clean");
  await p.act("undo");
  S = await p.kept(); assert.equal(S.sales.length, 21); assert.equal(S.items[0].qty, 42);
  assert.equal(await text(p, "#till .btn"), "Charge R. SANTOS", "and the basket comes back to be put right");
  await p.shut();
});

test("selling more than the shelf holds asks first", async () => {
  const p = await open({ ledger: V1 });
  await p.click("#r-I9 .main"); await p.click("#r-I9 .count"); await p.fill("#ask input", "5"); await p.keyboard.press("Enter");
  assert.match(await text(p, "#r-I9"), /only 3 left/);
  await p.act("pickBuyer"); await p.act("setBuyer", "P4"); await p.click("#till .charge");
  assert.match(await text(p, "#ask"), /PHONE CARD 20: selling 5, the book says 3/);
  await p.act("askNo"); assert.equal((await p.kept()).sales.length, 21);
  await p.click("#till .charge"); await p.click("#ask .btn:not(.quiet)");
  assert.equal((await p.kept()).items[8].qty, -2);
  await p.shut();
});

test("a basket survives the app being closed half way", async () => {
  const p = await open({ ledger: V1 });
  await p.click("#r-I1 .main"); await p.act("pickBuyer"); await p.act("setBuyer", "P4"); await p.reload(); await p.waitForSelector("[data-ready]");
  assert.equal(await text(p, "#till .btn"), "Charge R. SANTOS"); await p.shut();
});

test("November can be closed in December, and carries over", async () => {
  const p = await open({ ledger: V1 });
  await p.act("go", "month"); assert.match(await text(p, "#scr .note"), /NOV 2026 is still open/);
  await p.click("#scr .note .link"); await p.act("closeMonth");
  const said = await text(p, "#ask"); assert.match(said, /DEC 2026 opens with \$145\.40 cash/); assert.match(said, /replaces the \$312\.40/);
  await p.click("#ask .btn:not(.quiet)");
  const S = await p.kept(); assert.equal(S.months["2026-11"].closed, true); assert.equal(S.months["2026-12"].carryCash, 145.4);
  assert.equal(S.months["2026-12"].restock, 420, "what December already spent stays"); assert.ok(S.people.some(x => x.id === "P6"), "signed off in December, so still here");
  await p.act("closeSheet"); await p.click("#scr [data-act=person][data-arg=P4]");
  assert.equal(await p.locator("#sheet .line:not([disabled])").count(), 0, "a closed month is locked"); await p.shut();
});

test("lines are ticked, then moved to Master Entertainment and back", async () => {
  const p = await open({ ledger: V1 });
  await p.act("go", "month"); await p.click("#scr [data-act=person][data-arg=P4]"); await p.act("pickAll"); await p.act("toEnt");
  assert.equal((await p.kept()).sales.filter(s => s.fromPid === "P4").length, 3);
  assert.equal(await p.locator("#sheet.open").count(), 1); await p.click("#sheet .icon-btn");
  await p.click("#scr [data-act=person][data-arg=ENT]"); await p.act("pickAll"); assert.match(await text(p, ".picked"), /Send 4 lines back/);
  await p.act("sendBack"); assert.equal((await p.kept()).sales.filter(s => s.movedFrom).length, 0); await p.shut();
});

test("the export code is what the ship PC decodes, and goes once", async () => {
  const p = await open({ ledger: V1 });
  await p.act("go", "month"); await p.act("slopxSheet"); await p.act("slopxCode");
  const o = await p.evaluate(() => JSON.parse(decodeURIComponent(escape(atob(document.getElementById("slopxOut").value)))));
  assert.deepEqual([o.t, o.v, o.vessel, o.ent.length], ["slopx", 2, "MT EXAMPLE", 3]); assert.ok(o.products.some(x => x[0] === "ÇAY, RİZE 500 G"));
  assert.match(await text(p, "#sheet"), /Every line this month has gone/);
  await p.act("takeBack"); await p.click("#ask .btn:not(.quiet)"); assert.equal((await p.kept()).sales.filter(s => s.exp).length, 0); await p.shut();
});

test("stock: receive, recount, add, delete", async () => {
  const p = await open({ ledger: V1 });
  await p.act("go", "stock"); await p.act("product", "I7"); await p.act("receiveForm"); await p.fill("[name=qty]", "12"); await p.fill("[name=cost]", "18.5"); await p.click("#sheet form .btn");
  let S = await p.kept(); assert.equal(S.items[6].qty, 12); assert.equal(S.months["2026-12"].restock, 438.5);
  await p.act("count"); await p.fill("#ask input", "11"); await p.keyboard.press("Enter"); assert.match(await text(p, "#sheet"), /Recounted[\s\S]*−1[\s\S]*Received[\s\S]*\+12/);
  await p.act("closeSheet"); await p.click("#scr .pair .btn"); await p.fill("[name=name]", "TOBLERONE"); await p.fill("[name=price]", "3.4"); await p.fill("[name=qty]", "8"); await p.keyboard.press("Enter");
  S = await p.kept(); assert.deepEqual([S.items[10].name, S.items[10].code, S.items[10].qty], ["TOBLERONE", "P011", 8]); await p.shut();
});

test("a name from a backup is text, whatever is in it", async () => {
  const o = JSON.parse(V1), bad = `<img src=x onerror="window.pwned=1">'"`;
  o.people[3].name = o.items[0].name = o.store.name = o.store.cur = bad; o.items[0].id = `x"onclick="window.pwned=1`; o.sales.forEach(s => { s.pname = s.iname = bad; });
  const p = await open({ ledger: JSON.stringify(o) });
  for (const v of ["sell", "stock", "people", "month"]) await p.act("go", v);
  await p.act("slopxSheet"); await p.act("closeSheet"); await p.act("storeSheet");
  assert.equal(await p.evaluate(() => window.pwned || document.querySelectorAll("img").length), 0); await p.shut();
});

/* ---------- the phone ---------- */
test("on a phone the file is the record, not browser storage", async () => {
  const o = JSON.parse(V1); o.store.name = "FROM FILE";
  const p = await open({ ledger: V1, shell: { state: JSON.stringify(o) } });
  const S = await p.kept(); assert.equal(S.store.name, "FROM FILE"); assert.equal(S.v, 2);
  assert.equal(await p.evaluate(() => phone.snaps), 1, "the version 1 file is copied before version 2 writes over it");
  await p.reload(); await p.shut();
});
test("a damaged file is set aside and the last good copy opens", async () => {
  const p = await open({ shell: { state: V1.slice(0, 900), backups: { "a.json": "{broken", "b.json": V1 } } });
  assert.match(await text(p, "#alert"), /file was damaged[\s\S]*backup from 21 DEC 08:00z/);
  assert.equal(await p.evaluate(() => phone.aside[0].length), 900); assert.equal(await p.evaluate(() => phone.state), "", "nothing is written until somebody has looked");
  await p.act("calm"); assert.equal((await p.kept()).sales.length, 21); assert.equal(await text(p, "#alert"), ""); await p.shut();
});
test("a full phone says so and keeps saying it", async () => {
  const p = await open({ shell: { state: V1 } });
  await p.evaluate(() => { phone.full = true; }); await p.click("#r-I1 .main"); await p.act("pickBuyer"); await p.act("setBuyer", "P4"); await p.click("#till .charge");
  assert.match(await text(p, "#alert"), /Not saved/); await p.act("go", "stock"); assert.match(await text(p, "#alert"), /Not saved/);
  await p.evaluate(() => { phone.full = false; }); await p.act("saveAgain"); assert.equal(await text(p, "#alert"), ""); assert.equal((await p.kept()).sales.length, 22); await p.shut();
});
test("restore: from a file, and from the phone's own copies", async () => {
  const small = JSON.parse(V1); small.sales = small.sales.slice(0, 2);
  const p = await open({ shell: { state: V1, backups: { "state-1.json": JSON.stringify(small) } } });
  await p.act("storeSheet"); await p.setInputFiles("input[type=file]", { name: "holiday.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') });
  await p.waitForFunction(() => /no store backup in holiday.json/.test(document.getElementById("toast").innerText));
  await p.click("details summary"); await p.act("restoreCopy"); assert.match(await text(p, "#ask"), /2 sales[\s\S]*21 sales/); await p.click("#ask .danger");
  assert.equal((await p.kept()).sales.length, 2); assert.equal(await p.evaluate(() => phone.snaps), 2, "what it replaced was copied first"); await p.shut();
});
test("the back button closes the top thing, then goes home, then leaves", async () => {
  const p = await open({ shell: { state: V1 } }), back = () => p.evaluate(() => { window.dispatchEvent(new Event("bs-back")); });
  await p.act("go", "stock"); await p.act("product", "I1"); await p.act("count");
  await back(); assert.equal(await p.locator("#ask.open").count(), 0); assert.equal(await p.locator("#sheet.open").count(), 1);
  await back(); assert.equal(await p.locator("#sheet.open").count(), 0); await back(); assert.equal(await text(p, "#title"), "Sell");
  assert.equal(await p.evaluate(() => phone.left), false); await back(); assert.equal(await p.evaluate(() => phone.left), true); await p.shut();
});

test("leaving for the file picker and coming back disturbs nothing", async () => {
  const p = await open({ shell: { state: V1 } }), blink = () => p.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await p.act("go", "stock"); await p.click("#scr .pair .btn"); await p.fill("[name=name]", "HALF TYP"); await blink();
  assert.equal(await p.inputValue("[name=name]"), "HALF TYP"); await p.act("closeSheet");
  /* The phone fills in the very input that was tapped, so it must still be on the page. */
  await p.act("storeSheet"); const input = await p.$("input[type=file]"); await blink();
  await input.setInputFiles({ name: "b.json", mimeType: "application/octet-stream", buffer: Buffer.from("\ufeff" + V1) });
  await p.waitForSelector("#ask.open"); assert.match(await text(p, "#ask"), /10 products, 9 people and 21 sales/); await p.shut();
});
test("typing a vessel name and tapping Share takes one tap, not two", async () => {
  const p = await open({ shell: { state: V1 } });
  await p.act("go", "month"); await p.act("slopxSheet"); await p.fill("#sheet [data-change=vessel]", "MT OTHER"); await p.act("slopxFile");
  const [name, body] = await p.evaluate(() => phone.given[0]); assert.equal(name, "slop_phone_2026-12.json"); assert.equal(JSON.parse(body).vessel, "MT OTHER"); await p.shut();
});
test("a double tap on Charge does not start the next basket", async () => {
  const p = await open({ ledger: V1 }); await p.click("#r-I1 .main"); await p.act("pickBuyer"); await p.act("setBuyer", "P4");
  const b = await p.locator("#till .charge").boundingBox(); await p.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2, { delay: 20 });
  assert.equal(await text(p, "#till"), ""); assert.equal((await p.kept()).sales.length, 22); await p.shut();
});

test("a form never takes the cursor back from a field already tapped", async () => {
  const p = await open({ ledger: V1 }), at = () => p.evaluate(() => document.activeElement.name);
  await p.act("go", "stock"); await p.click("#scr .pair .btn"); await p.focus("[name=price]"); await p.waitForTimeout(250); assert.equal(await at(), "price");
  await p.act("closeSheet"); await p.act("product", "I1"); await p.act("count"); await p.focus("#ask .quiet"); await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.act), "askNo"); await p.act("askNo"); await p.act("receiveForm"); assert.equal(await at(), "qty", "it still starts in the first field"); await p.shut();
});

/* ---------- the camera, with a real label in front of it ---------- */
test("holding a label up adds the product, without a built-in barcode reader", async () => {
  const S = JSON.parse(V1), q = QR.encode(B.qrPayload(S.items[0])), W = 640, H = 480, s = 8, ox = (W - q.size * s) / 2 | 0, oy = (H - q.size * s) / 2 | 0;
  const y = Buffer.alloc(W * H, 235), uv = Buffer.alloc(W * H / 2, 128);
  for (let j = 0; j < q.size * s; j++) for (let i = 0; i < q.size * s; i++) if (q.mods[(j / s | 0) * q.size + (i / s | 0)]) y[(oy + j) * W + ox + i] = 16;
  const film = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "label-")), "label.y4m");
  fs.writeFileSync(film, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`)].concat(...Array(5).fill([Buffer.from("FRAME\n"), y, uv]))));
  const b = await launch(["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + film]);
  try {
    const p = await open({ browser: b, camera: true, ledger: V1 });
    await p.evaluate(() => { delete window.BarcodeDetector; }); await p.act("startScan");
    await p.waitForFunction(() => /WINSTON RED, 1 in the basket/.test(document.getElementById("scanSay").textContent), null, { timeout: 15000 });
    await p.act("stopScan"); assert.match(await text(p, "#till"), /\$18\.50/); assert.equal(await p.evaluate(() => document.getElementById("scanVid").srcObject), null, "the camera is let go");
    await p.shut();
  } finally { await b.close(); fs.rmSync(path.dirname(film), { recursive: true }); }
});

/* ---------- it has to fit ---------- */
for (const [width, look] of [[320, "day"], [360, "night"], [412, "day"]]) test(`nothing runs off a ${width}px screen (${look})`, async () => {
  const o = JSON.parse(V1); o.store.look = look; o.store.cur = "US$"; o.items[0].price = 12345.67; o.items[7].name += " WITH A VERY LONG NAME INDEED"; o.people[3].name = "MARIA CONCEPCION DELA CRUZ-SANTOS";
  const p = await open({ width, height: 640, ledger: JSON.stringify(o) });
  const fits = async where => {
    const off = await p.evaluate(() => Array.from(document.querySelectorAll("#app *, .open *, #toast.show *")).filter(e => {
      const r = e.getBoundingClientRect(); return r.width && !e.closest("svg") && (r.right > innerWidth + 1 || r.left < -1) && !(e.closest(".main,.plate-t,.btn"));
    }).map(e => e.className || e.tagName).slice(0, 4));
    assert.deepEqual(off, [], where);
  };
  await p.click("#r-I1 .main"); await p.click("#r-I8 .main"); await p.act("pickBuyer"); await fits("who is buying"); await p.act("setBuyer", "P4"); await fits("sell"); await p.act("basket"); await fits("basket"); await p.act("closeSheet");
  await p.act("go", "stock"); await fits("stock"); await p.act("product", "I8"); await fits("product"); await p.act("receiveForm"); await fits("receive"); await p.act("closeSheet");
  await p.act("labels"); await fits("labels"); assert.equal(await p.locator(".qr-bad").count(), 0); await p.act("closeSheet"); await p.click("#scr .pair .btn"); await fits("new product"); await p.act("closeSheet");
  await p.act("go", "people"); await fits("people"); await p.act("person", "P4"); await p.act("pickAll"); await fits("person"); await p.act("editPerson", "P4"); await fits("edit person"); await p.act("closeSheet");
  await p.act("go", "month"); await fits("month"); await p.act("closeMonth"); await fits("close"); await p.act("askNo"); await p.act("slopxSheet"); await fits("send"); await p.act("closeSheet"); await p.act("storeSheet"); await fits("store"); await p.shut();
});

test("it opens from a file on a desktop, and starts from nothing", async () => {
  const p = await open({ url: "file://" + APP + "/index.html" });
  assert.match(await text(p, "#scr"), /Set the store up/); await p.act("editPerson"); await p.fill("[name=name]", "A. YILMAZ"); await p.click("#sheet form .btn");
  await p.act("editItem"); await p.fill("[name=name]", "SNICKERS"); await p.fill("[name=price]", "0.9"); await p.fill("[name=qty]", "10"); await p.click("#sheet form .btn");
  assert.match(await text(p, "#scr"), /Who is buying[\s\S]*SNICKERS[\s\S]*10 pcs left/); assert.equal(await p.evaluate(() => document.fonts.check('600 20px "Barlow C"')), true); await p.shut();
});
});
