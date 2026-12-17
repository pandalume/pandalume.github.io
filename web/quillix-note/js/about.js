/* Quillix Note: About screen, one-time "What's new" and the update check (Studio Standards §3, §6 and §9).
   Globals: WhatsNew, AppInfo, Updates, About
   - NOTES between the WN markers is `Store listing\whats-new.txt`, copied in by scripts/whats-new.cjs before every build
     (the build stops if that file is for another version). The app never downloads its notes.
   - Updates: Quillix Note is public on Zenith Gen Orbit. Once a day (and from About > Check for updates) the app reads
     the public feed (https://pandalume.github.io/api/quillix-note/<android|windows>.json, no sign-in), so everyone gets
     updates. The feed is asked again
     right before downloading. An update is only ever
     installed after the user taps Update: the file named in the feed is downloaded inside the app, checked against the
     feed's SHA-256 and size, then handed to Android's installer or run silently over the installed Windows copy.
     Anything unusual (portable copy, incomplete feed, failed or mismatched download) opens the download page instead. */
const WhatsNew = {
  NOTES: /*WN*/{"ver":"1.5.11","code":23,"line":"Compare two notes, tidy side cards in All tools, and the keyboard stays out of the way while you use the tools.","items":["Compare two notes, or a note and text you paste: see what was added, removed, changed or moved, side by side or in one view, and save the result as a note","In All tools, text style, font size, font, line spacing and alignment open beside their tool so the other tools stay in view; font size lists the common sizes and every size from 6 to 100","Hold any tool on the toolbar to see its name","On phones, the keyboard stays down while you use the toolbar, All tools and their cards, and comes back when you tap or select text","Customise toolbar keeps its preview in view while you scroll, and highlights the tools that sit on the phone toolbar","New folder in Move now puts the selected notes straight into it, and a size picked with only the cursor now applies to what you type next","The colour box takes any colour code you paste, such as #F53, FF5733 or rgb(255, 87, 51)","On Windows, an update downloads while you work, then you choose: restart now, or install when you close the app. The web version updates itself when you open it after a release"]}/*WN*/,
  show() {
    const N = this.NOTES;
    return UI.modal('What’s new in ' + N.ver, [N.line ? h('p.wn-line', N.line) : null, N.items.length ? h('ul.wn-list', N.items.map(t => h('li', t))) : null],
      [{ label: 'Got it', primary: true, value: true }]);
  },
  /* once per version: not on a fresh install, not twice, and not on top of another dialog (then it just counts as seen).
     An install from before this feature (no version remembered yet, but notes saved) counts as an update. */
  /* Called at launch: remembers the version straight away (so a quick restart never shows it twice) and says whether
     What's new is due. App.init then shows it with afterStart() once the startup screen has gone. */
  async due() {
    const v = this.NOTES.ver, last = await DB.kvGet('seenVersion', null);
    if (last === v) return false;
    await DB.kvSet('seenVersion', v);
    if (!last && !(await DB.listNotes()).length) return false;
    return !!(this.NOTES.line || this.NOTES.items.length);
  },
  async afterStart(due) {
    if (due === undefined) due = await this.due();
    if (!due) return false;
    await new Promise(r => setTimeout(r, 900));
    if (document.querySelector('.modal-back, .sheet-back')) return false;
    this.show(); return true;
  },
};

/* the installed version: the native shells know it exactly; a plain browser uses the bundled notes' version */
const AppInfo = {
  version: (window.QX_WEB && QX_WEB.version) || WhatsNew.NOTES.ver, code: WhatsNew.NOTES.code, portable: false,   // the web version knows its own version.json
  async load() {
    const N = window.QuillixNative;
    if (N && N.appInfo) { try { const i = await N.appInfo(); if (i && i.name) this.version = String(i.name); if (i && +i.code) this.code = +i.code; this.portable = !!(i && i.portable); } catch (e) { /* keep the bundled values */ } }
    return this;
  },
};

const Updates = {
  APP: 'quillix-note',
  GAP: 15 * 60 * 1000,   // the feed is asked at most every 15 minutes (at start, on coming back to the app, and every 30 minutes)
  available: null, dismissed: null, busy: false,
  platform() { if (window.QX && QX.web) return 'web'; const p = window.QuillixNative && QuillixNative.platform; return p === 'android' || p === 'windows' ? p : null; },
  gap() { return this.platform() === 'web' ? 60000 : this.GAP; },   // web: asked on every start and every return to the app (the site itself caches for about 10 minutes)
  /* numeric compare of 1.2.10-style names */
  cmp(a, b) {
    const x = String(a || '').split(/[.-]/).map(n => parseInt(n, 10) || 0), y = String(b || '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  },
  newer(f) {
    if (!f || typeof f !== 'object') return false;
    return this.platform() === 'android' ? (+f.code || 0) > (AppInfo.code || 0) : this.cmp(f.name, AppInfo.version) > 0;
  },
  key: f => String(f && (f.code || f.name) || ''),
  /* Zenith's public feed for this platform (Studio Standards §6), no sign-in: {feed} | {none: true} (404: nothing
     released) | throws a readable Error */
  feedUrl() { return (this.platform() === 'web' ? location.origin : 'https://pandalume.github.io') + '/api/' + this.APP + '/' + this.platform() + '.json'; },
  async fetchFeed() {
    let r;
    try { r = await fetch(this.feedUrl() + '?t=' + Date.now(), { cache: 'no-store' }); }
    catch (e) { throw new Error('Could not check for updates. Check your internet connection and try again.'); }
    if (r.status === 404) return { none: true };
    if (!r.ok) throw new Error('Could not check for updates right now (error ' + r.status + '). Try again later.');
    try { return { feed: await r.json() }; } catch (e) { throw new Error('The update information could not be read. Try again later.'); }
  },
  /* manual: throws a readable message instead of staying quiet */
  async check(manual) {
    if (!this.platform()) return null;
    let res;
    if (this.platform() === 'web' && this.reg) this.reg.update().catch(() => { });   // fetch a newer offline copy alongside (it waits until Reload)
    try { res = await this.fetchFeed(); } catch (e) { if (e.quiet) await this.remember(null); if (manual) throw e; return null; }
    const f = res.feed || null;
    await this.remember(f && this.newer(f) ? f : null);
    // web: opened again after a release, the new version is taken straight away while nothing is open yet (once per
    // version, so a slow server can never make it reload over and over); later in a visit the bar's Reload is enough
    if (!manual) await this.autoWeb();
    return this.available;
  },
  async autoWeb() {
    if (!this.available || this.platform() !== 'web' || performance.now() > 30000 || (window.Editor && Editor.note) || document.querySelector('.modal-back,.sheet-back,.spage')) return false;
    const k = 'web:' + this.key(this.available);
    if (await DB.kvGet('updateAuto', null) === k) return false;
    await DB.kvSet('updateAuto', k); UI.toast('Updating to the new version…', 3000); setTimeout(() => this.reload(), 600);
    return true;
  },
  async remember(f) { this.available = f; await DB.kvSet('updateCheck', { at: Date.now(), feed: f }); this.render(); this.announce(); },
  async daily() {
    if (!this.platform()) return;   // everyone gets updates, signed in or not
    const last = await DB.kvGet('updateCheck', null);
    if (last && Date.now() - last.at < this.gap()) { if (last.feed && this.newer(last.feed)) { this.available = last.feed; this.render(); this.announce(); this.autoWeb(); } return; }
    this.check(false).catch(() => { });
  },
  async init() {
    if (!this.platform()) return;
    await AppInfo.load();
    this.dismissed = await DB.kvGet('updateDismissed', null);
    this.told = await DB.kvGet('updateTold', null);
    setTimeout(() => this.daily(), this.platform() === 'web' ? 2500 : 6000);
    if (this.platform() === 'windows') setTimeout(() => this.lastResult(), 2500);
    setInterval(() => this.daily(), 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.daily(); });
  },
  /* The first time a new version is found, say so plainly (once per version): what's new, and Update or Later. It never
     interrupts writing: with a note open it waits until the note is closed. The bar above the notes list stays too. */
  announce() {
    const f = this.available; if (!f || this.told === this.key(f) || this.busy || this.platform() === 'web') return;   // web: the bar is enough (Studio Standards §13)
    const editing = window.Editor && Editor.note, open = document.querySelector('.modal-back:not(.out),.sheet-back:not(.out),.spage');
    if (editing || open) { clearTimeout(this._ann); this._ann = setTimeout(() => this.announce(), 4000); return; }
    this.told = this.key(f); DB.kvSet('updateTold', this.told);
    UI.modal('Quillix Note ' + (f.name || '') + ' is available', [
      f.notes ? h('p', String(f.notes).slice(0, 300)) : null,
      h('p.muted', this.platform() === 'android' ? 'It downloads inside the app, then Android asks you to install it. Your notes stay as they are.' : AppInfo.portable ? 'This is the portable copy, so the new version opens in your browser to download.' : 'It downloads inside the app while you keep working, then you choose: restart now, or let it install the next time you close Quillix Note. Your notes stay as they are.')].filter(Boolean),
      [{ label: 'Later', value: false }, { label: 'Update', primary: true, value: true }]).then(go => { if (go) this.update(f); });
  },
  /* slim bar above the notes list while a newer version is out (until "Not now" for that version) */
  render() {
    let bar = document.getElementById('updBar');
    const f = this.available;
    if (!f || this.dismissed === this.key(f)) { if (bar) bar.remove(); return; }
    if (!bar) { bar = h('div#updBar.updbar', { role: 'status' }); const row = document.querySelector('#main .titlerow'); if (!row) return; row.parentNode.insertBefore(bar, row); }
    bar.replaceChildren(
      h('div.upd-text', h('b', this.platform() === 'web' ? 'New version' : 'Quillix Note ' + (f.name || 'update') + ' is available'), f.notes ? h('span.muted', String(f.notes).slice(0, 200)) : null),
      h('button.btn.primary', { onclick: () => this.update() }, this.platform() === 'web' ? 'Reload' : 'Update'),
      h('button.tb', { 'aria-label': 'Not now', title: 'Not now', html: ico('x', 18), onclick: () => { this.dismissed = this.key(f); DB.kvSet('updateDismissed', this.dismissed); this.render(); } }));
  },
  /* web: Reload, only ever when tapped (never while someone is typing). A newer offline copy that is waiting takes over
     first, then the page loads again. */
  async reload() {
    if (window.Editor && Editor.note && Editor.dirty) { try { await Editor.save(true); } catch (e) { /* keep going */ } }
    const reg = this.reg || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration().catch(() => null));
    if (reg) { try { await reg.update(); } catch (e) { /* offline */ } }
    const w = reg && reg.waiting;
    if (w) { let done = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!done) { done = true; location.reload(); } }); w.postMessage({ type: 'skip' }); setTimeout(() => { if (!done) { done = true; location.reload(); } }, 3000); }
    else location.reload();
  },
  open(url) { if (!url) return; if (window.QuillixNative && QuillixNative.openUrl) QuillixNative.openUrl(url); else window.open(url, '_blank', 'noopener'); },
  /* the download page, for the portable copy and whenever the in-app update can't be done safely */
  fallback(f, why) {
    const port = f.files && f.files.portable && f.files.portable.url;
    const url = (this.platform() === 'windows' && AppInfo.portable && port) || f.page || 'https://pandalume.github.io/apps/' + this.APP + '/';
    if (why) UI.toast(why, 8000);
    this.open(url);
  },
  progress(name) {
    const fill = h('div.upd-fill'), label = h('p.muted', 'Starting the download…');
    UI.modal('Downloading Quillix Note ' + (name || ''), [label, h('div.upd-track', fill), h('p.muted', 'The app checks the file before installing it.')], [{ label: 'Hide', value: true }]);
    const mb = n => (n / 1048576).toFixed(1) + ' MB';
    return {
      set(done, total) { const pct = total ? Math.min(100, Math.round(done / total * 100)) : 0; fill.style.transform = 'scaleX(' + (total ? pct : 30) / 100 + ')'; label.textContent = total ? pct + '% · ' + mb(done) + ' of ' + mb(total) : mb(done); },
      close() { const back = fill.closest('.modal-back'); if (back) back.remove(); },
    };
  },
  /* Windows: the update is downloaded and checked; the app stays open. Restart now installs it and opens Quillix Note
     again; Later installs it when Quillix Note is closed (nothing else to do). */
  async ready(f) {
    if (window.Editor && Editor.note && Editor.dirty) { try { await Editor.save(true); } catch (e) { /* keep going */ } }
    const now = await UI.modal('Quillix Note ' + (f.name || '') + ' is ready', [h('p', 'Restart now to finish updating, or keep working: it installs by itself the next time you close Quillix Note.'), h('p.muted', 'Your notes stay as they are.')],
      [{ label: 'Later', value: false }, { label: 'Restart now', primary: true, value: true }]);
    if (!now) { UI.toast('Quillix Note ' + (f.name || '') + ' installs when you close the app.', 6000); return; }
    if (window.Editor && Editor.note) { try { await Editor.save(true); } catch (e) { /* keep going */ } }
    try { await window.QuillixNative.applyUpdate(true); }
    catch (e) { this.fallback(f, (e && e.message ? e.message.replace(/\.?$/, '. ') : '') + 'Opening the download in your browser instead.'); }
  },
  /* Windows: how the last update went, said once on the next start */
  async lastResult() {
    const N = window.QuillixNative; if (!N || !N.updateResult) return;
    let r = null; try { r = await N.updateResult(); } catch (e) { return; }
    if (!r) return;
    if (r.ok) UI.toast('Quillix Note is now ' + String(r.version || '').replace(/\.0$/, '') + '.', 6000);
    else UI.toast('The update to ' + (r.wanted || 'the new version') + ' could not be installed. Tap Update to try again, or download it from the Quillix Note page.', 12000);
  },
  async update(f) {
    f = f || this.available; if (!f || this.busy) return;
    const p = this.platform(), N = window.QuillixNative;
    if (p === 'web') return this.reload();
    if (p === 'windows' && AppInfo.portable) return this.fallback(f, 'This is the portable copy, so the new version opens in your browser to download.');
    this.busy = true;
    let bar = null;
    try {
      // ask the feed again right before downloading, so the file and its checksum are the newest
      try { const fresh = await this.fetchFeed(); if (fresh.feed && this.newer(fresh.feed)) f = fresh.feed; } catch (e) { /* keep the links we have */ }
      const file = p === 'android' ? { url: f.apk, sha256: f.sha256, size: f.size } : (f.files && f.files.setup) || {};
      if (!N || !N.installUpdate || !/^https:\/\//i.test(file.url || '') || !/^[0-9a-f]{64}$/i.test(file.sha256 || '')) return this.fallback(f);
      bar = this.progress(f.name);
      const status = await N.installUpdate(file.url, String(file.sha256).toLowerCase(), +file.size || 0, (d, t) => bar.set(d, t), f.name);
      bar.close();
      if (status === 'permission') UI.toast('Allow Quillix Note to install updates, then come back and tap Update again.', 9000);
      else if (p === 'windows' && status === 'ready' && N.applyUpdate) await this.ready(f);
      else if (p === 'windows') UI.toast('Installing the update. Quillix Note reopens when it is done.', 9000);
    } catch (e) {
      if (bar) bar.close();
      this.fallback(f, (e && e.message ? e.message.replace(/\.?$/, '. ') : '') + 'Opening the download in your browser instead.');
    } finally { this.busy = false; }
  },
};

const About = {
  ID: 'quillix-note',
  get PRIVACY() { return 'https://pandalume.github.io/apps/' + this.ID + '/privacy/'; },
  get TERMS() { return 'https://pandalume.github.io/apps/' + this.ID + '/terms/'; },
  HUB: 'https://pandalume.github.io/',
  MAIL: 'tinyaiprojects@gmail.com',
  link(label, url, shown) { return h('a.about-link', { href: url, onclick: e => { e.preventDefault(); Updates.open(url); } }, h('span', label), h('span.muted', shown)); },
  async show() {
    await AppInfo.load();
    const can = !!Updates.platform(), status = h('p.muted.about-status');
    const updBtn = h('button.btn.primary.hidden', { onclick: () => { const b = updBtn.closest('.modal-back'); if (b) b.remove(); Updates.update(); } });
    const showUpd = f => { updBtn.classList.toggle('hidden', !f); if (f) updBtn.textContent = 'Update to ' + f.name; };
    const check = h('button.btn', { onclick: async () => {
      check.disabled = true; status.textContent = 'Checking…';
      try { const f = await Updates.check(true); showUpd(f); status.textContent = f ? 'Quillix Note ' + f.name + ' is available.' + (f.notes ? ' ' + f.notes : '') : 'You have the latest version.'; }
      catch (e) { status.textContent = e.message; }
      check.disabled = false;
    } }, 'Check for updates');
    showUpd(Updates.available);
    if (Updates.available) status.textContent = 'Quillix Note ' + Updates.available.name + ' is available.';
    const tile = (icon, title, text) => h('div.about-tile', h('span.about-ti', { html: ico(icon, 22) }), h('div', h('b', title), h('span', ...[].concat(text))));
    const body = [
      h('div.about-hero',
        h('div.about-logo', h('img', { src: 'icon.svg', alt: '', width: 72, height: 72 })),
        h('div.about-name', 'Quillix Note'),
        h('div.about-tag', 'Write it, type it, find it again.'),
        h('div.about-ver', 'Version ' + AppInfo.version + ' · by ', h('img.about-mark', { src: 'img/pandalume-mark.png', alt: '', width: 18, height: 18 }), ' Pandalume Studio')),
      h('div.about-actions', can ? check : null, h('button.btn', { onclick: () => WhatsNew.show() }, 'What’s new'), can ? updBtn : null),
      can ? status : null,
      h('div.about-why', 'Why Quillix Note'),
      h('div.about-tiles',
        tile('pen', 'Ink and type on one page', 'Handwriting, typing, pictures, PDFs and voice recordings live together in the same note.'),
        tile('spen2text', 'Reads your handwriting', ['Turn writing into text and search it, in English, ', h('span.nw', '中文'), ' and ', h('span.nw', '日本語'), ', right on your device.']),
        tile('mic', 'Recordings that remember', 'Play a recording and your notes come back in step with what was said.'),
        tile('search', 'Find it again', 'Search finds typed words and your handwriting in every note, with folders and tags to keep things tidy.'),
        tile('file', 'Mark up any PDF', 'Write on PDFs and pictures, then export to PDF, Word, PowerPoint or Markdown.'),
        tile('cloud', 'Phone and PC in step', 'Android and Windows stay in sync, and an edit is never overwritten.'),
        tile('user', 'Sign in only to sync', 'Everything works without an account. Sign in with Google only to sync your devices or share a note. Notes travel encrypted to your own account, and locked notes stay sealed with your password.'),
        tile('lock', 'Private by design', 'Lock notes with a password (AES-256). No ads and no tracking, and your notes stay on your device unless you sync.')),
      h('div.about-links',
        this.link('Privacy policy', this.PRIVACY, 'pandalume.github.io'),
        this.link('Terms of use', this.TERMS, 'pandalume.github.io'),
        this.link('Contact', 'mailto:' + this.MAIL, this.MAIL)),
      h('p.muted.about-copy', '© 2026 Pandalume Studio'),
    ];
    return UI.modal('About Quillix Note', body, [{ label: 'Close', primary: true, value: true }]);
  },
};
