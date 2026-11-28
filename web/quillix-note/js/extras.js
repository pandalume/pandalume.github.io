/* Quillix Note extras: reminders and share intake (text/images/PDF shared into the app). Globals: Reminders, Intake */

/* ---------------- reminders ----------------
   A reminder is note.reminder = { at: epoch ms, fired: bool }. The web layer checks every 15 s while the app is running and on
   resume. For alarms that fire while the app is closed, the native wrapper implements QuillixNative.scheduleReminder(id, title, atMs)
   and cancelReminder(id) (see README). */
const Reminders = {
  active: n => !!(n.reminder && !n.reminder.fired && !n.trashedAt),
  fmt: at => new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  localInput(ms) { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); },
  safeTitle: n => (n.locked ? 'Locked note' : (n.title || (n.preview || '').slice(0, 50) || 'Untitled note')),

  init() {
    this.tick(); this._t = setInterval(() => this.tick(), 15000); this.syncNative();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.tick(); });
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'open' && e.data.id) App.openNote(e.data.id); });
  },

  async dialog(n, onDone) {
    const cur = n.reminder && !n.reminder.fired ? n.reminder.at : null;
    const d0 = new Date(); d0.setMinutes(0, 0, 0); d0.setHours(d0.getHours() + 1);
    const inp = h('input', { type: 'datetime-local', value: this.localInput(cur || d0.getTime()) });
    const at = (dayOff, hour) => { const d = new Date(); d.setDate(d.getDate() + dayOff); d.setHours(hour, 0, 0, 0); return d.getTime(); };
    const chip = (label, fn) => h('button.btn', { type: 'button', onclick: () => { inp.value = this.localInput(fn()); } }, label);
    const row = h('div.chips', chip('In 1 hour', () => Date.now() + 36e5), chip('This evening', () => { const t = at(0, 20); return t > Date.now() ? t : at(1, 20); }), chip('Tomorrow 9:00', () => at(1, 9)),
      chip('Next Monday', () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); return d.getTime(); }));
    const r = await UI.modal('Reminder', [h('p.muted', 'You will be notified at this time while Quillix Note is open. Builds with the native bridge can also fire it when the app is closed.'), row, inp],
      [{ label: 'Cancel', value: false }].concat(cur ? [{ label: 'Remove', danger: true, value: 'rm' }] : [], [{ label: 'Set reminder', primary: true, value: true }]));
    if (!r) return;
    if (r === 'rm') { await this.set(n, null); UI.toast('Reminder removed'); onDone && onDone(); return; }
    const t = new Date(inp.value).getTime();
    if (!t || isNaN(t)) return UI.toast('Pick a date and time');
    if (t < Date.now() + 5000) return UI.toast('Pick a time in the future');
    await this.set(n, { at: t, fired: false }); UI.toast('Reminder set for ' + this.fmt(t)); onDone && onDone();
  },

  async set(n, rem) {
    const live = (window.Editor && Editor.note && Editor.note.id === n.id) ? Editor.note : null;
    for (const t of [n, live]) if (t) { if (rem) t.reminder = Object.assign({}, rem); else delete t.reminder; t.modified = Date.now(); }
    if (live) Editor.touch(); else await DB.putNote(n);
    this.syncNative();
    if (rem && window.QuillixNative && QuillixNative.notifyPermission) QuillixNative.notifyPermission().catch(() => { });
    else if (rem && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => { });
    if (window.App) { App.renderSide(); if (!live) App.renderList(); }
  },

  /* Android: hand every upcoming reminder to the phone's alarm system so it fires even when the app is closed
     (also picks up reminders that arrived through sync). Windows: the app keeps running in the tray while any are set. */
  syncNative() {
    clearTimeout(this._sn); this._sn = setTimeout(() => {
      if (!window.App || !window.QuillixNative || !QuillixNative.syncReminders) return;
      const items = App.notes.filter(n => this.active(n) && n.reminder.at > Date.now()).map(n => ({ id: n.id, title: this.safeTitle(n), at: n.reminder.at }));
      Promise.resolve(QuillixNative.syncReminders(items)).catch(e => console.warn('reminders', e));
    }, 300);
  },
  pending() { return window.App ? App.notes.filter(n => this.active(n) && n.reminder.at > Date.now()).length : 0; },

  tick() {
    if (!window.App) return; const now = Date.now();
    for (const n of App.notes) if (this.active(n) && n.reminder.at <= now) this.fire(n);
  },

  async fire(n) {
    const live = (window.Editor && Editor.note && Editor.note.id === n.id) ? Editor.note : null;
    for (const t of [n, live]) if (t) { t.reminder = Object.assign({}, t.reminder, { fired: true, firedAt: Date.now() }); t.modified = Date.now(); }
    if (live) Editor.touch(); else await DB.putNote(n);
    this.banner(n); this.notify(n);
    if (window.App) { App.renderSide(); if (!Editor.note) App.renderList(); }
  },

  banner(n) {
    let b = document.getElementById('remBanner'); if (!b) { b = h('div#remBanner', { role: 'alert' }); document.body.appendChild(b); }
    const row = h('div.remrow', { 'data-id': n.id }, h('span', { html: ico('bell', 18) }), h('div.rt', h('b', 'Reminder'), h('span', this.safeTitle(n))),
      h('button.btn', { onclick: () => { row.remove(); App.openNote(n.id); } }, 'Open'),
      h('button.btn', { onclick: () => { row.remove(); this.set(n, { at: Date.now() + 10 * 60000, fired: false }); UI.toast('Snoozed for 10 minutes'); } }, 'Snooze'),
      h('button.tb.sm', { title: 'Dismiss', 'aria-label': 'Dismiss', html: ico('x', 16), onclick: () => row.remove() }));
    b.appendChild(row);
  },

  async notify(n) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const title = 'Quillix Note reminder', opts = { body: this.safeTitle(n), tag: 'rem-' + n.id, icon: 'icon.svg', data: { id: n.id } };
    if (!(window.QuillixNative && QuillixNative.platform === 'windows')) try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg && reg.showNotification) { await reg.showNotification(title, opts); return; } } catch (e) { /* fall through */ }
    try { const x = new Notification(title, opts); x.onclick = () => { if (window.QuillixNative && QuillixNative.show) QuillixNative.show(); window.focus(); App.openNote(n.id); x.close(); }; } catch (e) { /* unsupported */ }
  },
};

/* ---------------- share intake ----------------
   Installed PWA: the OS share sheet posts to the manifest share_target, the service worker stores the files and redirects here.
   Android app: the share intent is picked up natively and read through QuillixNative.takeIntent() (see fromNative below). */
const Intake = {
  esc: s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  link(s) { return s.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, u => `<a href="${u}">${u}</a>`); },
  html(text, url) {
    let out = String(text || '').split(/\r?\n/).map(l => '<p>' + (l.trim() ? this.link(this.esc(l)) : '<br>') + '</p>').join('');
    if (url && !String(text || '').includes(url)) out += '<p>' + this.link(this.esc(url)) + '</p>';
    return out;
  },
  async receive(o) {
    const text = (o.text || '').trim(), url = (o.url || '').trim(), files = o.files || [];
    const html = (text || url) ? this.html(text, url) : '';
    const title = (o.title || text.split(/\r?\n/)[0] || url || '').trim().slice(0, 80);
    const imgs = files.filter(f => /^image\//.test(f.type)), pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (pdfs.length && !html && !imgs.length) { await App.importFiles(pdfs); return; }
    if (imgs.length && !html && !pdfs.length) { await App.importFiles(imgs); return; }
    await App.newNote({ mode: 'text', title, html });
    for (const f of imgs) await Editor.insertImage(f);
    if (pdfs.length) await App.appendFiles(pdfs);
    UI.toast('Saved to a new note');
  },
  /* Android: called at start, on resume and when a new intent arrives */
  async fromIntent() {
    const N = window.QuillixNative; if (!N || !N.takeIntent || this._taking) return false;
    this._taking = true;
    try {
      const r = await N.takeIntent();
      if (r.openNote) {
        const r0 = r.openNote, n = App.notes.find(x => x.id === r0);
        if (n && Reminders.active(n) && n.reminder.at <= Date.now() + 60000) { n.reminder = Object.assign({}, n.reminder, { fired: true, firedAt: Date.now() }); n.modified = Date.now(); await DB.putNote(n); }
        const unbanner = () => document.querySelectorAll('#remBanner .remrow').forEach(x => { if (x.dataset.id === r0) x.remove(); });
        unbanner(); setTimeout(unbanner, 1500);   // on a cold start the in-app check may have shown it a moment earlier
        if (n) await App.openNote(n.id); return true;
      }
      if (r.text || r.title || (r.files && r.files.length)) { await this.receive({ title: r.title || '', text: r.text || '', url: '', files: r.files || [] }); return true; }
    } catch (e) { console.warn('intent', e); UI.toast('Could not read what was shared: ' + (e.message || e)); }
    finally { this._taking = false; }
    return false;
  },
  fromNative(o) {
    const files = (o.files || []).map(f => { const bin = atob(f.base64 || ''), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new File([u], f.name || 'shared', { type: f.mime || 'application/octet-stream' }); });
    return this.receive({ title: o.title, text: o.text, url: o.url, files });
  },
  async cachedFiles() {
    try {
      const c = await caches.open(QX.key('quillix-share')), out = [];
      for (const req of await c.keys()) { const b = await (await c.match(req)).blob(); out.push(new File([b], decodeURIComponent(req.url.split('/').pop()), { type: b.type })); await c.delete(req); }
      return out;
    } catch (e) { return []; }
  },
  /* handles ?share-*, ?shared=N (files from the service worker) and ?open=<noteId> (notification tap). Returns true if it acted. */
  async fromUrl() {
    const p = new URLSearchParams(location.search), shared = +p.get('shared') || 0;
    if (p.has('share-title') || p.has('share-text') || p.has('share-url') || shared) {
      const files = shared ? await this.cachedFiles() : [];
      history.replaceState(null, '', location.pathname);
      await this.receive({ title: p.get('share-title'), text: p.get('share-text'), url: p.get('share-url'), files }); return true;
    }
    if (p.get('open')) { const id = p.get('open'); history.replaceState(null, '', location.pathname); await App.openNote(id); return true; }
    return false;
  },
};


/* ---------------- automatic backups ----------------
   Every day or week (default weekly) a full backup (.quillix) is written without asking, and only the newest 5 are kept:
   Windows: Documents\Quillix Note\Backups   Android: Downloads/Quillix Note/Backups (stays even if the app is removed).
   Restore with Settings > Restore from backup. Plain browsers have no silent file access, so it is off there. */
const AutoBackup = {
  KEEP: 5,
  can: () => !!(window.QuillixNative && QuillixNative.saveBackup),
  every() { const v = App.prefs.autoBackup || 'weekly'; return v === 'off' ? 0 : v === 'daily' ? 864e5 : 7 * 864e5; },
  init() {
    if (!this.can()) return;
    setTimeout(() => this.check(), 45000);                   // let the app settle first
    setInterval(() => this.check(), 3 * 3600e3);
  },
  async check() {
    const ms = this.every(); if (!ms || this.busy) return;
    const last = await DB.kvGet('autoBackupAt', 0);
    if (Date.now() - last >= ms) await this.run(true);
  },
  async run(quiet) {
    if (!this.can() || this.busy) return; this.busy = true;
    try {
      if (window.Editor && Editor.note && Editor.dirty) await Editor.save(true);
      await Lazy.load('vendor/jszip.min.js');
      const blob = await DB.exportAll(), d = new Date(), p = x => String(x).padStart(2, '0');
      const name = `Quillix-Note-auto-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.quillix`;
      const where = await QuillixNative.saveBackup(name, await Platform.blobToB64(blob), this.KEEP);
      await DB.kvSet('autoBackupAt', Date.now()); await DB.kvSet('autoBackupWhere', where || '');
      if (!quiet) UI.toast('Backed up to ' + (where || 'the backup folder'), 5000);
    } catch (e) { console.warn('auto backup', e); if (!quiet) UI.toast(e.message || String(e), 6000); }
    finally { this.busy = false; }
  },
  status() {
    if (!this.can()) return 'Available in the Windows and Android apps';
    const v = App.prefs.autoBackup || 'weekly'; if (v === 'off') return 'Off';
    return (v === 'daily' ? 'Daily' : 'Weekly') + ' · keeps the newest ' + this.KEEP;
  },
  async settings() {
    if (!this.can()) return UI.toast('Automatic backups need the Windows or Android app');
    const last = await DB.kvGet('autoBackupAt', 0), where = await DB.kvGet('autoBackupWhere', '');
    const set = v => { App.prefs.autoBackup = v; App.savePrefs(); UI.toast(v === 'off' ? 'Automatic backup off' : 'Automatic backup: ' + v); if (v !== 'off') this.check(); };
    UI.sheet('Automatic backup', [
      { label: 'Weekly', checked: (App.prefs.autoBackup || 'weekly') === 'weekly', onClick: () => set('weekly') },
      { label: 'Daily', checked: App.prefs.autoBackup === 'daily', onClick: () => set('daily') },
      { label: 'Off', checked: App.prefs.autoBackup === 'off', onClick: () => set('off') },
      { divider: true },
      { label: 'Back up now', icon: 'download', sub: last ? 'Last: ' + new Date(last).toLocaleString() + (where ? ' · ' + where : '') : 'No automatic backup yet', onClick: () => this.run(false) },
      ...(QuillixNative.openBackups ? [{ label: 'Open the backup folder', icon: 'folder', onClick: () => QuillixNative.openBackups() }] : []),
    ]);
  },
};
