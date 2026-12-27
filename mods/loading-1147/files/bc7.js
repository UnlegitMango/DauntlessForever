// Dauntless 1.14.7 loading screen maker. Copyright (C) 2026 Addison2k and contributors. Licence: AGPL-3.0-only.
// ---- BC7 and mips: the same code as the launcher (src/main/menuart.js)
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
function encodeBlock(px, out, o) { // px: 16 RGBA (64 bytes)
  // principal axis of the block's colours
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < 16; i++) { mr += px[i * 4]; mg += px[i * 4 + 1]; mb += px[i * 4 + 2]; }
  mr /= 16; mg /= 16; mb /= 16;
  let crr = 0, cgg = 0, cbb = 0, crg = 0, crb = 0, cgb = 0;
  for (let i = 0; i < 16; i++) {
    const r = px[i * 4] - mr, g = px[i * 4 + 1] - mg, b = px[i * 4 + 2] - mb;
    crr += r * r; cgg += g * g; cbb += b * b; crg += r * g; crb += r * b; cgb += g * b;
  }
  let ax = 1, ay = 1, az = 1;
  for (let k = 0; k < 6; k++) {
    const nx = crr * ax + crg * ay + crb * az, ny = crg * ax + cgg * ay + cgb * az, nz = crb * ax + cgb * ay + cbb * az;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz); if (l < 1e-9) break;
    ax = nx / l; ay = ny / l; az = nz / l;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 16; i++) {
    const t = (px[i * 4] - mr) * ax + (px[i * 4 + 1] - mg) * ay + (px[i * 4 + 2] - mb) * az;
    if (t < lo) lo = t; if (t > hi) hi = t;
  }
  const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
  const e0f = [clamp(mr + ax * lo), clamp(mg + ay * lo), clamp(mb + az * lo)];
  const e1f = [clamp(mr + ax * hi), clamp(mg + ay * hi), clamp(mb + az * hi)];
  let best = null;
  for (let p0 = 0; p0 < 2; p0++) for (let p1 = 0; p1 < 2; p1++) {
    const q = (v, p) => { let c = Math.round((v - p) / 2); return c < 0 ? 0 : c > 127 ? 127 : c; };
    const c0 = e0f.map(v => q(v, p0)), c1 = e1f.map(v => q(v, p1));
    const E0 = c0.map(c => (c << 1) | p0), E1 = c1.map(c => (c << 1) | p1);
    const pal = W4.map(w => [0, 1, 2].map(ch => ((64 - w) * E0[ch] + w * E1[ch] + 32) >> 6));
    const idx = new Array(16); let err = 0;
    for (let i = 0; i < 16; i++) {
      let bi = 0, be = Infinity;
      for (let j = 0; j < 16; j++) {
        const dr = px[i * 4] - pal[j][0], dg = px[i * 4 + 1] - pal[j][1], db = px[i * 4 + 2] - pal[j][2];
        const d = dr * dr + dg * dg + db * db; if (d < be) { be = d; bi = j; }
      }
      idx[i] = bi; err += be;
    }
    if (!best || err < best.err) best = { err, c0, c1, p0, p1, idx };
  }
  let { c0, c1, p0, p1, idx } = best;
  if (idx[0] >= 8) { [c0, c1] = [c1, c0]; [p0, p1] = [p1, p0]; idx = idx.map(v => 15 - v); } // anchor index must fit in 3 bits
  // pack 128 bits, LSB first
  const bits = []; const put = (v, n) => { for (let i = 0; i < n; i++) bits.push((v >> i) & 1); };
  put(1 << 6, 7);
  for (let ch = 0; ch < 3; ch++) { put(c0[ch], 7); put(c1[ch], 7); }
  put(127, 7); put(127, 7); // alpha 254 or 255 (the p-bit is shared with the colour); the picture is opaque
  put(p0, 1); put(p1, 1);
  put(idx[0], 3); for (let i = 1; i < 16; i++) put(idx[i], 4);
  for (let b = 0; b < 16; b++) { let v = 0; for (let k = 0; k < 8; k++) v |= bits[b * 8 + k] << k; out[o + b] = v; }
}
function encodeBC7(rgba, w, h) {
  const bw = Math.max(1, Math.ceil(w / 4)), bh = Math.max(1, Math.ceil(h / 4));
  const out = new Uint8Array(bw * bh * 16); const px = new Uint8Array(64);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const sx = Math.min(w - 1, bx * 4 + x), sy = Math.min(h - 1, by * 4 + y), s = (sy * w + sx) * 4, d = (y * 4 + x) * 4;
      px[d] = rgba[s]; px[d + 1] = rgba[s + 1]; px[d + 2] = rgba[s + 2]; px[d + 3] = 255;
    }
    encodeBlock(px, out, (by * bw + bx) * 16);
  }
  return out;
}
function halve(rgba, w, h) {
  const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < 4; c++) {
    const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1), y0 = Math.min(h - 1, y * 2), y1 = Math.min(h - 1, y * 2 + 1);
    out[(y * nw + x) * 4 + c] = (rgba[(y0 * w + x0) * 4 + c] + rgba[(y0 * w + x1) * 4 + c] + rgba[(y1 * w + x0) * 4 + c] + rgba[(y1 * w + x1) * 4 + c] + 2) >> 2;
  }
  return { rgba: out, w: nw, h: nh };
}
