"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), crypto = require("node:crypto");
const QR = require("../app/js/qr.js"), jsQR = require("../app/js/vendor/jsQR.js"), Book = require("../app/js/book.js");

/* What the camera would see, read by the same decoder the scanner falls back to. */
function read(q) {
  const s = 4, quiet = 4, w = (q.size + quiet * 2) * s, px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < q.size * s; y++) for (let x = 0; x < q.size * s; x++)
    if (q.mods[Math.floor(y / s) * q.size + Math.floor(x / s)]) { const o = ((y + quiet * s) * w + x + quiet * s) * 4; px[o] = px[o + 1] = px[o + 2] = 0; }
  const r = jsQR(px, w, w);
  return r && r.data;
}

test("matches an unrelated encoder module for module", () => {
  for (const g of require("./fixtures/qr-golden.json")) {
    const q = QR.encode(g.text, g.mask);
    assert.equal(q.version, g.version);
    assert.equal(crypto.createHash("sha256").update(Array.from(q.mods).join("")).digest("hex"), g.sha256, `${g.text} mask ${g.mask}`);
  }
});

test("every version it can make reads back", () => {
  const seen = new Set();
  for (let n = 1; n <= 213; n += 4) {
    const t = "Ab9|".repeat(60).slice(0, n), q = QR.encode(t);
    seen.add(q.version);
    assert.equal(read(q), t, `${n} characters, version ${q.version}`);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("a label survives Turkish letters and leads back to its product", () => {
  const S = Book.blank(), it = Book.addItem(S, { name: "ÇAY, RİZE 500 G ĞŞ", price: 3.25, qty: 1 }, "2026-09-01T00:00:00Z");
  const label = read(QR.encode(Book.qrPayload(it)));
  assert.equal(label, Book.qrPayload(it));
  Book.editItem(S, it.id, { name: "TEA", price: 9, code: "T-1" });
  assert.equal(Book.parseScan(S, label), it, "a renamed, repriced product still answers to its old label");
});

test("one character too many is refused, not drawn wrong", () => {
  assert.throws(() => QR.encode("x".repeat(214)), /too long/);
});
