'use strict';
/* ===== Ubah / hapus catatan, dengan persetujuan =====
   Semua perubahan lewat approve() (aman.js): ringkasan dulu, dan PIN pemilik kalau PIN toko aktif. */

/* ---------- Barang masuk ---------- */
async function masukDelete(e) {
  const it = S.items.get(e.itemId); if (!it) return;
  if (!(await approve('Hapus catatan barang masuk', `${esc(it.name)} +${e.uq} ${esc(e.unit)}<br>Stok berkurang ${esc(fmtQty(it, e.q))}.`, { ok: 'Setujui & hapus', danger: true }))) return;
  await commit([{ s: 'events', del: e.id }]);
  S.evBy.set(e.itemId, S.evBy.get(e.itemId).filter(x => x.id !== e.id)); recomputeItem(e.itemId);
  toast('Catatan barang masuk dihapus.'); if (TAB === 'masuk') viewMasuk();
}
function masukEdit(e) {
  const it = S.items.get(e.itemId); if (!it) return; const n = e.uq ? e.q / e.uq : 1;
  modal(`<h3>Ubah barang masuk</h3><div class="card"><b>${esc(it.name)}</b><br><span class="muted">${fmtTime(e.ts)}</span></div>
    <label>Jumlah (${esc(e.unit)})</label><input id="q" type="number" inputmode="numeric" min="1" value="${e.uq}">
    <label>Tanggal kedaluwarsa (kosongkan kalau tidak ada)</label><input id="x" type="date" value="${e.exp || ''}">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const uq = Math.round(num($('#q', m).value)); if (uq < 1) { toast('Isi jumlahnya.'); return; }
        const exp = $('#x', m).value || null;
        if (uq === e.uq && exp === (e.exp || null)) { close(); return; }
        const ringkas = `${esc(it.name)}<br>Jumlah: ${e.uq} → <b>${uq}</b> ${esc(e.unit)}<br>Kedaluwarsa: ${e.exp ? fmtDate(e.exp) : 'tidak ada'} → <b>${exp ? fmtDate(exp) : 'tidak ada'}</b>`;
        if (!(await approve('Setujui perubahan barang masuk', ringkas))) return;
        const ne = { ...e, uq, q: Math.round(uq * n), exp }; await commit([{ s: 'events', put: ne }]);
        const arr = S.evBy.get(e.itemId); arr[arr.findIndex(x => x.id === e.id)] = ne; recomputeItem(e.itemId);
        close(); toast('Perubahan disimpan ✅'); if (TAB === 'masuk') viewMasuk();
      };
    },
  });
}

/* ---------- Penjualan ---------- */
async function saleDelete(s) {
  const ket = (s.credit ? '<br>Kasbon dari penjualan ini ikut dihapus.' : '') + (s.qris ? '<br>Pembayaran QRIS ' + rp(s.qris) + ' ikut dibatalkan (cek mutasi bank kalau uangnya sudah masuk).' : '');
  if (!(await approve('Batalkan penjualan ' + rp(s.total), esc(s.lines.map(l => l.name + ' ×' + l.qty).join(', ')) + '<br>Stok dikembalikan.' + ket, { ok: 'Setujui & batalkan', danger: true }))) return false;
  await voidSale(s); toast('Penjualan dibatalkan, stok dikembalikan.'); return true;
}
async function saleEdit(s) { // koreksi: batalkan lalu isi ulang keranjang dari penjualan ini
  const miss = s.lines.filter(l => !S.items.get(l.itemId)).length;
  if (!(await approve('Ubah penjualan ' + rp(s.total), esc(s.lines.map(l => l.name + ' ×' + l.qty).join(', ')) + '<br>Penjualan ini dibatalkan, isinya masuk lagi ke keranjang untuk Ibu perbaiki lalu bayar ulang.' + (s.credit ? '<br>Kasbon dari penjualan ini ikut dihapus.' : '') + (miss ? '<br>⚠️ ' + miss + ' barang sudah dihapus dari daftar dan tidak ikut.' : ''), { ok: 'Setujui & ubah' }))) return;
  const cart = [];
  for (const l of s.lines) {
    const it = S.items.get(l.itemId); if (!it) continue;
    const u = unitsOf(it).find(x => x.n === l.n) || unitsOf(it)[0];
    cart.push({ id: uid(), itemId: it.id, u: u.k, qty: l.qty, price: l.gross ?? l.price, manual: true });
  }
  await voidSale(s); S.cart = cart; DISC = saleDisc(s); toast('Perbaiki isi keranjang lalu tekan Bayar.', 4000); go('jual');
}

/* ---------- Catatan kasbon ---------- */
async function ledgerDelete(e) {
  const c = S.cust.get(e.custId); if (!c) return;
  if (e.type === 'BAYAR' ? false : custBal(e.custId) - e.amount < 0) { toast('Tidak bisa dihapus: saldo kasbon akan minus karena sudah ada pembayaran.', 5000); return; }
  if (!(await approve('Hapus catatan kasbon', `${esc(c.name)}: ${e.type === 'UTANG' ? 'utang' : 'pembayaran'} ${rp(e.amount)}<br>${e.type === 'UTANG' ? 'Kasbon berkurang' : 'Kasbon bertambah lagi'} ${rp(e.amount)}.`, { ok: 'Setujui & hapus', danger: true }))) return;
  await commit([{ s: 'ledger', del: e.id }]); S.ledger = S.ledger.filter(x => x.id !== e.id); toast('Catatan dihapus.'); custDetail(e.custId);
}
function ledgerEdit(e) {
  const c = S.cust.get(e.custId); if (!c) return;
  modal(`<h3>Ubah catatan kasbon</h3><div class="card"><b>${esc(c.name)}</b> · ${e.type === 'UTANG' ? 'utang' : 'pembayaran'} · ${fmtTime(e.ts)}</div>
    <label>Jumlah (Rp)</label><input id="a" type="number" inputmode="numeric" min="1" value="${e.amount}">
    <label>Catatan</label><input id="n" type="text" value="${esc(e.note || '')}">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#no', m).onclick = () => { close(); custDetail(e.custId); };
      $('#ok', m).onclick = async () => {
        const a = Math.round(num($('#a', m).value)), note = $('#n', m).value.trim(); if (a < 1) { toast('Isi jumlahnya.'); return; }
        const sisa = custBal(e.custId) + (e.type === 'UTANG' ? a - e.amount : e.amount - a);
        if (sisa < 0) { toast('Saldo kasbon akan minus. Kurangi perubahan.', 4500); return; }
        if (e.type === 'UTANG' && kasbonLimit() > 0 && sisa > kasbonLimit()) { toast('Melebihi batas kasbon ' + rp(kasbonLimit()) + '.', 4500); return; }
        if (!(await approve('Setujui perubahan catatan kasbon', `${esc(c.name)}<br>Jumlah: ${rp(e.amount)} → <b>${rp(a)}</b><br>Sisa kasbon menjadi <b>${rp(sisa)}</b>`))) return;
        const ne = { ...e, amount: a, note }; await commit([{ s: 'ledger', put: ne }]);
        S.ledger[S.ledger.findIndex(x => x.id === e.id)] = ne; close(); toast('Perubahan disimpan ✅'); custDetail(e.custId);
      };
    },
  });
}

/* ---------- Return ---------- */
function returEdit(r) {
  modal(`<h3>Ubah return</h3><div class="card"><b>${esc(r.name)}</b> ×${r.qty} ${esc(r.unit)}<br><span class="muted">Jumlah dan barang tidak bisa diubah. Kalau salah, batalkan lalu catat ulang.</span></div>
    ${r.pay === 'TUKAR' ? '' : `<label>Nilai (Rp)</label><input id="v" type="number" inputmode="numeric" min="1" value="${r.value}" ${r.pay === 'KASBON' ? 'disabled' : ''}>`}
    ${r.type === 'SUP' ? `<label>Supplier</label><input id="s" type="text" value="${esc(r.supplier || '')}">` : ''}
    <label>Catatan</label><input id="n" type="text" value="${esc(r.note || '')}">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const v = $('#v', m) ? Math.round(num($('#v', m).value)) : r.value; if (r.pay !== 'TUKAR' && v < 1) { toast('Isi nilainya.'); return; }
        const nr = { ...r, value: v, note: $('#n', m).value.trim() }; if (r.type === 'SUP') nr.supplier = $('#s', m).value.trim();
        if (!(await approve('Setujui perubahan return', `${esc(r.name)} ×${r.qty}<br>Nilai: ${rp(r.value)} → <b>${rp(v)}</b>`))) return;
        await commit([{ s: 'returns', put: nr }]); S.returns[S.returns.findIndex(x => x.id === r.id)] = nr; close(); toast('Perubahan disimpan ✅'); if (TAB === 'retur') viewRetur();
      };
    },
  });
}
