'use strict';
/* ===== Tren penjualan: ringkasan kecil yang tetap ada setelah riwayat transaksi dihapus =====
   Bentuk ringkasan:
   days   : { 'YYYY-MM-DD': [omzet, untung, transaksi] }
   wh     : 168 angka (7 hari × 24 jam) = jumlah transaksi
   months : { 'YYYY-MM': { idBarang: [nama, jumlahEcer, omzet, untung] } } */
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const monthLabel = k => BLN[+k.slice(5, 7) - 1] + ' ' + k.slice(2, 4);
const emptyTrend = () => ({ days: {}, wh: new Array(168).fill(0), months: {} });

function aggSales(list) {
  const t = emptyTrend();
  for (const s of list) {
    if (s.void) continue;
    const d = new Date(s.ts), day = dstr(d), mk = day.slice(0, 7);
    const dd = t.days[day] || (t.days[day] = [0, 0, 0]);
    dd[0] += s.total; dd[1] += s.lines.reduce((a, l) => a + (l.price - l.cost) * l.qty, 0); dd[2]++;
    t.wh[d.getDay() * 24 + d.getHours()]++;
    const mo = t.months[mk] || (t.months[mk] = {});
    for (const l of s.lines) {
      const e = mo[l.itemId] || (mo[l.itemId] = [l.name, 0, 0, 0]);
      e[1] += l.qty * l.n; e[2] += l.qty * l.price; e[3] += (l.price - l.cost) * l.qty;
    }
  }
  return t;
}
function mergeTrend(a, b) {
  const t = emptyTrend();
  for (const src of [a || emptyTrend(), b || emptyTrend()]) {
    for (const [k, v] of Object.entries(src.days || {})) { const e = t.days[k] || (t.days[k] = [0, 0, 0]); e[0] += v[0]; e[1] += v[1]; e[2] += v[2]; }
    (src.wh || []).forEach((n, i) => { t.wh[i] += n; });
    for (const [mk, items] of Object.entries(src.months || {})) {
      const mo = t.months[mk] || (t.months[mk] = {});
      for (const [id, v] of Object.entries(items)) { const e = mo[id] || (mo[id] = [v[0], 0, 0, 0]); e[0] = v[0]; e[1] += v[1]; e[2] += v[2]; e[3] += v[3]; }
    }
  }
  return t;
}
// ringkasan tersimpan + transaksi periode berjalan
const getTrend = () => mergeTrend(S.meta.trend, aggSales(S.sales));

function monthTotals(t) {
  const m = {};
  for (const [day, v] of Object.entries(t.days)) { const k = day.slice(0, 7); const e = m[k] || (m[k] = [0, 0, 0, 0]); e[0] += v[0]; e[1] += v[1]; e[2] += v[2]; e[3]++; }
  return m;
}
function weekTotals(t) {
  const w = {};
  for (const [day, v] of Object.entries(t.days)) {
    const dow = (new Date(day + 'T00:00:00').getDay() + 6) % 7; const k = addDays(day, -dow);
    const e = w[k] || (w[k] = [0, 0, 0]); e[0] += v[0]; e[1] += v[1]; e[2] += v[2];
  }
  return w;
}
const shortRp = n => (n >= 1e9 ? (n / 1e9).toFixed(1) + 'M' : n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + 'jt' : n >= 1e3 ? Math.round(n / 1e3) + 'rb' : String(Math.round(n)));
const chg = (a, b) => (b > 0 ? (a >= b ? '<b class="up">▲ ' : '<b class="dn">▼ ') + Math.abs(Math.round((a - b) / b * 100)) + '%</b>' : '<span class="muted">-</span>');
const prevMonth = k => { const y = +k.slice(0, 4), m = +k.slice(5, 7); return m === 1 ? (y - 1) + '-12' : y + '-' + pad(m - 1); };
const prevYear = k => (+k.slice(0, 4) - 1) + k.slice(4);

const TR = { view: 'bulan', month: '', sort: 'omz' };

function viewTren() {
  const t = getTrend(); const dayKeys = Object.keys(t.days).sort();
  if (!dayKeys.length) {
    $('#view').innerHTML = `<h2>Tren Penjualan</h2><div class="empty">Belum ada data penjualan.<br>Tren muncul setelah ada penjualan, dan tetap tersimpan walau riwayat transaksi dihapus saat tutup periode.</div>`; return;
  }
  const M = monthTotals(t); const mkeys = Object.keys(M).sort(); const nowK = todayStr().slice(0, 7);
  if (!TR.month || !t.months[TR.month]) TR.month = mkeys[mkeys.length - 1];

  // deret untuk grafik
  let series = [], note = '';
  if (TR.view === 'bulan') series = mkeys.slice(-24).map(k => ({ l: monthLabel(k) + (k === nowK ? '*' : ''), v: M[k][0], laba: M[k][1], trx: M[k][2], k }));
  else if (TR.view === 'minggu') {
    const W = weekTotals(t); const keys = []; let cur = addDays(todayStr(), -((new Date().getDay() + 6) % 7));
    for (let i = 0; i < 13; i++) { keys.unshift(cur); cur = addDays(cur, -7); }
    series = keys.map(k => ({ l: fmtDate(k).slice(0, 5), v: (W[k] || [0])[0], laba: (W[k] || [0, 0])[1], trx: (W[k] || [0, 0, 0])[2], k }));
    note = 'Label = tanggal Senin pada awal minggu.';
  } else {
    for (let i = 30; i >= 0; i--) { const k = addDays(todayStr(), -i); const e = t.days[k] || [0, 0, 0]; series.push({ l: fmtDate(k).slice(0, 2), v: e[0], laba: e[1], trx: e[2], k }); }
  }
  const mx = Math.max(1, ...series.map(s => s.v));
  const chart = `<div class="tscroll"><div class="tchart" style="min-width:${Math.max(300, series.length * 34)}px">${series.map(s => `<div class="tcol"><em>${s.v ? shortRp(s.v) : ''}</em><i style="height:${s.v ? Math.max(3, Math.round(s.v / mx * 100)) : 0}%"></i><span>${esc(s.l)}</span></div>`).join('')}</div></div>`;

  // tabel bulan
  const tbl = TR.view === 'bulan' ? `<div class="tw"><table class="rt"><thead><tr><th>Bulan</th><th class="n">Omzet</th><th class="n">Untung</th><th class="n">Trx</th><th class="n">vs bln lalu</th><th class="n">vs thn lalu</th></tr></thead><tbody>
    ${mkeys.slice(-24).reverse().map(k => { const e = M[k]; const p = M[prevMonth(k)], y = M[prevYear(k)];
      return `<tr><td>${monthLabel(k)}${k === nowK ? ' <small class="muted">(berjalan)</small>' : ''}</td><td class="n">${rp(e[0])}</td><td class="n">${rp(e[1])}</td><td class="n">${e[2].toLocaleString('id-ID')}</td><td class="n">${p ? chg(e[0], p[0]) : '-'}</td><td class="n">${y ? chg(e[0], y[0]) : '-'}</td></tr>`; }).join('')}
    </tbody></table></div><p class="muted">* bulan berjalan belum penuh, jadi perbandingannya belum adil.</p>` : '';

  // hari & jam ramai
  const byDay = new Array(7).fill(0), byHour = new Array(24).fill(0); t.wh.forEach((n, i) => { byDay[Math.floor(i / 24)] += n; byHour[i % 24] += n; });
  const order = [1, 2, 3, 4, 5, 6, 0]; const dmx = Math.max(1, ...byDay); const total = byDay.reduce((a, b) => a + b, 0);
  const topHours = byHour.map((n, h) => ({ h, n })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 5);

  // barang per bulan
  const mo = t.months[TR.month] || {}; const pmo = t.months[prevMonth(TR.month)] || null;
  const ix = { omz: 2, qty: 1, laba: 3 }[TR.sort];
  const rows = Object.entries(mo).map(([id, v]) => ({ id, name: v[0], q: v[1], omz: v[2], laba: v[3], prev: pmo && pmo[id] ? pmo[id][2] : null }));
  rows.sort((a, b) => ({ omz: b.omz - a.omz, qty: b.q - a.q, laba: b.laba - a.laba }[TR.sort]));
  const top = rows.slice(0, TOP_N); const topMax = Math.max(1, ...top.map(r => Math.max(0, [r.q, r.omz, r.laba][{ qty: 0, omz: 1, laba: 2 }[TR.sort]])));
  const movers = pmo ? rows.filter(r => r.prev !== null).map(r => ({ ...r, d: r.omz - r.prev })) : [];
  const naik = movers.filter(r => r.d > 0).sort((a, b) => b.d - a.d).slice(0, 5), turun = movers.filter(r => r.d < 0).sort((a, b) => a.d - b.d).slice(0, 5);
  const qtxt = r => { const it = S.items.get(r.id); return it ? fmtQty(it, r.q) : r.q + ' ecer'; };
  const mrow = r => `<tr><td>${esc(r.name)}</td><td class="n">${r.d > 0 ? '+' : '−'}${rp(Math.abs(r.d))}</td><td class="n">${chg(r.omz, r.prev)}</td></tr>`;

  $('#view').innerHTML = `<div class="noprint"><h2>Tren Penjualan</h2>
    <p class="muted">Data ${fmtDate(dayKeys[0])} – ${fmtDate(dayKeys[dayKeys.length - 1])} (${dayKeys.length} hari berjualan). Tetap tersimpan walau riwayat transaksi dihapus saat tutup periode.</p>
    <div class="chips">${[['bulan', 'Per bulan'], ['minggu', '13 minggu'], ['hari', '31 hari']].map(v => `<button data-v="${v[0]}" class="${TR.view === v[0] ? 'on' : ''}">${v[1]}</button>`).join('')}</div></div>
    <div class="rpt"><h3 style="margin-top:0">Omzet ${{ bulan: 'per bulan', minggu: 'per minggu', hari: 'per hari' }[TR.view]}</h3>${chart}${note ? `<p class="muted">${note}</p>` : ''}${tbl}
    <h3>Hari & jam paling ramai <small>(dari ${total.toLocaleString('id-ID')} transaksi)</small></h3>
    <div class="tchart wk">${order.map(d => `<div class="tcol"><em>${byDay[d] || ''}</em><i style="height:${Math.round(byDay[d] / dmx * 100)}%"></i><span>${HARI[d]}</span></div>`).join('')}</div>
    <p>${topHours.length ? 'Jam tersibuk: ' + topHours.map(x => `<b>${pad(x.h)}.00–${pad((x.h + 1) % 24)}.00</b> (${x.n} trx)`).join(' · ') : '<span class="muted">Belum cukup data.</span>'}</p>
    <div class="noprint"><h3>Barang per bulan</h3><div class="grid2"><div><label>Bulan</label><select id="tm">${mkeys.slice().reverse().map(k => `<option value="${k}" ${k === TR.month ? 'selected' : ''}>${monthLabel(k)}${k === nowK ? ' (berjalan)' : ''}</option>`).join('')}</select></div>
      <div><label>Urutkan menurut</label><select id="ts"><option value="omz" ${TR.sort === 'omz' ? 'selected' : ''}>Omzet</option><option value="qty" ${TR.sort === 'qty' ? 'selected' : ''}>Jumlah terjual</option><option value="laba" ${TR.sort === 'laba' ? 'selected' : ''}>Untung</option></select></div></div></div>
    <h3 class="onlyprint">Barang ${monthLabel(TR.month)}</h3>
    ${top.length ? `<div class="tw"><table class="rt"><thead><tr><th>#</th><th>${TOP_N} terlaris ${monthLabel(TR.month)}</th><th class="n q">Terjual</th><th class="n">Omzet</th><th class="n">vs bln lalu</th></tr></thead><tbody>
      ${top.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}<span class="rbar"><i style="width:${Math.max(2, Math.round(Math.max(0, [r.q, r.omz, r.laba][{ qty: 0, omz: 1, laba: 2 }[TR.sort]]) / topMax * 100))}%"></i></span></td><td class="n q">${esc(qtxt(r))}</td><td class="n">${rp(r.omz)}</td><td class="n">${r.prev === null ? (pmo ? '<span class="badge">baru</span>' : '-') : chg(r.omz, r.prev)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Tidak ada data barang di bulan ini.</p>'}
    ${pmo && (naik.length || turun.length) ? `<div class="grid2tr">
      <div><h3>Paling naik <small>vs ${monthLabel(prevMonth(TR.month))}</small></h3><div class="tw"><table class="rt"><tbody>${naik.map(mrow).join('') || '<tr><td class="muted">-</td></tr>'}</tbody></table></div></div>
      <div><h3>Paling turun</h3><div class="tw"><table class="rt"><tbody>${turun.map(mrow).join('') || '<tr><td class="muted">-</td></tr>'}</tbody></table></div></div></div>` : ''}
    <p class="rfoot">Dibuat oleh ${APP_NAME}. Angka dari ringkasan yang tersimpan di HP ini (tutup periode tidak menghapusnya).</p></div>
    <div class="row noprint" style="margin-top:12px"><button class="btn pri" id="trp">🖨️ Cetak / PDF</button><button class="btn ghost" id="trx">📊 Unduh Excel</button></div>`;
  $$('[data-v]').forEach(b => b.onclick = () => { TR.view = b.dataset.v; viewTren(); });
  $('#tm').onchange = e => { TR.month = e.target.value; viewTren(); };
  $('#ts').onchange = e => { TR.sort = e.target.value; viewTren(); };
  $('#trp').onclick = () => window.print();
  $('#trx').onclick = exportExcel;
}
