/* Quillix Note shared notebooks: share a note with other Quillix Note users (by the email they sign in with) through the Quillix Note sync server.
   - One row per shared note in quillix_shared_notes; people are listed in quillix_shares (SQL in README.md).
   - Edits merge per page: a page changed on only one side is taken from that side; if both sides changed the same page, yours is
     kept and the other version is added as a "Conflicting copy" page, so nothing is silently lost.
   - Pushes use compare-and-swap on `rev`, so two people saving at once cannot overwrite each other.
   - Live editing = the open note checks for changes every few seconds and merges them in while you keep working.
   Locked notes cannot be shared (they are encrypted with a password only you know). Global: Share */
const Share = {
  POLL: 4000, busy: new Set(), lastInput: 0, status: '',
  ok() { return Sync.configured() && Sync.signedIn(); },
  me() { const c = Sync.getCfg(), u = (c.session && c.session.user) || {}; return { id: u.id, email: String(u.email || c.email || '').toLowerCase() }; },
  ph(p) { return More.hash(JSON.stringify([p.html || '', p.strokes || [], p.bg || '', p.tpl || '', p.paper || '', p.h || 0, p.w || 0], (k, v) => (k[0] === '_' ? undefined : v))); },
  snap(pages) { const h = {}, o = []; for (const p of pages) { h[p.id] = this.ph(p); o.push(p.id); } return { h, o }; },
  clone: x => JSON.parse(JSON.stringify(x, InkTools.strip)),

  /* three-way, page-level merge. base = hashes at the last sync. Returns the merged page list. */
  merge(lp, rp, base, who) {
    const L = new Map(lp.map(p => [p.id, p])), R = new Map(rp.map(p => [p.id, p])), bh = (base && base.h) || {}, take = new Map(), extra = new Map();
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const l = L.get(id), r = R.get(id), inB = id in bh;
      if (l && r) {
        const lh = this.ph(l), rh = this.ph(r), lc = !inB || lh !== bh[id], rc = !inB || rh !== bh[id];
        if (!lc) take.set(id, r); else if (!rc || lh === rh) take.set(id, l);
        else { take.set(id, l); const c = this.clone(r); c.id = 'p' + DB.uid().replace(/[^\w]/g, '').slice(0, 10); c.html = '<p><i>Conflicting copy: ' + (who || 'someone else') + ' also edited this page</i></p>' + (c.html || ''); extra.set(id, c); }
      } else if (l) { if (!inB || this.ph(l) !== bh[id]) take.set(id, l); }          // new here, or edited here while deleted there: keep
      else if (r) { if (!inB || this.ph(r) !== bh[id]) take.set(id, r); }             // new there, or edited there while deleted here: keep
    }
    const lo = lp.map(p => p.id), ro = rp.map(p => p.id), bo = (base && base.o) || [];
    const localReordered = JSON.stringify(lo.filter(i => bo.includes(i))) !== JSON.stringify(bo.filter(i => L.has(i)));
    const order = [...(localReordered ? lo : ro), ...(localReordered ? ro : lo)], out = [], seen = new Set();
    for (const id of order) { if (seen.has(id) || !take.has(id)) continue; seen.add(id); out.push(take.get(id)); if (extra.has(id)) out.push(extra.get(id)); }
    return out;
  },

  /* ---------- storage ---------- */
  hdr() { const c = Sync.getCfg(); return { apikey: c.anon, Authorization: 'Bearer ' + c.session.access_token }; },
  async upBlobs(noteId) {
    const c = Sync.getCfg(), list = [];
    for (const b of await DB.blobsOf(noteId)) {
      list.push({ id: b.id, type: b.type });
      if (b.enc || b.shUp) continue;
      const r = await fetch(c.url + '/storage/v1/object/quillix/shared/' + noteId + '/' + b.id, { method: 'POST', headers: Object.assign(this.hdr(), { 'x-upsert': 'true', 'Content-Type': b.type || 'application/octet-stream' }), body: b.data });
      if (!r.ok) throw new Error('Could not upload an attachment (' + r.status + ')');
      b.shUp = true; await DB.put('blobs', b);
    }
    return list;
  },
  async downBlobs(noteId, list) {
    const c = Sync.getCfg();
    for (const m of list || []) {
      if (await DB.get('blobs', m.id)) continue;
      const r = await fetch(c.url + '/storage/v1/object/authenticated/quillix/shared/' + noteId + '/' + m.id, { headers: this.hdr() });
      if (r.ok) await DB.put('blobs', { id: m.id, noteId, type: m.type, enc: false, data: new Blob([await r.arrayBuffer()], { type: m.type }), shUp: true });
    }
  },

  /* ---------- the sync step for one note ---------- */
  async sync(noteId) {
    if (!this.ok() || this.busy.has(noteId)) return null;
    this.busy.add(noteId); this.setStatus(noteId, 'Syncing…');
    try {
      const open = !!(Editor.note && Editor.note.id === noteId), meta = open ? Editor.note : await DB.getNote(noteId);
      if (!meta || !meta.shared || meta.locked) return null;
      const st = meta.shared, me = this.me();
      if (st.stopping) return null;                                   // sharing is being turned off: never re-publish
      if (open) Editor.flushText();
      let doc = open ? Editor.doc : await DB.getDoc(noteId);
      for (let attempt = 0; attempt < 4; attempt++) {
        const rows = await Sync.rest('GET', 'quillix_shared_notes?id=eq.' + encodeURIComponent(noteId) + '&select=*');
        const row = rows[0], local = this.clone(doc.pages), rdoc = row && row.doc || {};
        if (!row) {
          if (st.role !== 'owner') { await this.detach(meta); return 'detached'; }
          const blobs = await this.upBlobs(noteId);
          await Sync.rest('POST', 'quillix_shared_notes', [{ id: noteId, owner_id: me.id, owner_email: me.email, title: meta.title || '', updated_at: Date.now(), rev: 1, doc: { pages: local, recordings: this.clone(doc.recordings || []), textColor: doc.textColor || null, opts: doc.opts || null }, blobs }], { Prefer: 'return=minimal' });
          st.rev = 1; st.base = this.snap(local); await this.saveMeta(meta, open); this.setStatus(noteId, 'Synced'); return 'published';
        }
        const remotePages = rdoc.pages || [], remoteNew = row.rev > (st.rev || 0);
        let merged = remoteNew ? this.merge(local, remotePages, st.base, row.owner_email === me.email ? 'a collaborator' : row.owner_email) : local;
        const rs = this.snap(remotePages), ms = this.snap(merged), title = remoteNew && (meta.title || '') === (st.baseTitle || '') ? (row.title || '') : (meta.title || '');
        const recs = new Map(); for (const r of [...(rdoc.recordings || []), ...(doc.recordings || [])]) recs.set(r.id, r);
        const differsFromRemote = JSON.stringify(ms) !== JSON.stringify(rs) || title !== (row.title || '') || recs.size !== (rdoc.recordings || []).length;
        const sameAsLocal = JSON.stringify(ms) === JSON.stringify(this.snap(local)) && title === (meta.title || '') && recs.size === (doc.recordings || []).length;
        if (!sameAsLocal && open && Date.now() - this.lastInput < 1500) { this.setStatus(noteId, 'Synced'); return 'deferred'; }   // never swap the page under the cursor
        let newRev = row.rev;
        if (differsFromRemote && st.role !== 'view') {
          const blobs = await this.upBlobs(noteId);
          const done = await Sync.rest('PATCH', 'quillix_shared_notes?id=eq.' + encodeURIComponent(noteId) + '&rev=eq.' + row.rev, { title, updated_at: Date.now(), rev: row.rev + 1, doc: { pages: merged, recordings: [...recs.values()], textColor: doc.textColor || rdoc.textColor || null, opts: doc.opts || rdoc.opts || null }, blobs }, { Prefer: 'return=representation' });
          if (!done || !done.length) continue;                                   // somebody saved in between: merge again
          newRev = row.rev + 1;
        } else if (differsFromRemote && st.role === 'view') { merged = remotePages; }
        st.rev = newRev; st.base = this.snap(merged); st.baseTitle = title; st.count = (row.members || st.count || 0);
        if (!sameAsLocal || (st.role === 'view' && differsFromRemote)) await this.apply(meta, open, merged, [...recs.values()], title, row, rdoc);
        else await this.saveMeta(meta, open);
        this.setStatus(noteId, st.role === 'view' ? 'View only' : 'Synced'); return sameAsLocal ? 'ok' : 'merged';
      }
      throw new Error('The note keeps changing; will retry');
    } catch (e) { console.warn('share sync', e); this.setStatus(noteId, navigator.onLine === false ? 'Offline' : 'Not synced'); return null; }
    finally { this.busy.delete(noteId); }
  },
  async saveMeta(meta, open) { if (!open) await DB.putNote(meta); else { try { await DB.putNote(meta); } catch (e) { /* saved with the next autosave */ } } },
  async apply(meta, open, pages, recordings, title, row, rdoc) {
    await this.downBlobs(meta.id, row.blobs);
    meta.title = title; meta.modified = Math.max(meta.modified || 0, row.updated_at || 0);
    if (open) {
      Editor.doc.pages = pages; Editor.doc.recordings = recordings; if (rdoc.textColor) Editor.doc.textColor = rdoc.textColor; if (rdoc.opts) { Editor.doc.opts = rdoc.opts; Editor.restyle(); }
      const sc = Editor.$scroll.scrollTop, cur = Editor.curIdx; await Editor.buildAll(); Editor.setMode(Editor.mode); Editor.$scroll.scrollTop = sc; Editor.curIdx = cur; Editor.$title.value = title;
      this.applyRole(meta); Editor.dirty = true; await Editor.save(true);
    } else {
      const doc = { id: meta.id, v: 1, pages, recordings, textColor: rdoc.textColor || null, opts: rdoc.opts || null }; Editor.indexMeta(meta, doc); await DB.putDoc(doc); await DB.putNote(meta); App.noteSaved(meta); if (!Editor.note) App.renderList();
    }
  },
  async detach(meta) { delete meta.shared; await DB.putNote(meta); App.noteSaved(meta); UI.toast('"' + (meta.title || 'Untitled') + '" is no longer shared with you. Your copy was kept.', 5000); if (!Editor.note) App.renderList(); },

  /* ---------- finding notes other people shared with you ---------- */
  async discover() {
    if (!this.ok()) return;
    const me = this.me(); let rows;
    try { rows = await Sync.rest('GET', 'quillix_shared_notes?select=id,owner_id,owner_email,title,rev,updated_at'); } catch (e) { return; }
    const ids = new Set(rows.map(r => r.id)); let changed = false;
    for (const row of rows) {
      const n = App.byId.get(row.id);
      if (!n) {
        if (row.owner_id === me.id) continue;                                       // owner's own note was deleted locally: leave it
        const full = (await Sync.rest('GET', 'quillix_shared_notes?id=eq.' + encodeURIComponent(row.id) + '&select=*'))[0]; if (!full) continue;
        let role = 'view'; try { const s = await Sync.rest('GET', 'quillix_shares?note_id=eq.' + encodeURIComponent(row.id) + '&select=role,member_email'); const mine = s.find(x => String(x.member_email).toLowerCase() === me.email); if (mine) role = mine.role; } catch (e) { /* default view */ }
        const pages = (full.doc && full.doc.pages) || [], now = Date.now();
        const meta = { id: row.id, title: full.title || '', folderId: null, tags: [], pinned: false, locked: false, created: now, modified: full.updated_at || now, trashedAt: null, preview: '', searchText: '', pageCount: pages.length, thumb: null, shared: { role, ownerId: row.owner_id, ownerEmail: row.owner_email, rev: full.rev, base: this.snap(pages), baseTitle: full.title || '' } };
        const doc = { id: row.id, v: 1, pages, recordings: (full.doc && full.doc.recordings) || [], textColor: (full.doc && full.doc.textColor) || null, opts: (full.doc && full.doc.opts) || null };
        await this.downBlobs(row.id, full.blobs); Editor.indexMeta(meta, doc); await DB.putDoc(doc); await DB.putNote(meta); App.noteSaved(meta);
        UI.toast('"' + (meta.title || 'Untitled') + '" was shared with you by ' + row.owner_email, 5000); changed = true;
      } else if (n.shared && row.rev > (n.shared.rev || 0) && !(Editor.note && Editor.note.id === n.id)) { await this.sync(n.id); changed = true; }
    }
    for (const n of App.notes.slice()) if (n.shared && n.shared.role !== 'owner' && !ids.has(n.id) && !(Editor.note && Editor.note.id === n.id)) { await this.detach(n); changed = true; }
    // the notes list is only redrawn when sharing actually changed something (it ran every minute and redrew every card)
    if (changed && !Editor.note) await App.refresh();
  },

  /* ---------- live editing loop + save hook ---------- */
  init() {
    document.addEventListener('input', () => { this.lastInput = Date.now(); }, true);
    setInterval(() => this.tick(), this.POLL);
    setInterval(() => { if (!document.hidden && !Editor.note) this.discover(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.tick(); if (!Editor.note) this.discover(); } });
    window.addEventListener('online', () => this.tick());
  },
  async tick() {
    const n = Editor.note; if (!n || !n.shared || document.hidden || !this.ok() || this.busy.has(n.id)) return;
    try { const r = await Sync.rest('GET', 'quillix_shared_notes?id=eq.' + encodeURIComponent(n.id) + '&select=rev,deleted'); if (!r.length || r[0].rev > (n.shared.rev || 0)) this.sync(n.id); } catch (e) { this.setStatus(n.id, navigator.onLine === false ? 'Offline' : 'Not synced'); }
  },
  queue(n) { if (!n || !n.shared) return; clearTimeout(this._q); this._q = setTimeout(() => this.sync(n.id), 1200); },

  /* ---------- UI ---------- */
  setStatus(id, t) { this.status = t; if (Editor.note && Editor.note.id === id) this.badge(); },
  badge() {
    const n = Editor.note; let b = document.getElementById('shareBadge');
    if (!n || !n.shared) { if (b) b.remove(); return; }
    if (!b) { b = h('button.sharebadge#shareBadge', { type: 'button', onclick: () => this.dialog(Editor.note) }); const t = document.getElementById('edTitle'); t.after(b); }
    b.textContent = (n.shared.role === 'owner' ? 'Shared' : n.shared.role === 'view' ? 'Shared · view only' : 'Shared with you') + (this.status ? ' · ' + this.status : '');
    b.classList.toggle('warn', /Not synced|Offline/.test(this.status));
  },
  applyRole(n) {
    const ro = !!(n.shared && n.shared.role === 'view'), ed = document.getElementById('editor'); ed.classList.toggle('ro', ro);
    for (const [, e] of Editor.els) e.txt.setAttribute('contenteditable', ro ? 'false' : 'true');
    if (ro) { Editor.setMode('text'); Editor.layers.forEach(l => l.enable(false)); }
    Editor.$title.disabled = ro;
  },
  onOpen(n) { this.status = ''; this.applyRole(n); this.badge(); if (n.shared) this.sync(n.id); },

  async dialog(n) {
    if (!n) return;
    if (!this.ok()) return UI.toast('Sign in to Cloud sync first (Settings › Cloud sync) to share notes.', 5000);
    if (n.locked) return UI.toast('Locked notes cannot be shared. Remove the lock first.');
    if (n.shared && n.shared.role !== 'owner') return UI.modal('Shared note', [h('p', 'Shared by ' + n.shared.ownerEmail + '. You can ' + (n.shared.role === 'view' ? 'read it' : 'read and edit it') + '.'), h('p.muted', 'To keep your own copy, duplicate the note.')], [{ label: 'Close', primary: true, value: true }]);
    if (Editor.note && Editor.note.id === n.id) await Editor.save(true);
    const list = h('div.share-list'), email = h('input', { type: 'email', placeholder: 'Their Quillix Note sign-in email', autocomplete: 'off' }), role = h('select', h('option', { value: 'edit' }, 'Can edit'), h('option', { value: 'view' }, 'Can view'));
    const draw = async () => {
      list.textContent = ''; let rows = []; if (n.shared) { try { rows = await Sync.rest('GET', 'quillix_shares?note_id=eq.' + encodeURIComponent(n.id) + '&select=id,member_email,role'); } catch (e) { list.append(h('p.err', 'Could not load people: ' + e.message)); } }
      if (!rows.length) list.append(h('p.muted', 'Not shared with anyone yet.'));
      for (const r of rows) list.append(h('div.kv', h('span', r.member_email + ' · ' + (r.role === 'edit' ? 'can edit' : 'can view')), h('button.btn', { onclick: async () => { try { await Sync.rest('DELETE', 'quillix_shares?id=eq.' + r.id); } catch (e) { UI.toast(e.message); } draw(); } }, 'Remove')));
    };
    const add = h('button.btn', { type: 'button', onclick: async () => {
      const em = email.value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(em)) return UI.toast('Enter a valid email');
      if (em === this.me().email) return UI.toast('That is you');
      try {
        if (!n.shared) { n.shared = { role: 'owner', ownerId: this.me().id, ownerEmail: this.me().email, rev: 0, base: { h: {}, o: [] }, baseTitle: n.title || '' }; if (Editor.note && Editor.note.id === n.id) Editor.note.shared = n.shared; await DB.putNote(n); const r = await this.sync(n.id); if (!r) { delete n.shared; await DB.putNote(n); throw new Error('Could not publish the note. Did you run the sharing SQL from README.md?'); } }
        await Sync.rest('POST', 'quillix_shares?on_conflict=note_id,member_email', [{ note_id: n.id, member_email: em, role: role.value }], { Prefer: 'resolution=merge-duplicates,return=minimal' });
        email.value = ''; UI.toast('Shared with ' + em); App.noteSaved(n); this.badge(); if (!Editor.note) App.renderList(); draw();
      } catch (e) { UI.toast(e.message, 6000); }
    } }, 'Add');
    draw();
    const r = await UI.modal('Share note', [h('p.muted', 'People you add see this note in their own Quillix Note when they sign in with that email address. Edits sync within a few seconds and merge page by page.'), list, h('div.share-add', email, role, add)],
      [{ label: 'Close', value: false }].concat(n.shared ? [{ label: 'Stop sharing', danger: true, value: 'stop' }] : []));
    if (r === 'stop' && await UI.confirm('Stop sharing? Everyone loses access. Their copies stay on their devices but stop syncing.', 'Stop sharing', true)) await this.stop(n);
  },
  async stop(n) {
    const flag = v => { for (const x of [n, Editor.note && Editor.note.id === n.id ? Editor.note : null]) if (x && x.shared) x.shared.stopping = v; };
    flag(true); clearTimeout(this._q);
    try {
      await Sync.rest('DELETE', 'quillix_shares?note_id=eq.' + encodeURIComponent(n.id)); await Sync.rest('DELETE', 'quillix_shared_notes?id=eq.' + encodeURIComponent(n.id));
      const c = Sync.getCfg(), paths = (await DB.blobsOf(n.id)).map(b => 'shared/' + n.id + '/' + b.id);
      if (paths.length) fetch(c.url + '/storage/v1/object/quillix', { method: 'DELETE', headers: Object.assign(this.hdr(), { 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: paths }) }).catch(() => { });
      for (const b of await DB.blobsOf(n.id)) { delete b.shUp; await DB.put('blobs', b); }
      delete n.shared; if (Editor.note && Editor.note.id === n.id) delete Editor.note.shared; await DB.putNote(n); App.noteSaved(n); this.badge(); if (!Editor.note) App.renderList(); UI.toast('Sharing stopped');
    } catch (e) { flag(false); UI.toast(e.message, 6000); }
  },
};
