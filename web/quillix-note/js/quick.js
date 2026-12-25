/* Quick tools (1.5.12): a see-through 3D bubble floating at the top right of a note. A tap opens the chosen quick tools
   as their own bubbles in a column below it (above it when it was moved low), each with its name beside it; a tap on
   one runs it, a tap anywhere else closes them (that tap never reaches the note). The bubble can be dragged up or down
   along the edge and stays there; it goes faint while you type, scroll or draw so the note shows through. The tools
   are chosen and ordered in Choose quick tools (Settings > Advanced, or the small last bubble). Global: Quick */
const Quick = {
  MAX: 8,
  /* every tool that can be a quick tool: the features tucked away in the note's ⋯ menu */
  P: {
    find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3', compare: 'M12 3v18 M4 6h5 M4 10h5 M4 14h5 M15 6h5 M15 10h5 M15 14h3',
    outline: 'M4 6h16 M7 11h13 M10 16h10', details: 'M4 7V5h16v2 M12 5v14 M9 19h6', pages: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 7v5l3 2', bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 20a2 2 0 0 0 4 0',
    export: 'M12 3v12 M7 8l5-5 5 5 M5 13v6h14v-6', people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M17 7a3 3 0 0 1 0 6 M19 21a6 6 0 0 0-3-5',
    read: 'M4 9v6h4l5 4V5L8 9z M16 9a4 4 0 0 1 0 6 M19 6a8 8 0 0 1 0 12', full: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
    style: 'M4 4h16v16H4z M4 9h16 M9 9v11', tags: 'M3 12V3h9l9 9-9 9z M7.5 7.5h.01', move: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M10 13h6 M13 10l3 3-3 3',
    rec: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3', addpdf: 'M14 3H6v18h12V7z M14 3v4h4 M12 11v6 M9 14h6',
    print: 'M6 9V3h12v6 M6 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-2 M7 14h10v7H7z', template: 'M5 3h14v18H5z M9 7h6 M9 11h6 M9 15h3',
    links: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', keys: 'M3 6h18v12H3z M7 10h.01 M11 10h.01 M15 10h.01 M7 14h10',
    bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', x: 'M6 6l12 12 M18 6 6 18', edit: 'M4 20h4L19 9l-4-4L4 16z',
  },
  tools() {
    const n = () => Editor.note;
    return [
      { id: 'find', label: 'Find and replace', run: () => Find.open(false) },
      { id: 'compare', label: 'Compare with…', run: () => Compare.withNote(n()) },
      { id: 'outline', label: 'Outline', run: () => More.outline() },
      { id: 'details', label: 'Note details', icon: 'details', run: () => App.details() },
      { id: 'pages', label: 'All pages', run: () => Editor.pagesOverview() },
      { id: 'history', label: 'Version history', run: () => More.versionsDialog(), off: () => !!(n() && n().template) },
      { id: 'bell', label: 'Reminder', run: () => Reminders.dialog(n()) },
      { id: 'export', label: 'Export a copy', run: () => App.exportMenu() },
      { id: 'people', label: 'Share with people', run: () => Share.dialog(n()) },
      { id: 'read', label: 'Read aloud', run: () => More.readAloud() },
      { id: 'full', label: 'Full screen', run: () => More.focus(true) },
      { id: 'style', label: 'Note style', run: () => App.noteStyle(true) },
      { id: 'tags', label: 'Tags', run: () => App.tagDialog(n()) },
      { id: 'move', label: 'Move to folder', run: async () => { await App.moveDialog([n()]); Editor.touch(); } },
      { id: 'rec', label: 'Recordings', run: () => Editor.recordingsMenu() },
      { id: 'addpdf', label: 'Add PDF or images', run: async () => App.appendFiles(await UI.pickFile('application/pdf,image/*', true)) },
      { id: 'print', label: 'Print', run: async () => { await Editor.save(true); Printer.print(n(), Editor.doc, Editor.key); } },
      { id: 'template', label: 'Save as template', run: () => More.saveTemplateDialog(true) },
      { id: 'links', label: 'Linked from…', run: () => More.backlinks(n()) },
      { id: 'keys', label: 'Writing shortcuts', run: () => More.shortcutsGuide() },
    ];
  },
  DEF: ['find', 'compare', 'outline', 'details', 'pages', 'history', 'bell', 'export'],
  prefs() { return App.prefs || {}; },
  chosen() {
    const T = this.tools(), ids = Array.isArray(this.prefs().quickTools) ? this.prefs().quickTools : this.DEF;
    return ids.map(id => T.find(t => t.id === id)).filter(Boolean).slice(0, this.MAX);
  },
  svg(k, s = 21) { return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + this.P[k] + '"/></svg>'; },

  /* ---------- the bubble ---------- */
  mount() {
    if (this.$root) return;
    const ed = document.getElementById('editor'); if (!ed) return;
    this.$main = h('button.qk-b.qk-main', { type: 'button', 'aria-label': 'Quick tools', 'aria-expanded': 'false', title: 'Quick tools' },
      h('span.qk-i.qk-bolt', { html: this.svg('bolt', 22) }), h('span.qk-i.qk-x', { html: this.svg('x', 20) }));
    this.$list = h('div.qk-list', { role: 'menu', 'aria-label': 'Quick tools' });
    this.$scrim = h('div.qk-scrim');
    this.$root = h('div.qk', this.$scrim, this.$list, this.$main);
    ed.append(this.$root);
    // tap: open or close; drag: move the bubble along the edge (kept)
    let drag = null;
    this.$main.addEventListener('pointerdown', e => { if (e.button > 0) return; drag = { y0: e.clientY, top: this.top, moved: false, id: e.pointerId }; try { this.$main.setPointerCapture(e.pointerId); } catch (x) { /* already gone */ } });
    this.$main.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y0;
      if (!drag.moved && Math.abs(dy) < 8) return;
      if (!drag.moved) { drag.moved = true; this.close(); this.$root.classList.add('drag'); }
      this.setTop(drag.top + dy);
    });
    const end = () => { if (!drag) return; const d = drag; drag = null; this.$root.classList.remove('drag'); if (d.moved) { this.prefs().quickY = Math.round(this.top - this.minTop()); App.savePrefs(); this._noClick = true; setTimeout(() => this._noClick = false, 0); } };
    this.$main.addEventListener('pointerup', end); this.$main.addEventListener('pointercancel', end);
    this.$main.addEventListener('click', () => { if (this._noClick) return; this.isOpen() ? this.close() : this.open(); });
    // a tap outside closes them and goes no further (it does not move the cursor or draw)
    this.$scrim.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.isOpen()) { e.preventDefault(); e.stopPropagation(); this.close(); } }, true);
    // faint while typing, scrolling or drawing; back after a moment of rest
    const quiet = () => { if (this.isOpen() || this.$root.hidden) return; if (!this.$root.classList.contains('quiet')) this.$root.classList.add('quiet'); clearTimeout(this._qt); this._qt = setTimeout(() => this.$root.classList.remove('quiet'), 1300); };
    const sc = document.getElementById('docScroll'); if (sc) sc.addEventListener('scroll', quiet, { passive: true });
    ed.addEventListener('input', quiet, true);
    const pages = document.getElementById('pages'); if (pages) pages.addEventListener('pointerdown', e => { if (e.pointerType === 'pen' || Editor.mode === 'draw') quiet(); }, true);
    window.addEventListener('resize', () => this.place());
    if (window.ResizeObserver && sc) { this._ro = new ResizeObserver(() => { if (this._raf || ed.classList.contains('seldrag')) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this.place(); }); }); this._ro.observe(sc); }
    this.place();
  },
  /* where the bubble may go: below the bars at the top, above the bars at the bottom */
  minTop() { const sc = document.getElementById('docScroll'), ed = document.getElementById('editor'); if (!sc || !ed) return 70; return Math.round(sc.getBoundingClientRect().top - ed.getBoundingClientRect().top + 10); },
  maxTop() { const sc = document.getElementById('docScroll'), ed = document.getElementById('editor'); if (!sc || !ed) return 400; const r = sc.getBoundingClientRect(); return Math.round(r.bottom - ed.getBoundingClientRect().top - 60); },
  setTop(y) { this.top = Math.max(this.minTop(), Math.min(this.maxTop(), y)); this.$root.style.setProperty('--qk-top', this.top + 'px'); },
  place() {
    if (!this.$root) return;
    const show = this.prefs().quickOff !== true && !!Editor.note;
    this.$root.hidden = !show;
    if (!show) { this.close(true); return; }
    this.setTop(this.minTop() + (+this.prefs().quickY || 0));
  },
  show() { this.mount(); this.place(); },
  isOpen() { return !!(this.$root && this.$root.classList.contains('open')); },
  open() {
    this.mount();
    const list = this.chosen(), L = this.$list, all = [...list.map(t => ({ t })), { edit: true }], n = all.length;
    L.textContent = '';
    // room in the note area above and below the bubble, in slots of 56 px; the column fills below first, then carries on
    // above when the bubble sits low (always top to bottom, skipping the bubble itself)
    const STEP = 56, ed = document.getElementById('editor').getBoundingClientRect(), sc = document.getElementById('docScroll').getBoundingClientRect();
    const mt = this.top, mb = this.top + 50, bandTop = sc.top - ed.top + 6, bandBot = sc.bottom - ed.top - 16;
    const below = Math.max(0, Math.floor((bandBot - mb - 6) / STEP)), above = Math.max(0, Math.floor((mt - 4 - bandTop) / STEP));
    let k = Math.max(0, n - below); if (k > above) k = above;   // how many go above the bubble
    const ys = all.map((_, i) => i < k ? mt - (k - i) * STEP + 2 : mb + 8 + (i - k) * STEP);
    this.$root.classList.toggle('up', k > 0);
    all.forEach((it, i) => {
      const label = it.edit ? 'Choose quick tools' : it.t.label, off = !it.edit && it.t.off && it.t.off(), y = ys[i] + (it.edit ? 5 : 0);
      const b = h('button.qk-b.qk-item' + (it.edit ? '.qk-edit' : ''), { type: 'button', role: 'menuitem', 'aria-label': label, disabled: off,
        style: { top: y + 'px', '--from': (mt + 2 - y) + 'px', '--d': (Math.abs(i - k + 0.5) * 26) + 'ms', '--dr': ((n - 1 - Math.abs(i - k)) * 16) + 'ms' },
        onclick: () => { this.close(); setTimeout(() => it.edit ? this.customize() : it.t.run(), 140); } },
        h('span.qk-i', { html: this.svg(it.edit ? 'edit' : (it.t.icon || it.t.id), it.edit ? 17 : 20) }), h('span.qk-l', label));
      L.append(b);
    });
    this.$main.setAttribute('aria-expanded', 'true');
    void L.offsetWidth;   // start from the closed look, then open (the bubbles spring out of the main one)
    this.$root.classList.add('open');
    clearTimeout(this._qt); this.$root.classList.remove('quiet');
    setTimeout(() => { const f = L.querySelector('.qk-item:not([disabled])'); if (f && !matchMedia('(pointer: coarse)').matches) f.focus({ preventScroll: true }); }, 60);
  },
  close(now) {
    if (!this.$root || !this.isOpen()) return;
    this.$root.classList.remove('open');
    this.$main.setAttribute('aria-expanded', 'false');
    clearTimeout(this._ct); this._ct = setTimeout(() => { if (!this.isOpen()) this.$list.textContent = ''; }, now ? 0 : 420);
  },

  /* ---------- Choose quick tools ---------- */
  customize() { return UI.page(() => this.custPage()); },
  custPage() {
    const P = this.prefs(), T = this.tools(), on = Array.isArray(P.quickTools) ? P.quickTools.slice() : this.DEF.slice();
    const order = [...on, ...T.map(t => t.id).filter(id => !on.includes(id))];
    const save = ids => { P.quickTools = ids.filter(id => on.includes(id)).slice(0, this.MAX); App.savePrefs(); UI.pageRefresh(); };
    const list = h('div.pg-card.dlist');
    for (const id of order) {
      const t = T.find(x => x.id === id), isOn = on.includes(id), full = !isOn && on.length >= this.MAX;
      const grip = h('span.dgrip', { role: 'button', 'aria-label': 'Drag to move ' + t.label, title: 'Drag to move', html: ico('grip', 20) });
      const row = h('div.prow.drow' + (isOn ? '.pin' : '.off'), { 'data-id': id }, grip, h('span.dico.qk-dico', { html: this.svg(t.icon || t.id, 20) }), h('span.pl', h('span.pt', t.label)),
        h('button.dsw', { type: 'button', role: 'switch', 'aria-checked': String(isOn), 'aria-label': (isOn ? 'Remove ' : 'Add ') + t.label, disabled: full,
          onclick: () => { if (isOn) on.splice(on.indexOf(id), 1); else on.push(id); save([...list.children].map(r => r.dataset.id)); } }, h('span.sw' + (isOn ? '.on' : ''))));
      grip.addEventListener('pointerdown', e => UI.dragSort(e, row, list, ids => { on.sort((a, b) => ids.indexOf(a) - ids.indexOf(b)); save(ids); }));
      list.append(row);
    }
    return { title: 'Quick tools', body: [
      { card: [{ label: 'Show the quick tools bubble', sub: 'At the top right of a note; drag it up or down to move it', toggle: P.quickOff !== true, onToggle: v => { P.quickOff = !v; App.savePrefs(); this.place(); } }] },
      { head: 'Tools' }, { el: list },
      { note: 'Up to ' + this.MAX + ' quick tools, from the top of the list. Drag one by its handle to move it. Everything here is also in the note\'s ⋯ menu.' },
      { card: [{ label: 'Reset to the standard quick tools', onClick: () => { delete P.quickTools; App.savePrefs(); UI.pageRefresh(); } }, { label: 'Put the bubble back at the top', onClick: () => { delete P.quickY; App.savePrefs(); this.place(); UI.toast('The bubble is back at the top'); } }] }] };
  },
};
