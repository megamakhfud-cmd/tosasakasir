'use strict';
// Penyimpanan di HP (IndexedDB). Semua data tersimpan lokal, jadi jalan tanpa internet.
const DB_NAME = 'notajadi';
let _db = null;

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 5);
    r.onupgradeneeded = () => { // versi 2 menambah pelanggan & buku kasbon
      const d = r.result;
      for (const [n, k] of [['items', 'id'], ['events', 'id'], ['sales', 'id'], ['meta', 'key'], ['customers', 'id'], ['ledger', 'id'], ['returns', 'id'], ['purchases', 'id'], ['expenses', 'id']]) {
        if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: k });
      }
    };
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Penyimpanan terkunci oleh jendela aplikasi lain. Tutup semua jendela Tosasa Kasir, lalu buka lagi.'));
  });
}

function reqP(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

function getAll(store) {
  return reqP(_db.transaction(store).objectStore(store).getAll());
}

// ops: [{s:'items', put:obj} | {s:'events', del:id} | {s:'items', clear:true}]
// Semua operasi dalam satu transaksi: berhasil semua atau batal semua.
function commit(ops) {
  const names = [...new Set(ops.map(o => o.s))];
  if (!names.length) return Promise.resolve();
  const t = _db.transaction(names, 'readwrite');
  for (const o of ops) {
    const st = t.objectStore(o.s);
    if (o.put) st.put(o.put);
    else if (o.del !== undefined) st.delete(o.del);
    else if (o.clear) st.clear();
  }
  return new Promise((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
