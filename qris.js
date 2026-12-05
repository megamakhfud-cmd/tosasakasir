'use strict';
/* ===== QRIS toko =====
   Aplikasi menyimpan teks kode QRIS toko (dari bank / dompet digital), lalu menampilkannya di kasir.
   Kode QRIS toko biasanya "statis" (tanpa nominal). Di sini nominal bisa diisi otomatis di HP (tanpa server):
   penanda 01 diganti 12 (dinamis), ditambah tag 54 (nominal), lalu pemeriksa CRC dihitung ulang.
   Uang masuknya TETAP dicek manual oleh pemilik di aplikasi bank / dompet digital. */
function qrisCRC(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) { crc ^= str.charCodeAt(i) << 8; for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
function qrisParse(s) { // daftar [tag, nilai] tingkat atas, atau null kalau rusak
  const out = []; let i = 0;
  while (i < s.length) {
    if (i + 4 > s.length) return null; const tag = s.slice(i, i + 2), len = parseInt(s.slice(i + 2, i + 4), 10);
    if (!/^\d{2}$/.test(tag) || !(len >= 0) || i + 4 + len > s.length) return null;
    out.push([tag, s.slice(i + 4, i + 4 + len)]); i += 4 + len;
  }
  return out;
}
function qrisCheck(raw) { // -> { ok, payload, name, city, statik, msg }
  const s = String(raw || '').trim();
  if (!s.startsWith('000201')) return { ok: false, msg: 'Ini bukan kode QRIS (harus diawali 000201).' };
  const t = qrisParse(s); if (!t) return { ok: false, msg: 'Kode QRIS terpotong atau rusak. Coba scan ulang.' };
  const i63 = s.lastIndexOf('6304'); if (i63 < 0 || s.length !== i63 + 8) return { ok: false, msg: 'Kode QRIS tidak lengkap (penutupnya hilang).' };
  if (qrisCRC(s.slice(0, i63 + 4)) !== s.slice(i63 + 4).toUpperCase()) return { ok: false, msg: 'Kode QRIS tidak lolos pemeriksaan (CRC). Coba scan ulang.' };
  const g = k => (t.find(x => x[0] === k) || [0, ''])[1];
  return { ok: true, payload: s, name: g('59'), city: g('60'), statik: g('01') === '11' };
}
function qrisWithAmount(payload, amount) { // kembalikan kode QRIS dinamis dengan nominal
  const t = qrisParse(payload); if (!t) return payload;
  const amt = String(Math.round(amount)); if (!(Number(amt) > 0)) return payload;
  const map = new Map(t.filter(x => x[0] !== '63')); map.set('01', '12'); map.set('54', amt);
  const body = [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => k + String(v.length).padStart(2, '0') + v).join('') + '6304';
  return body + qrisCRC(body);
}
const qrisReady = () => !!S.meta.qris;
const qrisAuto = () => S.meta.qrisAuto !== false;

/* ---------- Simpan QRIS toko ---------- */
async function qrisSave(raw) {
  const r = qrisCheck(raw); if (!r.ok) { toast(r.msg, 5000); return false; }
  await commit([{ s: 'meta', put: { key: 'qris', value: r.payload } }, { s: 'meta', put: { key: 'qrisName', value: r.name } }]);
  S.meta.qris = r.payload; S.meta.qrisName = r.name; return r;
}
async function qrisFromImage(file) {
  if (!('BarcodeDetector' in window)) { toast('Membaca foto QRIS butuh Chrome di HP Android. Pakai "Scan dengan kamera" atau tempel teks.', 6000); return null; }
  try {
    const bmp = await createImageBitmap(file); const det = new BarcodeDetector({ formats: ['qr_code'] });
    const res = await det.detect(bmp); if (!res.length) { toast('Kode QR tidak terbaca di foto. Coba foto yang lebih jelas dan lurus.', 5000); return null; }
    return res[0].rawValue;
  } catch (e) { toast('Gagal membaca foto: ' + (e.message || e), 5000); return null; }
}
function qrisSetupDialog(onDone) {
  modal(`<h3>QRIS toko</h3>
    <p class="muted">Ambil kode QRIS toko Ibu dari aplikasi bank / dompet digital (menu <b>QRIS</b> atau <b>Terima uang</b>). Aplikasi hanya menyimpannya di HP ini.</p>
    <button class="btn pri full" id="qc">📷 Scan dengan kamera (arahkan ke QRIS)</button>
    <button class="btn ghost full" id="qf" style="margin-top:8px">🖼️ Pilih foto / tangkapan layar QRIS</button>
    <input type="file" id="qi" accept="image/*" hidden>
    <details style="margin-top:8px"><summary>✏️ Tempel teks kode QRIS</summary>
      <textarea id="qt" rows="4" placeholder="00020101021126…" style="width:100%;margin-top:6px"></textarea>
      <button class="btn ghost full" id="qs" style="margin-top:6px">Simpan teks</button></details>
    <button class="btn ghost full" id="qx" style="margin-top:10px">Batal</button>`, {
    sticky: true,
    onMount: (m, close) => {
      const done = async raw => { const r = await qrisSave(raw); if (r) { close(); toast('QRIS ' + (r.name || 'toko') + ' tersimpan ✅', 3500); onDone && onDone(); } };
      $('#qx', m).onclick = close;
      $('#qc', m).onclick = () => openScanner(code => done(code));
      $('#qf', m).onclick = () => $('#qi', m).click();
      $('#qi', m).onchange = async e => { const f = e.target.files[0]; if (!f) return; const raw = await qrisFromImage(f); if (raw) done(raw); };
      $('#qs', m).onclick = () => done($('#qt', m).value);
    },
  });
}

/* ---------- Layar bayar QRIS di kasir ---------- */
function qrisPayDialog(amount, onPaid) {
  if (!qrisReady()) { qrisSetupDialog(() => qrisPayDialog(amount, onPaid)); return; }
  const auto = qrisAuto(); const code = auto ? qrisWithAmount(S.meta.qris, amount) : S.meta.qris;
  let svg = ''; try { svg = qrSvg(code, 270); } catch (e) { toast('Gagal membuat kode QR: ' + e.message, 5000); return; }
  modal(`<div class="paytot"><small>Bayar lewat QRIS${S.meta.qrisName ? ' · ' + esc(S.meta.qrisName) : ''}</small><b>${rp(amount)}</b></div>
    <div style="text-align:center;background:#fff;padding:8px;border-radius:12px">${svg}</div>
    <p class="muted" style="text-align:center">${auto ? 'Nominal sudah terisi. Minta pembeli scan, lalu bayar.' : 'Pembeli scan, lalu ketik nominal <b>' + rp(amount) + '</b> sendiri.'}</p>
    <div class="card" style="font-size:14px">⚠️ Tekan <b>Uang sudah masuk</b> hanya setelah Ibu melihat uang <b>${rp(amount)}</b> masuk di aplikasi bank / dompet digital Ibu. Jangan hanya percaya layar "berhasil" di HP pembeli.</div>
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">✅ Uang sudah masuk</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => { $('#ok', m).disabled = true; try { await onPaid(); close(); } catch (e) { $('#ok', m).disabled = false; toast('Gagal menyimpan: ' + (e.message || e), 6000); } };
    },
  });
}

/* Cara bayar satu penjualan, untuk Excel dan tampilan */
function payLabel(s) {
  const cr = s.credit ? s.credit.amount : 0, q = s.qris || 0, t = s.total - cr - q; const p = [];
  if (t > 0) p.push('Tunai'); if (q > 0) p.push('QRIS'); if (cr > 0) p.push('Kasbon');
  return p.join(' + ') || 'Tunai';
}
