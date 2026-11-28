/* Quillix Note storage layer: IndexedDB, blobs, backup/restore. Plain script, exposes global DB. */
const DB = (() => {
  let db;
  const NAME = QX.key('quillix'), OLD = 'inkpad';
  const open = async () => { await openNamed(NAME).then(x => { db = x; }); await migrateFromOld(); return db; };
  const openNamed = name => new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('notes', { keyPath: 'id' });   // light metadata for lists
      d.createObjectStore('docs', { keyPath: 'id' });    // heavy content: pages, recordings (or cipher)
      d.createObjectStore('folders', { keyPath: 'id' });
      d.createObjectStore('blobs', { keyPath: 'id' }).createIndex('noteId', 'noteId');
      d.createObjectStore('kv', { keyPath: 'k' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  /* One-time move from the database used under the old InkPad name. Everything is copied into 'quillix', the copy is
     checked (same number of records in every store), then the old database is deleted. Sync starts fresh against the
     renamed cloud tables, so every picture is marked to be uploaded again and the old sync bookkeeping is dropped. */
  async function migrateFromOld() {
    if (QX.web) return;   // the web version never had the old name (and must not touch other apps' storage)
    try {
      if (indexedDB.databases) { const list = await indexedDB.databases(); if (!list.some(x => x.name === OLD)) return; }
      if (await kvGet('migratedFrom', null)) return;
      const old = await openNamed(OLD);
      const stores = ['notes', 'docs', 'folders', 'blobs', 'kv'].filter(s => old.objectStoreNames.contains(s));
      const readAll = s => new Promise((res, rej) => { const r = old.transaction(s, 'readonly').objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const relink = v => JSON.parse(JSON.stringify(v).split('inkpad:note/').join('quillix:note/'));
      let total = 0;
      for (const s of stores) {
        const rows = await readAll(s); if (!rows.length && s !== 'kv') { continue; }
        for (let v of rows) {
          if (s === 'docs' && !v.cipher) v = relink(v);
          if (s === 'notes') { delete v.shared; v = relink(v); }
          if (s === 'blobs') v = Object.assign({}, v, { synced: false });
          if (s === 'kv') { if (v.k === 'syncstate') continue; if (String(v.k).startsWith('ver:')) { try { v = relink(v); } catch (e) { /* keep as is */ } } }
          await put(s, v); total++;
        }
      }
      for (const s of stores) {   // verify before deleting anything
        const n = (await readAll(s)).filter(v => !(s === 'kv' && v.k === 'syncstate')).length, m = (await all(s)).filter(v => !(s === 'kv' && (v.k === 'migratedFrom'))).length;
        if (m < n) throw new Error('copy of ' + s + ' is incomplete (' + m + '/' + n + ')');
      }
      await kvSet('migratedFrom', { name: OLD, at: Date.now(), records: total });
      old.close(); indexedDB.deleteDatabase(OLD);
    } catch (e) { console.error('moving data from the old InkPad database failed; it is left untouched', e); }
  }
  /* reads resolve with the request; writes resolve only once the transaction has really committed (a write can still be
     aborted after its request succeeded, e.g. Android WebView failing to store a picked file) */
  const req = (store, mode, fn) => new Promise((res, rej) => {
    let r, tx;
    try { tx = db.transaction(store, mode); r = fn(tx.objectStore(store)); } catch (e) { rej(e); return; }
    if (mode === 'readwrite') { tx.oncomplete = () => res(r.result); tx.onabort = tx.onerror = () => rej(tx.error || r.error || new Error('Storage write failed')); r.onerror = () => { }; }
    else { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }
  });
  /* files from the system picker are only references to the original; copy them into memory before keeping them */
  const mem = async b => (b && typeof File !== 'undefined' && b instanceof File ? new Blob([await b.arrayBuffer()], { type: b.type }) : b);
  const get = (s, k) => req(s, 'readonly', o => o.get(k));
  const put = (s, v) => req(s, 'readwrite', o => o.put(v));
  const del = (s, k) => req(s, 'readwrite', o => o.delete(k));
  const all = s => req(s, 'readonly', o => o.getAll());

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  /* ---------- blobs (images, audio, pdf page bitmaps). Encrypted when a key is given. ---------- */
  async function putBlob(id, noteId, blob, key) {
    blob = await mem(blob);
    if (key) {
      const buf = new Uint8Array(await blob.arrayBuffer());
      const e = await Vault.encryptBytes(key, buf);
      return put('blobs', { id, noteId, type: blob.type, enc: true, iv: e.iv, data: e.data });
    }
    return put('blobs', { id, noteId, type: blob.type, enc: false, data: blob });
  }
  async function getBlob(id, key) {
    const r = await get('blobs', id);
    if (!r) return null;
    if (!r.enc) return r.data;
    if (!key) return null;
    const bytes = await Vault.decryptBytes(key, r.iv, r.data);
    return new Blob([bytes], { type: r.type });
  }
  const blobsOf = noteId => req('blobs', 'readonly', o => o.index('noteId').getAll(noteId));
  const delBlob = id => del('blobs', id);

  /* Encrypt or decrypt every blob of a note in place (used when locking/unlocking). */
  async function reencryptBlobs(noteId, fromKey, toKey) {
    for (const r of await blobsOf(noteId)) {
      const blob = await getBlob(r.id, fromKey);
      if (blob) await putBlob(r.id, noteId, blob, toKey);
    }
  }

  async function deleteNote(id) {
    for (const b of await blobsOf(id)) await delBlob(b.id);
    await del('docs', id);
    await del('kv', 'ver:' + id);
    await del('notes', id);
  }

  async function purgeTrash(days) {
    const cutoff = Date.now() - days * 864e5;
    const removed = [];
    for (const n of await all('notes')) {
      if (n.trashedAt && n.trashedAt < cutoff) { await deleteNote(n.id); removed.push(n.id); }
    }
    return removed;
  }

  const kvGet = async (k, d) => { const r = await get('kv', k); return r ? r.v : d; };
  const kvSet = (k, v) => put('kv', { k, v });

  /* ---------- backup / restore (.quillix = zip) ---------- */
  async function exportAll(onlyIds) {
    const zip = new JSZip();
    const notes = (await all('notes')).filter(n => !onlyIds || onlyIds.includes(n.id));
    const docs = [];
    for (const n of notes) docs.push(await get('docs', n.id));
    const folders = await all('folders');
    zip.file('manifest.json', JSON.stringify({ app: 'quillix', version: 1, exported: Date.now(), notes, docs, folders }));
    for (const n of notes) {
      for (const b of await blobsOf(n.id)) {
        const meta = { id: b.id, noteId: b.noteId, type: b.type, enc: b.enc };
        if (b.enc) meta.iv = Array.from(b.iv);
        zip.file('blobs/' + b.id, b.enc ? b.data : await b.data.arrayBuffer());
        zip.file('blobs/' + b.id + '.json', JSON.stringify(meta));
      }
    }
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  }

  async function importAll(file) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    let mf = JSON.parse(await zip.file('manifest.json').async('string'));
    if (mf.app === 'inkpad') {   // a backup made before the rename (.inkpad): same format; fix note links, and it is no longer shared
      mf = JSON.parse(JSON.stringify(mf).split('inkpad:note/').join('quillix:note/'));
      for (const n of mf.notes || []) delete n.shared;
    } else if (mf.app !== 'quillix') throw new Error('Not a Quillix Note backup');
    const existing = new Map((await all('notes')).map(n => [n.id, n]));
    let count = 0;
    for (const f of mf.folders || []) await put('folders', f);
    for (const n of mf.notes) {
      const cur = existing.get(n.id);
      if (cur && cur.modified >= n.modified) continue;       // keep newer local copy
      await put('notes', n);
      const d = mf.docs.find(x => x && x.id === n.id);
      if (d) await put('docs', d);
      count++;
    }
    const metaFiles = Object.keys(zip.files).filter(p => p.startsWith('blobs/') && p.endsWith('.json'));
    for (const p of metaFiles) {
      const meta = JSON.parse(await zip.file(p).async('string'));
      const data = await zip.file(p.slice(0, -5)).async('uint8array');
      if (meta.enc) await put('blobs', { id: meta.id, noteId: meta.noteId, type: meta.type, enc: true, iv: new Uint8Array(meta.iv), data: data.buffer });
      else await put('blobs', { id: meta.id, noteId: meta.noteId, type: meta.type, enc: false, data: new Blob([data], { type: meta.type }) });
    }
    return count;
  }

  return {
    open, uid, mem, get, put, del, all, putBlob, getBlob, blobsOf, delBlob, reencryptBlobs,
    deleteNote, purgeTrash, kvGet, kvSet, exportAll, importAll,
    listNotes: () => all('notes'), getNote: id => get('notes', id), putNote: n => put('notes', n),
    getDoc: id => get('docs', id), putDoc: d => put('docs', d),
    listFolders: () => all('folders'), putFolder: f => put('folders', f), delFolder: id => del('folders', id),
  };
})();
