'use strict';
/* ===== Inti aplikasi: data, hitung stok, cadangan, impor ===== */
const VERSION_LABEL = 'v50';
const APP_NAME = 'Tosasa Kasir';
const APP_VER = '0.1 (Tahap 1)';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = n => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const pad = n => String(n).padStart(2, '0');
const dstr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const todayStr = () => dstr(new Date());
const fmtDate = s => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '-');
const fmtTime = ts => { const d = new Date(ts); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
// Angka gaya Indonesia: "Rp 4.500" = 4500, "1,5" = 1,5, "3,500" = 3500
const num = v => {
  let s = String(v ?? '').replace(/rp/ig, '').replace(/\s/g, '').replace(/[^\d.,-]/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s); return isFinite(n) ? n : 0;
};

function daysTo(exp) {
  return Math.round((new Date(exp + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 864e5);
}
function addMonths(base, m) {
  const d = new Date(base + 'T00:00:00'); const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + m);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last)); return dstr(d);
}
// terima 2027-03-01, 01/03/2027, 3/2027, 03-2027
function parseDateAny(s) {
  s = String(s || '').trim(); if (!s || s === '-') return null;
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
  if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/))) return m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1]);
  if ((m = s.match(/^(\d{1,2})[\/.-](\d{4})$/))) return m[2] + '-' + pad(+m[1]) + '-01';
  return null;
}

/* ---------- Status data ---------- */
const S = {
  items: new Map(), list: [], bc: new Map(), evBy: new Map(), stock: new Map(),
  sales: [], meta: {}, cart: [], masuk: null,
  cust: new Map(), ledger: [], returns: [], purchases: [], // kasbon: pelanggan dan buku utang/bayar
};
// saldo kasbon pelanggan = total utang - total bayar
const custBal = id => S.ledger.reduce((s, e) => (e.custId === id ? s + (e.type === 'UTANG' ? e.amount : -e.amount) : s), 0);
const totalPiutang = () => { let t = 0; for (const e of S.ledger) t += e.type === 'UTANG' ? e.amount : -e.amount; return t; };

/* ---------- Hitung stok (FEFO) ----------
   Yang disimpan adalah KEJADIAN (masuk, jual, hitung ulang), bukan angka stok akhir.
   Stok dihitung ulang dari kejadian: barang yang paling cepat kedaluwarsa keluar duluan.
   Cara ini aman kalau dua HP menjual bersamaan: tidak ada angka yang saling menimpa. */
const cmpExp = (a, b) => (a.exp === b.exp ? 0 : a.exp === null ? 1 : b.exp === null ? -1 : a.exp < b.exp ? -1 : 1);

function replay(evs) {
  const batches = []; let short = 0;
  for (const e of evs) {
    if (e.q > 0) {
      let add = e.q;
      if (short > 0) { const c = Math.min(short, add); short -= c; add -= c; }
      if (add > 0) {
        const exp = e.exp || null; const b = batches.find(x => x.exp === exp);
        if (b) b.qty += add; else batches.push({ exp, qty: add });
      }
    } else if (e.q < 0) {
      let need = -e.q; batches.sort(cmpExp);
      for (const b of batches) { if (need <= 0) break; const t = Math.min(b.qty, need); b.qty -= t; need -= t; }
      if (need > 0) short += need;
    }
  }
  const live = batches.filter(b => b.qty > 0).sort(cmpExp);
  return { qty: live.reduce((s, b) => s + b.qty, 0) - short, batches: live, short };
}
function recomputeItem(id) {
  const evs = S.evBy.get(id) || [];
  evs.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
  S.stock.set(id, replay(evs));
}
function recomputeAll() { S.stock = new Map(); for (const id of S.items.keys()) recomputeItem(id); }

/* ---------- Satuan & tampilan jumlah ---------- */
function unitsOf(it) {
  const a = [{ k: 'S', name: it.uS || 'pcs', n: 1, price: it.pS || 0 }];
  if (it.midQty > 1) a.push({ k: 'M', name: it.uM || 'pak', n: it.midQty, price: it.pM || (it.pS || 0) * it.midQty });
  if (it.bigQty > 1) a.push({ k: 'B', name: it.uB || 'dus', n: it.bigQty, price: it.pB || (it.pS || 0) * it.bigQty });
  return a;
}
function fmtQty(it, q) {
  const neg = q < 0; let r = Math.abs(q); const parts = [];
  const B = it.bigQty > 1 ? it.bigQty : 0, M = it.midQty > 1 ? it.midQty : 0;
  if (B) { const x = Math.floor(r / B); if (x) { parts.push(x + ' ' + (it.uB || 'dus')); r -= x * B; } }
  if (M) { const x = Math.floor(r / M); if (x) { parts.push(x + ' ' + (it.uM || 'pak')); r -= x * M; } }
  if (r || !parts.length) parts.push(r + ' ' + (it.uS || 'pcs'));
  return (neg ? '−' : '') + parts.join(' ');
}
function itemState(it) {
  const st = S.stock.get(it.id) || { qty: 0, batches: [] };
  const near = st.batches.find(b => b.exp);
  const days = near ? daysTo(near.exp) : null;
  return { qty: st.qty, batches: st.batches, days, out: st.qty <= 0 && !(it.starter && !(S.evBy.get(it.id) || []).length), low: st.qty > 0 && it.min > 0 && st.qty <= it.min };
}

/* ---------- Muat & indeks ---------- */
function reindex() {
  S.bc = new Map(); S.list = [];
  for (const it of S.items.values()) {
    if (it.barcode) S.bc.set(it.barcode, { it, u: 'S' });
    if (it.bcM) S.bc.set(it.bcM, { it, u: 'M' });
    if (it.bcB) S.bc.set(it.bcB, { it, u: 'B' });
    const hay = (it.name + ' ' + (it.alias || '') + ' ' + (it.barcode || '') + ' ' + (it.cat || '')).toLowerCase();
    S.list.push({ it, hay, hayC: hay.replace(/[\s.,_\/-]+/g, '') }); // hayC: tanpa spasi, supaya "5kg" cocok dengan "5 kg"
  }
  S.list.sort((a, b) => a.it.name.localeCompare(b.it.name, 'id'));
}
async function loadAll() {
  const [items, events, sales, meta, custs, ledger, rets, purs] = await Promise.all([getAll('items'), getAll('events'), getAll('sales'), getAll('meta'), getAll('customers'), getAll('ledger'), getAll('returns'), getAll('purchases')]);
  S.expenses = await getAll('expenses');
  S.purchases = purs.sort((a, b) => b.ts - a.ts);
  S.returns = rets.sort((a, b) => b.ts - a.ts);
  S.cust = new Map(custs.map(c => [c.id, c])); S.ledger = ledger.sort((a, b) => a.ts - b.ts);
  S.items = new Map(items.map(i => [i.id, i]));
  S.evBy = new Map();
  for (const e of events) { if (!S.evBy.has(e.itemId)) S.evBy.set(e.itemId, []); S.evBy.get(e.itemId).push(e); }
  S.sales = sales.sort((a, b) => b.ts - a.ts);
  S.meta = Object.fromEntries(meta.map(m => [m.key, m.value]));
  reindex(); recomputeAll();
}
function search(q, max = 8) {
  q = String(q || '').toLowerCase().trim(); if (!q) return [];
  const toks = q.split(/\s+/); const out = [];
  for (const x of S.list) {
    if (toks.every(t => x.hay.includes(t) || x.hayC.includes(t.replace(/[.,_\/-]+/g, '')))) {
      out.push(x.it); if (out.length >= 400) break;
    }
  }
  const nm = q;
  out.sort((a, b) => (b.name.toLowerCase().startsWith(nm) - a.name.toLowerCase().startsWith(nm)));
  return out.slice(0, max);
}

/* ---------- Simpan ---------- */
async function setMeta(key, value) { S.meta[key] = value; await commit([{ s: 'meta', put: { key, value } }]); }

async function saveItem(it) {
  if (!it.id) it.id = uid(); // barang baru dari formulir belum punya id
  it.updatedAt = Date.now(); if (!it.createdAt) it.createdAt = it.updatedAt;
  await commit([{ s: 'items', put: it }]);
  S.items.set(it.id, it); reindex();
  if (!S.stock.has(it.id)) recomputeItem(it.id);
}
async function deleteItem(id) {
  const ops = [{ s: 'items', del: id }];
  for (const e of S.evBy.get(id) || []) ops.push({ s: 'events', del: e.id });
  await commit(ops);
  S.items.delete(id); S.evBy.delete(id); S.stock.delete(id); reindex();
}
async function addEvents(evs, extraOps = []) {
  await commit([...evs.map(e => ({ s: 'events', put: e })), ...extraOps]);
  const touched = new Set();
  for (const e of evs) { if (!S.evBy.has(e.itemId)) S.evBy.set(e.itemId, []); S.evBy.get(e.itemId).push(e); touched.add(e.itemId); }
  touched.forEach(recomputeItem);
}
async function saveSale(lines, cash, kasbon, qris) { // kasbon: { custId, amount } = bagian yang belum dibayar
  if (licExpired()) throw new Error('Masa uji coba sudah habis. Aktifkan di menu Pengaturan (ikon roda gigi).');
  const ts = Date.now(); const id = uid();
  const sl = lines.map(l => {
    const it = S.items.get(l.itemId); const u = unitsOf(it).find(x => x.k === l.u) || unitsOf(it)[0];
    return { itemId: it.id, name: it.name, unit: u.name, n: u.n, qty: l.qty, price: l.price, gross: l.gross ?? l.price, list: l.list ?? l.price, cost: consCost(it, u.n, l.price), ...(it.consignor ? { cons: it.consignor } : {}) };
  });
  const total = Math.round(sl.reduce((s, l) => s + l.qty * l.price, 0));
  const sale = { id, ts, lines: sl, total, cash: (kasbon || qris) ? (cash || 0) : (cash || total), void: false };
  if (qris > 0) sale.qris = Math.round(qris);
  const extra = [{ s: 'sales', put: sale }]; let led = null;
  for (const l of lines) { // harga yang pertama kali diketik disimpan ke barang; harga yang sudah ada tidak pernah diubah
    const it = S.items.get(l.itemId), u = unitsOf(it).find(x => x.k === l.u) || unitsOf(it)[0], harga = Math.round(l.gross ?? l.price);
    if (!u.price && harga > 0) { it['p' + u.k] = harga; it.updatedAt = ts; extra.push({ s: 'items', put: it }); }
  }
  if (kasbon && kasbon.amount > 0) {
    sale.credit = { custId: kasbon.custId, amount: kasbon.amount };
    led = { id: uid(), ts, custId: kasbon.custId, type: 'UTANG', amount: kasbon.amount, saleId: id, note: sl.map(l => l.name + ' ×' + l.qty).join(', ').slice(0, 120) };
    extra.push({ s: 'ledger', put: led });
  }
  const evs = sl.map(l => ({ id: uid(), ts, itemId: l.itemId, q: -(l.qty * l.n), exp: null, kind: 'SALE', ref: id, unit: l.unit, uq: l.qty }));
  await addEvents(evs, extra);
  S.sales.unshift(sale); if (led) S.ledger.push(led);
  await licOnSale();
  return sale;
}
async function voidSale(sale) {
  const ops = []; const ids = new Set();
  for (const [itemId, evs] of S.evBy) {
    for (const e of evs) if (e.ref === sale.id) { ops.push({ s: 'events', del: e.id }); ids.add(itemId); }
  }
  sale.void = true; ops.push({ s: 'sales', put: sale });
  const ledGone = S.ledger.filter(e => e.saleId === sale.id); // utang dari penjualan ini ikut batal
  ledGone.forEach(e => ops.push({ s: 'ledger', del: e.id }));
  await commit(ops);
  if (ledGone.length) S.ledger = S.ledger.filter(e => e.saleId !== sale.id);
  for (const itemId of ids) { S.evBy.set(itemId, S.evBy.get(itemId).filter(e => e.ref !== sale.id)); recomputeItem(itemId); }
}
const salesToday = () => { const t0 = new Date(todayStr() + 'T00:00:00').getTime(); return S.sales.filter(s => !s.void && s.ts >= t0); };

/* ---------- Cadangan ---------- */
const EXTRA_META = ['strukAddr', 'strukPhone', 'strukFoot', 'strukW', 'strukAsk', 'taxMode', 'zakatMode', 'zakatCash', 'zakatNisab', 'expCats', 'consPay', 'consCarry', 'ppnRate'];
async function exportBackup(opt = {}) {
  const [items, events, sales, meta, customers, ledger, returns, purchases] = await Promise.all([getAll('items'), getAll('events'), getAll('sales'), getAll('meta'), getAll('customers'), getAll('ledger'), getAll('returns'), getAll('purchases')]);
  const expenses = await getAll('expenses');
  const data = { app: 'notajadi', version: 6, expenses, exportedAt: new Date().toISOString(), items, events, sales, customers, ledger, returns, purchases, meta: meta.filter(m => !['lastBackup', 'pin', 'pinMin', 'opname', ...LIC_KEYS].includes(m.key)) };
  const name = 'cadangan-tosasa-kasir-' + todayStr() + '.json';
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  let shared = false;
  if (opt.share && navigator.canShare) { // lembar bagikan HP: kirim ke WhatsApp / Drive / email
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Cadangan Tosasa Kasir', text: 'Cadangan data Tosasa Kasir ' + todayStr() }); shared = true; }
      catch (e) { if (e && e.name === 'AbortError') return { cancelled: true }; }
    }
  }
  if (!shared) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  await setMeta('lastBackup', Date.now());
  return { items: items.length, events: events.length, sales: sales.length, shared };
}
async function importBackup(text) {
  const d = JSON.parse(text);
  if (d.app !== 'notajadi' || !Array.isArray(d.items)) throw new Error('Ini bukan file cadangan Tosasa Kasir (atau Nota Jadi).');
  const ops = [{ s: 'items', clear: true }, { s: 'events', clear: true }, { s: 'sales', clear: true }, { s: 'customers', clear: true }, { s: 'ledger', clear: true }, { s: 'returns', clear: true }, { s: 'purchases', clear: true }, { s: 'expenses', clear: true }];
  (d.expenses || []).forEach(x => ops.push({ s: 'expenses', put: x }));
  (d.purchases || []).forEach(x => ops.push({ s: 'purchases', put: x }));
  (d.returns || []).forEach(x => ops.push({ s: 'returns', put: x }));
  (d.customers || []).forEach(x => ops.push({ s: 'customers', put: x }));
  (d.ledger || []).forEach(x => ops.push({ s: 'ledger', put: x }));
  if (Array.isArray(d.meta)) { // cadangan versi 2 menyimpan pengaturan dan ringkasan tren
    for (const k of ['trend', 'closed', 'lastClose', 'storeName', 'opname', 'opnameLast', 'kasbonLimit', 'qris', 'qrisName', 'qrisAuto', ...EXTRA_META]) ops.push({ s: 'meta', del: k });
    d.meta.filter(x => !LIC_KEYS.includes(x.key)).forEach(x => ops.push({ s: 'meta', put: x }));
  }
  d.items.forEach(x => ops.push({ s: 'items', put: x }));
  (d.events || []).forEach(x => ops.push({ s: 'events', put: x }));
  (d.sales || []).forEach(x => ops.push({ s: 'sales', put: x }));
  await commit(ops); await loadAll();
}
async function wipeAll() {
  await commit([{ s: 'expenses', clear: true }, ...EXTRA_META.map(k => ({ s: 'meta', del: k })),
    { s: 'items', clear: true }, { s: 'events', clear: true }, { s: 'sales', clear: true }, { s: 'customers', clear: true }, { s: 'ledger', clear: true }, { s: 'returns', clear: true }, { s: 'purchases', clear: true },
    { s: 'meta', del: 'trend' }, { s: 'meta', del: 'closed' }, { s: 'meta', del: 'lastClose' }, { s: 'meta', del: 'opname' }, { s: 'meta', del: 'opnameLast' }, { s: 'meta', del: 'pin' }, { s: 'meta', del: 'pinMin' }, { s: 'meta', del: 'kasbonLimit' }, { s: 'meta', del: 'qris' }, { s: 'meta', del: 'qrisName' }, { s: 'meta', del: 'qrisAuto' }, { s: 'meta', del: 'seeded' }]);
  await loadAll();
}

/* ---------- Impor CSV ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
const CSV_HEAD = ['barcode', 'nama', 'satuan_kecil', 'satuan_pak', 'isi_pak', 'barcode_pak', 'satuan_dus', 'isi_dus', 'barcode_dus',
  'harga_beli', 'harga_ecer', 'harga_pak', 'harga_dus', 'stok_min', 'kategori', 'stok_awal', 'kedaluwarsa'];
function csvTemplate() {
  return '﻿' + CSV_HEAD.join(',') + '\n' +
    '8999999000011,Indomie Goreng,bks,pak,5,,dus,40,,2900,3500,16500,125000,10,Mi instan,80,2027-03-01\n' +
    '8999999000028,Kopi Kapal Api Sachet,sachet,renteng,10,,dus,100,,1250,1500,14000,140000,20,Kopi,,\n';
}
async function importCSV(text) {
  const rows = parseCSV(text); if (rows.length < 2) throw new Error('File kosong atau hanya berisi judul kolom.');
  const key = h => h.toLowerCase().replace(/[^a-z]/g, '');
  const head = rows[0].map(key); const ix = n => head.indexOf(key(n));
  const col = Object.fromEntries(CSV_HEAD.map(h => [h, ix(h)]));
  if (col.nama < 0) throw new Error('Kolom "nama" tidak ditemukan. Unduh contoh file lalu isi sesuai kolomnya.');
  const get = (r, h) => (col[h] >= 0 ? String(r[col[h]] ?? '').trim() : '');
  let added = 0, updated = 0, skipped = 0; const evs = []; const byName = new Map([...S.items.values()].map(i => [i.name.toLowerCase(), i]));
  const ops = []; const seen = new Set();
  for (const r of rows.slice(1)) {
    const name = get(r, 'nama'); if (!name) { skipped++; continue; }
    const barcode = get(r, 'barcode').replace(/\s/g, '');
    let it = (barcode && S.bc.get(barcode)?.it) || byName.get(name.toLowerCase());
    const isNew = !it;
    if (isNew) it = { id: uid(), alias: '', cat: '', min: 0, fav: false, buy: 0, pS: 0, pM: 0, pB: 0, midQty: 0, bigQty: 0, uS: 'pcs', uM: 'pak', uB: 'dus', barcode: '', bcM: '', bcB: '' };
    if (barcode) it.barcode = barcode;
    it.name = name;
    if (get(r, 'satuan_kecil')) it.uS = get(r, 'satuan_kecil');
    if (get(r, 'satuan_pak')) it.uM = get(r, 'satuan_pak');
    if (get(r, 'isi_pak')) it.midQty = Math.max(0, Math.round(num(get(r, 'isi_pak'))));
    if (get(r, 'barcode_pak')) it.bcM = get(r, 'barcode_pak');
    if (get(r, 'satuan_dus')) it.uB = get(r, 'satuan_dus');
    if (get(r, 'isi_dus')) it.bigQty = Math.max(0, Math.round(num(get(r, 'isi_dus'))));
    if (get(r, 'barcode_dus')) it.bcB = get(r, 'barcode_dus');
    if (get(r, 'harga_beli')) it.buy = num(get(r, 'harga_beli'));
    if (get(r, 'harga_ecer')) it.pS = num(get(r, 'harga_ecer'));
    if (get(r, 'harga_pak')) it.pM = num(get(r, 'harga_pak'));
    if (get(r, 'harga_dus')) it.pB = num(get(r, 'harga_dus'));
    if (get(r, 'stok_min')) it.min = num(get(r, 'stok_min'));
    if (get(r, 'kategori')) it.cat = get(r, 'kategori');
    it.updatedAt = Date.now(); if (!it.createdAt) it.createdAt = it.updatedAt;
    if (seen.has(it.id)) { skipped++; continue; } seen.add(it.id);
    ops.push({ s: 'items', put: it }); S.items.set(it.id, it); byName.set(name.toLowerCase(), it);
    if (barcode) S.bc.set(barcode, { it, u: 'S' });
    isNew ? added++ : updated++;
    const so = num(get(r, 'stok_awal'));
    if (so > 0 && isNew) evs.push({ id: uid(), ts: Date.now(), itemId: it.id, q: Math.round(so), exp: parseDateAny(get(r, 'kedaluwarsa')), kind: 'IN', unit: it.uS, uq: Math.round(so), cost: it.buy });
  }
  evs.forEach(e => ops.push({ s: 'events', put: e }));
  await commit(ops);
  for (const e of evs) { if (!S.evBy.has(e.itemId)) S.evBy.set(e.itemId, []); S.evBy.get(e.itemId).push(e); }
  reindex(); recomputeAll();
  return { added, updated, skipped, stok: evs.length };
}

/* ---------- Data contoh & uji ---------- */
const DEMO = [
  // nama, satuan, pak, isiPak, dus, isiDus, beli, ecer, pak, dus, min, stokAwal, hari kedaluwarsa
  ['Indomie Goreng', 'bks', 'pak', 5, 'dus', 40, 2900, 3500, 16500, 125000, 20, 120, 300],
  ['Indomie Soto', 'bks', 'pak', 5, 'dus', 40, 2800, 3400, 16000, 122000, 20, 60, 25],
  ['Mie Sedaap Goreng', 'bks', 'pak', 5, 'dus', 40, 2850, 3500, 16500, 124000, 20, 45, 200],
  ['Kopi Kapal Api Sachet', 'sachet', 'renteng', 10, 'dus', 100, 1250, 1500, 14000, 140000, 30, 200, 400],
  ['Kopi Good Day Cappuccino', 'sachet', 'renteng', 10, 'dus', 120, 1400, 2000, 19000, 220000, 30, 150, 80],
  ['Susu Kental Manis Frisian Flag', 'sachet', 'renteng', 12, 'dus', 48, 1300, 2000, 22000, 85000, 12, 36, 20],
  ['Gula Pasir 1 kg', 'kg', 'karung', 25, '', 0, 15500, 17000, 410000, 0, 10, 40, 500],
  ['Minyak Goreng Bimoli 1 L', 'btl', 'pak', 6, 'dus', 12, 17500, 19500, 115000, 225000, 6, 24, 330],
  ['Beras Premium 5 kg', 'karung', '', 0, '', 0, 64000, 70000, 0, 0, 3, 14, 250],
  ['Telur Ayam', 'butir', 'tray', 30, 'peti', 180, 2000, 2400, 70000, 420000, 30, 90, 14],
  ['Teh Botol Sosro 450ml', 'btl', 'pak', 6, 'dus', 24, 4300, 5500, 31000, 120000, 12, 48, 120],
  ['Aqua Botol 600ml', 'btl', 'pak', 6, 'dus', 24, 2700, 3500, 20000, 77000, 12, 72, 500],
  ['Aqua Gelas 220ml', 'gls', 'pak', 12, 'dus', 48, 650, 1000, 11000, 41000, 24, 96, 450],
  ['Pocari Sweat 350ml', 'btl', 'pak', 6, 'dus', 24, 6000, 7000, 40000, 150000, 12, 48, 18],
  ['Roti Tawar Sari Roti', 'bks', '', 0, '', 0, 12500, 15000, 0, 0, 3, 6, 4],
  ['Biskuit Roma Kelapa', 'bks', 'pak', 6, 'dus', 24, 8500, 10000, 58000, 225000, 6, 18, 150],
  ['Chitato Sapi Panggang', 'bks', 'pak', 10, 'dus', 40, 8700, 10500, 98000, 380000, 10, 30, 90],
  ['Sabun Mandi Lifebuoy', 'bks', 'pak', 6, 'dus', 72, 3000, 4000, 22500, 255000, 12, 36, 700],
  ['Shampo Clear Sachet', 'sachet', 'renteng', 12, 'dus', 144, 1000, 1500, 16500, 190000, 24, 120, 600],
  ['Sabun Cuci Piring Sunlight 800ml', 'btl', 'pak', 6, 'dus', 24, 14000, 17000, 98000, 380000, 4, 12, 600],
  ['Deterjen Rinso Sachet', 'sachet', 'renteng', 12, 'dus', 144, 1100, 1500, 16500, 190000, 24, 144, 700],
  ['Garam Dapur Refina', 'bks', 'pak', 10, 'dus', 100, 2500, 3500, 31000, 300000, 10, 30, 800],
  ['Kecap Manis ABC 275ml', 'btl', 'pak', 12, 'dus', 24, 10500, 13000, 140000, 270000, 6, 12, 400],
  ['Saos Sambal Indofood 135ml', 'btl', 'pak', 12, 'dus', 24, 5500, 7000, 76000, 150000, 6, 18, 8],
  ['Tepung Terigu Segitiga Biru 1 kg', 'bks', 'pak', 10, '', 0, 12500, 14500, 140000, 0, 4, 20, 180],
  ['Rokok Contoh A 12', 'bks', 'slop', 10, 'bal', 100, 24000, 27000, 260000, 2600000, 10, 30, 0],
  ['Obat Sakit Kepala Paramex', 'strip', 'box', 25, '', 0, 1500, 2000, 48000, 0, 25, 50, 90],
  ['Pembalut Charm', 'bks', 'pak', 12, 'dus', 48, 9500, 12000, 135000, 520000, 6, 14, 450],
  ['Sikat Gigi Formula', 'pcs', 'lusin', 12, 'dus', 144, 3500, 5000, 52000, 600000, 6, 24, 0],
  ['Pasta Gigi Pepsodent 75g', 'pcs', 'pak', 12, 'dus', 72, 6800, 9000, 98000, 570000, 6, 24, 600],
];
async function seedDemo() {
  const now = Date.now(); const ops = []; const evs = []; let n = 0;
  for (const d of DEMO) {
    n++;
    const it = { id: uid(), demo: true, barcode: '20000000' + String(n).padStart(5, '0'), bcM: '', bcB: '', name: d[0], alias: '', cat: 'Contoh',
      uS: d[1], uM: d[2] || 'pak', midQty: d[3] || 0, uB: d[4] || 'dus', bigQty: d[5] || 0, buy: d[6], pS: d[7], pM: d[8] || 0, pB: d[9] || 0,
      min: d[10], fav: n <= 8, createdAt: now, updatedAt: now };
    S.items.set(it.id, it); ops.push({ s: 'items', put: it });
    const exp = d[12] > 0 ? dstr(new Date(Date.now() + d[12] * 864e5)) : null;
    evs.push({ id: uid(), ts: now - 1000, itemId: it.id, q: d[11], exp, kind: 'IN', unit: it.uS, uq: d[11], cost: it.buy, demo: true });
  }
  evs.forEach(e => ops.push({ s: 'events', put: e }));
  await commit(ops);
  for (const e of evs) { if (!S.evBy.has(e.itemId)) S.evBy.set(e.itemId, []); S.evBy.get(e.itemId).push(e); }
  reindex(); recomputeAll(); return DEMO.length;
}
async function removeDemo() {
  const ids = [...S.items.values()].filter(i => i.demo).map(i => i.id);
  for (const id of ids) await deleteItem(id);
  return ids.length;
}
// Alat uji (hanya dipanggil dari konsol): buat banyak barang untuk mengetes kecepatan
async function seedBulk(count) {
  const ops = []; const now = Date.now();
  for (let i = 0; i < count; i++) {
    const it = { id: uid(), demo: true, barcode: '3' + String(i).padStart(12, '0'), bcM: '', bcB: '', name: 'Barang Uji ' + i + ' ' + ['Rasa Ayam', 'Rasa Sapi', 'Rasa Soto', 'Jumbo', 'Mini'][i % 5],
      alias: '', cat: 'Uji', uS: 'pcs', uM: 'pak', midQty: 6, uB: 'dus', bigQty: 24, buy: 1000 + (i % 50) * 100, pS: 1500 + (i % 50) * 100, pM: 8500, pB: 33000, min: 5, fav: false, createdAt: now, updatedAt: now };
    S.items.set(it.id, it); ops.push({ s: 'items', put: it });
    if (i % 2 === 0) ops.push({ s: 'events', put: { id: uid(), ts: now - 5000, itemId: it.id, q: 20 + (i % 30), exp: i % 7 === 0 ? dstr(new Date(now + (i % 120) * 864e5)) : null, kind: 'IN', unit: 'pcs', uq: 20, cost: it.buy, demo: true } });
  }
  await commit(ops);
  const evs = await getAll('events'); S.evBy = new Map();
  for (const e of evs) { if (!S.evBy.has(e.itemId)) S.evBy.set(e.itemId, []); S.evBy.get(e.itemId).push(e); }
  reindex(); recomputeAll(); return S.items.size;
}
