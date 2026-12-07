'use strict';
/* ===== Stok opname: scan barang di rak, bandingkan stok riil dengan catatan, catat selisih =====
   Sesi disimpan di meta.opname supaya tidak hilang walau aplikasi tertutup atau sinyal putus.
   counts[itemId] = { c: jumlah riil (satuan terkecil), s: stok tercatat saat dihitung, t: waktu }
   Selisih = c - s. Jadi penjualan yang terjadi SETELAH barang dihitung tidak ikut dianggap selisih. */
const OP = { mode: 'plus', q: '' }; // plus = tiap scan +1 ; ask = tanya jumlah tiap scan

const opSession = () => S.meta.opname || null;
const opSave = o => setMeta('opname', o);
const sysQty = it => (S.stock.get(it.id) || { qty: 0 }).qty;
const opDiff = c => c.c - c.s;

async function opStart() { await opSave({ id: uid(), startedAt: Date.now(), counts: {} }); viewOpname(); }

async function opAdd(it, n, setTo) { // n = tambahan (satuan terkecil), setTo = isi langsung
  const o = opSession(); if (!o) return;
  const cur = o.counts[it.id];
  const c = setTo !== undefined ? setTo : (cur ? cur.c : 0) + n;
  o.counts[it.id] = { c: Math.max(0, c), s: sysQty(it), t: Date.now() };
  await opSave(o);
}

function opCountDialog(it, after) { // isi jumlah riil per satuan
  const o = opSession(); const cur = o.counts[it.id];
  const us = unitsOf(it).slice().reverse();
  let rest = cur ? cur.c : 0; const init = {};
  for (const u of us) { init[u.k] = Math.floor(rest / u.n); rest -= init[u.k] * u.n; }
  modal(`<h3>${esc(it.name)}</h3><p class="muted">Stok tercatat: <b>${esc(fmtQty(it, sysQty(it)))}</b>. Isi jumlah yang <b>benar-benar ada di rak</b>.</p>
    <div class="grid2">${us.map(u => `<div><label>${esc(u.name)}${u.n > 1 ? ' (isi ' + u.n + ')' : ''}</label><input type="number" inputmode="numeric" min="0" data-n="${u.n}" value="${init[u.k] || 0}"></div>`).join('')}</div>
    <div class="card"><span class="muted">Total riil</span><b id="tot" style="font-size:20px;display:block"></b><span id="df"></span></div>
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan hitungan</button></div>`, {
    onMount: (m, close) => {
      const ins = $$('input[data-n]', m); const calc = () => ins.reduce((s, i) => s + Math.round(num(i.value)) * +i.dataset.n, 0);
      const upd = () => { const c = calc(), d = c - sysQty(it); $('#tot', m).textContent = fmtQty(it, c); $('#df', m).innerHTML = d === 0 ? '<span class="badge">Cocok</span>' : `<span class="badge ${d < 0 ? 'red' : 'amb'}">${d < 0 ? 'Kurang ' : 'Lebih '}${esc(fmtQty(it, Math.abs(d)))}</span>`; };
      ins.forEach(i => { i.oninput = upd; i.onfocus = () => i.select(); }); upd();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => { await opAdd(it, 0, calc()); close(); after && after(); };
    },
  });
}

function opRows() {
  const o = opSession(); const rows = [];
  for (const [id, c] of Object.entries(o.counts)) { const it = S.items.get(id); if (it) rows.push({ it, c, d: opDiff(c), val: opDiff(c) * (it.buy || 0) }); }
  return rows;
}

function viewOpname() {
  const v = $('#view'); const o = opSession(); const last = S.meta.opnameLast;
  if (!o) {
    v.innerHTML = `<h2>Stok Opname</h2>
      <p class="muted">Cek barang di rak, bandingkan dengan stok di aplikasi, lalu catat selisihnya.</p>
      <div class="card" style="font-size:14px"><b>Caranya</b><ol style="padding-left:20px;margin:6px 0">
        <li>Tekan <b>Mulai opname</b>.</li><li>Jalan di rak, <b>scan barcode</b> tiap barang (kamera atau scanner). Tiap scan menambah 1, atau isi jumlah langsung.</li>
        <li>Tekan <b>Selesai</b>: aplikasi menunjukkan barang yang <b>kurang</b> atau <b>lebih</b> dan nilainya.</li>
        <li>Setuju? Stok disesuaikan dan selisih tercatat.</li></ol>
        <p class="muted" style="margin:4px 0 0">Bisa dihentikan dan dilanjutkan nanti. Hitungan tersimpan di HP walau tanpa sinyal.</p></div>
      <button class="btn pri full" id="st" style="min-height:52px">▶ Mulai opname</button>
      ${last ? `<h3>Opname terakhir</h3><div class="card"><b>${fmtDate(dstr(new Date(last.at)))}</b> · ${last.checked} barang dicek, ${last.kurang} kurang, ${last.lebih} lebih<br>Nilai kurang <b class="dn">${rp(last.nilaiKurang)}</b> · nilai lebih <b>${rp(last.nilaiLebih)}</b></div>` : ''}`;
    $('#st').onclick = opStart; return;
  }
  const rows = opRows().sort((a, b) => b.c.t - a.c.t);
  const nCek = rows.length, total = S.items.size; const sel = rows.filter(r => r.d !== 0);
  const kur = rows.filter(r => r.d < 0), leb = rows.filter(r => r.d > 0);
  v.innerHTML = `<h2>Stok Opname <small class="muted">sejak ${fmtDate(dstr(new Date(o.startedAt)))}</small></h2>
    <div class="searchrow"><input id="q" type="search" placeholder="Scan atau ketik nama barang" autocomplete="off"><button class="btn sq" id="scan" aria-label="Scan kamera">📷</button></div>
    <div id="sugg"></div>
    <div class="chips"><button data-m="plus" class="${OP.mode === 'plus' ? 'on' : ''}">Tiap scan +1</button><button data-m="ask" class="${OP.mode === 'ask' ? 'on' : ''}">Tanya jumlah</button></div>
    <div class="sum"><div><b>${nCek.toLocaleString('id-ID')} / ${total.toLocaleString('id-ID')}</b><span>barang sudah dicek</span></div><div><b class="${sel.length ? 'dn' : ''}">${sel.length}</b><span>ada selisih (${kur.length} kurang, ${leb.length} lebih)</span></div></div>
    <div id="list">${rows.length ? rows.slice(0, 80).map(r => `<button class="ir" data-id="${r.it.id}"><div><span class="n">${esc(r.it.name)}</span><small>Tercatat ${esc(fmtQty(r.it, r.c.s))}</small></div><div class="r"><b>${esc(fmtQty(r.it, r.c.c))}</b><br>${r.d === 0 ? '<span class="badge">Cocok</span>' : `<span class="badge ${r.d < 0 ? 'red' : 'amb'}">${r.d < 0 ? '−' : '+'}${esc(fmtQty(r.it, Math.abs(r.d)))}</span>`}</div></button>`).join('') + (rows.length > 80 ? `<p class="muted">+ ${rows.length - 80} barang lain (semua ikut dihitung)</p>` : '') : '<div class="empty">Belum ada barang yang dihitung. Scan barang pertama.</div>'}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="cn">Batalkan opname</button><button class="btn pri" id="fin" ${nCek ? '' : 'disabled'}>Selesai &amp; cocokkan</button></div>`;
  const refresh = () => viewOpname();
  const hit = async (it, n) => {
    if (OP.mode === 'ask') { opCountDialog(it, refresh); return; }
    await opAdd(it, n); beep(); toast(it.name + ': ' + fmtQty(it, opSession().counts[it.id].c), 1500); refresh();
  };
  bindSearch(v, { onPick: it => hit(it, 1), onScan: h => hit(h.it, unitsOf(h.it).find(u => u.k === h.u).n), onNew: null });
  $$('[data-m]').forEach(b => b.onclick = () => { OP.mode = b.dataset.m; viewOpname(); });
  $$('#list .ir').forEach(b => b.onclick = () => opCountDialog(S.items.get(b.dataset.id), refresh));
  $('#cn').onclick = async () => { if (await ask('Batalkan opname? Hitungan yang sudah dicatat dibuang. Stok tidak berubah.', 'Batalkan', true)) { await setMeta('opname', null); viewOpname(); } };
  $('#fin').onclick = opFinishDialog;
}

function opFinishDialog() {
  const o = opSession(); const rows = opRows(); const sel = rows.filter(r => r.d !== 0).sort((a, b) => a.val - b.val);
  const nilaiK = -sel.filter(r => r.d < 0).reduce((s, r) => s + r.val, 0), nilaiL = sel.filter(r => r.d > 0).reduce((s, r) => s + r.val, 0);
  const belum = S.items.size - rows.length;
  modal(`<h3>Hasil opname</h3>
    <div class="sum"><div><b>${rows.length}</b><span>barang dicek</span></div><div><b>${rows.length - sel.length}</b><span>cocok</span></div></div>
    <div class="card" style="font-size:14px">Kurang: <b class="dn">${sel.filter(r => r.d < 0).length} barang · ${rp(nilaiK)}</b><br>Lebih: <b>${sel.filter(r => r.d > 0).length} barang · ${rp(nilaiL)}</b><br><span class="muted">Nilai memakai harga beli. Kurang = barang hilang, rusak, atau kedaluwarsa tidak tercatat.</span></div>
    ${sel.length ? `<div class="tw"><table class="rt"><thead><tr><th>Barang</th><th class="n">Tercatat</th><th class="n">Riil</th><th class="n">Selisih</th></tr></thead><tbody>${sel.map(r => `<tr><td>${esc(r.it.name)}</td><td class="n">${esc(fmtQty(r.it, r.c.s))}</td><td class="n">${esc(fmtQty(r.it, r.c.c))}</td><td class="n ${r.d < 0 ? 'dn' : ''}">${r.d < 0 ? '−' : '+'}${esc(fmtQty(r.it, Math.abs(r.d)))}</td></tr>`).join('')}</tbody></table></div>` : '<p>Semua barang yang dicek cocok dengan catatan 👍</p>'}
    <p class="muted">${belum > 0 ? `<b>${belum.toLocaleString('id-ID')} barang belum dicek</b> dan tidak diubah stoknya.` : 'Semua barang sudah dicek.'}</p>
    <button class="btn ghost full" id="xl">📊 Unduh daftar selisih (Excel)</button>
    <div class="btnrow" style="margin-top:10px"><button class="btn ghost" id="bk">Kembali</button><button class="btn pri" id="ap">${sel.length ? 'Sesuaikan stok' : 'Selesai'}</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#bk', m).onclick = close;
      $('#xl', m).onclick = () => {
        const rowsX = [[H('Barang'), H('Barcode'), H('Tercatat (satuan ecer)'), H('Riil (satuan ecer)'), H('Selisih'), H('Tercatat'), H('Riil'), H('Harga beli'), H('Nilai selisih (Rp)')],
          ...rows.sort((a, b) => a.val - b.val).map(r => [r.it.name, r.it.barcode || '', N(r.c.s), N(r.c.c), N(r.d), fmtQty(r.it, r.c.s), fmtQty(r.it, r.c.c), N(r.it.buy || 0), N(Math.round(r.val))])];
        downloadBlob(xlsxBlob([{ name: 'Opname', freeze: 1, cols: [36, 16, 14, 14, 10, 18, 18, 12, 16], rows: rowsX }]), `opname-${dstr(new Date(o.startedAt))}.xlsx`);
      };
      $('#ap', m).onclick = async () => {
        try {
          const ts = Date.now(); const evs = sel.map(r => ({ id: uid(), ts, itemId: r.it.id, q: r.d, exp: null, kind: 'ADJ', unit: r.it.uS, uq: Math.abs(r.d), cost: r.it.buy || 0, src: 'opname', ref: o.id }));
          if (evs.length) await addEvents(evs);
          await commit([{ s: 'meta', put: { key: 'opname', value: null } }, { s: 'meta', put: { key: 'opnameLast', value: { at: ts, checked: rows.length, kurang: sel.filter(r => r.d < 0).length, lebih: sel.filter(r => r.d > 0).length, nilaiKurang: Math.round(nilaiK), nilaiLebih: Math.round(nilaiL) } } }]);
          S.meta.opname = null; S.meta.opnameLast = { at: ts, checked: rows.length, kurang: sel.filter(r => r.d < 0).length, lebih: sel.filter(r => r.d > 0).length, nilaiKurang: Math.round(nilaiK), nilaiLebih: Math.round(nilaiL) };
          close(); toast(evs.length ? `Stok disesuaikan untuk ${evs.length} barang ✅` : 'Opname selesai ✅', 4000); viewOpname();
        } catch (e) { toast('Gagal menyimpan: ' + (e.message || e), 7000); }
      };
    },
  });
}
