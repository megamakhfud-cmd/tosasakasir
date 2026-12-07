'use strict';
/* ===== Return barang =====
   Dua arah, disimpan di toko 'returns':
   CUST = pembeli mengembalikan barang  -> stok +1 (kalau masih bagus), uang dikembalikan tunai atau memotong kasbon
   SUP  = barang dikembalikan ke supplier -> stok berkurang, uang kembali / tukar barang
   { id, ts, type, itemId, name, unit, n, qty, value, cost, cond, pay, custId, supplier, note }
   Kejadian stok: kind 'RETUR' (masuk) dan 'RETURSUP' (keluar), ref = id return. */
const RT = { tab: 'CUST' };
const retLabel = { TUNAI: 'uang tunai dikembalikan', KASBON: 'potong kasbon', TRANSFER: 'dikembalikan lewat QRIS / transfer', UANG: 'uang kembali dari supplier', TUKAR: 'ditukar barang', POTONG: 'potong tagihan supplier' };

async function saveRetur(r, custLedger) {
  const it = S.items.get(r.itemId); const base = r.qty * r.n; if (it.consignor) r.cons = it.consignor;
  const ops = [{ s: 'returns', put: r }]; const evs = []; let led = null;
  if (r.type === 'CUST' && r.cond === 'BAIK') evs.push({ id: uid(), ts: r.ts, itemId: it.id, q: base, exp: r.exp || null, kind: 'RETUR', ref: r.id, unit: r.unit, uq: r.qty, cost: it.buy || 0 });
  if (r.type === 'SUP') evs.push({ id: uid(), ts: r.ts, itemId: it.id, q: -base, exp: null, kind: 'RETURSUP', ref: r.id, unit: r.unit, uq: r.qty });
  if (custLedger) { led = { id: uid(), ts: r.ts, custId: r.custId, type: 'BAYAR', amount: r.value, note: 'Return ' + r.name + ' ×' + r.qty, saleId: null, retId: r.id }; ops.push({ s: 'ledger', put: led }); }
  await addEvents(evs, ops);
  S.returns.unshift(r); if (led) S.ledger.push(led);
}
async function batalRetur(r) {
  const ops = [{ s: 'returns', del: r.id }]; const ids = new Set();
  for (const [itemId, evs] of S.evBy) for (const e of evs) if (e.ref === r.id) { ops.push({ s: 'events', del: e.id }); ids.add(itemId); }
  const led = S.ledger.filter(e => e.retId === r.id); led.forEach(e => ops.push({ s: 'ledger', del: e.id }));
  await commit(ops);
  S.returns = S.returns.filter(x => x.id !== r.id);
  if (led.length) S.ledger = S.ledger.filter(e => e.retId !== r.id);
  for (const id of ids) { S.evBy.set(id, S.evBy.get(id).filter(e => e.ref !== r.id)); recomputeItem(id); }
}
const returnsIn = (from, to) => {
  const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5;
  return S.returns.filter(r => r.ts >= t0 && r.ts < t1);
};
function returReport(from, to) {
  const list = returnsIn(from, to); const o = { list, cust: { n: 0, nilai: 0, tunai: 0, transfer: 0, kasbon: 0, rusak: 0, rugi: 0 }, sup: { n: 0, modal: 0, uang: 0, tukar: 0 } };
  for (const r of list) {
    if (r.type === 'CUST') { const c = o.cust; c.n++; c.nilai += r.value; if (r.pay === 'KASBON') c.kasbon += r.value; else if (r.pay === 'TRANSFER') c.transfer += r.value; else c.tunai += r.value; if (r.cond === 'RUSAK') { c.rusak++; c.rugi += r.cost; } }
    else { const s = o.sup; s.n++; s.modal += r.cost; if (r.pay === 'TUKAR') s.tukar++; else s.uang += r.value; }
  }
  return o;
}

/* ---------- Layar Return ---------- */
function viewRetur() {
  const t0 = new Date(todayStr() + 'T00:00:00').getTime();
  const list = S.returns.filter(r => r.type === RT.tab);
  const today = list.filter(r => r.ts >= t0);
  $('#view').innerHTML = `<h2>Return barang</h2>
    <div class="chips"><button data-t="CUST" class="${RT.tab === 'CUST' ? 'on' : ''}">↩️ Dari pembeli</button><button data-t="SUP" class="${RT.tab === 'SUP' ? 'on' : ''}">🚚 Ke supplier</button></div>
    <p class="muted">${RT.tab === 'CUST' ? 'Pembeli mengembalikan barang: stok bertambah lagi (kalau masih bagus) dan uangnya dikembalikan atau memotong kasbon.' : 'Barang rusak / kedaluwarsa dikembalikan ke supplier atau sales: stok berkurang, dicatat uang kembali atau tukar barang.'}</p>
    <button class="btn pri full" id="new">➕ Catat return ${RT.tab === 'CUST' ? 'dari pembeli' : 'ke supplier'}</button>
    <div class="sec">Hari ini: ${today.length} return${today.length ? ' · ' + rp(today.reduce((s, r) => s + r.value, 0)) : ''}</div>
    <div id="rl"></div>`;
  $$('[data-t]').forEach(b => b.onclick = () => { RT.tab = b.dataset.t; viewRetur(); });
  $('#new').onclick = () => returItemPick(RT.tab);
  $('#rl').innerHTML = list.length ? list.slice(0, 60).map(r => `<button class="ir" data-id="${r.id}"><div><span class="n">${esc(r.name)} ×${r.qty} ${esc(r.unit)}</span><small>${fmtTime(r.ts)} · ${r.type === 'CUST' ? (r.cond === 'RUSAK' ? 'rusak, stok tidak bertambah' : 'bagus, stok kembali') : esc(r.supplier || 'supplier')} · ${retLabel[r.pay]}</small></div><div class="r"><b>${r.pay === 'TUKAR' ? 'tukar' : rp(r.value)}</b></div></button>`).join('') : '<div class="empty">Belum ada return.</div>';
  $$('#rl .ir').forEach(b => b.onclick = () => returDetail(b.dataset.id));
}
function returDetail(id) {
  const r = S.returns.find(x => x.id === id); if (!r) return;
  const c = r.custId ? S.cust.get(r.custId) : null;
  modal(`<h3>${r.type === 'CUST' ? 'Return pembeli' : 'Return ke supplier'}</h3>
    <div class="card"><b>${esc(r.name)}</b> ×${r.qty} ${esc(r.unit)}<br><span class="muted">${fmtTime(r.ts)}</span><br>
    ${r.type === 'CUST' ? `Kondisi: ${r.cond === 'BAIK' ? 'bagus (stok kembali)' : 'rusak (stok tidak kembali)'}<br>` : `Supplier: ${esc(r.supplier || '-')}<br>`}
    ${retLabel[r.pay]}${r.pay === 'TUKAR' ? '' : ': <b>' + rp(r.value) + '</b>'}${c ? '<br>Pelanggan: ' + esc(c.name) : ''}${r.note ? '<br>Catatan: ' + esc(r.note) : ''}</div>
    <div class="btnrow"><button class="btn ghost" id="x">Tutup</button><button class="btn ghost" id="ed">Ubah</button><button class="btn red" id="del">Batalkan</button></div>`, {
    onMount: (m, close) => {
      $('#x', m).onclick = close; $('#ed', m).onclick = () => { close(); returEdit(r); };
      $('#del', m).onclick = async () => {
        if (!(await approve('Batalkan return', esc(r.name) + ' ×' + r.qty + '<br>Stok' + (r.pay === 'KASBON' ? ' dan potongan kasbon' : '') + ' dikembalikan seperti semula.', { ok: 'Setujui & batalkan', danger: true }))) return;
        await batalRetur(r); close(); toast('Return dibatalkan.'); viewRetur();
      };
    },
    onClose: () => { if (TAB === 'retur') viewRetur(); },
  });
}

/* ---------- Pilih barang ---------- */
function returItemPick(type) {
  modal(`<h3>${type === 'CUST' ? 'Barang yang dikembalikan pembeli' : 'Barang yang dikembalikan ke supplier'}</h3>
    <div class="searchrow"><input id="rq" type="search" placeholder="Ketik nama atau nomor barcode" autocomplete="off"><button class="btn ghost" id="sc" aria-label="Scan barcode">📷</button></div>
    <div id="rr" style="margin-top:8px"></div>
    <button class="btn ghost full" id="cx" style="margin-top:8px">Batal</button>`, {
    onMount: (m, close) => {
      const pick = it => { close(); returDialog(type, it); };
      const draw = () => {
        const q = $('#rq', m).value.trim(); const hit = q && S.bc.get(q);
        if (hit) { pick(hit.it); return; }
        const rows = search(q, 12);
        $('#rr', m).innerHTML = q ? (rows.length ? rows.map(it => `<button class="ir" data-id="${it.id}"><div><span class="n">${esc(it.name)}</span><small>stok ${esc(fmtQty(it, itemState(it).qty))}</small></div></button>`).join('') : '<div class="empty">Barang tidak ditemukan.</div>') : '<div class="empty">Cari barang di atas.</div>';
        $$('#rr .ir', m).forEach(b => b.onclick = () => pick(S.items.get(b.dataset.id)));
      };
      $('#rq', m).oninput = debounce(draw, 80); $('#rq', m).onkeydown = e => { if (e.key === 'Enter') draw(); };
      $('#sc', m).onclick = () => openScanner(code => { const h = S.bc.get(code); if (h) pick(h.it); else toast('Barcode belum terdaftar.'); });
      $('#cx', m).onclick = close; draw(); $('#rq', m).focus();
    },
  });
}

/* ---------- Isi data return ---------- */
function returDialog(type, it) {
  const units = unitsOf(it); const cust = type === 'CUST';
  const st = itemState(it);
  let custId = null;
  modal(`<h3>${cust ? '↩️ Return pembeli' : '🚚 Return ke supplier'}</h3>
    <div class="card"><b>${esc(it.name)}</b><br><span class="muted">stok sekarang ${esc(fmtQty(it, st.qty))}</span></div>
    <label>Jumlah</label><div class="btnrow"><input id="q" type="number" inputmode="numeric" min="1" value="1"><select id="u">${units.map(u => `<option value="${u.k}">${esc(u.name)}</option>`).join('')}</select></div>
    ${cust ? `<label>Kondisi barang</label><select id="cd"><option value="BAIK">Masih bagus → stok bertambah lagi</option><option value="RUSAK">Rusak / tidak bisa dijual → stok tidak bertambah</option></select>
      <div id="expw"><label>Tanggal kedaluwarsa (boleh kosong)</label><input id="ex" type="date"></div>
      <label>Uang dikembalikan</label><select id="py"><option value="TUNAI">Tunai ke pembeli</option><option value="TRANSFER">Lewat QRIS / transfer (dari rekening toko)</option><option value="KASBON">Potong kasbon pembeli</option></select>
      <div id="cw" hidden><button class="btn ghost full" id="cp">Pilih pelanggan kasbon</button></div>`
      : `<label>Nama supplier / sales (boleh kosong)</label><input id="sp" type="text" value="${esc(S.meta.lastSupplier || '')}" autocomplete="off">
      <label>Penggantinya</label><select id="py"><option value="UANG">Uang kembali</option><option value="TUKAR">Ditukar barang (catat barang baru di menu Masuk)</option><option value="POTONG">Potong tagihan supplier</option></select>`}
    <div id="vw"><label id="vl">${cust ? 'Nilai yang dikembalikan (Rp)' : 'Nilai uang kembali / potongan (Rp)'}</label><input id="v" type="number" inputmode="numeric" min="0"></div>
    <label>Catatan (boleh kosong)</label><input id="nt" type="text" placeholder="Contoh: kemasan sobek">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      const unit = () => units.find(x => x.k === $('#u', m).value) || units[0];
      const sugg = () => { // usulan nilai: harga jual (pembeli) atau harga modal (supplier)
        const u = unit(), q = Math.max(1, num($('#q', m).value));
        $('#v', m).value = Math.round(q * (cust ? u.price : (it.buy || 0) * u.n));
      };
      sugg(); $('#q', m).oninput = sugg; $('#u', m).onchange = sugg;
      if (cust) {
        $('#cd', m).onchange = () => { $('#expw', m).hidden = $('#cd', m).value !== 'BAIK'; };
        $('#py', m).onchange = () => { $('#cw', m).hidden = $('#py', m).value !== 'KASBON'; };
        $('#cp', m).onclick = () => custPicker(id => { custId = id; $('#cp', m).textContent = '👤 ' + S.cust.get(id).name + ' · kasbon ' + rp(custBal(id)) + ' (ganti)'; }, 'Pelanggan yang kasbonnya dipotong');
      } else {
        $('#py', m).onchange = () => { $('#vw', m).hidden = $('#py', m).value === 'TUKAR'; };
      }
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const qty = Math.round(num($('#q', m).value)); if (qty < 1) { toast('Isi jumlahnya.'); return; }
        const u = unit(); const pay = $('#py', m).value; let value = Math.max(0, Math.round(num($('#v', m).value)));
        if (pay === 'TUKAR') value = 0; else if (value < 1) { toast('Isi nilai uangnya.'); return; }
        const r = { id: uid(), ts: Date.now(), type, itemId: it.id, name: it.name, unit: u.name, n: u.n, qty, value, cost: (it.buy || 0) * u.n * qty, pay, note: $('#nt', m).value.trim() };
        let led = false;
        if (cust) {
          r.cond = $('#cd', m).value; r.exp = r.cond === 'BAIK' && $('#ex', m).value ? $('#ex', m).value : null;
          if (pay === 'KASBON') {
            if (!custId) { toast('Pilih pelanggan yang kasbonnya dipotong.'); return; }
            const bal = custBal(custId);
            if (bal < 1) { toast('Pelanggan ini tidak punya kasbon. Pilih "Tunai".', 4000); return; }
            if (value > bal) { toast('Nilai return melebihi kasbon (' + rp(bal) + '). Kurangi nilainya atau kembalikan tunai.', 5000); return; }
            r.custId = custId; led = true;
          }
        } else {
          if (st.qty < qty * u.n) { toast('Stok hanya ' + fmtQty(it, Math.max(0, st.qty)) + ', kurang dari jumlah return.', 4500); return; }
          r.supplier = $('#sp', m).value.trim(); if (r.supplier) await setMeta('lastSupplier', r.supplier);
        }
        await saveRetur(r, led); close();
        toast('Return tercatat ✅' + (cust && r.cond === 'RUSAK' ? ' (stok tidak bertambah)' : ''), 3500);
        if (TAB === 'retur') viewRetur();
      };
    },
  });
}

/* ---------- Bagian laporan ---------- */
function returHTML(o) {
  const c = o.cust, s = o.sup;
  if (!o.list.length) return `<h3>Return Barang</h3><p class="muted">Tidak ada return pada periode ini.</p>`;
  return `<h3>Return Barang</h3><div class="tw"><table class="rt"><tbody>
    <tr><td><b>Return dari pembeli</b> (${c.n}×)</td><td class="n"><b>${rp(c.nilai)}</b></td></tr>
    <tr><td>&nbsp;&nbsp;dikembalikan tunai</td><td class="n">${rp(c.tunai)}</td></tr>
    ${c.transfer ? `<tr><td>&nbsp;&nbsp;lewat QRIS / transfer</td><td class="n">${rp(c.transfer)}</td></tr>` : ''}
    <tr><td>&nbsp;&nbsp;memotong kasbon</td><td class="n">${rp(c.kasbon)}</td></tr>
    ${c.rusak ? `<tr><td>&nbsp;&nbsp;barang rusak (${c.rusak}×), rugi modal</td><td class="n dn">${rp(c.rugi)}</td></tr>` : ''}
    <tr><td><b>Return ke supplier</b> (${s.n}×)</td><td class="n"><b>${rp(s.modal)}</b> <small>(modal)</small></td></tr>
    <tr><td>&nbsp;&nbsp;uang kembali / potongan</td><td class="n">${rp(s.uang)}</td></tr>
    ${s.tukar ? `<tr><td>&nbsp;&nbsp;ditukar barang (${s.tukar}×)</td><td class="n">—</td></tr>` : ''}
  </tbody></table></div>
  <div class="tw"><table class="rt"><thead><tr><th>Tanggal</th><th>Barang</th><th>Jenis</th><th class="n">Nilai</th></tr></thead><tbody>
    ${o.list.slice(0, 40).map(r => `<tr><td>${fmtDate(dstr(new Date(r.ts)))}</td><td>${esc(r.name)} ×${r.qty} ${esc(r.unit)}</td><td>${r.type === 'CUST' ? 'Pembeli' : 'Supplier'}${r.cond === 'RUSAK' ? ' (rusak)' : ''}</td><td class="n">${r.pay === 'TUKAR' ? 'tukar' : rp(r.value)}</td></tr>`).join('')}
  </tbody></table></div>${o.list.length > 40 ? '<p class="muted">40 return terbaru. Semua ada di file Excel.</p>' : ''}`;
}
