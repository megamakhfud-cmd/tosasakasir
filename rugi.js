'use strict';
/* ===== Barang kedaluwarsa, rusak, dan hilang =====
   Dicatat sebagai kejadian LOSS (stok berkurang, nilainya = harga beli). Selisih kurang dari hitung ulang / opname
   juga dihitung sebagai barang hilang. Keduanya mengurangi untung bersih. */
const LOSS_REASONS = { EXP: 'Kedaluwarsa', RUSAK: 'Rusak', HILANG: 'Hilang' };

const evCost = e => { const it = S.items.get(e.itemId); return e.kind === 'LOSS' || e.kind === 'ADJ' ? (e.cost ?? (it ? it.buy : 0) ?? 0) : 0; };
function lossReport(from, to) {
  const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T00:00:00').getTime() + 864e5;
  const o = { EXP: 0, RUSAK: 0, HILANG: 0, selisih: 0, total: 0, list: [] };
  for (const [id, evs] of S.evBy) {
    const it = S.items.get(id); if (!it) continue;
    let net = 0, val = 0, last = 0; // hitung ulang: lebih dan kurang pada barang yang sama saling mengoreksi
    for (const e of evs) {
      if (e.ts < t0 || e.ts >= t1) continue;
      if (e.kind === 'LOSS') { const v = -e.q * evCost(e); o[e.reason] += v; o.list.push({ e, it, val: v, label: LOSS_REASONS[e.reason] }); }
      else if (e.kind === 'ADJ') { net += e.q; val += e.q * evCost(e); last = e.ts; }
    }
    if (net < 0) { const v = Math.max(0, -val); o.selisih += v; o.list.push({ e: { ts: last, q: net }, it, val: v, label: 'Selisih hitung stok' }); }
  }
  for (const k of ['EXP', 'RUSAK', 'HILANG', 'selisih']) { o[k] = Math.round(o[k]); o.total += o[k]; }
  o.list.sort((a, b) => a.e.ts - b.e.ts);
  return o;
}
function expiredOnShelf() { // sudah lewat tanggal tapi masih tercatat di stok
  const out = [];
  for (const it of S.items.values()) for (const b of (S.stock.get(it.id) || { batches: [] }).batches) if (b.exp && daysTo(b.exp) < 0) out.push({ it, exp: b.exp, qty: b.qty, val: Math.round(b.qty * (it.buy || 0)) });
  return out.sort((a, b) => (a.exp < b.exp ? -1 : 1));
}
function lossSheet(from, to) {
  const L = lossReport(from, to);
  return { name: 'Barang Hilang & Rusak', freeze: 1, cols: [12, 36, 20, 20, 16], rows: [
    [H('Tanggal'), H('Barang'), H('Sebab'), H('Jumlah'), H('Nilai modal (Rp)')],
    ...L.list.map(x => [XD(x.e.ts), x.it.name, x.label, fmtQty(x.it, Math.abs(x.e.q)), N(Math.round(x.val))]),
    [], [TT('Total'), '', '', '', N(L.total)],
  ] };
}
function lossForm(it, preset = {}) {
  const us = unitsOf(it); let reason = preset.reason || 'RUSAK';
  modal(`<h3>Barang keluar bukan dijual</h3><div class="card"><b>${esc(it.name)}</b><br><span class="muted">Stok ${esc(fmtQty(it, itemState(it).qty))}</span></div>
    <label>Sebab</label><div class="chips">${Object.entries(LOSS_REASONS).map(([k, v]) => `<button type="button" data-r="${k}">${v}</button>`).join('')}</div>
    <div class="grid2"><div><label>Jumlah</label><input id="q" type="number" inputmode="numeric" min="1" value="${preset.qty || ''}"></div>
      <div><label>Satuan</label><select id="u">${us.map(u => `<option value="${u.n}">${esc(u.name)}</option>`).join('')}</select></div></div>
    <label>Catatan (boleh kosong)</label><input id="n">
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" id="no">Batal</button><button class="btn pri" id="ok">Catat</button></div>`, {
    sticky: true,
    onMount: (m, close) => {
      const mark = () => $$('[data-r]', m).forEach(b => b.classList.toggle('on', b.dataset.r === reason));
      $$('[data-r]', m).forEach(b => b.onclick = () => { reason = b.dataset.r; mark(); }); mark();
      $('#no', m).onclick = close;
      $('#ok', m).onclick = async () => {
        const uq = Math.round(num($('#q', m).value)), n = uq * +$('#u', m).value; if (n < 1) { toast('Isi jumlahnya.'); return; }
        if (n > itemState(it).qty) { toast('Jumlah melebihi stok tercatat.', 4000); return; }
        if (!(await approve('Catat barang ' + LOSS_REASONS[reason].toLowerCase(), `${esc(it.name)}: ${esc(fmtQty(it, n))}<br>Nilai modal <b>${rp(n * (it.buy || 0))}</b>. Stok berkurang dan untung bersih ikut berkurang.`))) return;
        await addEvents([{ id: uid(), ts: Date.now(), itemId: it.id, q: -n, exp: null, kind: 'LOSS', reason, unit: it.uS, uq: n, cost: it.buy || 0, note: $('#n', m).value.trim() }]);
        close(); toast('Tercatat ✅ stok dikurangi.'); if (TAB === 'rugi') viewRugi(); else if (TAB === 'stok') render();
      };
    },
  });
}
function viewRugi() {
  const exp = expiredOnShelf(), t = todayStr(), L = lossReport(t.slice(0, 8) + '01', t);
  const recs = []; for (const [id, evs] of S.evBy) for (const e of evs) if (e.kind === 'LOSS' && S.items.has(id)) recs.push(e);
  recs.sort((a, b) => b.ts - a.ts);
  $('#view').innerHTML = `<h2>Barang Rusak & Hilang</h2>
    <p class="muted">Catat barang kedaluwarsa, rusak, atau hilang supaya stok benar dan untung bersih tidak terlalu besar.</p>
    <div class="sum"><div><b class="${L.total ? 'dn' : ''}">${rp(L.total)}</b><span>kerugian bulan ini</span></div><div><b>${exp.length}</b><span>kedaluwarsa masih di rak</span></div></div>
    ${exp.length ? `<h3>Sudah kedaluwarsa, belum dicatat</h3>${exp.slice(0, 40).map((x, i) => `<div class="ir"><div><span class="n">${esc(x.it.name)}</span><small>ED ${fmtDate(x.exp)} · ${esc(fmtQty(x.it, x.qty))} · modal ${rp(x.val)}</small></div><div class="r"><button class="btn sm red" data-x="${i}">Buang & catat</button></div></div>`).join('')}` : ''}
    <h3>Catat barang lain</h3>
    <div class="searchrow"><input id="q" type="search" placeholder="Scan barcode atau ketik nama barang" autocomplete="off"><button class="btn sq" id="scan" aria-label="Scan kamera">📷</button></div>
    <div id="sugg"></div>
    <h3>Catatan terakhir</h3>
    ${recs.length ? recs.slice(0, 30).map(e => { const it = S.items.get(e.itemId); return `<div class="ir"><div><span class="n">${esc(it.name)}</span><small>${fmtTime(e.ts)} · ${LOSS_REASONS[e.reason]} · ${esc(fmtQty(it, -e.q))}${e.note ? ' · ' + esc(e.note) : ''}</small></div><div class="r"><b>${rp(-e.q * evCost(e))}</b><br><button class="btn sm ghost" data-d="${e.id}">Hapus</button></div></div>`; }).join('') : '<div class="empty">Belum ada catatan.</div>'}`;
  bindSearch($('#view'), { onPick: it => lossForm(it), onScan: h => lossForm(h.it), onNew: null });
  $$('[data-x]').forEach(b => b.onclick = () => { const x = exp[+b.dataset.x]; lossForm(x.it, { reason: 'EXP', qty: x.qty }); });
  $$('[data-d]').forEach(b => b.onclick = async () => {
    const e = recs.find(x => x.id === b.dataset.d), it = S.items.get(e.itemId);
    if (!(await approve('Hapus catatan', `${esc(it.name)} ${esc(fmtQty(it, -e.q))}<br>Stok dikembalikan.`, { ok: 'Setujui & hapus', danger: true }))) return;
    await commit([{ s: 'events', del: e.id }]); S.evBy.set(e.itemId, S.evBy.get(e.itemId).filter(x => x.id !== e.id)); recomputeItem(e.itemId);
    toast('Catatan dihapus, stok dikembalikan.'); viewRugi();
  });
}
