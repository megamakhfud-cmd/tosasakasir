'use strict';
/* ===== Uji coba 14 hari sejak penjualan pertama, lalu kode aktivasi =====
   Kode aktivasi = tanda tangan ECDSA atas kode perangkat. Di sini hanya ada kunci PUBLIK (untuk memeriksa);
   kunci pembuat kode disimpan penjual di luar aplikasi dan tidak pernah ikut diunggah.
   Setelah masa coba habis hanya penjualan baru yang terkunci; data tetap bisa dilihat, diunduh, dicadangkan.
   Status disimpan di database dan localStorage, tidak ikut file cadangan, tidak ikut "Hapus semua data". */
const TRIAL_DAYS = 14;
const SELLER_WA = '085835171455'; // nomor WhatsApp penjual (boleh kosong: pembeli memilih kontaknya sendiri)
const LIC_PUB = { kty: 'EC', crv: 'P-256', x: 'pOC-0v7KkdOr6aQPISg37x_yceuKd_8KcHmgb5aXKzs', y: 'mtSanlYgqy1zBqOKuVpU_ItlMxrZU9l5VvwKHQh_bUk' };
const LIC_KEYS = ['licDev', 'licStart', 'licCode', 'licSeen'];
const LIC = { dev: '', start: 0, code: '', seen: 0, ok: false };

const licLocal = () => { try { return JSON.parse(localStorage.getItem('tk_lic') || '{}'); } catch (e) { return {}; } };
async function licStore() {
  try { localStorage.setItem('tk_lic', JSON.stringify({ dev: LIC.dev, start: LIC.start, code: LIC.code, seen: LIC.seen })); } catch (e) { }
  await commit([['licDev', LIC.dev], ['licStart', LIC.start], ['licCode', LIC.code], ['licSeen', LIC.seen]].map(([key, value]) => ({ s: 'meta', put: { key, value } })));
}
function licNewDev() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa I, O, 0, 1 supaya tidak salah baca
  const c = [...crypto.getRandomValues(new Uint8Array(8))].map(b => A[b % 32]).join('');
  return c.slice(0, 4) + '-' + c.slice(4);
}
const licExtract = text => { const m = String(text || '').replace(/\s+/g, '').match(/TK1\.([A-Za-z0-9_-]{86})/); return m ? m[1] : ''; };
async function licVerify(code, dev, pub = LIC_PUB) {
  try {
    const sig = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('jwk', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, new TextEncoder().encode('TOSASA1|' + dev));
  } catch (e) { return false; }
}
async function licInit() {
  const l = licLocal(), m = S.meta;
  LIC.dev = m.licDev || l.dev || licNewDev();
  const starts = [m.licStart, l.start].filter(x => x > 0);
  LIC.start = starts.length ? Math.min(...starts) : 0;
  LIC.code = m.licCode || l.code || '';
  LIC.seen = Math.max(m.licSeen || 0, l.seen || 0, Date.now()); // memundurkan tanggal HP tidak menambah masa coba
  LIC.ok = !!LIC.code && await licVerify(LIC.code, LIC.dev);
  if (!LIC.start && S.sales.length) LIC.start = LIC.seen; // sudah berjualan sebelum fitur ini ada: dihitung mulai sekarang
  await licStore();
}
function licLeft() { // sisa hari uji coba; null = belum mulai
  if (!LIC.start) return null;
  const day = t => new Date(dstr(new Date(t)) + 'T00:00:00').getTime();
  return Math.max(0, TRIAL_DAYS - Math.round((day(Math.max(Date.now(), LIC.seen)) - day(LIC.start)) / 864e5));
}
const licExpired = () => !LIC.ok && licLeft() === 0;
async function licOnSale() { // dipanggil setelah penjualan tersimpan
  LIC.seen = Math.max(LIC.seen, Date.now()); if (!LIC.start) LIC.start = LIC.seen;
  await licStore();
}
async function licActivate(text) {
  const code = licExtract(text);
  if (!code || !(await licVerify(code, LIC.dev))) return false;
  LIC.code = code; LIC.ok = true; await licStore(); return true;
}
function licStatusText() {
  if (LIC.ok) return '✅ Aplikasi sudah aktif di perangkat ini.';
  const left = licLeft();
  if (left === null) return `Uji coba gratis ${TRIAL_DAYS} hari, mulai dihitung sejak penjualan pertama.`;
  return left ? `Masa uji coba: sisa <b>${left} hari</b>.` : '<b>Masa uji coba sudah habis.</b> Penjualan baru terkunci. Data Anda tetap bisa dilihat, diunduh, dan dicadangkan.';
}
const licRequestText = () => `Halo, saya mau mengaktifkan Tosasa Kasir.\nKode perangkat: ${LIC.dev}\nNama toko: ${S.meta.storeName || '-'}`;
function licDialog() {
  modal(`<h3>Aktivasi aplikasi</h3><p class="muted">${licStatusText()}</p>
    <div class="card" style="text-align:center">Kode perangkat Anda<br><b style="font-size:26px;letter-spacing:2px">${esc(LIC.dev)}</b></div>
    ${LIC.ok ? '' : `<p class="muted">1. Kirim kode perangkat ke penjual.<br>2. Setelah membayar, Anda menerima kode aktivasi.<br>3. Tempel di bawah, lalu tekan Aktifkan.</p>
    <button class="btn ghost full" id="licwa">💬 Kirim kode perangkat lewat WhatsApp</button>
    <label>Kode aktivasi (boleh tempel seluruh pesannya)</label><textarea id="licin" rows="4" autocomplete="off"></textarea>`}
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Tutup</button>${LIC.ok ? '' : '<button class="btn pri" id="ok">Aktifkan</button>'}</div>`, {
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      if (LIC.ok) return;
      $('#licwa', m).onclick = () => waDialog('Minta kode aktivasi', licRequestText(), SELLER_WA);
      $('#ok', m).onclick = async () => {
        if (!(await licActivate($('#licin', m).value))) { toast('Kode tidak cocok untuk perangkat ini. Salin seluruh pesan kodenya.', 5000); return; }
        close(); toast('Aplikasi aktif ✅ Terima kasih.', 4000); render();
      };
    },
  });
}
