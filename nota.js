'use strict';
/* ===== Barang masuk dari foto nota (tanpa server) =====
   Foto nota dibaca di Gem/Gemini milik pengguna. Hasilnya (teks berformat) ditempel di sini,
   diperiksa, lalu masuk ke stok lengkap dengan harga beli dan tanggal kedaluwarsa. */
const NOTA_FORMAT = 'barcode;nama;jumlah;satuan;harga_beli;kedaluwarsa;ppn';
const ppnRate = () => (S.meta.ppnRate ?? 11); // tarif efektif PPN barang umum sejak 2025 (12% x 11/12); bisa diubah di layar nota
const notaCost = r => Math.round((r.cost || 0) * (r.ppnMode === 'add' ? 1 + ppnRate() / 100 : 1) * 100) / 100; // modal yang disimpan, sudah termasuk PPN bila perlu
const NOTA_PROMPT = `ATURAN UTAMA: jawabanmu HANYA berisi baris data. Tidak boleh ada kalimat lain: jangan menyapa, jangan menjelaskan, jangan bertanya, jangan menyimpulkan, jangan meminta foto ulang. Kalau ada bagian yang kurang jelas, tetap tulis barisnya dan beri tanda ? di akhir nama.

Kamu adalah pembaca nota/faktur belanja untuk toko kelontong. Setiap kali saya mengirim foto nota atau faktur, baca SEMUA barang di dalamnya, lalu balas HANYA dengan daftar barang dalam teks biasa: tanpa kalimat pembuka atau penutup, tanpa penjelasan, tanpa tabel markdown, tanpa blok kode. Satu barang per baris, dipisah titik koma (;), urutan kolom persis:
${NOTA_FORMAT}

Aturan:
- Baris pertama adalah judul kolom di atas.
- nama: WAJIB diisi. Ambil nama barang lengkap dari kolom uraian/nama barang di nota, termasuk ukuran/rasa (contoh: Indomie Goreng 85g). JANGAN mengisi nama dengan kode barang. Faktur sering punya dua kolom: kolom kode (angka atau huruf pendek seperti A001 atau 10234) dan kolom nama/uraian. Yang dipakai selalu kolom nama/uraian, bukan kolom kode.
- Jangan tulis baris total, subtotal, diskon, PPN, ongkos kirim, atau pembulatan. Hanya baris barang. Catatan potongan di bagian bawah faktur (angka minus) juga bukan barang.
- Kolom PCODE, kode, atau kode barang adalah kode supplier: bukan nama dan bukan barcode. Kalau faktur tidak mencetak barcode, kolom barcode dikosongkan.
- Faktur distributor sering memakai kolom jumlah berformat KARTON.LUSIN.SATUAN, contoh 0.4.0 atau 0.0.3. Ubah ke total satuan terkecil: karton x isi per karton + lusin x 12 + satuan. Isi per karton ada di nama barang (angka sebelum X, contoh 48X80G berarti 48 per karton). Tulis jumlah dalam satuan pcs.
- Untuk faktur seperti itu, harga_beli = angka di kolom Total Rp (sudah termasuk diskon; kalau tidak ada kolom itu pakai Jumlah Rp) dibagi jumlah pcs, dibulatkan ke rupiah. Jangan memakai harga per karton. Kolom harga yang bertuliskan +PPN berarti ppn = sudah.
- Contoh faktur karton.lusin.satuan: baris KOPI CONTOH 48X20G, jumlah 0.0.3, Total Rp 12,000 menjadi ;KOPI CONTOH 48X20G;3;pcs;4000; dan baris SABUN CONTOH 384X11ML, jumlah 0.4.0, Total Rp 17,600 menjadi ;SABUN CONTOH 384X11ML;48;pcs;367;
- barcode: isi HANYA kalau ada angka barcode 8 sampai 13 digit yang tercetak jelas di nota atau terlihat di kemasan. Kode barang pendek dari supplier (contoh A001 atau 10234) BUKAN barcode: kosongkan kolom barcode. Jangan menebak, jangan memotong atau menambah angka.
- jumlah: angka saja, jumlah yang dibeli dalam satuan di kolom berikutnya.
- satuan: pcs, bks, btl, pak, dus, slop, renteng, dll sesuai nota.
- harga_beli: harga per satuan tersebut, angka saja tanpa titik, koma, dan tanpa Rp. Kalau nota hanya memberi total baris, bagi dengan jumlah.
- kedaluwarsa: format TAHUN-BULAN-TANGGAL (contoh 2027-03-31) kalau terlihat, kalau tidak ada kosongkan.
- Kalau tidak yakin dengan sebuah angka atau nama, tetap tulis apa adanya lalu beri tanda ? di akhir nama.
- ppn: isi sudah kalau harga_beli yang kamu tulis SUDAH termasuk PPN (misalnya kolom harga bertuliskan +PPN, incl PPN, atau harga akhir). Isi belum kalau harga di faktur BELUM termasuk PPN (misalnya ada tulisan DPP, harga sebelum PPN, atau PPN baru ditambahkan di bagian bawah faktur). Jangan menghitung PPN sendiri, tulis harga persis seperti di faktur. Kosongkan kalau faktur tidak memakai PPN atau kamu tidak yakin.
- Kolom yang kosong tetap ditulis dengan titik koma, sehingga setiap baris selalu punya 7 kolom.

Contoh jawaban yang benar:
${NOTA_FORMAT}
8996001600146;Indomie Goreng 85g;2;dus;112000;2027-03-31;sudah
;Beras Lele 5 kg;1;pcs;68000;;
;Gula Pasir Curah;5;kg;17500;;belum`;

const _norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const _isBig = u => /^(dus|karton|box|ktn|krt|colly|koli)$/i.test(u);
const _isMid = u => /^(pak|pack|slop|renteng|bal|lusin|rtg|box kecil|ikat)$/i.test(u);

function notaParse(text) {
  const rows = [];
  for (let line of String(text || '').split(/\r?\n/)) {
    line = line.trim().replace(/^[-*•]\s+/, '');
    if (!line || /^```/.test(line) || /^[|:\-\s]+$/.test(line)) continue;
    if (/^\|/.test(line)) line = line.replace(/^\||\|$/g, '').split('|').map(x => x.trim()).join(';'); // tabel markdown
    const c = line.split(/;|\t/).map(x => x.trim());
    if (c.length < 3) continue;
    if (/^barcode$/i.test(c[0]) || /^nama$/i.test(c[1])) continue; // judul
    const [barcode, name, qty, unit, cost, exp, ppn] = c;
    if (!name) continue;
    rows.push({ barcode: (() => { const d = (barcode || '').replace(/\D/g, ''); return d.length >= 8 ? d : ''; })() /* kode pendek supplier bukan barcode */, name: name.replace(/\?+$/, '').trim(), doubt: /\?\s*$/.test(name), qty: Math.round(num(qty)) || 1, unitText: unit || '', cost: num(cost), exp: parseDateAny(exp), ppnMode: /^belum/i.test((ppn || '').trim()) ? 'add' : 'incl' });
  }
  return rows;
}
function notaMatch(r) {
  let it = null, k = null, how = 'baru';
  if (r.barcode && S.bc.has(r.barcode)) { const h = S.bc.get(r.barcode); it = h.it; k = h.u; how = 'cocok'; }
  if (!it) {
    const n = _norm(r.name);
    for (const x of S.items.values()) if (_norm(x.name) === n || (x.alias && _norm(x.alias) === n)) { it = x; how = 'cocok'; break; }
  }
  if (!it) { const f = search(r.name, 1); if (f.length) { it = f[0]; how = 'mirip'; } }
  r.cand = it; r.how = how; r.use = true; r.mode = it ? 'item' : 'baru';
  r.k = k;
  return r;
}
function notaUnit(r) { // satuan terpilih untuk baris
  if (r.mode === 'baru') return { k: 'S', name: r.unitText || 'pcs', n: 1 };
  const us = unitsOf(r.cand); const t = (r.unitText || '').toLowerCase();
  return us.find(u => u.name.toLowerCase() === t) || (r.k && us.find(u => u.k === r.k) && !t ? us.find(u => u.k === r.k) : null)
    || (_isBig(t) && us.find(u => u.k === 'B')) || (_isMid(t) && us.find(u => u.k === 'M')) || us[0];
}

function notaDialog() {
  let rows = [];
  let onVisRef = null;
  const close = modal(`<h3>📷 Barang masuk dari foto nota</h3>
    <button class="btn pri full" id="go1" style="min-height:56px;font-size:17px">① Buka Gemini &amp; kirim foto nota</button>
    <p class="muted" id="h1" style="margin:6px 0 12px">${S.meta.gemUrl ? 'Gem Ibu akan terbuka. Lampirkan foto nota, kirim, lalu tekan tombol Salin di jawaban Gem.' : 'Perintah disalin otomatis. Di Gemini, tempel perintahnya, lampirkan foto nota, kirim, lalu tekan tombol Salin di jawabannya.'}</p>
    <button class="btn pri full" id="go2" style="min-height:56px;font-size:17px">② Kembali ke sini: tempel &amp; baca</button>
    <p class="muted" style="margin:6px 0 0">Setelah menyalin jawaban Gem, cukup kembali ke aplikasi ini lalu tekan ②. Kadang HP meminta izin menempel, pilih Izinkan.</p>
    <details style="margin-top:10px"><summary class="muted">Tempel manual / pengaturan Gem (sekali saja)</summary>
      <label>Tarif PPN (%) untuk harga yang belum termasuk PPN</label><input id="pr" type="number" inputmode="decimal" min="0" max="25" step="0.5" value="${ppnRate()}">
      <label>Tempel jawaban Gem di sini</label>
      <textarea id="np" rows="4" placeholder="${NOTA_FORMAT}\n8996001600146;Indomie Goreng 85g;2;dus;112000;2027-03-31" style="width:100%;font-size:14px"></textarea>
      <button class="btn ghost full" id="rd" style="margin-top:8px">Baca</button>
      <div class="card" style="font-size:14px;margin-top:10px"><b>Biar tanpa tempel perintah:</b> buat Gem sendiri sekali saja.
        <ol style="padding-left:20px;margin:6px 0"><li>Tekan <b>Salin isi Gem</b>.</li><li>Di Gemini: Gem → Gem baru → tempel di Petunjuk → Simpan.</li><li>Salin tautan Gem itu, tempel di bawah.</li></ol>
        <button class="btn ghost full" id="cp">📋 Salin isi Gem</button>
        <input id="gu" type="url" placeholder="https://gemini.google.com/gem/..." value="${esc(S.meta.gemUrl || '')}" style="margin-top:8px"><button class="btn ghost full" id="gs" style="margin-top:6px">Simpan tautan Gem</button></div>
    </details>
    <div id="nl"></div>
    <div class="btnrow" style="margin-top:10px"><button class="btn ghost" id="x">Tutup</button><button class="btn pri" id="sv" disabled>Masukkan ke stok</button></div>`, {
    sticky: true,
    onClose: () => { if (onVisRef) document.removeEventListener('visibilitychange', onVisRef); },
    onMount: (m, cl) => {
      $('#x', m).onclick = cl;
      $('#pr', m).onchange = async e => { const v = Math.min(25, Math.max(0, num(e.target.value))); e.target.value = v; await setMeta('ppnRate', v); draw(); toast('Tarif PPN ' + v + '% tersimpan', 2500); };
      const copyPrompt = async () => {
        try { await navigator.clipboard.writeText(NOTA_PROMPT); return true; }
        catch { return false; }
      };
      $('#cp', m).onclick = async () => toast((await copyPrompt()) ? 'Isi Gem disalin. Tempel di Petunjuk Gem baru.' : 'Gagal menyalin. Izinkan akses papan klip.', 4000);
      $('#gs', m).onclick = async () => {
        const v = $('#gu', m).value.trim();
        if (v && !/^https:\/\/gemini\.google\.com\//.test(v)) { toast('Tautan harus dimulai https://gemini.google.com/', 4500); return; }
        await setMeta('gemUrl', v); toast(v ? 'Tautan Gem tersimpan ✅' : 'Tautan Gem dihapus', 3000);
        $('#h1', m).textContent = v ? 'Gem Ibu akan terbuka. Lampirkan foto nota, kirim, lalu tekan tombol Salin di jawaban Gem.' : 'Perintah disalin otomatis. Di Gemini, tempel perintahnya, lampirkan foto nota, kirim, lalu tekan tombol Salin di jawabannya.';
      };
      $('#go1', m).onclick = async () => {
        if (!S.meta.gemUrl) await copyPrompt(); // tanpa Gem sendiri: perintah ikut disalin
        window.open(S.meta.gemUrl || 'https://gemini.google.com/app', '_blank');
      };
      const readText = async (quiet) => {
        let t = '';
        try { t = await navigator.clipboard.readText(); }
        catch { if (!quiet) { toast('Tidak bisa menempel otomatis. Buka "Tempel manual" lalu tempel sendiri.', 6000); $('details', m).open = true; } return; }
        if (notaParse(t).length < 1) { if (!quiet) toast('Yang tersalin bukan daftar barang dari Gem. Salin jawaban Gem dulu.', 5000); return; }
        $('#np', m).value = t; rows = notaParse(t).map(notaMatch); draw();
        toast('Terbaca ' + rows.length + ' baris. Periksa lalu masukkan ke stok.', 3500);
      };
      $('#go2', m).onclick = () => readText(false);
      const onVis = () => { if (document.visibilityState === 'visible' && !rows.length) readText(true); }; // kembali dari Gemini: coba baca otomatis
      document.addEventListener('visibilitychange', onVis); onVisRef = onVis;
      const draw = () => {
        const use = rows.filter(r => r.use);
        $('#sv', m).disabled = !use.length; $('#sv', m).textContent = use.length ? `Masukkan ${use.length} barang ke stok` : 'Masukkan ke stok';
        $('#nl', m).innerHTML = rows.length ? `<div class="sec">Periksa dulu (${rows.length} baris)</div>` + rows.map((r, i) => {
          const u = notaUnit(r); const us = r.mode === 'item' ? unitsOf(r.cand) : null;
          const badge = r.mode === 'baru' ? '<span class="badge amb">Barang baru</span>' : r.how === 'cocok' ? '<span class="badge">Cocok</span>' : '<span class="badge amb">Mirip, cek</span>';
          return `<div class="card" style="padding:10px;${r.use ? '' : 'opacity:.5'}" data-i="${i}">
            <label style="display:flex;gap:8px;align-items:center;margin:0"><input type="checkbox" data-f="use" ${r.use ? 'checked' : ''} style="width:22px;min-height:22px"><b style="flex:1">${esc(r.name)}${r.doubt ? ' ❓' : ''}</b>${badge}</label>
            ${r.cand ? `<select data-f="mode" style="margin-top:6px"><option value="item" ${r.mode === 'item' ? 'selected' : ''}>Masuk ke: ${esc(r.cand.name)}</option><option value="baru" ${r.mode === 'baru' ? 'selected' : ''}>Buat sebagai barang baru</option></select>` : ''}
            <div class="grid2"><div><label>Jumlah</label><input type="number" inputmode="numeric" min="1" data-f="qty" value="${r.qty}"></div>
            <div><label>Satuan</label>${us ? `<select data-f="uk">${us.map(x => `<option value="${x.k}" ${x.k === u.k ? 'selected' : ''}>${esc(x.name)}${x.n > 1 ? ' (isi ' + x.n + ')' : ''}</option>`).join('')}</select>` : `<input data-f="unitText" value="${esc(r.unitText || 'pcs')}">`}</div></div>
            <div class="grid2"><div><label>Harga beli / ${esc(u.name)}</label><input type="number" inputmode="numeric" min="0" data-f="cost" value="${r.cost || ''}"></div>
            <div><label>Kedaluwarsa</label><input type="date" data-f="exp" value="${r.exp || ''}"></div></div>
            <label>PPN pada harga ini</label><select data-f="ppn"><option value="incl" ${r.ppnMode === 'add' ? '' : 'selected'}>Sudah termasuk PPN / tanpa PPN</option><option value="add" ${r.ppnMode === 'add' ? 'selected' : ''}>Belum termasuk PPN (tambah ${ppnRate()}%)</option></select>
            ${r.ppnMode === 'add' && r.cost ? `<p class="muted" style="margin:4px 0 0">Modal yang disimpan: <b>${rp(notaCost(r))}</b> / ${esc(u.name)}</p>` : ''}</div>`;
        }).join('') : '';
        $$('#nl [data-f]', m).forEach(el => {
          el.onchange = () => {
            const r = rows[+el.closest('[data-i]').dataset.i]; const f = el.dataset.f;
            if (f === 'use') r.use = el.checked;
            else if (f === 'mode') { r.mode = el.value; r.k = null; }
            else if (f === 'uk') { r.unitText = unitsOf(r.cand).find(x => x.k === el.value).name; r.k = el.value; }
            else if (f === 'qty') r.qty = Math.max(1, Math.round(num(el.value)));
            else if (f === 'cost') r.cost = num(el.value);
            else if (f === 'ppn') r.ppnMode = el.value;
            else if (f === 'exp') r.exp = el.value || null;
            else if (f === 'unitText') r.unitText = el.value.trim() || 'pcs';
            draw();
          };
        });
      };
      $('#rd', m).onclick = () => {
        rows = notaParse($('#np', m).value).map(notaMatch);
        if (!rows.length) { toast('Tidak ada baris barang yang terbaca. Pastikan format: ' + NOTA_FORMAT, 6000); }
        draw();
      };
      $('#sv', m).onclick = async () => {
        const use = rows.filter(r => r.use); const late = use.filter(r => r.exp && r.exp < todayStr()).length;
        if (late && !(await ask(late + ' barang punya tanggal kedaluwarsa yang sudah lewat. Tetap masukkan?', 'Tetap masukkan'))) return;
        try {
          const now = Date.now(); const evs = []; let baru = 0;
          for (const r of use) {
            let it = r.mode === 'item' ? r.cand : null; const u = notaUnit(r);
            if (!it) {
              const buy = notaCost(r);
              it = { id: uid(), barcode: r.barcode || '', bcM: '', bcB: '', name: r.name, alias: '', cat: '', uS: u.name, uM: 'pak', midQty: 0, uB: 'dus', bigQty: 0,
                buy, pS: buy ? Math.ceil(buy * 1.15 / 100) * 100 : 0, pM: 0, pB: 0, min: 0, fav: false, createdAt: now, updatedAt: now };
              await saveItem(it); baru++;
            } else if (r.cost > 0) { it.buy = Math.round(notaCost(r) / u.n * 100) / 100; await saveItem(it); }
            evs.push({ id: uid(), ts: now, itemId: it.id, q: r.qty * u.n, exp: r.exp, kind: 'IN', unit: u.name, uq: r.qty, cost: notaCost(r), src: 'nota' });
          }
          await addEvents(evs);
          cl(); toast(`Masuk ${evs.length} barang ✅${baru ? ` (${baru} barang baru: cek harga jualnya di menu Produk)` : ''}`, 6000); render();
        } catch (e) { toast('Gagal menyimpan: ' + (e.message || e), 7000); }
      };
    },
  });
}
