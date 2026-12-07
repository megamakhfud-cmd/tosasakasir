'use strict';
/* ===== Diskon, harga promo, dan struk pembeli =====
   Baris penjualan: list = harga normal, gross = harga di keranjang (sudah promo), price = harga setelah diskon transaksi.
   Semua laporan memakai price, jadi omzet dan untung otomatis sudah dipotong diskon. Pajak & zakat TIDAK pernah masuk struk. */
let DISC = 0; // diskon transaksi yang sedang berjalan (Rp)

const promoActive = it => it && it.promoPrice > 0 && it.promoMin > 0 && (!it.promoEnd || it.promoEnd >= todayStr());
function priceFor(it, k, qty) { // harga satuan otomatis (promo hanya untuk ecer)
  const u = unitsOf(it).find(x => x.k === k) || unitsOf(it)[0];
  return u.k === 'S' && promoActive(it) && qty >= it.promoMin && it.promoPrice < u.price ? it.promoPrice : u.price;
}
function reprice(l) { const it = S.items.get(l.itemId); if (it && !l.manual) l.price = priceFor(it, l.u, l.qty); }
const normalPrice = l => (unitsOf(S.items.get(l.itemId)).find(x => x.k === l.u) || {}).price || l.price;

const payDisc = () => Math.min(Math.max(0, DISC), cartTotal());
function payLines() { // baris yang disimpan: diskon transaksi dibagi rata sebanding nilai barang
  const gross = cartTotal(), f = gross > 0 ? (gross - payDisc()) / gross : 1;
  return S.cart.map(l => ({ itemId: l.itemId, u: l.u, qty: l.qty, gross: l.price, price: f === 1 ? l.price : l.price * f, list: Math.max(l.price, normalPrice(l)) }));
}
function discDialog(done) {
  const gross = cartTotal();
  modal(`<h3>Diskon transaksi</h3><p class="muted">Total belanja ${rp(gross)}</p>
    <div class="chips"><button data-p="5">5%</button><button data-p="10">10%</button><button data-p="15">15%</button><button data-p="20">20%</button></div>
    <label>Potongan (Rp)</label><input id="d" type="number" inputmode="numeric" min="0" value="${payDisc() || ''}">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Hapus diskon</button><button class="btn pri" id="ok">Pakai</button></div>`, {
    onMount: (m, close) => {
      $$('[data-p]', m).forEach(b => b.onclick = () => { $('#d', m).value = Math.round(gross * +b.dataset.p / 100); });
      $('#no', m).onclick = () => { DISC = 0; close(); done(); };
      $('#ok', m).onclick = () => {
        const d = Math.round(num($('#d', m).value)); if (d < 0 || d >= gross) { toast('Diskon harus lebih kecil dari total belanja.'); return; }
        DISC = d; close(); done();
      };
    },
  });
}

/* ---------- Struk ---------- */
const saleDisc = s => Math.round(s.lines.reduce((a, l) => a + ((l.gross ?? l.price) - l.price) * l.qty, 0));
const saleSaved = s => Math.round(s.lines.reduce((a, l) => a + ((l.list ?? l.gross ?? l.price) - l.price) * l.qty, 0));

function strukHTML(s) {
  const m = S.meta, disc = saleDisc(s), saved = saleSaved(s);
  const cr = s.credit ? s.credit.amount : 0, qr = s.qris || 0, cust = s.credit && S.cust.get(s.credit.custId);
  const tunai = (cr || qr) ? (s.cash || 0) : Math.max(s.cash || 0, s.total);
  const row = (a, b, cls = '') => `<div class="sr ${cls}"><span>${a}</span><span>${b}</span></div>`;
  return `<div class="struk w${m.strukW === 80 ? 80 : 58}">
    <div class="sc"><b>${esc(m.storeName || 'Toko Saya')}</b>${m.strukAddr ? '<br>' + esc(m.strukAddr) : ''}${m.strukPhone ? '<br>' + esc(m.strukPhone) : ''}</div>
    <hr>${row(fmtTime(s.ts), 'No. ' + esc(s.id.slice(-6).toUpperCase()))}<hr>
    ${s.lines.map(l => { const p = l.gross ?? l.price; return `<div>${esc(l.name)}</div>${row(`${l.qty} ${esc(l.unit)} × ${rp(p)}`, rp(l.qty * p))}`; }).join('')}
    <hr>${disc > 0 ? row('Subtotal', rp(s.total + disc)) + row('Diskon', '−' + rp(disc)) : ''}
    ${row('TOTAL', rp(s.total), 'big')}
    ${tunai > 0 ? row('Tunai', rp(tunai)) : ''}${qr > 0 ? row('QRIS', rp(qr)) : ''}${cr > 0 ? row('Kasbon' + (cust ? ' ' + esc(cust.name) : ''), rp(cr)) : ''}
    ${!cr && !qr && tunai > s.total ? row('Kembali', rp(tunai - s.total)) : ''}
    ${saved > 0 ? `<hr><div class="sc">Anda hemat ${rp(saved)}</div>` : ''}
    <hr><div class="sc">${esc(m.strukFoot || 'Terima kasih sudah berbelanja')}</div></div>`;
}
function strukDialog(s, justPaid) {
  const cr = s.credit || s.qris; const kembali = !cr && s.cash > s.total ? s.cash - s.total : 0;
  modal(`<h3>${justPaid ? '✅ Tersimpan' : 'Struk'}${kembali ? ' · kembalian ' + rp(kembali) : ''}</h3>
    <div class="strukbox">${strukHTML(s)}</div>
    <div class="btnrow noprint" style="margin-top:10px"><button class="btn ghost" id="x">${justPaid ? 'Transaksi baru' : 'Tutup'}</button><button class="btn ghost" id="wa">💬 WhatsApp</button><button class="btn pri" id="p">🖨️ Cetak</button></div>`, {
    onMount: (m, close) => {
      $('#x', m).onclick = close;
      $('#wa', m).onclick = () => { const c = s.credit && S.cust.get(s.credit.custId); waDialog('Kirim struk', strukText(s), c ? c.phone : ''); };
      $('#p', m).onclick = () => {
        document.body.classList.add('pstruk');
        const back = () => { document.body.classList.remove('pstruk'); window.removeEventListener('afterprint', back); };
        window.addEventListener('afterprint', back); setTimeout(back, 60000);
        window.print();
      };
    },
  });
}
// dipanggil sesudah penjualan tersimpan
function afterSale(sale, msg) {
  DISC = 0; S.cart = []; render();
  if (S.meta.strukAsk === false) toast(msg, 4000); else strukDialog(sale, true);
}
function strukSettings(done) {
  const m0 = S.meta;
  modal(`<h3>Pengaturan struk</h3>
    <label>Nama toko</label><input id="n" value="${esc(m0.storeName || '')}">
    <label>Alamat (boleh kosong)</label><input id="a" value="${esc(m0.strukAddr || '')}">
    <label>Nomor HP toko (boleh kosong)</label><input id="p" type="tel" value="${esc(m0.strukPhone || '')}">
    <label>Pesan di bawah struk</label><input id="f" value="${esc(m0.strukFoot || '')}" placeholder="Terima kasih sudah berbelanja">
    <label>Lebar kertas printer</label><select id="w"><option value="58">58 mm (printer kecil)</option><option value="80" ${m0.strukW === 80 ? 'selected' : ''}>80 mm</option></select>
    <label style="display:flex;gap:10px;align-items:center;margin-top:10px"><input type="checkbox" id="k" ${m0.strukAsk === false ? '' : 'checked'} style="width:24px;min-height:24px"> Tampilkan struk setelah bayar</label>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        await setMeta('storeName', $('#n', m).value.trim()); await setMeta('strukAddr', $('#a', m).value.trim()); await setMeta('strukPhone', $('#p', m).value.trim());
        await setMeta('strukFoot', $('#f', m).value.trim()); await setMeta('strukW', +$('#w', m).value); await setMeta('strukAsk', $('#k', m).checked);
        close(); toast('Tersimpan ✅'); done && done();
      };
    },
  });
}
