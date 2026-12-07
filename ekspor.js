'use strict';
/* ===== Ekspor Excel (.xlsx, banyak sheet) & Tutup Periode — semua di HP, tanpa server ===== */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const enc = new TextEncoder();

/* ---------- ZIP tanpa kompresi + CRC32 ---------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files) {
  const d = new Date();
  const tm = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
  const dt = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  const chunks = [], cen = []; let off = 0;
  for (const f of files) {
    const nb = enc.encode(f.name), data = f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true); lh.setUint16(28, 0, true);
    chunks.push(new Uint8Array(lh.buffer), nb, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true);
    ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, off, true);
    cen.push(new Uint8Array(ch.buffer), nb);
    off += 30 + nb.length + data.length;
  }
  const cenSize = cen.reduce((s, x) => s + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, off, true);
  return new Blob([...chunks, ...cen, new Uint8Array(end.buffer)], { type: XLSX_MIME });
}

/* ---------- XLSX ---------- */
const xe = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
// gaya: 1 = judul kolom, 2 = angka berpemisah ribuan, 3 = judul besar, 4 = tanggal
const H = v => ({ v, s: 1 }), N = v => ({ v, s: 2 }), TT = v => ({ v, s: 3 });
const xlSerial = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5);
const XD = ts => { const d = new Date(ts); return { v: xlSerial(d.getFullYear(), d.getMonth() + 1, d.getDate()), s: 4 }; };
const XDS = s => (s ? { v: xlSerial(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)), s: 4 } : null);
const hhmm = ts => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };

function sheetXML(sh) {
  let rows = '';
  sh.rows.forEach((row, ri) => {
    let cs = '';
    row.forEach((c, ci) => {
      if (c === null || c === undefined || c === '') return;
      const o = typeof c === 'object' ? c : { v: c }; const ref = colName(ci) + (ri + 1); const s = o.s ? ` s="${o.s}"` : '';
      if (o.f) cs += `<c r="${ref}"${s}><f>${xe(o.f)}</f></c>`;
      else if (typeof o.v === 'number') { if (isFinite(o.v)) cs += `<c r="${ref}"${s}><v>${o.v}</v></c>`; }
      else cs += `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xe(o.v)}</t></is></c>`;
    });
    rows += `<row r="${ri + 1}">${cs}</row>`;
  });
  const cols = sh.cols ? '<cols>' + sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>' : '';
  const view = sh.freeze ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${view}${cols}<sheetData>${rows}</sheetData></worksheet>`;
}
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEEDD"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
function xlsxBlob(sheets) {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  sheets.forEach(s => { s.name = s.name.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31); });
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXML(s)]),
  ].map(([name, text]) => ({ name, data: enc.encode(text) }));
  return zipStore(files);
}
function downloadBlob(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}

/* ---------- Isi workbook ---------- */
function buildWorkbook(from, to) {
  const store = S.meta.storeName || 'Toko Saya';
  const list = salesIn(from, to); const cur = sumSales(list);
  const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5;

  // agregat per barang
  const m = new Map();
  for (const s of list) for (const l of s.lines) {
    let e = m.get(l.itemId); if (!e) { e = { id: l.itemId, name: l.name, unit: l.unit, q: 0, omz: 0, laba: 0 }; m.set(l.itemId, e); }
    e.q += l.qty * l.n; e.omz += l.qty * l.price; e.laba += (l.price - l.cost) * l.qty;
  }
  const key = { qty: 'q', omz: 'omz', laba: 'laba' }[LP.sort] || 'q';
  const ranked = [...m.values()].sort((a, b) => b[key] - a[key]);

  const sh = [];
  // 1. Ringkasan
  let nilai = 0; for (const it of S.items.values()) if (!it.consignor) nilai += Math.max(0, (S.stock.get(it.id) || { qty: 0 }).qty) * (it.buy || 0);
  sh.push({ name: 'Ringkasan', cols: [34, 22], rows: [
    [TT(store)], ['Laporan Penjualan & Stok'], ['Periode', fmtDate(from) + ' – ' + fmtDate(to)], ['Dibuat', fmtTime(Date.now())], [],
    [H('Angka utama'), H('Nilai')],
    ['Omzet (Rp)', N(cur.omzet)], ['Untung kotor (Rp)', N(cur.laba)], ['Marjin (%)', cur.omzet ? Math.round(cur.laba / cur.omzet * 100) : 0],
    ['Jumlah transaksi', N(cur.trx)], ['Rata-rata per transaksi (Rp)', N(cur.trx ? Math.round(cur.omzet / cur.trx) : 0)],
    ['Jenis barang terdaftar', N(S.items.size)], ['Uang di barang / modal stok (Rp)', N(Math.round(nilai))], [],
    ['Catatan: untung kotor = harga jual − harga beli, belum dikurangi biaya (listrik, sewa, dll).'],
  ] });
  // 2. Terlaris
  sh.push({ name: 'Terlaris', freeze: 1, cols: [6, 36, 22, 14, 16, 16], rows: [
    [H('No'), H('Barang'), H('Terjual'), H('Terjual (satuan ecer)'), H('Omzet (Rp)'), H('Untung (Rp)')],
    ...ranked.map((x, i) => { const it = S.items.get(x.id); return [i + 1, x.name, it ? fmtQty(it, x.q) : x.q + ' ' + x.unit, N(x.q), N(x.omz), N(Math.round(x.laba))]; }),
  ] });
  // 3. Penjualan (rinci)
  const rowsJ = [[H('Tanggal'), H('Jam'), H('No. transaksi'), H('Barang'), H('Satuan'), H('Jumlah'), H('Harga'), H('Subtotal'), H('Modal per satuan'), H('Untung'), H('Cara bayar')]];
  [...list].sort((a, b) => a.ts - b.ts).forEach(s => s.lines.forEach(l => rowsJ.push([XD(s.ts), hhmm(s.ts), s.id.slice(0, 6).toUpperCase(), l.name, l.unit, N(l.qty), N(l.price), N(l.qty * l.price), N(Math.round(l.cost)), N(Math.round((l.price - l.cost) * l.qty)), payLabel(s)])));
  sh.push({ name: 'Penjualan', freeze: 1, cols: [12, 8, 14, 36, 10, 9, 12, 14, 16, 14, 20], rows: rowsJ });
  // 4. Barang masuk
  const rowsM = [[H('Tanggal'), H('Jam'), H('Barang'), H('Satuan'), H('Jumlah'), H('Harga beli per satuan'), H('Total beli'), H('Kedaluwarsa')]];
  const ins = []; for (const evs of S.evBy.values()) for (const e of evs) if (e.kind === 'IN' && e.ts >= t0 && e.ts < t1) ins.push(e);
  ins.sort((a, b) => a.ts - b.ts).forEach(e => { const it = S.items.get(e.itemId); if (it) rowsM.push([XD(e.ts), hhmm(e.ts), it.name, e.unit, N(e.uq), N(e.cost || 0), N((e.cost || 0) * e.uq), XDS(e.exp)]); });
  sh.push({ name: 'Barang Masuk', freeze: 1, cols: [12, 8, 36, 10, 9, 20, 14, 14], rows: rowsM });
  // 5. Stok sekarang
  const rowsS = [[H('Barcode'), H('Nama barang'), H('Kategori'), H('Satuan ecer'), H('Stok (satuan ecer)'), H('Stok (dus/pak/ecer)'), H('Harga beli'), H('Harga ecer'), H('Isi pak'), H('Harga pak'), H('Isi dus'), H('Harga dus'), H('Nilai modal'), H('Stok minimum'), H('Kedaluwarsa terdekat')]];
  for (const { it } of S.list) {
    const st = S.stock.get(it.id) || { qty: 0, batches: [] }; const near = st.batches.find(b => b.exp);
    rowsS.push([it.barcode || '', it.name, it.cat || '', it.uS, N(st.qty), fmtQty(it, st.qty), N(it.buy || 0), N(it.pS || 0), it.midQty ? N(it.midQty) : '', it.midQty ? N(it.pM || 0) : '', it.bigQty ? N(it.bigQty) : '', it.bigQty ? N(it.pB || 0) : '', N(Math.round(Math.max(0, st.qty) * (it.buy || 0))), N(it.min || 0), near ? XDS(near.exp) : '']);
  }
  sh.push({ name: 'Stok', freeze: 1, cols: [16, 36, 14, 10, 12, 20, 11, 11, 8, 11, 8, 11, 13, 10, 14], rows: rowsS });
  // 6. Per kiriman (kedaluwarsa)
  const rowsE = [[H('Barang'), H('Kedaluwarsa'), H('Jumlah'), H('Jumlah (satuan ecer)'), H('Sisa hari'), H('Status'), H('Nilai modal')]]; const exp = [];
  for (const it of S.items.values()) { const st = S.stock.get(it.id); if (st) for (const b of st.batches) if (b.exp) exp.push({ it, b, d: daysTo(b.exp) }); }
  exp.sort((a, b) => (a.b.exp < b.b.exp ? -1 : 1)).forEach(({ it, b, d }) => rowsE.push([it.name, XDS(b.exp), fmtQty(it, b.qty), N(b.qty), N(d), d < 0 ? 'Sudah lewat' : d <= 30 ? '≤30 hari' : d <= 90 ? '≤90 hari' : 'Aman', N(Math.round(b.qty * (it.buy || 0)))]));
  sh.push({ name: 'Kedaluwarsa', freeze: 1, cols: [36, 14, 20, 18, 10, 14, 14], rows: rowsE });
  // 7. Daftar belanja
  const rowsB = [[H('Barang'), H('Stok sekarang'), H('Stok minimum'), H('Usulan beli'), H('Usulan (satuan ecer)'), H('Perkiraan biaya')]];
  for (const { it } of S.list) { if (!(it.min > 0)) continue; const q = (S.stock.get(it.id) || { qty: 0 }).qty; if (q <= it.min) { const need = Math.max(1, it.min * 2 - q); rowsB.push([it.name, fmtQty(it, q), fmtQty(it, it.min), fmtQty(it, need), N(need), N(Math.round(need * (it.buy || 0)))]); } }
  sh.push({ name: 'Daftar Belanja', freeze: 1, cols: [36, 20, 18, 20, 20, 16], rows: rowsB });
  // 8-9. Tren (tetap ada walau riwayat transaksi sudah ditutup)
  const T = getTrend(); const MT = monthTotals(T);
  const mk = Object.keys(MT).sort();
  sh.push({ name: 'Tren Bulanan', freeze: 1, cols: [12, 16, 16, 12, 14, 16, 16], rows: [
    [H('Bulan'), H('Omzet (Rp)'), H('Untung (Rp)'), H('Transaksi'), H('Hari berjualan'), H('vs bulan lalu (%)'), H('vs tahun lalu (%)')],
    ...mk.map(k => { const e = MT[k], p = MT[prevMonth(k)], y = MT[prevYear(k)];
      return [k, N(e[0]), N(Math.round(e[1])), N(e[2]), N(e[3]), p && p[0] ? N(Math.round((e[0] - p[0]) / p[0] * 100)) : '', y && y[0] ? N(Math.round((e[0] - y[0]) / y[0] * 100)) : '']; }),
  ] });
  const rowsTB = [[H('Bulan'), H('Barang'), H('Terjual (satuan ecer)'), H('Omzet (Rp)'), H('Untung (Rp)')]];
  for (const k of Object.keys(T.months).sort()) Object.values(T.months[k]).sort((a, b) => b[2] - a[2]).forEach(v => rowsTB.push([k, v[0], N(v[1]), N(v[2]), N(Math.round(v[3]))]));
  sh.push({ name: 'Tren Barang Bulanan', freeze: 1, cols: [12, 36, 20, 16, 16], rows: rowsTB });
  // Uang tunai & kasbon periode
  const kr = kasReport(from, to);
  sh.push({ name: 'Tunai dan Kasbon', cols: [48, 18, 18, 18, 18], rows: [
    [TT('Uang tunai & kasbon'), ''], ['Periode', fmtDate(from) + ' – ' + fmtDate(to)], [],
    [H('Keterangan'), H('Jumlah (Rp)')],
    ['Omzet penjualan', N(kr.omzet)], ['  dicatat sebagai kasbon', N(kr.kasbon)], ['  dibayar lewat QRIS', N(kr.qris)], ['Uang tunai dari penjualan', N(kr.tunai)],
    ['Pembayaran kasbon diterima (tunai)', N(kr.bayar - kr.returKasbon - kr.bayarQris)], ['Uang return dikembalikan ke pembeli (−)', N(kr.returTunai)], ['Uang kembali dari supplier (+)', N(kr.supUang)], ['Total uang tunai masuk (di laci)', N(kr.uangMasuk)], ['Bayar pembelian ke supplier, tunai langsung (−)', N(kr.beli.tunai)], ['Cicilan / pelunasan hutang supplier (−)', N(kr.beli.lunas)], ['Pengeluaran warung, tunai (−)', N(kr.biaya.tunai)], ['Setoran barang titipan, tunai (−)', N(kr.titip.tunai)], ['Sisa uang tunai setelah dikurangi pembayaran', N(kr.sisaTunai)], ['Dibayar ke supplier lewat transfer/QRIS (tidak mengurangi laci)', N(kr.beli.transfer)], ['Hutang supplier belum dibayar (akhir periode)', N(kr.beli.hutangAkhir)], ['Uang masuk lewat QRIS (penjualan + bayar kasbon)', N(kr.totalQris)], [],
    ['Kasbon awal periode', N(kr.awal)], ['Kasbon baru dari penjualan', N(kr.kasbon)], ['Utang dicatat manual', N(kr.manual)], ['Dibayar (termasuk potongan return)', N(kr.bayar)], ['Kasbon akhir periode', N(kr.akhir)], [],
    [H('Tanggal'), H('Tunai jual'), H('Bayar kasbon'), H('Kasbon baru'), H('QRIS masuk')],
    ...kr.days.map(d => [d.d, N(d.tunai), N(d.bayar), N(d.kasbon + d.manual), N(d.qris)]),
  ] });
  sh.splice(1, 0, ...profitSheets(from, to), lossSheet(from, to), consSheet(from, to));
  // Pembelian dan hutang supplier
  const pl = purchasesIn(from, to).slice().sort((a, b) => a.ts - b.ts);
  sh.push({ name: 'Pembelian', freeze: 1, cols: [12, 8, 26, 12, 16, 16, 16, 14, 14, 50], rows: [
    [H('Tanggal'), H('Jam'), H('Supplier'), H('Cara bayar'), H('Total (Rp)'), H('Sudah dibayar (Rp)'), H('Sisa hutang (Rp)'), H('Jatuh tempo'), H('Status'), H('Barang')],
    ...pl.map(p => [XD(p.ts), hhmm(p.ts), p.supplier || '-', p.pay === 'TUNAI' ? 'Tunai' : 'Tempo', N(p.total), N(paidSum(p)), N(sisaOf(p)), p.due ? fmtDate(p.due) : '', sisaOf(p) === 0 ? 'Lunas' : 'Belum lunas', p.lines.map(l => l.name + ' ×' + l.qty + ' ' + l.unit).join(', ')]),
  ] });
  // Return barang
  const rl = returnsIn(from, to).slice().sort((a, b) => a.ts - b.ts);
  sh.push({ name: 'Return', freeze: 1, cols: [12, 8, 12, 34, 10, 9, 10, 16, 26, 24, 28], rows: [
    [H('Tanggal'), H('Jam'), H('Jenis'), H('Barang'), H('Jumlah'), H('Satuan'), H('Kondisi'), H('Nilai (Rp)'), H('Pelanggan / Supplier'), H('Penyelesaian'), H('Catatan')],
    ...rl.map(r => { const d = new Date(r.ts); return [dstr(d), pad(d.getHours()) + ':' + pad(d.getMinutes()), r.type === 'CUST' ? 'Dari pembeli' : 'Ke supplier', r.name, N(r.qty), r.unit, r.type === 'CUST' ? (r.cond === 'RUSAK' ? 'Rusak' : 'Bagus') : '-', N(r.value), r.type === 'CUST' ? (r.custId && S.cust.get(r.custId) ? S.cust.get(r.custId).name : '-') : (r.supplier || '-'), retLabel[r.pay], r.note || '']; }),
  ] });
  // 10-11. Kasbon pelanggan
  const cl = [...S.cust.values()].map(c => ({ c, bal: custBal(c.id) })).sort((a, b) => b.bal - a.bal);
  sh.push({ name: 'Kasbon', freeze: 1, cols: [28, 18, 16, 16, 16, 16], rows: [
    [H('Pelanggan'), H('No. HP'), H('Total utang (Rp)'), H('Total dibayar (Rp)'), H('Sisa (Rp)'), H('Catatan terakhir')],
    ...cl.map(({ c, bal }) => { const e = S.ledger.filter(x => x.custId === c.id); const u = e.filter(x => x.type === 'UTANG').reduce((s, x) => s + x.amount, 0); const last = e.reduce((m, x) => Math.max(m, x.ts), 0);
      return [c.name, c.phone || '', N(u), N(u - bal), N(bal), last ? XD(last) : '']; }),
    [], [TT('Total belum dibayar'), '', '', '', N(cl.reduce((s, x) => s + x.bal, 0))],
  ] });
  const rowsK = [[H('Tanggal'), H('Jam'), H('Pelanggan'), H('Jenis'), H('Jumlah (Rp)'), H('Catatan')]];
  S.ledger.slice().sort((a, b) => a.ts - b.ts).forEach(e => { const c = S.cust.get(e.custId); rowsK.push([XD(e.ts), hhmm(e.ts), c ? c.name : '(dihapus)', e.type === 'UTANG' ? 'Utang' : 'Bayar', N(e.amount), e.note || '']); });
  sh.push({ name: 'Mutasi Kasbon', freeze: 1, cols: [12, 8, 28, 10, 16, 40], rows: rowsK });
  return sh;
}
function exportExcel() {
  const [from, to] = lpRange();
  const name = ((S.meta.storeName || 'toko').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'toko');
  downloadBlob(xlsxBlob(buildWorkbook(from, to)), `laporan-${name}-${from}-sd-${to}.xlsx`);
  toast('File Excel diunduh. Buka dengan Excel atau Google Sheets.', 4500);
}

/* ---------- Tutup periode ---------- */
const earliestSale = () => S.sales.reduce((m, s) => Math.min(m, s.ts), Date.now());
function periodAge() {
  const ref = S.meta.lastClose || (S.sales.length ? earliestSale() : null);
  return ref ? { days: Math.floor((Date.now() - ref) / 864e5), fromClose: !!S.meta.lastClose } : null;
}
async function closePeriod(from, to) {
  const cutoff = Date.now(); const sum = sumSales(salesIn(from, to));
  const opening = [];
  for (const it of S.items.values()) {
    const st = S.stock.get(it.id) || { batches: [], short: 0 };
    for (const b of st.batches) opening.push({ id: uid(), ts: cutoff, itemId: it.id, q: b.qty, exp: b.exp, kind: 'OPEN', unit: it.uS, uq: b.qty, cost: it.buy });
    if (st.short > 0) opening.push({ id: uid(), ts: cutoff, itemId: it.id, q: -st.short, exp: null, kind: 'OPEN', unit: it.uS, uq: st.short });
  }
  await consClosePeriod(from, to);
  const closed = [...(S.meta.closed || []), { from, to, at: cutoff, omzet: sum.omzet, laba: sum.laba, trx: sum.trx }];
  const trend = getTrend(); // ringkasan lama + seluruh penjualan periode ini, sebelum riwayat dihapus
  await commit([{ s: 'events', clear: true }, { s: 'sales', clear: true }, { s: 'returns', clear: true }, ...expensesIn(from, to).map(e => ({ s: 'expenses', del: e.id })), ...S.purchases.filter(p => p.pay === 'TUNAI' || p.paid).map(p => ({ s: 'purchases', del: p.id })),
    ...opening.map(e => ({ s: 'events', put: e })),
    { s: 'meta', put: { key: 'trend', value: trend } },
    { s: 'meta', put: { key: 'closed', value: closed } }, { s: 'meta', put: { key: 'lastClose', value: cutoff } }]);
  await loadAll();
  return { opening: opening.length, sum };
}
function tutupDialog() {
  const from = S.sales.length ? dstr(new Date(earliestSale())) : todayStr(), to = todayStr();
  const nEv = [...S.evBy.values()].reduce((s, a) => s + a.length, 0); const sum = sumSales(salesIn(from, to));
  modal(`<h3>Tutup periode</h3>
    <p class="muted">Periode ${fmtDate(from)} – ${fmtDate(to)}: <b>${sum.trx}</b> transaksi, omzet <b>${rp(sum.omzet)}</b>.</p>
    <div class="card" style="font-size:14px"><b>Yang terjadi:</b>
      <ol style="padding-left:20px;margin:6px 0">
        <li>Arsip lengkap (Excel) dan cadangan data diunduh dulu.</li>
        <li>Stok tiap barang <b>dan tanggal kedaluwarsanya tetap</b>, dicatat sebagai "stok awal" periode baru.</li>
        <li><b>Ringkasan tren</b> (omzet per hari, jam ramai, penjualan tiap barang per bulan) disimpan kecil-kecil, jadi layar Tren tetap terbaca.</li>
        <li>Riwayat penjualan dan barang masuk lama dihapus dari HP (${S.sales.length} penjualan, ${nEv} catatan) supaya memori ringan.</li>
        <li>Daftar barang, harga, dan stok minimum <b>tidak berubah</b>.</li></ol></div>
    <button class="btn pri full" id="dl">① Unduh arsip Excel + cadangan</button>
    <p class="muted" id="dls" style="margin-top:6px">Kalau HP bertanya izin mengunduh lebih dari satu file, pilih Izinkan.</p>
    <label style="display:flex;gap:10px;align-items:center;margin-top:8px"><input type="checkbox" id="ok" disabled style="width:24px;min-height:24px"> Saya sudah menyimpan kedua file</label>
    <button class="btn red full" id="go" disabled style="margin-top:12px">② Tutup periode & hapus riwayat lama</button>
    <button class="btn ghost full" id="no" style="margin-top:8px">Batal</button>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      $('#dl', m).onclick = async () => {
        try {
          const nm = ((S.meta.storeName || 'toko').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'toko');
          downloadBlob(xlsxBlob(buildWorkbook(from, to)), `arsip-${nm}-${from}-sd-${to}.xlsx`);
          await new Promise(r => setTimeout(r, 700));
          await exportBackup();
          $('#dls', m).textContent = 'Dua file sudah diunduh: arsip Excel dan cadangan (.json). Cek folder Unduhan, lalu simpan di tempat aman.';
          $('#ok', m).disabled = false;
        } catch (e) { toast('Gagal mengunduh: ' + e.message, 6000); }
      };
      $('#ok', m).onchange = e => { $('#go', m).disabled = !e.target.checked; };
      $('#go', m).onclick = async () => {
        if (!(await ask('Hapus riwayat lama dan mulai periode baru? Stok tetap. Tidak bisa dibatalkan (kecuali dari file cadangan).', 'Tutup periode', true))) return;
        try { const r = await closePeriod(from, to); close(); toast(`Periode ditutup ✅ ${r.opening} catatan stok awal dibuat.`, 5000); render(); }
        catch (e) { toast('Gagal menutup periode: ' + e.message, 7000); }
      };
    },
  });
}
