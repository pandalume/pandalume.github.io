/* Quillix Note app shell: note list, folders, tags, search, trash, locking, settings, sync, import/export entry points.
   Global: App */
const App = {
  notes: [], folders: [], view: 'all', q: '', sel: new Set(), filters: new Set(), selecting: false, byId: new Map(),
  prefs: { theme: 'dark', tpl: 'blank', paper: 'default', sort: 'modified', mode: 'grid', textPx: 20, flow: 'scroll', font: '', lineH: 1.6, land: false },
  $: id => document.getElementById(id),

  async init() {
    await DB.open();
    this.prefs = Object.assign(this.prefs, await DB.kvGet('prefs', {}));
    if (!this.prefs.brand) { this.prefs.brand = 'quillix'; this.prefs.theme = 'dark'; this.savePrefs(); }   // rebrand: start everyone on the Quillix dark theme once
    if (!this.prefs.paperV) { this.prefs.paperV = 2; if (this.prefs.paper === 'white') this.prefs.paper = 'default'; this.savePrefs(); }   // new notes follow the theme (old notes keep their paper)
    Templates.adjustDark = !!this.prefs.adjustDark;
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (this.prefs.theme === 'system') this.applyTheme(); });
    await Editor.init(); await Sync.load();
    try { if (await Sync.finishRedirect()) setTimeout(() => UI.toast('Signed in with Google'), 500); } catch (e) { setTimeout(() => UI.toast(e.message, 6000), 500); }
    if (this.prefs.textScale != null) { delete this.prefs.textScale; this.savePrefs(); }   // the per-device text size setting is gone (computers lay text out on their own)
    if (this.prefs.legacyFs == null) { this.prefs.legacyFs = this.prefs.textPx || 20; this.savePrefs(); }   // notes made before per-note text size keep the size they had
    Editor.setFontPx(this.prefs.legacyFs, true);
    Editor.autoMath = this.prefs.autoMath !== false;
    this.applyTheme(); Templates.setAppDefault(this.prefs.textColor);
    for (const id of await DB.purgeTrash(30)) Sync.pushDelete(id);
    this.bind(); Nav.init(); Motion.initList(this.$('list')); await this.refresh();
    Boot.after(() => { More.migrate().then(() => this.refresh()).catch(() => { }); More.upgradeIndex(); });   // note indexing waits for the startup screen
    this.view = this.prefs.lastView || 'all';
    this.renderSide(); this.renderList(); Boot.ready();   // the list is drawn: the startup screen can go
    const nativeApp = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
    if (nativeApp && 'serviceWorker' in navigator) {   // the Android app loads its files locally; a cache would hide app updates
      navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => { });
      if (window.caches) caches.keys().then(k => k.filter(x => x.startsWith('quillix-v')).forEach(x => caches.delete(x))).catch(() => { });
    }
    if (QX.web) {   // the web version (§13): its own offline copy, scoped to /web/quillix-note/
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './' }).then(r => { Updates.reg = r; }).catch(() => { });
    } else if (window.caches) caches.keys().then(k => k.filter(x => x.startsWith('inkpad')).forEach(x => caches.delete(x))).catch(() => { });   // caches left from the InkPad name
    Boot.after(() => { if (Sync.configured() && Sync.signedIn()) this.sync(true); });   // network work waits for the startup screen
    window.addEventListener('popstate', () => { if (Editor.note) this.closeEditor(true); });
    const CapApp = nativeApp && Capacitor.Plugins && Capacitor.Plugins.App;
    if (CapApp && CapApp.addListener) CapApp.addListener('backButton', () => { if (!this.handleBack()) (CapApp.minimizeApp ? CapApp.minimizeApp() : CapApp.exitApp()); });
    document.addEventListener('dragover', e => e.preventDefault());
    document.addEventListener('drop', e => { e.preventDefault(); if (!Editor.note && e.dataTransfer.files.length) this.importFiles(Array.from(e.dataTransfer.files)); });
    document.addEventListener('keydown', e => {
      if (Editor.note || document.querySelector('.modal-back')) return;
      if (e.key === 'Escape' && this.selecting) { e.preventDefault(); this.endSelect(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') { e.preventDefault(); this.newNote(); }
      if (e.key === '/' && document.activeElement !== this.$('q')) { e.preventDefault(); this.$('q').focus(); }
    });
    window.QuillixApp = { receiveShare: o => Intake.fromNative(typeof o === 'string' ? JSON.parse(o) : o), openNote: id => this.openNote(id) };
    Reminders.init(); Share.init(); AutoSync.init(); More.initKeys();
    const wnDue = WhatsNew.due().catch(() => false);   // judged and remembered at launch; shown after the startup screen
    Boot.after(() => { if (Sync.configured() && Sync.signedIn()) Share.discover(); Updates.init().catch(() => { }); wnDue.then(d => WhatsNew.afterStart(d)).catch(() => { }); });
    if (window.QuillixNative && QuillixNative.onIntent) {   // Android: opened from a reminder or with something shared
      QuillixNative.onIntent(() => Intake.fromIntent());
      try { const P = Capacitor.Plugins; if (P && P.App) P.App.addListener('appStateChange', s => { if (s.isActive) Intake.fromIntent(); }); } catch (e) { /* not Android */ }
      if (await Intake.fromIntent()) return;
    }
    AutoBackup.init();
    if (await Intake.fromUrl()) return;
    const open = new URLSearchParams(location.search).get('new'); if (open) this.newNote({ mode: open === 'draw' ? 'draw' : 'text' });
  },
  savePrefs() { DB.kvSet('prefs', this.prefs); },
  /* app-wide default text colour: every note without its own colour uses it, including new notes */
  setDefaultColor(c) {
    this.prefs.textColor = c || null; this.savePrefs(); Templates.setAppDefault(c);
    if (Editor.note) for (const [, e] of Editor.els) Editor.styleFor(e.page);
  },
  async defaultColorDialog() {
    const r = await UI.colorChoice({ title: 'Default text colour', message: 'Used by every note that has no colour of its own, including all new notes. A note can still override it from its own menu.', current: this.prefs.textColor || null, defaultColor: Templates.DEFAULT_TEXT, resetLabel: 'Back to dark grey' });
    if (!r) return; this.setDefaultColor(r.action === 'reset' ? null : r.color); UI.toast(r.action === 'reset' || !r.color ? 'Default is dark grey' : 'Default text colour saved');
  },
  applyTheme() { document.documentElement.dataset.theme = this.prefs.theme; if (typeof More !== 'undefined' && this.notes) More.refreshThumbs(); try { localStorage.setItem(QX.key('qx.theme'), this.prefs.theme); } catch (e) { /* storage off: the startup screen just uses dark */ } const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = (this.prefs.theme === 'dark' || (this.prefs.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)) ? '#111214' : '#f6f5f8'; if (typeof Editor !== 'undefined' && Editor.doc && Editor.els) for (const p of Editor.doc.pages) Editor.styleFor(p); },

  bind() {
    const $ = this.$;
    $('btnSide').onclick = () => document.body.classList.toggle('side-open'); $('sideBack').onclick = () => document.body.classList.remove('side-open');
    $('q').addEventListener('input', e => { this.q = e.target.value.trim().toLowerCase(); this.renderList(); });
    $('q').addEventListener('focus', () => { this.chipsOpen = true; this.renderChips(); }); $('q').addEventListener('blur', () => { setTimeout(() => { if (!this.q && !this.filters.size) { this.chipsOpen = false; this.renderChips(); } }, 200); });
    $('btnMore').onclick = () => this.homeMenu(); $('btnUp').onclick = () => this.upLevel();
    $('btnSettings').onclick = () => this.settings();
    $('fab').onclick = () => this.fabMenu();
    $('selCancel').onclick = () => this.endSelect();
    $('selAll').onclick = () => { const v = this.visible(), VF = this.visibleFolders(), F = this.selF = this.selF || new Set(); if (v.length + VF.length && v.every(n => this.sel.has(n.id)) && VF.every(f => F.has(f.id))) { this.sel.clear(); F.clear(); } else { v.forEach(n => this.sel.add(n.id)); VF.forEach(f => F.add(f.id)); } this.updateSel(); };
    const sa = (id, icon, label, f) => h('button.sa#' + id, { type: 'button', onclick: f }, h('span.sai', { html: ico(icon, 22) }), h('small', label));
    document.body.append(h('nav#selActions', { 'aria-label': 'Selected notes' }, sa('selMove', 'folder', 'Move', () => this.bulk(this.view === 'trash' ? 'restore' : 'move')), sa('selLock', 'lock', 'Lock', () => this.bulk('lock')),
      sa('selShare', 'share', 'Share', () => this.bulk('export')), sa('selDel', 'trash', 'Delete', () => this.bulk('del')), sa('selMore', 'more', 'More', () => this.selMenu())));
    $('edBack').onclick = () => this.back();
    $('edMore').onclick = () => this.noteMenu();
    $('edPage').onclick = () => this.pageMenu();
  },

  /* ================= data ================= */
  async refresh() { this.notes = await DB.listNotes(); if (typeof Reminders !== 'undefined') Reminders.syncNative(); this.folders = More.treeOrder((await DB.listFolders()).filter(f => !f.deleted)); this.byId = new Map(this.notes.map(n => [n.id, n])); this.renderSide(); this.renderList(); },
  noteSaved(n) { const i = this.notes.findIndex(x => x.id === n.id); if (i >= 0) this.notes[i] = n; else this.notes.push(n); this.byId.set(n.id, n); },
  visible() {
    const v = this.view, q = this.q; let L = this.notes.filter(n => !n.template && (v === 'trash' ? n.trashedAt : !n.trashedAt));
    if (v === 'reminders') L = L.filter(n => n.reminder).sort((x, y) => (x.reminder.fired - y.reminder.fired) || (x.reminder.at - y.reminder.at));
    else if (v === 'tasks') L = L.filter(n => n.todo && n.todo.d < n.todo.t); else if (v === 'pinned') L = L.filter(n => n.pinned); else if (v === 'locked') L = L.filter(n => n.locked);
    else if (v.startsWith('tag:')) L = L.filter(n => (n.tags || []).includes(v.slice(4)));
    else if (v.startsWith('f:')) { const id = v.slice(2); L = L.filter(n => n.folderId === id); } else if (v === 'none' || v === 'folders') L = L.filter(n => !n.folderId);
    if (q) L = L.filter(n => More.match(n, q));
    for (const k of this.filters) { const f = More.FILTERS.find(x => x[0] === k); if (f) L = L.filter(f[2]); }
    const [sk, sd] = (this.prefs.sort || 'modified').split('-'), base = sk === 'title' ? (a, b) => (a.title || '~').localeCompare(b.title || '~') : (a, b) => (b[sk] || 0) - (a[sk] || 0), cmp = sd ? (a, b) => -base(a, b) : base;
    return v === 'reminders' ? L : L.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || cmp(a, b));
  },
  VIEWS: [['grid', 'Grid (large)'], ['grid-s', 'Grid (small)'], ['list', 'List'], ['simple', 'Simple list']],
  SORTS: [['modified', 'Date modified, newest first'], ['modified-asc', 'Date modified, oldest first'], ['created', 'Date created, newest first'], ['created-asc', 'Date created, oldest first'], ['title', 'Title, A to Z'], ['title-desc', 'Title, Z to A']],
  /* the ⋮ next to Settings on the notes list, like Samsung Notes' */
  homeMenu() {
    const P = this.prefs, set = (k, v) => { P[k] = v; this.savePrefs(); this.renderList(); }, fid = this.view.startsWith('f:') ? this.view.slice(2) : null;
    const name = (L, v) => (L.find(x => x[0] === v) || L[0])[1];
    UI.menu(this.$('btnMore'), [
      { label: 'Select', onClick: () => this.beginSelect() },
      { label: 'View', value: name(this.VIEWS, P.mode), sub: this.VIEWS.map(([v, l]) => ({ label: l, checked: (P.mode || 'grid') === v, onClick: () => set('mode', v) })) },
      { label: 'Sort', value: name(this.SORTS, P.sort), sub: this.SORTS.map(([v, l]) => ({ label: l, checked: (P.sort || 'modified') === v, onClick: () => set('sort', v) })) },
      { label: fid ? 'Create subfolder' : 'Create folder', onClick: () => this.folderDialog(null, fid ? { parentId: fid } : null) }], { label: 'Notes list menu' });
  },
  /* out of a folder: to the folder it sits in, else to the Folders page */
  upLevel() { const f = this.folders.find(x => 'f:' + x.id === this.view); this.go(f && f.parentId ? 'f:' + f.parentId : 'folders'); },
  viewTitle() {
    const v = this.view; if (v === 'all') return 'All notes'; if (v === 'pinned') return 'Pinned'; if (v === 'trash') return 'Trash'; if (v === 'locked') return 'Locked notes'; if (v === 'tasks') return 'Open tasks'; if (v === 'reminders') return 'Reminders'; if (v === 'none') return 'Uncategorised'; if (v === 'folders') return 'Folders';
    if (v.startsWith('tag:')) return '#' + v.slice(4); const f = this.folders.find(x => 'f:' + x.id === v); return f ? f.name : 'All notes';
  },
  fmtDate(t) { const d = new Date(t), n = new Date(); if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' }); },

  /* ================= sidebar ================= */
  renderSide() {
    const S = this.$('side'); S.textContent = '';
    const live = this.notes.filter(n => !n.trashedAt && !n.template), count = f => live.filter(f).length;
    const item = (icon, label, view, n, extra) => h('button.nav' + (this.view === view ? '.on' : ''), { onclick: () => this.go(view), oncontextmenu: extra && extra.menu ? (e => { e.preventDefault(); extra.menu(); }) : null },
      h('span', { style: extra && extra.depth ? { marginLeft: (extra.depth * 14) + 'px' } : null, html: extra && extra.color ? `<i class="fdot" style="background:${extra.color}"></i>` : ico(icon, 20) }), h('span.nl', label), n != null ? h('span.cnt', String(n)) : null);
    S.append(h('div.brand', h('img.logo', { src: 'icon.svg', alt: '' }), h('b.brandname', 'Quillix ', h('span', 'Note'))),
      item('file', 'All notes', 'all', live.length), item('pin', 'Pinned', 'pinned', count(n => n.pinned)), item('todo', 'Open tasks', 'tasks', count(n => n.todo && n.todo.d < n.todo.t)), item('lock', 'Locked', 'locked', count(n => n.locked)), item('bell', 'Reminders', 'reminders', count(n => Reminders.active(n))),
      h('div.sec', h('button.seclink' + (this.view === 'folders' ? '.on' : ''), { title: 'Show all folders', onclick: () => this.go('folders') }, 'Folders', h('span', { html: ico('chev', 14) })), h('button.tb.sm', { title: 'New folder', 'aria-label': 'New folder', html: ico('plus', 16), onclick: () => this.folderDialog() })),
      ...this.folders.map(f => item('folder', f.name, 'f:' + f.id, count(n => n.folderId === f.id), { color: f.color, depth: f._d || 0, menu: () => this.folderMenu(f) })),
      item('folder', 'Uncategorised', 'none', count(n => !n.folderId)));
    const tags = {}; live.forEach(n => (n.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    if (Object.keys(tags).length) S.append(h('div.sec', h('span', 'Tags')), ...Object.keys(tags).sort().map(t => item('tag', t, 'tag:' + t, tags[t])));
    S.append(h('div.grow'), item('trash', 'Trash', 'trash', this.notes.filter(n => n.trashedAt).length), h('button.nav', { onclick: () => More.palette() }, h('span', { html: ico('search', 20) }), h('span.nl', 'Quick find'), h('span.cnt.kbd-hint', 'Ctrl K')));
  },
  /* show a list: All notes, a folder, the Folders page, a tag… */
  go(view) { this.view = view; this.prefs.lastView = view; this.savePrefs(); this.endSelect(); document.body.classList.remove('side-open'); this.renderSide(); this.renderList(); const L = this.$('list'); if (L) L.scrollTop = 0; },
  /* Samsung Notes-style folder tiles: on the Folders page (top-level folders) and inside a folder (its subfolders) */
  folderTiles() {
    const v = this.view; if ((v !== 'folders' && !v.startsWith('f:')) || this.q || this.filters.size) return null;
    const parent = v === 'folders' ? null : v.slice(2), kids = this.folders.filter(f => (f.parentId || null) === parent);
    if (v !== 'folders' && !kids.length) return null;
    const live = this.notes.filter(n => !n.trashedAt && !n.template);
    const inside = f => { const ds = More.descendants(f.id); return live.filter(n => ds.has(n.folderId)).length; };
    const box = h('div.ftiles');
    for (const f of kids) {
      let timer = null, long = false;
      const t = h('button.ftile' + (this.selecting && this.selF && this.selF.has(f.id) ? '.sel' : ''), { style: '--fc:' + (/^#[0-9a-f]{3,8}$/i.test(f.color || '') ? f.color : '#7c3aed'), title: f.name, 'aria-label': f.name + ', ' + inside(f) + ' notes',
        'data-fid': f.id, onclick: () => { if (long) { long = false; return; } if (this.selecting) return this.toggleFolderSel(f.id); this.go('f:' + f.id); }, oncontextmenu: e => { e.preventDefault(); clearTimeout(timer); if (!this.selecting) { long = true; this.beginSelect(null, f.id); } } },
        h('span.fshape', { html: '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 6h24l7 8h53a8 8 0 0 1 8 8v70a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V14a8 8 0 0 1 8-8z" fill="currentColor"/><path d="M8 6h24l7 8h53a8 8 0 0 1 8 8v70a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V14a8 8 0 0 1 8-8z" fill="#000" opacity=".3"/><rect x="24" y="15" width="58" height="40" rx="4" fill="#fff" opacity=".55"/><rect x="16" y="20" width="58" height="40" rx="4" fill="#fff" opacity=".95"/><path d="M0 40a8 8 0 0 1 8-8h84a8 8 0 0 1 8 8v52a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8z" fill="currentColor"/><path d="M0 40a8 8 0 0 1 8-8h84a8 8 0 0 1 8 8v8H0z" fill="#fff" opacity=".1"/></svg>' }),
        h('span.fcount', String(inside(f))), h('span.fname', f.name), h('span.chk', { html: ico('check', 14) }));
      t.addEventListener('pointerdown', e => { if (e.button || this.selecting) return; long = false; timer = setTimeout(() => { long = true; this.beginSelect(null, f.id); }, 480); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) t.addEventListener(ev, () => clearTimeout(timer));
      box.append(t);
    }
    box.append(h('button.ftile.fnew', { title: parent ? 'New subfolder' : 'New folder', onclick: () => this.folderDialog(null, parent ? { parentId: parent } : null) },
      h('span.fnewico', { html: ico('plus', 26) }), h('span.fname', parent ? 'New subfolder' : 'New folder')));
    return { box, n: kids.length };
  },
  async folderDialog(f, o) {
    const name = h('input', { type: 'text', value: f ? f.name : '', placeholder: 'Folder name', maxlength: 40 }); let color = f ? f.color : Editor.COLORS[5];
    const row = h('div.paper-row'), draw = () => { row.textContent = ''; Editor.COLORS.slice(1, 8).forEach(c => row.append(h('button.paper' + (c === color ? '.on' : ''), { style: { background: c }, onclick: () => { color = c; draw(); } }))); }; draw();
    const par = h('select'); par.append(h('option', { value: '' }, 'Top level'));
    const bad = f ? More.descendants(f.id) : new Set();
    for (const x of this.folders) if (!bad.has(x.id)) par.append(h('option', { value: x.id, selected: (f ? f.parentId : (o && o.parentId)) === x.id }, '\u00a0\u00a0'.repeat(x._d || 0) + x.name));
    const ok = await UI.modal(f ? 'Edit folder' : (o && o.parentId ? 'New subfolder' : 'New folder'), [name, h('div.lbl', 'Colour'), row, h('div.lbl', 'Inside'), par], [{ label: 'Cancel', value: false }, { label: 'Save', primary: true, value: true }]);
    if (!ok || !name.value.trim()) return;
    const rec = f || { id: DB.uid(), created: Date.now() }; rec.name = name.value.trim(); rec.color = color; rec.parentId = par.value || null; rec.modified = Date.now(); rec.deleted = false;
    await DB.putFolder(rec); await this.refresh(); if (!f) { this.view = 'f:' + rec.id; this.renderSide(); this.renderList(); }
    return rec;
  },
  /* a deleted folder's notes go to the folder above it (or Uncategorised) and its subfolders move up a level */
  async deleteFolder(f) {
    for (const n of this.notes.filter(x => x.folderId === f.id)) { n.folderId = f.parentId || null; n.modified = Date.now(); await DB.putNote(n); }
    for (const c of this.folders.filter(x => x.parentId === f.id)) { c.parentId = f.parentId || null; c.modified = Date.now(); await DB.putFolder(c); }
    f.deleted = true; f.modified = Date.now(); await DB.putFolder(f); if (this.view === 'f:' + f.id) this.view = f.parentId ? 'f:' + f.parentId : 'folders';
  },
  folderMenu(f) {
    UI.sheet(f.name, [{ label: 'Rename / colour / move', icon: 'type', onClick: () => this.folderDialog(f) }, { label: 'New subfolder', icon: 'plus', onClick: () => this.folderDialog(null, { parentId: f.id }) },
      { label: 'Delete folder', icon: 'trash', danger: true, sub: 'Notes inside are kept', onClick: async () => {
        if (!await UI.confirm(`Delete folder "${f.name}"? Its notes are kept.`, 'Delete', true)) return;
        await this.deleteFolder(f); await this.refresh();
      } }]);
  },

  /* ================= list ================= */
  renderList() {
    const L = this.$('list'), items = this.visible();
    // what is being shown: a change of it redraws at once, the same view animates the notes that changed (js/motion.js)
    Motion.listWillChange([this.view, this.q, [...this.filters].join(','), this.VIEWS.some(x => x[0] === this.prefs.mode) ? this.prefs.mode : 'grid'].join('|'));
    // cards that did not change are kept as they are (so they can move), the others are rebuilt
    // (only what the last redraw put there: a card on its way out is briefly put back by the animation and is not reused)
    const oldCards = new Map(), oldBits = (this._listNodes || []).filter(c => c.parentNode === L);
    for (const c of oldBits) if (c.matches('article.card[data-id]')) oldCards.set(c.dataset.id, c);
    // pictures already shown are moved into the new cards as they are, so a redraw never blinks them white while they load again
    this._imgKeep = new Map(); for (const im of L.querySelectorAll('article.card[data-id] .thumb > img')) this._imgKeep.set(im.closest('article').dataset.id, im);
    const bare = el => { const c = el.cloneNode(true); c.removeAttribute('style'); return c.outerHTML; };   // the animation may have left inline styles
    const nodes = [], keep = el => { const html = bare(el), same = oldBits.find(o => !o.matches('article.card') && bare(o) === html); if (same) oldBits.splice(oldBits.indexOf(same), 1); return same || el; };
    this.$('listTitle').textContent = this.viewTitle(); this.$('btnUp').closest('.titlerow').classList.toggle('has-up', this.view.startsWith('f:')); this.$('list').className = this.VIEWS.some(x => x[0] === this.prefs.mode) ? this.prefs.mode : 'grid';
    const tiles = this.folderTiles(), sub = this.$('listSub'), v = this.view;
    if (tiles) { nodes.push(keep(tiles.box)); if (items.length) nodes.push(keep(h('div.lsec', v === 'folders' ? 'Not in a folder' : 'Notes'))); }
    if (sub) {
      const live = this.notes.filter(n => !n.trashedAt && !n.template), fid = v.startsWith('f:') ? v.slice(2) : null;
      const nf = v === 'folders' ? this.folders.filter(f => !f.parentId).length : fid ? this.folders.filter(f => f.parentId === fid).length : 0;
      const nn = v === 'folders' ? live.length : fid ? live.filter(n => More.descendants(fid).has(n.folderId)).length : 0;
      sub.textContent = (nf ? nf + (nf === 1 ? ' folder, ' : ' folders, ') : '') + nn + (nn === 1 ? ' note' : ' notes');
      sub.classList.toggle('hidden', v !== 'folders' && !fid);
    }
    const empty = this.$('empty'); empty.classList.toggle('hidden', items.length > 0 || !!(tiles && tiles.n));
    empty.querySelector('p').textContent = this.q ? 'No notes match your search.' : this.view === 'trash' ? 'Trash is empty. Notes here are deleted after 30 days.' : 'No notes here yet. Tap + to create one.';
    this.$('trashBar').classList.toggle('hidden', this.view !== 'trash' || !items.length);
    this._sig = this._sig || new WeakMap();
    for (const n of items) {
      const sig = this.cardSig(n), o = oldCards.get(n.id);
      if (o && this._sig.get(o) === sig) { o.classList.toggle('sel', this.sel.has(n.id)); nodes.push(o); continue; }
      const c = this.card(n); this._sig.set(c, sig); nodes.push(c);
    }
    // put the list in order touching only what changed (a card that stays where it was is not taken out and put back)
    const keepSet = new Set(nodes);
    for (const o of oldBits) if (!keepSet.has(o) && o.parentNode === L) o.remove();
    for (const o of [...L.children]) if (!keepSet.has(o) && !(this._listNodes || []).includes(o) && !o.matches('article.card')) o.remove();   // stray leftovers
    let ref = L.firstElementChild; const skip = () => { while (ref && !keepSet.has(ref)) ref = ref.nextElementSibling; };
    for (const n of nodes) { skip(); if (ref === n) { ref = ref.nextElementSibling; continue; } L.insertBefore(n, ref); }
    this._listNodes = nodes;
    this._imgKeep = null;
    this.renderChips();
  },
  cardSig(n) {
    const f = n.folderId && this.folders.find(x => x.id === n.folderId), r = Reminders.active(n);
    return [n.title, n.preview, n.thumb, n.cover ? JSON.stringify(n.cover) : '', n.locked, n.pinned, n.shared, n.todo ? n.todo.d + '/' + n.todo.t : '', r ? JSON.stringify(n.reminder) : '',
      n.hasInk, this.fmtDate(n.modified), f ? f.id + f.color : '', (n.tags || []).join(' '), !!n.trashedAt, this.q].join('\u0001');
  },
  snip(n) {
    const t = More.snippet(n, this.q); if (!t) return null; const el = h('div.snip'); const [a, rest] = t.split('\u0001'); const [m, z] = (rest || '').split('\u0002');
    el.append(a || '', h('mark', m || ''), z || ''); return el;
  },
  renderChips() {
    const box = this.$('chips'); if (!box) return; box.textContent = '';
    const show = this.q || this.filters.size; box.classList.toggle('hidden', !show && !this.chipsOpen);
    for (const [k, label] of More.FILTERS) box.append(h('button.chip' + (this.filters.has(k) ? '.on' : ''), { type: 'button', onclick: () => { this.filters.has(k) ? this.filters.delete(k) : this.filters.add(k); this.renderChips(); this.renderList(); } }, label));
  },
  thumbImg(n) { const k = this._imgKeep && this._imgKeep.get(n.id); return k && k.getAttribute('src') === n.thumb ? k : h('img', { src: n.thumb, alt: '', loading: 'lazy', decoding: 'async' }); },
  card(n) {
    const f = this.folders.find(x => x.id === n.folderId);
    const thumb = n.cover ? Covers.el(n) : n.locked ? h('div.lockedthumb', { html: ico('lock', 34) }) : n.thumb ? this.thumbImg(n) : h('p.pv', n.preview || (n.hasInk ? 'Handwriting' : ''));
    const el = h('article.card' + (this.sel.has(n.id) ? '.sel' : ''), { 'data-id': n.id, tabindex: 0, role: 'button', 'aria-label': (n.title || 'Untitled note') },
      h('div.thumb', thumb, h('span.badges', n.pinned ? h('span', { html: ico('pin', 14) }) : null, n.locked ? h('span', { html: ico('lock', 14) }) : null, n.shared ? h('span', { title: 'Shared', html: ico('share', 14) }) : null, n.todo ? h('span.todo-b', { title: n.todo.d + ' of ' + n.todo.t + ' done' }, n.todo.d + '/' + n.todo.t) : null, Reminders.active(n) ? h('span.rem', { title: 'Reminder ' + Reminders.fmt(n.reminder.at), html: ico('bell', 14) }) : null), h('span.chk', { html: ico('check', 14) })),
      h('div.meta', h('h3', n.title || (n.preview ? n.preview.slice(0, 40) : 'Untitled')), this.q ? this.snip(n) : null, n.locked || !n.preview ? null : h('p.mprev', n.preview.slice(0, 160)), h('small', this.fmtDate(n.modified), f ? h('i.fdot', { style: { background: f.color } }) : null, n.tags && n.tags.length ? ' #' + n.tags.join(' #') : '')));
    let timer = null, long = false;
    el.addEventListener('pointerdown', e => { if (e.button) return; long = false; timer = setTimeout(() => { long = true; this.beginSelect(n.id); }, 480); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(t, () => clearTimeout(timer));
    el.addEventListener('click', () => { if (long) { long = false; return; } if (this.selecting) { this.toggleSel(n.id); } else if (n.trashedAt) this.trashMenu(n); else this.openNote(n.id); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter') el.click(); });
    el.addEventListener('contextmenu', e => { e.preventDefault(); clearTimeout(timer); if (!this.selecting) { long = true; this.beginSelect(n.id); } });
    return el;
  },
  beginSelect(id, fid) { document.querySelectorAll('.nmenu-back').forEach(e => e.remove()); this.selecting = true; this.sel = new Set(id ? [id] : []); this.selF = new Set(fid ? [fid] : []); document.body.classList.add('selecting'); this.updateSel(); },
  toggleFolderSel(id) { this.selF = this.selF || new Set(); this.selF.has(id) ? this.selF.delete(id) : this.selF.add(id); this.updateSel(); },
  /* the folder tiles shown on this screen (they can be selected along with notes) */
  visibleFolders() { const v = this.view; if ((v !== 'folders' && !v.startsWith('f:')) || this.q || this.filters.size) return []; const parent = v === 'folders' ? null : v.slice(2); return this.folders.filter(f => (f.parentId || null) === parent); },
  toggleSel(id) { this.sel.has(id) ? this.sel.delete(id) : this.sel.add(id); this.updateSel(); },   // like Samsung Notes, select mode stays until Cancel or back
  endSelect() { this.selecting = false; this.sel.clear(); if (this.selF) this.selF.clear(); document.body.classList.remove('selecting'); this.renderList(); },
  updateSel() {
    const F = this.selF || new Set(), VF = this.visibleFolders(), n = this.sel.size + F.size, v = this.visible(), all = v.length + VF.length > 0 && v.every(x => this.sel.has(x.id)) && VF.every(f => F.has(f.id)), trash = this.view === 'trash';
    this.$('selCount').textContent = n ? n + ' selected' : 'Select notes';
    const A = this.$('selAll'); A.classList.toggle('on', all); A.querySelector('.selring').innerHTML = all ? ico('check', 15) : '';
    document.querySelectorAll('.card').forEach(c => c.classList.toggle('sel', this.sel.has(c.dataset.id)));
    document.querySelectorAll('.ftile[data-fid]').forEach(t => t.classList.toggle('sel', F.has(t.dataset.fid)));
    const bar = this.$('selActions'); if (!bar) return;
    bar.querySelectorAll('.sa').forEach(b => b.classList.toggle('dis', !n));
    const mv = this.$('selMove'); mv.querySelector('small').textContent = trash ? 'Restore' : 'Move'; mv.querySelector('.sai').innerHTML = ico(trash ? 'restore' : 'folder', 22);
    this.$('selLock').hidden = trash; this.$('selShare').hidden = trash;
    if (F.size) { this.$('selLock').classList.add('dis'); this.$('selShare').classList.add('dis'); }   // folders can be moved and deleted, not locked or shared
  },
  /* More for the selected notes */
  selMenu() {
    const L = [...this.sel].map(id => this.byId.get(id)).filter(Boolean), F = [...(this.selF || [])].map(id => this.folders.find(f => f.id === id)).filter(Boolean); if (!L.length && !F.length) return; const trash = this.view === 'trash', one = !trash && L.length === 1 && !F.length ? L[0] : null;
    UI.menu(this.$('selMore'), [
      trash || !L.length || F.length ? null : { label: L.every(n => n.pinned) ? 'Unpin' : 'Pin to the top', onClick: () => this.bulk('pin') },
      !trash && L.length === 2 && !F.length ? { label: 'Compare the two notes', onClick: () => { const [x, y] = L; this.endSelect(); Compare.notes(x, y); } } : null,
      trash || !L.length || F.length ? null : { label: L.length > 1 ? 'Duplicate notes' : 'Duplicate note', disabled: L.every(n => n.locked), onClick: () => this.bulk('dup') },
      one && !one.locked ? { label: 'Tags', value: (one.tags || []).map(t => '#' + t).join(' ') || null, onClick: async () => { this.endSelect(); await this.tagDialog(one); await this.refresh(); } } : null,
      one ? { label: 'Reminder', value: Reminders.active(one) ? Reminders.fmt(one.reminder.at) : null, onClick: () => { this.endSelect(); Reminders.dialog(one, () => this.refresh()); } } : null,
      one && !one.locked ? { label: 'Note cover', onClick: () => { this.endSelect(); Covers.dialog(one, async () => { one.modified = Date.now(); await DB.putNote(one); await this.refresh(); }); } } : null,
      one && one.locked ? { label: 'Remove the lock', onClick: () => { this.endSelect(); this.unlockNote(one); } } : null,
      F.length === 1 && !L.length ? { label: 'Rename and colour', onClick: () => { this.endSelect(); this.folderDialog(F[0]); } } : null,
      F.length === 1 && !L.length ? { label: 'New subfolder', onClick: () => { this.endSelect(); this.folderDialog(null, { parentId: F[0].id }); } } : null,
      { label: 'Details', disabled: L.length + F.length !== 1, onClick: () => F.length ? this.folderInfo(F[0]) : this.noteInfo(L[0]) }], { label: 'More for the selected items' });
  },
  folderInfo(f) {
    const live = this.notes.filter(n => !n.trashedAt && !n.template), ds = More.descendants(f.id), row = (k, v) => h('div.kv', h('span', k), h('b', String(v)));
    UI.modal('Details', [row('Folder', f.name), row('Inside', f.parentId ? More.folderPath(f.parentId) : 'Top level'), row('Notes', live.filter(n => ds.has(n.folderId)).length), row('Subfolders', ds.size - 1),
      f.created ? row('Created', new Date(f.created).toLocaleString()) : null].filter(Boolean), [{ label: 'OK', primary: true, value: true }]);
  },
  noteInfo(n) {
    const f = this.folders.find(x => x.id === n.folderId), row = (k, v) => h('div.kv', h('span', k), h('b', String(v)));
    UI.modal('Details', [row('Title', n.title || 'Untitled'), row('Folder', f ? f.name : 'Uncategorised'), (n.tags || []).length ? row('Tags', n.tags.map(t => '#' + t).join(' ')) : null,
      row('Pages', n.pageCount || 1), row('Created', new Date(n.created).toLocaleString()), row('Last changed', new Date(n.modified).toLocaleString()), n.locked ? row('Lock', 'Locked with a password') : null].filter(Boolean), [{ label: 'OK', primary: true, value: true }]);
  },
  async bulk(a) {
    const ids = [...this.sel], L = ids.map(id => this.byId.get(id)).filter(Boolean), F = [...(this.selF || [])].map(id => this.folders.find(f => f.id === id)).filter(Boolean);
    if (a === 'pin') { const on = !L.every(n => n.pinned); for (const n of L) { n.pinned = on; n.modified = Date.now(); await DB.putNote(n); } }
    else if (a === 'del' && F.length) {
      if (!await UI.confirm(F.length + (F.length === 1 ? ' folder' : ' folders') + (L.length ? ' and ' + L.length + (L.length === 1 ? ' note' : ' notes') : '') + ' will be deleted. Notes inside the folders are kept.', 'Delete', true)) return;
      for (const f of F) await this.deleteFolder(f); for (const n of L) await this.trash(n, true);
    }
    else if (a === 'del') { if (this.view === 'trash') { if (!await UI.confirm(`Delete ${L.length} note(s) forever?`, 'Delete', true)) return; for (const n of L) { await DB.deleteNote(n.id); Sync.pushDelete(n.id); } } else for (const n of L) await this.trash(n, true); }
    else if (a === 'move') { await this.moveDialog(L, F); }
    else if (a === 'restore') { for (const n of L) { n.trashedAt = null; n.modified = Date.now(); await DB.putNote(n); } UI.toast(L.length === 1 ? 'Note restored' : L.length + ' notes restored'); }
    else if (a === 'lock') { const T = L.filter(n => !n.locked && !n.shared); if (!T.length) return UI.toast('Those notes are already locked, or shared'); const pw = await this.askNewPassword(); if (!pw) return; for (const n of T) await this.lockNote(n, pw, true); UI.toast(T.length === 1 ? 'Note locked' : T.length + ' notes locked'); }
    else if (a === 'dup') { for (const n of L.filter(x => !x.locked)) await this.duplicate(n); }
    else if (a === 'export') { if (L.some(n => n.locked)) return UI.toast('Unlock notes individually to export them'); await Lazy.load('vendor/jszip.min.js'); Platform.deliver(await DB.exportAll(ids), 'Quillix-Note-selection.quillix'); }
    this.endSelect(); await this.refresh();
  },

  /* ================= note operations ================= */
  noteContext(n) {
    if (n.trashedAt) return this.trashMenu(n);
    UI.sheet(n.title || 'Untitled', [{ label: 'Open', icon: 'file', onClick: () => this.openNote(n.id) }, { label: n.pinned ? 'Unpin' : 'Pin to top', icon: 'pin', onClick: () => this.pin(n) },
      { label: 'Move to folder', icon: 'folder', onClick: () => this.moveDialog([n]).then(() => this.refresh()) }, { label: 'Tags', icon: 'tag', onClick: () => this.tagDialog(n) },
      { label: n.locked ? 'Remove lock' : 'Lock note', icon: n.locked ? 'unlock' : 'lock', onClick: () => n.locked ? this.unlockNote(n) : this.lockNote(n) },
      { label: 'Reminder', icon: 'bell', sub: Reminders.active(n) ? Reminders.fmt(n.reminder.at) : null, onClick: () => Reminders.dialog(n, () => this.refresh()) },
      { label: 'Note cover', icon: 'image', onClick: () => Covers.dialog(n, async () => { n.modified = Date.now(); await DB.putNote(n); await this.refresh(); }) },
      { label: 'Duplicate', icon: 'copy', disabled: n.locked, onClick: () => this.duplicate(n) }, { label: 'Select', icon: 'check', onClick: () => this.beginSelect(n.id) },
      { divider: true }, { label: 'Move to trash', icon: 'trash', danger: true, onClick: () => this.trash(n) }]);
  },
  trashMenu(n) { UI.sheet(n.title || 'Untitled', [{ label: 'Restore', icon: 'restore', onClick: async () => { n.trashedAt = null; n.modified = Date.now(); await DB.putNote(n); await this.refresh(); } }, { label: 'Delete forever', icon: 'trash', danger: true, onClick: async () => { if (await UI.confirm('Delete this note forever? This cannot be undone.', 'Delete', true)) { await DB.deleteNote(n.id); Sync.pushDelete(n.id); await this.refresh(); } } }]); },
  async pin(n) { n.pinned = !n.pinned; n.modified = Date.now(); await DB.putNote(n); await this.refresh(); },
  async trash(n, quiet) { n.trashedAt = Date.now(); n.modified = Date.now(); n.pinned = false; await DB.putNote(n); if (!quiet) { await this.refresh(); UI.toast('Moved to trash'); } },
  async emptyTrash() { if (!await UI.confirm('Permanently delete everything in the trash?', 'Empty trash', true)) return; for (const n of this.notes.filter(x => x.trashedAt)) { await DB.deleteNote(n.id); Sync.pushDelete(n.id); } await this.refresh(); },
  async moveDialog(L, F = []) {
    return new Promise(res => {
      const opts = [{ label: L.length ? 'Uncategorised' : 'Top level', icon: 'folder', onClick: () => go(null) }, ...this.folders.filter(f => !F.some(x => More.descendants(x.id).has(f.id))).map(f => ({ label: '\u00a0\u00a0'.repeat(f._d || 0) + f.name, icon: 'folder', onClick: () => go(f.id) })), { divider: true }, { label: 'New folder…', icon: 'plus', onClick: async () => { const f = await this.folderDialog(); if (f) { await go(f.id); if (L.length) UI.toast((L.length === 1 ? 'Moved to ' : 'Moved ' + L.length + ' notes to ') + f.name); } else res(); } }];   // the new folder gets what was being moved
      const go = async id => { for (const n of L) { n.folderId = id; n.modified = Date.now(); await DB.putNote(n); } for (const f of F) { f.parentId = id; f.modified = Date.now(); await DB.putFolder(f); } res(); };
      UI.sheet('Move to folder', opts);
    });
  },
  async tagDialog(n) {
    const v = await UI.prompt('Tags', (n.tags || []).join(', '), { message: 'Separate tags with commas.', placeholder: 'work, ideas' }); if (v == null) return;
    n.tags = [...new Set(v.split(',').map(t => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))].slice(0, 12); n.modified = Date.now();
    if (Editor.note && Editor.note.id === n.id) { Editor.touch(); }
    await DB.putNote(n); await this.refresh();
  },
  async duplicate(n) {
    const doc = await DB.getDoc(n.id), id = DB.uid(); let s = JSON.stringify(doc);
    for (const b of await DB.blobsOf(n.id)) { const nid = b.id + '-' + id.replace(/[^\w]/g, '').slice(0, 4); await DB.put('blobs', Object.assign({}, b, { id: nid, noteId: id, synced: false })); s = s.split(b.id).join(nid); }
    const out = JSON.parse(s); out.id = id;
    const meta = Object.assign({}, n, { id, title: (n.title || 'Untitled') + ' copy', created: Date.now(), modified: Date.now(), pinned: false }); delete meta.shared;
    await DB.putDoc(out); await DB.putNote(meta); await this.refresh(); UI.toast('Duplicated');
  },

  /* ----- locking ----- */
  async askNewPassword() {
    const a = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'new-password' }), b = h('input', { type: 'password', placeholder: 'Repeat password', autocomplete: 'new-password' });
    const err = h('p.err');
    return new Promise(res => UI.modal('Lock note', [h('p.muted', 'The note is encrypted on this device. If you forget the password the note cannot be recovered.'), a, b, err], [
      { label: 'Cancel', onClick: c => { c(); res(null); } },
      { label: 'Lock', primary: true, onClick: c => { if (a.value.length < 4) { err.textContent = 'Use at least 4 characters.'; return; } if (a.value !== b.value) { err.textContent = 'Passwords do not match.'; return; } c(); res(a.value); } }]).then(() => res(null)));
  },
  async lockNote(n, pw0, quiet) {
    if (n.shared) return UI.toast('Shared notes cannot be locked. Stop sharing first.');
    const pw = pw0 || await this.askNewPassword(); if (!pw) return;
    if (Editor.note && Editor.note.id === n.id) await Editor.save(true);
    const doc = await DB.getDoc(n.id), { key, lock } = await Vault.createLock(pw);
    const cipher = await Vault.encryptJSON(key, { pages: doc.pages, recordings: doc.recordings || [], textColor: doc.textColor, opts: doc.opts });
    await More.dropVersions(n.id);   // earlier copies were plaintext: never keep them once the note is locked
    await DB.reencryptBlobs(n.id, null, key);
    Object.assign(n, { locked: true, lock, preview: '', searchText: '', thumb: null, modified: Date.now() });
    await DB.putDoc({ id: n.id, v: 1, cipher }); await DB.putNote(n);
    if (Editor.note && Editor.note.id === n.id) { Editor.key = key; Editor.note.locked = true; Editor.note.lock = lock; this.$('editor').classList.add('locked'); }  // keep saving encrypted while the note stays open
    if (window.QuillixNative && QuillixNative.storeSecret) { try { QuillixNative.storeSecret(n.id, pw); } catch (e) { /* optional */ } }
    if (!quiet) { await this.refresh(); UI.toast('Note locked'); }
  },
  async askPassword(n, title) {
    const done = async k => { if (await Vault.upgradeLock(k, n.lock)) { n.modified = Date.now(); await DB.putNote(n); } return k; };
    if (window.QuillixNative && QuillixNative.getSecret) { try { const s = await Promise.resolve(QuillixNative.getSecret(n.id)); if (s) { const k = await Vault.unlock(s, n.lock); if (k) return done(k); } } catch (e) { /* fall back to password */ } }
    for (let i = 0; i < 5; i++) {
      const pw = await UI.prompt(title || 'Enter password', '', { password: true, message: i ? 'Wrong password, try again.' : (n.title || 'Locked note'), ok: 'Unlock' });
      if (pw == null) return null; const k = await Vault.unlock(pw, n.lock); if (k) return done(k);
    }
    UI.toast('Too many attempts'); return null;
  },
  async unlockNote(n) {
    const key = await this.askPassword(n, 'Remove lock'); if (!key) return;
    if (Editor.note && Editor.note.id === n.id) await Editor.save(true);
    const d = await DB.getDoc(n.id), plain = await Vault.decryptJSON(key, d.cipher);
    await More.dropVersions(n.id);   // encrypted copies cannot be read without the lock
    await DB.reencryptBlobs(n.id, key, null);
    const doc = { id: n.id, v: 1, pages: plain.pages, recordings: plain.recordings || [], textColor: plain.textColor, opts: plain.opts };
    Object.assign(n, { locked: false, modified: Date.now() }); delete n.lock; Editor.indexMeta(n, doc);
    await DB.putDoc(doc); await DB.putNote(n); await this.refresh(); UI.toast('Lock removed');
    if (Editor.note && Editor.note.id === n.id) { Editor.key = null; this.$('editor').classList.remove('locked'); Editor.touch(); }
  },

  /* ================= opening / creating ================= */
  /* what a new note starts with (Settings › Default note style); each note can change them in ⋯ › Note style */
  noteDefaults() { const P = this.prefs; return { flow: P.flow === 'pages' ? 'pages' : 'scroll', fs: +P.textPx || 20, ff: P.font || '', lh: +P.lineH || 1.6 }; },
  async newNote(o = {}) {
    const id = DB.uid(), now = Date.now(), fid = this.view.startsWith('f:') ? this.view.slice(2) : null;
    const note = { id, title: o.title || '', folderId: fid, tags: this.view.startsWith('tag:') ? [this.view.slice(4)] : [], pinned: !!o.sticky, locked: false, created: now, modified: now, trashedAt: null, preview: '', searchText: '', pageCount: 1, thumb: null };
    const doc = { id, v: 1, pages: [Editor.newPage(o.sticky ? 'blank' : (o.tpl || this.prefs.tpl), o.sticky ? 'yellow' : (o.paper || this.prefs.paper), (o.landscape != null ? o.landscape : this.prefs.land && !o.sticky) ? { w: Editor.LAND_W, h: Editor.LAND_H } : null)], recordings: [], opts: this.noteDefaults() };
    if (o.html) doc.pages[0].html = o.html;
    await DB.putNote(note); await DB.putDoc(doc); this.noteSaved(note);
    await this.show(note, doc, null, { mode: o.mode, focusText: !o.html });
    if (o.record) setTimeout(() => Editor.startRec(), 400);
  },
  async openNote(id) {
    const note = await DB.getNote(id); if (!note) return;
    let key = null, doc = await DB.getDoc(id);
    if (!doc) { UI.toast('This note has no content'); return; }
    if (note.locked) { key = await this.askPassword(note); if (!key) return; try { doc = Object.assign({ id }, await Vault.decryptJSON(key, doc.cipher)); } catch (e) { return UI.toast('Could not decrypt this note'); } }
    await this.show(note, doc, key, {});
  },
  async show(note, doc, key, opts) {
    const from = this.$('home').classList.contains('hidden') ? null : this.cardEl(note.id) || this.$('fab');
    await Motion.morph(async () => {
      this.$('home').classList.add('hidden'); history.pushState({ ed: note.id }, '');
      await Editor.open(note, doc, key, opts);
    }, { from, open: true });
    More.queueIndex(); Share.onOpen(note); document.title = (note.title || 'Note') + ' · Quillix Note';
  },
  cardEl(id) { return document.querySelector('#list > article.card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]'); },
  /* Android back button / gesture: close the top-most thing first, then leave selection, the editor and so on */
  handleBack() {
    if (ColorPicker._pop) { ColorPicker.closePopover(); return true; }
    if (Ribbon.isOpen()) { Ribbon.close(); return true; }
    if (typeof Quick !== 'undefined' && Quick.isOpen()) { Quick.close(); return true; }
    if (document.querySelector('.modal-back:not(.out)')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; }
    const sh = [...document.querySelectorAll('.sheet-back:not(.out)')].pop(); if (sh) { sh._close ? sh._close() : sh.remove(); return true; }
    if (UI.pageBack()) return true;
    const pal = document.getElementById('palette'); if (pal) { pal.remove(); return true; }
    if (Editor.note) {
      if (Editor.selImg) { Editor.hideImgBar(); return true; }
      if (Editor.reading) { Editor.setReading(false); return true; }
      if (Editor.$ed.classList.contains('focus')) { More.focus(false); return true; }
      this.back(); return true;
    }
    if (document.body.classList.contains('side-open')) { document.body.classList.remove('side-open'); return true; }
    if (this.selecting) { this.endSelect(); return true; }
    if (this.q) { this.q = ''; this.$('q').value = ''; this.renderList(); return true; }
    if (this.view.startsWith('f:')) { this.upLevel(); return true; }
    if (this.view === 'folders') { this.go('all'); return true; }
    return false;
  },
  back() { if (history.state && history.state.ed) history.back(); else this.closeEditor(); },
  async closeEditor() {
    if (!Editor.note) return;
    const n = Editor.note, empty = this.editorEmpty();
    await Motion.morph(async () => {
      await Editor.close();
      if (empty) { await DB.deleteNote(n.id); this.notes = this.notes.filter(x => x.id !== n.id); }
      else if (!n.locked) More.indexLater(n.id);
      this.$('home').classList.remove('hidden'); document.title = 'Quillix Note';
      await this.refresh();
    }, { from: () => empty ? null : this.cardEl(n.id), open: false });
    if (!empty) More.refreshThumbs();   // a note left open through a theme change catches up its picture (does nothing otherwise)
    if (Sync.configured() && Sync.signedIn() && Date.now() - ((Sync.info() || {}).lastSync || 0) > 60000) this.sync(true);
  },
  editorEmpty() { const d = Editor.doc; return !!d && !Editor.$title.value.trim() && !Editor.hasText() && !Editor.hasInk() && d.pages.length === 1 && !d.pages[0].bg && !d.recordings.length; },

  fabMenu() {
    UI.sheet('Create', [
      { label: 'Text note', icon: 'type', onClick: () => this.newNote({ mode: 'text' }) }, { label: 'Handwritten note', icon: 'pen', onClick: () => this.newNote({ mode: 'draw' }) }, { label: 'Landscape note', icon: 'grid', sub: 'Wide page for sketches, tables and tablets', onClick: () => this.newNote({ mode: 'draw', landscape: true }) },
      { label: 'Today\'s note', icon: 'bookmark', sub: 'One note per day, opens the same one all day', onClick: () => More.dailyNote() },
      { label: 'Voice note', icon: 'mic', onClick: () => this.newNote({ mode: 'text', record: true }) }, { label: 'From template…', icon: 'grid', onClick: () => this.templateNew() }, { label: 'Sticky memo', icon: 'pin', sub: 'Quick yellow note, pinned to the top', onClick: () => this.newNote({ mode: 'text', sticky: true }) },
      { divider: true }, { label: 'Import PDF or image', icon: 'upload', onClick: async () => this.importFiles(await UI.pickFile('application/pdf,image/*', true)) },
      { label: 'Restore from backup', icon: 'cloud', onClick: async () => this.importFiles(await UI.pickFile('.quillix,.inkpad,application/zip', false)) }]);
  },
  async templateNew() {
    let tpl = 'lined', paper = this.prefs.paper;
    const grid = h('div'), papers = h('div.paper-lbls'), refresh = () => {
      grid.textContent = ''; papers.textContent = '';
      grid.append(Templates.picker(tpl, paper, id => { tpl = id; }, 92));
      papers.append(...ColorPicker.paperOptions(paper, k => { paper = k; refresh(); }));
    }; refresh();
    const mine = h('div'), drawMine = () => { mine.textContent = ''; const L = More.templates(); if (!L.length) return;
      mine.append(h('div.lbl', 'My templates'));
      const g = h('div.tpl-grid'); for (const t of L) g.append(h('button.tpl', { onclick: () => { document.querySelector('.modal-back') && document.querySelector('.modal-back').remove(); More.useTemplate(t); }, oncontextmenu: e => { e.preventDefault(); More.templateMenu(t, drawMine); } },
        t.thumb ? h('img', { src: t.thumb, width: 90, height: 120, style: { objectFit: 'cover' }, alt: '' }) : h('div', { style: { width: '90px', height: '120px' } }), h('span', t.title || 'Template'), h('small.tplx', { title: 'Rename or delete', onclick: e => { e.stopPropagation(); More.templateMenu(t, drawMine); } }, '⋯'))); mine.append(g); }; drawMine();
    const ok = await UI.modal('New from template', [mine, h('div.lbl', 'Built-in'), grid, h('div.lbl', 'Paper colour'), papers], [{ label: 'Cancel', value: false }, { label: 'Create', primary: true, value: true }]);
    if (ok) this.newNote({ tpl, paper, mode: 'text' });
  },

  /* handwriting to text and handwriting search: which languages are read. On the phone each one's reader is downloaded
     once (about 20 MB); on Windows each needs Windows' own handwriting for that language. */
  async inkLangsDialog(back) {
    back = back || null;
    const on = HW.langs(), st = await HW.ready(), win = HW.onWindows();
    const status = l => !st ? (l === 'en' ? 'Read offline' : 'Read by the Android and Windows apps') : st[l] ? (win ? 'Ready on this PC' : 'Ready on this phone, works offline') : (win ? 'Needs Windows handwriting for this language' : 'Downloads once when first used (about 20 MB)');
    UI.sheet('Handwriting languages', [{ note: 'Search reads every language that is on. Handwriting to text starts with the first one, and you can switch while converting.' }].concat(HW.LANGS.map(([l, name]) => ({ label: name, sub: status(l), toggle: on.includes(l), onToggle: async v => {
      let next = v ? HW.langs().concat(l) : HW.langs().filter(x => x !== l);
      if (!next.length) { UI.toast('Keep at least one language'); document.querySelectorAll('.sheet-back').forEach(e => e.remove()); return this.inkLangsDialog(back); }
      next = HW.LANGS.map(x => x[0]).filter(x => next.includes(x));
      this.prefs.inkLangs = next; this.savePrefs();
      if (v && st && !st[l]) {
        if (win) UI.toast(HW.why(new Error('missing'), l), 9000);
        else if (QuillixNative.inkDownload) { UI.toast('Getting the ' + name + ' handwriting reader (about 20 MB, only once)…', 30000); QuillixNative.inkDownload(l).then(() => UI.toast(name + ' handwriting is ready'), e => UI.toast(HW.why(e, l), 7000)); }
      }
      if (Editor.note) More.queueIndex();
      More.upgradeIndex(3000);
    } }))), { back });
  },

  /* ================= import ================= */
  async importFiles(files) {
    files = (files || []).filter(Boolean); if (!files.length) return;
    const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)), imgs = files.filter(f => f.type.startsWith('image/')), bk = files.filter(f => /\.(quillix|inkpad)$/i.test(f.name));
    try {
      for (const f of bk) { await Lazy.load('vendor/jszip.min.js'); const c = await DB.importAll(f); UI.toast(`Restored ${c} note(s)`); await this.refresh(); }
      for (const f of pdfs) await this.importAsNote(f.name.replace(/\.pdf$/i, ''), id => Importer.pdf(f, id, null, m => UI.toast(m, 60000)));
      if (imgs.length) await this.importAsNote(imgs.length === 1 ? imgs[0].name.replace(/\.\w+$/, '') : 'Imported images', async id => { const out = []; for (const f of imgs) out.push(await Importer.image(f, id, null)); return out; });
    } catch (e) { console.error(e); UI.toast('Import failed: ' + (e.message || e), 6000); }
  },
  async importAsNote(title, makePages) {
    const id = DB.uid(), now = Date.now(); UI.toast('Importing…', 60000);
    const pages = await makePages(id);
    const note = { id, title, folderId: this.view.startsWith('f:') ? this.view.slice(2) : null, tags: [], pinned: false, locked: false, created: now, modified: now, trashedAt: null, preview: '', searchText: (title + ' ' + pages.map(p => p.srcText || '').join(' ')).toLowerCase().slice(0, 60000), pageCount: pages.length, thumb: null };
    await DB.putNote(note); await DB.putDoc({ id, v: 1, pages, recordings: [] }); this.noteSaved(note);
    UI.toast('Imported ' + pages.length + ' page(s). Pen tools are ready to annotate.');
    await this.show(note, { id, v: 1, pages, recordings: [] }, null, { mode: 'draw' });
  },
  async appendFiles(files) {
    const n = Editor.note; if (!n) return; const pages = [];
    for (const f of files) { if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) pages.push(...await Importer.pdf(f, n.id, Editor.key, m => UI.toast(m, 60000))); else if (f.type.startsWith('image/')) pages.push(await Importer.image(f, n.id, Editor.key)); }
    if (pages.length) { await Editor.appendPages(pages); UI.toast('Added ' + pages.length + ' page(s)'); }
  },

  /* ================= editor menus ================= */
  /* ================= the note's ⋯ menu: a short drop-down like Samsung Notes', with sub-lists for Share and More ================= */
  noteMenu() {
    const n = Editor.note; if (!n) return;
    const P = this.prefs, folder = (this.folders.find(f => f.id === n.folderId) || {}).name || 'Uncategorised', tags = (n.tags || []).map(t => '#' + t).join(' ');
    const share = [
      { label: 'Share with people…', value: n.shared ? (n.shared.role === 'owner' ? 'Shared by you' : 'Shared by ' + n.shared.ownerEmail) : 'Edit together, live', onClick: () => Share.dialog(n) },
      { label: 'Export a copy…', value: 'PDF, picture, Word, PowerPoint, Markdown', onClick: () => this.exportMenu() },
      { label: 'Save as template', onClick: () => More.saveTemplateDialog(true) }];
    const more = [
      { label: 'Outline', value: 'Jump between headings', onClick: () => More.outline() },
      { label: 'Compare with…', value: 'Another note, or text you paste', onClick: () => Compare.withNote(n) },
      { label: More.reading ? 'Stop reading aloud' : 'Read aloud', onClick: () => More.readAloud() },
      { label: 'Version history', value: 'Go back to an earlier copy', disabled: !!n.template, onClick: () => More.versionsDialog() },
      { label: 'Linked from…', value: 'Notes that link to this one', onClick: () => More.backlinks(n) },
      { label: 'Add PDF or images as pages', onClick: async () => this.appendFiles(await UI.pickFile('application/pdf,image/*', true)) },
      { label: 'Writing shortcuts', onClick: () => More.shortcutsGuide() },
      { label: 'Note details', value: 'Pages, words, created and changed', onClick: () => this.details() }];
    UI.menu(document.getElementById('edMore'), [
      { label: 'Find and replace', onClick: () => Find.open(false) },
      { label: 'All pages', onClick: () => Editor.pagesOverview() },
      { label: 'Note style', onClick: () => this.noteStyle(true) },
      { sep: true },
      { label: 'Full screen', onClick: () => More.focus(true) },
      { label: 'Move to folder', value: folder, onClick: async () => { await this.moveDialog([n]); Editor.touch(); } },
      { label: 'Tags', value: tags || null, onClick: () => this.tagDialog(n) },
      { label: 'Reminder', value: Reminders.active(n) ? Reminders.fmt(n.reminder.at) : null, onClick: () => Reminders.dialog(n) },
      { label: 'Share and export', sub: share },
      { label: 'AI assist', onClick: () => Assist.menu() },
      { label: 'Recordings', onClick: () => Editor.recordingsMenu() },
      { label: 'More', sub: more },
      { sep: true },
      { label: 'S Pen only', toggle: !!Editor.penOnly, onToggle: on => this.setPenOnly(on) },
      { label: 'Solve equations', toggle: P.autoMath !== false, onToggle: on => { P.autoMath = on; Editor.autoMath = on; this.savePrefs(); } },
      { sep: true },
      { icons: [
        { icon: 'pin', label: n.pinned ? 'Unpin' : 'Pin to the top', short: n.pinned ? 'Pinned' : 'Pin', on: !!n.pinned, onClick: () => { n.pinned = !n.pinned; Editor.touch(); UI.toast(n.pinned ? 'Pinned to the top' : 'Unpinned'); } },
        { icon: 'lock', label: n.locked ? 'Remove the lock' : 'Lock with a password', short: n.locked ? 'Locked' : 'Lock', on: !!n.locked, onClick: () => n.locked ? this.unlockNote(n) : this.lockNote(n) },
        { icon: 'print', label: 'Print', short: 'Print', onClick: async () => { await Editor.save(true); Printer.print(n, Editor.doc, Editor.key); } },
        { icon: 'trash', label: 'Move to trash', short: 'Delete', danger: true, onClick: async () => { if (!await UI.confirm('Move this note to the trash?', 'Move to trash', true)) return; n.trashedAt = Date.now(); n.pinned = false; await Editor.save(true); n.trashedAt = Date.now(); await DB.putNote(n); this.back(); } }] }], { label: 'Note menu' });
  },
  defaultsFromNote() {
    const D = Editor.doc, P = this.prefs, cur = D.pages[Editor.curIndex()] || D.pages[0];
    Object.assign(P, { flow: Editor.opt('flow'), textPx: Editor.opt('fs'), font: Editor.opt('ff'), lineH: Editor.opt('lh'), tpl: cur.tpl, paper: cur.paper, land: Editor.pw(cur) > Editor.PAGE_W });
    if (D.textColor) this.setDefaultColor(D.textColor); else this.savePrefs();
    UI.toast('New notes will start like this one');
  },
  pageMenu() {
    if (!Editor.note) return;
    const inTable = !!Editor.closest('td,th');
    UI.sheet('Page', [{ label: 'Add page after this one', icon: 'plus', onClick: () => Editor.addPage() }, { label: 'Page style', icon: 'grid', onClick: () => Editor.templatePicker() }, { label: 'Save page as template', icon: 'copy', onClick: () => More.saveTemplateDialog(false) }, { label: 'All pages', icon: 'layers', onClick: () => Editor.pagesOverview() },
      { label: 'Delete this page', icon: 'trash', danger: true, onClick: async () => { const p = Editor.doc.pages[Editor.curIndex()]; if (await UI.confirm('Delete page ' + (Editor.curIndex() + 1) + '?', 'Delete', true)) Editor.deletePage(p.id); } },
      inTable ? { divider: true } : null,
      inTable ? { label: 'Table: insert row below', icon: 'table', onClick: () => Editor.tableOp('rowBelow') } : null, inTable ? { label: 'Table: insert row above', icon: 'table', onClick: () => Editor.tableOp('rowAbove') } : null,
      inTable ? { label: 'Table: insert column right', icon: 'table', onClick: () => Editor.tableOp('colRight') } : null, inTable ? { label: 'Table: insert column left', icon: 'table', onClick: () => Editor.tableOp('colLeft') } : null,
      inTable ? { label: 'Table: delete row', icon: 'table', onClick: () => Editor.tableOp('delRow') } : null, inTable ? { label: 'Table: delete column', icon: 'table', onClick: () => Editor.tableOp('delCol') } : null, inTable ? { label: 'Table: delete table', icon: 'table', danger: true, onClick: () => Editor.tableOp('delTable') } : null]);
  },
  findInNote() { Find.open(false); },
  details() {
    const n = Editor.note, text = Editor.plainText(), words = (text.match(/\S+/g) || []).length, strokes = Editor.doc.pages.reduce((a, p) => a + p.strokes.length, 0);
    const row = (k, v) => h('div.kv', h('span', k), h('b', String(v)));
    UI.modal('Note details', [row('Pages', Editor.doc.pages.length), row('Words', words), row('Characters', text.replace(/\s/g, '').length), row('Pen strokes', strokes), row('Recordings', Editor.doc.recordings.length), row('Created', new Date(n.created).toLocaleString()), row('Modified', new Date(n.modified).toLocaleString())], [{ label: 'Close', primary: true, value: true }]);
  },
  exportMenu() {
    const n = Editor.note; if (!n) return;
    const go = async fmt => { try { await Editor.save(true); await Exporter.run(n, Editor.doc, Editor.key, fmt); } catch (e) { console.error(e); UI.toast('Export failed: ' + (e.message || e), 6000); } };
    UI.sheet('Export / share', [{ label: 'PDF', icon: 'file', sub: 'Pages as images, text is searchable', onClick: () => go('pdf') }, { label: 'Image (PNG)', icon: 'image', sub: 'One image per page', onClick: () => go('png') },
      { label: 'Word (.docx)', icon: 'file', sub: 'Typed text plus handwriting images', onClick: () => go('docx') }, { label: 'PowerPoint (.pptx)', icon: 'file', sub: 'Each page as a slide, text kept in speaker notes', onClick: () => go('pptx') }, { label: 'Plain text', icon: 'type', onClick: () => go('txt') }, { label: 'Markdown', icon: 'type', onClick: () => go('md') }, { label: 'Web page (.html)', icon: 'link', onClick: () => go('html') },
      { divider: true }, { label: 'Quillix Note file (.quillix)', icon: 'cloud', sub: 'Full-fidelity copy you can import again', disabled: !!n.locked && false, onClick: () => go('quillix') }]);
  },

  async defaultPaperDialog() {
    let paper = this.prefs.paper || 'default'; const row = h('div.paper-lbls'), draw = () => { row.textContent = ''; row.append(...ColorPicker.paperOptions(paper, k => { paper = k; draw(); })); }; draw();
    const ok = await UI.modal('Default page colour', [h('p.muted', 'Used for new notes. "Default" follows the theme: a white page in light mode and a dark page with light text in dark mode.'), row], [{ label: 'Cancel', value: false }, { label: 'Save', primary: true, value: true }]);
    if (ok) { this.prefs.paper = paper; this.savePrefs(); UI.toast('New notes: ' + (Templates.PAPER_NAMES[paper] || paper)); }
  },
  /* ================= settings & sync ================= */
  /* ================= Settings: one page of grouped cards (like Samsung Notes), with a few deeper pages =================
     Default note style (Settings) and a note's own Note style (⋯) are the same page with Page and Template tabs. */
  settings() { return UI.page(() => this.settingsPage()); },
  THEMES: [['system', 'Same as the device'], ['light', 'Light'], ['dark', 'Dark']],
  async settingsPage() {
    const P = this.prefs, info = Sync.info(), signed = Sync.signedIn(), ai = await AI.cfg().catch(() => null), aiOn = !!(ai && AI.ready(ai));
    const theme = (this.THEMES.find(t => t[0] === P.theme) || this.THEMES[0])[1];
    return { title: 'Settings', body: [
      { head: 'Sync' },
      { card: [
        { label: 'Cloud sync', value: signed ? 'Signed in as ' + ((info && info.email) || 'your Google account') : info && info.expired ? 'Paused · sign in again' : 'Off', sub: signed ? null : info && info.expired ? 'This device\'s sign-in expired. Your notes here are kept' : 'Only needed to use your notes on more than one device', more: true, onClick: () => this.syncSettings() },
        { label: 'Auto sync', toggle: P.autoSync !== false, sub: on => on ? (signed ? 'Syncs a few seconds after you stop writing' : 'Starts when you sign in') : 'Only when you tap Sync now', onToggle: on => { P.autoSync = on; this.savePrefs(); AutoSync.soon(500); } }] },
      { head: 'General' },
      { card: [
        { label: 'Default note style', value: this.styleSummary(), more: true, onClick: () => this.noteStyle(false) },
        { label: 'Handwriting', value: HW.langs().map(l => HW.langName(l)).join(', ') + (P.inkIndex !== false ? ' · search on' : ' · search off'), more: true, onClick: () => UI.page(() => this.handwritingPage()) },
        { label: 'Theme', value: theme, more: true, onClick: () => UI.page(() => this.themePage()) },
        { label: 'Backup and restore', value: AutoBackup.status(), more: true, onClick: () => UI.page(() => this.backupPage()) }] },
      { card: [{ label: 'Advanced', sub: 'Toolbars, typing shortcuts, S Pen only', more: true, onClick: () => UI.page(() => this.advancedPage()) }] },
      { head: 'AI assist' },
      { card: [{ label: 'AI assist', value: aiOn ? 'On, with your own key' : 'Off until you add your own key', sub: 'Summarise, format, translate and live transcript', more: true, onClick: () => AI.settings() }] },
      { head: 'Privacy' },
      { card: [{ label: 'Privacy policy', link: true, onClick: () => Updates.open(About.PRIVACY) }] },
      { card: [
        { label: 'About Quillix Note', value: 'Version ' + AppInfo.version + (Updates.available ? ' · update available' : ''), more: true, onClick: () => About.show() },
        { label: 'Contact us', value: About.MAIL, link: true, onClick: () => Updates.open('mailto:' + About.MAIL) }] }] };
  },
  THEME_ART: {
    system: '<svg width="30" height="22" viewBox="0 0 30 22"><rect x=".75" y=".75" width="28.5" height="20.5" rx="4" fill="#f6f5f8" stroke="#8a8796" stroke-width="1.5"/><path d="M29.25 .75v20.5H11L19 .75z" fill="#17181b"/><rect x="4" y="5" width="9" height="2.4" rx="1.2" fill="#b8b4c4"/><rect x="18" y="13" width="8" height="2.4" rx="1.2" fill="#5d5a66"/></svg>',
    light: '<svg width="30" height="22" viewBox="0 0 30 22"><rect x=".75" y=".75" width="28.5" height="20.5" rx="4" fill="#f6f5f8" stroke="#8a8796" stroke-width="1.5"/><rect x="4" y="5" width="14" height="2.4" rx="1.2" fill="#b8b4c4"/><rect x="4" y="10" width="20" height="2.4" rx="1.2" fill="#d4d1dc"/><rect x="4" y="15" width="11" height="2.4" rx="1.2" fill="#d4d1dc"/></svg>',
    dark: '<svg width="30" height="22" viewBox="0 0 30 22"><rect x=".75" y=".75" width="28.5" height="20.5" rx="4" fill="#17181b" stroke="#8a8796" stroke-width="1.5"/><rect x="4" y="5" width="14" height="2.4" rx="1.2" fill="#6d6a78"/><rect x="4" y="10" width="20" height="2.4" rx="1.2" fill="#3a3a42"/><rect x="4" y="15" width="11" height="2.4" rx="1.2" fill="#3a3a42"/></svg>' },
  themePage() {
    const P = this.prefs;
    return { title: 'Theme', body: [
      { card: this.THEMES.map(([t, l]) => ({ label: l, sub: t === 'system' ? 'Light or dark, following your phone or PC' : null, radio: P.theme === t, side: this.THEME_ART[t], onClick: () => { P.theme = t; this.savePrefs(); this.applyTheme(); UI.pageRefresh(); } })) },
      { note: 'Page colours in dark mode are in Default note style › Colour.' }] };
  },
  styleSummary() { const P = this.prefs; return this.flowName(P.flow) + ' · ' + this.tplName(P.tpl || 'blank') + ' · ' + (P.land ? 'Landscape' : 'Portrait'); },
  async handwritingPage() {
    const P = this.prefs, ai = await AI.cfg().catch(() => null), aiOn = !!(ai && AI.ready(ai));
    return { title: 'Handwriting', body: [
      { card: [{ label: 'Handwriting languages', value: HW.langs().map(l => HW.langName(l)).join(', '), sub: 'Handwriting to text and search read these', more: true, onClick: () => this.inkLangsDialog() }] },
      { card: [
        { label: 'Handwriting search', toggle: P.inkIndex !== false, sub: 'Reads your handwriting on this device so search can find it', onToggle: on => { P.inkIndex = on; this.savePrefs(); if (on) { More.upgradeIndex(2000); if (Editor.note) More.queueIndex(); } } },
        { label: 'Read all notes now', sub: 'Reads the handwriting in every unlocked note (can take a while)', onClick: async () => { const n = await More.indexAll((d, t) => UI.toast('Reading handwriting ' + d + ' / ' + t, 60000)); UI.toast('Read ' + n + ' note(s)'); await this.refresh(); } }] },
      { card: [{ label: 'Use AI for handwriting to text', value: !aiOn ? 'Off · needs AI assist with your own key' : ai.inkAI !== false ? 'On' : 'Off', sub: 'More accurate than reading on the device; the handwriting image goes to your AI service. Set in AI assist.', more: true, onClick: () => AI.settings() }] }] };
  },
  async backupPage() {
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate().catch(() => null) : null;
    return { title: 'Backup and restore', body: [
      { card: [{ label: 'Automatic backup', value: AutoBackup.status(), more: true, onClick: () => AutoBackup.settings() }] },
      { card: [
        { label: 'Back up everything now', value: est ? (est.usage / 1048576).toFixed(1) + ' MB on this device' : null, sub: 'Saves one file with all your notes, folders and settings', onClick: async () => { await Lazy.load('vendor/jszip.min.js'); Platform.deliver(await DB.exportAll(), 'Quillix-Note-backup-' + new Date().toISOString().slice(0, 10) + '.quillix'); } },
        { label: 'Restore from backup', sub: 'Adds the notes from a backup file', onClick: async () => this.importFiles(await UI.pickFile('.quillix,.inkpad,application/zip', false)) }] },
      { card: [{ label: 'Export all notes as Markdown', sub: 'A .zip of text files in your folders, for other apps (not a backup)', onClick: () => More.exportMarkdown() }] }] };
  },
  advancedPage() {
    const P = this.prefs;
    return { title: 'Advanced', body: [
      { head: 'Toolbars' },
      { card: [
        { label: 'Customise pen toolbar', sub: 'Choose and reorder the handwriting tools', more: true, onClick: () => Editor.customizeBar('draw') },
        { label: 'Customise text toolbar', sub: 'Choose and reorder the typing tools', more: true, onClick: () => Editor.customizeBar('txt') },
        { label: 'Quick tools', sub: 'The floating bubble in a note: choose its tools, or hide it', more: true, onClick: () => Quick.customize() }] },
      { head: 'Typing' },
      { card: [
        { label: 'Slash menu', toggle: P.slashMenu !== false, sub: 'Type / at the start of a line for headings, lists, tables…', onToggle: on => { P.slashMenu = on; this.savePrefs(); } },
        { label: 'Markdown shortcuts', toggle: P.mdShortcuts !== false, sub: '"# ", "- ", "1. ", "[] ", "> " turn into blocks as you type', onToggle: on => { P.mdShortcuts = on; this.savePrefs(); } },
        { label: 'Solve equations ending with =', toggle: P.autoMath !== false, sub: 'Typing 12*3= adds the answer', onToggle: on => { P.autoMath = on; Editor.autoMath = on; this.savePrefs(); } },
        { label: 'How the shortcuts work', more: true, onClick: () => More.shortcutsGuide() }] },
      { head: 'Pen' },
      { card: [{ label: 'S Pen only', toggle: !!Editor.penOnly, sub: 'Only the pen writes; fingers scroll and zoom', onToggle: on => this.setPenOnly(on) }] }] };
  },
  setPenOnly(on) { Editor.penOnly = !!on; Editor.savePrefs(); if (Editor.syncDrawUI) Editor.syncDrawUI(); },
  setScrollDir(on) {
    if (Editor.doc) More.setHMode(on); else { Editor.hMode = !!on; Editor.savePrefs(); Editor.$pages.classList.toggle('hmode', !!on); }
    UI.pageRefresh();
  },
  /* page layout, text size, font and spacing: the same choices for new notes and for one note */
  FLOWS: [['scroll', 'One long page', 'The page grows as you write. Add a page whenever you want one.'], ['pages', 'Separate pages', 'Pages keep their size: text moves on to a new page when one is full, and pages added that way go away when empty.']],
  FLOW_ART: {
    scroll: '<svg width="60" height="88" viewBox="0 0 60 88" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="48" height="84" rx="7"/><path d="M15 14h30M15 22h24M15 30h30M15 38h26M15 46h18" stroke-width="1.8" opacity=".75"/><path d="M30 60v15M24 69l6 6 6-6"/></svg>',
    pages: '<svg width="60" height="88" viewBox="0 0 60 88" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="48" height="52" rx="7"/><rect x="6" y="60" width="48" height="26" rx="7"/><path d="M15 14h30M15 22h24M15 30h30M15 38h26M15 46h30M15 70h28M15 78h16" stroke-width="1.8" opacity=".75"/></svg>' },
  SIDE_ART: {
    portrait: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="6.5" y="3" width="11" height="18" rx="2"/></svg>',
    landscape: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="6.5" width="18" height="11" rx="2"/></svg>',
    vertical: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7.5" y="5.5" width="9" height="13" rx="1.5"/><path d="M9.5 2.5h5M9.5 21.5h5"/></svg>',
    sideways: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7.5" y="5.5" width="9" height="13" rx="1.5"/><path d="M3.5 9v6M20.5 9v6"/></svg>' },
  SIZES: [14, 16, 18, 20, 22, 24, 26, 28, 32],
  SPACING: [[1.2, 'Compact'], [1.6, 'Normal'], [2, 'Relaxed'], [2.4, 'Wide'], [3.2, 'Double']],
  flowName(v) { return (this.FLOWS.find(f => f[0] === v) || this.FLOWS[0])[1]; },
  fontName(ff) { if (!ff) return 'Quillix default'; const f = Editor.FONTS.find(x => x[0] === ff); return f ? f[1] : ff; },
  spacingName(v) { const f = this.SPACING.find(x => Math.abs(x[0] - v) < 0.01); return f ? f[1] : String(v); },
  tplName(id) { const t = Templates.list.find(x => x.id === id); return t ? t.name : id; },
  paperName(k) { return Templates.PAPER_NAMES[k] || k; },
  pickFrom(title, rows, cur, set, back) {
    UI.sheet(title, rows.map(([v, label, sub]) => ({ label, sub, checked: v === cur || (typeof v === 'number' && Math.abs(v - cur) < 0.01), onClick: () => { set(v); if (back) back(); } })), back ? { back } : {});
  },
  pickFlow(cur, set, back) { this.pickFrom('Page layout', this.FLOWS, cur, set, back); },
  pickSize(cur, set, back) { this.pickFrom('Text size', this.SIZES.map(px => [px, h('span', { style: { fontSize: px + 'px', lineHeight: 1.25 } }, px + ' px'), px === 20 ? 'Standard' : null]), cur, set, back); },
  pickFont(cur, set, back) { const dflt = '-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif'; this.pickFrom('Font', [['', 'Quillix default']].concat(Editor.FONTS.map(([v, l]) => [v, l])).map(([v, l]) => [v, h('span', { style: { fontFamily: v || dflt, fontSize: '17px' } }, l), h('span', { style: { fontFamily: v || dflt } }, 'Write it, type it, find it again.')]), cur, set, back); },
  pickSpacing(cur, set, back) { this.pickFrom('Line spacing', this.SPACING.map(([v, l]) => [v, l, h('span.lhs', { style: { lineHeight: String(v) } }, 'First line of text', h('br'), 'Second line of text')]), cur, set, back); },
  /* a live preview: the top of the page with sample text in the chosen font, size, spacing and colour, and the whole page */
  stylePreview(v) {
    const t = Templates.list.find(x => x.id === v.tpl) || {}, pad = t.pad || [40, 28], PW = v.land ? 848 : 600, PH = v.land ? 600 : 848, s = .6, r = 2, page = { tpl: v.tpl, paper: v.paper };
    const c = document.createElement('canvas'), q = 1100 / PW; c.width = 1100; c.height = Math.round(PH * q);
    Templates.draw(c.getContext('2d'), page, PW, PH, q, true, 1.5);
    /* the whole width of the page fits the preview; text sizes follow its width (container units), so wrapping is true to life */
    const u = x => 'calc(' + (x / PW * 100).toFixed(3) + 'cqw)';
    const txt = h('div.npv-txt', { style: { top: u(pad[0]), left: u(pad[1]), width: u(PW - pad[1] - 28), fontFamily: v.ff || '-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif', fontSize: u(v.fs), lineHeight: String(v.lh), color: Templates.inkColor(page, v.color) } },
      'Write it, type it, find it again. This is how new writing looks with these settings.');
    const mini = Templates.thumb(v.tpl, v.paper, v.land ? 70 : 46, v.land); mini.style.width = (v.land ? 70 : 46) + 'px';
    return h('div.pg-card.npv', { 'aria-label': 'Preview' }, h('div.npv-crop', c, txt), h('div.npv-side', mini, h('small', v.land ? 'Landscape' : 'Portrait')));
  },
  noteStyle(forNote) { if (forNote && !Editor.doc) return; return UI.page(st => this.stylePage(st, !!forNote)); },
  stylePage(st, note) {
    const P = this.prefs, D = Editor.doc, n = Editor.note;
    if (note && (!D || !n)) { setTimeout(() => UI.pageBack()); return null; }
    const cur = note ? (D.pages[Editor.curIndex()] || D.pages[0]) : null, ids = note ? D.pages.map(p => p.id) : null, R = () => UI.pageRefresh(), save = () => this.savePrefs();
    const v = note ? { flow: Editor.opt('flow'), land: Editor.pw(cur) > Editor.PAGE_W, tpl: cur.tpl, paper: cur.paper, fs: Editor.opt('fs'), ff: Editor.opt('ff'), lh: Editor.opt('lh'), color: D.textColor || null }
      : { flow: P.flow === 'pages' ? 'pages' : 'scroll', land: !!P.land, tpl: P.tpl || 'blank', paper: P.paper || 'default', fs: +P.textPx || 20, ff: P.font || '', lh: +P.lineH || 1.6, color: P.textColor || null };
    const opt = (k, pk) => x => { if (note) Editor.setNoteOpt(k, x); else { P[pk] = x; save(); } R(); };
    const setTpl = async (tpl, paper) => { if (note) await Editor.applyTemplate(ids, tpl, paper); else { if (tpl) P.tpl = tpl; if (paper) P.paper = paper; save(); } R(); };
    const setLand = async x => { if (note) await Editor.setOrientation(ids, x); else { P.land = x; save(); } R(); };
    const tabs = [{ label: 'Page', icon: 'file' }, { label: 'Template', icon: 'grid' }], title = note ? 'Note style' : 'Default note style';
    if (st.tab === 1) {
      return { title, tabs, body: [
        note ? { head: 'Cover' } : null,
        note ? { card: [{ label: n.cover ? 'Change the cover' : 'Add a cover', sub: 'Shows on this note in your notes list', more: true, onClick: () => Covers.dialog(n, () => { Editor.touch(); UI.toast('Cover updated'); R(); }) }] } : null,
        note ? { head: 'Page style' } : null,
        { el: h('div.pg-card', Templates.picker(v.tpl, v.paper, id => setTpl(id, null))) },
        { note: note ? 'A page style chosen here changes every page of this note. To change one page, use the page button at the top of the note.' : 'New notes start with this page style.' }] };
    }
    const flowPick = h('div.pg-card.flowpick', { role: 'radiogroup', 'aria-label': 'Pages' }, this.FLOWS.map(([k, name]) => h('button.flowopt' + (k === v.flow ? '.on' : ''), {
      type: 'button', role: 'radio', 'aria-checked': String(k === v.flow), onclick: () => { if (k !== v.flow) opt('flow', 'flow')(k); } }, h('span.flowart', { html: this.FLOW_ART[k] }), h('span.flowname', name), h('span.rb'))));
    const preview = this.stylePreview(v);
    const colorName = v.color ? [h('span.pdot', { style: { background: v.color } }), v.color.toUpperCase()] : note ? 'Same as the default' : 'Dark grey (standard)';
    return { title, tabs, body: [
      { el: preview },
      { head: 'Pages' }, { el: flowPick }, { note: (this.FLOWS.find(f => f[0] === v.flow) || this.FLOWS[0])[2] },
      { head: 'Layout' },
      { card: [
        { label: 'Portrait', radio: !v.land, side: this.SIDE_ART.portrait, onClick: () => { if (v.land) setLand(false); } },
        { label: 'Landscape', radio: v.land, side: this.SIDE_ART.landscape, onClick: () => { if (!v.land) setLand(true); } }] },
      { head: 'Scroll direction' },
      { card: [
        { label: 'Vertical', radio: !Editor.hMode, side: this.SIDE_ART.vertical, onClick: () => this.setScrollDir(false) },
        { label: 'Sideways', radio: !!Editor.hMode, side: this.SIDE_ART.sideways, onClick: () => this.setScrollDir(true) }] },
      { note: 'Scroll direction is the same for every note.' },
      { head: 'Colour' },
      { card: [
        { label: 'Adjust page colours in dark mode', toggle: !!P.adjustDark, sub: on => on ? 'Light pages turn dark in the dark theme (every note)' : 'Pages keep their own colour (every note)', onToggle: on => { P.adjustDark = on; Templates.adjustDark = on; save(); this.applyTheme(); } },
        { el: h('div.paper-lbls', ColorPicker.paperOptions(v.paper, k => setTpl(null, k))) }] },
      { head: 'Text' },
      { card: [
        { label: 'Text size', value: v.fs + ' px', more: true, onClick: () => this.pickSize(v.fs, opt('fs', 'textPx')) },
        { label: 'Font', value: this.fontName(v.ff), more: true, onClick: () => this.pickFont(v.ff, opt('ff', 'font')) },
        { label: 'Line spacing', value: this.spacingName(v.lh), more: true, onClick: () => this.pickSpacing(v.lh, opt('lh', 'lineH')) },
        { label: 'Text colour', value: colorName, more: true, onClick: () => note ? Editor.textColorDialog() : this.defaultColorDialog() }] },
      note ? { card: [
        { label: 'Use as the default note style', sub: 'Notes you create later start like this one', onClick: () => { this.defaultsFromNote(); R(); } },
        { label: 'Reset to the default note style', sub: 'Uses the page and text settings from Settings', onClick: async () => {
          const d = this.noteDefaults(); for (const k of ['fs', 'ff', 'lh', 'flow']) Editor.setNoteOpt(k, d[k]);
          await Editor.applyTemplate(ids, P.tpl || 'blank', P.paper || 'default'); await Editor.setOrientation(ids, !!P.land); Editor.setTextColor(null);
          UI.toast('This note now uses the default note style'); R(); } }] }
        : { note: 'Notes you create start with these. Each note can still change them in ⋯ › Note style.' }] };
  },
  async syncSettings() {
    const c = Sync.info() || {};
    if (Sync.signedIn()) {
      return UI.sheet('Cloud sync', [{ label: 'Signed in as ' + (c.email || 'your account'), icon: 'cloud', sub: c.url && c.url !== Sync.DEFAULT.url ? c.url : null, disabled: true },
        { label: 'Sync now', icon: 'restore', sub: (c.lastSync ? 'Last: ' + new Date(c.lastSync).toLocaleString() + ' · ' : '') + 'sends this device\'s changes and gets the others\'', onClick: () => this.sync() },
        { label: 'Upload my changes', icon: 'upload', sub: 'Only send what changed on this device', onClick: () => this.sync(false, 'up') },
        { label: 'Download latest', icon: 'download', sub: 'Only fetch changes made on your other devices', onClick: () => this.sync(false, 'down') },
        { label: 'How sync keeps notes safe', icon: 'file', onClick: () => UI.modal('How sync works', [h('p', 'Auto sync runs a few seconds after you stop typing, when you leave or reopen the app, when the connection comes back, and every few minutes. It also checks for your other devices\' changes every 15 seconds while the app is on screen.'), h('p', 'Each device remembers which version of every note it last saw. A change is only ever written over a version that has not been changed somewhere else. If the same note was changed on two devices before they synced, both versions are kept: the other device\'s version stays as the note, and yours is saved next to it as "(conflict copy)".'), h('p.muted', 'Upload and Download do just one half of that, with the same protection. You do not need them for normal use.')], [{ label: 'Close', primary: true, value: true }]) },
        { label: 'Delete my cloud data', icon: 'trash', danger: true, sub: 'Removes your synced notes and files from the server', onClick: () => this.deleteCloud() },
        { label: 'Sign out', icon: 'x', onClick: async () => { await Sync.signOut(); UI.pageRefresh(); UI.toast('Signed out'); } }]);
    }
    const closeModal = () => { const m = document.querySelector('.modal-back'); if (m) m.remove(); };
    const google = h('button.btn.gbtn', { type: 'button', onclick: async () => {
      closeModal(); UI.toast('Opening Google sign-in in your browser…', 120000);
      // a sign-in that finishes after the app said "cancelled" (Zenith installed as an app on the phone, or a late tap)
      if (!this._lateSignin) { this._lateSignin = true; window.addEventListener('quillix-signin', () => { UI.pageRefresh(); UI.toast('Signed in as ' + ((Sync.info() || {}).email || 'your Google account')); this.sync(true); }); }
      const ok = s => { UI.pageRefresh(); if (s) { UI.toast('Signed in as ' + ((Sync.info() || {}).email || 'your Google account')); this.sync(); } };
      try { ok(await Sync.signInGoogle()); }
      catch (e) {
        UI.pageRefresh(); if (e && e.cancelled) return UI.toast('Sign-in cancelled. Your notes stay on this device.', 5000);
        UI.toast('', 1);
        const r = await UI.modal('Sign-in didn\'t finish', [h('p', (e && e.message) || String(e)), h('p.muted', 'Check your internet connection and try again. If it keeps failing, the older way of signing in may still work.')],
          [{ label: 'Close', value: false }, QX.web ? null : { label: 'Use the older sign-in', value: 'old' }, { label: 'Try again', primary: true, value: 'again' }].filter(Boolean));
        try { if (r === 'again') ok(await Sync.signInGoogle()); else if (r === 'old') { UI.toast('Opening Google sign-in in your browser…', 120000); ok(await Sync.signInGoogleLegacy()); } }
        catch (e2) { UI.toast(e2 && e2.cancelled ? 'Sign-in cancelled.' : (e2.message || String(e2)), 7000); }
      }
    } }, h('span', { html: '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-2.9-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>' }), ' Sign in with Google');
    const ex = c.expired;   // this device's sign-in ran out: say so, and which account to use again
    await UI.modal('Cloud sync', [ex ? h('p', 'Sync is paused on this device because its sign-in expired. Sign in again' + (ex.email ? ' with ' + ex.email : '') + ' to carry on. Nothing was lost: your notes here are kept, and anything changed meanwhile is sent once you are signed in.') : null,
      h('p.muted', 'Sign in with Google to sync your notes between your phone and computer. Locked notes are encrypted before they leave this device.'), google].filter(Boolean), [{ label: 'Cancel', value: null }]);
  },
  /* Settings > Cloud sync > Delete my cloud data: everything this account synced is removed from the server; the notes on
     this device stay, and this device signs out (other devices sign out the next time they sync). */
  async deleteCloud() {
    const who = (Sync.info() || {}).email || 'your account';
    const ok = await UI.modal('Delete my cloud data', [
      h('p', 'This removes everything Quillix Note has synced for ' + who + ': notes, folders, pictures, recordings and the notes you shared. People you shared notes with lose access to them.'),
      h('p', 'The notes on this device stay here. This device signs out, and your other devices sign out the next time they connect. Their notes stay on them too.'),
      h('p.muted', 'To delete your sign-in account as well, email ' + About.MAIL + ' afterwards.')],
      [{ label: 'Cancel', value: false }, { label: 'Delete cloud data', danger: true, value: true }]);
    if (!ok) return;
    UI.toast('Deleting your cloud data…', 60000);
    try {
      await Sync.deleteCloud(m => UI.toast(m, 60000));
      await this.refresh(); this.renderList(); UI.pageRefresh(); if (typeof Share !== 'undefined' && Share.badge) Share.badge();
      UI.toast('Your cloud data is deleted and this device is signed out. Your notes here are kept.', 8000);
    } catch (e) { UI.toast('Could not finish: ' + e.message + ' Some data may still be on the server, so try again.', 9000); }
  },
  async sync(quiet, mode) {
    try {
      if (!quiet) UI.toast(mode === 'up' ? 'Uploading…' : mode === 'down' ? 'Downloading…' : 'Syncing…', 30000);
      const r = await Sync.run(m => !quiet && UI.toast(m, 30000), mode || 'both'); await this.refresh(); Share.discover();
      const cc = r.conflicts ? ` ${r.conflicts} note(s) changed on two devices: both versions kept ("conflict copy").` : '';
      if (!quiet || r.conflicts) UI.toast((mode === 'up' ? `Uploaded ${r.pushed}.` : mode === 'down' ? `Downloaded ${r.pulled}.` : `Synced. Sent ${r.pushed}, received ${r.pulled}.`) + cc, cc ? 9000 : 3000);
    } catch (e) {
      if (e.expired) { UI.pageRefresh(); if (!quiet) UI.toast(e.message, 9000); return; }   // the quiet case is announced once by AutoSync
      if (!quiet || e.wiped) UI.toast(e.message, e.wiped ? 9000 : 6000); if (e.wiped) { await this.refresh(); this.renderList(); }
    }
  },
};

/* top-level const is not a window property; other modules test window.App / window.Editor, so expose them */
window.App = App; window.Editor = Editor;
window.addEventListener('DOMContentLoaded', () => App.init().catch(e => { console.error(e); document.body.insertAdjacentHTML('afterbegin', '<pre style="padding:16px;color:#b91c1c">Quillix Note failed to start: ' + String(e && e.message || e).replace(/</g, '&lt;') + '</pre>'); }));
