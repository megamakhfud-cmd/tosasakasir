'use strict';
/* ===== Laporan periode & cetak (dihitung di HP, tanpa server) ===== */
const LP = { mode: 'bulan', from: '', to: '', sort: 'qty' };
const TOP_N = 20;
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return dstr(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5) + 1;
const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);

function lpRange() {
  const t = todayStr();
  if (LP.mode === 'hari') return [t, t];
  if (LP.mode === '7') return [addDays(t, -6), t];
  if (LP.mode === 'bulan') return [t.slice(0, 8) + '01', t];
  if (LP.mode === '2bulan') return [addDays(addMonths(t, -2), 1), t];
  let f = LP.from || t, e = LP.to || t; if (f > e) [f, e] = [e, f];
  return [f, e];
}
function salesIn(from, to) {
  const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5;
  return S.sales.filter(s => !s.void && s.ts >= t0 && s.ts < t1);
}
const sumSales = list => ({
  omzet: list.reduce((s, x) => s + x.total, 0),
  laba: list.reduce((s, x) => s + x.lines.reduce((a, l) => a + (l.price - l.cost) * l.qty, 0), 0),
  trx: list.length,
});

function buildReport(from, to) {
  const list = salesIn(from, to); const cur = sumSales(list);
  const len = daysBetween(from, to);
  const prev = sumSales(salesIn(addDays(from, -len), addDays(from, -1)));

  // per hari (atau per minggu kalau periode panjang)
  const step = len > 70 ? 7 : 1; const bars = [];
  const byDay = new Map();
  for (const s of list) { const k = dstr(new Date(s.ts)); byDay.set(k, (byDay.get(k) || 0) + s.total); }
  for (let i = 0; i < len; i += step) {
    let v = 0; for (let j = 0; j < step && i + j < len; j++) v += byDay.get(addDays(from, i + j)) || 0;
    bars.push({ d: addDays(from, i), v });
  }

  // per barang
  const m = new Map(); let noCostLines = 0;
  for (const s of list) for (const l of s.lines) {
    let e = m.get(l.itemId); if (!e) { e = { id: l.itemId, name: l.name, q: 0, omz: 0, laba: 0, unit: l.unit }; m.set(l.itemId, e); }
    e.q += l.qty * l.n; e.omz += l.qty * l.price; e.laba += (l.price - l.cost) * l.qty;
    if (!(l.cost > 0)) noCostLines++;
  }
  const items = [...m.values()];
  const key = { qty: 'q', omz: 'omz', laba: 'laba' }[LP.sort] || 'q';
  items.sort((a, b) => b[key] - a[key]);
  const top = items.slice(0, TOP_N);

  // daftar belanja (usulan: isi sampai 2x stok minimum)
  const buy = [];
  for (const it of S.items.values()) {
    if (!(it.min > 0)) continue; const st = S.stock.get(it.id) || { qty: 0 };
    if (st.qty <= it.min) { const need = Math.max(1, it.min * 2 - st.qty); buy.push({ it, qty: st.qty, need, cost: need * (it.buy || 0), ratio: st.qty / it.min }); }
  }
  buy.sort((a, b) => a.ratio - b.ratio);

  // kedaluwarsa <= 30 hari / lewat
  const exp = []; let rugi = 0;
  for (const it of S.items.values()) {
    const st = S.stock.get(it.id); if (!st) continue;
    for (const b of st.batches) if (b.exp) { const d = daysTo(b.exp); if (d <= 30) { exp.push({ it, exp: b.exp, qty: b.qty, days: d }); if (d < 0) rugi += b.qty * (it.buy || 0); } }
  }
  exp.sort((a, b) => (a.exp < b.exp ? -1 : 1));

  // stok habis & mengendap
  const sold = new Set(m.keys()); const habis = []; const idle = []; let nilai = 0;
  for (const it of S.items.values()) {
    const q = (S.stock.get(it.id) || { qty: 0 }).qty; if (!it.consignor) nilai += Math.max(0, q) * (it.buy || 0);
    if (q <= 0) habis.push(it); else if (!sold.has(it.id)) idle.push({ it, qty: q, val: q * (it.buy || 0) });
  }
  idle.sort((a, b) => b.val - a.val);
  const kas = kasReport(from, to), ret = returReport(from, to);
  return { kas, ret, from, to, len, cur, prev, bars, top, totalItems: items.length, noCostLines, buy, exp, rugi, habis, idle, nilai };
}

const delta = (a, b) => (b > 0 ? ((a >= b ? '▲ ' : '▼ ') + Math.abs(Math.round((a - b) / b * 100)) + '% dari periode sebelumnya') : 'periode sebelumnya belum ada data');

function kasHTML(k) {
  const ada = k.omzet || k.titip.total || k.biaya.total || k.beli.keluar || k.beli.transfer || k.beli.hutangAkhir || k.totalQris || k.supUang || k.returTunai || k.bayar || k.manual || k.akhir || k.awal;
  if (!ada) return `<h3>Uang Tunai & Kasbon</h3><p class="muted">Belum ada data pada periode ini.</p>`;
  const lim = kasbonLimit();
  return `<h3>Uang Tunai & Kasbon</h3>
  <div class="tw"><table class="rt"><tbody>
    <tr><td>Omzet penjualan</td><td class="n">${rp(k.omzet)}</td></tr>
    <tr><td>&nbsp;&nbsp;− dicatat sebagai kasbon (${k.trxKasbon} transaksi)</td><td class="n">${rp(k.kasbon)}</td></tr>
    ${k.qris ? `<tr><td>&nbsp;&nbsp;− dibayar lewat QRIS</td><td class="n">${rp(k.qris)}</td></tr>` : ''}
    <tr><td><b>Uang tunai dari penjualan</b></td><td class="n"><b>${rp(k.tunai)}</b></td></tr>
    <tr><td>+ Pembayaran kasbon diterima (${k.nBayar}×)</td><td class="n">${rp(k.bayar - k.returKasbon - k.bayarQris)}</td></tr>
    ${k.returTunai ? `<tr><td>− Uang return dikembalikan ke pembeli</td><td class="n">${rp(k.returTunai)}</td></tr>` : ''}
    ${k.supUang ? `<tr><td>+ Uang kembali dari supplier (return)</td><td class="n">${rp(k.supUang)}</td></tr>` : ''}
    <tr><td><b>Total uang tunai masuk (di laci)</b></td><td class="n"><b>${rp(k.uangMasuk)}</b></td></tr>
    ${k.beli.keluar ? `<tr><td>− Bayar pembelian ke supplier (tunai${k.beli.lunas ? ': langsung/DP ' + rp(k.beli.tunai) + ' + cicilan/pelunasan ' + rp(k.beli.lunas) : ''})</td><td class="n">${rp(k.beli.keluar)}</td></tr>` : ''}
    ${k.biaya.tunai ? `<tr><td>− Pengeluaran warung (tunai)</td><td class="n">${rp(k.biaya.tunai)}</td></tr>` : ''}
    ${k.titip.tunai ? `<tr><td>− Setoran barang titipan (tunai)</td><td class="n">${rp(k.titip.tunai)}</td></tr>` : ''}
    ${k.beli.keluar || k.biaya.tunai || k.titip.tunai ? `<tr><td><b>Sisa uang tunai setelah dikurangi pembayaran</b></td><td class="n"><b>${rp(k.sisaTunai)}</b></td></tr>` : ''}
    ${k.beli.transfer ? `<tr><td>Dibayar ke supplier lewat transfer/QRIS <small class="muted">(tidak mengurangi uang tunai di laci)</small></td><td class="n">${rp(k.beli.transfer)}</td></tr>` : ''}
    ${k.beli.hutangAkhir ? `<tr><td>Hutang supplier belum dibayar (akhir periode)</td><td class="n">${rp(k.beli.hutangAkhir)}</td></tr>` : ''}
    ${k.totalQris ? `<tr><td><b>Uang masuk lewat QRIS (ke rekening)</b><br><small class="muted">penjualan ${rp(k.qris)}${k.bayarQris ? ' + bayar kasbon ' + rp(k.bayarQris) : ''} · cocokkan dengan mutasi di aplikasi bank / dompet digital</small></td><td class="n"><b>${rp(k.totalQris)}</b></td></tr>` : ''}
  </tbody></table></div>
  <p class="muted">Kasbon: awal periode ${rp(k.awal)} + kasbon baru ${rp(k.kasbon + k.manual)}${k.manual ? ' (termasuk catatan manual ' + rp(k.manual) + ')' : ''} − dibayar${k.returKasbon ? ' (termasuk potongan return ' + rp(k.returKasbon) + ')' : ''} ${rp(k.bayar)} = <b>${rp(k.akhir)}</b> belum dibayar di akhir periode${k.cocok ? '' : ' ⚠️ (selisih hitungan, cek riwayat)'}.</p>
  ${k.days.length ? `<div class="tw"><table class="rt"><thead><tr><th>Tanggal</th><th class="n">Tunai jual</th>${k.totalQris ? '<th class="n">QRIS</th>' : ''}<th class="n">Bayar kasbon</th><th class="n">Kasbon baru</th></tr></thead><tbody>
    ${k.days.slice(-31).map(d => `<tr><td>${fmtDate(d.d)}</td><td class="n">${rp(d.tunai)}</td>${k.totalQris ? '<td class="n">' + rp(d.qris) + '</td>' : ''}<td class="n">${rp(d.bayar)}</td><td class="n">${rp(d.kasbon + d.manual)}</td></tr>`).join('')}
    </tbody></table></div>${k.days.length > 31 ? '<p class="muted">Menampilkan 31 hari terakhir. Semua hari ada di file Excel.</p>' : ''}` : ''}
  ${k.owing.length ? `<h4 style="margin:10px 0 4px">Pelanggan yang belum membayar (akhir periode)</h4><div class="tw"><table class="rt"><thead><tr><th>Pelanggan</th><th class="n">Sisa kasbon</th>${lim > 0 ? '<th class="n">Sisa batas</th>' : ''}</tr></thead><tbody>
    ${k.owing.slice(0, 15).map(x => `<tr><td>${esc(x.c.name)}</td><td class="n">${rp(x.bal)}</td>${lim > 0 ? `<td class="n">${rp(Math.max(0, lim - x.bal))}</td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td>Total (${k.owing.length} pelanggan)</td><td class="n">${rp(k.akhir)}</td>${lim > 0 ? '<td></td>' : ''}</tr></tfoot></table></div>${k.owing.length > 15 ? '<p class="muted">15 terbesar ditampilkan.</p>' : ''}` : ''}`;
}

function reportHTML(r) {
  const name = S.meta.storeName || 'Toko Saya';
  const maxBar = Math.max(1, ...r.bars.map(b => b.v));
  const topMax = Math.max(1, ...r.top.map(x => Math.max(0, x[{ qty: 'q', omz: 'omz', laba: 'laba' }[LP.sort] || 'q'])));
  const key = { qty: 'q', omz: 'omz', laba: 'laba' }[LP.sort] || 'q';
  const sortLabel = { qty: 'jumlah terjual', omz: 'omzet', laba: 'untung' }[LP.sort];
  const marjin = pct(r.cur.laba, r.cur.omzet);
  return `<div class="rpt">
  <div class="rhead"><div><b class="rname">${esc(name)}</b><div>Laporan Penjualan & Stok</div></div>
    <div class="rper">Periode<br><b>${fmtDate(r.from)} – ${fmtDate(r.to)}</b><br><small>${r.len} hari · dicetak ${fmtTime(Date.now())}</small></div></div>

  <div class="rsum">
    <div><small>Omzet</small><b>${rp(r.cur.omzet)}</b><em>${delta(r.cur.omzet, r.prev.omzet)}</em></div>
    <div><small>Untung kotor</small><b>${rp(r.cur.laba)}</b><em>${r.cur.omzet ? 'Marjin ' + marjin + '%' : '-'}</em></div>
    <div><small>Transaksi</small><b>${r.cur.trx.toLocaleString('id-ID')}</b><em>${r.cur.trx ? 'Rata-rata ' + rp(r.cur.omzet / r.cur.trx) : '-'}</em></div>
    <div><small>Uang di barang (modal)</small><b>${rp(r.nilai)}</b><em>${S.items.size.toLocaleString('id-ID')} jenis barang</em></div>
  </div>
  ${r.noCostLines ? `<p class="rwarn">⚠️ ${r.noCostLines} baris penjualan memakai barang yang harga belinya belum diisi, sehingga untungnya dihitung penuh. Isi harga beli di menu Barang agar untung lebih akurat.</p>` : ''}

  ${profitHTML(profitReport(r.from, r.to))}

  ${kasHTML(r.kas)}

  ${returHTML(r.ret)}

  <h3>Penjualan ${r.bars.length > 0 && r.len > 70 ? 'per minggu' : 'per hari'}</h3>
  ${r.cur.trx ? `<div class="rbars">${r.bars.map(b => `<i style="height:${Math.max(2, Math.round(b.v / maxBar * 100))}%" title="${fmtDate(b.d)}: ${rp(b.v)}"></i>`).join('')}</div>
  <div class="rbl"><span>${fmtDate(r.bars[0].d)}</span><span>tertinggi ${rp(maxBar)}</span><span>${fmtDate(r.to)}</span></div>` : '<p class="muted">Belum ada penjualan pada periode ini.</p>'}

  <h3>${TOP_N} Barang Terlaris <small>(urut ${sortLabel})</small></h3>
  ${r.top.length ? `<div class="tw"><table class="rt"><thead><tr><th>#</th><th>Barang</th><th class="n q">Terjual</th><th class="n">Omzet</th><th class="n">Untung</th></tr></thead><tbody>
    ${r.top.map((x, i) => { const it = S.items.get(x.id); const q = it ? fmtQty(it, x.q) : x.q + ' ' + x.unit;
      return `<tr><td>${i + 1}</td><td>${esc(x.name)}<span class="rbar"><i style="width:${Math.max(2, Math.round(Math.max(0, x[key]) / topMax * 100))}%"></i></span></td><td class="n q">${esc(q)}</td><td class="n">${rp(x.omz)}</td><td class="n">${rp(x.laba)}</td></tr>`; }).join('')}
    </tbody></table></div>${r.totalItems > TOP_N ? `<p class="muted">Ditampilkan ${TOP_N} dari ${r.totalItems} barang yang terjual.</p>` : ''}` : '<p class="muted">Belum ada barang terjual.</p>'}

  <h3>Daftar Belanja (usulan) <small>${r.buy.length} barang di bawah stok minimum</small></h3>
  ${r.buy.length ? `<div class="tw"><table class="rt"><thead><tr><th>Barang</th><th class="n">Sisa</th><th class="n">Usulan beli</th><th class="n">Perkiraan biaya</th></tr></thead><tbody>
    ${r.buy.slice(0, 30).map(x => `<tr><td>${esc(x.it.name)}</td><td class="n">${esc(fmtQty(x.it, x.qty))}</td><td class="n">${esc(fmtQty(x.it, x.need))}</td><td class="n">${x.it.buy ? rp(x.cost) : '-'}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="3">Perkiraan total</td><td class="n">${rp(r.buy.reduce((s, x) => s + x.cost, 0))}</td></tr></tfoot></table></div>
    <p class="muted">Usulan = isi kembali sampai 2× stok minimum. Sesuaikan dengan kebutuhan.${r.buy.length > 30 ? ' Menampilkan 30 teratas.' : ''}</p>` : '<p class="muted">✅ Tidak ada barang di bawah stok minimum (atau stok minimum belum diisi).</p>'}

  <h3>Kedaluwarsa ≤30 hari / sudah lewat</h3>
  ${r.exp.length ? `<div class="tw"><table class="rt"><thead><tr><th>Barang</th><th>ED</th><th class="n">Jumlah</th><th class="n">Status</th></tr></thead><tbody>
    ${r.exp.slice(0, 30).map(x => `<tr><td>${esc(x.it.name)}</td><td>${fmtDate(x.exp)}</td><td class="n">${esc(fmtQty(x.it, x.qty))}</td><td class="n">${x.days < 0 ? '<b class="rbad">Lewat ' + (-x.days) + ' hr</b>' : x.days + ' hr lagi'}</td></tr>`).join('')}
    </tbody></table></div>${r.rugi ? `<p class="rwarn">Perkiraan rugi barang yang sudah lewat (modal): <b>${rp(r.rugi)}</b></p>` : ''}` : '<p class="muted">✅ Tidak ada barang yang akan kedaluwarsa dalam 30 hari.</p>'}

  <h3>Stok Habis <small>(${r.habis.length})</small></h3>
  <p>${r.habis.length ? esc(r.habis.slice(0, 40).map(i => i.name).join(', ')) + (r.habis.length > 40 ? ' …dan ' + (r.habis.length - 40) + ' lainnya' : '') : '<span class="muted">Tidak ada.</span>'}</p>

  <h3>Stok Mengendap <small>(ada stok, tidak terjual di periode ini)</small></h3>
  ${r.idle.length ? `<div class="tw"><table class="rt"><thead><tr><th>Barang</th><th class="n">Stok</th><th class="n">Nilai modal</th></tr></thead><tbody>
    ${r.idle.slice(0, 10).map(x => `<tr><td>${esc(x.it.name)}</td><td class="n">${esc(fmtQty(x.it, x.qty))}</td><td class="n">${x.it.buy ? rp(x.val) : '-'}</td></tr>`).join('')}
    </tbody></table></div><p class="muted">${r.idle.length} barang tidak terjual; 10 modal terbesar ditampilkan.${r.len < 30 ? ' Periode pendek, hasil ini kurang bermakna.' : ''}</p>` : '<p class="muted">Semua barang yang punya stok terjual di periode ini.</p>'}
  <p class="rfoot">Dibuat oleh ${APP_NAME} · angka dihitung dari data yang tercatat di HP ini. Untung kotor = harga jual − harga beli, belum dikurangi pengeluaran warung; lihat bagian Untung Bersih.</p>
  </div>`;
}

function viewLaporan() {
  const [from, to] = lpRange();
  const modes = [['hari', 'Hari ini'], ['7', '7 hari'], ['bulan', 'Bulan ini'], ['2bulan', '2 bulan'], ['atur', 'Atur tanggal']];
  $('#view').innerHTML = `<div class="noprint">
    <h2>Laporan</h2>
    <div class="chips">${modes.map(m => `<button data-m="${m[0]}" class="${LP.mode === m[0] ? 'on' : ''}">${m[1]}</button>`).join('')}</div>
    ${LP.mode === 'atur' ? `<div class="grid2"><div><label>Dari</label><input id="lf" type="date" value="${from}"></div><div><label>Sampai</label><input id="lt" type="date" value="${to}"></div></div>` : ''}
    <div class="grid2"><div><label>Urutkan barang terlaris menurut</label><select id="ls"><option value="qty" ${LP.sort === 'qty' ? 'selected' : ''}>Jumlah terjual</option><option value="omz" ${LP.sort === 'omz' ? 'selected' : ''}>Omzet</option><option value="laba" ${LP.sort === 'laba' ? 'selected' : ''}>Untung</option></select></div>
      <div><label>Nama toko di kop laporan</label><input id="ln" value="${esc(S.meta.storeName || '')}" placeholder="mis. Dinar Mart"></div></div>
    <div class="row" style="margin:12px 0"><button class="btn pri" id="prn">🖨️ Cetak / PDF</button><button class="btn ghost" id="xls">📊 Unduh Excel</button><button class="btn ghost" id="trn">📈 Lihat Tren</button></div>
    <button class="btn ghost full" id="plh" style="margin-bottom:8px">📋 Daftar produk, opname & harga ke WhatsApp</button>
    <button class="btn ghost full" id="taxset" style="margin-bottom:12px">⚙️ Atur pajak & zakat</button></div>
    <div id="rpt">${reportHTML(buildReport(from, to))}</div>`;
  $$('[data-m]').forEach(b => b.onclick = () => { LP.mode = b.dataset.m; if (LP.mode === 'atur' && !LP.from) { LP.from = from; LP.to = to; } viewLaporan(); });
  const lf = $('#lf'), lt = $('#lt');
  if (lf) { lf.onchange = () => { LP.from = lf.value; viewLaporan(); }; lt.onchange = () => { LP.to = lt.value; viewLaporan(); }; }
  $('#ls').onchange = e => { LP.sort = e.target.value; viewLaporan(); };
  $('#ln').onchange = async e => { await setMeta('storeName', e.target.value.trim()); viewLaporan(); };
  $('#xls').onclick = exportExcel;
  $('#trn').onclick = () => go('tren');
  $('#plh').onclick = () => go('pilih');
  $('#taxset').onclick = () => taxDialog(viewLaporan);
  $('#prn').onclick = () => {
    const old = document.title; document.title = 'Laporan ' + (S.meta.storeName || APP_NAME) + ' ' + fmtDate(from).replace(/\//g, '-') + ' sd ' + fmtDate(to).replace(/\//g, '-');
    const back = () => { document.title = old; window.removeEventListener('afterprint', back); };
    window.addEventListener('afterprint', back); setTimeout(back, 60000);
    window.print();
  };
}
