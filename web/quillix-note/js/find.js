/* Quillix Note: find and replace in the open note (global: Find).
   A bar under the note's top bar: type a word or several (spaces match any spacing, also across bold or coloured
   parts of a line, never across lines), every match is marked, the current one stronger, with a count and up / down.
   Options: match case, whole words. Replace: the current match, or all of them at once (one tap undoes them all).
   Opened from ⋯ › Find and replace, or Ctrl+F / Ctrl+H on a keyboard; Enter = next, Shift+Enter = previous, Esc closes.
   Only typed text is searched (handwriting has its own search in the notes list). Replacing uses the browser's own
   editing, so Undo works as for typing. */
const Find = {
  el: null, open_: false, matches: [], cur: -1, opt: { case: false, word: false }, replaceOn: false, _t: 0,

  init() {
    document.addEventListener('keydown', e => {
      if (!Editor.note || document.getElementById('editor').classList.contains('hidden') || document.querySelector('.modal-back:not(.out)')) return;
      const k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'f' || k === 'h')) { e.preventDefault(); this.open(k === 'h'); }
      else if (this.open_ && (k === 'f3' || ((e.ctrlKey || e.metaKey) && k === 'g'))) { e.preventDefault(); this.go(e.shiftKey ? -1 : 1); }
    });
    // the note changed while the bar is open: the matches follow
    document.addEventListener('input', e => { if (this.open_ && e.target && e.target.closest && e.target.closest('.txt')) this.later(); }, true);
  },

  build() {
    const btn = (cls, label, icon, fn) => h('button.tb.' + cls, { type: 'button', 'aria-label': label, title: label, html: ico(icon, 20), onpointerdown: e => e.preventDefault(), onclick: fn });
    const chip = (cls, label, fn) => h('button.fb-chip.' + cls, { type: 'button', 'aria-pressed': 'false', onpointerdown: e => e.preventDefault(), onclick: fn }, label);
    this.$q = h('input.fb-q', { type: 'search', placeholder: 'Find in note', 'aria-label': 'Find in note', autocomplete: 'off', enterkeyhint: 'search', spellcheck: 'false' });
    this.$r = h('input.fb-r', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', autocomplete: 'off', enterkeyhint: 'done', spellcheck: 'false' });
    this.$count = h('span.fb-count', { 'aria-live': 'polite' });
    this.$case = chip('fb-case', 'Match case', () => { this.opt.case = !this.opt.case; this.sync(); this.run(true); });
    this.$word = chip('fb-word', 'Whole words', () => { this.opt.word = !this.opt.word; this.sync(); this.run(true); });
    this.$rep = chip('fb-rep', 'Replace', () => { this.replaceOn = !this.replaceOn; this.sync(); if (this.replaceOn) this.$r.focus(); });
    this.$repRow = h('div.fb-row.fb-reprow', this.$r,
      h('button.fb-btn', { type: 'button', onpointerdown: e => e.preventDefault(), onclick: () => this.replaceOne() }, 'Replace'),
      h('button.fb-btn.primary', { type: 'button', onpointerdown: e => e.preventDefault(), onclick: () => this.replaceAll() }, 'Replace all'));
    this.el = h('div#findBar.findbar', { role: 'search' },
      h('div.fb-row', this.$q, this.$count, btn('fb-prev', 'Previous match', 'up', () => this.go(-1)), btn('fb-next', 'Next match', 'down', () => this.go(1)), btn('fb-close', 'Close find', 'x', () => this.close())),
      h('div.fb-row.fb-opts', this.$case, this.$word, this.$rep),
      this.$repRow);
    this.$q.addEventListener('input', () => this.later(true));
    const keys = (e, enter) => { if (e.key === 'Escape') { e.preventDefault(); this.close(); } else if (e.key === 'Enter') { e.preventDefault(); enter(e); } };
    this.$q.addEventListener('keydown', e => keys(e, ev => this.go(ev.shiftKey ? -1 : 1)));
    this.$r.addEventListener('keydown', e => keys(e, () => this.replaceOne()));
    document.getElementById('edBar').after(this.el);
  },
  sync() {
    this.$case.setAttribute('aria-pressed', String(this.opt.case)); this.$word.setAttribute('aria-pressed', String(this.opt.word));
    const can = this.editable(); if (!can) this.replaceOn = false;
    this.$rep.hidden = !can; this.$rep.setAttribute('aria-pressed', String(this.replaceOn)); this.$repRow.hidden = !this.replaceOn;
  },
  editable() { return !Editor.reading; },

  open(replace) {
    if (!this.el) this.build();
    // a short selection in the note is what to look for
    const s = getSelection(), sel = s.rangeCount && !s.isCollapsed && s.anchorNode && s.anchorNode.parentElement && s.anchorNode.parentElement.closest('.txt') ? s.toString() : '';
    if (sel && sel.length <= 80 && !/\n/.test(sel.trim())) this.$q.value = sel.trim();
    if (replace) this.replaceOn = true;
    const was = this.open_; this.open_ = true; this.el.classList.add('on'); this.sync();
    if (!was) { this.el.classList.remove('in'); void this.el.offsetWidth; this.el.classList.add('in'); }
    (replace && this.$q.value ? this.$r : this.$q).focus(); if (!replace) this.$q.select();
    this.run(true);
  },
  close() {
    if (!this.open_) return; this.open_ = false; this.el.classList.remove('on', 'in'); this.matches = []; this.cur = -1; this.paint();
    if (document.activeElement && this.el.contains(document.activeElement)) document.activeElement.blur();
  },
  later(reset) { clearTimeout(this._t); this._t = setTimeout(() => this.run(reset), reset ? 120 : 250); },

  /* all the typed text of the note, in order: text pieces with where they start; a line break between lines */
  index() {
    const parts = []; let s = '';
    const blockOf = n => n.parentElement.closest('p,div,li,h1,h2,h3,blockquote,pre,td,th,.txt');
    for (const txt of Editor.$pages.querySelectorAll('.txt')) {
      s += '\n'; let lastBlock = null;
      const tw = document.createTreeWalker(txt, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: n => n.nodeType === 1 && n.getAttribute('contenteditable') === 'false' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      let node;
      while ((node = tw.nextNode())) {
        if (node.nodeType === 1) { if (node.tagName === 'BR') s += '\n'; continue; }   // a BR breaks the line
        if (!node.data) continue;
        const b = blockOf(node); if (lastBlock && b !== lastBlock) s += '\n'; lastBlock = b;
        parts.push({ n: node, at: s.length }); s += node.data;
      }
    }
    return { s, parts };
  },
  pattern(q) {
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[ \\t\\u00a0]+'), W = '[\\p{L}\\p{N}_]';
    try { return new RegExp(this.opt.word ? `(?<!${W})${esc}(?!${W})` : esc, 'g' + (this.opt.case ? '' : 'i') + 'u'); } catch (e) { return null; }
  },
  /* a piece of the index as a Range in the note */
  range(ix, a, b) {
    const find = pos => { let lo = 0, hi = ix.parts.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (ix.parts[m].at <= pos) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
    const i = find(a), j = find(b - 1); if (i < 0 || j < 0) return null;
    const pa = ix.parts[i], pb = ix.parts[j]; const r = document.createRange();
    r.setStart(pa.n, Math.min(a - pa.at, pa.n.data.length)); r.setEnd(pb.n, Math.min(b - pb.at, pb.n.data.length)); return r;
  },
  run(reset) {
    if (!this.open_) return;
    const q = this.$q.value.trim(), keep = this.matches[this.cur];
    this.matches = []; let at = -1;
    const re = q && this.pattern(q);
    if (re) {
      const ix = this.index(); let m;
      while ((m = re.exec(ix.s)) && this.matches.length < 5000) { if (!m[0].length) { re.lastIndex++; continue; } const r = this.range(ix, m.index, m.index + m[0].length); if (r) this.matches.push(r); }
      // the current match: the first one on screen (a new search), or the one nearest the last one (the note changed)
      if (this.matches.length) {
        if (!reset && keep) at = this.matches.findIndex(r => r.compareBoundaryPoints(Range.START_TO_START, keep) >= 0);
        if (at < 0 && reset) { const top = this.viewTop(); at = this.matches.findIndex(r => r.getBoundingClientRect().bottom > top); }
        if (at < 0) at = 0;
      }
    }
    this.cur = at; this.paint(); this.count(q);
    if (reset && at >= 0) this.reveal(this.matches[at]);
  },
  count(q) {
    const n = this.matches.length;
    this.$count.textContent = !q ? '' : n ? (this.cur + 1) + ' / ' + n + (n >= 5000 ? '+' : '') : 'None';
    this.el.classList.toggle('none', !!q && !n);
    this.el.querySelectorAll('.fb-prev,.fb-next').forEach(b => { b.disabled = n < 2 && !(n === 1 && this.cur < 0); });
    this.el.querySelectorAll('.fb-reprow .fb-btn').forEach(b => { b.disabled = !n; });
  },
  paint() {
    const HL = window.CSS && CSS.highlights && window.Highlight ? CSS.highlights : null; if (!HL) return;
    if (!this.open_ || !this.matches.length) { HL.delete('qx-find'); HL.delete('qx-find-cur'); return; }
    HL.set('qx-find', new Highlight(...this.matches.filter((_, i) => i !== this.cur)));
    if (this.cur >= 0) HL.set('qx-find-cur', new Highlight(this.matches[this.cur])); else HL.delete('qx-find-cur');
  },
  go(d) {
    if (!this.matches.length) return;
    this.cur = (this.cur + d + this.matches.length) % this.matches.length;
    this.paint(); this.count(this.$q.value.trim()); this.reveal(this.matches[this.cur]);
  },
  viewTop() { const b = this.el && this.open_ ? this.el.getBoundingClientRect().bottom : document.getElementById('edBar').getBoundingClientRect().bottom; return b; },
  /* the match brought into the part of the note that is really on screen (under the bars, above the keyboard) */
  reveal(r) {
    if (!r) return;
    const sc = Editor.$scroll, rect = r.getBoundingClientRect(), vv = window.visualViewport;
    const top = this.viewTop() + 8, scr = sc.getBoundingClientRect();
    const lows = ['textBar', 'pageBar'].map(id => document.getElementById(id)).filter(b => b && b.offsetParent !== null).map(b => b.getBoundingClientRect()).filter(b => b.top > (scr.top + scr.bottom) / 2 && b.height);
    const bottom = Math.min(scr.bottom, vv ? vv.offsetTop + vv.height : innerHeight, ...lows.map(b => b.top)) - 8;
    if (rect.top >= top && rect.bottom <= bottom) return;
    sc.scrollTop += rect.top - (top + (bottom - top) * 0.35);
    if (rect.left < scr.left || rect.right > scr.right) sc.scrollLeft += rect.left - (scr.left + scr.width / 2);
  },

  /* ---------- replacing ---------- */
  ensureText() { if (Editor.mode !== 'text') Editor.setMode('text'); },
  put(r, text) {
    const t = (r.startContainer.parentElement || r.startContainer).closest('.txt'); if (!t || !t.isContentEditable) return false;
    t.focus({ preventScroll: true }); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    return text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
  },
  back(input) { input.focus({ preventScroll: true }); },
  replaceOne() {
    if (!this.editable() || !this.matches.length) return;
    this.ensureText(); if (this.cur < 0) this.cur = 0;
    const r = this.matches[this.cur], keepAt = this.cur;
    if (!this.put(r, this.$r.value)) return;
    Editor.touch(); this.run(false);
    if (this.matches.length) { this.cur = Math.min(keepAt, this.matches.length - 1); this.paint(); this.count(this.$q.value.trim()); this.reveal(this.matches[this.cur]); }
    this.back(this.$r);
  },
  replaceAll() {
    if (!this.editable() || !this.matches.length) return;
    this.ensureText();
    const rs = this.matches.slice(), with_ = this.$r.value, before = [...Editor.$pages.querySelectorAll('.txt')].map(t => [t, t.innerHTML]);
    let n = 0;
    for (let i = rs.length - 1; i >= 0; i--) if (this.put(rs[i], with_)) n++;   // from the end, so the earlier matches stay where they are
    Editor.touch(); this.run(false); this.back(this.$r);
    UI.toast(n === 1 ? 'Replaced 1' : 'Replaced ' + n, 6000, { label: 'Undo', fn: () => {
      const t = before[0] && before[0][0]; if (t) t.focus({ preventScroll: true });
      for (let i = 0; i < n; i++) document.execCommand('undo');
      // should the browser not have kept every step, the note is put back as it was
      for (const [el, html] of before) if (el.isConnected && el.innerHTML !== html) el.innerHTML = html;
      Editor.touch(); this.run(false);
    } });
  },
};
Find.init();
