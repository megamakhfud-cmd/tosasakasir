'use strict';
/* ===== Pembuat kode QR (jalan di HP, tanpa internet) =====
   Mode byte, tingkat koreksi M, versi 1-15 (cukup untuk kode QRIS sampai ±400 karakter).
   qrMatrix(teks) -> larik 2 dimensi true/false.  qrSvg(teks) -> teks SVG siap tampil. */
const QR_ECC = { // versi: [kode koreksi per blok, blok grup1, data/blok grup1, blok grup2, data/blok grup2]
  1: [10, 1, 16, 0, 0], 2: [16, 1, 28, 0, 0], 3: [26, 1, 44, 0, 0], 4: [18, 2, 32, 0, 0], 5: [24, 2, 43, 0, 0], 6: [16, 4, 27, 0, 0], 7: [18, 4, 31, 0, 0],
  8: [22, 2, 38, 2, 39], 9: [22, 3, 36, 2, 37], 10: [26, 4, 43, 1, 44], 11: [30, 1, 50, 4, 51], 12: [22, 6, 36, 2, 37], 13: [22, 8, 37, 1, 38], 14: [24, 4, 40, 5, 41], 15: [24, 5, 41, 5, 42],
};
const QR_ALIGN = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50], 11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62], 14: [6, 26, 46, 66], 15: [6, 26, 48, 70] };

const QR_EXP = new Array(512), QR_LOG = new Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { QR_EXP[i] = x; QR_LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255]; })();
const qrMul = (a, b) => (a && b ? QR_EXP[QR_LOG[a] + QR_LOG[b]] : 0);
function qrRS(data, n) { // sisa pembagian polinomial = kode koreksi
  let g = [1];
  for (let i = 0; i < n; i++) { const ng = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= qrMul(g[j], QR_EXP[i]); } g = ng; }
  const r = new Array(n).fill(0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); if (f) for (let i = 0; i < n; i++) r[i] ^= qrMul(g[i + 1], f); }
  return r;
}
function qrBytes(text) { return [...new TextEncoder().encode(text)]; }

function qrBuild(bytes) {
  let ver = 0, cap = 0;
  for (let v = 1; v <= 15; v++) { const e = QR_ECC[v]; const d = e[1] * e[2] + e[3] * e[4]; const need = 4 + (v < 10 ? 8 : 16) + bytes.length * 8; if (need <= d * 8) { ver = v; cap = d; break; } }
  if (!ver) throw new Error('Teks terlalu panjang untuk kode QR.');
  const bits = []; const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; data.push(b); }
  for (let p = 0; data.length < cap; p++) data.push(p % 2 ? 0x11 : 0xec);
  // bagi ke blok, hitung koreksi, lalu selang-seling
  const [ec, n1, d1, n2, d2] = QR_ECC[ver]; const blocks = []; let pos = 0;
  for (let i = 0; i < n1 + n2; i++) { const len = i < n1 ? d1 : d2; const dd = data.slice(pos, pos + len); pos += len; blocks.push({ d: dd, e: qrRS(dd, ec) }); }
  const out = []; const maxD = Math.max(d1, d2);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.e[i]);
  return { ver, words: out };
}

function qrMatrixFrom(ver, words) {
  const N = 17 + ver * 4; const M = Array.from({ length: N }, () => new Array(N).fill(false)); const F = Array.from({ length: N }, () => new Array(N).fill(false));
  const setF = (r, c, v) => { if (r >= 0 && r < N && c >= 0 && c < N) { M[r][c] = v; F[r][c] = true; } };
  const finder = (r, c) => { for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) { const on = i >= 0 && i <= 6 && j >= 0 && j <= 6 && (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4)); setF(r + i, c + j, on); } };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
  const al = QR_ALIGN[ver] || [];
  for (const r of al) for (const c of al) {
    if ((r === 6 && c === 6) || (r === 6 && c === al[al.length - 1]) || (r === al[al.length - 1] && c === 6)) continue;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) setF(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1);
  }
  setF(N - 8, 8, true); // modul gelap tetap
  const reserve = [];
  for (let i = 0; i < 9; i++) { reserve.push([8, i], [i, 8]); } for (let i = 0; i < 8; i++) { reserve.push([8, N - 1 - i], [N - 1 - i, 8]); }
  if (ver >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { reserve.push([i, N - 11 + j], [N - 11 + j, i]); }
  for (const [r, c] of reserve) if (!F[r][c]) { F[r][c] = true; M[r][c] = false; }
  // letakkan data zig-zag
  const bitsArr = []; for (const w of words) for (let i = 7; i >= 0; i--) bitsArr.push((w >>> i) & 1);
  let k = 0, up = true;
  for (let c = N - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let t = 0; t < N; t++) { const r = up ? N - 1 - t : t; for (let d = 0; d < 2; d++) { const cc = c - d; if (!F[r][cc]) { M[r][cc] = k < bitsArr.length ? bitsArr[k] === 1 : false; k++; } } }
    up = !up;
  }
  return { M, F, N };
}
const QR_MASKS = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
function qrFormat(mask) { // tingkat M = 00
  let d = (0 << 3) | mask, r = d << 10; for (let i = 14; i >= 10; i--) if ((r >>> i) & 1) r ^= 0x537 << (i - 10);
  return ((d << 10) | r) ^ 0x5412;
}
function qrVersionBits(ver) { let r = ver << 12; for (let i = 17; i >= 12; i--) if ((r >>> i) & 1) r ^= 0x1f25 << (i - 12); return (ver << 12) | r; }
function qrApply(base, ver, mask) {
  const { N } = base; const M = base.M.map(r => r.slice());
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!base.F[r][c] && QR_MASKS[mask](r, c)) M[r][c] = !M[r][c];
  const f = qrFormat(mask); const bit = i => ((f >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) M[i][8] = bit(i); M[7][8] = bit(6); M[8][8] = bit(7); M[8][7] = bit(8); for (let i = 9; i < 15; i++) M[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) M[8][N - 1 - i] = bit(i); for (let i = 8; i < 15; i++) M[N - 15 + i][8] = bit(i);
  M[N - 8][8] = true;
  if (ver >= 7) { const v = qrVersionBits(ver); for (let i = 0; i < 18; i++) { const b = ((v >>> i) & 1) === 1; const a = Math.floor(i / 3), c = i % 3; M[a][N - 11 + c] = b; M[N - 11 + c][a] = b; } }
  return M;
}
function qrPenalty(M) {
  const N = M.length; let p = 0;
  for (let r = 0; r < N; r++) for (const line of [M[r], M.map(x => x[r])]) { // aturan 1 dan 3
    let run = 1; for (let i = 1; i < N; i++) { if (line[i] === line[i - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; }
    for (let i = 0; i + 10 < N; i++) { const s = line.slice(i, i + 11).map(x => (x ? 1 : 0)).join(''); if (s === '10111010000' || s === '00001011101') p += 40; }
  }
  for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) if (M[r][c] === M[r][c + 1] && M[r][c] === M[r + 1][c] && M[r][c] === M[r + 1][c + 1]) p += 3;
  let dark = 0; for (const row of M) for (const v of row) if (v) dark++;
  p += Math.floor(Math.abs(dark * 20 - N * N * 10) / (N * N)) * 10; return p;
}
function qrMatrix(text) {
  const { ver, words } = qrBuild(qrBytes(text)); const base = qrMatrixFrom(ver, words);
  let best = null, bp = Infinity; for (let m = 0; m < 8; m++) { const M = qrApply(base, ver, m); const p = qrPenalty(M); if (p < bp) { bp = p; best = M; } }
  return best;
}
function qrSvg(text, px = 280) {
  const M = qrMatrix(text), N = M.length, q = 4, T = N + q * 2; let d = '';
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (M[r][c]) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${T} ${T}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="Kode QR"><rect width="${T}" height="${T}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
