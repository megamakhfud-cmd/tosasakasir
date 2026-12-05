'use strict';
/* ===== Keamanan (kunci PIN) dan cadangan ===== */

/* ---------- Cadangan satu ketukan ---------- */
async function backupNow() {
  try {
    const r = await exportBackup({ share: true });
    if (r.cancelled) { toast('Cadangan dibatalkan.', 2500); return r; }
    toast(r.shared ? `Cadangan dikirim ✅ (${r.items} barang, ${r.sales} penjualan). Pastikan tersimpan di WhatsApp/Drive.` : `Cadangan diunduh (${r.items} barang, ${r.sales} penjualan). Simpan file-nya di tempat aman.`, 6000);
    updateChip(); if (TAB === 'lainnya') viewLainnya();
    return r;
  } catch (e) { toast('Gagal mencadangkan: ' + (e.message || e), 6000); }
}
// penjualan yang belum ikut tercadang
const unbackedSales = () => { const l = S.meta.lastBackup || 0; return S.sales.filter(s => s.ts > l).length; };

/* ---------- PIN ---------- */
const PIN = { hiddenAt: 0, locked: false, fails: 0, until: 0 };
async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function pinCheck(pin) { const p = S.meta.pin; return !!p && (await sha256(p.salt + ':' + pin)) === p.hash; }
async function pinSet(pin) { const salt = uid(); await setMeta('pin', { salt, hash: await sha256(salt + ':' + pin), len: pin.length }); }

// layar kunci; selesai (resolve) kalau PIN benar
function showLock() {
  if (PIN.locked || !S.meta.pin) return Promise.resolve();
  PIN.locked = true;
  return new Promise(resolve => {
    const w = document.createElement('div'); w.className = 'lockscr';
    const len = S.meta.pin.len || 4; let cur = '';
    w.innerHTML = `<div class="lockbox"><div class="lockic">🔒</div><h2>${esc(S.meta.storeName || APP_NAME)}</h2><p class="muted" id="lm">Masukkan PIN</p>
      <div class="dots" id="dots"></div>
      <button class="btn sm ghost" id="peek" type="button" style="margin:0 auto 10px;display:block" aria-label="Lihat angka PIN">👁 Lihat angka</button>
      <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-k="${n}">${n}</button>`).join('')}<button data-k="x" aria-label="Hapus">⌫</button><button data-k="0">0</button><button data-k="f" style="font-size:13px">Lupa PIN?</button></div></div>`;
    document.body.appendChild(w);
    let peek = false;
    const dots = () => { $('#dots', w).innerHTML = peek && cur ? `<b style="font-size:28px;letter-spacing:8px;min-height:20px">${cur}</b>` : Array.from({ length: len }, (_, i) => `<i class="${i < cur.length ? 'on' : ''}"></i>`).join(''); };
    $('#peek', w).onclick = () => { peek = !peek; $('#peek', w).textContent = peek ? '🙈 Sembunyikan' : '👁 Lihat angka'; dots(); };
    const msg = (t, bad) => { const m = $('#lm', w); m.textContent = t; m.style.color = bad ? 'var(--red)' : ''; };
    dots();
    const press = async k => {
      if (Date.now() < PIN.until) { msg('Tunggu ' + Math.ceil((PIN.until - Date.now()) / 1000) + ' detik lagi', true); return; }
      if (k === 'x') { cur = cur.slice(0, -1); dots(); return; }
      if (k === 'f') {
        modal(`<h3>Lupa PIN?</h3><p class="muted">PIN tidak bisa dilihat kembali. Jalan keluarnya: <b>hapus data di HP ini</b> (termasuk PIN), lalu <b>pulihkan dari file cadangan</b> di Lainnya. Tanpa file cadangan, data tidak bisa dikembalikan.</p>
          <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn red" id="rst">Hapus data &amp; PIN</button></div>`, {
          onMount: (m, close) => {
            $('#no', m).onclick = close;
            $('#rst', m).onclick = async () => {
              close();
              if (!(await ask('Yakin hapus SEMUA data di HP ini? Tidak bisa dibatalkan kecuali dari file cadangan.', 'Hapus semua', true))) return;
              await wipeAll(); await commit([{ s: 'meta', del: 'pin' }, { s: 'meta', del: 'pinMin' }]); delete S.meta.pin; delete S.meta.pinMin;
              w.remove(); PIN.locked = false; resolve(); render(); toast('Data dan PIN dihapus. Pulihkan dari cadangan di Lainnya.', 6000);
            };
          },
        });
        return;
      }
      if (cur.length >= len) return;
      cur += k; dots();
      if (cur.length === len) {
        if (await pinCheck(cur)) { PIN.fails = 0; w.remove(); PIN.locked = false; resolve(); return; }
        PIN.fails++; cur = ''; dots();
        if (PIN.fails >= 5) { PIN.until = Date.now() + 30000 * (PIN.fails - 4); msg('Salah terlalu sering. Tunggu ' + Math.ceil((PIN.until - Date.now()) / 1000) + ' detik.', true); }
        else msg('PIN salah (' + PIN.fails + ' dari 5)', true);
        navigator.vibrate && navigator.vibrate(120);
      }
    };
    w.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
    w._key = e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('x'); };
    document.addEventListener('keydown', w._key);
    const obs = new MutationObserver(() => { if (!w.isConnected) { document.removeEventListener('keydown', w._key); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  });
}
// kunci otomatis kalau aplikasi ditinggal lebih dari batas waktu
document.addEventListener('visibilitychange', () => {
  if (!S.meta || !S.meta.pin) return;
  if (document.visibilityState === 'hidden') PIN.hiddenAt = Date.now();
  else if (PIN.hiddenAt && Date.now() - PIN.hiddenAt >= (S.meta.pinMin ?? 5) * 60000) showLock();
});

function addEyes(root) { // ikon mata untuk melihat / menyembunyikan isi kolom PIN
  $$('input[type=password]', root).forEach(inp => {
    const wrap = document.createElement('div'); wrap.style.position = 'relative'; inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp);
    inp.style.paddingRight = '56px';
    const b = document.createElement('button'); b.type = 'button'; b.textContent = '👁'; b.setAttribute('aria-label', 'Lihat PIN');
    b.style.cssText = 'position:absolute;right:4px;top:4px;bottom:4px;width:48px;border:0;background:none;font-size:22px';
    b.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.textContent = show ? '🙈' : '👁'; b.setAttribute('aria-label', show ? 'Sembunyikan PIN' : 'Lihat PIN'); };
    wrap.appendChild(b);
  });
}
function pinDialog() { // atur / ubah / matikan PIN
  const has = !!S.meta.pin;
  modal(`<h3>🔒 Kunci PIN</h3>
    <p class="muted">${has ? 'PIN aktif. Aplikasi meminta PIN saat dibuka.' : 'Pasang PIN supaya orang lain yang memegang HP tidak bisa membuka data toko.'}</p>
    ${has ? `<label>PIN saat ini</label><input id="p0" type="password" inputmode="numeric" maxlength="6" autocomplete="off">` : ''}
    <label>${has ? 'PIN baru' : 'PIN (4 sampai 6 angka)'}</label><input id="p1" type="password" inputmode="numeric" maxlength="6" autocomplete="off">
    <label>Ulangi PIN</label><input id="p2" type="password" inputmode="numeric" maxlength="6" autocomplete="off">
    <label>Kunci otomatis setelah aplikasi ditinggal</label><select id="pm">${[[0, 'Langsung'], [1, '1 menit'], [5, '5 menit'], [15, '15 menit'], [60, '1 jam']].map(([v, t]) => `<option value="${v}" ${(S.meta.pinMin ?? 5) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <p class="muted" style="margin-top:8px">Catat PIN di tempat aman. Kalau lupa, data harus dipulihkan dari file cadangan.</p>
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>
    ${has ? '<button class="btn red full" id="off" style="margin-top:8px">Matikan PIN</button>' : ''}`, {
    onMount: (m, close) => {
      addEyes(m);
      $('#no', m).onclick = close;
      const old = async () => { if (!has) return true; if (await pinCheck($('#p0', m).value)) return true; toast('PIN saat ini salah.', 3500); return false; };
      $('#ok', m).onclick = async () => {
        const a = $('#p1', m).value, b = $('#p2', m).value;
        if (!(await old())) return;
        if (a || !has) {
          if (!/^\d{4,6}$/.test(a)) { toast('PIN harus 4 sampai 6 angka.', 3500); return; }
          if (a !== b) { toast('Kedua PIN tidak sama.', 3500); return; }
          await pinSet(a);
        }
        await setMeta('pinMin', +$('#pm', m).value);
        close(); toast('PIN tersimpan ✅', 3000); viewLainnya();
      };
      if (has) $('#off', m).onclick = async () => {
        if (!(await old())) return;
        await commit([{ s: 'meta', del: 'pin' }]); delete S.meta.pin; close(); toast('PIN dimatikan.', 3000); viewLainnya();
      };
    },
  });
}

/* ===== Persetujuan: ubah / hapus / batalkan harus disetujui dulu =====
   Tampil ringkasan apa yang akan terjadi. Kalau PIN toko aktif, pemilik harus mengetik PIN untuk menyetujui
   (jadi kasir tidak bisa membatalkan atau menghapus sendiri). Hasil: true = disetujui, false = ditolak. */
function approve(title, detailHtml, { ok = 'Setujui', danger = false } = {}) {
  return new Promise(res => {
    let done = false, fails = 0; const fin = v => { if (!done) { done = true; res(v); } };
    const needPin = !!S.meta.pin;
    modal(`<h3>🔐 Persetujuan</h3><div class="card"><b>${esc(title)}</b><div style="margin-top:6px;font-size:14px">${detailHtml}</div></div>
      ${needPin ? '<label>PIN pemilik untuk menyetujui</label><input id="ap" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN">' : '<p class="muted">Periksa dulu, lalu tekan Setujui.</p>'}
      <div class="btnrow"><button class="btn ghost" id="no">Tolak</button><button class="btn ${danger ? 'red' : 'pri'}" id="yes">${esc(ok)}</button></div>`, {
      sticky: true, onClose: () => fin(false),
      onMount: (m, close) => {
        addEyes(m);
        $('#no', m).onclick = close;
        $('#yes', m).onclick = async () => {
          if (needPin) {
            if (!(await pinCheck($('#ap', m).value.trim()))) { fails++; toast(fails >= 3 ? 'PIN salah 3 kali. Persetujuan ditolak.' : 'PIN salah.', 3000); if (fails >= 3) close(); return; }
          }
          fin(true); close();
        };
      },
    });
  });
}

/* ===== Cek penyimpanan: untuk mencari tahu kenapa data tidak tersimpan di HP =====
   Menulis dan membaca satu catatan uji, lalu menampilkan hasil dan keterangan penyimpanan HP. */
async function cekPenyimpanan() {
  const out = []; const ok = (t, v) => out.push((v ? '✅ ' : '❌ ') + t);
  ok('Alamat aman (HTTPS)', window.isSecureContext);
  ok('Penyimpanan data (IndexedDB) tersedia', !!window.indexedDB);
  try {
    const key = '_uji'; await commit([{ s: 'meta', put: { key, value: Date.now() } }]);
    const back = (await getAll('meta')).find(m => m.key === key); await commit([{ s: 'meta', del: key }]);
    ok('Tulis dan baca data', !!back);
  } catch (e) { ok('Tulis dan baca data: GAGAL (' + (e && e.message || e) + ')', false); }
  try {
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    if (est) out.push('Ruang: terpakai ' + Math.round((est.usage || 0) / 1048576) + ' MB dari ± ' + Math.round((est.quota || 0) / 1048576) + ' MB');
    if (navigator.storage && navigator.storage.persisted) out.push('Disimpan permanen: ' + ((await navigator.storage.persisted()) ? 'ya' : 'belum (HP bisa menghapus saat ruang penuh)'));
  } catch (e) { /* abaikan */ }
  out.push('Barang tersimpan: ' + S.items.size + ' · Versi: ' + (typeof VERSION_LABEL !== 'undefined' ? VERSION_LABEL : '-'));
  out.push('Mode: ' + (matchMedia('(display-mode: standalone)').matches ? 'aplikasi (ikon)' : 'browser'));
  out.push('Peramban: ' + navigator.userAgent.slice(0, 120));
  modal(`<h3>🔧 Hasil cek penyimpanan</h3><div class="card" style="font-size:14px;white-space:pre-wrap">${esc(out.join('\n'))}</div>
    <p class="muted">Kalau ada tanda ❌, foto layar ini dan kirim ke saya.</p><button class="btn pri full" id="x">Tutup</button>`, { onMount: (m, close) => { $('#x', m).onclick = close; } });
}
