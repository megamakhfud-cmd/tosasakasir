'use strict';
/* ===== Daftar produk & lembar stok opname: semua atau sebagian, cetak atau Excel ===== */
const PL = { q: '', cat: '', sel: new Set(), modal: false };
const PL_SHOW = 150; // baris yang ditampilkan di layar (pilihan tetap berlaku untuk semua hasil)

function plFiltered() {
  const toks = PL.q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return S.list.filter(x => (!PL.cat || (PL.cat === '-' ? !x.it.cat : x.it.cat === PL.cat))
    && toks.every(t => x.hay.includes(t) || x.hayC.includes(t.replace(/[.,_\/-]+/g, '')))).map(x => x.it);
}
const plPicked = () => S.list.filter(x => PL.sel.has(x.it.id)).map(x => x.it);
const plStock = it => (S.stock.get(it.id) || { qty: 0 }).qty;
const plStore = () => S.meta.storeName || 'Toko Saya';
const plFile = kind => `${kind}-${(plStore().replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'toko')}-${todayStr()}.xlsx`;

/* ---------- Excel ---------- */
function plSheetProduk(items, modal) {
  const head = ['No', 'Barcode', 'Nama barang', 'Kategori', 'Satuan ecer', 'Stok (satuan ecer)', 'Stok (dus/pak/ecer)', 'Harga ecer', 'Isi pak', 'Harga pak', 'Isi dus', 'Harga dus', ...(modal ? ['Harga beli'] : [])];
  return { name: 'Daftar Produk', freeze: 4, cols: [6, 16, 36, 14, 12, 14, 20, 12, 8, 12, 8, 12, 12], rows: [
    [TT(plStore())], [`Daftar produk · ${items.length} barang · ${fmtDate(todayStr())}`], [], head.map(H),
    ...items.map((it, i) => { const u = unitsOf(it), M = u.find(x => x.k === 'M'), B = u.find(x => x.k === 'B'), q = plStock(it);
      return [i + 1, it.barcode || '', it.name, it.cat || '', it.uS || 'pcs', N(q), fmtQty(it, q), N(it.pS || 0), M ? N(M.n) : '', M ? N(M.price) : '', B ? N(B.n) : '', B ? N(B.price) : '', ...(modal ? [N(it.buy || 0)] : [])]; }),
  ] };
}
function plSheetOpname(items) {
  const counts = (S.meta.opname && S.meta.opname.counts) || {}; // hitungan opname yang sedang berjalan ikut terisi
  return { name: 'Stok Opname', freeze: 4, cols: [6, 16, 36, 14, 12, 14, 20, 16, 12, 26], rows: [
    [TT(plStore())], [`Lembar stok opname · ${items.length} barang · ${fmtDate(todayStr())}`], [],
    ['No', 'Barcode', 'Nama barang', 'Kategori', 'Satuan ecer', 'Stok tercatat', 'Tercatat (dus/pak/ecer)', 'Stok fisik (ecer)', 'Selisih', 'Keterangan'].map(H),
    ...items.map((it, i) => { const r = i + 5, c = counts[it.id], q = c ? c.s : plStock(it);
      return [i + 1, it.barcode || '', it.name, it.cat || '', it.uS || 'pcs', N(q), fmtQty(it, q), c ? N(c.c) : '', { f: `IF(H${r}="","",H${r}-F${r})`, s: 2 }, '']; }),
  ] };
}

/* ---------- Cetak ---------- */
function plPrintHTML(kind, items) {
  const opn = kind === 'opname', modal = !opn && PL.modal;
  const head = opn ? '<th>No</th><th>Barang</th><th class="n">Tercatat</th><th style="width:22%">Stok fisik</th><th style="width:18%">Keterangan</th>'
    : `<th>No</th><th>Barang</th><th>Kategori</th><th class="n">Stok</th><th class="n">Harga ecer</th><th class="n">Pak</th><th class="n">Dus</th>${modal ? '<th class="n">Beli</th>' : ''}`;
  const rows = items.map((it, i) => {
    const name = `${esc(it.name)}${it.barcode ? `<br><small>${esc(it.barcode)}</small>` : ''}`;
    if (opn) return `<tr><td>${i + 1}</td><td>${name}</td><td class="n">${esc(fmtQty(it, plStock(it)))}</td><td></td><td></td></tr>`;
    const u = unitsOf(it), M = u.find(x => x.k === 'M'), B = u.find(x => x.k === 'B');
    return `<tr><td>${i + 1}</td><td>${name}</td><td>${esc(it.cat || '')}</td><td class="n">${esc(fmtQty(it, plStock(it)))}</td><td class="n">${rp(it.pS)}</td><td class="n">${M ? rp(M.price) : '-'}</td><td class="n">${B ? rp(B.price) : '-'}</td>${modal ? `<td class="n">${rp(it.buy)}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="rpt"><div class="rhead"><div><b class="rname">${esc(plStore())}</b><div>${opn ? 'Lembar Stok Opname' : 'Daftar Produk'}</div></div>
    <div class="rper">${fmtDate(todayStr())}<br><b>${items.length} barang</b></div></div>
    <table class="rt${opn ? ' ruled' : ''}" style="margin-top:8px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
    ${opn ? '<p style="margin-top:24px">Dihitung oleh: ____________________ &nbsp; Diperiksa: ____________________</p>' : ''}</div>`;
}
function plPrint(kind) {
  const items = plPicked(); if (!items.length) return;
  $('#plprint').innerHTML = plPrintHTML(kind, items);
  const old = document.title; document.title = (kind === 'opname' ? 'Stok opname ' : 'Daftar produk ') + plStore() + ' ' + todayStr();
  const back = () => { document.title = old; window.removeEventListener('afterprint', back); };
  window.addEventListener('afterprint', back); setTimeout(back, 60000);
  window.print();
}

/* ---------- Layar pilih produk ---------- */
function viewPilih() {
  for (const id of PL.sel) if (!S.items.has(id)) PL.sel.delete(id);
  const cats = [...new Set(S.list.map(x => x.it.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
  $('#view').innerHTML = `<div class="noprint">
    <h2>Daftar Produk & Opname</h2>
    <p class="muted">Pilih barangnya (semua atau sebagian), lalu cetak atau unduh Excel.</p>
    <div class="grid2"><div><label>Cari nama / barcode</label><input id="plq" type="search" value="${esc(PL.q)}" autocomplete="off"></div>
      <div><label>Kategori</label><select id="plc"><option value="">Semua kategori</option>${cats.map(c => `<option value="${esc(c)}" ${PL.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="-" ${PL.cat === '-' ? 'selected' : ''}>Tanpa kategori</option></select></div></div>
    <div class="row" style="margin:10px 0"><button class="btn ghost" id="plall"></button><button class="btn ghost" id="plnone">Kosongkan pilihan</button></div>
    <div id="pllist"></div>
    <div class="card" style="margin-top:12px"><b id="plcount"></b>
      <div class="sec">Daftar produk (harga & stok)</div>
      <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="plm" ${PL.modal ? 'checked' : ''} style="width:24px;min-height:24px"> Sertakan harga beli</label>
      <div class="row" style="margin-top:8px"><button class="btn pri" data-pl="p-print">🖨️ Cetak</button><button class="btn ghost" data-pl="p-xls">📊 Excel</button></div>
      <div class="sec">Daftar harga ke WhatsApp</div>
      <button class="btn ghost full" data-pl="wa">💬 Susun pesan daftar harga</button>
      <div class="sec">Lembar stok opname</div>
      <div class="row"><button class="btn pri" data-pl="o-print">🖨️ Cetak</button><button class="btn ghost" data-pl="o-xls">📊 Excel</button></div>
      <p class="muted" style="margin:6px 0 0">Isi kolom "Stok fisik" saat menghitung di rak. Untuk mengubah stok di aplikasi, masukkan hasilnya di menu <b>Stok Opname</b>.</p></div></div>
    <div id="plprint" class="onlyprint"></div>`;
  const count = () => {
    $('#plcount').textContent = PL.sel.size ? `${PL.sel.size.toLocaleString('id-ID')} barang dipilih` : 'Belum ada barang dipilih';
    $$('[data-pl]').forEach(b => b.disabled = !PL.sel.size);
  };
  const list = () => {
    const f = plFiltered();
    $('#plall').textContent = `Pilih semua (${f.length.toLocaleString('id-ID')})`; $('#plall').disabled = !f.length;
    $('#pllist').innerHTML = f.length ? f.slice(0, PL_SHOW).map(it => `<label class="ir" style="gap:10px;align-items:center;justify-content:flex-start;margin:0 0 6px"><input type="checkbox" data-id="${it.id}" ${PL.sel.has(it.id) ? 'checked' : ''} style="width:24px;min-height:24px;flex:none"><div><span class="n">${esc(it.name)}</span><small>${esc(it.cat || 'tanpa kategori')} · stok ${esc(fmtQty(it, plStock(it)))}</small></div></label>`).join('')
      + (f.length > PL_SHOW ? `<p class="muted">Ditampilkan ${PL_SHOW} dari ${f.length}. "Pilih semua" tetap memilih semuanya; ketik nama untuk mencari yang lain.</p>` : '') : `<div class="empty">${S.items.size ? 'Tidak ada barang yang cocok.' : 'Belum ada produk. Isi dulu di menu Produk.'}</div>`;
    $$('#pllist input').forEach(c => c.onchange = () => { c.checked ? PL.sel.add(c.dataset.id) : PL.sel.delete(c.dataset.id); count(); });
  };
  $('#plq').oninput = debounce(e => { PL.q = e.target.value; list(); }, 150);
  $('#plc').onchange = e => { PL.cat = e.target.value; list(); };
  $('#plall').onclick = () => { plFiltered().forEach(it => PL.sel.add(it.id)); list(); count(); };
  $('#plnone').onclick = () => { PL.sel.clear(); list(); count(); };
  $('#plm').onchange = e => { PL.modal = e.target.checked; };
  const run = {
    'p-print': () => plPrint('produk'), 'o-print': () => plPrint('opname'),
    wa: () => waDialog('Daftar harga', priceListText(plPicked())),
    'p-xls': () => { downloadBlob(xlsxBlob([plSheetProduk(plPicked(), PL.modal)]), plFile('daftar-produk')); toast('File Excel diunduh.', 3500); },
    'o-xls': () => { downloadBlob(xlsxBlob([plSheetOpname(plPicked())]), plFile('stok-opname')); toast('File Excel diunduh.', 3500); },
  };
  $$('[data-pl]').forEach(b => b.onclick = run[b.dataset.pl]);
  list(); count();
}
