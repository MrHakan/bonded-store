/* Android 7 shipped with Chrome 51 as its WebView, and a phone that never goes
   online keeps it. One newer keyword and the script does not parse, so the app
   opens to an empty screen. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), acorn = require("acorn");
const APP = path.join(__dirname, "../app"), js = fs.readdirSync(APP + "/js").filter(f => f.endsWith(".js"));
const src = f => fs.readFileSync(path.join(APP, f), "utf8");
const bare = s => s.replace(/\/\*[\s\S]*?\*\//g, "");

for (const f of js) test(`js/${f} parses as ES2015`, () => { acorn.parse(src("js/" + f), { ecmaVersion: 2015 }); });
test("the vendored reader does too", () => { acorn.parse(src("js/vendor/jsQR.js"), { ecmaVersion: 2015 }); });

test("no library calls newer than Chrome 51", () => {
  const late = /\.(padStart|padEnd|flat|flatMap|replaceAll|matchAll|replaceWith|append|prepend|before|after|replaceChildren|finally|at|trimStart|trimEnd)\(|Object\.(values|entries|fromEntries)|structuredClone|\basync\b|\bawait\b/;
  for (const f of js) { const m = bare(src("js/" + f)).match(late); assert.equal(m && m[0], null, `js/${f}`); }
});

test("no layout that Chrome 51 would ignore", () => {
  const css = bare(src("css/app.css"));
  for (const p of [/[;{\s]gap:/, /[;{]inset:/, /display:grid/, /position:sticky/, /place-items/, /aspect-ratio/, /color-mix/, /:is\(|:where\(|:has\(/])
    assert.doesNotMatch(css, p);
});

test("every file the page asks for is there", () => {
  const html = src("index.html");
  for (const m of html.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)) assert.ok(fs.existsSync(path.join(APP, m[1])), m[1]);
  for (const m of src("css/app.css").matchAll(/url\(\.\.\/([^)]+)\)/g)) assert.ok(fs.existsSync(path.join(APP, m[1])), m[1]);
  for (const m of (html + js.map(f => src("js/" + f)).join("")).matchAll(/#i-([a-z]+)"|icon\("([a-z]+)"\)/g))
    assert.ok(html.includes(`id="i-${m[1] || m[2]}"`), `icon ${m[1] || m[2]}`);
});
