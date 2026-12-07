'use strict';
/* ===== Barang titipan (konsinyasi): yang dibayar ke penitip hanya yang terjual =====
   Skema TETAP : setoran per satuan ecer = harga beli (it.buy).
   Skema PERSEN: bagian toko X% dari harga jual; sisanya hak penitip.
   Baris penjualan menyimpan cons (nama penitip) dan cost = hak penitip, jadi untung di laporan = bagian toko.
   Sisa yang belum disetor = sisa lama (consCarry) + terjual - return pembeli - setoran (consPay). */
const consPays = () => S.meta.consPay || [];
const consNames = () => [...new Set([...[...S.items.values()].map(i => i.consignor), ...Object.keys(S.meta.consCarry || {}), ...consPays().map(p => p.name), ...S.sales.flatMap(s => s.lines.map(l => l.cons))].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
const consItems = name => S.list.map(x => x.it).filter(it => it.consignor === name);

function consCost(it, n, price) { // hak penitip untuk satu satuan jual
  return it.consignor && it.consMode === 'PERSEN' ? price * (100 - (it.consShare || 0)) / 100 : (it.buy || 0) * n;
}
function consSold(name, list) { // per barang: jumlah terjual, uang penjualan, hak penitip
  const m = new Map();
  for (const s of list) if (!s.void) for (const l of s.lines) if (l.cons === name) {
    const e = m.get(l.itemId) || { id: l.itemId, name: l.name, q: 0, omz: 0, hak: 0 };
    e.q += l.qty * l.n; e.omz += l.qty * l.price; e.hak += l.qty * l.cost; m.set(l.itemId, e);
  }
  return [...m.values()];
}
const consRet = (name, list) => list.filter(r => r.type === 'CUST' && r.cond === 'BAIK' && r.cons === name).reduce((a, r) => a + (r.cost || 0), 0);
function consBalance(name) {
  const hak = consSold(name, S.sales).reduce((a, x) => a + x.hak, 0);
  const paid = consPays().filter(p => p.name === name).reduce((a, p) => a + p.amount, 0);
  return Math.round(((S.meta.consCarry || {})[name] || 0) + hak - consRet(name, S.returns) - paid);
}
const consOwedTotal = () => consNames().reduce((a, n) => a + Math.max(0, consBalance(n)), 0);
function consPaidIn(from, to) {
  const o = { tunai: 0, transfer: 0, total: 0 };
  for (const p of consPays()) { const d = dstr(new Date(p.ts)); if (d < from || d > to) continue; o.total += p.amount; if (p.via === 'TRANSFER') o.transfer += p.amount; else o.tunai += p.amount; }
  return o;
}
async function consClosePeriod(from, to) { // saat tutup periode: sisa belum disetor dibawa ke periode baru
  const carry = {}; for (const n of consNames()) { const b = consBalance(n); if (b) carry[n] = b; }
  await setMeta('consCarry', carry); await setMeta('consPay', []);
}
function consSheet(from, to) {
  const rows = [[H('Penitip'), H('Barang'), H('Terjual (ecer)'), H('Penjualan (Rp)'), H('Hak penitip (Rp)'), H('Bagian toko (Rp)'), H('Sisa stok (ecer)')]];
  for (const n of consNames()) {
    const sold = consSold(n, salesIn(from, to));
    const ids = new Set([...consItems(n).map(i => i.id), ...sold.map(x => x.id)]);
    for (const id of ids) { const it = S.items.get(id), x = sold.find(s => s.id === id) || { q: 0, omz: 0, hak: 0 }; rows.push([n, it ? it.name : x.name, N(x.q), N(Math.round(x.omz)), N(Math.round(x.hak)), N(Math.round(x.omz - x.hak)), N(it ? itemState(it).qty : 0)]); }
  }
  rows.push([], [H('Penitip'), H('Belum disetor (Rp)')], ...consNames().map(n => [n, N(consBalance(n))]), [], [H('Tanggal setor'), H('Penitip'), H('Jumlah (Rp)'), H('Cara')]);
  rows.push(...consPays().filter(p => { const d = dstr(new Date(p.ts)); return d >= from && d <= to; }).map(p => [XD(p.ts), p.name, N(p.amount), p.via === 'TRANSFER' ? 'Transfer/QRIS' : 'Tunai']));
  return { name: 'Titipan', cols: [24, 34, 16, 18, 18, 18, 16], rows };
}
function consText(name) {
  const sold = consSold(name, S.sales);
  const stok = consItems(name).map(it => `• ${it.name}: ${fmtQty(it, itemState(it).qty)}`);
  return `*${S.meta.storeName || 'Toko Saya'}*\nRekap barang titipan ${name}, ${fmtDate(todayStr())}\n\nTerjual:\n${sold.length ? sold.map(x => `• ${x.name}: ${x.q} = ${rp(x.hak)}`).join('\n') : '• belum ada'}\n\nSisa di toko:\n${stok.join('\n') || '• tidak ada'}\n\n*Belum disetor: ${rp(Math.max(0, consBalance(name)))}*`;
}

function consQtyDialog(it, mode) { // terima titipan (IN) atau kembalikan yang tidak laku
  const us = unitsOf(it), terima = mode === 'IN';
  modal(`<h3>${terima ? 'Terima titipan' : 'Kembalikan ke penitip'}</h3><div class="card"><b>${esc(it.name)}</b><br><span class="muted">${esc(it.consignor)} · stok ${esc(fmtQty(it, itemState(it).qty))}</span></div>
    <div class="grid2"><div><label>Jumlah</label><input id="q" type="number" inputmode="numeric" min="1"></div><div><label>Satuan</label><select id="u">${us.map(u => `<option value="${u.n}">${esc(u.name)}</option>`).join('')}</select></div></div>
    ${terima ? '<label>Kedaluwarsa (boleh kosong)</label><input id="x" type="date">' : ''}
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const n = Math.round(num($('#q', m).value)) * +$('#u', m).value; if (n < 1) { toast('Isi jumlahnya.'); return; }
        if (!terima && n > itemState(it).qty) { toast('Jumlah melebihi stok tercatat.'); return; }
        if (!terima && !(await approve('Kembalikan titipan', `${esc(it.name)}: ${esc(fmtQty(it, n))} kembali ke ${esc(it.consignor)}`))) return;
        await addEvents([{ id: uid(), ts: Date.now(), itemId: it.id, q: terima ? n : -n, exp: terima ? ($('#x', m).value || null) : null, kind: terima ? 'IN' : 'CONSRET', unit: it.uS, uq: n, cost: 0, cons: it.consignor }]);
        close(); toast('Tersimpan ✅'); if (TAB === 'titip') viewTitip();
      };
    },
  });
}
function consPayDialog(name) {
  const bal = consBalance(name); let via = 'TUNAI';
  modal(`<h3>Setor ke ${esc(name)}</h3><p class="muted">Belum disetor ${rp(bal)}</p>
    <label>Jumlah (Rp)</label><input id="a" type="number" inputmode="numeric" min="1" value="${bal}">
    <div class="chips"><button type="button" data-v="TUNAI">Tunai (dari laci)</button><button type="button" data-v="TRANSFER">Transfer / QRIS</button></div>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Catat setoran</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      const mark = () => $$('[data-v]', m).forEach(b => b.classList.toggle('on', b.dataset.v === via));
      $$('[data-v]', m).forEach(b => b.onclick = () => { via = b.dataset.v; mark(); }); mark();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const a = Math.round(num($('#a', m).value)); if (a < 1 || a > bal) { toast('Isi jumlah 1 sampai ' + rp(bal) + '.', 4000); return; }
        if (!(await approve('Setor uang titipan', `${esc(name)}: <b>${rp(a)}</b>`))) return;
        await setMeta('consPay', [...consPays(), { id: uid(), ts: Date.now(), name, amount: a, via }]);
        close(); toast('Setoran tercatat ✅'); if (TAB === 'titip') viewTitip();
      };
    },
  });
}
function viewTitip() {
  const names = consNames();
  $('#view').innerHTML = `<h2>Barang Titipan</h2>
    <p class="muted">Yang disetor ke penitip hanya barang yang terjual. Daftarkan dulu barangnya di menu <b>Produk</b>, bagian "Barang titipan", lalu terima jumlahnya di sini.</p>
    ${names.length ? names.map((n, i) => { const bal = consBalance(n), items = consItems(n); return `<div class="card"><b style="font-size:17px">${esc(n)}</b><br>Belum disetor: <b>${rp(Math.max(0, bal))}</b>
      <div class="row" style="margin:8px 0"><button class="btn sm pri" data-pay="${i}" ${bal > 0 ? '' : 'disabled'}>Setor</button><button class="btn sm ghost" data-wa="${i}">💬 Kirim rekap</button></div>
      ${items.map(it => `<div class="ir"><div><span class="n">${esc(it.name)}</span><small>Sisa ${esc(fmtQty(it, itemState(it).qty))} · ${it.consMode === 'PERSEN' ? 'bagian toko ' + it.consShare + '%' : 'setor ' + rp(it.buy) + '/' + esc(it.uS)}</small></div><div class="r"><button class="btn sm ghost" data-in="${it.id}">Terima</button> <button class="btn sm ghost" data-back="${it.id}">Kembalikan</button></div></div>`).join('')}</div>`; }).join('')
      : '<div class="empty">Belum ada barang titipan.</div><button class="btn pri full" id="go">Buka menu Produk</button>'}`;
  const g = $('#go'); if (g) g.onclick = () => go('barang');
  $$('[data-pay]').forEach(b => b.onclick = () => consPayDialog(names[+b.dataset.pay]));
  $$('[data-wa]').forEach(b => b.onclick = () => waDialog('Rekap titipan', consText(names[+b.dataset.wa])));
  $$('[data-in]').forEach(b => b.onclick = () => consQtyDialog(S.items.get(b.dataset.in), 'IN'));
  $$('[data-back]').forEach(b => b.onclick = () => consQtyDialog(S.items.get(b.dataset.back), 'OUT'));
}
