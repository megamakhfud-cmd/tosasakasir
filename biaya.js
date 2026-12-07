'use strict';
/* ===== Pengeluaran warung, untung bersih, pajak & zakat (hanya di laporan, tidak di struk) ===== */
const EXP_CATS = ['Listrik', 'Air', 'Gaji karyawan', 'Transportasi', 'Internet & WiFi', 'Kebersihan', 'Sosial & sedekah', 'Biaya makan', 'Sewa tempat', 'Penyusutan', 'Plastik / kemasan', 'Perbaikan & perawatan', 'Keamanan & iuran', 'Lain-lain'];
const expCats = () => [...EXP_CATS, ...(S.meta.expCats || [])];
const viaLabel = v => (v === 'TRANSFER' ? 'Transfer/QRIS' : v === 'NONKAS' ? 'Tidak keluar uang' : 'Tunai');
const PPH_RATE = 0.005, PPH_FREE = 500e6, ZAKAT_RATE = 0.025;
const taxMode = () => S.meta.taxMode || 'op';       // op = orang pribadi, badan = PT perorangan/koperasi, off
const zakatMode = () => S.meta.zakatMode || 'laba'; // laba = sisihan 2,5% untung bersih, dagang = zakat perdagangan tahunan, off

const expensesIn = (from, to) => (S.expenses || []).filter(e => e.date >= from && e.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ts - b.ts));
function expTotals(from, to) {
  const o = { total: 0, tunai: 0, transfer: 0, byCat: new Map(), list: expensesIn(from, to) };
  for (const e of o.list) { o.total += e.amount; if (e.via === 'TRANSFER') o.transfer += e.amount; else if (e.via !== 'NONKAS') o.tunai += e.amount; o.byCat.set(e.cat, (o.byCat.get(e.cat) || 0) + e.amount); }
  return o;
}
// Perkiraan PPh final: dihitung per tahun dari omzet kumulatif sejak Januari (termasuk periode yang sudah ditutup)
function pphFor(from, to) {
  if (taxMode() === 'off') return 0;
  const days = getTrend().days; let tax = 0;
  const free = taxMode() === 'op' ? PPH_FREE : 0;
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    let before = 0, until = 0;
    for (const [d, v] of Object.entries(days)) { if (+d.slice(0, 4) !== y) continue; if (d < from) before += v[0]; if (d <= to) until += v[0]; }
    tax += Math.max(0, until - free) * PPH_RATE - Math.max(0, before - free) * PPH_RATE;
  }
  return Math.round(tax);
}
function zakatDagang() { // harta dagang saat ini
  let stok = 0; for (const it of S.items.values()) if (!it.consignor) stok += Math.max(0, (S.stock.get(it.id) || { qty: 0 }).qty) * (it.buy || 0);
  const piutang = Math.max(0, totalPiutang()), kas = S.meta.zakatCash || 0, utang = hutangTotal() + consOwedTotal(), nisab = S.meta.zakatNisab || 0;
  const harta = Math.round(stok) + piutang + kas - utang;
  return { stok: Math.round(stok), piutang, kas, utang, harta, nisab, zakat: nisab > 0 && harta >= nisab ? Math.round(harta * ZAKAT_RATE) : 0 };
}
function profitReport(from, to) {
  const sales = sumSales(salesIn(from, to));
  let retur = 0; // untung yang hilang karena return pembeli; barang rusak berarti modalnya ikut hilang
  for (const r of returnsIn(from, to)) if (r.type === 'CUST') retur += (r.value || 0) - (r.cond === 'RUSAK' ? 0 : (r.cost || 0));
  const exp = expTotals(from, to);
  const loss = lossReport(from, to);
  const bersih = Math.round(sales.laba - retur - loss.total - exp.total);
  const pajak = pphFor(from, to);
  const zakat = zakatMode() === 'laba' ? Math.round(Math.max(0, bersih - pajak) * ZAKAT_RATE) : 0;
  return { omzet: sales.omzet, modal: Math.round(sales.omzet - sales.laba), kotor: Math.round(sales.laba), retur: Math.round(retur), loss, exp, bersih, pajak, zakat, sisa: bersih - pajak - zakat, dagang: zakatMode() === 'dagang' ? zakatDagang() : null };
}
const taxLabel = () => ({ op: 'Perkiraan PPh final 0,5% (omzet di atas Rp500 juta setahun)', badan: 'Perkiraan PPh final 0,5% dari omzet', off: 'Pajak (tidak dihitung)' }[taxMode()]);

function profitRows(p) {
  return [['Omzet penjualan', p.omzet], ['− Modal barang terjual', p.modal], ['= Untung kotor', p.kotor, 1],
    ...(p.retur ? [['− Pengaruh return pembeli', p.retur]] : []),
    ...[['Barang kedaluwarsa', p.loss.EXP], ['Barang rusak', p.loss.RUSAK], ['Barang hilang', p.loss.HILANG], ['Selisih kurang hitung stok', p.loss.selisih]].filter(x => x[1]).map(([c, v]) => ['− ' + c, v]),
    ...[...p.exp.byCat].map(([c, v]) => ['− ' + c, v]), ['− Total pengeluaran warung', p.exp.total], ['= UNTUNG BERSIH', p.bersih, 1],
    ...(taxMode() !== 'off' ? [['− ' + taxLabel(), p.pajak]] : []),
    ...(zakatMode() === 'laba' ? [['− Sisihan zakat 2,5% dari untung bersih', p.zakat]] : []),
    ...(taxMode() !== 'off' || zakatMode() === 'laba' ? [['= Sisa setelah pajak & zakat', p.sisa, 1]] : [])];
}
function profitHTML(p) {
  const d = p.dagang, shelf = expiredOnShelf();
  return `<h3>Untung Bersih, Pajak & Zakat</h3>
  <div class="tw"><table class="rt"><tbody>${profitRows(p).map(([a, v, b]) => `<tr><td>${b ? '<b>' + esc(a) + '</b>' : esc(a)}</td><td class="n">${b ? '<b>' + rp(v) + '</b>' : rp(v)}</td></tr>`).join('')}</tbody></table></div>
  ${d ? `<h4 style="margin:10px 0 4px">Zakat perdagangan (dihitung dari harta dagang saat ini)</h4><div class="tw"><table class="rt"><tbody>
    <tr><td>Nilai stok (harga beli)</td><td class="n">${rp(d.stok)}</td></tr><tr><td>+ Piutang kasbon</td><td class="n">${rp(d.piutang)}</td></tr><tr><td>+ Uang kas & tabungan usaha</td><td class="n">${rp(d.kas)}</td></tr><tr><td>− Hutang supplier & titipan belum disetor</td><td class="n">${rp(d.utang)}</td></tr>
    <tr><td><b>Harta dagang</b></td><td class="n"><b>${rp(d.harta)}</b></td></tr><tr><td>Nisab yang diisi</td><td class="n">${d.nisab ? rp(d.nisab) : 'belum diisi'}</td></tr>
    <tr><td><b>Zakat 2,5% (bila sudah satu tahun)</b></td><td class="n"><b>${!d.nisab ? 'isi nisab dulu' : d.zakat ? rp(d.zakat) : 'belum sampai nisab'}</b></td></tr></tbody></table></div>` : ''}
  <p class="muted">Angka pajak dan zakat hanya perkiraan untuk persiapan; pastikan ke kantor pajak dan amil zakat. </p>
  ${shelf.length ? `<p class="rwarn">⚠️ Ada ${shelf.length} barang sudah kedaluwarsa tapi belum dicatat (modal ${rp(shelf.reduce((a, x) => a + x.val, 0))}). Catat di menu <b>Rusak & Hilang</b> supaya untung bersih benar.</p>` : ''}`;
}
function profitSheets(from, to) {
  const p = profitReport(from, to), d = p.dagang;
  return [{ name: 'Untung Bersih', cols: [60, 18], rows: [
    [TT('Untung bersih, pajak & zakat')], ['Periode', fmtDate(from) + ' – ' + fmtDate(to)], [], [H('Keterangan'), H('Jumlah (Rp)')],
    ...profitRows(p).map(([a, v]) => [a, N(v)]),
    ...(d ? [[], [H('Zakat perdagangan'), H('Rp')], ['Nilai stok', N(d.stok)], ['Piutang kasbon', N(d.piutang)], ['Uang kas & tabungan usaha', N(d.kas)], ['Hutang supplier', N(d.utang)], ['Harta dagang', N(d.harta)], ['Nisab', N(d.nisab)], ['Zakat 2,5%', N(d.zakat)]] : []),
    [], ['Perkiraan untuk persiapan, bukan hitungan resmi pajak atau zakat.'],
  ] }, { name: 'Pengeluaran', freeze: 1, cols: [12, 22, 16, 16, 40], rows: [
    [H('Tanggal'), H('Jenis'), H('Jumlah (Rp)'), H('Dibayar'), H('Catatan')],
    ...p.exp.list.map(e => [XDS(e.date), e.cat, N(e.amount), viaLabel(e.via), e.note || '']),
  ] }];
}
function taxDialog(done) {
  modal(`<h3>Atur pajak & zakat</h3><p class="muted">Hanya tampil di laporan, tidak di struk pembeli.</p>
    <label>Pajak</label><select id="t"><option value="op">Usaha perorangan (bebas s.d. Rp500 juta setahun)</option><option value="badan">PT perorangan / koperasi</option><option value="off">Jangan dihitung</option></select>
    <label>Zakat</label><select id="z"><option value="laba">Sisihkan 2,5% dari untung bersih</option><option value="dagang">Zakat perdagangan (harta dagang, setahun sekali)</option><option value="off">Jangan dihitung</option></select>
    <div id="zd"><label>Uang kas & tabungan usaha saat ini (Rp)</label><input id="k" type="number" inputmode="numeric" min="0" value="${S.meta.zakatCash || ''}">
      <label>Nisab, senilai 85 gram emas (Rp)</label><input id="n" type="number" inputmode="numeric" min="0" value="${S.meta.zakatNisab || ''}" placeholder="cek angka terbaru di BAZNAS"></div>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    onMount: (m, close) => {
      $('#t', m).value = taxMode(); $('#z', m).value = zakatMode();
      const sh = () => { $('#zd', m).hidden = $('#z', m).value !== 'dagang'; }; $('#z', m).onchange = sh; sh();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        await setMeta('taxMode', $('#t', m).value); await setMeta('zakatMode', $('#z', m).value);
        await setMeta('zakatCash', Math.round(num($('#k', m).value))); await setMeta('zakatNisab', Math.round(num($('#n', m).value)));
        close(); toast('Tersimpan ✅'); done && done();
      };
    },
  });
}

/* ---------- Layar Pengeluaran ---------- */
function expForm(old) {
  let via = old ? old.via : 'TUNAI';
  modal(`<h3>${old ? 'Ubah' : 'Catat'} pengeluaran</h3>
    <label>Jenis</label><select id="c">${[...new Set([...expCats(), ...(old ? [old.cat] : [])])].map(c => `<option ${old && old.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">✍️ Tulis sendiri…</option></select>
    <div id="cnw" hidden><label>Nama jenis pengeluaran baru</label><input id="cn" maxlength="40" placeholder="mis. Parkir"></div>
    <p class="muted" id="dep" hidden style="margin:4px 0 0">Penyusutan = harga alat ÷ lama pakai. Contoh kulkas Rp3.000.000 dipakai 60 bulan = Rp50.000 per bulan.</p>
    <label>Jumlah (Rp)</label><input id="a" type="number" inputmode="numeric" min="1" value="${old ? old.amount : ''}">
    <label>Tanggal</label><input id="d" type="date" value="${old ? old.date : todayStr()}">
    <label>Dibayar dengan</label><div class="chips"><button type="button" data-v="TUNAI">Tunai (dari laci)</button><button type="button" data-v="TRANSFER">Transfer / QRIS</button><button type="button" data-v="NONKAS">Tidak keluar uang</button></div>
    <label>Catatan (boleh kosong)</label><input id="n" value="${old ? esc(old.note || '') : ''}">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      const mark = () => $$('[data-v]', m).forEach(b => b.classList.toggle('on', b.dataset.v === via));
      $$('[data-v]', m).forEach(b => b.onclick = () => { via = b.dataset.v; mark(); }); mark();
      const sel = $('#c', m), onCat = () => { $('#cnw', m).hidden = sel.value !== '__new'; $('#dep', m).hidden = sel.value !== 'Penyusutan'; };
      sel.onchange = () => { onCat(); if (sel.value === 'Penyusutan') via = 'NONKAS'; else if (via === 'NONKAS') via = 'TUNAI'; mark(); }; onCat();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const amount = Math.round(num($('#a', m).value)), date = $('#d', m).value; if (amount < 1 || !date) { toast('Isi jumlah dan tanggal.'); return; }
        let cat = sel.value;
        if (cat === '__new') {
          cat = $('#cn', m).value.trim(); if (!cat || cat === '__new') { toast('Tulis nama jenis pengeluarannya.'); return; }
          const same = expCats().find(c => c.toLowerCase() === cat.toLowerCase());
          if (same) cat = same; else await setMeta('expCats', [...(S.meta.expCats || []), cat]);
        }
        const e = { id: old ? old.id : uid(), ts: old ? old.ts : Date.now(), date, cat, amount, via, note: $('#n', m).value.trim() };
        if (old && !(await approve('Setujui perubahan pengeluaran', `${esc(old.cat)} ${rp(old.amount)} → <b>${esc(e.cat)} ${rp(amount)}</b>`))) return;
        await commit([{ s: 'expenses', put: e }]); S.expenses = [...S.expenses.filter(x => x.id !== e.id), e];
        close(); toast('Pengeluaran tercatat ✅'); if (TAB === 'biaya') viewBiaya();
      };
    },
  });
}
function viewBiaya() {
  const t = todayStr(), month = expTotals(t.slice(0, 8) + '01', t.slice(0, 8) + '31');
  const list = (S.expenses || []).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.ts - a.ts));
  $('#view').innerHTML = `<h2>Pengeluaran Warung</h2>
    <p class="muted">Catat biaya warung (listrik, sewa, gaji, dll). Dipakai untuk menghitung untung bersih di Laporan. Belanja barang dagangan tetap lewat menu Pembelian.</p>
    <button class="btn pri full" id="add">➕ Catat pengeluaran</button>
    ${(S.meta.expCats || []).length ? `<p class="muted" style="margin:10px 0 4px">Jenis buatan sendiri (ketuk ✕ untuk menghapus dari daftar pilihan):</p><div class="chips">${S.meta.expCats.map((c, i) => `<button data-rc="${i}">${esc(c)} ✕</button>`).join('')}</div>` : ''}
    <div class="sum" style="margin-top:10px"><div><b>${rp(month.total)}</b><span>pengeluaran bulan ini</span></div><div><b>${month.list.length}</b><span>catatan</span></div></div>
    ${list.length ? list.slice(0, 60).map(e => `<div class="ir"><div><span class="n">${esc(e.cat)}</span><small>${fmtDate(e.date)} · ${viaLabel(e.via).toLowerCase()}${e.note ? ' · ' + esc(e.note) : ''}</small></div><div class="r"><b>${rp(e.amount)}</b><br><button class="btn sm ghost" data-e="${e.id}">Ubah</button> <button class="btn sm red" data-d="${e.id}">Hapus</button></div></div>`).join('') : '<div class="empty">Belum ada pengeluaran.</div>'}`;
  $('#add').onclick = () => expForm();
  $$('[data-rc]').forEach(b => b.onclick = async () => { await setMeta('expCats', S.meta.expCats.filter((c, i) => i !== +b.dataset.rc)); viewBiaya(); });
  $$('[data-e]').forEach(b => b.onclick = () => expForm(S.expenses.find(x => x.id === b.dataset.e)));
  $$('[data-d]').forEach(b => b.onclick = async () => {
    const e = S.expenses.find(x => x.id === b.dataset.d); if (!e) return;
    if (!(await approve('Hapus pengeluaran', `${esc(e.cat)} ${rp(e.amount)} (${fmtDate(e.date)})`, { ok: 'Setujui & hapus', danger: true }))) return;
    await commit([{ s: 'expenses', del: e.id }]); S.expenses = S.expenses.filter(x => x.id !== e.id); toast('Pengeluaran dihapus.'); viewBiaya();
  });
}
