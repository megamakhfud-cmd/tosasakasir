'use strict';
/* ===== Tampilan aplikasi ===== */

/* ---------- Alat kecil ---------- */
let toastT;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}
const MODALS = []; // jendela yang sedang terbuka, untuk tombol Kembali HP
function modal(html, o = {}) {
  const w = document.createElement('div'); w.className = 'overlay';
  w.innerHTML = `<div class="sheet">${html}</div>`;
  $('#modalRoot').appendChild(w);
  const close = () => { if (!w.isConnected) return; w.remove(); const i = MODALS.indexOf(close); if (i >= 0) MODALS.splice(i, 1); o.onClose && o.onClose(); };
  MODALS.push(close);
  w.addEventListener('mousedown', e => { if (e.target === w && !o.sticky) close(); });
  o.onMount && o.onMount(w.firstElementChild, close);
  return close;
}
function ask(msg, ok = 'Ya', danger = false) {
  return new Promise(res => {
    let done = false; const fin = v => { if (!done) { done = true; res(v); } };
    modal(`<h3>${esc(msg)}</h3><div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn ${danger ? 'red' : 'pri'}" id="yes">${esc(ok)}</button></div>`, {
      onClose: () => fin(false),
      onMount: (m, close) => { $('#no', m).onclick = close; $('#yes', m).onclick = () => { fin(true); close(); }; },
    });
  });
}
let audioCtx = null, lastBeep = 0;
function beep() {
  try {
    if (Date.now() - lastBeep < 400) return; lastBeep = Date.now();
    const a = audioCtx || (audioCtx = new (window.AudioContext || window.webkitAudioContext)()); if (a.state === 'suspended') a.resume(); const o = a.createOscillator(); const g = a.createGain();
    o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = 0.08; o.start(); o.stop(a.currentTime + 0.1);
  } catch (e) { /* tidak apa-apa */ }
}
const isFine = () => window.matchMedia && matchMedia('(pointer:fine)').matches;
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };

/* ---------- Scan barcode lewat kamera ---------- */
async function openScanner(onCode, { continuous = false } = {}) {
  if (!('BarcodeDetector' in window)) {
    toast('Scan kamera butuh Chrome di HP Android. Bisa juga ketik nomor atau pakai scanner Bluetooth.', 5000); return;
  }
  let stream = null, timer = null, busy = false, last = '', lastT = 0, det;
  try {
    const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
    const sup = BarcodeDetector.getSupportedFormats ? await BarcodeDetector.getSupportedFormats() : want;
    det = new BarcodeDetector({ formats: want.filter(f => sup.includes(f)) });
  } catch (e) { det = new BarcodeDetector(); }
  const stop = () => { clearInterval(timer); if (stream) stream.getTracks().forEach(t => t.stop()); };
  modal(`<h3>Arahkan kamera ke barcode</h3><video id="vid" playsinline muted autoplay></video>
    <p class="muted" id="scanMsg">${continuous ? 'Kamera tetap menyala. Tekan Selesai kalau sudah.' : 'Otomatis tertutup setelah terbaca.'}</p>
    <div class="btnrow"><button class="btn pri" id="done">Selesai</button></div>`, {
    onClose: stop,
    onMount: async (m, close) => {
      $('#done', m).onclick = close;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!m.isConnected) { stop(); return; }
        const v = $('#vid', m); v.srcObject = stream; await v.play().catch(() => { });
        timer = setInterval(async () => {
          if (busy || v.readyState < 2) return; busy = true;
          try {
            const r = await det.detect(v);
            if (r.length) {
              const code = r[0].rawValue; const now = Date.now();
              if (code !== last || now - lastT > 2000) {
                last = code; lastT = now; beep(); onCode(code);
                if (!continuous) close();
              }
            }
          } catch (e) { /* abaikan */ }
          busy = false;
        }, 300);
      } catch (e) {
        close(); toast('Kamera tidak bisa dibuka. Izinkan akses kamera untuk halaman ini.', 5000);
      }
    },
  });
}

/* ---------- Navigasi ---------- */
let TAB = 'beranda';
function go(tab) { TAB = tab; render(); window.scrollTo(0, 0); }
function render() {
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === TAB));
  $('#gear').classList.toggle('on', TAB === 'lainnya');
  $('#back').hidden = TAB === 'beranda';
  ({ beranda: viewBeranda, jual: viewJual, masuk: viewMasuk, stok: viewStok, barang: viewBarang, lainnya: viewLainnya, laporan: viewLaporan, tren: viewTren, opname: viewOpname, kasbon: viewKasbon, retur: viewRetur, hutang: viewHutang, pilih: viewPilih, biaya: viewBiaya, rugi: viewRugi, titip: viewTitip })[TAB]();
  updateChip();
}
function updateChip() {
  const c = $('#chip'); const on = navigator.onLine;
  c.className = 'chip' + (on ? '' : ' off');
  c.textContent = on ? '● Online' : '○ Offline · tetap bisa jualan';
  const b = $('#banner'); const last = S.meta.lastBackup;
  const hasData = S.items.size > 0 && (S.sales.length > 0 || S.evBy.size > 0);
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  const baru = unbackedSales();
  if (hasData && (days === null || days >= 7 || (days >= 1 && baru > 0))) {
    b.hidden = false;
    b.textContent = days === null ? '⚠️ Data belum pernah dicadangkan. Ketuk di sini untuk mencadangkan sekarang.' : `⚠️ ${baru ? baru + ' penjualan belum dicadangkan' : 'Terakhir dicadangkan ' + days + ' hari lalu'}. Ketuk di sini untuk mencadangkan sekarang.`;
  } else b.hidden = true;
}

/* ---------- Pencarian bersama (Jual & Masuk) ---------- */
function suggHTML(list, q, withNew) {
  let h = list.map(it => {
    const u = unitsOf(it)[0];
    return `<button class="sg" data-id="${it.id}"><span>${esc(it.name)}<small>${esc(it.barcode || 'tanpa barcode')} · ${esc(fmtQty(it, itemState(it).qty))}</small></span><b>${rp(u.price)}</b></button>`;
  }).join('');
  if (withNew && q) h += `<button class="sg new" data-new="1">➕ Barang baru: "${esc(q)}"</button>`;
  else if (!withNew && !list.length && q) h = `<div class="empty" style="padding:10px 4px">Belum ada produk "${esc(q)}".<br>Input dulu di menu <b>Produk</b>.</div>`;
  return h;
}
function bindSearch(root, { onPick, onScan, onNew }) {
  const q = $('#q', root), sg = $('#sugg', root);
  const showList = () => {
    const val = q.value.trim();
    if (!val) { sg.innerHTML = ''; return; }
    sg.innerHTML = suggHTML(search(val), val, !!onNew);
  };
  q.addEventListener('input', debounce(showList, 80));
  q.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const val = q.value.trim(); if (!val) return;
    const hit = S.bc.get(val);
    if (hit) { q.value = ''; sg.innerHTML = ''; onScan(hit); return; }
    const l = search(val);
    if (l.length === 1) { q.value = ''; sg.innerHTML = ''; onPick(l[0]); }
    else if (!l.length && onNew) onNew(val);
  });
  sg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.new) { onNew(q.value.trim()); return; }
    const it = S.items.get(b.dataset.id); if (!it) return;
    q.value = ''; sg.innerHTML = ''; onPick(it);
  });
  const sb = $('#scan', root);
  if (sb) sb.onclick = () => openScanner(code => {
    const hit = S.bc.get(code);
    if (hit) onScan(hit);
    else if (onNew) { toast('Barcode ' + code + ' belum ada. Buat barang baru.'); onNew(code, true); }
    else toast('Barcode ' + code + ' belum terdaftar. Input dulu di menu Produk.', 4500);
  }, { continuous: TAB === 'jual' || TAB === 'masuk' || (TAB === 'opname' && OP.mode === 'plus') });
  if (isFine()) q.focus();
}

/* ======================= BERANDA ======================= */
function viewBeranda() {
  const td = salesToday(); const omzet = td.reduce((s, x) => s + x.total, 0);
  const laba = td.reduce((s, x) => s + x.lines.reduce((a, l) => a + (l.price - l.cost) * l.qty, 0), 0);
  const sts = S.list.map(x => itemState(x.it));
  const habis = sts.filter(s => s.out).length, low = sts.filter(s => s.low).length;
  const ed = sts.filter(s => s.days !== null && s.days <= 30).length;
  const alerts = [
    !LIC.ok && licLeft() !== null && licLeft() <= 3 ? ['lisensi', 'red', '🔑', licLeft() ? 'Masa uji coba tinggal ' + licLeft() + ' hari' : 'Masa uji coba habis. Ketuk untuk mengaktifkan'] : null,
    ed ? ['exp30', 'red', '⏰', `${ed} barang kedaluwarsa ≤30 hari`] : null,
    low ? ['menipis', 'amb', '📉', `${low} barang hampir habis`] : null,
    habis ? ['habis', 'red', '🚫', `${habis} barang habis`] : null,
    hutangSoon().length ? ['hutang', 'red', '🔔', hutangSoon().length + ' tagihan supplier jatuh tempo ≤3 hari (' + rp(hutangSoon().reduce((s, p) => s + sisaOf(p), 0)) + ')'] : null,
    kasbonLate() ? ['kasbon', 'amb', '📒', `${kasbonLate()} pelanggan kasbon lewat 30 hari`] : null,
    (() => { const a = periodAge(); return a && a.days >= 60 ? ['tutup', 'amb', '🗓️', `Sudah ${a.days} hari sejak ${a.fromClose ? 'tutup periode terakhir' : 'penjualan pertama'}. Waktunya tutup periode`] : null; })(),
  ].filter(Boolean);
  const recent = S.sales.filter(s => !s.void).slice(0, 4);
  $('#view').innerHTML = `
    <div class="hero"><span>Penjualan hari ini</span><b>${rp(omzet)}</b>
      <div class="hero2"><div><small>Transaksi</small><b>${td.length}</b></div><div><small>Untung kotor</small><b>${rp(laba)}</b></div><div><small>Jenis barang</small><b>${S.items.size.toLocaleString('id-ID')}</b></div></div></div>
    ${!LIC.ok && licLeft() > 3 ? '<p class="muted">🔑 ' + licStatusText() + '</p>' : ''}
    <div class="tiles">
      <button class="tl main" data-go="jual"><span>🛒</span>Transaksi</button>
      <button class="tl" data-go="masuk"><span>📦</span>Pembelian</button>
      <button class="tl" data-go="stok"><span>📊</span>Cek Stok</button>
      <button class="tl" data-go="barang"><span>🏷️</span>Produk</button>
      <button class="tl" data-go="laporan"><span>📄</span>Laporan & Cetak</button>
      <button class="tl" data-go="tren"><span>📈</span>Tren Penjualan</button>
      <button class="tl" data-go="kasbon"><span>📒</span>Kasbon${totalPiutang() > 0 ? ' <small>' + rp(totalPiutang()) + '</small>' : ''}</button>
      <button class="tl" data-go="retur"><span>↩️</span>Return Barang</button>
      <button class="tl" data-go="hutang"><span>🔔</span>Hutang Supplier${hutangTotal() > 0 ? ' <small>' + rp(hutangTotal()) + '</small>' : ''}</button>
      <button class="tl" data-go="biaya"><span>💸</span>Pengeluaran</button>
      <button class="tl" data-go="rugi"><span>🗑️</span>Rusak & Hilang</button>
      <button class="tl" data-go="titip"><span>🤝</span>Titipan${consOwedTotal() > 0 ? ' <small>' + rp(consOwedTotal()) + '</small>' : ''}</button>
      <button class="tl" data-go="opname"><span>🧮</span>Stok Opname${S.meta.opname ? ' <small>(berjalan)</small>' : ''}</button>
    </div>
    ${S.items.size === 0 ? `<div class="card"><b>Mulai di sini</b><p class="muted">Belum ada barang. Pilih salah satu:</p>
      <button class="btn pri full" data-start="demo">Isi 30 barang contoh untuk mencoba</button>
      <button class="btn ghost full" data-start="csv" style="margin-top:8px">Impor daftar barang dari file</button>
      <button class="btn ghost full" data-start="add" style="margin-top:8px">Tambah barang satu per satu</button></div>` : ''}
    <h3>Perlu perhatian</h3>
    ${alerts.length ? alerts.map(a => `<button class="alrt ${a[1]}" data-alert="${a[0]}"><span>${a[2]}</span><b>${a[3]}</b><i>›</i></button>`).join('') : (S.items.size ? '<div class="alrt ok"><span>✅</span><b>Semua stok aman</b></div>' : '<div class="muted">Belum ada data.</div>')}
    <h3>Penjualan terakhir</h3>
    ${recent.length ? recent.map(s => `<div class="ir"><div><span class="n">${fmtTime(s.ts)} · ${s.lines.length} barang${s.qris ? ' · QRIS' + (s.qris < s.total ? ' ' + rp(s.qris) : '') : ''}</span><small>${esc(s.lines.map(l => l.name).join(', ').slice(0, 70))}</small></div><div class="r"><b>${rp(s.total)}</b></div></div>`).join('') : '<div class="empty">Belum ada penjualan.</div>'}`;
  $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  $$('[data-alert]').forEach(b => b.onclick = () => {
    if (b.dataset.alert === 'lisensi') { licDialog(); return; }
    if (b.dataset.alert === 'tutup') { go('lainnya'); return; }
    if (b.dataset.alert === 'kasbon') { go('kasbon'); return; }
    if (b.dataset.alert === 'hutang') { go('hutang'); return; }
    STOKF = b.dataset.alert; STOKQ = ''; STOKLIM = 60; go('stok');
  });
  $$('[data-start]').forEach(b => b.onclick = async () => {
    if (b.dataset.start === 'demo') {
      try { await seedDemo(); toast('30 barang contoh ditambahkan ✅ (' + S.items.size + ' barang tersimpan)', 4000); render(); }
      catch (e) { modal(`<h3>⚠️ Barang contoh gagal disimpan</h3><div class="card" style="font-size:14px">${esc(e && e.message || String(e))}</div><p class="muted">Buka <b>Lainnya → 🔧 Cek penyimpanan</b>, lalu foto layarnya dan kirim ke saya.</p><button class="btn pri full" id="x">Tutup</button>`, { onMount: (m, close) => { $('#x', m).onclick = close; } }); }
    }
    else if (b.dataset.start === 'csv') go('lainnya');
    else openItemForm(null, null, () => render());
  });
}

/* ======================= TRANSAKSI (penjualan, banyak barang sekaligus) ======================= */
const cartTotal = () => S.cart.reduce((s, l) => s + l.qty * l.price, 0);
let CARTSEQ = 0; // urutan terakhir ditambahkan: yang terbaru tampil paling atas (struk tetap urutan awal)
const cartPcs = () => S.cart.reduce((s, l) => s + l.qty, 0);
function addToCart(it, k = 'S') {
  const us = unitsOf(it); const u = us.find(x => x.k === k) || us[0];
  const ex = S.cart.find(l => l.itemId === it.id && l.u === u.k);
  let l = ex; if (l) l.qty++; else { l = { id: uid(), itemId: it.id, u: u.k, qty: 1, price: u.price }; S.cart.push(l); }
  reprice(l); l.at = ++CARTSEQ; beep(); renderCart();
}
function viewJual() {
  $('#view').innerHTML = `<h2>Transaksi</h2>
    ${licExpired() ? '<button class="alrt red" id="licw"><span>🔑</span><b>Masa uji coba habis. Ketuk untuk mengaktifkan</b><i>›</i></button>' : ''}
    <div class="searchrow"><input id="q" type="search" placeholder="Scan barcode atau ketik nama barang" autocomplete="off" enterkeyhint="search"><button class="btn sq" id="scan" aria-label="Scan kamera">📷</button></div>
    <div id="sugg"></div>
    <div id="lastadd" role="status" hidden></div>
    <div id="cartlist"></div>
    <div id="cartbar"></div>`;
  const lw = $('#licw'); if (lw) lw.onclick = licDialog;
  bindSearch($('#view'), {
    onPick: it => addToCart(it, 'S'),
    onScan: hit => addToCart(hit.it, hit.u),
  });
  const list = $('#cartlist');
  const lineOf = e => { const ln = e.target.closest('.line'); return ln ? S.cart.find(x => x.id === ln.dataset.l) : null; };
  list.addEventListener('click', e => {
    const l = lineOf(e); if (!l) return; const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'del') S.cart = S.cart.filter(x => x !== l); else if (act === 'inc') l.qty++; else if (act === 'dec') l.qty = Math.max(1, l.qty - 1); else return;
    reprice(l); renderCart();
  });
  list.addEventListener('input', e => {
    const l = lineOf(e); if (!l) return;
    if (e.target.dataset.act === 'qty') { l.qty = Math.max(1, Math.round(num(e.target.value)) || 1); reprice(l); const pr = e.target.closest('.line').querySelector('.pr'); if (pr) pr.value = l.price; }
    else if (e.target.dataset.act === 'price') { l.price = Math.max(0, num(e.target.value)); l.manual = true; } else return;
    updateTotals();
  });
  list.addEventListener('change', e => {
    const l = lineOf(e); if (!l || e.target.dataset.act !== 'unit') return;
    const u = unitsOf(S.items.get(l.itemId)).find(x => x.k === e.target.value); l.u = u.k; l.manual = false; reprice(l); renderCart();
  });
  renderCart();
}
function updateBar() {
  const b = $('#cartbar'); if (!b) return;
  if (!S.cart.length) { b.innerHTML = ''; return; }
  b.innerHTML = `<div class="cb2"><div class="cbinfo"><span>🛒 ${S.cart.length} jenis · <b class="pcs">${cartPcs()} pcs</b></span><b>${rp(cartTotal())}</b></div><button class="btn red" id="cbx">Batal</button><button class="btn pri" id="cbp">Bayar</button></div>`;
  $('#cbp').onclick = payDialog;
  $('#cbx').onclick = async () => { if (await ask('Batalkan transaksi ini? ' + S.cart.length + ' barang akan dikosongkan dari daftar.', 'Ya, batalkan', true)) { S.cart = []; DISC = 0; renderCart(); toast('Transaksi dibatalkan.'); } };
}
function needOf(itemId) { return S.cart.filter(l => l.itemId === itemId).reduce((s, l) => s + l.qty * (unitsOf(S.items.get(l.itemId)).find(u => u.k === l.u)?.n || 1), 0); }
function updateTotals() {
  S.cart.forEach(l => { const e = $(`.line[data-l="${l.id}"] .sub`); if (e) e.textContent = rp(l.qty * l.price); });
  updateBar(); showLast();
}
const lastLine = () => S.cart.reduce((m, l) => ((l.at || 0) > (m ? m.at : 0) ? l : m), null);
function showLast() {
  const e = $('#lastadd'); if (!e) return; const l = lastLine(), it = l && S.items.get(l.itemId);
  e.hidden = !it;
  if (it) e.innerHTML = `✅ ${esc(it.name)} → <b>${l.qty} ${esc((unitsOf(it).find(x => x.k === l.u) || unitsOf(it)[0]).name)}</b>`;
}
function renderCart() { updateBar(); showLast(); const c = $('#cartlist'); if (c) fillCart(c); }
function fillCart(c) {
  const newest = lastLine();
  c.innerHTML = S.cart.length ? [...S.cart].sort((a, b) => (b.at || 0) - (a.at || 0)).map(l => {
    const it = S.items.get(l.itemId); if (!it) return '';
    const us = unitsOf(it); const st = S.stock.get(it.id) || { qty: 0 }; const bad = needOf(it.id) > st.qty;
    return `<div class="line${l === newest ? ' hit' : ''}" data-l="${l.id}">
      <div class="l1"><b>${esc(it.name)}</b><button class="x" data-act="del" aria-label="Hapus">✕</button></div>
      <div class="l2">
        <select data-act="unit" aria-label="Satuan">${us.map(u => `<option value="${u.k}" ${u.k === l.u ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
        <input class="pr" type="number" inputmode="numeric" min="0" data-act="price" value="${l.price}" aria-label="Harga">
        <div class="step"><button data-act="dec" aria-label="Kurang">−</button><input class="qty" type="number" inputmode="numeric" min="1" data-act="qty" value="${l.qty}" aria-label="Jumlah"><button data-act="inc" aria-label="Tambah">+</button></div>
      </div>
      ${l.u === 'S' && promoActive(it) ? `<div class="hint">🏷️ Promo: beli ${it.promoMin}+ jadi ${rp(it.promoPrice)}</div>` : ''}
      <div class="l3"><span class="hint ${bad ? 'bad' : ''}">${bad ? '⚠️ Stok tercatat hanya ' : 'Sisa '}${esc(fmtQty(it, st.qty))}</span><b class="sub">${rp(l.qty * l.price)}</b></div>
    </div>`;
  }).join('') : `<div class="empty">${S.items.size ? 'Belum ada barang di transaksi ini.<br>Scan barcode atau ketik nama barang di atas. Satu transaksi boleh banyak barang.' : 'Belum ada produk. Input dulu di menu <b>Produk</b>.'}</div>`;
}
function payDialog() {
  if (!S.cart.length) { toast('Keranjang masih kosong.'); return; }
  if (licExpired()) { licDialog(); return; }
  const disc = payDisc(), total = cartTotal() - disc; let cash = '';
  const over = S.cart.some(l => needOf(l.itemId) > (S.stock.get(l.itemId)?.qty ?? 0));
  const quick = [...new Set([...[5000, 10000, 20000, 50000, 100000].filter(x => x >= total)])].slice(0, 4);
  modal(`<div class="paytot"><small>Total bayar · ${S.cart.length} jenis, ${cartPcs()} pcs</small><b>${rp(total)}</b>${disc ? `<small>sudah diskon ${rp(disc)}</small>` : ''}</div>
    <button class="btn ghost full" id="dc" style="margin-bottom:8px">🏷️ ${disc ? 'Ubah diskon' : 'Beri diskon'}</button>
    ${over ? '<p class="muted" style="color:var(--red)">⚠️ Ada barang yang stok tercatatnya kurang. Tetap bisa disimpan, cek lagi di Stok.</p>' : ''}
    <div class="cashbox"><small>Uang diterima</small><b id="cashv">Rp0</b></div>
    <div class="chg" id="chg">Tekan Simpan kalau uang pas</div>
    <div class="quick"><button class="btn sm ghost" data-c="${total}">Uang pas</button>${quick.map(x => `<button class="btn sm ghost" data-c="${x}">${rp(x)}</button>`).join('')}</div>
    <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map(k => `<button data-k="${k}">${k}</button>`).join('')}</div>
    <button class="btn ghost full" id="qr" style="margin-top:10px">📱 QRIS (sisa setelah uang tunai)</button>
    <button class="btn ghost full" id="kb" style="margin-top:8px">📒 Kasbon (belum dibayar / kurang bayar)</button>
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan penjualan</button></div>`, {
    onMount: (m, close) => {
      $('#dc', m).onclick = () => { close(); discDialog(payDialog); };
      $('#qr', m).onclick = () => { // uang tunai yang sudah diketik dihitung dulu, sisanya lewat QRIS
        const paid = cash === '' ? 0 : Number(cash);
        if (paid >= total) { toast('Uang tunai sudah cukup. Kosongkan uang diterima untuk bayar penuh lewat QRIS.', 4500); return; }
        const rest = total - paid;
        qrisPayDialog(rest, async () => {
          const sale = await saveSale(payLines(), paid, null, rest);
          close(); afterSale(sale, 'Tersimpan ✅ ' + rp(total) + ' · QRIS ' + rp(rest) + (paid ? ' + tunai ' + rp(paid) : ''));
        });
      };
      $('#kb', m).onclick = () => { // uang diterima = bayar sekarang; sisanya jadi kasbon
        const paid = cash === '' ? 0 : Math.min(Number(cash), total);
        kasbonFromPay(total, paid, payLines(), (msg, sale) => { close(); afterSale(sale, msg); });
      };
      const upd = () => {
        const got = cash === '' ? 0 : Number(cash); $('#cashv', m).textContent = rp(got); const c = $('#chg', m);
        if (cash === '') { c.textContent = 'Tekan Simpan kalau uang pas'; c.className = 'chg'; }
        else if (got >= total) { c.textContent = 'Kembalian ' + rp(got - total); c.className = 'chg good'; }
        else { c.textContent = 'Kurang ' + rp(total - got); c.className = 'chg bad'; }
      };
      $$('[data-k]', m).forEach(b => b.onclick = () => {
        const k = b.dataset.k;
        if (k === '⌫') cash = cash.slice(0, -1); else if (cash.length < 10) cash = (cash + k).replace(/^0+(?=\d)/, '');
        upd();
      });
      $$('[data-c]', m).forEach(b => b.onclick = () => { cash = b.dataset.c; upd(); });
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const got = cash === '' ? total : Number(cash);
        if (got < total && !(await ask('Uang kurang ' + rp(total - got) + '. Tetap simpan sebagai lunas?', 'Tetap simpan'))) return;
        try {
          const sale = await saveSale(payLines(), got); close();
          afterSale(sale, 'Tersimpan ✅ ' + rp(total) + (got > total ? ' · kembalian ' + rp(got - total) : ''));
        } catch (e) { toast('Gagal menyimpan: ' + (e.message || e), 6000); }
      };
    },
  });
}

/* ======================= PEMBELIAN (barang masuk, banyak barang sekaligus) ======================= */
let BELI = [];
const beliTotal = () => BELI.reduce((s, l) => s + l.qty * l.cost, 0);
function beliAdd(it, k = 'S') {
  if (it.consignor) { toast('Ini barang titipan. Terima jumlahnya lewat menu Titipan (tidak dibayar di muka).', 5000); return; }
  const us = unitsOf(it); const u = us.find(x => x.k === k) || us[0];
  const ex = BELI.find(l => l.itemId === it.id && l.u === u.k && !l.exp);
  if (ex) ex.qty++; else BELI.push({ id: uid(), itemId: it.id, u: u.k, qty: 1, cost: it.buy ? Math.round(it.buy * u.n) : 0, exp: '' });
  fillBeli(); toast('+ ' + it.name + ' (' + u.name + ')', 1200);
}
function fillBeli() {
  const c = $('#blines'); if (!c) return;
  c.innerHTML = BELI.length ? BELI.map(l => {
    const it = S.items.get(l.itemId); if (!it) return '';
    const us = unitsOf(it); const st = itemState(it);
    return `<div class="line" data-l="${l.id}">
      <div class="l1"><b>${esc(it.name)}</b><button class="x" data-act="del" aria-label="Hapus">✕</button></div>
      <div class="l2">
        <select data-act="unit" aria-label="Satuan">${us.map(u => `<option value="${u.k}" ${u.k === l.u ? 'selected' : ''}>${esc(u.name)}${u.n > 1 ? ' (isi ' + u.n + ')' : ''}</option>`).join('')}</select>
        <input class="pr" type="number" inputmode="numeric" min="0" data-act="cost" value="${l.cost || ''}" placeholder="Harga beli" aria-label="Harga beli per satuan">
        <div class="step"><button data-act="dec" aria-label="Kurang">−</button><input class="qty" type="number" inputmode="numeric" min="1" data-act="qty" value="${l.qty}" aria-label="Jumlah"><button data-act="inc" aria-label="Tambah">+</button></div>
      </div>
      <div class="l2" style="grid-template-columns:1fr auto auto"><input type="date" data-act="exp" value="${esc(l.exp)}" aria-label="Tanggal kedaluwarsa"><button class="btn sm ghost" data-act="m6">+6 bln</button><button class="btn sm ghost" data-act="m12">+1 thn</button></div>
      <div class="l3"><span class="hint">Stok sekarang ${esc(fmtQty(it, st.qty))} · kedaluwarsa boleh kosong</span><b class="sub">${rp(l.qty * l.cost)}</b></div>
    </div>`;
  }).join('') : '<div class="empty">Belum ada barang dibeli.<br>Scan barcode atau ketik nama produk di atas.</div>';
  updateBeliBar();
}
function updateBeliBar() {
  const b = $('#beliBar'); if (!b) return;
  if (!BELI.length) { b.innerHTML = ''; return; }
  b.innerHTML = `<div class="cb2"><div class="cbinfo"><span>📦 ${BELI.length} barang · total beli</span><b>${rp(beliTotal())}</b></div><button class="btn red" id="bx">Batal</button><button class="btn pri" id="bp">Bayar</button></div>`;
  $('#bx').onclick = async () => { if (await ask('Batalkan pembelian ini? ' + BELI.length + ' barang akan dikosongkan dari daftar.', 'Ya, batalkan', true)) { BELI = []; fillBeli(); toast('Daftar pembelian dikosongkan.'); } };
  $('#bp').onclick = beliPay;
}
function viewMasuk() {
  const v = $('#view');
  const t0 = new Date(todayStr() + 'T00:00:00').getTime(); const rows = [];
  for (const [id, evs] of S.evBy) for (const e of evs) if (e.kind === 'IN' && e.ts >= t0 && !e.demo) rows.push(e);
  rows.sort((a, b) => b.ts - a.ts);
  v.innerHTML = `<h2>Pembelian</h2><p class="muted">Scan atau ketik nama produk yang dibeli. Boleh banyak barang, lalu tekan <b>Bayar</b>. Produk yang belum ada: input dulu di menu <b>Produk</b>.</p>
    <div class="searchrow"><input id="q" type="search" placeholder="Ketik nama atau scan barcode" autocomplete="off"><button class="btn sq" id="scan" aria-label="Scan kamera">📷</button></div>
    ${hutangList().length ? '<button class="alrt amb" id="gohut"><span>🔔</span><b>Hutang supplier ' + rp(hutangTotal()) + ' (' + hutangList().length + ' tagihan)</b><i>›</i></button>' : ''}
    <div id="sugg"></div>
    <div id="blines"></div>
    <button class="btn ghost full" id="nota" style="margin-top:8px">📷 Masuk dari foto nota (pakai Gem)</button>
    <h3>Pembelian hari ini (${rows.length})</h3>
    ${rows.length ? rows.slice(0, 20).map(e => { const it = S.items.get(e.itemId); return it ? `<div class="ir"><div><span class="n">${esc(it.name)}</span><small>${fmtTime(e.ts)}${e.exp ? ' · ED ' + fmtDate(e.exp) : ''}</small></div><div class="r"><b>+${e.uq} ${esc(e.unit)}</b><br><button class="btn sm ghost" data-mi="${e.id}">Ubah</button> <button class="btn sm red" data-md="${e.id}">Hapus</button></div></div>` : ''; }).join('') : '<div class="empty">Belum ada pembelian hari ini.</div>'}
    <div id="beliBar" class="bar"></div>`;
  $('#nota').onclick = notaDialog; const gh = $('#gohut'); if (gh) gh.onclick = () => go('hutang');
  const evOf = id => rows.find(x => x.id === id);
  $$('[data-mi]').forEach(b => b.onclick = () => masukEdit(evOf(b.dataset.mi)));
  $$('[data-md]').forEach(b => b.onclick = () => masukDelete(evOf(b.dataset.md)));
  bindSearch(v, { onPick: it => beliAdd(it, 'S'), onScan: hit => beliAdd(hit.it, hit.u) });
  const list = $('#blines');
  const lineOf = e => { const ln = e.target.closest('.line'); return ln ? BELI.find(x => x.id === ln.dataset.l) : null; };
  list.addEventListener('click', e => {
    const l = lineOf(e); if (!l) return; const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'del') BELI = BELI.filter(x => x !== l); else if (act === 'inc') l.qty++; else if (act === 'dec') l.qty = Math.max(1, l.qty - 1);
    else if (act === 'm6') l.exp = addMonths(todayStr(), 6); else if (act === 'm12') l.exp = addMonths(todayStr(), 12); else return;
    fillBeli();
  });
  list.addEventListener('input', e => {
    const l = lineOf(e); if (!l) return; const a = e.target.dataset.act;
    if (a === 'qty') l.qty = Math.max(1, Math.round(num(e.target.value)) || 1);
    else if (a === 'cost') l.cost = Math.max(0, num(e.target.value));
    else if (a === 'exp') { l.exp = e.target.value; return; } else return;
    const sub = e.target.closest('.line').querySelector('.sub'); if (sub) sub.textContent = rp(l.qty * l.cost); updateBeliBar();
  });
  list.addEventListener('change', e => {
    const l = lineOf(e); if (!l || e.target.dataset.act !== 'unit') return;
    const it = S.items.get(l.itemId); const u = unitsOf(it).find(x => x.k === e.target.value); l.u = u.k; l.cost = it.buy ? Math.round(it.buy * u.n) : 0; fillBeli();
  });
  fillBeli();
}

/* ======================= STOK ======================= */
let STOKF = 'semua', STOKQ = '', STOKLIM = 60;
function viewStok() {
  const all = S.list.map(x => ({ it: x.it, st: itemState(x.it), hay: x.hay }));
  const cnt = {
    habis: all.filter(x => x.st.out).length, menipis: all.filter(x => x.st.low).length,
    exp30: all.filter(x => x.st.days !== null && x.st.days <= 30).length, exp90: all.filter(x => x.st.days !== null && x.st.days > 30 && x.st.days <= 90).length,
  };
  const nilai = all.reduce((s, x) => s + Math.max(0, x.st.qty) * (x.it.buy || 0), 0);
  const F = [['semua', 'Semua'], ['habis', 'Habis (' + cnt.habis + ')'], ['menipis', 'Hampir habis (' + cnt.menipis + ')'], ['exp30', 'ED ≤30 hari (' + cnt.exp30 + ')'], ['exp90', 'ED ≤90 hari (' + cnt.exp90 + ')']];
  $('#view').innerHTML = `<h2>Stok</h2>
    <div class="sum"><div><b>${all.length.toLocaleString('id-ID')}</b><span>jenis barang</span></div><div><b>${rp(nilai)}</b><span>uang di barang (modal)</span></div></div>
    <div class="chips">${F.map(f => `<button data-f="${f[0]}" class="${STOKF === f[0] ? 'on' : ''}">${f[1]}</button>`).join('')}</div>
    <input id="q" type="search" placeholder="Cari nama atau barcode" value="${esc(STOKQ)}" autocomplete="off">
    <div id="list"></div>`;
  $$('.chips button').forEach(b => b.onclick = () => { STOKF = b.dataset.f; STOKLIM = 60; viewStok(); });
  const draw = () => {
    const toks = STOKQ.toLowerCase().split(/\s+/).filter(Boolean);
    let rows = all.filter(x => toks.every(t => x.hay.includes(t)));
    if (STOKF === 'habis') rows = rows.filter(x => x.st.out);
    else if (STOKF === 'menipis') rows = rows.filter(x => x.st.low);
    else if (STOKF === 'exp30') rows = rows.filter(x => x.st.days !== null && x.st.days <= 30).sort((a, b) => a.st.days - b.st.days);
    else if (STOKF === 'exp90') rows = rows.filter(x => x.st.days !== null && x.st.days > 30 && x.st.days <= 90).sort((a, b) => a.st.days - b.st.days);
    const shown = rows.slice(0, STOKLIM);
    $('#list').innerHTML = (shown.length ? shown.map(({ it, st }) => {
      let b = '';
      if (st.out) b = '<span class="badge red">Habis</span>';
      else if (st.low) b = '<span class="badge amb">Hampir habis</span>';
      if (st.days !== null) b += ' ' + (st.days < 0 ? `<span class="badge red">❗ Lewat ${-st.days} hr</span>` : st.days <= 30 ? `<span class="badge red">⏰ ${st.days} hr lagi</span>` : st.days <= 90 ? `<span class="badge amb">⏰ ${st.days} hr lagi</span>` : '');
      return `<button class="ir" data-id="${it.id}"><div><span class="n">${esc(it.name)}</span><small>${b || '&nbsp;'}</small></div><div class="r"><b>${esc(fmtQty(it, st.qty))}</b></div></button>`;
    }).join('') : '<div class="empty">Tidak ada barang yang cocok.</div>') +
      (rows.length > STOKLIM ? `<button class="btn full ghost" id="more">Tampilkan lagi (${rows.length - STOKLIM} lagi)</button>` : '');
    $$('#list .ir').forEach(b => b.onclick = () => stokDetail(S.items.get(b.dataset.id)));
    const mo = $('#more'); if (mo) mo.onclick = () => { STOKLIM += 100; draw(); };
  };
  $('#q').oninput = debounce(e => { STOKQ = $('#q').value; STOKLIM = 60; draw(); }, 120);
  draw();
}
function stokDetail(it) {
  if (!it) return;
  const st = itemState(it);
  const evs = (S.evBy.get(it.id) || []).slice().sort((a, b) => b.ts - a.ts).slice(0, 12);
  const label = { IN: 'Masuk', SALE: 'Jual', ADJ: 'Hitung ulang', OPEN: 'Stok awal periode', RETUR: 'Return pembeli', RETURSUP: 'Return ke supplier', LOSS: 'Rusak/hilang', CONSRET: 'Kembali ke penitip' };
  modal(`<h3>${esc(it.name)}</h3>
    <p class="muted">${esc(it.barcode || 'tanpa barcode')}${it.cat ? ' · ' + esc(it.cat) : ''}<br>Stok: <b style="font-size:18px;color:var(--ink)">${esc(fmtQty(it, st.qty))}</b>${it.min ? ' · minimum ' + esc(fmtQty(it, it.min)) : ''}</p>
    <div class="sec">Per kiriman (ED terdekat keluar duluan)</div>
    ${st.batches.length ? `<table>${st.batches.map(b => `<tr><td>${b.exp ? fmtDate(b.exp) : 'Tanpa ED'}</td><td>${esc(fmtQty(it, b.qty))}</td><td>${b.exp ? (daysTo(b.exp) < 0 ? '<span class="badge red">Lewat</span>' : daysTo(b.exp) <= 30 ? `<span class="badge red">${daysTo(b.exp)} hr</span>` : daysTo(b.exp) <= 90 ? `<span class="badge amb">${daysTo(b.exp)} hr</span>` : `<span class="badge">${daysTo(b.exp)} hr</span>`) : ''}</td></tr>`).join('')}</table>` : '<p class="muted">Tidak ada stok.</p>'}
    <div class="sec">Riwayat terakhir</div>
    ${evs.length ? `<table>${evs.map(e => `<tr><td>${fmtTime(e.ts)}</td><td>${label[e.kind] || e.kind}</td><td>${e.q > 0 ? '+' : '−'}${esc(fmtQty(it, Math.abs(e.q)))}</td></tr>`).join('')}</table>` : '<p class="muted">Belum ada riwayat.</p>'}
    <div class="btnrow"><button class="btn ghost" id="edit">Ubah barang</button><button class="btn pri" id="count">Hitung ulang stok</button></div>
    <button class="btn ghost full" id="loss" style="margin-top:8px">🗑️ Rusak / hilang / kedaluwarsa</button>
    <div class="btnrow"><button class="btn ghost" id="in">Tambah ke pembelian</button><button class="btn ghost" id="x">Tutup</button></div>`, {
    onMount: (m, close) => {
      $('#x', m).onclick = close;
      $('#edit', m).onclick = () => { close(); openItemForm(it, null, () => render()); };
      $('#in', m).onclick = () => { close(); beliAdd(it, 'S'); go('masuk'); };
      $('#count', m).onclick = () => { close(); countDialog(it); };
      $('#loss', m).onclick = () => { close(); lossForm(it); };
    },
  });
}
function countDialog(it) {
  const us = unitsOf(it).slice().reverse(); const st = itemState(it);
  modal(`<h3>Hitung ulang: ${esc(it.name)}</h3><p class="muted">Hitung barang di rak lalu isi. Sistem mencatat selisihnya dari stok tercatat (${esc(fmtQty(it, st.qty))}).</p>
    <div class="grid2">${us.map(u => `<div><label>${esc(u.name)}</label><input type="number" inputmode="numeric" min="0" data-n="${u.n}" value="0"></div>`).join('')}</div>
    <div class="card"><span class="muted">Total terhitung</span><b id="tot" style="font-size:20px;display:block"></b></div>
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    onMount: (m, close) => {
      const ins = $$('input[data-n]', m); const calc = () => ins.reduce((s, i) => s + Math.round(num(i.value)) * +i.dataset.n, 0);
      const upd = () => { $('#tot', m).textContent = fmtQty(it, calc()); };
      ins.forEach(i => i.oninput = upd); upd();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const counted = calc(); const diff = counted - st.qty;
        if (!diff) { close(); toast('Sudah sama dengan stok tercatat.'); return; }
        await addEvents([{ id: uid(), ts: Date.now(), itemId: it.id, q: diff, exp: null, kind: 'ADJ', unit: it.uS, uq: Math.abs(diff), cost: it.buy || 0 }]);
        close(); toast('Stok diperbarui: ' + fmtQty(it, counted), 3000); render();
      };
    },
  });
}

/* ======================= BARANG (KATALOG) ======================= */
let BQ = '', BLIM = 60;
function viewBarang() {
  $('#view').innerHTML = `<h2>Produk <span class="muted" style="font-weight:400">(${S.items.size.toLocaleString('id-ID')} jenis)</span></h2>
    <p class="muted">Input produk baru di sini: nama, barcode, harga ecer, pak, dus. Produk harus ada di sini sebelum bisa dibeli (menu Pembelian) atau dijual (menu Transaksi).</p>
    <button class="btn pri full" id="add">➕ Produk baru</button>
    <div class="searchrow" style="margin-top:10px"><input id="q" type="search" placeholder="Cari produk: nama, alias, atau barcode" value="${esc(BQ)}" autocomplete="off"><button class="btn sq" id="scan" aria-label="Scan kamera">📷</button></div>
    <div id="list" style="margin-top:8px"></div>`;
  const draw = () => {
    const toks = BQ.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = toks.length ? S.list.filter(x => toks.every(t => x.hay.includes(t))) : S.list;
    const shown = rows.slice(0, BLIM);
    $('#list').innerHTML = (shown.length ? shown.map(({ it }) => {
      const us = unitsOf(it);
      return `<button class="ir" data-id="${it.id}"><div><span class="n">${it.fav ? '⭐ ' : ''}${esc(it.name)}</span><small>${esc(it.barcode || 'tanpa barcode')}</small></div><div class="r"><b>${us.map(u => rp(u.price)).join(' · ')}</b><small>${us.map(u => esc(u.name)).join(' · ')}</small></div></button>`;
    }).join('') : `<div class="empty">${S.items.size ? 'Tidak ada yang cocok.' : 'Belum ada produk.<br>Tekan "Produk baru", atau isi data contoh / impor file di menu Lainnya.'}</div>`) +
      (rows.length > BLIM ? `<button class="btn full ghost" id="more">Tampilkan lagi (${rows.length - BLIM} lagi)</button>` : '');
    $$('#list .ir').forEach(b => b.onclick = () => openItemForm(S.items.get(b.dataset.id), null, () => viewBarang()));
    const mo = $('#more'); if (mo) mo.onclick = () => { BLIM += 100; draw(); };
  };
  $('#q').oninput = debounce(() => { BQ = $('#q').value; BLIM = 60; draw(); }, 120);
  $('#add').onclick = () => openItemForm(null, null, () => viewBarang());
  $('#scan').onclick = () => openScanner(code => {
    const hit = S.bc.get(code);
    if (hit) openItemForm(hit.it, null, () => viewBarang()); else openItemForm(null, { barcode: code }, () => viewBarang());
  });
  draw();
}

function openItemForm(it, pre, onDone) {
  const isNew = !it; const d = it || Object.assign({ name: '', barcode: '', bcM: '', bcB: '', alias: '', cat: '', uS: 'pcs', uM: 'pak', uB: 'dus', midQty: 0, bigQty: 0, buy: 0, pS: 0, pM: 0, pB: 0, min: 0, fav: false }, pre || {});
  const val = v => (v === 0 || v === undefined || v === null ? '' : esc(v));
  modal(`<h3>${isNew ? 'Produk baru' : 'Ubah produk'}</h3>
    <div class="sec">Identitas</div>
    <label>Nama barang</label><input id="f_name" value="${esc(d.name)}" autocomplete="off">
    <label>Barcode satuan kecil / ecer</label><div class="searchrow"><input id="f_bc" inputmode="numeric" value="${esc(d.barcode)}" autocomplete="off"><button class="btn sq" data-scan="f_bc" type="button">📷</button></div>
    <p class="muted" style="margin:4px 0 0">Barang tanpa barcode (beras curah, dll)? Kosongkan, atau buat kode sendiri:</p>
    <div class="row" style="margin-top:4px"><button class="btn sm ghost" id="f_gen" type="button">🔖 Buatkan barcode otomatis</button><button class="btn sm ghost" id="f_lbl" type="button">🖨️ Label cetak</button></div>
    <label>Nama lain / singkatan (pisahkan dengan koma)</label><input id="f_alias" value="${esc(d.alias)}" placeholder="mis. indomie, mie goreng" autocomplete="off">
    <label>Kategori</label><input id="f_cat" value="${esc(d.cat)}" placeholder="mis. Mi instan" autocomplete="off">
    <div class="sec">Harga 3 tingkat</div>
    <div class="card"><b>1. Ecer (satuan terkecil)</b>
      <div class="grid2"><div><label>Nama satuan</label><input id="f_uS" value="${esc(d.uS)}"></div><div><label>Harga jual ecer</label><input id="f_pS" type="number" inputmode="numeric" min="0" value="${val(d.pS)}"></div></div>
      <label>Harga beli per satuan ecer (modal)</label><input id="f_buy" type="number" inputmode="numeric" min="0" value="${val(d.buy)}"></div>
    <div class="card"><b>2. Pak / slop / renteng</b> <span class="muted">(kosongkan isi kalau tidak ada)</span>
      <div class="grid3"><div><label>Nama</label><input id="f_uM" value="${esc(d.uM)}"></div><div><label>Isi (ecer)</label><input id="f_mq" type="number" inputmode="numeric" min="0" value="${val(d.midQty)}"></div><div><label>Harga jual pak</label><input id="f_pM" type="number" inputmode="numeric" min="0" value="${val(d.pM)}" placeholder="otomatis"></div></div>
      <label>Barcode pak (kalau ada)</label><div class="searchrow"><input id="f_bcM" inputmode="numeric" value="${esc(d.bcM)}"><button class="btn sq" data-scan="f_bcM" type="button">📷</button></div></div>
    <div class="card"><b>3. Dus</b> <span class="muted">(kosongkan isi kalau tidak ada)</span>
      <div class="grid3"><div><label>Nama</label><input id="f_uB" value="${esc(d.uB)}"></div><div><label>Isi (ecer)</label><input id="f_bq" type="number" inputmode="numeric" min="0" value="${val(d.bigQty)}"></div><div><label>Harga jual dus</label><input id="f_pB" type="number" inputmode="numeric" min="0" value="${val(d.pB)}" placeholder="otomatis"></div></div>
      <label>Barcode dus (kalau ada)</label><div class="searchrow"><input id="f_bcB" inputmode="numeric" value="${esc(d.bcB)}"><button class="btn sq" data-scan="f_bcB" type="button">📷</button></div></div>
    <p class="muted" id="f_hint"></p>
    <div class="sec">Barang titipan (kosongkan kalau milik sendiri)</div>
    <div class="card"><label>Nama penitip</label><input id="f_cons" value="${esc(d.consignor || '')}" list="conslist" autocomplete="off"><datalist id="conslist">${consNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>Cara bagi hasil</label><select id="f_cmode"><option value="TETAP">Setoran tetap (pakai "Harga beli per ecer" di atas)</option><option value="PERSEN" ${d.consMode === 'PERSEN' ? 'selected' : ''}>Persen dari harga jual</option></select>
      <label>Bagian toko (%), untuk cara persen</label><input id="f_cshare" type="number" inputmode="numeric" min="0" max="99" value="${val(d.consShare)}"></div>
    <div class="sec">Promo (boleh kosong)</div>
    <div class="card"><div class="grid2"><div><label>Minimal beli (ecer)</label><input id="f_pmin" type="number" inputmode="numeric" min="0" value="${val(d.promoMin)}"></div><div><label>Harga promo per ecer</label><input id="f_pprice" type="number" inputmode="numeric" min="0" value="${val(d.promoPrice)}"></div></div>
      <label>Berlaku sampai (kosong = seterusnya)</label><input id="f_pend" type="date" value="${esc(d.promoEnd || '')}">
      <p class="muted" style="margin:4px 0 0">Isi minimal 1 untuk potongan harga biasa, atau 3 untuk "beli 3 lebih murah".</p></div>
    <div class="sec">Lainnya</div>
    <label>Stok minimum (dalam satuan ecer, untuk peringatan hampir habis)</label><input id="f_min" type="number" inputmode="numeric" min="0" value="${val(d.min)}">
    <div class="btnrow"><button class="btn ghost" id="cancel">Batal</button><button class="btn pri" id="save">Simpan</button></div>
    ${isNew ? '' : '<button class="btn full red" id="del" style="margin-top:10px">Hapus barang ini</button>'}`, {
    onMount: (m, close) => {
      const g = id => $('#' + id, m);
      const hint = () => {
        const mq = Math.round(num(g('f_mq').value)), bq = Math.round(num(g('f_bq').value)), ps = num(g('f_pS').value);
        const bits = [];
        const pm = num(g('f_pM').value), pb = num(g('f_pB').value);
        const tier = (nm, n, p) => `${nm} isi ${n}: ${p ? 'harga <b>' + rp(p) + '</b> (diisi sendiri)' : 'harga otomatis <b>' + rp(n * ps) + '</b> (ecer × isi)'}${p && n * ps > p ? ', hemat pembeli ' + rp(n * ps - p) + ' dari beli ecer' : ''}`;
        if (mq > 1 && ps) bits.push(tier(g('f_uM').value || 'pak', mq, pm));
        if (bq > 1 && ps) bits.push(tier(g('f_uB').value || 'dus', bq, pb));
        g('f_hint').innerHTML = bits.join('<br>') + (bits.length ? '<br>Harga pak/dus bisa diisi atau diubah kapan saja lewat <b>Ubah barang</b>, dan bisa diubah per transaksi di keranjang.' : '');
      };
      ['f_mq', 'f_bq', 'f_pS', 'f_uM', 'f_uB', 'f_pM', 'f_pB'].forEach(id => g(id).addEventListener('input', hint)); hint();
      g('f_gen').onclick = () => { const cur = g('f_bc').value.trim(); if (cur && !eanValid(cur) && !(confirm('Barcode yang sudah diisi akan diganti kode buatan aplikasi. Lanjut?'))) return; g('f_bc').value = nextInternalCode(); toast('Barcode dibuat. Simpan, lalu tekan "Label cetak" untuk mencetaknya.', 4500); };
      g('f_lbl').onclick = () => { const code = g('f_bc').value.trim(); if (!eanValid(code)) { toast('Isi barcode 13 digit atau tekan "Buatkan barcode otomatis" dulu.', 4500); return; } labelDialog({ ...d, name: g('f_name').value.trim() || 'Barang', barcode: code, pS: num(g('f_pS').value) }); };
      $$('[data-scan]', m).forEach(b => b.onclick = () => openScanner(code => { g(b.dataset.scan).value = code; }));
      g('cancel').onclick = close;
      const del = g('del');
      if (del) del.onclick = async () => {
        if (!(await approve('Hapus barang', esc(d.name) + '<br>Seluruh riwayat stoknya ikut terhapus dan tidak bisa dibatalkan.', { ok: 'Setujui & hapus', danger: true }))) return;
        await deleteItem(d.id); close(); toast('Barang dihapus.'); onDone && onDone(null);
      };
      g('save').onclick = async () => {
        const name = g('f_name').value.trim(); if (!name) { toast('Nama barang wajib diisi.'); g('f_name').focus(); return; }
        const o = { ...d, name, barcode: g('f_bc').value.trim(), bcM: g('f_bcM').value.trim(), bcB: g('f_bcB').value.trim(), alias: g('f_alias').value.trim(), cat: g('f_cat').value.trim(),
          uS: g('f_uS').value.trim() || 'pcs', uM: g('f_uM').value.trim() || 'pak', uB: g('f_uB').value.trim() || 'dus',
          midQty: Math.round(num(g('f_mq').value)), bigQty: Math.round(num(g('f_bq').value)),
          buy: num(g('f_buy').value), pS: num(g('f_pS').value), pM: num(g('f_pM').value), pB: num(g('f_pB').value),
          min: Math.round(num(g('f_min').value)),
          promoMin: Math.round(num(g('f_pmin').value)), promoPrice: num(g('f_pprice').value), promoEnd: g('f_pend').value };
        o.consignor = g('f_cons').value.trim(); o.consMode = g('f_cmode').value; o.consShare = num(g('f_cshare').value);
        if (o.consignor && o.consMode === 'PERSEN') {
          if (!(o.consShare > 0 && o.consShare < 100)) { toast('Isi bagian toko antara 1 sampai 99 persen.', 4500); return; }
          o.buy = Math.round(o.pS * (100 - o.consShare) / 100); // perkiraan hak penitip per ecer
        }
        if (o.consignor && o.consMode === 'TETAP' && !o.buy) { toast('Isi "Harga beli per ecer" sebagai setoran ke penitip.', 5000); return; }
        if (o.promoPrice && !o.promoMin) o.promoMin = 1;
        if (o.promoPrice && o.pS && o.promoPrice >= o.pS) { toast('Harga promo harus lebih murah dari harga ecer.', 4500); return; }
        let autoCode = false; if (isNew && !o.barcode) { o.barcode = nextInternalCode(); autoCode = true; } // barang tanpa barcode: buatkan kode sendiri
        if (o.midQty < 2) { o.midQty = 0; o.pM = 0; o.bcM = ''; }
        if (o.bigQty < 2) { o.bigQty = 0; o.pB = 0; o.bcB = ''; }
        if (o.midQty && o.bigQty && o.bigQty <= o.midQty) { toast('Isi dus harus lebih besar dari isi pak.'); return; }
        const codes = [o.barcode, o.bcM, o.bcB].filter(Boolean);
        if (new Set(codes).size !== codes.length) { toast('Barcode ecer, pak, dan dus tidak boleh sama.'); return; }
        for (const c of codes) { const h = S.bc.get(c); if (h && h.it.id !== o.id) { toast('Barcode ' + c + ' sudah dipakai "' + h.it.name + '".', 4500); return; } }
        if (!o.pS) { if (!(await ask('Harga jual ecer masih kosong. Tetap simpan?', 'Tetap simpan'))) return; }
        try { await saveItem(o); close(); toast('Tersimpan ✅ ' + o.name + (autoCode ? ' · barcode otomatis ' + o.barcode : ''), autoCode ? 5000 : 2600); onDone && onDone(o); }
        catch (e) { toast('Gagal menyimpan: ' + (e.message || e), 6000); }
      };
      if (isNew && !d.name && !d.barcode && isFine()) g('f_name').focus();
    },
  });
}

/* ======================= LAINNYA ======================= */
function viewLainnya() {
  const td = salesToday(); const omzet = td.reduce((s, x) => s + x.total, 0);
  const laba = td.reduce((s, x) => s + x.lines.reduce((a, l) => a + (l.price - l.cost) * l.qty, 0), 0);
  const last = S.meta.lastBackup; const demoCount = [...S.items.values()].filter(i => i.demo).length;
  $('#view').innerHTML = `<h2>Lainnya</h2>
    <div class="sec">Hari ini</div>
    <div class="sum"><div><b>${rp(omzet)}</b><span>penjualan (${td.length} transaksi)</span></div><div><b>${rp(laba)}</b><span>perkiraan untung kotor</span></div></div>
    <div id="hist">${td.length ? td.slice(0, 15).map(s => `<div class="ir"><div><span class="n">${fmtTime(s.ts)} · ${s.lines.length} barang${s.qris ? ' · QRIS' + (s.qris < s.total ? ' ' + rp(s.qris) : '') : ''}</span><small>${esc(s.lines.map(l => l.name + ' ×' + l.qty).join(', ').slice(0, 90))}</small></div><div class="r"><b>${rp(s.total)}</b><br><button class="btn sm ghost" data-struk="${s.id}">Struk</button> <button class="btn sm ghost" data-sedit="${s.id}">Ubah</button> <button class="btn sm red" data-void="${s.id}">Batalkan</button></div></div>`).join('') : '<div class="empty">Belum ada penjualan hari ini.</div>'}</div>

    <div class="sec">Tutup periode (disarankan tiap 2 bulan)</div>
    <p class="muted">Menyimpan arsip Excel lalu mengosongkan riwayat penjualan lama. Stok dan tanggal kedaluwarsa tetap. ${(() => { const a = periodAge(); return a ? 'Sudah <b>' + a.days + ' hari</b> sejak ' + (a.fromClose ? 'tutup periode terakhir' : 'penjualan pertama') + '.' : ''; })()}</p>
    <button class="btn ghost full" id="close">🗓️ Tutup periode…</button>
    ${(S.meta.closed || []).length ? `<h3>Periode yang sudah ditutup</h3>${S.meta.closed.slice().reverse().map(c => `<div class="ir"><div><span class="n">${fmtDate(c.from)} – ${fmtDate(c.to)}</span><small>${c.trx} transaksi · untung kotor ${rp(c.laba)}</small></div><div class="r"><b>${rp(c.omzet)}</b></div></div>`).join('')}` : ''}

    <div class="sec">Cadangan data</div>
    <p class="muted">Data tersimpan di HP ini. Cadangkan rutin (minimal seminggu sekali) supaya aman kalau HP rusak, hilang, atau data browser terhapus. Terakhir: <b>${last ? fmtTime(last) : 'belum pernah'}</b></p>
    <button class="btn pri full" id="bk">📤 Cadangkan sekarang (kirim ke WhatsApp / Drive)</button>
    <p class="muted" style="margin:6px 0 0">Lembar bagikan HP terbuka. Pilih <b>Drive</b>, atau kirim ke <b>WhatsApp sendiri</b> / email sendiri, supaya file ada di luar HP ini.</p>
    <label>Pulihkan dari file cadangan</label><input id="rs" type="file" accept=".json,application/json">

    <div class="sec">QRIS toko</div>
    <p class="muted">${qrisReady() ? '✅ Tersimpan: <b>' + esc(S.meta.qrisName || 'QRIS toko') + '</b>. Muncul saat tombol <b>QRIS</b> di layar Bayar ditekan.' : 'Belum ada. Simpan kode QRIS toko supaya pembeli bisa bayar lewat QRIS di kasir.'}</p>
    <button class="btn ${qrisReady() ? 'ghost' : 'pri'} full" id="qs">📱 ${qrisReady() ? 'Ganti QRIS toko' : 'Pasang QRIS toko'}</button>
    ${qrisReady() ? `<label style="display:flex;gap:10px;align-items:center;margin-top:8px"><input type="checkbox" id="qa" ${qrisAuto() ? 'checked' : ''} style="width:24px;min-height:24px"> Isi nominal otomatis di kode QRIS</label>
    <p class="muted" style="margin:4px 0 0">Matikan kalau pembeli gagal membayar dengan kode ber-nominal. Pembeli lalu mengetik nominal sendiri.</p>
    <button class="btn ghost full" id="qd" style="margin-top:8px">Hapus QRIS toko</button>` : ''}

    <div class="sec">Struk pembeli</div>
    <button class="btn ghost full" id="strukset">🧾 Pengaturan struk (alamat, lebar kertas)</button>

    <div class="sec">Aktivasi aplikasi</div>
    <p class="muted">${licStatusText()}<br>Kode perangkat: <b>${esc(LIC.dev)}</b></p>
    <button class="btn ${LIC.ok ? 'ghost' : 'pri'} full" id="lic">🔑 ${LIC.ok ? 'Lihat aktivasi' : 'Masukkan kode aktivasi'}</button>

    <div class="sec">Keamanan</div>
    <p class="muted">${S.meta.pin ? '🔒 PIN aktif.' : 'Belum ada PIN. Siapa pun yang memegang HP bisa membuka data toko.'}</p>
    <button class="btn ghost full" id="pin">${S.meta.pin ? '🔒 Ubah / matikan PIN' : '🔒 Pasang PIN'}</button>

    <div class="sec">Impor barang dari file</div>
    <p class="muted">Isi daftar barang di Excel/Google Sheets (simpan sebagai CSV), lalu pilih file-nya di sini. Barang dengan barcode atau nama yang sama akan diperbarui.</p>
    <button class="btn ghost full" id="tpl">⬇️ Unduh contoh file</button>
    <label>Pilih file CSV</label><input id="csv" type="file" accept=".csv,text/csv,text/plain">

    <div class="sec">Data contoh</div>
    <p class="muted">30 barang contoh dengan 3 tingkat harga dan tanggal kedaluwarsa, untuk mencoba aplikasi.</p>
    <div class="row"><button class="btn ghost" id="demo">Isi data contoh</button><button class="btn ghost" id="undemo" ${demoCount ? '' : 'disabled'}>Hapus data contoh (${demoCount})</button></div>

    <div class="sec">Bantuan</div>
    <button class="btn ghost full" id="cekpen">🔧 Cek penyimpanan (kalau data tidak tersimpan)</button>

    <div class="sec">Info</div>
    <div class="card" id="info" style="font-size:14px"></div>
    <button class="btn red full" id="wipe" style="margin-top:14px">Hapus semua data di HP ini</button>`;
  $$('[data-void]').forEach(b => b.onclick = async () => {
    const s = S.sales.find(x => x.id === b.dataset.void); if (!s) return;
    if (await saleDelete(s)) viewLainnya();
  });
  $$('[data-sedit]').forEach(b => b.onclick = () => { const s = S.sales.find(x => x.id === b.dataset.sedit); if (s) saleEdit(s); });
  $('#close').onclick = tutupDialog;
  $('#bk').onclick = backupNow;
  $('#pin').onclick = pinDialog;
  $('#lic').onclick = licDialog;
  $('#strukset').onclick = () => strukSettings(viewLainnya);
  $$('[data-struk]').forEach(b => b.onclick = () => { const s = S.sales.find(x => x.id === b.dataset.struk); if (s) strukDialog(s); });
  $('#qs').onclick = () => qrisSetupDialog(viewLainnya);
  const qa = $('#qa'); if (qa) qa.onclick = async () => { await setMeta('qrisAuto', !qrisAuto()); viewLainnya(); };
  const qd = $('#qd'); if (qd) qd.onclick = async () => { if (!(await ask('Hapus QRIS toko dari aplikasi ini?', 'Hapus', true))) return; await commit([{ s: 'meta', del: 'qris' }, { s: 'meta', del: 'qrisName' }]); delete S.meta.qris; delete S.meta.qrisName; viewLainnya(); };
  $('#rs').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!(await ask('Pulihkan dari "' + f.name + '"? Semua data di HP ini akan diganti.', 'Pulihkan', true))) { e.target.value = ''; return; }
    try { await importBackup(await f.text()); toast('Data dipulihkan ✅'); render(); } catch (er) { toast('Gagal memulihkan: ' + er.message, 6000); }
  };
  $('#tpl').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csvTemplate()], { type: 'text/csv' }));
    a.download = 'contoh-impor-barang.csv'; document.body.appendChild(a); a.click(); a.remove();
  };
  $('#csv').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = await importCSV(await f.text()); toast(`Impor selesai: ${r.added} baru, ${r.updated} diperbarui${r.skipped ? ', ' + r.skipped + ' dilewati' : ''}, ${r.stok} stok awal.`, 6000); viewLainnya(); }
    catch (er) { toast('Gagal impor: ' + er.message, 6000); }
    e.target.value = '';
  };
  $('#demo').onclick = async () => { try { const n = await seedDemo(); toast(n + ' barang contoh ditambahkan ✅', 3500); viewLainnya(); } catch (e) { toast('Gagal menyimpan: ' + (e && e.message || e), 8000); } };
  $('#cekpen').onclick = cekPenyimpanan;
  $('#undemo').onclick = async () => { if (await ask('Hapus semua barang contoh?', 'Hapus', true)) { const n = await removeDemo(); toast(n + ' barang contoh dihapus.'); viewLainnya(); } };
  $('#wipe').onclick = async () => {
    if (!(await ask('Hapus SEMUA barang, stok, dan penjualan di HP ini? Pastikan sudah punya cadangan.', 'Hapus semua', true))) return;
    if (!(await ask('Yakin? Ini tidak bisa dibatalkan.', 'Ya, hapus semua', true))) return;
    await wipeAll(); toast('Semua data dihapus.'); render();
  };
  showInfo();
}
async function showInfo() {
  const el = $('#info'); if (!el) return;
  let usage = '', persisted = '';
  try { if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); usage = `${(e.usage / 1048576).toFixed(1)} MB terpakai`; } } catch (e) { }
  try { if (navigator.storage?.persisted) persisted = (await navigator.storage.persisted()) ? 'Penyimpanan dilindungi ✅' : 'Penyimpanan belum dilindungi (cadangkan rutin)'; } catch (e) { }
  if (!$('#info')) return;
  el.innerHTML = `${APP_NAME} · <b>versi ${VERSION_LABEL}</b><br>${S.items.size.toLocaleString('id-ID')} barang · ${S.sales.length.toLocaleString('id-ID')} penjualan<br>${usage}${usage && persisted ? ' · ' : ''}${persisted}<br>Mode: simpan di HP (tanpa server). Sinkron ke server menyusul di tahap berikutnya.`;
}

/* ======================= MULAI ======================= */
async function boot() {
  $('#brand').setAttribute('aria-label', APP_NAME);
  try { await openDB(); await loadAll(); await licInit(); }
  catch (e) { $('#view').innerHTML = '<div class="empty">Penyimpanan di HP ini tidak bisa dibuka.<br>Coba tutup mode penyamaran / private, lalu buka lagi.<br><small>' + esc(e.message || e) + '</small></div>'; return; }
  $$('#nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
  $('#gear').onclick = () => go('lainnya');
  $('#banner').onclick = () => backupNow();
  window.addEventListener('online', updateChip); window.addEventListener('offline', updateChip);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[type=number]')) e.target.blur(); });
  if (S.meta.pin) { $('#view').innerHTML = ''; await showLock(); }
  render();
  $('#back').onclick = () => { if (MODALS.length) MODALS[MODALS.length - 1](); go('beranda'); };
  // Tombol Kembali di HP: tutup jendela dulu, lalu kembali ke Beranda; keluar hanya kalau ditekan dua kali di Beranda
  history.replaceState({ base: 1 }, ''); history.pushState({ guard: 1 }, '');
  let armed = false;
  window.addEventListener('popstate', () => {
    if (!history.state || !history.state.base) return;
    if (armed) { armed = false; history.back(); return; } // kedua kali di Beranda: keluar
    if (document.querySelector('.lockscr')) { history.pushState({ guard: 1 }, ''); return; }
    if (MODALS.length) { MODALS[MODALS.length - 1](); history.pushState({ guard: 1 }, ''); return; }
    history.pushState({ guard: 1 }, '');
    if (TAB !== 'beranda') { go('beranda'); return; }
    armed = true; toast('Tekan Kembali sekali lagi untuk keluar dari aplikasi.', 2200); setTimeout(() => { armed = false; }, 2300);
  });
  try { navigator.storage?.persist && navigator.storage.persist(); } catch (e) { }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const had = !!navigator.serviceWorker.controller; // ada versi lama yang sedang dipakai?
    navigator.serviceWorker.addEventListener('controllerchange', () => { // versi baru siap: muat ulang kalau tidak sedang bekerja
      if (!had || window.__reloaded) return; window.__reloaded = true;
      if (!S.cart.length && !document.querySelector('.overlay')) location.reload(); else toast('Versi baru siap. Tutup dan buka lagi aplikasinya.', 6000);
    });
    navigator.serviceWorker.register('sw.js').catch(() => { });
  }
}
boot();
