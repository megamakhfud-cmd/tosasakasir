'use strict';
/* ===== Pembayaran pembelian: tunai, tempo, DP, cicilan, hutang supplier, pengingat jatuh tempo =====
   purchases: { id, ts, supplier, total, lines:[{name,qty,unit,cost,exp}], pay:'TUNAI'|'TEMPO', due:'YYYY-MM-DD'|null,
                payments:[{ ts, amount, first? }], paid:bool, paidTs }
   first = pembayaran saat pembelian (tunai penuh atau DP). Catatan lama tanpa "payments" dibaca lewat payList(). */
const addDaysStr = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return dstr(d); };
const purchasesIn = (from, to) => { const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5; return S.purchases.filter(p => p.ts >= t0 && p.ts < t1); };
const payList = p => p.payments || (p.paid ? [{ ts: p.paidTs || p.ts, amount: p.total, first: p.pay === 'TUNAI' }] : []);
const paidSum = p => payList(p).reduce((s, x) => s + x.amount, 0);
const sisaOf = p => Math.max(0, p.total - paidSum(p));
const hutangList = () => S.purchases.filter(p => p.pay === 'TEMPO' && sisaOf(p) > 0).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.ts - b.ts));
const hutangTotal = () => hutangList().reduce((s, p) => s + sisaOf(p), 0);
const hutangSoon = () => hutangList().filter(p => daysTo(p.due) <= 3); // jatuh tempo ≤3 hari atau sudah lewat
const dueLabel = d => { const n = daysTo(d); return n < 0 ? `lewat ${-n} hari` : n === 0 ? 'jatuh tempo HARI INI' : n + ' hari lagi'; };

/* uang tunai keluar untuk pembelian dalam periode: bayar langsung/DP + cicilan/pelunasan */
function beliKas(from, to) {
  const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5;
  let tunai = 0, lunas = 0, hutangAkhir = 0, baruTempo = 0, transfer = 0;
  for (const p of S.purchases) {
    for (const x of payList(p)) if (x.ts >= t0 && x.ts < t1) { if (x.via === 'TRANSFER') transfer += x.amount; else if (x.first) tunai += x.amount; else lunas += x.amount; }
    if (p.pay === 'TEMPO') {
      if (p.ts >= t0 && p.ts < t1) baruTempo += p.total;
      if (p.ts < t1) hutangAkhir += Math.max(0, p.total - payList(p).filter(x => x.ts < t1).reduce((s, x) => s + x.amount, 0));
    }
  }
  return { tunai, lunas, transfer, keluar: tunai + lunas, baruTempo, hutangAkhir }; // keluar = hanya uang tunai dari laci
}

async function savePurchase(p) { await commit([{ s: 'purchases', put: p }]); const i = S.purchases.findIndex(x => x.id === p.id); if (i < 0) S.purchases.unshift(p); else S.purchases[i] = p; }

function calendarLink(p) { // pengingat lewat Google Kalender HP (acara sehari penuh di tanggal jatuh tempo)
  const d = p.due.replace(/-/g, ''); const e = addDaysStr(p.due, 1).replace(/-/g, '');
  const text = 'Bayar supplier' + (p.supplier ? ' ' + p.supplier : '') + ' ' + rp(sisaOf(p));
  const det = 'Tagihan pembelian ' + fmtDate(dstr(new Date(p.ts))) + ' dari aplikasi Tosasa Kasir. Sisa ' + rp(sisaOf(p)) + ' dari total ' + rp(p.total) + '.';
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(text) + '&dates=' + d + '/' + e + '&details=' + encodeURIComponent(det);
}
function reminderDialog(p) {
  modal(`<h3>🔔 Pengingat pembayaran</h3>
    <div class="card"><b>${esc(p.supplier || 'Supplier')}</b><br>Sisa ${rp(sisaOf(p))} · jatuh tempo <b>${fmtDate(p.due)}</b> (${dueLabel(p.due)})</div>
    <p class="muted">Aplikasi menampilkan peringatan merah di Beranda mulai 3 hari sebelum jatuh tempo. Untuk bunyi pengingat di HP, pasang juga di Kalender.</p>
    <a class="btn pri full" id="cal" href="${calendarLink(p)}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none">📅 Pasang di Kalender HP</a>
    <button class="btn ghost full" id="x" style="margin-top:8px">Tutup</button>`, { onMount: (m, close) => { $('#x', m).onclick = close; } });
}

/* ---------- Dialog Bayar pembelian ---------- */
function beliPay() {
  if (!BELI.length) { toast('Daftar pembelian masih kosong.'); return; }
  const rows = BELI.map(l => { const it = S.items.get(l.itemId); const u = it && unitsOf(it).find(x => x.k === l.u); return { l, it, u }; }).filter(r => r.it && r.u);
  const total = beliTotal(); let pay = 'TUNAI'; let via = 'TUNAI'; let due = addDaysStr(todayStr(), 14);
  const sup = [...new Set(S.purchases.map(p => p.supplier).filter(Boolean))];
  modal(`<h3>Bayar pembelian</h3>
    <div class="card">${rows.map(r => `<div class="ir"><div><span class="n">${esc(r.it.name)}</span><small>${r.l.qty} ${esc(r.u.name)}${r.l.cost ? ' × ' + rp(r.l.cost) : ' · harga beli kosong'}${r.l.exp ? ' · ED ' + fmtDate(r.l.exp) : ''}</small></div><div class="r"><b>${rp(r.l.qty * r.l.cost)}</b></div></div>`).join('')}</div>
    <div class="paytot"><small>Total pembelian</small><b>${rp(total)}</b></div>
    <label>Nama supplier / sales (boleh kosong)</label><input id="sup" list="suplist" autocomplete="off" placeholder="mis. Toko Grosir Jaya"><datalist id="suplist">${sup.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <div class="sec">Cara bayar</div>
    <div class="chips" id="paychips"><button data-p="TUNAI" class="on">💵 Bayar sekarang (lunas)</button><button data-p="TEMPO">🗓️ Tunda (tempo)</button></div>
    <label>Uang yang dibayar sekarang lewat</label>
    <div class="chips" id="viachips"><button data-v="TUNAI" class="on">💵 Tunai (dari laci)</button><button data-v="TRANSFER">📱 Transfer / QRIS</button></div>
    <div id="tempo" hidden>
      <label>Bayar di muka / DP sekarang (boleh kosong)</label><input id="dp" type="number" inputmode="numeric" min="0" placeholder="0">
      <label>Sisanya dibayar kapan?</label>
      <div class="quick"><button class="btn sm ghost" data-d="7">7 hari</button><button class="btn sm ghost" data-d="14">14 hari</button><button class="btn sm ghost" data-d="30">30 hari</button><button class="btn sm ghost" data-d="60">60 hari</button></div>
      <input id="due" type="date" value="${due}" min="${todayStr()}">
      <p class="muted" id="dueinfo"></p>
    </div>
    <p class="muted" id="payinfo"></p>
    <div class="btnrow"><button class="btn ghost" id="no">Kembali</button><button class="btn pri" id="ok">Simpan pembelian</button></div>`, {
    onMount: (m, close) => {
      const dpv = () => Math.round(num($('#dp', m).value));
      const info = () => {
        $('#tempo', m).hidden = pay !== 'TEMPO';
        const how = a => via === 'TUNAI' ? rp(a) + ' dicatat keluar dari laci hari ini di laporan Uang Tunai.' : rp(a) + ' dicatat dibayar lewat transfer/QRIS (tidak mengurangi uang tunai di laci).';
        if (pay === 'TUNAI') $('#payinfo', m).textContent = how(total);
        else { const dp = Math.min(dpv(), total); $('#payinfo', m).textContent = (dp > 0 ? 'DP ' + how(dp) + ' ' : 'Belum ada uang keluar. ') + 'Hutang supplier ' + rp(total - dp) + ' sampai jatuh tempo. Bisa dicicil kapan saja di menu Hutang Supplier.'; }
        if (pay === 'TEMPO') $('#dueinfo', m).textContent = due ? 'Jatuh tempo ' + fmtDate(due) + ' (' + dueLabel(due) + ')' : '';
      };
      $$('#paychips button', m).forEach(b => b.onclick = () => { pay = b.dataset.p; $$('#paychips button', m).forEach(x => x.classList.toggle('on', x === b)); info(); });
      $$('#viachips button', m).forEach(b => b.onclick = () => { via = b.dataset.v; $$('#viachips button', m).forEach(x => x.classList.toggle('on', x === b)); info(); });
      $$('[data-d]', m).forEach(b => b.onclick = () => { due = addDaysStr(todayStr(), +b.dataset.d); $('#due', m).value = due; info(); });
      $('#due', m).oninput = () => { due = $('#due', m).value; info(); };
      $('#dp', m).oninput = info;
      info();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        if (pay === 'TEMPO' && (!due || due < todayStr())) { toast('Pilih tanggal jatuh tempo (hari ini atau sesudahnya).', 3500); return; }
        const dp = pay === 'TEMPO' ? dpv() : 0;
        if (pay === 'TEMPO' && dp >= total) { toast('DP harus lebih kecil dari total. Kalau dibayar penuh, pilih "Bayar tunai sekarang".', 4500); return; }
        if (rows.some(r => r.l.exp && r.l.exp < todayStr()) && !(await ask('Ada tanggal kedaluwarsa yang sudah lewat. Tetap simpan?', 'Tetap simpan'))) return;
        try {
          const now = Date.now(); const supplier = $('#sup', m).value.trim();
          const evs = rows.map((r, i) => ({ id: uid(), ts: now + i, itemId: r.it.id, q: r.l.qty * r.u.n, exp: r.l.exp || null, kind: 'IN', unit: r.u.name, uq: r.l.qty, cost: r.l.cost }));
          const first = pay === 'TUNAI' ? total : dp;
          const rec = { id: uid(), ts: now, supplier, total, pay, due: pay === 'TEMPO' ? due : null, payments: first > 0 ? [{ ts: now, amount: first, first: true, via }] : [], paid: pay === 'TUNAI', paidTs: pay === 'TUNAI' ? now : null,
            lines: rows.map(r => ({ name: r.it.name, qty: r.l.qty, unit: r.u.name, cost: r.l.cost, exp: r.l.exp || null })) };
          await addEvents(evs, [{ s: 'purchases', put: rec }]); S.purchases.unshift(rec);
          for (const r of rows) if (r.l.cost > 0) { r.it.buy = Math.round(r.l.cost / r.u.n * 100) / 100; await saveItem(r.it); }
          const n = rows.length; BELI = []; close();
          if (pay === 'TEMPO') { toast('Pembelian tersimpan ✅ hutang ' + rp(total - dp) + ' sampai ' + fmtDate(due), 4500); render(); reminderDialog(rec); }
          else { toast('Pembelian tersimpan ✅ ' + n + ' barang · ' + (via === 'TUNAI' ? 'tunai ' : 'transfer/QRIS ') + rp(total), 4000); render(); }
        } catch (e) { toast('Gagal menyimpan: ' + (e.message || e), 6000); }
      };
    },
  });
}

/* ---------- Bayar / cicil hutang ---------- */
function cicilDialog(p) {
  const sisa = sisaOf(p);
  modal(`<h3>Bayar hutang supplier</h3>
    <div class="card"><b>${esc(p.supplier || 'Supplier')}</b><br>Total ${rp(p.total)} · sudah dibayar ${rp(paidSum(p))}<br>Sisa <b>${rp(sisa)}</b></div>
    <label>Jumlah yang dibayar sekarang</label><input id="amt" type="number" inputmode="numeric" min="1" max="${sisa}" value="${sisa}">
    <div class="quick"><button class="btn sm ghost" data-f="1">Lunas</button><button class="btn sm ghost" data-f="0.5">Setengah sisa</button></div>
    <label>Dibayar lewat</label>
    <div class="chips" id="viachips"><button data-v="TUNAI" class="on">💵 Tunai (dari laci)</button><button data-v="TRANSFER">📱 Transfer / QRIS</button></div>
    <p class="muted" id="inf"></p>
    <div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan pembayaran</button></div>`, {
    onMount: (m, close) => {
      let via = 'TUNAI';
      const inf = () => { const a = Math.round(num($('#amt', m).value)); const how = via === 'TUNAI' ? 'dicatat keluar dari laci hari ini' : 'dicatat lewat transfer/QRIS (tidak mengurangi uang tunai di laci)'; $('#inf', m).textContent = a > 0 && a <= sisa ? (a === sisa ? 'Lunas. Uang ' + rp(a) + ' ' + how + '.' : 'Uang ' + rp(a) + ' ' + how + '. Sisa hutang ' + rp(sisa - a) + '.') : ''; };
      $$('#viachips button', m).forEach(b => b.onclick = () => { via = b.dataset.v; $$('#viachips button', m).forEach(x => x.classList.toggle('on', x === b)); inf(); });
      $$('[data-f]', m).forEach(b => b.onclick = () => { $('#amt', m).value = Math.round(sisa * +b.dataset.f); inf(); });
      $('#amt', m).oninput = inf; inf();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const a = Math.round(num($('#amt', m).value)); if (a < 1 || a > sisa) { toast('Isi jumlah antara Rp1 dan sisa hutang ' + rp(sisa) + '.', 3500); return; }
        const now = Date.now(); const pays = payList(p).concat([{ ts: now, amount: a, via }]); const lunas = paidSum({ ...p, payments: pays }) >= p.total;
        await savePurchase({ ...p, payments: pays, paid: lunas, paidTs: lunas ? now : null });
        close(); toast(lunas ? 'Hutang lunas ✅ ' + rp(a) : 'Dibayar ' + rp(a) + ' · sisa ' + rp(sisa - a), 3500); render();
      };
    },
  });
}

/* ---------- Layar Hutang Supplier ---------- */
function viewHutang() {
  const open = hutangList(); const done = S.purchases.filter(p => p.pay === 'TEMPO' && sisaOf(p) === 0).sort((a, b) => (b.paidTs || b.ts) - (a.paidTs || a.ts)).slice(0, 10);
  const card = (p, isOpen) => `<div class="card" data-p="${p.id}">
      <div class="ir" style="border:0;padding:0"><div><span class="n">${esc(p.supplier || 'Supplier (tanpa nama)')}</span><small>Beli ${fmtDate(dstr(new Date(p.ts)))} · ${p.lines.length} barang${paidSum(p) ? ' · sudah dibayar ' + rp(paidSum(p)) + ' dari ' + rp(p.total) : ''}</small></div><div class="r"><b>${rp(isOpen ? sisaOf(p) : p.total)}</b>${isOpen && paidSum(p) ? '<small>sisa</small>' : ''}</div></div>
      ${isOpen ? `<p style="margin:6px 0"><span class="badge ${daysTo(p.due) <= 0 ? 'red' : daysTo(p.due) <= 3 ? 'amb' : ''}">Jatuh tempo ${fmtDate(p.due)} · ${dueLabel(p.due)}</span></p>
      <div class="btnrow"><button class="btn sm ghost" data-act="det">Rincian</button><button class="btn sm ghost" data-act="rem">🔔 Pengingat</button><button class="btn sm ghost" data-act="due">Ubah tempo</button></div>
      <button class="btn pri full" data-act="pay" style="margin-top:8px">💵 Bayar / cicil</button>`
      : `<p class="muted" style="margin:6px 0">Lunas ${fmtDate(dstr(new Date(p.paidTs || p.ts)))}</p><button class="btn sm ghost" data-act="det">Rincian</button>`}
    </div>`;
  $('#view').innerHTML = `<h2>Hutang Supplier</h2>
    <div class="sum"><div><b>${rp(hutangTotal())}</b><span>belum dibayar (${open.length} tagihan)</span></div><div><b>${hutangSoon().length}</b><span>jatuh tempo ≤3 hari</span></div></div>
    ${open.length ? open.map(p => card(p, true)).join('') : '<div class="empty">Tidak ada hutang supplier. 🎉<br>Hutang muncul kalau di menu Pembelian Ibu memilih "Tunda (tempo)".</div>'}
    ${done.length ? '<h3>Sudah lunas (terakhir)</h3>' + done.map(p => card(p, false)).join('') : ''}`;
  $$('[data-p] [data-act]').forEach(b => b.onclick = async () => {
    const p = S.purchases.find(x => x.id === b.closest('[data-p]').dataset.p); if (!p) return; const act = b.dataset.act;
    if (act === 'rem') reminderDialog(p);
    else if (act === 'pay') cicilDialog(p);
    else if (act === 'det') modal(`<h3>Rincian pembelian</h3><p class="muted">${esc(p.supplier || 'Supplier')} · ${fmtDate(dstr(new Date(p.ts)))}</p><div class="card">${p.lines.map(l => `<div class="ir"><div><span class="n">${esc(l.name)}</span><small>${l.qty} ${esc(l.unit)}${l.cost ? ' × ' + rp(l.cost) : ''}</small></div><div class="r"><b>${rp(l.qty * l.cost)}</b></div></div>`).join('')}</div>
      <div class="paytot"><small>Total</small><b>${rp(p.total)}</b></div>
      ${payList(p).length ? '<div class="sec">Pembayaran</div><div class="card">' + payList(p).map(x => `<div class="ir"><div><span class="n">${fmtTime(x.ts)}</span><small>${x.first ? 'saat pembelian' : 'cicilan'} · ${x.via === 'TRANSFER' ? 'transfer/QRIS' : 'tunai'}</small></div><div class="r"><b>${rp(x.amount)}</b></div></div>`).join('') + '</div>' : ''}
      <button class="btn pri full" id="x">Tutup</button>`, { onMount: (m, cl) => { $('#x', m).onclick = cl; } });
    else if (act === 'due') modal(`<h3>Ubah jatuh tempo</h3><p class="muted">${esc(p.supplier || 'Supplier')} · sisa ${rp(sisaOf(p))}</p><input id="d" type="date" value="${p.due}"><div class="btnrow"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Simpan</button></div>`, { onMount: (m, cl) => {
      $('#no', m).onclick = cl; $('#ok', m).onclick = async () => { const v = $('#d', m).value; if (!v) { toast('Pilih tanggal.'); return; } await savePurchase({ ...p, due: v }); cl(); toast('Jatuh tempo diubah ke ' + fmtDate(v)); viewHutang(); }; } });
  });
}
