/* Phones: the text toolbar no longer scrolls sideways. It keeps a few pinned tools (the first six of the toolbar's order,
   Customise toolbar changes them) and an "All tools" button at its right end that opens the ribbon: a see-through card
   over the note with every tool in labelled rows. A tool with its own options opens its card in front of the ribbon.
   Nothing here takes focus, so selected text stays selected and the keyboard stays up. A tap outside closes the top
   card first (a tool's own card, then the ribbon) and only that: it never lands on the note. Global: Ribbon */
const Ribbon = {
  PINS: 6,
  // the ribbon's rows (toolbar unit ids); a unit in none of them and not pinned goes under More
  GROUPS: [['Text', ['style', 'size', 'font', 'tcolor', 'hcolor', 'spacing']], ['Format', ['bold', 'italic', 'underline', 'strike', 'sup', 'sub', 'painter', 'clear']],
    ['Paragraph', ['todo', 'ol', 'ul', 'align', 'indent', 'outdent']], ['Insert', ['link', 'image', 'table', 'hr', 'stamp']], ['More', ['mic', 'ai']]],
  DEFAULT_PINS: ['undo', 'redo', 'bold', 'tcolor', 'hcolor', 'ul'],
  _card: null, _back: null, _clones: [], _units: null, _pinned: [],
  phone() { return !!(window.matchMedia && matchMedia('(max-width: 760px)').matches); },

  /* Keyboard rules (touch screens): the text toolbar, All tools and the tool cards never bring the keyboard up, and using
     them puts it away, so a card is never hidden behind it and the note stays in view. It comes back only when the
     note's text is tapped or pressed (a caret, a selection). inputmode none keeps the browser from showing it while the
     text keeps its focus and selection; the Android side hides it at once. */
  /* The keyboard on phones (touch only):
     - Touching the toolbar, All tools or a card sends the keyboard away and keeps it away (kbAway). A tool touched while
       the keyboard was up still works with that one tap: the toolbar slides down under the finger as the keyboard goes,
       so the finger lifts somewhere else and the browser drops the tap; the tool is then used all the same (_pend).
     - Touching the text never brings the keyboard up under the finger (the app): it waits until the finger has lifted
       and no second tap follows (a double tap selects a word), as in Samsung Notes, then comes up and the cursor or the
       selection is moved above it and the toolbar (Editor.revealSel). Android reports the finger (QX_finger), also the
       lift after a long press that became a selection, which the page itself never hears about. */
  kbInit() {
    if (this._kbInit) return; this._kbInit = true;
    if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) return;
    this.tipInit();
    const BAR = '#textBar, .ribbon, .rb-back, .rb-live, .sp.bubble, .qk';
    const fire = () => { const p = this._pend; this._pend = null; if (p && p.btn.isConnected && !p.btn.disabled) p.btn.click(); };
    document.addEventListener('pointerdown', e => {
      const t = e.target; if (!t || !t.closest) return;
      this._pend = null;
      if (t.closest(BAR)) {
        const b = t.closest('button');
        if (b && this.kbIsUp()) this._pend = { btn: b, x: e.clientX, y: e.clientY, at: performance.now() };
        this.kbAway();
      } else if (t.closest('.page .txt')) this.kbTouch(e);
    }, true);
    document.addEventListener('pointermove', e => { const p = this._pend; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 24) this._pend = null; }, true);
    // the tap that the moving toolbar dropped: if the click lands anywhere but that tool, the tool is used instead
    document.addEventListener('click', e => {
      const p = this._pend; if (!p) return;
      if (e.target && e.target.closest && e.target.closest('button') === p.btn) { this._pend = null; return; }
      e.preventDefault(); e.stopImmediatePropagation(); fire();
    }, true);
    const lift = () => { const p = this._pend; if (!p) return; if (performance.now() - p.at > 440) { this._pend = null; return; } setTimeout(() => { if (this._pend === p) fire(); }, 80); };
    document.addEventListener('pointerup', lift, true);
    document.addEventListener('pointercancel', lift, true);
    window.QX_finger = d => { this._native = true; this._finger = d === 1 || d === '1'; if (this._finger) clearTimeout(this._kbT); else this.kbLift(); };
    const up = e => { if (!this._native && e.pointerType !== 'mouse' && e.type === 'pointerup') { this._finger = false; this.kbLift(); } };
    document.addEventListener('pointerup', up, true);
  },
  kbIsUp() { const k = window.Editor && Editor._kbNative; return !!(k && k.up); },
  /* the keyboard waits for the finger only in the app (it brings it up itself); a browser keeps its own way */
  kbCanWait() { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && window.QuillixNative && QuillixNative.showKeyboard); },
  kbTouch(e) {
    if (e.pointerType === 'mouse') return;
    clearTimeout(this._kbT);
    if (this.kbIsUp() || !this.kbCanWait()) { this._gate = false; this.kbBack(); return; }
    this._gate = true;
    for (const t of document.querySelectorAll('.page .txt')) t.setAttribute('inputmode', 'none');
    // Android's "finger down" and "lifted" and the page's own touch can arrive in either order: if the lift was already
    // reported (a quick tap), the wait starts now; without the Android side, the page's own lift is used
    if (this._native ? !this._finger : false) this.kbLift(); else if (!this._native) this._finger = true;
  },
  kbLift() {
    if (!this._gate) return;
    clearTimeout(this._kbT);
    this._kbT = setTimeout(() => {
      if (this._finger || !this._gate) return;
      this._gate = false;
      const a = document.activeElement, inText = !!(a && a.isContentEditable && a.closest('.page'));
      if (!inText) { if (!this.kbHeld) this.kbBack(); return; }   // the tap did not end in the text (a link, a tick box)
      this.kbBack();
      setTimeout(() => QuillixNative.showKeyboard(), 30);
      // once it is up (or has not come within a second), the cursor or the selection's end is brought above it
      const t0 = performance.now(), wait = () => { if (this.kbIsUp() || performance.now() - t0 > 1000) setTimeout(() => window.Editor && Editor.revealSel && Editor.revealSel(), 120); else requestAnimationFrame(wait); };
      requestAnimationFrame(wait);
    }, 320);
  },
  /* Touch: holding a tool's button shows its name in a small label for a moment, without using the tool (the tap that
     the hold would end in is dropped). Also set up from kbInit, for every tool of the toolbar, the ribbon and the brush. */
  tipInit() {
    const SEL = '#textBar button, #drawBar button, .ribbon button.rb-tool, .rb-live button';
    let timer = 0, startX = 0, startY = 0, held = null;
    const clear = () => { clearTimeout(timer); timer = 0; };
    document.addEventListener('pointerdown', e => {
      this.tipHide(); clear(); held = null;   // a hold that ended without a click never eats the next tap
      if (e.pointerType === 'mouse') return;
      const b = e.target && e.target.closest && e.target.closest(SEL); if (!b) return;
      startX = e.clientX; startY = e.clientY;
      timer = setTimeout(() => { timer = 0; held = b; this.tipShow(b); }, 450);
    }, true);
    document.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) clear(); }, true);
    document.addEventListener('pointerup', clear, true);
    document.addEventListener('pointercancel', clear, true);
    // the tap a hold ends in does nothing; the system's own long-press menu is kept away from the buttons
    document.addEventListener('click', e => { if (held && e.target && e.target.closest && e.target.closest(SEL) === held) { e.preventDefault(); e.stopImmediatePropagation(); } held = null; }, true);
    document.addEventListener('contextmenu', e => { if (e.target && e.target.closest && e.target.closest(SEL)) e.preventDefault(); }, true);
  },
  tipShow(b) {
    const label = (b.getAttribute('aria-label') || b.title || '').replace(/\s*\(.*\)$/, ''); if (!label) return;
    const tip = h('div.tb-tip', { role: 'tooltip' }, label); document.body.append(tip);
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, th = tip.offsetHeight;
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)), above = r.top - th - 8;
    tip.style.left = Math.round(x) + 'px'; tip.style.top = Math.round(above > 8 ? above : r.bottom + 8) + 'px';
    if (navigator.vibrate) try { navigator.vibrate(8); } catch (x) { /* not allowed */ }
    this._tip = tip; this._tipT = setTimeout(() => this.tipHide(), 1600);
  },
  tipHide() { clearTimeout(this._tipT); if (this._tip) { this._tip.remove(); this._tip = null; } },
  kbAway() {
    this.kbHeld = true;
    for (const t of document.querySelectorAll('.page .txt')) t.setAttribute('inputmode', 'none');
    const n = window.QuillixNative; if (n && n.hideKeyboard) n.hideKeyboard().catch(() => {});
  },
  kbBack() {
    if (!this.kbHeld && !document.querySelector('.page .txt[inputmode]')) return; this.kbHeld = false;
    for (const t of document.querySelectorAll('.page .txt[inputmode]')) t.removeAttribute('inputmode');
  },
  isOpen() { return !!this._card; },

  /* lays out the phone text toolbar: mode switch, the pinned tools, the All tools button */
  layout(ed, bar, units, list) {
    this.close();
    this._units = units;
    this._pinned = list.slice(0, this.PINS).map(u => u.id);
    const pins = h('div.tpins');
    for (const u of list.slice(0, this.PINS)) pins.append(...u.els);
    this.$btn = h('button.tb.rb-btn', { type: 'button', title: 'All tools', 'aria-label': 'All tools', 'aria-expanded': 'false', html: ico('grid', 22),
      onpointerdown: e => e.preventDefault(), onclick: () => this.isOpen() ? this.close() : this.open() });
    bar.textContent = ''; bar._scroller = null;
    bar.append(ed.quickGroup('txt'), pins, this.$btn);
    this.watchLive();
  },

  /* A tool that keeps going after its tap and is not pinned shows just above the toolbar's right end while it is on, so
     it can be used without the ribbon in the way: Copy formatting (copy the look, select other text, tap the brush). The
     ribbon closes when it starts, since the note has to be reachable to select the text. */
  watchLive() {
    const b = Tools.$painter;
    if (this._liveMo) { this._liveMo.disconnect(); this._liveMo = null; }
    this.live();
    if (!b || this._pinned.includes('painter')) return;
    this._liveMo = new MutationObserver(() => this.live()); this._liveMo.observe(b, { attributes: true, attributeFilter: ['class'] });
  },
  live() {
    const b = Tools.$painter, on = !!(b && Tools.paint && !this._pinned.includes('painter') && Ribbon.phone() && Editor.mode === 'text');
    if (on && !this._live) {
      this.close();
      this._live = h('div.rb-live', { onpointerdown: e => e.preventDefault() }, b);
      document.body.append(this._live);
      this._livePlace = () => this.placeLive();
      window.addEventListener('resize', this._livePlace); if (window.visualViewport) visualViewport.addEventListener('resize', this._livePlace);
      this._liveRo = new ResizeObserver(this._livePlace); this._liveRo.observe(Editor.$textBar); this._liveMo2 = this.kbWatch(this._livePlace);
      this.placeLive();
    } else if (!on && this._live) {
      this._live.remove(); this._live = null;
      window.removeEventListener('resize', this._livePlace); if (window.visualViewport) visualViewport.removeEventListener('resize', this._livePlace);
      if (this._liveRo) { this._liveRo.disconnect(); this._liveRo = null; }
      if (this._liveMo2) { this._liveMo2.disconnect(); this._liveMo2 = null; }
    }
  },
  placeLive() {
    if (!this._live) return;
    const bar = Editor.$textBar.getBoundingClientRect();
    this._live.style.bottom = Math.max(8, innerHeight - bar.top + 8) + 'px';
    this._live.style.display = bar.height ? '' : 'none';   // the toolbar is hidden (reading, focus mode)
  },

  /* the copy of a tool shown in the ribbon: looks like the toolbar's own button and taps it */
  clone(orig) {
    const c = orig.cloneNode(true);
    c.removeAttribute('id'); c.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    c.classList.add('rb-tool'); c._orig = orig;
    c.addEventListener('pointerdown', e => e.preventDefault());
    c.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); orig.click(); this.syncSoon(); });
    this._clones.push(c);
    return c;
  },
  extra(icon, label, fn) {
    return h('button.tb.rb-tool', { type: 'button', title: label, 'aria-label': label, html: ico(icon, 22), onpointerdown: e => e.preventDefault(), onclick: e => { e.stopPropagation(); fn(); } });
  },

  open() {
    if (this._card || !this._units) return;
    const byId = new Map(this._units.map(u => [u.id, u])), used = new Set(this._pinned);
    const rows = [];
    for (const [name, ids] of this.GROUPS) {
      const tools = [];
      for (const id of ids) { const u = byId.get(id); if (u) { used.add(id); tools.push(...u.els.map(e => this.clone(e))); } }
      if (name === 'More') {
        for (const u of this._units) if (!used.has(u.id)) tools.push(...u.els.map(e => this.clone(e)));   // e.g. undo and redo once taken off the toolbar
        tools.push(this.extra('search', 'Find and replace', () => { this.close(); Find.open(); }), this.extra('sigma', 'Word count', () => Tools.wcDetails()),
          this.extra('settings', 'Customise toolbar', () => { this.close(); Editor.customizeBar('txt'); }));
      }
      if (tools.length) rows.push(h('div.rb-label', name), h('div.rb-row', tools));
    }
    // a tap on the ribbon itself, between the tools, closes a tool's own card (the card's own outside tap does that)
    const card = h('div.ribbon', { role: 'dialog', 'aria-label': 'All tools', onpointerdown: e => { if (!e.target.closest('input,textarea')) e.preventDefault(); } },
      h('div.rb-head', h('span', 'All tools')), this._body = h('div.rb-body', rows));
    // everything above the toolbar: a tap there closes the top card and goes no further (the note keeps its selection)
    const back = h('div.rb-back', { 'aria-hidden': 'true', onpointerdown: e => {
      e.preventDefault(); e.stopPropagation();
      if (ColorPicker._pop || ColorPicker._closedBy === e) return;   // this same tap just closed a tool's card
      this.close();
    } });
    document.body.append(back, card);
    this._back = back; this._card = card;
    this.$btn.classList.add('on'); this.$btn.setAttribute('aria-expanded', 'true');
    this._place = () => this.place(); this._sel = () => this.syncSoon();
    window.addEventListener('resize', this._place); if (window.visualViewport) visualViewport.addEventListener('resize', this._place);
    document.addEventListener('selectionchange', this._sel);
    this._ro = new ResizeObserver(this._place); this._ro.observe(Editor.$textBar);
    // the keyboard coming or going moves the toolbar without resizing anything (--kb on the page, the kb class)
    this._kbMo = this.kbWatch(this._place);
    this.place(); this.sync();
    this.tellNative(true);
  },
  // Android keeps its own Cut / Copy menu (it floats over the selected text) hidden while the ribbon is open
  tellNative(on) { const n = window.QuillixNative; if (n && n.toolsOpen) n.toolsOpen(on).catch(() => {}); },

  /* sits just above the toolbar; at most about 60% of the room between the top bar and the toolbar, the rest scrolls */
  place() {
    const card = this._card; if (!card) return;
    const bar = Editor.$textBar.getBoundingClientRect(), topBar = document.getElementById('edBar'), H = innerHeight;
    const top = topBar && topBar.offsetParent ? topBar.getBoundingClientRect().bottom : 0;
    this._back.style.bottom = Math.max(0, H - bar.top) + 'px';
    card.style.bottom = Math.max(8, H - bar.top + 8) + 'px';
    const head = card.firstChild.offsetHeight || 34;
    this._body.style.maxHeight = Math.max(96, Math.round((bar.top - top - 16) * 0.6) - head) + 'px';
    // a tool's card in front of it moves with it
    const pop = ColorPicker._pop, b = pop && pop.box.classList.contains('bubble') && this.bubble(pop.anchor, pop.box);
    if (b) this.placeBubble(pop.box, b);
  },
  /* the toolbar moves when the keyboard comes or goes, and not always with a resize or a change the page can watch (seen
     on the S25: the keyboard coming back for a tool's tap left the ribbon behind it), so while open its place is checked
     a few times a second as well; returns something with disconnect() */
  kbWatch(fn) {
    const mo = new MutationObserver(() => fn());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] }); mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    let last = null;
    const iv = setInterval(() => { const t = Math.round(Editor.$textBar.getBoundingClientRect().top); if (t !== last) { last = t; fn(); } }, 120);
    return { disconnect() { mo.disconnect(); clearInterval(iv); } };
  },
  /* A tool's card from the phone toolbar or the ribbon is a speech bubble, the same width every time (the ribbon's,
     less a margin), pointing at the tool it came from. Like a right-click menu it opens downward when there is room
     below the tool (over the ribbon's lower rows), else upward; it never goes past the top bar or the toolbar. */
  bubble(anchor, box) {
    if (!anchor || !this.phone() || !Editor.$textBar) return null;
    const c = this.cloneOf(anchor), inBar = !c && anchor.closest && anchor.closest('#textBar');
    if (!c && !inBar) return null;
    const rect = (c || anchor).getBoundingClientRect(); if (!rect.width) return null;
    const topBar = document.getElementById('edBar'), rb = this._card && this._card.getBoundingClientRect();
    const top = (topBar && topBar.offsetParent ? topBar.getBoundingClientRect().bottom : 0) + 8, bottom = Editor.$textBar.getBoundingClientRect().top - 8;
    const left = rb ? rb.left + 8 : 12, width = rb ? rb.width - 16 : Math.min(innerWidth - 24, 536);
    // a list card from the ribbon (style, size, font, spacing, alignment) opens beside its tool, as tall as the ribbon,
    // on the side with room, so the rest of the tools stay in view; colour cards need the width and stay above or below
    if (c && rb && box && !box.classList.contains('sp-color') && box.querySelector('.sp-items,.sz-cols,.sp-iconrow')) {
      const want = box.classList.contains('sp-slim') ? 184 : box.querySelector('.sp-iconrow') ? 168 : 196, gap = 12;
      const roomR = rb.right - 8 - (rect.right + gap), roomL = rect.left - gap - (rb.left + 8);
      const side = roomR >= want ? 'r' : roomL >= want ? 'l' : roomR >= roomL ? 'r' : 'l', room = side === 'r' ? roomR : roomL;
      if (room >= 140) { const w = Math.min(want, room); return { rect, side, top: rb.top + 8, bottom: rb.bottom - 8, width: w, left: Math.round(side === 'r' ? rect.right + gap : rect.left - gap - w) }; }
    }
    // a slim card (font size) keeps its own narrow width, centred on its tool as far as the room allows
    if (box && box.classList.contains('sp-slim')) { const w = 184; return { rect, top, bottom, width: w, left: Math.round(Math.max(left, Math.min(left + width - w, rect.left + rect.width / 2 - w / 2))) }; }
    return { rect, top, bottom, left, width };
  },
  placeBubble(box, b) {
    box.style.width = b.width + 'px';
    box.classList.toggle('side', !!b.side); box.classList.toggle('side-r', b.side === 'r'); box.classList.toggle('side-l', b.side === 'l');
    if (b.side) {
      box.classList.remove('up', 'down');
      const h = Math.round(b.bottom - b.top), cy = b.rect.top + b.rect.height / 2;
      box.style.height = h + 'px'; box.style.left = b.left + 'px'; box.style.top = Math.round(b.top) + 'px';
      box.style.setProperty('--taily', Math.round(Math.max(22, Math.min(h - 22, cy - b.top))) + 'px');
      return;
    }
    box.style.height = '';
    const lists = [...box.querySelectorAll('.sp-items, .sz-col')]; for (const l of lists) l.style.maxHeight = '';
    let bh = box.offsetHeight; const r = b.rect, gap = 12;
    const below = b.bottom - (r.bottom + gap), above = (r.top - gap) - b.top;
    const down = bh <= below || (bh > above && below > above);
    // no room either way (keyboard up): the side with more room, and a list in it scrolls instead of covering the tool
    const room = down ? below : above;
    if (bh > room && lists.length) { const cut = bh - room; for (const l of lists) l.style.maxHeight = Math.max(76, l.offsetHeight - cut) + 'px'; bh = box.offsetHeight; }
    let y = down ? r.bottom + gap : r.top - gap - bh;
    y = Math.max(b.top, Math.min(b.bottom - bh, y));
    box.style.left = b.left + 'px'; box.style.top = Math.round(y) + 'px';
    box.classList.toggle('down', down); box.classList.toggle('up', !down);
    box.style.setProperty('--tail', Math.round(Math.max(24, Math.min(b.width - 24, r.left + r.width / 2 - b.left))) + 'px');
  },
  /* the ribbon's top edge, for a tool's card shown in front of it */
  rect() { return this._card ? this._card.getBoundingClientRect() : null; },
  cloneOf(orig) { return this._clones.find(c => c._orig === orig) || null; },

  /* the copies show what their buttons show (bold lit, the size, the colour, the brush ready...) */
  sync() {
    for (const c of this._clones) {
      const o = c._orig;
      c.className = o.className + ' rb-tool';
      if (c.innerHTML !== o.innerHTML) c.innerHTML = o.innerHTML;
      c.style.cssText = o.style.cssText;
      c.title = o.title; c.setAttribute('aria-label', o.getAttribute('aria-label') || o.title || '');
      if (o.hasAttribute('aria-pressed')) c.setAttribute('aria-pressed', o.getAttribute('aria-pressed'));
    }
  },
  syncSoon() { if (!this._card || this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this.sync(); }); },

  close() {
    if (!this._card) return;
    if (ColorPicker._pop) ColorPicker.closePopover();
    this._card.remove(); this._back.remove(); this._card = this._back = this._body = null;
    cancelAnimationFrame(this._raf); this._raf = 0;
    window.removeEventListener('resize', this._place); if (window.visualViewport) visualViewport.removeEventListener('resize', this._place);
    document.removeEventListener('selectionchange', this._sel);
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    if (this._kbMo) { this._kbMo.disconnect(); this._kbMo = null; }
    this._clones = [];
    this.tellNative(false);
    if (this.$btn) { this.$btn.classList.remove('on'); this.$btn.setAttribute('aria-expanded', 'false'); }
  },

  /* the phone text toolbar keeps its own order (the computer's stays as it is): the pinned tools start as undo, redo,
     bold, font colour, highlight and bullets */
  cfg(saved) { return saved && saved.order ? saved : Object.assign({}, saved || {}, { order: this.DEFAULT_PINS.slice() }); },
};
