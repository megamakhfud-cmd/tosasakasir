'use strict';
/* ===== Barcode buatan sendiri untuk barang tanpa barcode =====
   Kode dalam toko: EAN-13 berawalan 29 (rentang kode internal, tidak dipakai produk pabrik).
   Bisa discan kamera/scanner seperti barcode biasa, dan dicetak sebagai label tempel. */
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function eanCheck(d12) { let s = 0; for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 ? 3 : 1); return String((10 - (s % 10)) % 10); }
const eanValid = c => /^\d{13}$/.test(c) && eanCheck(c.slice(0, 12)) === c[12];
function nextInternalCode() { // kode berikutnya yang belum dipakai: 29 + nomor urut 10 digit + angka pemeriksa
  let n = 1; for (const it of S.items.values()) for (const c of [it.barcode, it.bcM, it.bcB]) if (c && /^29\d{11}$/.test(c)) n = Math.max(n, Number(c.slice(2, 12)) + 1);
  for (; ; n++) { const d12 = '29' + String(n).padStart(10, '0'); const c = d12 + eanCheck(d12); if (!S.bc.has(c)) return c; }
}
function eanModules(code) { // deretan 95 modul (1 = garis hitam)
  const par = EAN_P[Number(code[0])]; let m = '101';
  for (let i = 0; i < 6; i++) m += (par[i] === 'L' ? EAN_L : EAN_G)[Number(code[i + 1])];
  m += '01010'; for (let i = 7; i < 13; i++) m += EAN_R[Number(code[i])]; return m + '101';
}
function eanSvg(code, w = 220) {
  const m = eanModules(code), q = 9, T = 95 + q * 2, H = 60; let bars = '';
  for (let i = 0; i < 95; i++) if (m[i] === '1') bars += `<rect x="${q + i}" y="0" width="1" height="${(i < 3 || (i >= 45 && i < 50) || i >= 92) ? H : H - 6}"/>`;
  const t = (x, s) => `<text x="${x}" y="${H + 8}" font-size="8" font-family="monospace" text-anchor="middle">${s}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${T} ${H + 11}" width="${w}" role="img" aria-label="Barcode ${code}" shape-rendering="crispEdges"><rect width="${T}" height="${H + 11}" fill="#fff"/><g fill="#000">${bars}</g><g fill="#000" shape-rendering="auto">${t(q - 4, code[0])}${t(q + 3 + 21, code.slice(1, 7))}${t(q + 50 + 21, code.slice(7))}</g></svg>`;
}

/* ---------- Label untuk dicetak dan ditempel ---------- */
function labelDialog(it) {
  const code = it.barcode; if (!eanValid(code || '')) { toast('Label hanya untuk barcode 13 digit buatan aplikasi. Pakai tombol "Buatkan barcode otomatis".', 5000); return; }
  const price = unitsOf(it)[0].price;
  const draw = n => Array.from({ length: n }, () => `<div class="lb"><b>${esc(it.name)}</b><div>${rp(price)}</div>${eanSvg(code, 150)}</div>`).join('');
  modal(`<h3>🖨️ Label barcode</h3><p class="muted">Cetak lalu gunting dan tempel di barang atau rak. Scan seperti barcode biasa.</p>
    <label>Jumlah label</label><input id="n" type="number" inputmode="numeric" min="1" max="60" value="12">
    <div class="labels" id="lbs">${draw(12)}</div>
    <div class="btnrow noprint" style="margin-top:12px"><button class="btn ghost" id="x">Tutup</button><button class="btn pri" id="p">🖨️ Cetak</button></div>`, {
    onMount: (m, close) => {
      $('#x', m).onclick = close;
      $('#n', m).oninput = () => { $('#lbs', m).innerHTML = draw(Math.min(60, Math.max(1, Math.round(num($('#n', m).value)) || 1))); };
      $('#p', m).onclick = () => { document.body.classList.add('plabel'); const done = () => { document.body.classList.remove('plabel'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done); window.print(); setTimeout(done, 4000); };
    },
  });
}
