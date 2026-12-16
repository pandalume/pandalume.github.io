/* Getting around quickly:
   - In a note: once you have scrolled into it, a small "go to top" button appears at the bottom right, with "go to
     bottom" under it until you are near the end. It shows while you scroll and fades a couple of seconds after you
     stop, so it never sits over your writing. With the keyboard down it keeps your typing position; while you are
     typing (keyboard up) it also moves the caret to the very start or end, because Android scrolls back to the caret
     after every tap while the keyboard is up - so that is where you carry on writing. With the keyboard put away but
     the text still active, a tap would bring the keyboard back (and jump to the caret), so the button lets go of the
     text first.
   - The notes list: a "Top" button appears once you are well down a long list.
   - A long note opens where you left off on this device (kept here only, for the last 200 notes; never synced).
   - Computers: Home and End jump to the top or bottom when you are not typing.
   Only opacity and transform animate; scroll handling runs at most once a frame and every timer is cleared. */
const Nav = {
  KEY: () => QX.key('qx.place'), MAX: 200, IDLE: 2200,
  init() {
    const ed = document.getElementById('editor'), sc = document.getElementById('docScroll');
    const mk = (cls, label, icon, fn) => { const b = h('button.jump-b' + cls, { type: 'button', 'aria-label': label, title: label }); b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="' + icon + '"/></svg>'; b.addEventListener('pointerdown', e => { e.preventDefault(); const a = document.activeElement; if (e.pointerType === 'touch' && a && a.isContentEditable && !document.body.classList.contains('kb')) a.blur(); }); b.addEventListener('click', fn); return b; };   // pointerdown: keep the caret where it is (keyboard put away: let go of the text, see above)
    this.$jump = h('div#jumpNav.jump', { 'aria-hidden': 'true' },
      this.$up = mk('.up', 'Go to top', 'M12 19V5M5 12l7-7 7 7', () => this.to(sc, 0)),
      this.$down = mk('.down', 'Go to bottom', 'M12 5v14M5 12l7 7 7-7', () => this.to(sc, sc.scrollHeight)));
    ed.appendChild(this.$jump);
    sc.addEventListener('scroll', () => this.onScroll(sc, this.$jump, () => this.placeNote(sc)), { passive: true });
    const main = document.getElementById('main'), list = document.getElementById('list');
    this.$top = h('button#listTop.jump-pill', { type: 'button', 'aria-label': 'Back to top', title: 'Back to top', 'aria-hidden': 'true' });
    this.$top.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg><span>Top</span>';
    this.$top.addEventListener('click', () => this.to(list, 0));
    main.appendChild(this.$top);
    list.addEventListener('scroll', () => this.onScroll(list, this.$top, () => this.placeList(list)), { passive: true });
    document.addEventListener('keydown', e => this.key(e));
    document.addEventListener('touchstart', () => { this._jt = 0; }, { capture: true, passive: true });   // a new touch: stop finishing a jump
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.remember(); });
  },
  /* one check per frame: show the control while scrolling (if it applies here), hide it after a pause */
  onScroll(sc, el, place) {
    if (el._raf) return;
    el._raf = requestAnimationFrame(() => {
      el._raf = 0;
      const show = place();
      el.classList.toggle('on', show); el.setAttribute('aria-hidden', show ? 'false' : 'true');
      clearTimeout(el._idle);
      if (show) el._idle = setTimeout(() => { if (!el.matches(':hover')) { el.classList.remove('on'); el.setAttribute('aria-hidden', 'true'); } }, this.IDLE);
    });
  },
  placeNote(sc) {
    const vh = sc.clientHeight, top = sc.scrollTop, max = sc.scrollHeight - vh;
    if (!Editor.note || max < vh * 0.6 || top < vh * 0.5) return false;          // short note, or still near the top
    this.$down.classList.toggle('gone', top > max - vh * 0.5);                     // near the end: only "go to top"
    const ed = sc.parentElement.getBoundingClientRect(), r = this.seen(sc);
    this.$jump.style.setProperty('--jb-bottom', Math.max(0, ed.bottom - r.bottom) + 14 + 'px');
    this.$jump.style.setProperty('--jb-right', (sc.offsetWidth - sc.clientWidth) + 12 + 'px');
    return true;
  },
  /* the part of the note really in view: with text selected the note runs behind the bars (Editor.selectAssist) */
  seen(sc) {
    const r = sc.getBoundingClientRect(), $ = id => document.getElementById(id), up = $('edBar');
    const mid = (r.top + r.bottom) / 2, lows = ['textBar', 'drawBar', 'pageBar', 'recBar', 'playBar'].map($).filter(e => e && e.offsetParent).map(e => e.getBoundingClientRect().top).filter(y => y > mid);   // bars below (on a wide screen the toolbar is at the top)
    return { top: Math.max(r.top, up && up.offsetParent ? up.getBoundingClientRect().bottom : r.top), bottom: Math.min(r.bottom, ...lows) };
  },
  placeList(list) { return !document.getElementById('home').classList.contains('hidden') && list.scrollTop > list.clientHeight * 1.5; },
  /* long jumps leap most of the way at once and glide only the last screen, so even a very long note takes a moment */
  to(sc, y) {
    const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    y = Math.max(0, Math.min(y, sc.scrollHeight - sc.clientHeight));
    if (window.Editor) Editor._viewGen = (Editor._viewGen || 0) + 1;   // cancels a pending "keep my place" correction
    const typing = sc.id === 'docScroll' && this.typing();
    if (typing) this.caretTo(y > sc.scrollTop ? 'end' : 'start');
    const near = sc.clientHeight * 1.2;
    if (!still && Math.abs(y - sc.scrollTop) > near * 2) sc.scrollTop = y > sc.scrollTop ? y - near : y + near;
    sc.scrollTo({ top: y, behavior: still ? 'auto' : 'smooth' });
    if (!typing) return;
    // Android's own scroll to the caret lands a moment after the tap and stops the glide; finish it once that has
    // happened (unless a new touch came first)
    const jt = this._jt = (this._jt || 0) + 1;
    for (const ms of [120, 320]) setTimeout(() => { if (this._jt === jt && Math.abs(sc.scrollTop - y) > 2) sc.scrollTo({ top: y, behavior: still ? 'auto' : 'smooth' }); }, ms);
  },
  /* typing on a phone: a text box is active and the on-screen keyboard is up */
  typing() { const a = document.activeElement; return !!(a && a.isContentEditable && document.body.classList.contains('kb')); },
  caretTo(where) {
    const pages = Editor.doc && Editor.doc.pages; if (!pages || !pages.length) return;
    const e = Editor.els.get(pages[where === 'end' ? pages.length - 1 : 0].id); if (!e || !e.txt || !e.txt.isContentEditable) return;
    if (where === 'end') { Editor.caretToEnd(e.txt); return; }
    e.txt.focus({ preventScroll: true });
    const first = document.createTreeWalker(e.txt, NodeFilter.SHOW_TEXT).nextNode(), r = document.createRange();
    if (first) r.setStart(first, 0); else r.selectNodeContents(e.txt);
    r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); Editor.activeTxt = e.txt;
  },
  hide() { for (const el of [this.$jump, this.$top]) if (el) { clearTimeout(el._idle); el.classList.remove('on'); el.setAttribute('aria-hidden', 'true'); } },
  /* computers: Home / End when not typing (inside text, the keys move the caret as usual) */
  key(e) {
    if (!(e.key === 'Home' || e.key === 'End') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (document.querySelector('.modal-back:not(.out), .sheet-back:not(.out), .spage')) return;
    const sc = Editor.note ? document.getElementById('docScroll') : document.getElementById('list');
    e.preventDefault(); this.to(sc, e.key === 'Home' ? 0 : sc.scrollHeight);
  },
  /* where you were in a note, kept per note on this device: the page at the top of the screen and how far into it */
  places() { try { return JSON.parse(localStorage.getItem(this.KEY()) || '{}') || {}; } catch (e) { return {}; } },
  remember() {
    try {
      if (!Editor.note || !Editor.doc) return;
      const sc = Editor.$scroll, id = Editor.note.id, m = this.places();
      if (sc.scrollTop < sc.clientHeight * 0.3) delete m[id];
      else {
        const sr = this.seen(sc); let at = null;
        Editor.doc.pages.forEach((p, i) => { const e = Editor.els.get(p.id); if (!e || at) return; const r = e.el.getBoundingClientRect(); if (r.bottom > sr.top) at = { i, f: Math.max(0, Math.min(1, (sr.top - r.top) / (r.height || 1))) }; });
        if (at) m[id] = { i: at.i, f: +at.f.toFixed(4), t: Date.now() };
      }
      const ids = Object.keys(m); if (ids.length > this.MAX) ids.sort((a, b) => m[a].t - m[b].t).slice(0, ids.length - this.MAX).forEach(k => delete m[k]);
      localStorage.setItem(this.KEY(), JSON.stringify(m));
    } catch (e) { /* storage off: notes simply open at the top */ }
  },
  restore(id) {
    const at = this.places()[id]; if (!at || !Editor.note || Editor.note.id !== id) return;
    const p = Editor.doc.pages[Math.min(at.i, Editor.doc.pages.length - 1)], e = p && Editor.els.get(p.id); if (!e) return;
    const sc = Editor.$scroll, sr = this.seen(sc), r = e.el.getBoundingClientRect(); Editor._viewGen = (Editor._viewGen || 0) + 1;
    sc.scrollTop += (r.top - sr.top) + at.f * r.height;
  },
  forget(id) { try { const m = this.places(); if (m[id]) { delete m[id]; localStorage.setItem(this.KEY(), JSON.stringify(m)); } } catch (e) { } }
};
