'use strict';
/* ===== Kasbon pelanggan: catat utang, terima pembayaran, ingatkan lewat WhatsApp =====
   customers: { id, name, phone, createdAt }
   ledger   : { id, ts, custId, type: 'UTANG' | 'BAYAR', amount, saleId?, note }
   Saldo = total UTANG - total BAYAR. Penjualan kasbon otomatis membuat baris UTANG. */
const KB = { q: '', all: false };
const KASBON_LIMIT_DEFAULT = 500000;
const kasbonLimit = () => (S.meta.kasbonLimit === undefined ? KASBON_LIMIT_DEFAULT : S.meta.kasbonLimit); // 0 = tanpa batas
// sisa kasbon yang masih boleh dicatat untuk pelanggan (Infinity kalau tanpa batas)
const kasbonRoom = id => { const L = kasbonLimit(); return L > 0 ? Math.max(0, L - custBal(id)) : Infinity; };
function limitMsg(id, rest) {
  const L = kasbonLimit(), bal = custBal(id), room = kasbonRoom(id);
  return `Melebihi batas kasbon ${rp(L)} per pelanggan.\nKasbon saat ini ${rp(bal)}, sisa batas ${rp(room)}.\nAgar bisa dicatat, minta pelanggan membayar minimal ${rp(rest - room)} sekarang, atau lunasi sebagian kasbon lama dulu.`;
}

async function saveCust(c) {
  c.updatedAt = Date.now(); if (!c.createdAt) c.createdAt = c.updatedAt;
  await commit([{ s: 'customers', put: c }]); S.cust.set(c.id, c); return c;
}
async function addLedger(custId, type, amount, note, via) {
  const e = { id: uid(), ts: Date.now(), custId, type, amount: Math.round(amount), note: note || '', saleId: null, via: via || 'TUNAI' };
  await commit([{ s: 'ledger', put: e }]); S.ledger.push(e); return e;
}
function waNumber(p) { // 08123 -> 628123
  let d = String(p || '').replace(/\D/g, ''); if (!d) return '';
  if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d;
  return d;
}
const custLast = id => { let t = 0; for (const e of S.ledger) if (e.custId === id && e.ts > t) t = e.ts; return t; };
const custOldestOpen = id => { // umur utang terakhir yang belum lunas (perkiraan: utang terakhir)
  let t = 0; for (const e of S.ledger) if (e.custId === id && e.type === 'UTANG' && e.ts > t) t = e.ts; return t;
};
const custList = () => [...S.cust.values()].map(c => ({ c, bal: custBal(c.id), last: custLast(c.id) }));
const kasbonLate = () => custList().filter(x => x.bal > 0 && Date.now() - custOldestOpen(x.c.id) > 30 * 864e5).length;

/* ---------- Pilih / tambah pelanggan (dipakai kasir dan layar Kasbon) ---------- */
function custPicker(onPick, title = 'Pilih pelanggan') {
  modal(`<h3>${esc(title)}</h3>
    <input id="cq" type="search" placeholder="Cari nama atau nomor HP" autocomplete="off">
    <div id="cl" style="margin-top:8px"></div>
    <div class="card" style="margin-top:8px"><b>➕ Pelanggan baru</b>
      <label>Nama</label><input id="cn" type="text" placeholder="Contoh: Bu Siti" autocomplete="off">
      <label>Nomor HP / WhatsApp (boleh kosong)</label><input id="cp" type="tel" inputmode="tel" placeholder="08xxxxxxxxxx">
      <button class="btn pri full" id="cs" style="margin-top:8px">Simpan &amp; pilih</button></div>
    <button class="btn ghost full" id="cx" style="margin-top:8px">Batal</button>`, {
    onMount: (m, close) => {
      const draw = () => {
        const q = $('#cq', m).value.trim().toLowerCase();
        const rows = custList().filter(x => !q || (x.c.name + ' ' + (x.c.phone || '')).toLowerCase().includes(q)).sort((a, b) => b.bal - a.bal || a.c.name.localeCompare(b.c.name, 'id')).slice(0, 30);
        $('#cl', m).innerHTML = rows.length ? rows.map(x => `<button class="ir" data-id="${x.c.id}"><div><span class="n">${esc(x.c.name)}</span><small>${esc(x.c.phone || 'tanpa nomor')}${kasbonLimit() > 0 ? ' · sisa batas ' + rp(kasbonRoom(x.c.id)) : ''}</small></div><div class="r"><b class="${x.bal > 0 ? 'dn' : ''}">${x.bal > 0 ? rp(x.bal) : 'lunas'}</b></div></button>`).join('') : '<div class="empty">Belum ada pelanggan yang cocok.</div>';
        $$('#cl .ir', m).forEach(b => b.onclick = () => { close(); onPick(b.dataset.id); });
      };
      $('#cq', m).oninput = debounce(draw, 80); draw();
      $('#cx', m).onclick = close;
      $('#cs', m).onclick = async () => {
        const name = $('#cn', m).value.trim(); if (!name) { toast('Isi nama pelanggan.'); return; }
        const dup = custList().find(x => x.c.name.toLowerCase() === name.toLowerCase());
        if (dup && !(await ask('Pelanggan "' + dup.c.name + '" sudah ada. Buat yang baru dengan nama sama?', 'Buat baru'))) return;
        const c = await saveCust({ id: uid(), name, phone: $('#cp', m).value.trim() });
        close(); onPick(c.id);
      };
    },
  });
}

/* ---------- Layar Kasbon ---------- */
function viewKasbon() {
  const list = custList(); const owing = list.filter(x => x.bal > 0);
  const t0 = new Date(todayStr() + 'T00:00:00').getTime();
  const baru = S.ledger.filter(e => e.ts >= t0 && e.type === 'UTANG').reduce((s, e) => s + e.amount, 0);
  const bayar = S.ledger.filter(e => e.ts >= t0 && e.type === 'BAYAR').reduce((s, e) => s + e.amount, 0);
  $('#view').innerHTML = `<h2>Kasbon</h2>
    <div class="sum"><div><b class="${owing.length ? 'dn' : ''}">${rp(totalPiutang())}</b><span>total belum dibayar (${owing.length} pelanggan)</span></div><div><b>${rp(bayar)}</b><span>diterima hari ini · kasbon baru ${rp(baru)}</span></div></div>
    <div class="searchrow"><input id="q" type="search" placeholder="Cari nama atau nomor HP" value="${esc(KB.q)}" autocomplete="off"></div>
    <div class="chips"><button data-f="0" class="${KB.all ? '' : 'on'}">Masih berutang (${owing.length})</button><button data-f="1" class="${KB.all ? 'on' : ''}">Semua (${list.length})</button></div>
    <div id="kl"></div>
    <button class="btn pri full" id="newc" style="margin-top:12px">➕ Pelanggan baru</button>
    <div class="card" style="margin-top:10px"><b>Batas kasbon per pelanggan:</b> ${kasbonLimit() > 0 ? rp(kasbonLimit()) : 'tanpa batas'} <button class="btn sm ghost" id="lim" style="margin-left:6px">Ubah</button></div>
    <p class="muted" style="margin-top:8px">Kasbon dicatat dari kasir: tekan <b>Bayar</b> lalu <b>📒 Kasbon</b>. Uang kasbon yang diterima nanti dicatat di sini.</p>`;
  $('#lim').onclick = () => modal(`<h3>Batas kasbon per pelanggan</h3><p class="muted">Kasbon baru ditolak kalau total utang pelanggan akan melewati batas ini. Isi 0 untuk tanpa batas.</p>
    <label>Batas (Rp)</label><input id="lv" type="number" inputmode="numeric" min="0" value="${kasbonLimit()}">
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    onMount: (m, close) => { $('#no', m).onclick = close; $('#ok', m).onclick = async () => { await setMeta('kasbonLimit', Math.max(0, Math.round(num($('#lv', m).value)))); close(); toast('Batas kasbon disimpan ✅', 2500); viewKasbon(); }; },
  });
  const draw = () => {
    const q = KB.q.trim().toLowerCase();
    const rows = list.filter(x => (KB.all || x.bal > 0) && (!q || (x.c.name + ' ' + (x.c.phone || '')).toLowerCase().includes(q))).sort((a, b) => b.bal - a.bal || a.c.name.localeCompare(b.c.name, 'id'));
    $('#kl', document).innerHTML = rows.length ? rows.map(x => {
      const age = x.bal > 0 ? Math.floor((Date.now() - custOldestOpen(x.c.id)) / 864e5) : null;
      return `<button class="ir" data-id="${x.c.id}"><div><span class="n">${esc(x.c.name)}</span><small>${esc(x.c.phone || 'tanpa nomor')}${age !== null ? ' · utang terakhir ' + (age === 0 ? 'hari ini' : age + ' hari lalu') : ''}</small></div><div class="r"><b class="${x.bal > 0 ? 'dn' : ''}">${x.bal > 0 ? rp(x.bal) : 'lunas'}</b>${age !== null && age > 30 ? '<br><span class="badge red">lewat 30 hari</span>' : ''}</div></button>`;
    }).join('') : `<div class="empty">${list.length ? 'Tidak ada yang cocok.' : 'Belum ada pelanggan kasbon.'}</div>`;
    $$('#kl .ir').forEach(b => b.onclick = () => custDetail(b.dataset.id));
  };
  $('#q').oninput = debounce(() => { KB.q = $('#q').value; draw(); }, 100);
  $$('[data-f]').forEach(b => b.onclick = () => { KB.all = b.dataset.f === '1'; viewKasbon(); });
  $('#newc').onclick = () => custPicker(id => custDetail(id), 'Tambah pelanggan');
  draw();
}

/* ---------- Detail pelanggan ---------- */
function custDetail(id) {
  const c = S.cust.get(id); if (!c) return;
  const bal = custBal(id);
  const led = S.ledger.filter(e => e.custId === id).sort((a, b) => b.ts - a.ts);
  modal(`<h3>${esc(c.name)}</h3>
    <p class="muted">${esc(c.phone || 'tanpa nomor HP')}</p>
    <div class="card"><span class="muted">Belum dibayar</span><b style="font-size:24px;display:block" class="${bal > 0 ? 'dn' : ''}">${bal > 0 ? rp(bal) : 'Lunas'}</b>${kasbonLimit() > 0 ? `<span class="muted">Batas ${rp(kasbonLimit())} · sisa batas ${rp(kasbonRoom(id))}</span>` : ''}</div>
    <div class="btnrow"><button class="btn pri" id="pay" ${bal > 0 ? '' : 'disabled'}>💵 Terima bayar</button><button class="btn ghost" id="add">➕ Tambah utang</button></div>
    ${bal > 0 && c.phone ? '<button class="btn ghost full" id="wa" style="margin-top:8px">💬 Ingatkan lewat WhatsApp</button>' : ''}
    <div class="sec">Riwayat</div>
    ${led.length ? `<div class="tw"><table class="rt"><tbody>${led.slice(0, 40).map(e => `<tr><td>${fmtTime(e.ts)}</td><td>${e.type === 'UTANG' ? 'Utang' : '<b class="up">Bayar</b>'}${e.note ? `<br><small class="muted">${esc(e.note)}</small>` : ''}</td><td class="n ${e.type === 'UTANG' ? 'dn' : 'up'}">${e.type === 'UTANG' ? '+' : '−'}${rp(e.amount)}${e.saleId || e.retId ? '' : `<br><button class="btn sm ghost" data-le="${e.id}">Ubah</button> <button class="btn sm red" data-ld="${e.id}">Hapus</button>`}</td></tr>`).join('')}</tbody></table></div>${led.length > 40 ? '<p class="muted">40 catatan terbaru.</p>' : ''}` : '<p class="muted">Belum ada catatan.</p>'}
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="ed">Ubah data</button><button class="btn ghost" id="x">Tutup</button></div>`, {
    onMount: (m, close) => {
      $('#x', m).onclick = () => { close(); if (TAB === 'kasbon') viewKasbon(); };
      $('#pay', m).onclick = () => { close(); payKasbonDialog(id); };
      $('#add', m).onclick = () => { close(); addUtangDialog(id); };
      const wa = $('#wa', m); if (wa) wa.onclick = () => {
        const msg = `Halo ${c.name}, mengingatkan kasbon di ${S.meta.storeName || 'toko kami'} sebesar ${rp(bal)}. Terima kasih 🙏`;
        window.open('https://wa.me/' + waNumber(c.phone) + '?text=' + encodeURIComponent(msg), '_blank');
      };
      $('#ed', m).onclick = () => { close(); editCustDialog(id); };
      $$('[data-le]', m).forEach(b => b.onclick = () => { const e = S.ledger.find(x => x.id === b.dataset.le); if (e) { close(); ledgerEdit(e); } });
      $$('[data-ld]', m).forEach(b => b.onclick = () => { const e = S.ledger.find(x => x.id === b.dataset.ld); if (e) { close(); ledgerDelete(e); } });
    },
    onClose: () => { if (TAB === 'kasbon') viewKasbon(); },
  });
}

function payKasbonDialog(id) {
  const c = S.cust.get(id); const bal = custBal(id);
  modal(`<h3>Terima bayar: ${esc(c.name)}</h3><p class="muted">Sisa kasbon <b>${rp(bal)}</b></p>
    <label>Jumlah diterima (Rp)</label><input id="amt" type="number" inputmode="numeric" min="1" value="${bal}">
    <div class="quick"><button class="btn sm ghost" id="full">Lunas (${rp(bal)})</button></div>
    <label>Dibayar lewat</label><select id="via"><option value="TUNAI">Tunai</option><option value="QRIS">QRIS (masuk rekening)</option></select>
    <label>Catatan (boleh kosong)</label><input id="nt" type="text" placeholder="Contoh: titip ke anak">
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    onMount: (m, close) => {
      $('#full', m).onclick = () => { $('#amt', m).value = bal; };
      $('#no', m).onclick = () => { close(); custDetail(id); };
      $('#ok', m).onclick = async () => {
        const a = Math.round(num($('#amt', m).value));
        if (a < 1) { toast('Isi jumlah yang diterima.'); return; }
        if (a > bal) { toast('Jumlah melebihi sisa kasbon (' + rp(bal) + ').', 4000); return; }
        await addLedger(id, 'BAYAR', a, $('#nt', m).value.trim(), $('#via', m).value);
        close(); toast(a === bal ? 'Lunas ✅ ' + c.name : 'Tercatat ✅ sisa ' + rp(bal - a), 3500); custDetail(id);
      };
    },
  });
}
function addUtangDialog(id) {
  const c = S.cust.get(id);
  modal(`<h3>Tambah utang: ${esc(c.name)}</h3><p class="muted">Untuk utang yang tidak lewat kasir (catatan lama atau barang di luar daftar).</p>
    <label>Jumlah utang (Rp)</label><input id="amt" type="number" inputmode="numeric" min="1">
    <label>Catatan</label><input id="nt" type="text" placeholder="Contoh: kasbon bulan lalu">
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, {
    onMount: (m, close) => {
      $('#no', m).onclick = () => { close(); custDetail(id); };
      $('#ok', m).onclick = async () => {
        const a = Math.round(num($('#amt', m).value)); if (a < 1) { toast('Isi jumlah utang.'); return; }
        if (a > kasbonRoom(id)) { toast('Melebihi batas kasbon ' + rp(kasbonLimit()) + '. Sisa batas ' + rp(kasbonRoom(id)) + '.', 5000); return; }
        await addLedger(id, 'UTANG', a, $('#nt', m).value.trim()); close(); toast('Utang tercatat ✅', 3000); custDetail(id);
      };
    },
  });
}
function editCustDialog(id) {
  const c = S.cust.get(id); const bal = custBal(id);
  modal(`<h3>Ubah pelanggan</h3>
    <label>Nama</label><input id="n" type="text" value="${esc(c.name)}">
    <label>Nomor HP / WhatsApp</label><input id="p" type="tel" inputmode="tel" value="${esc(c.phone || '')}">
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>
    <button class="btn red full" id="del" style="margin-top:8px" ${bal === 0 ? '' : 'disabled'}>Hapus pelanggan${bal === 0 ? '' : ' (lunasi dulu)'}</button>`, {
    onMount: (m, close) => {
      $('#no', m).onclick = () => { close(); custDetail(id); };
      $('#ok', m).onclick = async () => {
        const n = $('#n', m).value.trim(); if (!n) { toast('Nama tidak boleh kosong.'); return; }
        c.name = n; c.phone = $('#p', m).value.trim(); await saveCust(c); close(); toast('Tersimpan ✅', 2500); custDetail(id);
      };
      $('#del', m).onclick = async () => {
        if (!(await approve('Hapus pelanggan', esc(c.name) + '<br>Seluruh riwayat kasbonnya ikut terhapus.', { ok: 'Setujui & hapus', danger: true }))) return;
        const ops = [{ s: 'customers', del: id }]; S.ledger.filter(e => e.custId === id).forEach(e => ops.push({ s: 'ledger', del: e.id }));
        await commit(ops); S.cust.delete(id); S.ledger = S.ledger.filter(e => e.custId !== id);
        close(); toast('Pelanggan dihapus.', 2500); if (TAB === 'kasbon') viewKasbon();
      };
    },
  });
}

/* ---------- Dari kasir: catat sisa pembayaran sebagai kasbon ---------- */
function kasbonFromPay(total, paid, lines, doneCb) {
  const rest = total - paid;
  if (rest <= 0) { toast('Uang sudah cukup. Tidak ada sisa untuk kasbon.', 3500); return; }
  custPicker(async id => {
    const c = S.cust.get(id);
    const lama = custBal(id);
    if (rest > kasbonRoom(id)) { // lewat batas: tolak, tampilkan cara mengatasinya
      modal(`<h3>⛔ Batas kasbon terlewati</h3><p class="muted" style="white-space:pre-line">${esc(c.name + '\n' + limitMsg(id, rest))}</p><button class="btn pri full" id="ok">Mengerti</button>`, { onMount: (m, cl) => { $('#ok', m).onclick = cl; } });
      return;
    }
    if (!(await ask(`Catat ${rp(rest)} sebagai kasbon ${c.name}?${paid > 0 ? ' Dibayar sekarang ' + rp(paid) + '.' : ''}${lama > 0 ? ' Kasbon sebelumnya ' + rp(lama) + '.' : ''}`, 'Catat kasbon'))) return;
    try {
      const sale = await saveSale(lines, paid, { custId: id, amount: rest });
      doneCb(`Tersimpan ✅ kasbon ${c.name} ${rp(rest)} (total ${rp(lama + rest)})`, sale);
    } catch (e) { toast('Gagal menyimpan: ' + (e.message || e), 6000); }
  }, 'Kasbon untuk siapa?');
}

/* ---------- Laporan uang tunai & kasbon untuk satu periode ---------- */
function kasReport(from, to) {
  const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5;
  const day = new Map(); const get = k => { let e = day.get(k); if (!e) { e = { tunai: 0, qris: 0, kasbon: 0, manual: 0, bayar: 0, trx: 0 }; day.set(k, e); } return e; };
  let tunai = 0, kasbon = 0, omzet = 0, trxKasbon = 0, qris = 0, bayarQris = 0;
  for (const s of salesIn(from, to)) {
    const cr = s.credit ? s.credit.amount : 0; const k = dstr(new Date(s.ts)); const e = get(k);
    const qs = s.qris || 0; e.tunai += s.total - cr - qs; e.qris += qs; e.kasbon += cr; e.trx++; tunai += s.total - cr - qs; qris += qs; kasbon += cr; omzet += s.total; if (cr) trxKasbon++;
  }
  let manual = 0, bayar = 0, nBayar = 0, returKasbon = 0;
  for (const l of S.ledger) {
    if (l.ts < t0 || l.ts >= t1) continue; const e = get(dstr(new Date(l.ts)));
    if (l.type === 'BAYAR') { e.bayar += l.amount; bayar += l.amount; if (l.retId) returKasbon += l.amount; else { nBayar++; if (l.via === 'QRIS') { bayarQris += l.amount; e.qris += l.amount; } } }
    else if (!l.saleId) { e.manual += l.amount; manual += l.amount; }
  }
  const balAt = (id, cut) => S.ledger.reduce((s, l) => (l.ts < cut && (id === null || l.custId === id) ? s + (l.type === 'UTANG' ? l.amount : -l.amount) : s), 0);
  const rr = returReport(from, to); const returTunai = rr.cust.tunai, supUang = rr.sup.uang;
  const awal = balAt(null, t0), akhir = balAt(null, t1);
  const owing = [...S.cust.values()].map(c => ({ c, bal: balAt(c.id, t1) })).filter(x => x.bal > 0).sort((a, b) => b.bal - a.bal);
  const days = [...day.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => ({ d: k, ...v }));
  const bk = beliKas(from, to); const uangMasuk = tunai + (bayar - returKasbon - bayarQris) - returTunai + supUang;
  return { from, to, omzet, tunai, kasbon, trxKasbon, manual, bayar, nBayar, returKasbon, returTunai, supUang, qris, bayarQris, totalQris: qris + bayarQris, uangMasuk, awal, akhir, owing, days,
    beli: bk, biaya: expTotals(from, to), titip: consPaidIn(from, to), sisaTunai: uangMasuk - bk.keluar - expTotals(from, to).tunai - consPaidIn(from, to).tunai,
    cocok: awal + kasbon + manual - bayar === akhir };
}
