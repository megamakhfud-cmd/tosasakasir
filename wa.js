'use strict';
/* ===== Bagikan ke WhatsApp: daftar harga dan struk. Aplikasi hanya menyiapkan teks; pengguna yang menekan Kirim. ===== */
function waDialog(title, text, phone) {
  modal(`<h3>${esc(title)}</h3>
    <label>Nomor WhatsApp tujuan (kosongkan untuk memilih di WhatsApp)</label><input id="p" type="tel" inputmode="tel" value="${esc(phone || '')}" placeholder="08...">
    <label>Isi pesan (boleh diubah)</label><textarea id="t" rows="10" style="width:100%;font:14px/1.4 inherit;padding:10px;border-radius:12px;border:1.5px solid var(--line)"></textarea>
    <p class="muted" id="h" style="margin:4px 0"></p>
    <button class="btn pri full" id="go">💬 Buka WhatsApp</button>
    <div class="btnrow" style="margin-top:8px"><button class="btn ghost" id="cp">Salin teks</button><button class="btn ghost" id="x">Tutup</button></div>`, {
    onMount: (m, close) => {
      const t = $('#t', m); t.value = text;
      const hint = () => { $('#h', m).textContent = t.value.length > 3000 ? 'Pesan sangat panjang. Kalau WhatsApp gagal terbuka, pakai "Salin teks" lalu tempel, atau pilih lebih sedikit barang.' : 'Pesan baru terkirim setelah Anda menekan Kirim di WhatsApp.'; };
      t.oninput = hint; hint();
      $('#x', m).onclick = close;
      $('#go', m).onclick = () => { const p = $('#p', m).value.trim(); window.open('https://wa.me/' + (p ? waNumber(p) : '') + '?text=' + encodeURIComponent(t.value), '_blank'); };
      $('#cp', m).onclick = async () => { try { await navigator.clipboard.writeText(t.value); toast('Teks disalin ✅'); } catch (e) { t.select(); toast('Tekan lama pada teks lalu pilih Salin.', 4000); } };
    },
  });
}
function priceListText(items) { // tanpa harga beli dan tanpa jumlah stok
  const lines = items.map(it => {
    const u = unitsOf(it).filter(x => x.price > 0).map(x => `${rp(x.price)}/${x.name}`).join(' · ');
    return `• ${it.name}: ${u || 'tanya harga'}` + (promoActive(it) ? `\n   🏷️ Promo: beli ${it.promoMin}+ ${unitsOf(it)[0].name} jadi ${rp(it.promoPrice)}` + (it.promoEnd ? ` (s.d. ${fmtDate(it.promoEnd)})` : '') : '');
  });
  return `*${S.meta.storeName || 'Toko Saya'}*\nDaftar harga ${fmtDate(todayStr())}\n\n${lines.join('\n')}\n\n${S.meta.strukAddr ? '📍 ' + S.meta.strukAddr + '\n' : ''}Silakan balas pesan ini untuk memesan 🙏`;
}
function strukText(s) {
  const disc = saleDisc(s), saved = saleSaved(s), cr = s.credit ? s.credit.amount : 0, qr = s.qris || 0;
  const tunai = (cr || qr) ? (s.cash || 0) : Math.max(s.cash || 0, s.total);
  return [`*${S.meta.storeName || 'Toko Saya'}*`, `${fmtTime(s.ts)} · No. ${s.id.slice(-6).toUpperCase()}`, '',
    ...s.lines.map(l => { const p = l.gross ?? l.price; return `${l.name}\n  ${l.qty} ${l.unit} × ${rp(p)} = ${rp(l.qty * p)}`; }), '',
    disc > 0 ? `Diskon: −${rp(disc)}` : null, `*TOTAL: ${rp(s.total)}*`,
    tunai > 0 ? `Tunai: ${rp(tunai)}` : null, qr > 0 ? `QRIS: ${rp(qr)}` : null, cr > 0 ? `Kasbon: ${rp(cr)}` : null,
    !cr && !qr && tunai > s.total ? `Kembali: ${rp(tunai - s.total)}` : null, saved > 0 ? `Anda hemat ${rp(saved)}` : null,
    '', S.meta.strukFoot || 'Terima kasih sudah berbelanja'].filter(x => x !== null).join('\n');
}
