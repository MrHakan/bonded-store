/* QR encoder. Byte mode, error-correction level M, versions 1-10 (max 213 bytes).
   Self-contained: a ship has no internet, so no CDN and no library. */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.QR = make();
})(this, function () {
  "use strict";
  /* GF(256), primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D) */
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

  /* [ecPerBlock, blocks1, dataPerBlock1, blocks2, dataPerBlock2] for level M */
  const SPEC = [
    null,
    [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]
  ];
  const ALIGN = [null, [], [6,18], [6,22], [6,26], [6,30], [6,34], [6,22,38], [6,24,42], [6,26,46], [6,28,50]];
  const dataCw = v => SPEC[v][1] * SPEC[v][2] + SPEC[v][3] * SPEC[v][4];
  const bit = (x, i) => (x >>> i) & 1;

  function rsGen(deg) {
    let g = [1];
    for (let i = 0; i < deg; i++) {
      const n = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) { n[j] ^= g[j]; n[j + 1] ^= mul(g[j], EXP[i]); }
      g = n;
    }
    return g;
  }
  function rsRemainder(data, deg) {
    const g = rsGen(deg), res = new Uint8Array(deg);
    for (const d of data) {
      const factor = d ^ res[0];
      res.copyWithin(0, 1); res[deg - 1] = 0;
      if (factor !== 0) for (let j = 0; j < deg; j++) res[j] ^= mul(g[j + 1], factor);
    }
    return res;
  }

  function utf8(str) {
    const out = [];
    for (const ch of str) {
      let c = ch.codePointAt(0);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | (c >> 6) & 63, 0x80 | c & 63);
      else out.push(0xF0 | c >> 18, 0x80 | (c >> 12) & 63, 0x80 | (c >> 6) & 63, 0x80 | c & 63);
    }
    return out;
  }

  function pickVersion(len) {
    for (let v = 1; v <= 10; v++) {
      const cci = v < 10 ? 8 : 16;
      if (4 + cci + len * 8 <= dataCw(v) * 8) return v;
    }
    throw new Error("QR payload too long (max 213 bytes)");
  }

  function codewords(bytes, ver) {
    const cci = ver < 10 ? 8 : 16, cap = dataCw(ver) * 8, bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push(bit(val, i)); };
    push(4, 4); push(bytes.length, cci);
    for (const b of bytes) push(b, 8);
    push(0, Math.min(4, cap - bits.length));
    push(0, (8 - bits.length % 8) % 8);
    for (let pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) push(pad, 8);
    const cw = new Uint8Array(bits.length / 8);
    bits.forEach((b, i) => { if (b) cw[i >>> 3] |= 0x80 >>> (i & 7); });

    /* split into blocks, append RS ECC, interleave */
    const [ec, n1, d1, n2, d2] = SPEC[ver], blocks = [], eccs = [];
    let off = 0;
    for (let i = 0; i < n1 + n2; i++) {
      const len = i < n1 ? d1 : d2, blk = cw.subarray(off, off + len);
      off += len; blocks.push(blk); eccs.push(rsRemainder(blk, ec));
    }
    const out = [];
    for (let i = 0; i < Math.max(d1, d2); i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
    for (let i = 0; i < ec; i++) for (const e of eccs) out.push(e[i]);
    return out;
  }

  function build(ver, data) {
    const size = ver * 4 + 17;
    const mods = new Uint8Array(size * size), fn = new Uint8Array(size * size);
    const set = (x, y, v) => { mods[y * size + x] = v; fn[y * size + x] = 1; };

    /* finder patterns + separators */
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, (d !== 2 && d <= 3) ? 1 : 0);
      }
    /* timing patterns */
    for (let i = 8; i < size - 8; i++) { const v = i % 2 === 0 ? 1 : 0; set(6, i, v); set(i, 6, v); }
    /* alignment patterns */
    const ap = ALIGN[ver];
    for (const cy of ap) for (const cx of ap) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1 ? 1 : 0);
    }
    /* reserve format + version areas (values written after masking) */
    for (const [x, y] of formatCells(size)) set(x, y, 0);
    set(8, size - 8, 1);
    if (ver >= 7) for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, 0); set(b, a, 0); }

    /* data placement — upward/downward zigzag, two columns at a time */
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
        if (!fn[y * size + x] && i < data.length * 8) { mods[y * size + x] = bit(data[i >>> 3], 7 - (i & 7)); i++; }
      }
    }
    return { size, mods, fn };
  }

  function applyMask(mods, fn, size, m) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (fn[y * size + x]) continue;
      let inv;
      switch (m) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = (x * y) % 2 + (x * y) % 3 === 0; break;
        case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break;
        default: inv = ((x + y) % 2 + (x * y) % 3) % 2 === 0;
      }
      if (inv) mods[y * size + x] ^= 1;
    }
  }

  /* The 30 format-info cells: bit i lives at index i (top-left copy) and i+15
     (the second copy). Used both to reserve the area before data placement and
     to write it after masking — one source of truth, so the two cannot drift. */
  function formatCells(size) {
    const a = [], b = [];
    for (let i = 0; i <= 5; i++) a.push([8, i]);
    a.push([8, 7], [8, 8], [7, 8]);
    for (let i = 9; i < 15; i++) a.push([14 - i, 8]);
    for (let i = 0; i < 8; i++) b.push([size - 1 - i, 8]);
    for (let i = 8; i < 15; i++) b.push([8, size - 15 + i]);
    return a.concat(b);
  }

  function drawFormat(mods, size, mask) {
    const data = 0 << 3 | mask;         /* level M = 0b00 */
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10 | rem) ^ 0x5412) >>> 0;
    const cells = formatCells(size);
    for (let i = 0; i < 30; i++) {
      const [x, y] = cells[i];
      mods[y * size + x] = bit(bits, i % 15);
    }
    mods[(size - 8) * size + 8] = 1;
  }

  function drawVersion(mods, size, ver) {
    if (ver < 7) return;
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    const bits = (ver << 12 | rem) >>> 0;
    for (let i = 0; i < 18; i++) {
      const v = bit(bits, i), a = size - 11 + i % 3, b = Math.floor(i / 3);
      mods[b * size + a] = v; mods[a * size + b] = v;
    }
  }

  /* ISO 18004 mask penalty (N1=3, N2=3, N3=40, N4=10) */
  function addHist(run, h, size) { if (h[0] === 0) run += size; h.pop(); h.unshift(run); }
  function countPatterns(h) {
    const n = h[1], core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
    return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
  }
  function terminate(color, run, h, size) {
    if (color) { addHist(run, h, size); run = 0; }
    addHist(run + size, h, size);
    return countPatterns(h);
  }
  function penalty(mods, size) {
    let res = 0;
    for (let pass = 0; pass < 2; pass++) for (let a = 0; a < size; a++) {
      let color = 0, run = 0; const h = [0, 0, 0, 0, 0, 0, 0];
      for (let b = 0; b < size; b++) {
        const v = pass === 0 ? mods[a * size + b] : mods[b * size + a];
        if (v === color) { run++; if (run === 5) res += 3; else if (run > 5) res++; }
        else { addHist(run, h, size); if (!color) res += countPatterns(h) * 40; color = v; run = 1; }
      }
      res += terminate(color, run, h, size) * 40;
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = mods[y * size + x];
      if (c === mods[y * size + x + 1] && c === mods[(y + 1) * size + x] && c === mods[(y + 1) * size + x + 1]) res += 3;
    }
    let dark = 0; for (let i = 0; i < size * size; i++) dark += mods[i];
    const total = size * size;
    res += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return res;
  }

  /* encode(text[, forceMask]) -> {size, mods, version, mask} ; mods[y*size+x] 1=dark */
  function encode(text, forceMask) {
    const bytes = utf8(String(text));
    const ver = pickVersion(bytes.length);
    const data = codewords(bytes, ver);
    const { size, mods, fn } = build(ver, data);
    let best = -1, bestScore = Infinity, bestMods = null;
    const masks = forceMask == null ? [0, 1, 2, 3, 4, 5, 6, 7] : [forceMask];
    for (const m of masks) {
      const t = mods.slice();
      applyMask(t, fn, size, m); drawFormat(t, size, m); drawVersion(t, size, ver);
      const s = penalty(t, size);
      if (s < bestScore) { bestScore = s; best = m; bestMods = t; }
    }
    return { size, mods: bestMods, version: ver, mask: best };
  }
  return { encode };
});
