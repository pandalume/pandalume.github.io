/* Quillix Note note editor: pages, rich text layer, ink layers, history, gestures, recording, autosave.
   Global: Editor (singleton), SAN (HTML sanitiser). */

/* ---------- HTML sanitiser (used on paste and on every load, so synced/imported notes cannot inject script) ---------- */
const SAN = {
  tags: new Set('a b i u s strike strong em span div p br h1 h2 h3 ul ol li table thead tbody tr td th img hr blockquote sub sup font code pre video'.split(' ')),
  drop: new Set('script style iframe object embed link meta svg math form input button textarea select audio canvas noscript template base title head'.split(' ')),
  cssOk: new Set(['color', 'background-color', 'background', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align', 'font-family', 'width', 'height', 'display', 'margin', 'line-height']),
  cls: new Set(['todo', 'done', 'audio-chip']),
  clean(html) {
    const doc = new DOMParser().parseFromString('<body>' + (html || ''), 'text/html');
    const walk = node => {
      for (const ch of Array.from(node.childNodes)) {
        if (ch.nodeType === 3) continue;
        if (ch.nodeType !== 1) { ch.remove(); continue; }
        const t = ch.tagName.toLowerCase();
        if (SAN.drop.has(t)) { ch.remove(); continue; }
        walk(ch);
        if (!SAN.tags.has(t)) { while (ch.firstChild) node.insertBefore(ch.firstChild, ch); ch.remove(); continue; }
        for (const a of Array.from(ch.attributes)) {
          const n = a.name.toLowerCase(), v = a.value; let ok = false;
          if (n === 'href') ok = t === 'a' && /^(https?:|mailto:|tel:|quillix:note\/[\w-]+$)/i.test(v.trim());
          else if (n === 'src') ok = t === 'img' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v);
          else if (n === 'class') { const k = v.split(/\s+/).filter(c => SAN.cls.has(c)); if (k.length) { ch.setAttribute('class', k.join(' ')); ok = true; } }
          else if (n === 'style') {
            const keep = v.split(';').map(s => s.trim()).filter(s => {
              const i = s.indexOf(':'); if (i < 1) return false;
              const p = s.slice(0, i).trim().toLowerCase(), val = s.slice(i + 1).trim();
              return SAN.cssOk.has(p) && /^[\w\s#%.,()'"-]+$/.test(val) && !/url\(|expression|javascript/i.test(val);
            });
            if (keep.length) { ch.setAttribute('style', keep.join(';')); ok = true; }
          }
          else if (n === 'data-blob' || n === 'data-rec') ok = /^[\w-]{4,80}$/.test(v);
          else if (n === 'contenteditable') ok = v === 'false' && (ch.classList.contains('audio-chip') || ch.tagName === 'VIDEO');
          else if (['colspan', 'rowspan', 'width', 'height', 'alt', 'title', 'face', 'color', 'size', 'controls', 'preload'].includes(n)) ok = /^[\w\s#%.,-]{0,80}$/.test(v);
          if (!ok) ch.removeAttribute(a.name);
        }
        if (t === 'img' && !ch.getAttribute('src') && !ch.getAttribute('data-blob')) ch.remove();
        if (t === 'video') { if (!ch.getAttribute('data-blob')) { ch.remove(); continue; } ch.setAttribute('controls', ''); ch.setAttribute('preload', 'metadata'); ch.setAttribute('playsinline', ''); }
        if (t === 'a') { ch.setAttribute('rel', 'noopener noreferrer'); ch.setAttribute('target', '_blank'); }
      }
    };
    walk(doc.body);
    return doc.body.innerHTML;
  },
};

const Editor = {
  PAGE_W: 600, PAGE_H: 848, LAND_W: 848, LAND_H: 600,
  /* a page is portrait (600 wide) unless it carries its own width, which is how landscape pages work */
  pw(page) { return (page && page.w) || this.PAGE_W; },
  maxW() { return this.doc && this.doc.pages.length ? Math.max(this.PAGE_W, ...this.doc.pages.map(p => this.pw(p))) : this.PAGE_W; },
  autoMath: true,
  tool: { id: 'ballpoint', color: '#111111', size: 2.4, eraserMode: 'stroke', eraserSize: 26, shapeAssist: true },
  penCfg: {}, penOnly: false, zoom: 1, pinching: false, lastPenAt: 0, syncLimit: null, inkClip: null, seekMode: false,
  note: null, doc: null, key: null, layers: [], els: new Map(), hist: [], hp: 0, mode: 'text',
  urls: [], rec: null, audio: null, activeTxt: null, dirty: false, saveT: 0, thumbT: 0, curIdx: 0, fontPx: 20,
  COLORS: ['#111111', '#e11d48', '#f97316', '#eab308', '#16a34a', '#0ea5e9', '#2563eb', '#7c3aed', '#ffffff'],

  /* ================= setup ================= */
  async init() {
    const $ = id => document.getElementById(id);
    Object.assign(this, { $ed: $('editor'), $scroll: $('docScroll'), $sizer: $('sizer'), $pages: $('pages'), $title: $('edTitle'), $textBar: $('textBar'), $drawBar: $('drawBar'), $pageInfo: $('pageInfo'), $zoomInfo: $('zoomInfo'), $rec: $('recBar'), $play: $('playBar') });
    const st = document.createElement('style'); st.textContent = TEXT_CSS.replace(/\.T(?![\w-])/g, '.txt'); document.head.appendChild(st);
    const prefs = await DB.kvGet('editorPrefs', {});
    Object.assign(this.penCfg, prefs.penCfg || {});
    this.penOnly = !!prefs.penOnly; this.tool.snapMode = ['off', 'tidy', 'perfect'].includes(prefs.shapeSnap) ? prefs.shapeSnap : (prefs.shapeAssist === false ? 'off' : 'tidy'); this.tool.shapeAssist = this.tool.snapMode !== 'off'; this.shapeKeep = !!prefs.shapeKeep; this.tool.eraserMode = prefs.eraserMode || 'stroke'; this.tool.eraserSize = prefs.eraserSize || 26;
    this.fontPx = prefs.fontPx || 20; this.barCfg = prefs.barCfg || {}; this.hMode = !!prefs.hMode; this.favPens = prefs.favPens || []; this.lastPen = prefs.lastPen || 'ballpoint';
    for (const id of Object.keys(InkTools.PENS)) if (!this.penCfg[id]) this.penCfg[id] = { color: id === 'highlighter' ? '#fde047' : '#111111', size: InkTools.PENS[id].size, a: 1 };
    this.trackSelection(); this.selectAutoScroll(); this.buildTextBar(); this.buildDrawBar();
    /* phones: while the keyboard is open, hide the page bar so the toolbar sits right above the keyboard like Samsung Notes */
    /* …and the same while the note runs behind the keyboard (text selected, see selectAssist): the window keeps its full
       height then, Android tells the keyboard's height (QX_kb) and --kb lifts the toolbars above it */
    this._tallest = innerHeight;
    /* With the keyboard's top known (Android tells it once the keyboard is up), the lift is left to the page's own
       layout: how far the page reaches below the keyboard's top (100vh is the page's height). So the moment the page
       grows behind the keyboard or shrinks above it (a selection starting or ending), the toolbars and the note move
       in that very frame; the page's resize event only comes a frame later, and working the lift out there showed one
       frame of toolbar behind the keyboard each time, and at the end of a note the note jumped. The keyboard's top is
       a whole number of screen pixels, so the toolbars sit exactly on it. */
    const kbNow = () => {
      this._tallest = Math.max(this._tallest, innerHeight);
      const k = this._kbNative || {}, geo = k.top != null && k.up;
      let lift = geo ? innerHeight - k.top : k.over && innerHeight >= this._tallest * 0.9 ? k.px : 0;
      lift = lift > 40 ? Math.floor(lift * devicePixelRatio) / devicePixelRatio : 0;   // never above the keyboard by part of a pixel: the note would show through
      document.documentElement.style.setProperty('--kb', geo ? `max(0px, 100vh - ${k.top}px)` : lift + 'px');
      document.body.classList.toggle('kb', innerHeight < this._tallest * 0.75 || lift > 0);
    };
    // px: how far the keyboard covers the page now; over: the page runs behind it; top: the keyboard's top, from the page's top; up: it is shown
    window.QX_kb = (px, over, top, up) => { this._kbNative = { px, over, top: top == null ? null : top, up: up == null ? px > 0 : !!up }; kbNow(); };
    window.addEventListener('resize', kbNow);
    /* the keyboard just came up over a caret low in the note: if the browser has not brought the caret into view
       itself shortly after, the app does (the browser is no longer told of the keyboard on Android 15+) */
    let lastH = innerHeight, caretWait = 0;
    window.addEventListener('resize', () => {
      const kbCame = innerHeight < lastH * 0.9; lastH = innerHeight; if (!kbCame) return;
      clearTimeout(caretWait); caretWait = setTimeout(() => {
        const s = getSelection(); if (!s.rangeCount || !s.isCollapsed || !this.$scroll) return;
        const n = s.focusNode, e = n && (n.nodeType === 3 ? n.parentElement : n); if (!(e && e.closest && e.closest('.txt'))) return;
        const r = s.getRangeAt(0).getClientRects()[0] || s.getRangeAt(0).getBoundingClientRect(); if (!r || !r.height) return;
        const bottom = Math.min(this.$scroll.getBoundingClientRect().bottom, innerHeight);   // the toolbars sit under the note
        if (r.bottom > bottom - 4) this.$scroll.scrollTop += r.bottom - bottom + r.height;
      }, 250);
    }); this.buildPageBar(); this.bindGestures(); this.bindKeys();
    $('modeText').onclick = () => this.setMode('text'); $('modeDraw').onclick = () => this.setMode('draw');
    $('btnRead').onclick = () => this.setReading(!this.reading); $('readExit').onclick = () => this.setReading(false);
    $('btnUndo').onclick = () => this.undo(); $('btnRedo').onclick = () => this.redo();
    this.$title.addEventListener('input', () => this.touch());
    this.$scroll.addEventListener('scroll', () => { if (!this._sr) this._sr = requestAnimationFrame(() => { this._sr = 0; this.updatePageInfo(); this.placeOverlays(); }); });
    window.addEventListener('resize', () => requestAnimationFrame(() => this.placeOverlays()));
    window.addEventListener('resize', () => { if (!this.desk()) return; clearTimeout(this._rzT); this._rzT = setTimeout(() => {
      if (!this.doc || !this.$scroll.clientWidth) return; const was = this._base || this.zoomBase(), pct = this.zoom / was, nb = this.fitZoom();
      if (Math.abs(nb - was) / was < 0.01) return; this._base = nb; this.restyle(); this.setZoom(pct * nb); if (Math.abs(pct - 1) < 0.005) this.$scroll.scrollLeft = 0; }, 160); });
    document.addEventListener('pointerdown', e => this.stopVideoUI(e), true);
    if (window.visualViewport) visualViewport.addEventListener('resize', () => requestAnimationFrame(() => this.placeOverlays()));
    new ResizeObserver(() => { if (this.pinching) return; this._dims = null; this.applyZoom(); }).observe(this.$pages);
    window.addEventListener('pagehide', () => this.save(true)); document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(true); });
    this.audio = new Audio();
    this.audio.addEventListener('timeupdate', () => this.audioTick());
    this.audio.addEventListener('durationchange', () => this.drawTicks());
    this.audio.addEventListener('ended', () => this.playUI());
    this.audio.addEventListener('pause', () => this.playUI()); this.audio.addEventListener('play', () => this.playUI());
    this.setFontPx(this.fontPx, true);
  },
  savePrefs() { DB.kvSet('editorPrefs', { penCfg: this.penCfg, penOnly: this.penOnly, shapeAssist: this.tool.shapeAssist, shapeSnap: this.tool.snapMode, shapeKeep: !!this.shapeKeep, eraserMode: this.tool.eraserMode, eraserSize: this.tool.eraserSize, fontPx: this.fontPx, barCfg: this.barCfg, hMode: this.hMode, favPens: this.favPens || [], lastPen: this.lastPen }); },
  setFontPx(px, quiet) { this.fontPx = px; document.documentElement.style.setProperty('--fs', px + 'px'); if (!quiet) this.savePrefs(); },

  /* ================= text toolbar ================= */
  /* Text toolbar, laid out like Samsung Notes: checklist, font colour, font background, text style (Aa), size, undo/redo,
     B I U S, lists, alignment, indent — then Quillix extras. Dropdowns open Quillix panels, never native pickers, so the
     selected text stays selected. */
  buildTextBar() {
    const keep = e => e.preventDefault();
    const b = (icon, title, fn, cls) => h('button.tb' + (cls ? '.' + cls : ''), { title, 'aria-label': title, html: ico(icon, 20), onpointerdown: keep, onclick: fn });
    const caret = '<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3h8L5 8z" fill="currentColor"/></svg>';
    const dd = (label, title, fn, cls) => { const x = h('button.tb.dd' + (cls ? '.' + cls : ''), { title, 'aria-label': title, onpointerdown: keep, onclick: () => fn(x) }); x.innerHTML = `<span class="ddl">${label}</span>${caret}`; return x; };
    const color = (icon, title, cmd, def, none) => {
      let last = def;
      const l = h('button.tb.clr', { title, 'aria-label': title, onpointerdown: keep, html: ico(icon, 20), onclick: () => {
        ColorPicker.popover(l, { title, value: last, none, onPick: c => {
          const t = this.activeEl(); if (t) this.restoreSel(t);
          if (c === 'none') { this.clearColor(cmd); return; }
          last = c; l.style.setProperty('--c', c); this.exec(cmd, c);
        } });
      } }); l.style.setProperty('--c', def); return l;
    };
    const U = this.txtUnits = [], add = (id, label, g, ...els) => U.push({ id, label, g, els });
    this.fmtBtns = {};
    const fb = (id, icon, title, cmd) => (this.fmtBtns[id] = b(icon, title, () => { this.exec(cmd); this.updateFormatUI(); }));
    add('todo', 'Checklist', 1, b('todo', 'Checklist', () => this.checklist()));
    add('tcolor', 'Font colour', 1, color('type', 'Font colour', 'foreColor', '#e5283a', 'Automatic'));
    add('hcolor', 'Font background', 1, color('hilite', 'Font background', 'hiliteColor', '#fff6a5', 'No colour'));
    add('style', 'Text style', 1, this.styleBtn = dd('Aa', 'Text style', x => this.stylePanel(x)));
    add('size', 'Font size', 1, this.sizeBtn = dd(String(this.fontPx), 'Font size', x => this.sizePanel(x), 'num'));
    add('undo', 'Undo', 2, b('undo', 'Undo', () => this.undo(), 'mob.q-undo')); add('redo', 'Redo', 2, b('redo', 'Redo', () => this.redo(), 'mob.q-redo'));
    add('bold', 'Bold', 3, fb('bold', 'bold', 'Bold', 'bold')); add('italic', 'Italic', 3, fb('italic', 'italic', 'Italic', 'italic'));
    add('underline', 'Underline', 3, fb('underline', 'underline', 'Underline', 'underline')); add('strike', 'Strikethrough', 3, fb('strike', 'strike', 'Strikethrough', 'strikeThrough'));
    add('sup', 'Superscript', 3, fb('sup', 'sup', 'Superscript', 'superscript')); add('sub', 'Subscript', 3, fb('sub', 'sub', 'Subscript', 'subscript'));
    add('ol', 'Numbered list', 4, b('ol', 'Numbered list', () => this.exec('insertOrderedList'))); add('ul', 'Bullet points', 4, b('ul', 'Bullet points', () => this.exec('insertUnorderedList')));
    add('align', 'Align text', 4, this.alignBtn = dd(ico('alignL', 20), 'Align text', x => this.alignPanel(x)));
    add('indent', 'Indent', 4, b('indent', 'Indent', () => this.exec('indent'))); add('outdent', 'Outdent', 4, b('outdent', 'Outdent', () => this.exec('outdent')));
    add('font', 'Font', 5, this.fontBtn = dd('Font', 'Font', x => this.fontPanel(x), 'wide')); add('spacing', 'Line spacing', 5, dd(ico('spacing', 20), 'Line spacing', x => this.spacingPanel(x)));
    add('link', 'Link', 6, b('link', 'Link', () => this.insertLink())); add('image', 'Image or video', 6, b('image', 'Insert image or video', () => this.imageMenu())); add('table', 'Table', 6, b('table', 'Insert table', () => this.insertTable()));
    add('hr', 'Divider line', 6, b('divider', 'Insert divider line', () => this.exec('insertHorizontalRule'))); add('stamp', 'Date and time', 6, b('clock', 'Insert date and time', () => this.exec('insertText', new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))));
    add('painter', 'Copy formatting', 6, Tools.painterButton(b('painter', 'Copy formatting', () => Tools.painterTap())));
    add('clear', 'Clear formatting', 6, b('clearfmt', 'Clear formatting (selection, or the whole line)', () => this.clearFormatting()));
    add('mic', 'Voice recording', 7, b('mic', 'Voice recording', () => this.recToggle())); add('ai', 'AI assist', 7, b('sparkle', 'AI assist for selected text', () => Assist.textMenu()));
    this.layoutBar('txt');
  },
  STYLES: [['h1', 'Heading 1', { fontSize: '22px', fontWeight: 700 }], ['h2', 'Heading 2', { fontSize: '19px', fontWeight: 700 }], ['h3', 'Heading 3', { fontSize: '17px', fontWeight: 700 }], ['p', 'Body', { fontSize: '15px' }], ['blockquote', 'Quote', { fontSize: '15px', fontStyle: 'italic', opacity: .8 }], ['pre', 'Code block', { fontFamily: 'ui-monospace,Consolas,monospace', fontSize: '14px' }]],
  SIZES: [10, 12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 42, 48, 56, 64, 72],
  caretEl() { const s = window.getSelection(), t = this.activeEl(); let n = s.rangeCount && t && t.contains(s.anchorNode) ? s.anchorNode : (this.lastRange && this.lastRange.startContainer); if (!n) return null; if (n.nodeType === 1 && n.childNodes[s.anchorOffset] && n.childNodes[s.anchorOffset].nodeType === 1) n = n.childNodes[s.anchorOffset]; return n.nodeType === 3 ? n.parentElement : n; },
  curBlock() { const e = this.caretEl(), t = this.activeEl(); const b = e && e.closest && e.closest('h1,h2,h3,p,div,li,blockquote,pre'); return b && t && t.contains(b) && b !== t ? b : null; },
  stylePanel(x) {
    const b = this.curBlock(), cur = b ? (/^(H1|H2|H3|BLOCKQUOTE|PRE)$/.test(b.tagName) ? b.tagName.toLowerCase() : 'p') : 'p';
    Panel.list(x, this.STYLES.map(([v, l, st]) => ({ value: v, label: l, style: st })), cur, v => { this.exec('formatBlock', v); this.updateFormatUI(); }, { cls: 'sp-style' });
  },
  /* Font size: a slim card with two columns that scroll on their own: common sizes on the left, every size from 6 to
     100 on the right (odd, even, anything in between). The current size is lit and centred in both. */
  SIZE_COMMON: [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48, 56, 64, 72, 80, 96],
  sizePanel(x) {
    if (Panel.isOpen(x)) { Panel.close(); return; }
    const e = this.caretEl(), cur = this.pendingPx() || (e ? Math.round(parseFloat(getComputedStyle(e).fontSize)) : this.fontPx), cols = [];
    const pick = v => {
      const run = () => { this.setSizePx(v); this.updateFormatUI(); };
      if (!Ribbon.isOpen()) { Panel.close(); run(); return; }   // opened from the ribbon: stays open to try another
      run(); for (const c of cols) for (const b of c.children) b.classList.toggle('on', +b.dataset.v === v);
    };
    const col = (vals, cap) => {
      const c = h('div.sz-col', { role: 'listbox', 'aria-label': cap + ' font sizes' }, vals.map(v => h('button.sz-item' + (v === cur ? '.on' : ''), { type: 'button', role: 'option', 'data-v': v, onclick: () => pick(v) }, String(v))));
      cols.push(c); return h('div.sz-c', h('div.sz-cap', cap), c);
    };
    const every = []; for (let n = 6; n <= 100; n++) every.push(n);
    Panel.open(x, { list: true, close: false, cls: 'sp-size.sp-slim', body: h('div.sz-cols', col(this.SIZE_COMMON, 'Common'), col(every, 'Every')) });
    for (const c of cols) { const on = c.querySelector('.on'); if (on) c.scrollTop = on.offsetTop - c.clientHeight / 2 + on.offsetHeight / 2; }
  },
  fontPanel(x) {
    const e = this.caretEl(), fam = e ? getComputedStyle(e).fontFamily : '', cur = (this.FONTS.find(([v]) => fam && fam.replace(/["']/g, '').startsWith(v.replace(/["']/g, '').split(',')[0])) || [])[0];
    Panel.list(x, this.FONTS.map(([v, l]) => ({ value: v, label: l, style: { fontFamily: v, fontSize: '16px' } })), cur, v => { this.exec('fontName', v); this.updateFormatUI(); }, { cls: 'sp-font' });
  },
  spacingPanel(x) {
    const b = this.curBlock(), cur = b && b.style.lineHeight ? b.style.lineHeight : '1.6';
    Panel.list(x, [['1.2', 'Compact'], ['1.6', 'Normal'], ['2', 'Relaxed'], ['2.4', 'Wide'], ['3.2', 'Double']].map(([v, l]) => ({ value: v, label: l })), cur, v => this.lineSpacing(v), { cls: 'sp-style' });
  },
  alignPanel(x) {
    const cur = document.queryCommandState('justifyCenter') ? 'justifyCenter' : document.queryCommandState('justifyRight') ? 'justifyRight' : document.queryCommandState('justifyFull') ? 'justifyFull' : 'justifyLeft';
    Panel.row(x, [{ value: 'justifyLeft', icon: 'alignL', label: 'Align left' }, { value: 'justifyCenter', icon: 'alignC', label: 'Centre' }, { value: 'justifyRight', icon: 'alignR', label: 'Align right' }, { value: 'justifyFull', icon: 'alignJ', label: 'Justify' }], cur, v => { this.exec(v); this.updateFormatUI(); });
  },
  /* keep the toolbar showing the format at the cursor (size number, B/I/U/S lit, alignment icon), like Samsung */
  updateFormatUI() {
    if (!this.sizeBtn || this.mode !== 'text') return;
    const e = this.caretEl(); if (!e) return;
    const cs = getComputedStyle(e), px = this.pendingPx() || Math.round(parseFloat(cs.fontSize) || this.fontPx);
    const l = this.sizeBtn.querySelector('.ddl'); if (l && l.textContent !== String(px)) l.textContent = px;
    const q = c => { try { return document.queryCommandState(c); } catch (err) { return false; } };
    for (const [id, c] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough'], ['sup', 'superscript'], ['sub', 'subscript']]) if (this.fmtBtns[id]) this.fmtBtns[id].classList.toggle('on', q(c));
    const al = q('justifyCenter') ? 'alignC' : q('justifyRight') ? 'alignR' : q('justifyFull') ? 'alignJ' : 'alignL';
    const al2 = this.alignBtn && this.alignBtn.querySelector('.ddl'); if (al2 && al2.dataset.a !== al) { al2.dataset.a = al; al2.innerHTML = ico(al, 20); }
    const f = this.fontBtn && this.fontBtn.querySelector('.ddl'), fam = cs.fontFamily.replace(/["']/g, ''), m = this.FONTS.find(([v]) => fam.startsWith(v.replace(/["']/g, '').split(',')[0]));
    if (f) f.textContent = m ? m[1] : 'Font';
    Ribbon.syncSoon();   // the ribbon's copies of these buttons
  },
  FONTS: [['sans-serif', 'Sans'], ['Georgia, serif', 'Serif'], ['"Palatino Linotype",Palatino,"Book Antiqua",serif', 'Palatino'], ['"Trebuchet MS",sans-serif', 'Trebuchet'], ['Verdana,sans-serif', 'Verdana'], ['"Courier New",Courier,monospace', 'Typewriter'], ['monospace', 'Mono'], ['"Segoe Print","Comic Sans MS","Bradley Hand",cursive', 'Handwritten'], ['"Brush Script MT","Segoe Script",cursive', 'Script'], ['Impact,"Arial Black",sans-serif', 'Bold display']],
  barCfg: {}, hMode: false,
  /* toolbars: every control is a unit with an id; the person can hide and reorder them (saved with the editor prefs) */
  layoutBar(kind) {
    const bar = kind === 'txt' ? this.$textBar : this.$drawBar, U = kind === 'txt' ? this.txtUnits : this.drawUnits, cfg = this.barCfgFor(kind);
    const order = cfg.order || [], hidden = new Set(cfg.hidden || []);
    const idx = id => { const i = order.indexOf(id); return i < 0 ? 1e6 + U.findIndex(u => u.id === id) : i; };
    const list = U.slice().sort((a, b) => idx(a.id) - idx(b.id)).filter(u => !hidden.has(u.id));
    /* phones: no sideways scrolling; the first tools stay on the toolbar and the rest are in the ribbon (ribbon.js) */
    if (kind === 'txt') Ribbon.kbInit();
    if (kind === 'txt' && Ribbon.phone()) { Ribbon.layout(this, bar, U, list); this.watchPhone(); return; }
    if (kind === 'txt') { Ribbon.close(); bar.querySelectorAll('.tpins,.rb-btn').forEach(e => e.remove()); this.watchPhone(); }
    /* the mode switch (phones) stays put; only the tools next to it scroll sideways */
    const keepX = bar._scroller ? bar._scroller.scrollLeft : 0, sc = h('div.tscroll');
    bar.textContent = ''; let lg = null; bar.append(this.quickGroup(kind), sc); bar._scroller = sc;
    for (const u of list) { if (lg !== null && u.g !== lg) sc.append(h('span.tsep')); lg = u.g; sc.append(...u.els); }
    sc.append(h('button.tb.cust-btn', { title: 'Customise toolbar', 'aria-label': 'Customise toolbar', html: ico('settings', 18), onclick: () => this.customizeBar(kind) }));
    sc.scrollLeft = keepX;
  },
  /* the text toolbar has its own order on a phone (pinned tools, ribbon.js); everything else shares one */
  barCfgKey(kind) { return kind === 'txt' && Ribbon.phone() ? 'txtPhone' : kind; },
  barCfgFor(kind) { const c = this.barCfg[this.barCfgKey(kind)] || {}; return kind === 'txt' && Ribbon.phone() ? Ribbon.cfg(c) : c; },
  /* turning a foldable or resizing the window across the phone width lays the text toolbar out again */
  watchPhone() {
    if (this._phoneMq || !window.matchMedia) return;
    this._phoneMq = matchMedia('(max-width: 760px)');
    const re = () => { if (this.txtUnits) this.layoutBar('txt'); };
    this._phoneMq.addEventListener ? this._phoneMq.addEventListener('change', re) : this._phoneMq.addListener(re);
  },
  /* On phones the toolbar sits at the bottom like Samsung Notes and starts with mode switch, undo and redo (the top bar keeps the title) */
  quickGroup(kind) {
    this._quick = this._quick || {}; if (this._quick[kind]) return this._quick[kind];
    const keep = e => e.preventDefault();
    const mode = kind === 'txt' ? h('button.qmode', { title: 'Handwriting mode', 'aria-label': 'Handwriting mode', onpointerdown: keep, html: ico('pen', 20), onclick: () => this.setMode('draw') })
      : h('button.qmode', { title: 'Text mode', 'aria-label': 'Text mode', onpointerdown: keep, html: ico('type', 20), onclick: () => this.setMode('text') });
    return (this._quick[kind] = h('span.quick', mode));
  },
  customizeBar(kind) { return UI.page(() => this.custPage(kind)); },
  custPage(kind) {
    const U = kind === 'txt' ? this.txtUnits : this.drawUnits, cfg = this.barCfgFor(kind), hidden = new Set(cfg.hidden || []), ord = cfg.order || [], key = this.barCfgKey(kind), pinned = key === 'txtPhone';
    const idx = id => { const i = ord.indexOf(id); return i < 0 ? 1e6 + U.findIndex(u => u.id === id) : i; };
    const order = U.slice().sort((a, b) => idx(a.id) - idx(b.id)).map(u => u.id);
    const apply = cfgNew => { this.barCfg[key] = cfgNew; this.savePrefs(); this.layoutBar(kind); if (kind === 'draw' && this.syncDrawUI) this.syncDrawUI(); UI.pageRefresh(); };
    const clone = el => { const c = el.cloneNode(true); c.removeAttribute('id'); c.querySelectorAll('[id]').forEach(x => x.removeAttribute('id')); c.setAttribute('tabindex', '-1'); c.removeAttribute('title'); return c; };
    /* the preview is the toolbar as it will look in a note (on a computer it scrolls sideways the same way; on a phone it fits) */
    const sc = h('div.tscroll'); let lg = null;
    let shown = 0;
    for (const id of order) { if (hidden.has(id) || (pinned && shown >= Ribbon.PINS)) continue; const u = U.find(x => x.id === id); if (!pinned && lg !== null && u.g !== lg) sc.append(h('span.tsep')); lg = u.g; sc.append(...u.els.map(clone)); shown++; }
    sc.append(pinned ? h('span.tb.rb-btn', { html: ico('grid', 22), style: { marginLeft: 'auto' } }) : h('span.tb.cust-btn', { html: ico('settings', 18) }));
    const prev = h('div.toolbar.tb-preview' + (pinned ? '.tb-fit' : ''), { 'aria-hidden': 'true' }, clone(this.quickGroup(kind)), sc);
    /* each tool's own toolbar icon, drawn at list size (pens keep their pen picture; favourite pens and colour get a symbol) */
    const iconOf = u => {
      const el = u.els[0];
      if (u.id === 'fav') return h('span.dsym', { html: ico('star', 22) });
      if (u.id === 'colors') return h('span.dcolor');
      if (el.classList.contains('tool') && el.querySelector('svg')) { const s = el.querySelector('svg').cloneNode(true); s.removeAttribute('width'); s.removeAttribute('height'); s.removeAttribute('style'); s.classList.add('dtool'); return s; }
      const c = clone(el); c.classList.remove('on'); return c;
    };
    const list = h('div.pg-card.dlist');
    let pins = 0;   // phone: the tools that are on and among the first six are the ones on the toolbar, lit in the list
    for (const id of order) {
      const u0 = U.find(x => x.id === id), pin = pinned && !hidden.has(id) && pins++ < Ribbon.PINS;
      const u = u0, on = !hidden.has(id), grip = h('span.dgrip', { role: 'button', 'aria-label': 'Drag to move ' + u.label, title: 'Drag to move', html: ico('grip', 20) });
      const row = h('div.prow.drow' + (on ? '' : '.off') + (pin ? '.pin' : ''), { 'data-id': id }, grip, h('span.dico', iconOf(u)), h('span.pl', h('span.pt', u.label)),
        h('button.dsw', { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': (on ? 'Hide ' : 'Show ') + u.label, onclick: () => { on ? hidden.add(id) : hidden.delete(id); apply({ order, hidden: [...hidden] }); } }, h('span.sw' + (on ? '.on' : ''))));
      grip.addEventListener('pointerdown', e => UI.dragSort(e, row, list, ids => apply({ order: ids, hidden: [...hidden] })));
      list.append(row);
    }
    return { title: kind === 'txt' ? 'Customise text toolbar' : 'Customise pen toolbar', body: [
      { head: 'Preview' }, { el: h('div.pg-card.tbp-card', prev) }, { note: pinned ? 'This is the toolbar as it shows in a note. Every tool is also in All tools, the last button.' : 'This is the toolbar as it shows in a note. Swipe it sideways like the real one.' },
      { head: 'Tools' }, { el: list }, { note: pinned ? 'The first ' + Ribbon.PINS + ' tools that are on show on the toolbar. Drag a tool by its handle to move it; turn one off to keep it off the toolbar (it stays in All tools).' : 'Drag a tool by its handle to move it. Turn a tool off to hide it.' },
      { card: [{ label: 'Reset to the standard toolbar', onClick: () => apply({}) }] }] };
  },
  /* line spacing for the paragraphs the selection touches */
  lineSpacing(px) {
    const t = this.activeEl(); if (!t) return; this.restoreSel(t);
    const sel = window.getSelection(); if (!sel.rangeCount) return;
    const BL = 'p,div,li,h1,h2,h3,blockquote,pre'; let r = sel.getRangeAt(0), blocks = [];
    const own = n => { n = n.nodeType === 3 ? n.parentElement : n; const b = n && n.closest(BL); return b && b !== t && t.contains(b) ? b : null; };
    if (!own(r.startContainer)) { document.execCommand('formatBlock', false, 'div'); r = sel.getRangeAt(0); }
    const a = own(r.startContainer), z = own(r.endContainer); if (a) blocks.push(a);
    if (a !== z) for (const b of t.querySelectorAll(BL)) if (r.intersectsNode(b) && !blocks.includes(b)) blocks.push(b);
    for (const b of blocks) b.style.lineHeight = (px === '1.6' || px === '32px') ? '' : px;   // a multiple of the text size, so spacing follows size changes
    for (const b of blocks) if (!b.getAttribute('style')) b.removeAttribute('style');
    this.fitPage(this.curPage || this.doc.pages[0]); this.touch();
  },
  activeEl() { const t = this.activeTxt || (this.doc && this.els.get(this.doc.pages[0].id)?.txt); return t; },
  /* Remember the last text selection so dropdowns (style, font, size) and toolbar buttons that take focus can still act on it */
  trackSelection() {
    document.addEventListener('selectionchange', () => {
      if (!this._tblRaf) this._tblRaf = requestAnimationFrame(() => { this._tblRaf = 0; this.tableUI(); });
      const s = window.getSelection(), t = this.activeTxt; if (!t || this.reading || !s.rangeCount) return;
      if (t.contains(s.anchorNode) && t.contains(s.focusNode)) { this.lastRange = s.getRangeAt(0).cloneRange(); if (!this._fmtRaf) this._fmtRaf = requestAnimationFrame(() => { this._fmtRaf = 0; this.updateFormatUI(); }); }
    });
  },
  selectAutoScroll() {
    if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) return;
    return this.zoomOK() ? this.selectAssist() : this.selectAutoScrollTf();
  },
  /* Phones (page shown with CSS zoom): dragging a selection handle to the bottom or top of the note.
     Left to itself, the browser scrolls the note whenever the handle goes past the note area, by however far past it
     is on every touch update - far too fast going down, in fits and starts going up (seen on a phone). So while text is
     selected, the note runs behind the top bar, the bottom toolbars and (Android 11+) the keyboard, with the bars on
     top: to the browser the handle is then always over the note, and it never scrolls by itself. The app scrolls
     instead: while the handle's line is behind a bar (or the keyboard), slow at the edge and faster the deeper it goes.
     The app never changes the selection during a drag (seen on a phone: the browser then drops the handles and the
     drag ends); only the browser moves it, with each update from the finger. The note moves one step with each of
     those updates, so the selection's end, the handle and the magnifier stay on the finger (scrolling at its own pace
     between updates made them ride up with the text and snap back: a visible bounce). A finger held still sends the
     browser nothing, so while it rests behind a bar the app's Android side hands the browser its last spot again on
     every frame (QuillixNative.selHold, MainActivity / HeldFinger) and the updates keep coming; should they not (a
     step too small to reach the next letter), the note takes a step on its own after a few frames. Without that
     Android side (older Android, other systems) a resting finger simply waits. Once scrolling, it keeps going until
     the line is clearly back over the note (no stop-start at the edge). Every step goes the way the finger points:
     the time between steps is measured on one clock and never comes out negative (an animation frame's time is older
     than an event's, which once made a step go backwards).
     Letting go (the browser's contextmenu, the moment the finger is lifted) stops it and brings an end hidden behind a
     bar into view. Nothing changes while there is no selection (typing included). */
  selectAssist() {
    /* Dragging a selection handle past the note's edge (behind the toolbar, the keyboard or the top bar) on a phone.
       The phone's own browser scrolls the note while a handle is held past the edge of its view, and does it smoothly
       (seen on screen recordings: a plain web page, and Quillix with its own scrolling switched off, never flicker).
       Quillix used to scroll the note itself as well; the two took turns and the end of the selection flickered
       between two lines. So now only the browser scrolls. Two things make that work:
       - while text is selected the note's scroll area reaches exactly to the top and bottom of the app's view, behind
         the bars (the browser counts "past the edge" from there, so the line it extends to is hidden under a bar);
       - the bars are inside that view, so the Android side (HeldFinger.java) hands the browser a finger over a bar
         as a finger just past the view's edge, the same distance on; a finger held still is repeated. A gesture that
         starts on a bar (a tap on a button) is never touched. */
    const sc = this.$scroll, ed = this.$ed, $ = id => document.getElementById(id), topBar = $('edBar'), lows = ['textBar', 'drawBar', 'pageBar', 'recBar', 'playBar'].map(id => $(id)).filter(Boolean);
    let on = false;
    const host = n => { const e = n && (n.nodeType === 3 ? n.parentElement : n); return e && e.closest ? e.closest('.txt') : null; };
    const caretRect = (n, o) => { const r = document.createRange(); try { r.setStart(n, o); r.collapse(true); } catch (e) { return null; } return r.getClientRects()[0] || r.getBoundingClientRect(); };
    const shown = e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed';
    const below = () => { const r = sc.getBoundingClientRect(), mid = (r.top + r.bottom) / 2; return lows.filter(b => shown(b) && b.getBoundingClientRect().top > mid); };   // the bars under the note
    // the part of the screen where the note can really be seen (between the bars, above the keyboard)
    const free = () => {
      const lo = below().map(b => b.getBoundingClientRect()).filter(r => r.height > 0), vv = window.visualViewport;
      const bottom = Math.min(lo.length ? Math.min(...lo.map(r => r.top)) : innerHeight, vv ? vv.offsetTop + vv.height : innerHeight);
      const tops = [topBar, $('findBar')].filter(e => e && shown(e));
      return { top: tops.length ? Math.max(...tops.map(e => e.getBoundingClientRect().bottom)) : sc.getBoundingClientRect().top, bottom };
    };
    let sent = '';
    const tell = () => {   // where the bars are, for the Android side (device pixels from the top of the view)
      const native = window.QuillixNative; if (!native || !native.selEdge) return;
      const f = on ? free() : null, d = window.devicePixelRatio || 1, s = getSelection(), t = s.rangeCount && host(s.focusNode);
      const line = Math.round((t ? parseFloat(getComputedStyle(t).lineHeight) || 26 : 26) * this.zoom * d);   // a line of the note, in device pixels
      const msg = on ? Math.round(f.top * d) + ',' + Math.round(f.bottom * d) + ',' + line : 'off';
      if (msg === sent) return; sent = msg;
      native.selEdge(on ? { on: true, top: Math.round(f.top * d), bottom: Math.round(f.bottom * d), line } : { on: false }).catch(() => {});
    };
    // the note scrolled during a drag: the Android side learns from it how far its touches past the edge reach
    let stWait = 0;
    sc.addEventListener('scroll', () => {
      if (!on || stWait) return;
      stWait = requestAnimationFrame(() => { stWait = 0; const native = window.QuillixNative; if (on && native && native.selEdge) native.selEdge({ st: Math.round(sc.scrollTop * (window.devicePixelRatio || 1)) }).catch(() => {}); });
    }, { passive: true });
    // the scroll area reaches exactly from the top to the bottom of the view (the margins in app.css get it close;
    // the keyboard and the bars' heights differ between phones, so the last pixels are measured)
    const fit = () => {
      if (!on) return;
      for (let k = 0; k < 3; k++) {
        const r = sc.getBoundingClientRect(), dB = r.bottom - innerHeight, dT = r.top;
        if (Math.abs(dB) <= 0.5 && Math.abs(dT) <= 0.5) break;
        const cs = getComputedStyle(sc);
        if (Math.abs(dB) > 0.5) sc.style.marginBottom = (parseFloat(cs.marginBottom) + dB) + 'px';
        if (Math.abs(dT) > 0.5) { sc.style.marginTop = (parseFloat(cs.marginTop) - dT) + 'px'; sc.style.paddingTop = (parseFloat(cs.paddingTop) + dT) + 'px'; }
      }
      tell();
    };
    const measure = () => {   // the bars' heights now (they differ with the keyboard and the mode)
      ed.style.setProperty('--selT', Math.round([topBar, $('findBar')].filter(e => e && shown(e)).reduce((m, e) => m + e.getBoundingClientRect().height, 0)) + 'px');   // the find bar, when open, too
      ed.style.setProperty('--selB', Math.round(below().reduce((m, b) => m + b.getBoundingClientRect().height, 0)) + 'px');
      fit();
    };
    new ResizeObserver(() => { if (on) this.keepView(measure); }).observe(ed);   // the keyboard came or went (page bar shown or hidden)
    window.addEventListener('resize', () => { if (on) this.keepView(measure); });
    const hold = v => { if (window.QuillixNative && QuillixNative.selHold) QuillixNative.selHold(v).catch(() => {}); };   // a finger held still is repeated
    const layout = v => {
      if (v === on) return; on = v;
      this.keepView(() => {
        if (!v) { sc.style.marginBottom = sc.style.marginTop = sc.style.paddingTop = ''; }
        ed.classList.toggle('seldrag', v);
        if (v) measure();
      });   // the note does not move on screen
      if (window.QuillixNative && QuillixNative.kbOverlay) QuillixNative.kbOverlay(v);
      tell(); hold(v);
    };
    let glide = 0, revealWait = 0;
    const reveal = () => {   // a selection end left hidden behind a bar is brought into view: a short glide (a sudden leap read as a jump)
      const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
      const fr = caretRect(s.focusNode, s.focusOffset), f = free(); if (!fr) return;
      const d = fr.bottom > f.bottom - 2 ? fr.bottom - f.bottom + 24 : fr.top < f.top + 2 ? -(f.top - fr.top + 24) : 0;
      if (!d) return;
      if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { sc.scrollTop += d; return; }
      const from = sc.scrollTop, t0 = performance.now();
      const go = () => { const k = Math.min(1, (performance.now() - t0) / 220); sc.scrollTop = from + d * (1 - Math.pow(1 - k, 3)); glide = k < 1 ? requestAnimationFrame(go) : 0; };
      cancelAnimationFrame(glide); go();
    };
    const calm = () => { clearTimeout(revealWait); cancelAnimationFrame(glide); glide = 0; };   // a new touch: no glide under the finger
    window.QX_fingerUp = () => {};   // the Android side saw the finger lift (nothing to stop any more)
    document.addEventListener('contextmenu', () => { calm(); if (on) revealWait = setTimeout(reveal, 120); }, true);   // the finger lifted
    document.addEventListener('pointerdown', e => { calm(); if (!(e.target && e.target.closest && e.target.closest('.txt'))) this._cmdAt = performance.now(); }, true);
    const phone = window.matchMedia ? matchMedia('(max-width: 760px)') : { matches: true };   // the phone layout: toolbars under the note
    document.addEventListener('selectionchange', () => {
      const s = getSelection(), t = s.rangeCount && !s.isCollapsed && host(s.anchorNode);
      layout(!!(t && host(s.focusNode) === t && this.mode === 'text' && !this.reading && this.note && phone.matches));
    });
  },
  /* Phones, older browsers (the page shown smaller with a scale transform, see zoomOK): dragging a selection handle
     past the bottom (or top) of the note. While a handle is dragged, the browser only gets the right spot while the finger is over the note itself. Once
     the finger is past the note area (over the toolbar, the keyboard or the top bar), the browser forgets that the
     page is shown smaller than its real size: it works out a spot far away (thousands of pixels up or down) and
     scrolls the note there. That was the jumping. So:
     - a spot the browser reports on screen is where the finger is; one off the screen means the finger is past the
       edge, and where it really is follows from undoing the browser's mistake; the finger moves in small steps, so a
       reading far from where it just was is skipped unless the next one agrees;
     - from a couple of lines before the edge until the handle is let go, the selection is painted by the app (same
       colour) and any scroll the browser makes on its own is undone before it is drawn, so a wrong spot never shows;
     - with the finger past the edge, the note scrolls after a short pause, slowly at first and faster the longer it
       is held and the further past the edge, and the selection grows to the last line in view;
     - moving the finger back over the note hands over to the browser again; letting go (the browser then shows its
       Cut / Copy menu, which raises "contextmenu") sets the selection to what was painted.
     Changing the selection while the handle is held would make the browser let go of it, so during the drag this only
     scrolls and paints (at most once a frame). */
  selectAutoScrollTf() {
    if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) return;
    const sc = this.$scroll, DWELL = 220;
    let good = null, want = null, mine = null, fix = null;
    // away: the finger is past the bottom (1) or top (-1) edge; hoverY: the finger is back over the note but the
    // browser's spot is still wrong (paint to that line, no scrolling); painted: the app paints the selection;
    // ourTop: the scroll position the app keeps while it is in charge
    let away = 0, hoverY = null, painted = false, raf = 0, awayT = 0, lastT = 0, since = 0, ourTop = null, fx = 0, keepUntil = 0, dragAt = -1e9, fest = null, pend = null, pull = 0;
    const host = n => { const e = n && (n.nodeType === 3 ? n.parentElement : n); return e && e.closest ? e.closest('.txt') : null; };
    const caretRect = (n, o) => {
      const r = document.createRange(); try { r.setStart(n, o); r.collapse(true); } catch (e) { return null; }
      let b = r.getClientRects()[0];
      if (!b) { const e = n.nodeType === 3 ? n.parentElement : (n.childNodes[Math.min(o, n.childNodes.length - 1)] || n); b = e && e.getBoundingClientRect ? e.getBoundingClientRect() : null; }
      return b;
    };
    // the part of the note that is really on screen (the keyboard can cover the bottom of it)
    const view = () => { const r = sc.getBoundingClientRect(), vv = window.visualViewport, vb = vv ? vv.offsetTop + vv.height : innerHeight; return { top: r.top, bottom: Math.min(r.bottom, vb), left: r.left, right: r.right }; };
    const line = t => Math.max(16, (parseFloat(getComputedStyle(t).lineHeight) || 32) * this.zoom);
    const HL = window.CSS && CSS.highlights && window.Highlight ? CSS.highlights : null;
    const paint = () => {
      const on = !!(HL && painted && good && want); this.$ed.classList.toggle('sel-away', on);
      if (!HL) return; if (!on) { HL.delete('qx-sel'); return; }
      try { const r = document.createRange(); r.setStart(good.an, good.ao); r.setEnd(want.fn, want.fo); if (r.collapsed) { r.setStart(want.fn, want.fo); r.setEnd(good.an, good.ao); } HL.set('qx-sel', new Highlight(r)); } catch (e) { HL.delete('qx-sel'); }
    };
    const setTop = y => { sc.scrollTop = y; ourTop = sc.scrollTop; };
    // any scroll the browser makes on its own while the app is in charge is undone before it is drawn; so is a leap
    // of most of a screen in the middle of a drag (a finger moved off the note in one go)
    sc.addEventListener('scroll', () => {
      const now = performance.now(), base = ourTop != null ? ourTop : good && good.st; if (base == null) return;
      const d = Math.abs(sc.scrollTop - base);
      if ((painted || now < keepUntil) ? d > 0.5 : (now - dragAt < 400 && d > sc.clientHeight * 0.8)) { sc.scrollTop = base; ourTop = base; }
    }, { passive: true });
    // the browser puts its own (wrong) end in place just after it raises "contextmenu", so the selection is set a moment
    // later, and once more if the browser's spot arrives later still
    const applyFix = () => { if (!fix) return; const f = fix; mine = f; try { getSelection().setBaseAndExtent(f.an, f.ao, f.fn, f.fo); } catch (e) { mine = null; } };
    const halt = () => { away = 0; hoverY = null; if (raf) cancelAnimationFrame(raf); raf = 0; lastT = 0; };
    const end = apply => {
      const fixIt = apply && (away || hoverY != null) && good && want;
      halt(); painted = false; fest = null; pend = null;
      if (fixIt) {
        fix = { an: good.an, ao: good.ao, fn: want.fn, fo: want.fo, until: performance.now() + 700 }; setTimeout(applyFix, 90); keepUntil = performance.now() + 450;
        // the app's painting stays until the selection has been set
        this.$ed.classList.add('sel-away'); setTimeout(() => { if (!painted) { this.$ed.classList.remove('sel-away'); if (HL) HL.delete('qx-sel'); ourTop = null; } }, 160);
      } else { paint(); ourTop = null; }
    };
    // the moving end at line y (the last or first line in view when past the edge), but never a point outside the
    // note's text: there the browser answers with a spot somewhere else in the note
    const spotAt = () => {
      const v = view(), H = host(good.an), first = H && (H.firstElementChild || H), last = H && (H.lastElementChild || H); if (!H) return;
      const lo = first.getBoundingClientRect().top + 2, hi = last.getBoundingClientRect().bottom - 2;
      const hr = H.getBoundingClientRect(), x = Math.max(hr.left + 2, Math.min(hr.right - 2, fx, v.right - 4));
      const want0 = hoverY != null ? hoverY : away > 0 ? v.bottom - 3 : v.top + 3;
      const y = Math.max(lo, Math.min(hi, Math.max(v.top + 3, Math.min(v.bottom - 3, want0)))), el = document.elementFromPoint(x, y);
      const c = el && H.contains(el) && document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
      if (c && host(c.startContainer) === H) want = { fn: c.startContainer, fo: c.startOffset };
      else if (away > 0 && y >= hi - 1) { const e = document.createRange(); e.selectNodeContents(last); e.collapse(false); want = { fn: e.endContainer, fo: e.endOffset }; }
    };
    const step = now => {
      raf = 0; if (!good || !(away || hoverY != null)) return;
      if (now - since > 20000) return end(true);   // safety: never scroll on and on
      const dt = lastT ? Math.min(50, now - lastT) : 16; lastT = now;
      const held = now - awayT, before = ourTop != null ? ourTop : sc.scrollTop;
      // screen px per second: faster the longer it is held and the further past the edge
      if (away && hoverY == null && held > DWELL) setTop(before + away * Math.min(1200, 240 + (held - DWELL) * 0.35 + Math.min(pull, 120) * 4) * dt / 1000);
      spotAt(); paint();
      if (away && hoverY == null && (held <= DWELL || sc.scrollTop !== before)) raf = requestAnimationFrame(step);   // at the very end (or start) it waits for the finger
    };
    const takeOver = () => { painted = true; if (ourTop == null) ourTop = good.st; };
    const goAway = (d, y) => {
      takeOver();
      if (away !== d || (y == null) !== (hoverY == null)) { awayT = since = performance.now(); lastT = 0; }   // the pause starts again
      away = d; hoverY = y;
      if (!want) want = { fn: good.fn, fo: good.fo };
      if (!raf) raf = requestAnimationFrame(step);
    };
    // letting go of the handle: the browser shows its Cut / Copy menu
    document.addEventListener('contextmenu', () => { if (painted) end(true); }, true);
    // a new touch means the drag is over
    document.addEventListener('touchstart', () => { if (painted) end(!!(away || hoverY != null)); }, true);
    // taps outside the text (toolbar buttons, panels): the selection changes that follow are the app's own
    document.addEventListener('pointerdown', e => { if (!(e.target && e.target.closest && e.target.closest('.txt'))) this._cmdAt = performance.now(); }, true);
    document.addEventListener('selectionchange', () => {
      const s = getSelection();
      if (mine && s.anchorNode === mine.an && s.anchorOffset === mine.ao && s.focusNode === mine.fn && s.focusOffset === mine.fo) { mine = null; good = null; want = null; return; }   // our own change
      mine = null;
      // a change the app made itself (text size, bold, colour…, or just after a toolbar tap) is not a handle being dragged
      if (performance.now() - (this._cmdAt || -1e9) < 700) { good = null; want = null; if (painted) end(false); return; }
      if (fix) { if (performance.now() < fix.until && s.anchorNode === fix.an && s.anchorOffset === fix.ao) { setTimeout(applyFix, 0); return; } fix = null; }
      const t = s.rangeCount && !s.isCollapsed && host(s.anchorNode);
      if (!t || host(s.focusNode) !== t || this.mode !== 'text' || this.reading) { good = null; want = null; if (painted) end(false); return; }
      const fr = caretRect(s.focusNode, s.focusOffset); if (!fr) return;
      const v = view(), L = line(t), snap = top => ({ an: s.anchorNode, ao: s.anchorOffset, fn: s.focusNode, fo: s.focusOffset, fc: top, st: sc.scrollTop });
      const same = good && good.an === s.anchorNode && good.ao === s.anchorOffset;
      if (!same) {   // a new selection (a long-press, or the other handle taken): start afresh
        if (painted) end(false);
        good = snap(fr.top); want = { fn: s.focusNode, fo: s.focusOffset }; fx = fr.left; fest = fr.top; pend = null; return;
      }
      dragAt = performance.now();
      // where the browser's spot is, as it was before any scroll the browser made towards it
      const base = ourTop != null ? ourTop : good.st, shift = sc.scrollTop - base;
      const top = fr.top + shift, bot = fr.bottom + shift;
      // The two readings of the spot: A, the finger is there; B, the browser made its mistake and the finger is at B.
      // The mistake only happens once the finger is off the note area, so a spot off the screen is never taken as
      // the finger itself: B is. A spot on the screen is the finger, unless B (off the note) fits the finger's path
      // better - near the start of a note the mistaken spot can land on the screen.
      const pe = this.doc.pages.map(p => this.els.get(p.id)).find(x => x && x.txt === t), uz = pe ? this.unitScale(pe) : 1;
      const top0 = pe ? pe.el.getBoundingClientRect().top + shift : top, B = top0 + (top - top0) / uz;
      const inA = bot > v.top - 2 && top < v.bottom + 2, outB = B > v.bottom || B < v.top, est = fest != null ? fest : good.fc;
      let at, inside;
      if (inA && (!outB || Math.abs(top - est) <= Math.abs(B - est))) { at = top; inside = true; }
      else { at = B; inside = false; }   // off the note: past the edge; or over it while the browser is still wrong
      // Now and then the browser's spot is wrong twice over (seen on a phone: the finger below the note, both readings
      // far above). The finger moves in small steps, so a reading off the note far from where the finger just was is
      // skipped; two such readings in a row that agree are taken (a quick finger, or a wrong estimate to recover from).
      const H = v.bottom - v.top, far = !inside && Math.abs(at - est) > Math.max(200, H * 0.4);
      const agrees = pend != null && Math.abs(at - pend) < Math.max(60, H * 0.12);
      if (window.__qxSelDebug) window.__qxSelDebug.push({ t: Math.round(dragAt), A: Math.round(top), B: Math.round(B), est: Math.round(est), at: Math.round(at), inside, skip: far && !agrees, away, hov: hoverY != null, st: Math.round(sc.scrollTop) });
      if (far && !agrees) { pend = at; if (shift) sc.scrollTop = base; if (painted) paint(); return; }
      pend = null; fest = at;
      if (!inside) {
        // the browser's spot is not used, and its scroll towards it is undone
        takeOver(); if (sc.scrollTop !== ourTop) sc.scrollTop = ourTop;
        if (at > v.bottom || at < v.top) { pull = at > v.bottom ? at - v.bottom : v.top - at; goAway(at > v.bottom ? 1 : -1, null); }
        else { pull = 0; goAway(at > (v.top + v.bottom) / 2 ? 1 : -1, at); }
        return;
      }
      // the finger is on the note, so the browser's spot is right; a small scroll the browser makes towards it is kept
      // in the middle of the note, and undone once the app is in charge
      let ty = top, by = bot; if (shift) { if (painted) sc.scrollTop = ourTop; else { ty = fr.top; by = fr.bottom; } }
      if (away && hoverY == null) {
        // back from past the edge: while the finger rests on the edge line the spot trails a line behind what is
        // already selected, so the selection is not cut back then
        const atEdge = away > 0 ? by > v.bottom - L * 1.2 : ty < v.top + L * 1.2;
        const behind = (aN, aO, bN, bO) => { try { const x = document.createRange(), y = document.createRange(); x.setStart(aN, aO); y.setStart(bN, bO); return x.compareBoundaryPoints(Range.START_TO_START, y) < 0; } catch (e) { return false; } };
        if (atEdge && want && (away > 0 ? behind(s.focusNode, s.focusOffset, want.fn, want.fo) : behind(want.fn, want.fo, s.focusNode, s.focusOffset))) { paint(); return; }
      }
      halt();
      good = snap(ty); if (painted) good.st = ourTop; want = { fn: s.focusNode, fo: s.focusOffset }; fx = Math.max(v.left + 4, Math.min(v.right - 4, fr.left));
      // close to an edge: the finger may leave the note with the next move, so the app takes over the painting now (it
      // looks the same) and keeps the view where it is, until the handle is let go
      if (by > v.bottom - L * 2 || ty < v.top + L * 2) takeOver();
      paint();
    });
  },
  restoreSel(t) {
    this._cmdAt = performance.now();
    const s = window.getSelection(), inside = s.rangeCount && t.contains(s.anchorNode);
    if (document.activeElement !== t && !t.contains(document.activeElement)) t.focus({ preventScroll: true });
    if (!inside && this.lastRange && t.contains(this.lastRange.startContainer)) { s.removeAllRanges(); s.addRange(this.lastRange); }
  },
  /* Formatting a selection that runs past the screen (all of a long note, say) made the browser scroll to the end of the
     selection. The paragraph at the top of the screen stays where it was instead. */
  keepView(fn) {
    const sc = this.$scroll, r = sc.getBoundingClientRect(), sl = sc.scrollLeft, st = sc.scrollTop;
    // the first line in view (with text selected the note runs behind the top bar: look below it)
    const tb = document.getElementById('edBar'), y = Math.max(r.top, tb && tb.offsetParent ? tb.getBoundingClientRect().bottom : r.top) + 8;
    let a = (document.elementsFromPoint ? document.elementsFromPoint(r.left + r.width / 2, y) : [document.elementFromPoint(r.left + r.width / 2, y)]).find(e => e && e.closest && e.closest('.txt')), t = a && a.closest('.txt');
    if (t) while (a && a.parentElement !== t) a = a.parentElement; else a = null;   // the paragraph itself survives formatting
    const y0 = a ? a.getBoundingClientRect().top : 0, gen = this._viewGen = (this._viewGen || 0) + 1;
    try { return fn(); } finally {
      const back = () => { if (a && a.isConnected) sc.scrollTop += a.getBoundingClientRect().top - y0; else sc.scrollTop = st; sc.scrollLeft = sl; };
      back(); requestAnimationFrame(() => { if (this._viewGen === gen) back(); });   // a jump made meanwhile (Nav) wins over the late correction
    }
  },
  exec(cmd, val) {
    const t = this.activeEl(); if (!t) return;
    this.keepView(() => {
      this.restoreSel(t);
      document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor' || cmd === 'fontName');
      document.execCommand(cmd, false, val || null); this.touch();
    });
  },
  /* "Automatic" text colour / "No colour" background: apply a marker colour, then strip it so the text follows the page again */
  clearColor(cmd) {
    const t = this.activeEl(); if (!t) return;
    this.exec(cmd, '#010203'); const prop = cmd === 'hiliteColor' ? 'backgroundColor' : 'color';
    t.querySelectorAll('[style]').forEach(el => { if (/rgb\(1, 2, 3\)|#010203/i.test(el.style[prop])) { el.style[prop] = ''; if (!el.getAttribute('style').trim()) { el.removeAttribute('style'); if (el.tagName === 'SPAN' && !el.attributes.length) el.replaceWith(...el.childNodes); } } });
    t.querySelectorAll('font[color]').forEach(f => { if (/#010203/i.test(f.getAttribute('color'))) f.replaceWith(...f.childNodes); });
    this.touch();
  },
  /* exact text size on the selection; keeps the text selected afterwards so the size can be changed again */
  setSizePx(px) { return this.keepView(() => this.setSizePx0(px)); },
  setSizePx0(px) {
    const t = this.activeEl(); if (!t || !px) return; this._cmdAt = performance.now();
    this.restoreSel(t); document.execCommand('styleWithCSS', false, false); document.execCommand('fontSize', false, '7');
    const made = [];
    t.querySelectorAll('font[size="7"]').forEach(f => { const s = document.createElement('span'); s.style.fontSize = px + 'px'; while (f.firstChild) s.appendChild(f.firstChild); f.replaceWith(s); made.push(s); });
    t.querySelectorAll('span[style*="xxx-large"]').forEach(s => { s.style.fontSize = px + 'px'; made.push(s); });
    for (const m of made) m.querySelectorAll('[style*="font-size"]').forEach(x => { x.style.fontSize = ''; if (!x.getAttribute('style').trim()) x.removeAttribute('style'); });
    this._cmdAt = performance.now();
    if (made.length) { const r = document.createRange(); r.setStartBefore(made[0]); r.setEndAfter(made[made.length - 1]); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); this.lastRange = r.cloneRange(); }
    // only a cursor: the browser keeps the size for the next letters as its largest size; it is swapped for the size
    // picked as soon as they are typed (pendingSize), and the size box shows the pick meanwhile
    const sel = window.getSelection();
    this._pendPx = !made.length && sel.rangeCount && sel.isCollapsed ? { px, node: sel.anchorNode, off: sel.anchorOffset } : null;
    this.fitPage(this.curPage || this.doc.pages[0]); this.touch();
  },
  /* The cursor, or the moving end of a selection, brought into the part of the note that is really on screen: below the
     top bar and above the toolbar and the keyboard. Used when the keyboard comes up after a tap or a selection. */
  revealSel(smooth = true) {
    const s = window.getSelection(); if (!s.rangeCount || !this.$scroll) return 0;
    const n = s.focusNode, o = s.focusOffset; if (!n || !this.$ed || !this.$ed.contains(n)) return 0;
    const r = document.createRange(); try { r.setStart(n, o); r.collapse(true); } catch (e) { return 0; }
    let b = r.getClientRects()[0]; if (!b) { const e = n.nodeType === 3 ? n.parentElement : (n.childNodes[Math.min(o, n.childNodes.length - 1)] || n); b = e && e.getBoundingClientRect ? e.getBoundingClientRect() : null; }
    if (!b || (!b.height && !b.top)) return 0;
    const head = document.getElementById('edBar'), bar = document.getElementById('textBar'), kb = this._kbNative;
    const top = (head ? head.getBoundingClientRect().bottom : 0) + 12;
    const br = bar && bar.getClientRects().length ? bar.getBoundingClientRect() : null;
    let bottom = br && br.height ? br.top : kb && kb.up && kb.top != null ? kb.top : (window.visualViewport ? visualViewport.height : innerHeight);
    bottom -= 16;
    const dy = b.bottom > bottom ? b.bottom - bottom + 8 : b.top < top ? b.top - top : 0;
    if (Math.abs(dy) < 2) return 0;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.$scroll.scrollBy({ top: dy, behavior: smooth && !reduce ? 'smooth' : 'auto' });
    return dy;
  },
  /* the size picked with only a cursor, while the cursor has not moved */
  pendingPx() { const p = this._pendPx, s = window.getSelection(); return p && s.rangeCount && s.isCollapsed && s.anchorNode === p.node && s.anchorOffset === p.off ? p.px : 0; },
  pendingSize(txt) {
    const p = this._pendPx; if (!p) return;
    const bits = [...txt.querySelectorAll('font[size="7"], span[style*="xxx-large"]')]; if (!bits.length) { this._pendPx = null; return; }
    const s = window.getSelection(), a = s.rangeCount ? [s.anchorNode, s.anchorOffset] : null;
    for (const f of bits) {
      if (f.tagName === 'SPAN') { f.style.fontSize = p.px + 'px'; continue; }
      const sp = document.createElement('span'); sp.style.fontSize = p.px + 'px'; f.parentNode.insertBefore(sp, f); while (f.firstChild) sp.appendChild(f.firstChild); f.remove();
    }
    if (a && a[0] && a[0].isConnected) { const r = document.createRange(); r.setStart(a[0], Math.min(a[1], a[0].nodeType === 3 ? a[0].length : a[0].childNodes.length)); r.collapse(true); s.removeAllRanges(); s.addRange(r); this.lastRange = r.cloneRange(); }
    this._pendPx = null;
  },
  stepSize(dir) {
    const t = this.activeEl(); if (!t) return; this.restoreSel(t);
    const sizes = [10, 12, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 56, 64, 72], sel = window.getSelection(); if (!sel.rangeCount) return;
    let n = sel.anchorNode; if (n && n.nodeType === 1 && n.childNodes[sel.anchorOffset]) n = n.childNodes[sel.anchorOffset]; n = n && (n.nodeType === 3 ? n.parentElement : n); if (!n) return;
    const cur = parseFloat(getComputedStyle(n).fontSize) || this.fontPx; let i = dir > 0 ? sizes.findIndex(s => s > cur + 0.5) : sizes.length - 1 - sizes.slice().reverse().findIndex(s => s < cur - 0.5);
    if (i < 0 || i >= sizes.length) i = dir > 0 ? sizes.length - 1 : 0;
    this.setSizePx(sizes[i]); UI.toast(sizes[i] + ' px', 900);
  },
  closest(sel) { const s = window.getSelection(); let n = s.anchorNode; if (!n) return null; if (n.nodeType === 3) n = n.parentElement; const e = n && n.closest(sel); return e && this.activeEl() && this.activeEl().contains(e) ? e : null; },
  /* remove bold / colours / sizes / fonts from the selection; with nothing selected, from the whole current line */
  clearFormatting() {
    const t = this.activeEl(); if (!t) return; this.restoreSel(t);
    const s = window.getSelection();
    if (s.rangeCount && s.isCollapsed) { const b = this.closest('p,div,li,h1,h2,h3,blockquote,pre'); if (b && b !== t) { const r = document.createRange(); r.selectNodeContents(b); s.removeAllRanges(); s.addRange(r); } }
    document.execCommand('removeFormat');
    if (s.rangeCount) { let n = s.anchorNode; n = n && (n.nodeType === 3 ? n.parentElement : n); const b = n && n.closest('h1,h2,h3,blockquote,pre'); if (b && t.contains(b)) document.execCommand('formatBlock', false, 'p'); }
    this.touch(); UI.toast('Formatting cleared', 1200);
  },
  checklist() {
    const inTodo = this.closest('ul.todo');
    this.exec('insertUnorderedList');
    if (!inTodo) { const ul = this.closest('ul'); if (ul) ul.classList.add('todo'); }
    this.touch();
  },
  /* headings, quotes and code back to a normal line */
  normalText() { this.exec('formatBlock', 'div'); },
  async insertLink() {
    const url = await UI.prompt('Insert link', this.lastLink || 'https://', { ok: 'Add', message: this.lastLink ? 'This is the link you last removed. Change it or tap Add.' : null }); if (!url) return;
    const t = this.activeEl(); this.restoreSel(t);
    const sel = window.getSelection();
    if (sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${encodeURI(url).replace(/"/g, '')}">${url.replace(/[<>&]/g, '')}</a>&nbsp;`);
    else document.execCommand('createLink', false, url);
    this.touch();
  },
  async insertTable() {
    const r = h('input', { type: 'number', min: 1, max: 30, value: 3 }), c = h('input', { type: 'number', min: 1, max: 8, value: 3 });
    const v = await UI.modal('Insert table', h('div.form', h('label', 'Rows', r), h('label', 'Columns', c)), [{ label: 'Cancel', value: false }, { label: 'Insert', primary: true, value: true }]);
    if (!v) return;
    const R = Math.max(1, Math.min(30, +r.value || 3)), C = Math.max(1, Math.min(8, +c.value || 3));
    let html = '<table><tbody>';
    for (let i = 0; i < R; i++) { html += '<tr>'; for (let j = 0; j < C; j++) html += '<td><br></td>'; html += '</tr>'; }
    const t = this.activeEl(); this.restoreSel(t);   // put it where the cursor was before the dialog opened
    document.execCommand('insertHTML', false, html + '</tbody></table><p><br></p>'); this.fitPage(this.curPage || this.doc.pages[0]); this.touch();
  },
  tableOp(op, cell) {
    const td = cell && cell.isConnected ? cell : this.closest('td,th'); if (!td) return UI.toast('Place the cursor inside a table first');
    const tr = td.parentElement, table = tr.closest('table'), ci = Array.from(tr.children).indexOf(td);
    const mk = () => { const c = document.createElement('td'); c.innerHTML = '<br>'; return c; };
    if (op === 'rowAbove' || op === 'rowBelow') { const nr = document.createElement('tr'); Array.from(tr.children).forEach(() => nr.appendChild(mk())); tr.parentElement.insertBefore(nr, op === 'rowAbove' ? tr : tr.nextSibling); }
    else if (op === 'colLeft' || op === 'colRight') Array.from(table.rows).forEach(r => r.insertBefore(mk(), op === 'colLeft' ? r.children[ci] : r.children[ci + 1] || null));
    else if (op === 'delRow') { tr.remove(); if (!table.rows.length) table.remove(); }
    else if (op === 'delCol') { Array.from(table.rows).forEach(r => r.children[ci] && r.children[ci].remove()); if (!table.rows[0] || !table.rows[0].children.length) table.remove(); }
    else if (op === 'delTable') table.remove();
    this.touch(); this.fitPage(this.curPage || this.doc.pages[0]); this.tableUI();
  },
  /* Table helpers, like Apple Notes: with the cursor in a table, the + under it adds a row, the + beside it adds a
     column, and the small handles beside the current row and above the current column open the row / column actions.
     Tab moves to the next cell and adds a row at the end. */
  tableUI() {
    const td = !this.note || this.reading || this.mode !== 'text' ? null : this.closest('td,th'), table = td && td.closest('table');
    if (!table) { if (this.tblEls) { for (const el of Object.values(this.tblEls)) el.remove(); this.tblEls = null; } this.tblTd = null; return; }
    if (!this.tblEls) {
      const mk = (cls, label, html, fn) => { const b = h('button.tbl-ui.' + cls, { type: 'button', title: label, 'aria-label': label, html, onpointerdown: e => e.preventDefault(), onclick: e => { e.preventDefault(); fn(); } }); document.body.appendChild(b); return b; };
      this.tblEls = {
        row: mk('tbl-add', 'Add a row', ico('plus', 16), () => this.tableAdd('row')),
        col: mk('tbl-add', 'Add a column', ico('plus', 16), () => this.tableAdd('col')),
        rh: mk('tbl-h.tbl-rh', 'Row options', '<i></i><i></i><i></i>', () => this.tableMenu('row')),
        ch: mk('tbl-h.tbl-ch', 'Column options', '<i></i><i></i><i></i>', () => this.tableMenu('col')),
      };
    }
    this.tblTd = td;
    const tr = table.getBoundingClientRect(), rr = td.parentElement.getBoundingClientRect(), cr = td.getBoundingClientRect(), E = this.tblEls;
    const put = (el, x, y) => { el.style.left = Math.round(Math.max(2, Math.min(innerWidth - 30, x))) + 'px'; el.style.top = Math.round(y) + 'px'; };
    put(E.row, tr.left + tr.width / 2 - 14, tr.bottom + 6);
    put(E.col, tr.right + 34 > innerWidth ? tr.right - 32 : tr.right + 6, tr.top + tr.height / 2 - 14);
    put(E.rh, tr.left - 26 < 2 ? tr.left + 2 : tr.left - 26, rr.top + rr.height / 2 - 12);
    put(E.ch, cr.left + cr.width / 2 - 12, tr.top - 28);
  },
  caretIn(cell) { const s = window.getSelection(), r = document.createRange(); r.selectNodeContents(cell); r.collapse(true); s.removeAllRanges(); s.addRange(r); },
  tableAdd(kind) {
    const td = this.tblTd; if (!td || !td.isConnected) return; const table = td.closest('table'), mk = () => { const c = document.createElement('td'); c.innerHTML = '<br>'; return c; };
    if (kind === 'row') { const last = table.rows[table.rows.length - 1], nr = document.createElement('tr'); for (let i = 0; i < last.children.length; i++) nr.appendChild(mk()); last.parentElement.appendChild(nr); this.caretIn(nr.children[Math.min(td.cellIndex, nr.children.length - 1)] || nr.children[0]); }
    else { for (const r of table.rows) r.appendChild(mk()); this.caretIn(td.parentElement.lastElementChild); }
    this.touch(); this.fitPage(this.curPage || this.doc.pages[0]); requestAnimationFrame(() => this.tableUI());
  },
  tableMenu(kind) {
    const td = this.tblTd; if (!td || !td.isConnected) return;
    const run = op => this.tableOp(op, td), del = { label: 'Delete table', icon: 'trash', danger: true, onClick: () => run('delTable') };
    const table = td.closest('table'), first = td.parentElement === table.rows[0], isHead = first && [...td.parentElement.cells].every(c => c.tagName === 'TH');
    UI.sheet(kind === 'row' ? 'Row' : 'Column', kind === 'row'
      ? [{ label: 'Insert row above', icon: 'plus', onClick: () => run('rowAbove') }, { label: 'Insert row below', icon: 'plus', onClick: () => run('rowBelow') },
        first ? { label: isHead ? 'Make it a normal row' : 'Make it a header row', icon: 'table', onClick: () => Tools.headerRow(table) } : null,
        { label: 'Delete row', icon: 'trash', danger: true, onClick: () => run('delRow') }, { divider: true }, del].filter(Boolean)
      : [{ label: 'Sort A to Z', icon: 'sortUp', onClick: () => Tools.sortCol(td, 1) }, { label: 'Sort Z to A', icon: 'sortDown', onClick: () => Tools.sortCol(td, -1) }, { label: 'Total and average', icon: 'sigma', onClick: () => Tools.colTotal(td) }, { divider: true },
        { label: 'Insert column left', icon: 'plus', onClick: () => run('colLeft') }, { label: 'Insert column right', icon: 'plus', onClick: () => run('colRight') }, { label: 'Delete column', icon: 'trash', danger: true, onClick: () => run('delCol') }, { divider: true }, del]);
  },
  tableTab(td, back) {
    const cells = Array.from(td.closest('table').querySelectorAll('td,th')), i = cells.indexOf(td);
    if (back) { if (i > 0) this.caretIn(cells[i - 1]); return; }
    if (i < cells.length - 1) this.caretIn(cells[i + 1]); else { this.tblTd = td; this.tableAdd('row'); }
  },

  /* ---------- images ---------- */
  imageMenu() {
    UI.sheet('Insert image or video', [
      { label: 'Video from device', icon: 'play', sub: 'Plays inside the note', onClick: async () => { for (const f of await UI.pickFile('video/*', true)) await More.insertVideo(f); } },
      { label: 'Choose from device', icon: 'image', onClick: async () => { for (const f of await UI.pickFile('image/*', true)) await this.insertImage(f); } },
      { label: 'Scan document', icon: 'file', sub: 'Photo, then crop and clean up like a scanner', onClick: () => Scanner.capture() },
      { label: 'Take a photo', icon: 'scan', onClick: async () => { const f = (await UI.pickFile('image/*', false, 'environment'))[0]; if (f) this.insertImage(f); } },
    ]);
  },
  async shrinkImage(file, max = 1600) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      if (k === 1 && file.size < 900000) return file;
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const png = file.type === 'image/png' || file.type === 'image/gif' || file.type === 'image/webp';
      return (await canvasBlob(c, png ? 'image/png' : 'image/jpeg', 0.9)) || file;
    } catch (e) { return file; } finally { URL.revokeObjectURL(url); }
  },
  async putBlob(blob, prefix) { const id = (prefix || 'b') + '-' + DB.uid().replace(/[^\w-]/g, '').slice(0, 24); await DB.putBlob(id, this.note.id, blob, this.key); return id; },
  async insertImage(file) {
    if (!file || !file.type.startsWith('image/')) { if (file) UI.toast('That file is not a picture'); return; }
    try { file = await DB.mem(file); } catch (e) { UI.toast('Could not read that picture'); return; }
    let blob; try { blob = await this.shrinkImage(file); } catch (e) { UI.toast(/heic|heif/i.test(file.type) ? 'HEIC photos are not supported here: set the camera to JPEG or share as JPEG' : 'That picture could not be opened'); return; } const id = await this.putBlob(blob, 'img');
    const url = URL.createObjectURL(blob); this.urls.push(url);
    const t = this.activeEl(); this.restoreSel(t);
    const sel = window.getSelection();
    if (!sel.rangeCount || !t.contains(sel.anchorNode)) { const r = document.createRange(); r.selectNodeContents(t); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
    document.execCommand('insertHTML', false, `<img data-blob="${id}" src="${url}" style="width:60%"><br>`);
    this.touch();
  },
  async resolveBlobs(root) {
    for (const img of root.querySelectorAll('img[data-blob],video[data-blob]')) {
      if (img.getAttribute('src') && img.src.startsWith('blob:')) continue;
      const b = await DB.getBlob(img.dataset.blob, this.key);
      if (b) { const u = URL.createObjectURL(b); this.urls.push(u); img.src = u; } else img.alt = 'Image missing';
    }
    // a video is one solid block in the text: a tap selects it instead of placing the cursor in it
    for (const v of root.querySelectorAll('video')) { v.setAttribute('contenteditable', 'false'); if (!v.getAttribute('preload') || v.getAttribute('preload') === 'metadata') v.setAttribute('preload', 'auto'); }
    this.vidControls(root);
  },
  /* While editing, videos show no player controls: Android's WebView keeps every tap on the controls to itself, so a
     video could never be selected. A tap selects it and Play (in its bar, or the big button on it) starts it with
     controls, which stay until you tap somewhere else. Reading mode always shows the controls. */
  vidControls(root) {
    for (const v of (root || this.$pages || document).querySelectorAll('video')) v.controls = this.reading || v === this.playVid;
  },
  playVideo(v) {
    this.hideImgBar(); this.playVid = v; v.controls = true;
    const p = v.play(); if (p && p.catch) p.catch(() => {});
  },
  stopVideoUI(e) {
    const v = this.playVid; if (!v || (e && e.target === v)) return;
    if (v.isConnected && !v.paused && !v.ended) return;   // still playing: keep its controls so it can be paused
    this.playVid = null; if (!this.reading) v.controls = false;
  },
  /* Picture bar (Samsung-style floating bar): alignment left / centre / right, size − % +, Crop and a ⋮ menu with the rest.
     It sits under the top bar and can be dragged anywhere by its grip; a round corner handle on the picture resizes it. */
  showImgBar(img) {
    this.hideImgBar(); this.selImg = img; img.classList.add('sel'); this.hideLinkPop();
    const vid = img.tagName === 'VIDEO';
    const a = document.activeElement; if (a && a.isContentEditable && a.blur) a.blur();   // a picture tap never brings up the keyboard
    const pw = () => img.parentElement.getBoundingClientRect().width || 1, pct = () => Math.round(img.getBoundingClientRect().width / pw() * 100);
    const setW = p => { img.style.width = Math.max(8, Math.min(100, Math.round(p))) + '%'; img.style.height = ''; };
    const refresh = () => { this.touch(); this.fitPage(this.curPage || this.doc.pages[0]); setTimeout(() => this.selImg === img && this.showImgBar(img), 20); };
    const resize = f => { setW(pct() * f); refresh(); };
    const align = m => { img.style.display = 'block'; img.style.float = ''; img.style.margin = m; refresh(); };
    const cur = img.style.margin || '';
    const btn = (icon, title, fn, on) => h('button' + (on ? '.on' : ''), { html: ico(icon, 18), onclick: fn, title, 'aria-label': title });
    const copyImg = async cut => {
      try { const b = await DB.getBlob(img.dataset.blob, this.key); const png = b.type === 'image/png' ? b : await new Promise(async r => { const bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); r(await canvasBlob(c, 'image/png')); });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); UI.toast(cut ? 'Picture cut' : 'Picture copied'); } catch (e) { UI.toast('Copying pictures is not supported here'); if (cut) return; }
      if (cut) { img.remove(); this.hideImgBar(); this.touch(); }
    };
    const moreBtn = btn('more', 'More', () => {
      const items = vid ? [['fit', 'Fit to page width'], ['save', 'Save video'], ['del', 'Delete']]
        : [['crop', 'Crop'], ['rotate', 'Rotate 90°'], ['fit', 'Fit to page width'], ['copy', 'Copy'], ['cut', 'Cut'], ['ocr', 'Copy text from picture'], ['save', 'Save picture'], ['del', 'Delete']];
      Panel.list(moreBtn, items.map(([v, l]) => ({ value: v, label: l, style: v === 'del' ? { color: 'var(--danger)' } : {} })), null, async v => {
        if (v === 'crop') More.cropImage(img); else if (v === 'rotate') More.rotateImage(img, 90); else if (v === 'fit') { img.style.display = 'block'; img.style.margin = '0 auto'; setW(100); refresh(); }
        else if (v === 'copy') copyImg(false); else if (v === 'cut') copyImg(true); else if (v === 'ocr') Assist.imageText(img);
        else if (v === 'save') { const b = await DB.getBlob(img.dataset.blob, this.key); if (b) Platform.deliver(b, vid ? 'Quillix-video-' + Date.now() + '.' + ((b.type.split('/')[1] || 'mp4').replace('quicktime', 'mov')) : 'Quillix-picture-' + Date.now() + (b.type === 'image/png' ? '.png' : '.jpg'), vid ? 'Video' : 'Picture'); }
        else if (v === 'del') { img.remove(); this.hideImgBar(); this.touch(); this.fitPage(this.curPage || this.doc.pages[0]); }
      }, { cls: 'sp-menu' });
    });
    const grip = h('span.imggrip', { title: 'Drag to move this bar', 'aria-label': 'Move bar', html: ico('grip', 16) });
    const bar = h('div.imgbar', { onpointerdown: e => e.preventDefault() }, grip,
      btn('alignL', 'Align left', () => align('0 auto 0 0'), cur === '0px auto 0px 0px'), btn('alignC', 'Centre', () => align('0 auto'), cur === '0px auto'), btn('alignR', 'Align right', () => align('0 0 0 auto'), cur === '0px 0px 0px auto'), h('span.tsep'),
      btn('minus', 'Smaller', () => resize(0.85)), h('span.imgpct', pct() + '%'), btn('plus', 'Larger', () => resize(1.18)), h('span.tsep'),
      vid ? btn('play', 'Play', () => this.playVideo(img)) : btn('scan', 'Crop', () => More.cropImage(img)), moreBtn);
    document.body.appendChild(bar); this.imgBar = bar;
    const top = this.$scroll.getBoundingClientRect().top, P = this.imgBarPos;
    const place = (x, y) => { bar.style.left = Math.max(4, Math.min(innerWidth - bar.offsetWidth - 4, x)) + 'px'; bar.style.top = Math.max(4, Math.min(innerHeight - bar.offsetHeight - 4, y)) + 'px'; };
    place(P ? P[0] : (innerWidth - bar.offsetWidth) / 2, P ? P[1] : top + 8);
    let d = null;
    grip.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId); const r = bar.getBoundingClientRect(); d = [e.clientX - r.left, e.clientY - r.top]; });
    grip.addEventListener('pointermove', e => { if (!d || !e.buttons) return; place(e.clientX - d[0], e.clientY - d[1]); });
    grip.addEventListener('pointerup', () => { if (d) { const r = bar.getBoundingClientRect(); this.imgBarPos = [r.left, r.top]; } d = null; });
    /* corner handle: drag to resize like Samsung Notes */
    const hd = h('span.imghandle', { 'aria-label': 'Drag to resize' }), placeH = () => { const q = img.getBoundingClientRect(); hd.style.left = (q.right - 13) + 'px'; hd.style.top = (q.bottom - 13) + 'px'; };
    let sx = 0, sw = 0;
    hd.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); hd.setPointerCapture(e.pointerId); sx = e.clientX; sw = img.getBoundingClientRect().width; });
    hd.addEventListener('pointermove', e => { if (!e.buttons) return; const m = img.style.margin === '0px auto' ? 2 : 1; setW((sw + (e.clientX - sx) * m) / pw() * 100); if (this.imgPlaceH) this.imgPlaceH(); else placeH(); const p = bar.querySelector('.imgpct'); if (p) p.textContent = pct() + '%'; });
    hd.addEventListener('pointerup', () => refresh());
    document.body.appendChild(hd); this.imgHandle = hd;
    let pb = null;
    if (vid) { pb = h('button.vidplay', { type: 'button', title: 'Play', 'aria-label': 'Play video', html: ico('play', 30), onpointerdown: e => e.preventDefault(), onclick: () => this.playVideo(img) }); document.body.appendChild(pb); this.vidPlayBtn = pb; }
    const placeAll = () => { placeH(); if (pb) { const q = img.getBoundingClientRect(); pb.style.left = (q.left + q.width / 2 - 30) + 'px'; pb.style.top = (q.top + q.height / 2 - 30) + 'px'; } };
    placeAll(); this.imgPlaceH = placeAll;
  },
  hideImgBar() { this.imgPlaceH = null; if (this.vidPlayBtn) { this.vidPlayBtn.remove(); this.vidPlayBtn = null; } if (this.imgHandle) { this.imgHandle.remove(); this.imgHandle = null; } if (this.imgBar) { this.imgBar.remove(); this.imgBar = null; } if (this.selImg) { this.selImg.classList.remove('sel'); this.selImg = null; } },

  /* ================= draw toolbar ================= */
  /* Handwriting toolbar, laid out like Samsung Notes: pen, highlighter, eraser, selection, undo/redo, handwriting to text,
     shape snap — tap a tool again for its settings card (type, size, opacity, colours). Then Quillix extras. */
  buildDrawBar() {
    const keep = e => e.preventDefault();
    const U = this.drawUnits = [], add = (id, label, g, ...els) => U.push({ id, label, g, els });
    const tool = (label, html, onclick) => h('button.tool', { title: label, 'aria-label': label, html, onpointerdown: keep, onclick });
    const tb = (icon, label, fn, cls) => h('button.tb' + (cls ? '.' + cls : ''), { title: label, 'aria-label': label, html: ico(icon, 20), onpointerdown: keep, onclick: fn });
    if (!this.lastPen || !InkTools.isPen(this.lastPen) || this.lastPen === 'highlighter') this.lastPen = 'ballpoint';
    this.penMainBtn = tool('Pen (tap again for pen settings)', this.penIcon(this.lastPen), () => { if (this.tool.id === this.lastPen && this.mode === 'draw' && !this.shapeDraw) this.penSettings(this.penMainBtn, 'pen'); else this.selectTool(this.lastPen); });
    this.hlBtn = tool('Highlighter (tap again for settings)', this.penIcon('highlighter'), () => { if (this.tool.id === 'highlighter' && this.mode === 'draw' && !this.shapeDraw) this.penSettings(this.hlBtn, 'hl'); else this.selectTool('highlighter'); });
    this.eraserBtn = tool('Eraser (tap again for settings)', ico('eraser', 24), () => { if (this.tool.id === 'eraser' && this.mode === 'draw') this.eraserSettings(this.eraserBtn); else this.selectTool('eraser'); });
    this.lassoBtn = tool('Selection', ico('lasso', 24), () => this.selectTool('lasso'));
    add('pen', 'Pen', 1, this.penMainBtn); add('highlighter', 'Highlighter', 1, this.hlBtn); add('eraser', 'Eraser', 1, this.eraserBtn); add('lasso', 'Selection', 1, this.lassoBtn);
    add('undo', 'Undo', 2, tb('undo', 'Undo', () => this.undo(), 'mob.q-undo')); add('redo', 'Redo', 2, tb('redo', 'Redo', () => this.redo(), 'mob.q-redo'));
    add('hw', 'Handwriting to text', 3, tb('spen2text', 'Handwriting to text and more', () => Assist.inkMenu()));
    this.shapeBtn = tb('shape', 'Shapes: snap when you hold still, or draw perfect shapes', () => this.shapeSettings(this.shapeBtn));
    add('shape', 'Shapes', 3, this.shapeBtn);
    this.colorDot = h('button.tb.cdot', { title: 'Pen colour', 'aria-label': 'Pen colour', onpointerdown: keep, onclick: () => ColorPicker.popover(this.colorDot, { title: 'Pen colour', value: this.tool.color, onPick: c => this.setColor(c) }) }, h('i'));
    add('colors', 'Pen colour', 4, this.colorDot);
    this.favBox = h('span.favpens'); add('fav', 'Favourite pens', 4, this.favBox); this.renderFavs();
    add('ruler', 'Ruler', 5, this.rulerBtn = tb('ruler', 'Ruler: draw straight lines along it', () => More.toggleRuler()));
    this.penOnlyBtn = tb('hand', 'S Pen only (fingers scroll)', () => { this.penOnly = !this.penOnly; this.savePrefs(); this.syncDrawUI(); UI.toast(this.penOnly ? 'Pen only: fingers scroll and zoom' : 'Fingers can draw'); });
    add('penonly', 'Pen only mode', 5, this.penOnlyBtn);
    this.layoutBar('draw');
    this.selectTool(this.tool.id, true);
  },
  /* distinct pen drawings so each pen type is recognisable; the coloured part shows the pen's current colour */
  penIcon(id) {
    const body = 'fill="#d5d9e2" stroke="#6b7280" stroke-width="1.1" stroke-linejoin="round"', tip = 'fill="var(--pc)"';
    const T = {
      ballpoint: `<rect x="11.5" y="2" width="7" height="15" rx="2" ${body}/><path d="M11.5 17h7l-3.5 9z" ${body}/><path d="M14 23.5h2L15 26.5z" ${tip}/><rect x="11.5" y="5" width="7" height="2.4" ${tip} opacity=".85"/>`,
      fountain: `<rect x="11" y="2" width="8" height="13" rx="2.5" ${body}/><path d="M10.5 15h9l-4.5 12z" ${tip}/><path d="M15 18v6" stroke="#fff" stroke-width="1" opacity=".8"/><circle cx="15" cy="18.5" r="1" fill="#fff" opacity=".8"/>`,
      pencil: `<path d="M11.5 2h7v15h-7z" fill="#f2c94c" stroke="#8a6d1f" stroke-width="1.1"/><path d="M13.8 2v15M16.2 2v15" stroke="#c89b23" stroke-width=".8"/><path d="M11.5 17h7l-3.5 7.5z" fill="#efd3a7" stroke="#8a6d1f" stroke-width="1.1" stroke-linejoin="round"/><path d="M13.6 21.6h2.8L15 25z" ${tip}/>`,
      marker: `<rect x="9.5" y="2" width="11" height="14" rx="2.5" ${body}/><rect x="9.5" y="4" width="11" height="3" ${tip}/><path d="M11.5 16h7v3h-7z" ${body}/><path d="M12.5 19h5v6.5h-5z" ${tip}/>`,
      brush: `<rect x="13.2" y="2" width="3.6" height="12" rx="1.6" fill="#b07a4a" stroke="#6b4a2b" stroke-width="1"/><path d="M12.2 13.5h5.6v3.5h-5.6z" ${body}/><path d="M12.2 17c-1 3 1 6.5 2.8 10 1.8-3.5 3.8-7 2.8-10z" ${tip}/>`,
      calligraphy: `<rect x="11.5" y="2" width="7" height="14" rx="2" ${body}/><path d="M10.5 16h9v3.5l-9 5.5z" ${tip}/><path d="M10.5 25l9-5.5" stroke="#fff" stroke-width=".9" opacity=".7"/>`,
      highlighter: `<rect x="8.5" y="3" width="13" height="13" rx="3" ${body}/><path d="M10.5 16h9v3h-9z" ${body}/><path d="M11 19h8v3.5l-8 3.5z" ${tip} opacity=".8"/><rect x="8.5" y="6" width="13" height="2.5" ${tip} opacity=".6"/>`,
    };
    return `<svg class="penico" width="30" height="30" viewBox="0 0 30 30">${T[id] || T.ballpoint}</svg>`;
  },
  /* Samsung-style pen settings: pen types, live preview, size with - / +, opacity and colours */
  /* Samsung-style pen card: pen types, live preview, size with - / +, opacity, colours. kind 'pen' | 'hl' */
  penSettings(anchor, kind = 'pen') {
    if (Panel.isOpen(anchor)) { Panel.close(); return; }
    const body = h('div.pp-body');
    const draw = () => {
      const id = this.tool.id; body.textContent = '';
      const ids = kind === 'hl' ? [] : Object.keys(InkTools.PENS).filter(k => k !== 'highlighter');
      if (ids.length) body.append(h('div.pp-types', ids.map(k => { const bt = h('button.pp-type' + (k === id ? '.on' : ''), { title: InkTools.PENS[k].name, 'aria-label': InkTools.PENS[k].name, html: this.penIcon(k), onclick: () => { this.selectTool(k, true); draw(); } }); bt.style.setProperty('--pc', this.penCfg[k].color); return bt; })));
      const cv = h('canvas.pp-prev', { width: 600, height: 120 }), ctx = cv.getContext('2d');
      const pts = []; for (let i = 0; i <= 44; i++) { const x = 40 + i * 12, y = 60 + Math.sin(i / 44 * Math.PI * 2) * 28; pts.push([x, y, 0.25 + 0.75 * Math.sin(i / 44 * Math.PI)]); }
      const szVal = h('span.pp-val'), alVal = h('span.pp-val');
      /* while a slider is dragged only the preview and the numbers change: rebuilding the card would replace the slider
         under the finger or S Pen and end the drag after one step */
      const paint = () => {
        ctx.clearRect(0, 0, cv.width, cv.height);
        InkTools.drawStroke(ctx, { tool: id, color: this.tool.color, w: this.tool.size * 2, a: this.tool.alpha, pts });
        szVal.textContent = String(this.tool.size); alVal.textContent = Math.round((this.tool.alpha == null ? 1 : this.tool.alpha) * 100) + '%';
      };
      const step = d => { this.setSize(Math.max(1, Math.min(40, Math.round((this.tool.size + d) * 2) / 2))); sz.value = this.tool.size; paint(); };
      const sz = h('input.pp-size', { type: 'range', min: 1, max: 40, step: 0.5, value: this.tool.size, 'aria-label': 'Size', oninput: e => { this.setSize(+e.target.value); paint(); } });
      const al = h('input.pp-size', { type: 'range', min: 10, max: 100, step: 5, value: Math.round((this.tool.alpha == null ? 1 : this.tool.alpha) * 100), 'aria-label': 'Opacity', oninput: e => { this.setAlpha(+e.target.value / 100); paint(); } });
      paint();
      const set = ColorPicker.SETS[ColorPicker.setIdx()][1].slice(0, 8);
      const sw = c => h('button.cs' + (c === this.tool.color ? '.on' : ''), { title: c, 'aria-label': 'Colour ' + c, style: { background: c }, onclick: () => { this.setColor(c); ColorPicker.remember(c); draw(); } });
      const more = h('button.cs.rainbow', { title: 'More colours', 'aria-label': 'More colours', onclick: async () => { Panel.close(); const c = await ColorPicker.open({ title: kind === 'hl' ? 'Highlighter colour' : 'Pen colour', value: this.tool.color }); if (c) this.setColor(c); } });
      body.append(cv,
        h('div.pp-row', h('button.pp-step', { 'aria-label': 'Smaller', html: ico('minus', 16), onclick: () => step(-0.5) }), sz, h('button.pp-step', { 'aria-label': 'Larger', html: ico('plus', 16), onclick: () => step(0.5) }), szVal),
        h('div.pp-row', h('span.pp-lbl', 'Opacity'), al, alVal),
        h('div.sp-page.pp-cols', set.map(sw), more));
      const t = box && box.querySelector('.sp-title'); if (t) t.textContent = InkTools.PENS[id].name;
    };
    let box = null; draw();
    box = Panel.open(anchor, { title: InkTools.PENS[this.tool.id].name, body, cls: 'penpop' });
  },
  /* Shapes card (the shape button): snap mode for "hold still at the end of a stroke", and shapes drawn by dragging */
  SHAPES: { free: ['Freehand', 'M4 16c3-6 5 4 8-2s5 2 8-4'], line: ['Line', 'M5 19L19 5'], arrow: ['Arrow', 'M5 19L19 5 M10 5h9v9'], rectangle: ['Rectangle', 'M4 6h16v12H4z'],
    ellipse: ['Ellipse', 'M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z'], triangle: ['Triangle', 'M12 4l9 16H3z'], rtriangle: ['Right triangle', 'M5 4v16h15z'],
    diamond: ['Diamond', 'M12 3l9 9-9 9-9-9z'], pentagon: ['Pentagon', 'M12 3l9 6.5-3.4 10.5H6.4L3 9.5z'], hexagon: ['Hexagon', 'M7 4h10l5 8-5 8H7l-5-8z'],
    star: ['Star', 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6l-5.4 2.9 1.2-6-4.5-4.2 6.1-.7z'] },
  shapeIcon(k, s = 22) { const d = (this.SHAPES[k] || this.SHAPES.free)[1]; return `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`; },
  setShapeDraw(k) {
    if (k && (!InkTools.isPen(this.tool.id))) this.selectTool(this.lastPen, true);
    this.shapeDraw = k || null; this.syncDrawUI(); if (this.mode !== 'draw') this.setMode('draw');
    if (k) UI.toast('Drag on the page to draw: ' + this.SHAPES[k][0].toLowerCase() + '. Pick a pen or Freehand to write again.', 4000);
  },
  shapeSettings(anchor) {
    if (Panel.isOpen(anchor)) { Panel.close(); return; }
    const body = h('div.pp-body.shp');
    const draw = () => {
      const t = this.tool, mode = t.snapMode || 'tidy'; body.textContent = '';
      body.append(h('div.shp-lbl', 'Snap when you hold still'),
        h('div.seg.pp-seg', [['off', 'Off'], ['tidy', 'Tidy'], ['perfect', 'Perfect']].map(([v, l]) => h('button' + (mode === v ? '.on' : ''), { onclick: () => { t.snapMode = v; t.shapeAssist = v !== 'off'; this.savePrefs(); this.syncDrawUI(); draw(); } }, l))),
        h('p.muted.shp-hint', mode === 'perfect' ? 'Exact squares, circles, equal sides and right angles. Lines snap to 15° steps.' : mode === 'off' ? 'Strokes stay exactly as you draw them.' : 'Straightens lines and corners but keeps your proportions.'),
        h('div.shp-lbl', 'Draw a shape'),
        h('div.shp-grid', Object.keys(this.SHAPES).map(k => h('button.shp-k' + ((this.shapeDraw || 'free') === k ? '.on' : ''), { title: this.SHAPES[k][0], 'aria-label': this.SHAPES[k][0], html: this.shapeIcon(k), onclick: () => { this.setShapeDraw(k === 'free' ? null : k); if (k !== 'free') Panel.close(); else draw(); } }))),
        h('label.shp-keep', h('input', { type: 'checkbox', checked: !!this.shapeKeep, onchange: e => { this.shapeKeep = e.target.checked; this.savePrefs(); } }), h('span', 'Equal width and height (squares, circles), lines in 15° steps')));
    };
    draw(); Panel.open(anchor, { title: 'Shapes', body, cls: 'penpop' });
  },
  eraserSettings(anchor) {
    if (Panel.isOpen(anchor)) { Panel.close(); return; }
    const body = h('div.pp-body');
    const draw = () => {
      body.textContent = ''; const t = this.tool;
      body.append(h('div.seg.pp-seg', [['stroke', 'Stroke eraser'], ['area', 'Area eraser']].map(([v, l]) => h('button' + (t.eraserMode === v ? '.on' : ''), { onclick: () => { t.eraserMode = v; this.savePrefs(); this.syncDrawUI(); draw(); } }, l))),
        h('div.pp-row', h('span.pp-lbl', 'Size'), h('input.pp-size', { type: 'range', min: 4, max: 120, value: t.eraserSize, 'aria-label': 'Eraser size', oninput: e => { t.eraserSize = +e.target.value; this.savePrefs(); } })),
        h('button.btn.pp-clear', { onclick: async () => { Panel.close(); const page = this.doc.pages[this.curIndex()], l = this.layerFor(page.id); if (!l || !page.strokes.length) return UI.toast('No handwriting on this page'); if (!await UI.confirm('Erase all handwriting on this page? You can undo this.', 'Erase all', true)) return; l.sel = new Set(page.strokes.map(x => x.id)); l.deleteSel(); } }, 'Erase all on this page'));
    };
    draw(); Panel.open(anchor, { title: 'Eraser', body, cls: 'penpop' });
  },
  /* Favourite pens (Samsung "Add favorite pen"): one tap restores pen type, colour, size and opacity */
  renderFavs() {
    const box = this.favBox; if (!box) return; box.textContent = ''; const favs = this.favPens || [];
    favs.forEach((f, i) => box.append(h('button.favpen', { title: (InkTools.PENS[f.id] || {}).name + ' ' + f.color + ' (right-click or hold to remove)', 'aria-label': 'Favourite pen ' + (i + 1), style: { color: f.color },
      onclick: () => { this.penCfg[f.id] = { color: f.color, size: f.size, a: f.a }; this.selectTool(f.id); this.savePrefs(); },
      oncontextmenu: e => { e.preventDefault(); this.favPens.splice(i, 1); this.savePrefs(); this.renderFavs(); UI.toast('Favourite removed'); } }, h('i', { style: { width: Math.min(18, 4 + f.size) + 'px', height: Math.min(18, 4 + f.size) + 'px', opacity: Math.max(.35, f.a == null ? 1 : f.a) } }))));
    if (favs.length < 8) box.append(h('button.tb.sm.favadd', { title: 'Add current pen to favourites', 'aria-label': 'Add favourite pen', html: ico('star', 16), onclick: () => {
      if (!InkTools.isPen(this.tool.id)) return UI.toast('Pick a pen first'); this.favPens = [...(this.favPens || []), { id: this.tool.id, color: this.tool.color, size: this.tool.size, a: this.tool.alpha == null ? 1 : this.tool.alpha }]; this.savePrefs(); this.renderFavs(); UI.toast('Pen saved to favourites'); } }));
  },
  selectTool(id, quiet) {
    this.tool.id = id; if (!quiet) this.shapeDraw = null;   // picking a tool from the toolbar goes back to freehand
    if (InkTools.isPen(id) && id !== 'highlighter' && this.lastPen !== id) { this.lastPen = id; this.savePrefs(); }
    if (InkTools.isPen(id)) { this.tool.color = this.penCfg[id].color; this.tool.size = this.penCfg[id].size; this.tool.alpha = this.penCfg[id].a == null ? 1 : this.penCfg[id].a; }
    if (id !== 'lasso') this.layers.forEach(l => l.clearSelection());
    this.syncDrawUI(); if (!quiet && this.mode !== 'draw') this.setMode('draw');
  },
  setColor(c) {
    if (this.tool.id === 'lasso') { const l = this.layers.find(x => x.hasSelection()); if (l) { l.recolor(c); return; } }
    if (!InkTools.isPen(this.tool.id)) this.selectTool('ballpoint');
    this.tool.color = c; this.penCfg[this.tool.id].color = c; this.savePrefs(); this.syncDrawUI();
  },
  setAlpha(a) { if (!InkTools.isPen(this.tool.id)) return; this.tool.alpha = a; this.penCfg[this.tool.id].a = a; this.savePrefs(); this.syncDrawUI(); },
  setSize(v) {
    if (this.tool.id === 'eraser') this.tool.eraserSize = Math.round(v * 2.2); else if (InkTools.isPen(this.tool.id)) { this.tool.size = v; this.penCfg[this.tool.id].size = v; }
    this.savePrefs(); this.syncDrawUI();
  },
  syncDrawUI() {
    const t = this.tool, pen = InkTools.isPen(t.id);
    if (this.penMainBtn) {
      if (this.penMainBtn.dataset.p !== this.lastPen) { this.penMainBtn.dataset.p = this.lastPen; this.penMainBtn.innerHTML = this.penIcon(this.lastPen); this.penMainBtn.setAttribute('aria-label', InkTools.PENS[this.lastPen].name); }
      this.penMainBtn.style.setProperty('--pc', this.penCfg[this.lastPen].color); this.penMainBtn.classList.toggle('on', t.id === this.lastPen);
      this.hlBtn.style.setProperty('--pc', this.penCfg.highlighter.color); this.hlBtn.classList.toggle('on', t.id === 'highlighter');
    }
    this.eraserBtn.classList.toggle('on', t.id === 'eraser'); this.lassoBtn.classList.toggle('on', t.id === 'lasso');
    if (this.colorDot) this.colorDot.querySelector('i').style.background = pen ? t.color : this.penCfg[this.lastPen].color;
    this.$drawBar.classList.toggle('erasing', t.id === 'eraser'); this.$drawBar.classList.toggle('lassoing', t.id === 'lasso');
    if (this.rulerBtn) this.rulerBtn.classList.toggle('on', !!this.ruler);
    this.penOnlyBtn.classList.toggle('on', this.penOnly); this.shapeBtn.classList.toggle('on', t.shapeAssist || !!this.shapeDraw);
    const si = this.shapeDraw ? this.shapeIcon(this.shapeDraw, 20) : ico('shape', 20); if (this.shapeBtn.dataset.k !== (this.shapeDraw || '')) { this.shapeBtn.dataset.k = this.shapeDraw || ''; this.shapeBtn.innerHTML = si; }
    this.$scroll.classList.toggle('pen-only', this.penOnly);
  },

  /* ================= mode, pages, building ================= */
  /* Reading mode (Samsung "Turn on Reading mode"): view only, no accidental typing or ink, toolbars hidden */
  reading: false,
  setReading(on) {
    Ribbon.close();
    this.reading = !!on; this.$ed.classList.toggle('reading', this.reading); document.getElementById('btnRead').classList.toggle('on', this.reading);
    for (const e of this.els.values()) e.txt.contentEditable = this.reading ? 'false' : 'true';
    this.playVid = null; this.vidControls();
    this.$title.readOnly = this.reading;
    if (this.reading) { const a = document.activeElement; if (a && a.blur) a.blur(); window.getSelection().removeAllRanges(); this.layers.forEach(l => l.enable(false)); this.hideImgBar(); }
    else this.setMode(this.mode);
    UI.toast(this.reading ? 'Reading mode: tap Edit to change the note' : 'Editing');
  },
  setMode(m) {
    Ribbon.close(); if (m !== 'text') Tools.stopPaint(true);   // copy formatting belongs to the text
    if (this.reading) this.setReading(false);
    const pen = this.mode === 'draw';
    this.mode = m; this.$ed.classList.toggle('mode-draw', m === 'draw'); this.$ed.classList.toggle('mode-text', m === 'text'); this.tableUI(); this.hideLinkPop();
    document.getElementById('modeText').classList.toggle('on', m === 'text'); document.getElementById('modeDraw').classList.toggle('on', m === 'draw');
    this.layers.forEach(l => l.enable(m === 'draw' || this.seekMode));
    if (this.doc && pen !== (m === 'draw') && this.deskK() < 0.999 && this.doc.pages.some(p => !(p.strokes && p.strokes.length))) this.keepView(() => this.doc.pages.forEach(p => this.styleFor(p)));   // text-only pages switch between reading size and the true layout
    if (m === 'draw') { const a = document.activeElement; if (a && a.blur && a.isContentEditable) a.blur(); window.getSelection().removeAllRanges(); }
    this.hideImgBar();
  },
  newPage(tpl, paper, extra) { return Object.assign({ id: 'p' + DB.uid().replace(/[^\w]/g, '').slice(0, 10), tpl: tpl || 'blank', paper: paper || 'default', h: this.PAGE_H, html: '', strokes: [], bg: null }, extra || {}); },

  async open(note, doc, key, opts = {}) {
    await this.close(true);
    if (this.reading) { this.reading = false; this.$ed.classList.remove('reading'); document.getElementById('btnRead').classList.remove('on'); this.$title.readOnly = false; }
    this.note = note; this.doc = doc; this.key = key || null; this.hist = []; this.hp = 0; this.dirty = false;
    if (!this.doc.pages || !this.doc.pages.length) this.doc.pages = [this.newPage(opts.tpl, opts.paper)];
    for (const p of this.doc.pages) if (p.html && p.html.includes('inkpad:note/')) p.html = p.html.split('inkpad:note/').join('quillix:note/');   // links in locked notes from before the rename
    this.doc.recordings = this.doc.recordings || [];
    this.$title.value = note.title || '';
    this.$ed.classList.remove('hidden'); this.$ed.classList.toggle('locked', !!note.locked);
    await this.buildAll();
    this.setMode(opts.mode || (this.hasInk() && !this.hasText() ? 'draw' : 'text'));
    this.fit(); this.updateHistBtns();
    this.flushText(); this.savedSig = this.sigOf(this.cleanDoc());   // baseline: saving without real changes is skipped
    Nav.hide();
    requestAnimationFrame(() => { if (this.doc === doc) { for (const p of doc.pages) this.fitPage(p); requestAnimationFrame(() => { if (this.doc === doc) Nav.restore(note.id); }); } });   // open where you left off
    Tools.stopPaint(true); Tools.dirty();
    if (typeof Quick !== 'undefined') requestAnimationFrame(() => Quick.show());
    if (opts.focusTitle) this.$title.focus(); else if (this.mode === 'text' && opts.focusText !== false && !this.hasText()) { const t = this.els.get(this.doc.pages[0].id)?.txt; t && t.focus(); }
  },
  hasInk() { return this.doc.pages.some(p => p.strokes.length); },
  hasText() { return this.doc.pages.some(p => (p.html || '').replace(/<[^>]*>/g, '').trim() || /<img/.test(p.html || '')); },

  async buildAll() {
    this.layers = []; this.els.clear(); this.$pages.textContent = '';
    const frag = document.createDocumentFragment();
    for (const p of this.doc.pages) frag.appendChild(await this.buildPage(p));
    this.$pages.appendChild(frag); this.updatePageInfo();
    for (const [, e] of this.els) await this.resolveBlobs(e.txt);
  },
  async loadBg(page) {
    if (!page.bg || page._bgImg) return;
    const b = await DB.getBlob(page.bg, this.key); if (!b) return;
    const u = URL.createObjectURL(b);
    page._bgImg = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = u; });
    this.urls.push(u);
  },
  async buildPage(page) { await this.loadBg(page); return this.makePageEl(page); },
  /* a page's elements (text box, ink layer, paper); `at` puts its ink layer at that position (pages added mid-note) */
  makePageEl(page, at) {
    const el = h('section.page', { 'data-id': page.id });
    const bg = h('canvas.bg'), txt = h('div.txt', { contenteditable: this.reading ? 'false' : 'true', spellcheck: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note text' });
    if (Ribbon.kbHeld || Ribbon._gate) txt.setAttribute('inputmode', 'none');   // the keyboard was put away by the toolbar (ribbon.js)
    const layer = new InkLayer(page, this), pn = h('div.pn');
    el.append(bg, txt, layer.el, pn);
    txt.innerHTML = SAN.clean(page.html || '');
    this.els.set(page.id, { el, bg, txt, layer, pn, page });
    if (at == null) this.layers.push(layer); else this.layers.splice(at, 0, layer);
    this.styleFor(page); this.sizePage(page); this.attachTxt(txt, page);
    layer.enable(this.mode === 'draw' || this.seekMode);
    return el;
  },
  styleFor(page) {
    const e = this.els.get(page.id); if (!e) return;
    e.el.className = 'page t-' + page.tpl + (page.bg ? ' has-bg' : '');
    e.el.style.setProperty('--ink', Templates.inkColor(page, this.doc && this.doc.textColor));
    const ns = noteStyle(this.doc && this.doc.opts), k = this.textScale(page); this._kUsed = this.deskK(); e.el.style.setProperty('--fs', ns.fs + 'px'); e.el.style.setProperty('--lh', ns.lh); this.txtZoom(e, k); if (ns.ff) e.el.style.setProperty('--ff', ns.ff); else e.el.style.removeProperty('--ff');
    e.pn.style.color = Templates.isDark(page) ? '#8a94a3' : '#98a2b3';
    const W = this.pw(page), s = canvasScale(Math.min(2, (window.devicePixelRatio || 1) * Math.max(1, this.zoom)), W, page.h);
    e.bg.width = Math.round(W * s); e.bg.height = Math.round(page.h * s); e.bg.style.width = W + 'px'; e.bg.style.height = page.h + 'px';
    Templates.draw(e.bg.getContext('2d'), page, W, page.h, s, true, 1, k);
  },
  /* Computers: the page fills the window (that is 100%), and typed text keeps a natural reading size instead of growing
     with the page, so lines hold more words than on a phone. READ is how large text looks at 100% compared with its size
     (0.66: what a phone shows with the page fitted to its width). Line spacing follows the text, and ruled paper follows
     the line spacing. "Separate pages" notes keep the note's own layout, because their page breaks must match on every
     device. So does any page with handwriting on it (and every page while the pen is out): ink is placed in page units,
     so the text and ruled lines under it must sit exactly where they do on a phone, or an underline, a circled word or
     writing on the lines would land in the wrong place on the other device. Pages of typed text only keep the reading
     size. */
  READ: 0.66,
  desk() { const N = window.QuillixNative; return N && N.platform ? N.platform === 'windows' : !!(window.matchMedia && matchMedia('(pointer: fine)').matches && !('ontouchstart' in window)); },
  // the fitted zoom the layout was made for; only fitting and resizing the window change it
  zoomBase() { if (!this.desk()) return 1; return this._base || this.fitZoom() || 1; },
  deskK() { return this.desk() && !this.paged() ? Math.min(1, this.READ / this.zoomBase()) : 1; },
  textScale(page) {
    const k = this.deskK(); if (k >= 0.999 || !page) return k;
    return (page.strokes && page.strokes.length) || this.mode === 'draw' ? 1 : k;
  },
  /* the computer layout shrinks the text layer as a whole (CSS zoom), so sizes picked with the size button and pasted text
     shrink with it and lines get wider; its margins are set back to the page's own */
  txtZoom(e, k) {
    const t = e.txt; t.style.zoom = ''; t.style.padding = '';
    if (k >= 0.999) return;
    const cs = getComputedStyle(t), pads = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map(q => parseFloat(cs[q]) || 0);
    t.style.zoom = k; t.style.padding = pads.map(v => v / k + 'px').join(' ');
  },
  /* page units per screen pixel of the page (the page is scaled for zoom; the text layer may be shrunk on top of that) */
  unitScale(e) { return e.el.getBoundingClientRect().height / (e.el.offsetHeight || 1) || 1; },
  sizePage(page) { const e = this.els.get(page.id), W = this.pw(page); e.el.style.width = W + 'px'; e.el.style.height = page.h + 'px'; e.layer.W = W; e.layer.setSize(page.h); this.styleFor(page); this.renumber(); this.layoutPages(); },
  layoutPages() { this.$pages.classList.toggle('hmode', !!this.hMode); this.$pages.style.width = this.hMode ? 'max-content' : this.maxW() + 'px'; if (this.zoom) this.applyZoom(); },
  renumber() { this.doc.pages.forEach((p, i) => { const e = this.els.get(p.id); if (e) e.pn.textContent = (i + 1) + ' / ' + this.doc.pages.length; }); },
  /* Page length follows its content: at least a standard page, longer when text, pictures or ink need it, and shorter
     again when they are removed. (The text box fills the page, so its own height can't be used: measure the content.) */
  fitPage(page) {
    const e = this.els.get(page.id); if (!e) return;
    const base = this.pw(page) > this.PAGE_W ? this.LAND_H : this.PAGE_H;
    const box = e.txt.getBoundingClientRect(), k = this.unitScale(e), tz = parseFloat(e.txt.style.zoom) || 1;
    let bottom = 0;
    for (const c of e.txt.children) { const r = c.getBoundingClientRect(); if (r.height || r.width) bottom = Math.max(bottom, (r.bottom - box.top) / k); }
    if (!bottom && e.txt.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(e.txt); bottom = (r.getBoundingClientRect().bottom - box.top) / k; }
    const textH = bottom ? bottom + (parseFloat(getComputedStyle(e.txt).paddingBottom) || 40) * tz + 24 : 0;
    const inkH = page.strokes.length ? page.strokes.reduce((m, st) => Math.max(m, InkTools.bbox(st)[3]), 0) + 32 : 0;
    let need = Math.max(base, Math.ceil(Math.max(textH, inkH) / 32) * 32);
    if (this.paged() && !page.bg && this.flowBlocks(e.txt).length > 1) need = Math.max(base, Math.ceil(inkH / 32) * 32);
    if (page.bg) need = Math.max(need, page.h);   // imported PDF/picture pages keep their shape
    if (need !== page.h) { page.h = need; this.sizePage(page); }
    if (this.paged()) this.queueReflow(page);
  },
  /* ================= page layout: one long page, or separate pages ================= */
  /* "Separate pages" (⋯ › Note settings › Page layout): every page keeps its sheet size. Typed text that runs past the
     bottom of a page moves on to the next page (one is added when needed) and moves back when there is room again; a page
     the layout added is removed once it is empty. Handwriting stays where it was written. A single paragraph taller than
     a whole page cannot be split, so that page grows instead. "One long page" lets every page grow with its content. */
  paged() { return !!this.doc && this.opt('flow') === 'pages'; },
  pageBase(page) { return this.pw(page) > this.PAGE_W ? this.LAND_H : this.PAGE_H; },
  /* the pieces of a page's text that can move between pages, and where the lowest one may end */
  flowBlocks(txt) { return [...txt.childNodes].filter(n => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim())); },
  /* nothing left on a page's text but empty lines */
  textBlank(txt) { return !txt.textContent.trim() && !txt.querySelector('img,video,table,hr,.audio-chip'); },
  caretToEnd(txt) { txt.focus({ preventScroll: true }); const r = document.createRange(); r.selectNodeContents(txt.lastElementChild && txt.lastElementChild.nodeName !== 'BR' ? txt.lastElementChild : txt); r.collapse(false); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); this.activeTxt = txt; },
  flowLimit(page) { const e = this.els.get(page.id); return this.pageBase(page) - (parseFloat(getComputedStyle(e.txt).paddingBottom) || 40) - 24; },
  blockBottom(e, n) {
    const box = e.txt.getBoundingClientRect(), k = this.unitScale(e);
    let r; if (n.nodeType === 1) r = n.getBoundingClientRect(); else { const rg = document.createRange(); rg.selectNodeContents(n); r = rg.getBoundingClientRect(); }
    return (r.bottom - box.top) / k;
  },
  queueReflow(page) {
    if (!this.paged() || this._reflowing || page.bg) return;
    const i = this.doc.pages.indexOf(page); if (i < 0) return;
    this._rfFrom = Math.min(this._rfFrom == null ? i : this._rfFrom, i);
    clearTimeout(this._rfT); this._rfT = setTimeout(() => { if (this._composing) return this.queueReflow(page); const from = this._rfFrom; this._rfFrom = null; this.reflow(from); }, 700);   // once typing pauses, so no key in flight lands in the wrong place
  },
  reflowAll() { this.reflow(0, true); },
  /* the text page that follows page i, adding one after it when there is none (or an imported page comes next) */
  flowNext(i) {
    const p = this.doc.pages[i], n = this.doc.pages[i + 1];
    if (n && !n.bg) return n;
    const np = this.newPage(p.tpl, p.paper, p.w ? { w: p.w, h: this.LAND_H } : null); np.auto = true;
    this.doc.pages.splice(i + 1, 0, np);
    const el = this.makePageEl(np, i + 1); this.els.get(p.id).el.after(el);
    return np;
  },
  dropPage(p) {
    const e = this.els.get(p.id); if (!e) return;
    e.el.remove(); this.els.delete(p.id); this.layers = this.layers.filter(l => l !== e.layer); this.doc.pages = this.doc.pages.filter(x => x !== p);
  },
  saveCaret() { const s = window.getSelection(); if (!s.rangeCount) return null; const r = s.getRangeAt(0); return { n: r.startContainer, o: r.startOffset, a: document.activeElement }; },
  restoreCaret(c) {
    if (!c || !c.n.isConnected || !c.a || !c.a.classList || !c.a.classList.contains('txt')) return;
    const el = c.n.nodeType === 1 ? c.n : c.n.parentElement, txt = el && el.closest('.txt'); if (!txt) return;
    if (document.activeElement !== txt) txt.focus({ preventScroll: true });
    try { const r = document.createRange(), max = c.n.nodeType === 3 ? c.n.length : c.n.childNodes.length; r.setStart(c.n, Math.min(c.o, max)); r.collapse(true); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); } catch (e) { /* caret stays where the browser put it */ }
    if (txt !== c.a) { this.activeTxt = txt; const p = this.doc.pages.find(x => this.els.get(x.id) && this.els.get(x.id).txt === txt); if (p) this.curPage = p; requestAnimationFrame(() => { const b = (el.getBoundingClientRect ? el : txt).getBoundingClientRect(), v = this.$scroll.getBoundingClientRect(); if (b.bottom > v.bottom - 40 || b.top < v.top) this.$scroll.scrollTop += b.top - v.top - v.height / 3; }); }
  },
  reflow(from = 0, all = false) {
    if (!this.paged() || this._reflowing) return false;
    this._reflowing = true; let changed = false, caret = this.saveCaret();
    try {
      for (let i = Math.max(0, from), guard = 0; i < this.doc.pages.length && guard < 500; i++, guard++) {
        const p = this.doc.pages[i]; if (p.bg) continue;
        const e = this.els.get(p.id); if (!e) continue;
        const limit = this.flowLimit(p); let here = false;
        // too long: everything from the first piece that ends below the page goes to the start of the next page
        const bl = this.flowBlocks(e.txt);
        let cut = bl.findIndex(n => this.blockBottom(e, n) > limit);
        if (cut >= 0) {
          cut = Math.max(cut, 1);
          if (cut < bl.length) {
            const nt = this.els.get(this.flowNext(i).id).txt, frag = document.createDocumentFragment();
            for (const n of bl.slice(cut)) frag.appendChild(n);
            nt.insertBefore(frag, nt.firstChild); here = true;
          }
        } else {
          // room left: pull pieces back from the next page while they fit
          const n = this.doc.pages[i + 1], ne = n && !n.bg && this.els.get(n.id);
          if (ne) {
            let b;
            while ((b = this.flowBlocks(ne.txt)[0])) {
              e.txt.appendChild(b);
              if (this.blockBottom(e, b) > limit) { ne.txt.insertBefore(b, ne.txt.firstChild); break; }
              here = true;
            }
            // a page the layout added and that is now empty goes away
            if (n.auto && this.textBlank(ne.txt) && !n.strokes.length) { if (document.activeElement === ne.txt) { this.caretToEnd(e.txt); caret = this.saveCaret(); } this.dropPage(n); here = true; i--; }
          }
        }
        if (here) changed = true; else if (!all && i > from) break;   // nothing moved here: the pages after it are settled
      }
    } finally { this._reflowing = false; }
    if (changed) {
      this.restoreCaret(caret);
      for (const p of this.doc.pages) this.fitPage(p);
      this.renumber(); this.layoutPages(); this.updatePageInfo(); this.touch();
    }
    return changed;
  },
  /* back to one long page: pages the layout added (and nothing was drawn on) give their text back to the page before */
  unflow() {
    let changed = false;
    for (let i = this.doc.pages.length - 1; i > 0; i--) {
      const p = this.doc.pages[i], prev = this.doc.pages[i - 1];
      if (!p.auto) continue;
      delete p.auto;
      if (p.strokes.length || prev.bg) continue;
      const e = this.els.get(p.id), pe = this.els.get(prev.id); if (!e || !pe) continue;
      const frag = document.createDocumentFragment(); for (const n of [...e.txt.childNodes]) frag.appendChild(n);
      pe.txt.appendChild(frag); this.dropPage(p); changed = true;
    }
    for (const p of this.doc.pages) this.fitPage(p);
    this.renumber(); this.layoutPages(); this.updatePageInfo(); if (changed) this.touch();
  },

  attachTxt(txt, page) {
    txt.addEventListener('load', () => this.fitPage(page), true);
    txt.addEventListener('loadedmetadata', () => this.fitPage(page), true);   // a video gets its real size once its details load
    // tapping a video selects it (see vidControls); some WebViews never send a click for a video
    txt.addEventListener('pointerdown', e => { if (e.target.tagName === 'VIDEO') this._vidTap = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
    txt.addEventListener('pointerup', e => {
      const v = e.target, d = this._vidTap; this._vidTap = null;
      if (v.tagName !== 'VIDEO' || !d || this.reading || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12 || Date.now() - d.t > 600) return;
      this.activeTxt = txt; this.curPage = page; if (this.selImg !== v) this.showImgBar(v);
    }, true);
    txt.addEventListener('pointerdown', e => { if (e.target.tagName === 'IMG' && !this.reading) { e.preventDefault(); this.activeTxt = txt; this.curPage = page; } });
    txt.addEventListener('focus', () => { this.activeTxt = txt; this.curPage = page; });
    txt.addEventListener('beforeinput', e => {
      // separate pages: Backspace at the very start of a page carries on at the end of the page before, removing an
      // empty first line on the way, and the text below moves up when there is room
      if (e.inputType !== 'deleteContentBackward' || !this.paged()) return;
      const i = this.doc.pages.indexOf(page), prev = this.doc.pages[i - 1]; if (!prev || prev.bg || !this.els.get(prev.id)) return;
      const s = window.getSelection(); if (!s.rangeCount || !s.isCollapsed || !txt.contains(s.anchorNode)) return;
      const r = s.getRangeAt(0), pre = document.createRange(); pre.setStart(txt, 0); pre.setEnd(r.startContainer, r.startOffset);
      if (pre.toString().length || pre.cloneContents().querySelector('img,video,table,hr,.audio-chip')) return;
      e.preventDefault();
      const first = this.flowBlocks(txt)[0];
      if (first && first.nodeType === 1 && !first.textContent.trim() && !first.querySelector('img,video,table,hr,.audio-chip')) first.remove();
      this.caretToEnd(this.els.get(prev.id).txt); this.curPage = prev; this.touch(); this.queueReflow(prev);
    });
    txt.addEventListener('compositionstart', () => { this._composing = true; });
    txt.addEventListener('compositionend', () => { this._composing = false; if (this.paged()) this.queueReflow(page); });
    txt.addEventListener('input', e => { if (this._pendPx) this.pendingSize(txt); this.hideLinkPop(); try { More.linkInput(e, txt); More.mdInput(e, txt); More.slashInput(e, txt); More.autoLink(e); } catch (err) { console.warn(err); } if (this.autoMath && e.inputType === 'insertText' && e.data === '=') this.tryAutoMath(); this.fitPage(page); this.touch(); });
    txt.addEventListener('click', e => {
      const t = e.target;
      if (t.tagName === 'VIDEO' && !this.reading) { if (this.selImg !== t) this.showImgBar(t); return; }
      if (t.tagName === 'IMG' && !this.reading) { this.showImgBar(t); return; } else this.hideImgBar();
      const chip = t.closest && t.closest('.audio-chip'); if (chip) { this.playRec(chip.dataset.rec); return; }
      const li = t.closest && t.closest('ul.todo > li');
      if (li && li.parentElement === t.closest('ul.todo')) {
        const r = li.getBoundingClientRect(), z = this.zoom || 1;
        if ((e.clientX - r.left) / z < 0 && Math.abs((e.clientY - r.top) / z) < 36) { li.classList.toggle('done'); this.touch(); }
      }
      const a = t.closest && t.closest('a[href]');
      if (a && (e.ctrlKey || e.metaKey || this.reading || !txt.isContentEditable)) { e.preventDefault(); this.followLink(a); }
      else if (a) { e.preventDefault(); this.linkPop(a); }
    });
    txt.addEventListener('paste', async e => {
      const cd = e.clipboardData; if (!cd) return;
      const files = Array.from(cd.files || []).filter(f => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); for (const f of files) await this.insertImage(f); return; }
      // formatted text from other apps (Markdown, web pages, Word, Excel, Google Docs) as the note's own formatting (js/paste.js)
      const html = cd.getData('text/html'), text = cd.getData('text/plain'), plain = performance.now() - (this._plainAt || -1e9) < 1500;
      this._plainAt = 0;
      const r = Paste.convert(html, text, { plain });
      if (r.html) {
        e.preventDefault(); document.execCommand('insertHTML', false, r.html); this.touch();
        // plain text read as Markdown or a table: one tap puts it back as typed
        if (r.how === 'markdown' || r.how === 'table') UI.toast(r.how === 'table' ? 'Pasted as a table' : 'Pasted with formatting', 5000, { label: 'Keep as text', fn: () => { document.execCommand('undo'); document.execCommand('insertText', false, text); this.touch(); } });
      } else if (text) {
        e.preventDefault();
        if (/\n/.test(text.replace(/\r?\n$/, ''))) document.execCommand('insertHTML', false, Paste.plainHTML(text.replace(/\r?\n$/, ''))); else document.execCommand('insertText', false, text.replace(/\r?\n$/, ''));
        this.touch();
      }
    });
    txt.addEventListener('copy', e => Paste.copy(e, txt));
    txt.addEventListener('cut', e => { Paste.copy(e, txt, true); if (e.defaultPrevented) this.touch(); });
    txt.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault(); });
    txt.addEventListener('drop', async e => {
      const fs = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter(f => f.type.startsWith('image/'));
      if (fs.length) { e.preventDefault(); this.activeTxt = txt; for (const f of fs) await this.insertImage(f); }
    });
    txt.addEventListener('keydown', e => {
      if (More.slashKey(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'V' || e.key === 'v')) this._plainAt = performance.now();   // paste as plain text
      if (e.key === 'Backspace' && !e.shiftKey) {
        const s = window.getSelection(), blk = this.closest('h1,h2,h3,blockquote,pre');
        if (blk && s.isCollapsed) { const r = document.createRange(); r.setStart(blk, 0); r.setEnd(s.anchorNode, s.anchorOffset); if (!r.toString().length) { e.preventDefault(); this.normalText(); return; } }
      }
      if (e.key === 'Tab' && this.closest('td,th')) { e.preventDefault(); this.tableTab(this.closest('td,th'), e.shiftKey); return; }
      if (e.key === 'Tab') { e.preventDefault(); if (this.closest('li')) this.exec(e.shiftKey ? 'outdent' : 'indent'); else this.exec('insertText', '    '); }
    });
  },
  openLink(href) { if (window.QuillixNative && QuillixNative.openUrl) QuillixNative.openUrl(href); else window.open(href, '_blank', 'noopener'); },
  followLink(a) { const nl = /^quillix:note\/([\w-]+)$/.exec(a.getAttribute('href') || ''); if (nl) More.openNoteLink(nl[1]); else this.openLink(a.href); },
  /* tapping a link while editing shows Open / Edit / Remove right under it (Ctrl + click opens straight away) */
  linkPop(a) {
    this.hideLinkPop();
    const href = a.getAttribute('href') || '', note = /^quillix:note\//.test(href);
    const label = note ? 'Note link' : href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    const btn = (txt, fn, cls) => h('button' + (cls || ''), { type: 'button', onclick: () => { this.hideLinkPop(); fn(); } }, txt);
    const pop = h('div.linkpop', { onpointerdown: e => e.preventDefault() },
      h('span.lp-url', { title: href }, label),
      btn('Open', () => this.followLink(a), '.primary'),
      note ? null : btn('Edit', async () => { const v = await UI.prompt('Edit link', href, { placeholder: 'https://' }); if (v == null) return; const u = v.trim(); if (!u) return; a.setAttribute('href', /^[a-z][\w+.-]*:/i.test(u) ? u : 'https://' + u); if (a.textContent === href) a.textContent = u; this.touch(); }),
      btn('Remove', () => { this.lastLink = href; const s = window.getSelection(), r = document.createRange(); r.selectNodeContents(a); s.removeAllRanges(); s.addRange(r); document.execCommand('unlink'); s.collapseToEnd(); this.touch(); UI.toast('Link removed. Undo brings it back, or select the words and tap Link.', 5000); }));
    document.body.appendChild(pop); this.linkPopEl = pop;
    // it follows the link when the page scrolls or the keyboard opens (a tap on a link brings the keyboard up on a phone)
    const place = () => {
      if (!a.isConnected) return this.hideLinkPop();
      const r = a.getBoundingClientRect(), w = pop.offsetWidth, hgt = pop.offsetHeight, vh = window.visualViewport ? visualViewport.height : innerHeight;
      pop.style.visibility = r.bottom < 0 || r.top > vh ? 'hidden' : '';
      // above the link (a phone's cursor handle hangs below it), or below when there is no room above
      const minTop = this.$scroll.getBoundingClientRect().top + 4;
      let top = r.top - hgt - 8; if (top < minTop) top = r.bottom + 8; if (top + hgt > vh - 8) top = Math.max(minTop, r.top - hgt - 8);
      pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'; pop.style.top = top + 'px';
    };
    place(); this.linkPlace = place;
    const away = e => { if (!pop.contains(e.target)) this.hideLinkPop(); };
    setTimeout(() => { document.addEventListener('pointerdown', away, true); this._lpAway = away; }, 0);
  },
  hideLinkPop() { this.linkPlace = null; if (this.linkPopEl) { this.linkPopEl.remove(); this.linkPopEl = null; } if (this._lpAway) { document.removeEventListener('pointerdown', this._lpAway, true); this._lpAway = null; } },
  /* things that float over the page follow it when it scrolls or the keyboard opens/closes */
  placeOverlays() { if (this.imgPlaceH) this.imgPlaceH(); if (this.linkPlace) this.linkPlace(); this.tableUI(); },

  /* ----- page operations (structure changes rebuild the page DOM, history stays valid) ----- */
  flushText() { for (const p of this.doc.pages) { const e = this.els.get(p.id); if (e) p.html = this.txtHTML(e.txt); } },
  async restructure(focusId) {
    this.flushText(); const sc = this.$scroll.scrollTop;
    await this.buildAll(); this.setMode(this.mode); this.touch(); this.$scroll.scrollTop = sc;
    if (focusId) this.goTo(this.doc.pages.findIndex(p => p.id === focusId));
  },
  curIndex() { return Math.max(0, Math.min(this.doc.pages.length - 1, this.curIdx)); },
  async addPage(index, tpl, paper, extra) {
    const base = this.doc.pages[this.curIndex()] || {};
    const p = this.newPage(tpl || base.tpl, paper || base.paper, extra || (base.w ? { w: base.w, h: this.LAND_H } : null)); delete p.auto;
    this.doc.pages.splice(index == null ? this.curIndex() + 1 : index, 0, p); await this.restructure(p.id); return p;
  },
  async deletePage(id) {
    if (this.doc.pages.length === 1) { const p = this.doc.pages[0]; p.html = ''; p.strokes = []; p.bg = null; delete p._bgImg; this.hist = []; this.hp = 0; await this.restructure(); return; }
    this.doc.pages = this.doc.pages.filter(p => p.id !== id); await this.restructure();
  },
  async duplicatePage(id) {
    this.flushText(); const i = this.doc.pages.findIndex(p => p.id === id), src = this.doc.pages[i];
    const c = JSON.parse(JSON.stringify(src, InkTools.strip)); c.id = this.newPage().id; c.strokes.forEach(s => { s.id = InkTools.newId(); });
    if (src._bgImg) c._bgImg = src._bgImg;
    this.doc.pages.splice(i + 1, 0, c); await this.restructure(c.id);
  },
  async movePage(id, dir) {
    const i = this.doc.pages.findIndex(p => p.id === id), j = i + dir; if (j < 0 || j >= this.doc.pages.length) return;
    [this.doc.pages[i], this.doc.pages[j]] = [this.doc.pages[j], this.doc.pages[i]]; await this.restructure(id);
  },
  async applyTemplate(ids, tpl, paper) {
    for (const p of this.doc.pages) if (ids.includes(p.id)) { if (tpl) p.tpl = tpl; if (paper) p.paper = paper; this.styleFor(p); }
    this.touch();
  },
  async appendPages(pages) { for (const p of pages) this.doc.pages.push(p); await this.restructure(pages[0] && pages[0].id); },
  goTo(i) { const p = this.doc.pages[i]; const e = p && this.els.get(p.id); if (e) { this.$scroll.scrollTo(this.hMode ? { left: Math.max(0, e.el.offsetLeft * this.zoom - 8), behavior: 'smooth' } : { top: Math.max(0, e.el.offsetTop * this.zoom - 8), behavior: 'smooth' }); this.curIdx = i; this.updatePageInfo(); } },
  updatePageInfo() {
    if (!this.doc) return;
    const sc = this.$scroll, H = this.hMode, mid = H ? sc.scrollLeft + sc.clientWidth / 2 : sc.scrollTop + sc.clientHeight / 2; let best = 0, bd = 1e9;
    this.doc.pages.forEach((p, i) => { const e = this.els.get(p.id); if (!e) return; const c = H ? (e.el.offsetLeft + e.el.offsetWidth / 2) * this.zoom : (e.el.offsetTop + e.el.offsetHeight / 2) * this.zoom; const d = Math.abs(c - mid); if (d < bd) { bd = d; best = i; } });
    this.curIdx = best; this.$pageInfo.textContent = (best + 1) + ' / ' + this.doc.pages.length; this.showZoom(this.zoom);
  },
  buildPageBar() {
    const bar = document.getElementById('pageBar'); const bt = (i, t, f) => h('button.tb', { title: t, 'aria-label': t, html: ico(i, 18), onclick: f });
    bar.append(bt('back', 'Previous page', () => this.goTo(Math.max(0, this.curIndex() - 1))), (this.$pageInfo = h('button.pinfo', { id: 'pageInfo', type: 'button', title: 'All pages', 'aria-label': 'Page number: show all pages', onclick: () => this.pagesOverview() })), h('button.tb', { title: 'Next page', 'aria-label': 'Next page', html: ico('back', 18).replace('<svg', '<svg style="transform:scaleX(-1)"'), onclick: () => this.goTo(Math.min(this.doc.pages.length - 1, this.curIndex() + 1)) }),
      bt('plus', 'Add page', () => this.addPage()), bt('layers', 'All pages', () => this.pagesOverview()), Tools.wcButton(), h('span.grow'),
      bt('zoomOut', 'Zoom out', () => this.zoomStep(-1)),
      // on a computer: a slider for any zoom from 35% to 350% (1% steps with the arrow keys; double-click fits the page)
      ...(this.desk() ? [(this.$zoomRange = h('input.zrange', { type: 'range', min: 35, max: 350, step: 1, value: 100, title: 'Zoom', 'aria-label': 'Zoom',
        oninput: e => { this.hideZoomHint(); this.setZoom(+e.target.value / 100 * this.zoomBase()); }, onchange: () => this.zoomed(), ondblclick: () => this.fit() })),
        bt('zoomIn', 'Zoom in', () => this.zoomStep(1))] : []),
      (this.$zoomInfo = h('button.zi', { id: 'zoomInfo', title: 'Tap to fit the page to the width again', onclick: () => { this.hideZoomHint(); this.fit(); } })),
      ...(this.desk() ? [] : [bt('zoomIn', 'Zoom in', () => this.zoomStep(1))]),
      (this.$zoomHint = h('div.zhint', { role: 'button', 'aria-hidden': 'true', onclick: () => { this.hideZoomHint(); this.fit(); } }, 'Tap to fit')));
    /* the hint goes away with whatever you do next on the note (writing, typing, scrolling, a tap anywhere) */
    const away = e => { if (!this.$zoomHint || !this.$zoomHint.classList.contains('show')) return; if (e.type === 'pointerdown' && e.target.closest && e.target.closest('.zhint, .zi, #pageBar .tb[aria-label^="Zoom"]')) return; this.hideZoomHint(); };
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', away, true);
    this.$scroll.addEventListener('scroll', e => { if (performance.now() - (this._zoomAt || 0) > 700) away(e); }, { passive: true });
  },
  /* After you zoom (pinch, Ctrl + wheel or the - / + buttons) away from the default, a small bubble points at the
     zoom number: "Tap to fit". It fades in, and fades out on the next thing you do or after a few seconds. */
  zoomed() {
    const H = this.$zoomHint; if (!H || !this.note) return;
    if (Math.abs(this.zoom - this.fitZoom()) < 0.01) { this.hideZoomHint(); return; }
    const bar = H.parentElement, zi = this.$zoomInfo, br = bar.getBoundingClientRect(), zr = zi.getBoundingClientRect();
    H.style.left = (zr.left - br.left + zr.width / 2) + 'px';
    this._zoomAt = performance.now();
    H.classList.add('show'); clearTimeout(this._zht); this._zht = setTimeout(() => this.hideZoomHint(), 6000);
  },
  /* - / + go to the next 10% (190%, 200%, 210%…) */
  zoomStep(d) { const b = this.zoomBase(), p = Math.round(this.zoom / b * 100), n = d > 0 ? (Math.floor(p / 10) + 1) * 10 : (Math.ceil(p / 10) - 1) * 10; this.setZoom(n / 100 * b); this.zoomed(); },
  /* the zoom number: on a computer 100% is the page fitted to the window */
  showZoom(z) { const v = Math.round(z / this.zoomBase() * 100); this.$zoomInfo.textContent = v + '%'; if (this.$zoomRange) this.$zoomRange.value = v; },
  hideZoomHint() { clearTimeout(this._zht); if (this.$zoomHint) this.$zoomHint.classList.remove('show'); },

  /* ================= zoom & gestures ================= */
  /* fit to width, anchored at the top-left of the view (anchoring on the centre opened notes scrolled part-way down) */
  /* the default zoom: the page fits the width of the window */
  fitZoom() { return Math.max(0.35, Math.min(this.desk() ? 3.5 : 2, (this.$scroll.clientWidth - 16) / this.maxW())); },
  fit() { const sc = this.$scroll, r = sc.getBoundingClientRect(); if (this.desk() && sc.clientWidth) { this._base = this.fitZoom(); if (this._kUsed !== this.deskK()) this.restyle(); } this.setZoom(this.fitZoom(), r.left, r.top); sc.scrollLeft = 0; },

  /* Zoom to z keeping the page point under (fx, fy) in place, or moving it to (tx, ty) when given (two-finger pinch + drag).
     live (during a pinch): everything is read first and then written, and the heavier work (sharp redraw of the
     handwriting, selection handle sizes, page counter) waits until the fingers pause, so each frame stays light. */
  setZoom(z, fx, fy, live, tx, ty) {
    const zb = this.zoomBase(); z = Math.max(0.35 * Math.min(1, zb), Math.min(3.5 * zb, z)); const sc = this.$scroll, old = this.zoom;
    const r = sc.getBoundingClientRect(), cw = sc.clientWidth, xl = fx == null ? r.width / 2 : fx - r.left, yl = fy == null ? r.height / 2 : fy - r.top;
    const sx = (sc.scrollLeft + xl - this.$sizer.offsetLeft) / old, sy = (sc.scrollTop + yl - this.$sizer.offsetTop) / old, top = this.$sizer.offsetTop;
    const nx = tx == null ? xl : tx - r.left, ny = ty == null ? yl : ty - r.top;
    if (!live || !this._dims) this._dims = { w: this.hMode ? this.$pages.offsetWidth : this.maxW(), h: this.$pages.offsetHeight };
    this.zoom = z; this.applyZoom(live);
    const left = Math.max(0, (cw - this._dims.w * z) / 2);   // the page column is centred while narrower than the view
    sc.scrollLeft = sx * z + left - nx; sc.scrollTop = sy * z + top - ny;
    clearTimeout(this._zt); this._zt = setTimeout(() => { if (this._z0 != null) this.applyZoom(); this.$pages.style.setProperty('--z', this.zoom); this.layers.forEach(l => l.setSize(l.H)); for (const [, e] of this.els) this.styleFor(e.page); this.updatePageInfo(); }, 220);
    this._zoomAt = performance.now();
    if (live) this.showZoom(z); else this.updatePageInfo();
  },
  /* Does this browser do CSS zoom the standard way (sizes and positions on screen as with a scale transform)?
     Current Chromium (128+, so Android's WebView and the Windows app) and Firefox do; older ones keep the transform. */
  zoomOK() {
    if (this._zoomOK == null) {
      let ok = false;
      if (window.__qxNoZoom) return (this._zoomOK = false);   // tests: run as an older browser
      try { const o = document.createElement('div'), i = document.createElement('div'); o.style.cssText = 'position:absolute;left:-9999px;top:0;width:200px;zoom:0.5'; i.style.height = '100px'; o.append(i); document.body.append(o); ok = Math.abs(i.getBoundingClientRect().height - 50) < 1 && i.offsetHeight === 100 && o.offsetHeight === 100; o.remove(); } catch (e) {}
      this._zoomOK = ok;
    }
    return this._zoomOK;
  },
  /* The page is shown at the zoom with CSS zoom where it works the standard way: with a scale transform the browser
     lost track of where a selection handle was once it was dragged off the note area (it picked a spot thousands of
     pixels away and jumped there). Text lays out the same either way. During a two-finger pinch the change from the
     zoom at the start of the pinch is a transform (cheap, every frame); it becomes zoom again when the fingers rest. */
  applyZoom(live) {
    const z = this.zoom; if (!live) this.$pages.style.setProperty('--z', z);
    if (!this.zoomOK()) this.$pages.style.transform = `scale(${z})`;
    else if (live) { if (this._z0 == null) this._z0 = parseFloat(this.$pages.style.zoom) || 1; this.$pages.style.transform = `scale(${z / this._z0})`; }
    else { this._z0 = null; this.$pages.style.zoom = z; this.$pages.style.transform = ''; }
    const d = (live && this._dims) || (this._dims = { w: this.hMode ? this.$pages.offsetWidth : this.maxW(), h: this.$pages.offsetHeight });
    this.$sizer.style.width = d.w * z + 'px'; this.$sizer.style.height = d.h * z + 'px';
  },
  /* Touch scrolling and zooming on the page.
     - Two fingers pinch to zoom and drag to move, in every mode. In "S Pen only" mode one finger scrolls the page.
     - A flick keeps the page moving after the finger lifts and slows it down smoothly, faster flicks going further.
     - Palm rejection only while the S Pen touches the page (and a moment after), never while it just hovers. */
  bindGestures() {
    const sc = this.$scroll; let pin = null, pan = null;
    const fingers = e => Array.from(e.touches).filter(t => t.touchType !== 'stylus');
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const mid = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
    const palm = t => Math.max(t.radiusX || 0, t.radiusY || 0) > 22;
    const fl = { s: [], raf: 0 };
    const stopFling = () => { if (fl.raf) cancelAnimationFrame(fl.raf); fl.raf = 0; };
    const sample = (x, y) => { const t = performance.now(); fl.s.push({ x, y, t }); while (fl.s.length > 2 && t - fl.s[0].t > 100) fl.s.shift(); };
    const fling = () => {
      const s = fl.s, a = s[0], b = s[s.length - 1]; fl.s = [];
      if (!a || a === b || performance.now() - b.t > 90) return;            // the finger rested before lifting: no fling
      const dt = Math.max(10, b.t - a.t), cap = v => Math.max(-9, Math.min(9, v));
      let vx = cap(-(b.x - a.x) / dt), vy = cap(-(b.y - a.y) / dt);          // px per ms, opposite to the finger
      if (Math.hypot(vx, vy) < 0.12) return;
      let x = sc.scrollLeft, y = sc.scrollTop, last = performance.now();
      const step = now => {
        const d = Math.min(34, Math.max(1, now - last)); last = now;
        x += vx * d; y += vy * d; sc.scrollLeft = x; sc.scrollTop = y;
        if (Math.abs(sc.scrollLeft - x) > 1) { vx = 0; x = sc.scrollLeft; }   // reached an edge
        if (Math.abs(sc.scrollTop - y) > 1) { vy = 0; y = sc.scrollTop; }
        const k = Math.exp(-d / 420); vx *= k; vy *= k;
        fl.raf = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
      };
      fl.raf = requestAnimationFrame(step);
    };
    this.stopFling = stopFling;
    // where the S Pen is: touching the screen, or lifted (hovering doesn't count)
    const penState = e => {
      if (e.pointerType !== 'pen') return;
      if (e.type === 'pointerdown') { this.penDown = true; stopFling(); } else { this.penDown = false; this.penUpAt = Date.now(); }
    };
    for (const t of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(t, penState, true);
    const penBusy = () => this.penDown || Date.now() - (this.penUpAt || 0) < 50;
    sc.addEventListener('touchstart', e => {
      stopFling(); const t = fingers(e);
      if (t.length >= 2) { this.pinching = true; this.layers.forEach(l => l.cancel()); pin = { d: dist(t[0], t[1]), z: this.zoom, m: mid(t[0], t[1]) }; pan = null; fl.s = []; sample(pin.m.x, pin.m.y); e.preventDefault(); }
      else if (t.length === 1 && this.mode === 'draw' && this.penOnly && !penBusy() && !palm(t[0])) { pan = { x: t[0].clientX, y: t[0].clientY }; fl.s = []; sample(pan.x, pan.y); }
    }, { passive: false });
    // pinch: touch events can arrive faster than the screen refreshes, so only the latest one is applied each frame
    let pq = null, praf = 0;
    const pinchFrame = () => {
      praf = 0; const q = pq; pq = null; if (!pin || !q) return;
      this.setZoom(pin.z * q.d / pin.d, pin.m.x, pin.m.y, true, q.m.x, q.m.y); pin.m = q.m;
    };
    this.endPinchFrame = () => { if (praf) { cancelAnimationFrame(praf); pinchFrame(); } };
    sc.addEventListener('touchmove', e => {
      const t = fingers(e);
      if (pin && t.length >= 2) {
        e.preventDefault(); const m = mid(t[0], t[1]);
        pq = { m, d: dist(t[0], t[1]) }; if (!praf) praf = requestAnimationFrame(pinchFrame); sample(m.x, m.y);
      } else if (pan && t.length === 1) {
        e.preventDefault(); sc.scrollLeft -= t[0].clientX - pan.x; sc.scrollTop -= t[0].clientY - pan.y; pan = { x: t[0].clientX, y: t[0].clientY }; sample(pan.x, pan.y);
      }
    }, { passive: false });
    const end = e => {
      const t = fingers(e);
      if (pin && t.length < 2) { const z0 = pin.z; this.endPinchFrame(); pin = null; this._dims = null; this.setZoom(this.zoom); if (Math.abs(this.zoom - z0) > 0.01) this.zoomed(); setTimeout(() => { this.pinching = false; }, 260); if (!t.length) fling(); else fl.s = []; }
      if (pan && !t.length) { pan = null; fling(); }
    };
    sc.addEventListener('touchend', end); sc.addEventListener('touchcancel', e => { if (praf) cancelAnimationFrame(praf); praf = 0; pin = null; pan = null; fl.s = []; this._dims = null; this.pinching = false; });
    sc.addEventListener('wheel', e => { stopFling(); if (e.ctrlKey) { e.preventDefault(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); clearTimeout(this._wz); this._wz = setTimeout(() => this.zoomed(), 250); } }, { passive: false });
  },
  bindKeys() {
    document.addEventListener('keydown', e => {
      if (!this.note || this.$ed.classList.contains('hidden') || document.querySelector('.modal-back')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), inText = document.activeElement && document.activeElement.isContentEditable;
      if (mod && k === 's') { e.preventDefault(); this.save(true); UI.toast('Saved'); return; }
      if (this.mode === 'draw' || !inText) {
        const L = this.layers.find(l => l.hasSelection());
        if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
        else if (mod && k === 'y') { e.preventDefault(); this.redo(); }
        else if (mod && k === 'a' && this.mode === 'draw') { e.preventDefault(); this.selectTool('lasso'); this.layers[this.curIndex()].selectAll(); }
        else if (L && (k === 'delete' || k === 'backspace')) { e.preventDefault(); L.deleteSel(); }
        else if (L && mod && k === 'c') { e.preventDefault(); L.selAction('copy'); }
        else if (L && mod && k === 'x') { e.preventDefault(); L.selAction('cut'); }
        else if (mod && k === 'v' && this.mode === 'draw' && this.inkClip) { e.preventDefault(); this.layers[this.curIndex()].paste(); }
        else if (k === 'escape') this.layers.forEach(l => l.clearSelection());
      }
    });
  },

  /* ================= history (ink) ================= */
  pushCmd(cmd) { this.hist.length = this.hp; this.hist.push(cmd); if (this.hist.length > 400) this.hist.shift(); this.hp = this.hist.length; this.updateHistBtns(); },
  layerFor(pageId) { const e = this.els.get(pageId); return e && e.layer; },
  undo() {
    if (this.mode === 'text') { document.execCommand('undo'); this.touch(); return; }
    if (!this.hp) return; const c = this.hist[--this.hp]; const l = this.layerFor(c.page); if (l) l.applyCmd(c, true); this.updateHistBtns();
  },
  redo() {
    if (this.mode === 'text') { document.execCommand('redo'); this.touch(); return; }
    if (this.hp >= this.hist.length) return; const c = this.hist[this.hp++]; const l = this.layerFor(c.page); if (l) l.applyCmd(c, false); this.updateHistBtns();
  },
  updateHistBtns() {
    const u = this.mode === 'draw' && !this.hp, r = this.mode === 'draw' && this.hp >= this.hist.length;
    document.getElementById('btnUndo').disabled = u; document.getElementById('btnRedo').disabled = r;
    document.querySelectorAll('.q-undo').forEach(b => { b.disabled = u; }); document.querySelectorAll('.q-redo').forEach(b => { b.disabled = r; });
  },
  changed(page) { this.touch(); this.updateHistBtns(); More.queueIndex(); },
  recTime() { const r = this.rec; return r ? ((r.pAt != null ? r.pAt : performance.now()) - r.t0 - r.paused) : null; },
  recId() { return this.rec ? this.rec.rid : null; },
  /* writing linked to the recording that is playing (writing from before recordings had ids belongs to any of them) */
  linked(s) { return s.rt != null && (!s.rr || s.rr === this.syncRec); },

  /* ================= save ================= */
  ind(t) { const el = document.getElementById('saveInd'); if (el) el.textContent = t; },
  touch() { Tools._total = null; Tools.wcSoon(450); this.ind('Editing…'); this.dirty = true; clearTimeout(this.saveT); this.saveT = setTimeout(() => this.save(), 700); },
  txtHTML(txt) {
    const c = txt.cloneNode(true);
    c.querySelectorAll('img.sel,.sel').forEach(x => x.classList.remove('sel'));
    c.querySelectorAll('img[data-blob],video[data-blob]').forEach(i => i.removeAttribute('src'));
    c.querySelectorAll('video').forEach(v => { v.setAttribute('controls', ''); v.setAttribute('preload', 'metadata'); });
    c.querySelectorAll('[class=""]').forEach(x => x.removeAttribute('class'));
    return c.innerHTML;
  },
  plainText() { return this.doc.pages.map(p => { const e = this.els.get(p.id); return e ? e.txt.innerText : (p.html || '').replace(/<[^>]+>/g, ' '); }).join('\n\n'); },
  /* What the note looks like as saved: title + content, leaving out page heights (those are re-fitted on every open). */
  sigOf(clean) {
    const VOLATILE = { modified: 1, thumb: 1, thumbLook: 1, preview: 1, searchText: 1, words: 1, pageCount: 1, title: 1 };
    const meta = {}; for (const k of Object.keys(this.note).sort()) if (!VOLATILE[k]) meta[k] = this.note[k];   // reminder, cover, tags, lock...
    return JSON.stringify({ t: this.$title.value.trim(), m: meta, d: Object.assign({}, clean, { pages: clean.pages.map(p => Object.assign({}, p, { h: undefined })) }) });
  },
  cleanDoc() {
    const n = this.note, plain = { id: n.id, v: 1, pages: this.doc.pages, recordings: this.doc.recordings, textColor: this.doc.textColor, opts: this.doc.opts };
    return JSON.parse(JSON.stringify(plain, InkTools.strip));
  },
  async save(force) {
    if (!this.note || this.noSave || (!this.dirty && !force)) return;
    this.dirty = false; clearTimeout(this.saveT);
    this.flushText();
    const n = this.note;
    if (n.locked && !this.key) { this.dirty = false; console.warn('Not saving a locked note without its key'); return; }   // never write plaintext over a locked note
    const clean = this.cleanDoc(), sig = this.sigOf(clean);
    if (sig === this.savedSig) {
      // Nothing really changed (e.g. the note was only opened and closed): keep its "modified" time, so sync does not
      // treat it as a new version that could collide with a real edit made on another device at the same moment.
      if (!n.locked) {
        const before = [n.preview, n.searchText, n.words].join('|'); this.indexMeta(n, clean);
        if ([n.preview, n.searchText, n.words].join('|') !== before) await DB.putNote(n);   // local list preview only
        if (!n.thumb) this.thumbSoon();
      }
      this.ind('Saved'); return;
    }
    try { await More.snapshot(n); } catch (e) { console.warn('snapshot', e); }
    n.title = this.$title.value.trim(); n.modified = Date.now(); n.pageCount = this.doc.pages.length;
    try {
      if (n.locked && this.key) {
        const cipher = await Vault.encryptJSON(this.key, { pages: clean.pages, recordings: clean.recordings, textColor: clean.textColor, opts: clean.opts });
        await DB.putDoc({ id: n.id, v: 1, cipher }); n.preview = ''; n.searchText = ''; n.thumb = null;
      } else {
        this.indexMeta(n, clean);
        await DB.putDoc(clean);
        this.thumbSoon();
      }
      await DB.putNote(n); this.savedSig = sig;
      if (typeof Share !== 'undefined' && n.shared) Share.queue(n);
      this.ind(n.words != null && !n.locked ? 'Saved · ' + n.words + ' words' : 'Saved');
      if (window.App && App.noteSaved) App.noteSaved(n);
    } catch (e) { console.error('save failed', e); UI.toast('Could not save: ' + (e.message || e)); this.dirty = true; }
  },
  /* preview + search text for list cards and search (never called for locked notes) */
  indexMeta(n, doc) {
    const text = doc.pages.map(p => (p.html || '').replace(/<(br|\/p|\/div|\/li|\/h\d|\/t[dhr]|\/[uo]l|\/table|\/blockquote|\/pre|hr)[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')).join(' ');
    const t = document.createElement('textarea'); t.innerHTML = text; const decoded = t.value.replace(/\s+/g, ' ').trim();
    const ink = doc.pages.map(p => (p.inkText || '') + ' ' + (p.inkIdx || '') + ' ' + (p.srcText || '')).join(' ');
    n.preview = decoded.slice(0, 200); n.pageCount = doc.pages.length;
    n.searchText = ((n.title || '') + ' ' + decoded + ' ' + ink + ' ' + (n.tags || []).join(' ')).toLowerCase().slice(0, 60000);
    n.hasInk = doc.pages.some(p => p.strokes && p.strokes.length);
    const all = doc.pages.map(p => p.html || '').join('');
    n.flags = { img: /<img/i.test(all) || doc.pages.some(p => !!p.bg), audio: !!(doc.recordings && doc.recordings.length), todo: /class="todo"/i.test(all), table: /<table/i.test(all), link: /<a\s/i.test(all), video: /<video/i.test(all), pdf: doc.pages.some(p => !!p.bg) };
    n.links = More.linkIds(all);
    const tmp = document.createElement('div'); tmp.innerHTML = SAN.clean(all); const tt = tmp.querySelectorAll('ul.todo > li').length;
    if (tt) n.todo = { t: tt, d: tmp.querySelectorAll('ul.todo > li.done').length }; else delete n.todo;
    n.words = decoded ? decoded.split(/\s+/).length : 0;
    n.idxV = 4;
  },
  /* the list card's picture is made a moment after saving; closing the note before then makes it straight away,
     so a note closed right after writing never keeps an old or missing picture */
  thumbSoon() { clearTimeout(this.thumbT); this.thumbT = setTimeout(() => { this.thumbT = null; this.makeThumb(); }, 2500); },
  async makeThumb() {
    if (!this.note || this.note.locked) return;
    try {
      const p = this.doc.pages[0], c = await Render.pageCanvas(p, { scale: 0.45, key: this.key, text: true, textColor: this.doc.textColor, opts: this.doc.opts, live: true });
      this.note.thumb = c.toDataURL('image/jpeg', 0.6); this.note.thumbLook = More.thumbLook(); await DB.putNote(this.note); if (window.App && App.noteSaved) App.noteSaved(this.note);
    } catch (e) { /* thumbnails are optional */ }
  },
  async close(silent) {
    Ribbon.close(); Ribbon.kbBack(); Tools.stopPaint(true); if (typeof Quick !== 'undefined') Quick.close(true);
    if (!this.note) return;
    Nav.remember(); Nav.hide();
    this.hideZoomHint(); this.hideLinkPop();
    clearTimeout(this.saveT); await this.save(true);
    if (this.thumbT) { clearTimeout(this.thumbT); this.thumbT = null; await this.makeThumb(); }
    try { if (!this.noSave) await More.gcBlobs(); } catch (e) { /* housekeeping only */ }
    this.ruler = null;
    this.stopRec(true); this.audio.pause(); this.closePlayer(true);
    this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = [];
    this.layers = []; this.els.clear(); this.$pages.textContent = ''; this.hideImgBar();
    this.note = null; this.doc = null; this.key = null; this.activeTxt = null; this.tableUI();
    this.$ed.classList.add('hidden');
  },

  /* ================= page templates / overview ================= */
  /* switch pages between portrait and landscape. Imported PDF/image pages keep their own shape. */
  async setOrientation(ids, land) {
    this.flushText(); let changed = 0, skipped = 0;
    const targets = this.doc.pages.filter(p => ids.includes(p.id) && ((p.w || this.PAGE_W) > this.PAGE_W) !== land);
    if (!land && targets.some(p => !p.bg && p.strokes.some(s => InkTools.bbox(s)[2] > this.PAGE_W)) && !await UI.confirm('Some handwriting sits to the right of the narrower portrait page and would be hidden. Switch anyway?', 'Switch', true)) return 0;
    for (const p of targets) {
      if (p.bg) { skipped++; continue; }
      const maxY = p.strokes.reduce((m, s) => Math.max(m, InkTools.bbox(s)[3]), 0), need = Math.ceil((maxY + 24) / 32) * 32;
      if (land) { p.w = this.LAND_W; p.h = Math.max(this.LAND_H, need); } else { delete p.w; p.h = Math.max(this.PAGE_H, need); }
      changed++;
    }
    if (changed) { await this.restructure(); for (const p of this.doc.pages) this.fitPage(p); }
    if (skipped) UI.toast('Imported pages keep their original shape');
    return changed;
  },
  async templatePicker() {
    const cur = this.doc.pages[this.curIndex()];
    let tpl = cur.tpl, paper = cur.paper, scope = 'this', land = this.pw(cur) > this.PAGE_W;
    const grid = h('div'), papers = h('div.paper-lbls'), refresh = () => {
      grid.textContent = ''; papers.textContent = '';
      grid.append(Templates.picker(tpl, paper, id => { tpl = id; }, 92));
      papers.append(...ColorPicker.paperOptions(paper, k => { paper = k; refresh(); }));
    }; refresh();
    const radios = h('div.seg', ['this', 'all'].map(v => h('button' + (v === scope ? '.on' : ''), { onclick: e => { scope = v; radios.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); } }, v === 'this' ? 'This page' : 'All pages')));
    const orient = h('div.seg', [[false, 'Portrait'], [true, 'Landscape']].map(([v, l]) => h('button' + (v === land ? '.on' : ''), { onclick: e => { land = v; orient.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); } }, l)));
    const ok = await UI.modal('Page style', [grid, h('div.lbl', 'Paper colour'), papers, h('div.lbl', 'Orientation'), orient, h('div.lbl', 'Apply to'), radios], [{ label: 'Cancel', value: false }, { label: 'Apply', primary: true, value: true }]);
    if (!ok) return;
    const ids = scope === 'all' ? this.doc.pages.map(p => p.id) : [cur.id];
    await this.applyTemplate(ids, tpl, paper); await this.setOrientation(ids, land);
  },
  async pagesOverview() {
    this.flushText();
    const wrap = h('div.pg-grid');
    const build = async () => {
      wrap.textContent = '';
      for (let i = 0; i < this.doc.pages.length; i++) {
        const p = this.doc.pages[i];
        let cv; try { cv = await Render.pageCanvas(p, { scale: 0.26, key: this.key, text: true, textColor: this.doc.textColor, opts: this.doc.opts, live: true }); } catch (e) { cv = h('canvas', { width: 156, height: 220 }); }
        const cell = h('div.pg', h('div.pgc', { onclick: () => { close(); this.goTo(i); } }, cv), h('div.pgb',
          h('button', { title: 'Move earlier', html: ico('back', 16), onclick: async () => { await this.movePage(p.id, -1); build(); } }),
          h('span', String(i + 1)),
          h('button', { title: 'Move later', html: ico('back', 16).replace('<svg', '<svg style="transform:scaleX(-1)"'), onclick: async () => { await this.movePage(p.id, 1); build(); } }),
          h('button', { title: 'Duplicate', html: ico('copy', 16), onclick: async () => { await this.duplicatePage(p.id); build(); } }),
          h('button.danger', { title: 'Delete', html: ico('trash', 16), onclick: async () => { if (await UI.confirm('Delete page ' + (i + 1) + '?', 'Delete', true)) { await this.deletePage(p.id); build(); } } })));
        wrap.append(cell);
      }
    };
    await build();
    let close = () => { }; const m = UI.modal('Pages', wrap, [{ label: 'Add page', onClick: async () => { await this.addPage(this.doc.pages.length - 1 + 1, null, null); build(); } }, { label: 'Done', primary: true, value: true }]);
    close = () => { const b = document.querySelector('.modal-back'); if (b) b.remove(); };
    return m;
  },

  /* typing "=" after a calculation on a line inserts the answer, like Samsung Notes' math solver */
  tryAutoMath() {
    const s = window.getSelection(); if (!s.rangeCount || !s.isCollapsed) return;
    const rg = s.getRangeAt(0), tn = rg.startContainer; if (tn.nodeType !== 3) return;
    const r = MathSolver.solveLine(tn.textContent.slice(0, rg.startOffset)); if (!r) return;
    document.execCommand('insertText', false, ' ' + r.text);
  },

  /* ================= per-note settings (⋯ › Note settings) ================= */
  opt(k) { return noteStyle(this.doc && this.doc.opts)[k]; },
  restyle() { if (!this.doc) return; for (const p of this.doc.pages) { this.styleFor(p); this.fitPage(p); } this.layoutPages(); },
  setNoteOpt(k, v) {
    if (!this.doc) return; const was = this.opt('flow');
    this.doc.opts = Object.assign({}, this.doc.opts || {}, { [k]: v });
    this.restyle(); this.touch();
    if (k === 'flow' && v !== was) { if (v === 'pages') { this.restyle(); this.reflowAll(); } else { this.unflow(); this.restyle(); } }
  },
  /* ================= per-note text colour ================= */
  setTextColor(c) {
    if (c) this.doc.textColor = c; else delete this.doc.textColor;
    for (const [, e] of this.els) this.styleFor(e.page);
    this.touch();
  },
  async textColorDialog() {
    const r = await UI.colorChoice({ title: 'Text colour for this note', message: 'Applies to typed text in this note. Notes without their own colour use the app default (Settings). Colours applied to selected words are kept.', current: this.doc.textColor || null, defaultColor: Templates.defaultColor(), resetLabel: 'Use app default', offerDefault: true });
    if (!r) return;
    if (r.action === 'reset') return this.setTextColor(null);
    if (r.makeDefault && r.color) { App.setDefaultColor(r.color); this.setTextColor(null); } else this.setTextColor(r.color);
  },

  /* ================= handwriting -> text ================= */
  async convertInk() {
    const l = this.layers.find(x => x.hasSelection()) || this.layers[this.curIndex()]; if (!l) return;
    const part = l.hasSelection(), strokes = part ? l.selected() : l.page.strokes;
    if (!strokes.length) return UI.toast('Write something first');
    // the dialog opens at once and fills in when the writing has been read; with more than one handwriting language
    // a tap on another language reads it again
    const langs = HW.langs(); let lang = langs[0], runId = 0;
    const msg = h('p.muted', part ? 'The writing you selected. Check and fix it before you use it.' : 'All the writing on this page. To convert only part of it, circle it with the selection tool and tap To text.');
    const ta = h('textarea', { rows: 6 });
    const run = async () => {
      const id = ++runId; ta.value = ''; ta.placeholder = 'Reading your handwriting…'; ta.readOnly = true; msg.classList.remove('warn');
      try { const t = (await HW.recognize(strokes, lang)).trim(); if (id !== runId) return; ta.value = t; ta.placeholder = t ? '' : 'Nothing could be read. You can type the text here.'; }
      catch (e) { if (id !== runId) return; ta.placeholder = 'You can type the text here.'; msg.textContent = HW.why(e, lang); msg.classList.add('warn'); }
      if (id === runId) ta.readOnly = false;
    };
    const chips = langs.length > 1 ? h('div.hw-langs', langs.map(x => h('button.chip' + (x === lang ? '.on' : ''), { type: 'button', onclick: e => { lang = x; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === e.currentTarget)); run(); } }, HW.langName(x)))) : null;
    run();
    const res = await UI.modal('Handwriting to text', [msg, chips, ta].filter(Boolean),
      [{ label: 'Cancel', value: null }, { label: 'Index for search', value: 'idx' }, { label: 'Insert as text', value: 'ins' }, { label: 'Replace ink with text', primary: true, value: 'rep' }]);
    runId++;
    if (!res) return;
    const out = ta.value.trim(); if (!out) return;
    if (res === 'idx' || res === 'rep' || res === 'ins') l.page.inkText = ((l.page.inkText || '') + ' ' + out).trim();
    if (res === 'ins' || res === 'rep') {
      const e = this.els.get(l.page.id); const div = document.createElement('div'); div.textContent = out; e.txt.appendChild(div); this.fitPage(l.page);
      if (res === 'rep') { const old = strokes.slice(); const steps = old.map(s => ({ rm: [{ s, i: l.page.strokes.indexOf(s) }], add: [] })).sort((a, b) => b.rm[0].i - a.rm[0].i); const cmd = { page: l.page.id, steps }; l.applyCmd(cmd, false); this.pushCmd(cmd); }
    }
    this.touch(); UI.toast(res === 'idx' ? 'Indexed for search' : 'Done');
  },

  /* ================= voice recording ================= */
  async recToggle() { if (this.rec) this.stopRec(); else this.startRec(); },
  async startRec() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return UI.toast('Recording is not supported in this environment');
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return UI.toast('Microphone permission was denied'); }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported(t));
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    const r = this.rec = { mr, stream, chunks: [], t0: performance.now(), paused: 0, pAt: null, anchor: this.activeTxt, transcript: [], rid: 'rec-' + DB.uid().replace(/[^\w-]/g, '').slice(0, 24) };
    mr.ondataavailable = e => e.data && e.data.size && r.chunks.push(e.data);
    mr.onstop = () => this.finishRec(r);
    mr.start(1000);
    AI.cfg().then(c => { if (c.liveSpeech === true && this.rec === r) this.startSpeech(r); });
    this.$rec.classList.remove('hidden'); this.recUI();
    r.timer = setInterval(() => this.recUI(), 250);
  },
  recUI() {
    const r = this.rec; if (!r) return; const t = Math.floor(this.recTime() / 1000), tm = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
    const rt = this.$rec.querySelector('.rt');
    if (rt && this.$rec.dataset.paused === String(r.pAt != null)) { rt.textContent = tm; return; }   // only the clock changes, so buttons are never replaced under a finger
    this.$rec.dataset.paused = String(r.pAt != null); this.$rec.innerHTML = ''; this.$rec.append(h('span.dot' + (r.pAt != null ? '.paused' : '')), h('span.rt', Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')),
      h('span.rl', r.pAt != null ? 'Paused. Writing is only synced while recording.' : 'Recording. Anything you write is linked to this audio.'), h('span.grow'),
      h('button.tb', { html: ico('bookmark', 18), title: 'Add bookmark', 'aria-label': 'Add bookmark', onclick: () => this.addMark() }),
      h('button.tb', { html: ico(r.pAt != null ? 'play' : 'pause', 18), title: r.pAt != null ? 'Resume' : 'Pause', onclick: () => this.recPause() }),
      h('button.tb.danger', { html: ico('stop', 18), title: 'Stop', onclick: () => this.stopRec() }));
  },
  addMark() {
    const r = this.rec; if (!r) return; const t = Math.round(this.recTime());
    (r.marks = r.marks || []).push({ t, label: '' }); UI.toast('Bookmark at ' + this.fmt(t), 1400); if (navigator.vibrate) navigator.vibrate(15);
  },
  recPause() { const r = this.rec; if (!r) return; if (r.pAt == null) { r.mr.pause(); r.pAt = performance.now(); } else { r.mr.resume(); r.paused += performance.now() - r.pAt; r.pAt = null; }
    if (r.pAt != null) this.stopSpeech(r); else AI.cfg().then(c => { if (c.liveSpeech === true && this.rec === r) this.startSpeech(r); });
    this.recUI(); },
  stopRec(discard) {
    const r = this.rec; if (!r) return;
    this.stopSpeech(r);
    r.discard = !!discard; r.dur = this.recTime();
    clearInterval(r.timer); this.rec = null; this.$rec.classList.add('hidden');
    try { if (r.mr.state !== 'inactive') r.mr.stop(); else this.finishRec(r); } catch (e) { /* ignore */ }
    r.stream.getTracks().forEach(t => t.stop());
  },
  async finishRec(r) {
    await new Promise(res => setTimeout(res, 450));   // let the speech engine deliver its last phrase
    if (r.discard || !r.chunks.length || !this.note) return;
    const blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' }), id = await this.putBlob(blob, 'rec');
    const rec = { id: r.rid || id, blob: id, dur: Math.round(r.dur), name: 'Recording ' + (this.doc.recordings.length + 1), created: Date.now() };
    if (r.transcript && r.transcript.length) rec.transcript = r.transcript;
    if (r.marks && r.marks.length) rec.marks = r.marks;
    this.doc.recordings.push(rec);
    const t = (r.anchor && document.body.contains(r.anchor) ? r.anchor : this.activeEl());
    if (t) { const d = document.createElement('div'); d.innerHTML = `<span class="audio-chip" contenteditable="false" data-rec="${rec.id}">▶ ${this.fmt(rec.dur)} ${rec.name.replace(/[<>&]/g, '')}</span>`; t.appendChild(d); this.fitPage(this.els.get(this.doc.pages[0].id).page); }
    this.touch(); UI.toast('Recording saved');
  },
  fmt(ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); },
  /* finite length in seconds: MediaRecorder webm files report Infinity, so fall back to the length we measured */
  durSec() { const d = this.audio.duration; return isFinite(d) && d > 0 ? d : ((this.curRec && this.curRec.dur) || 0) / 1000; },
  async playRec(id) {
    const rec = this.doc.recordings.find(r => r.id === id); if (!rec) return UI.toast('Recording not found');
    const b = await DB.getBlob(rec.blob, this.key); if (!b) return UI.toast('Recording data is missing');
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audioUrl = URL.createObjectURL(b); this.audio.src = this.audioUrl; this.curRec = rec;
    this.syncRec = rec.id; this.hasSync = this.doc.pages.some(p => p.strokes.some(s => this.linked(s)));
    this.buildPlayer(); try { await this.audio.play(); } catch (e) { /* user gesture needed */ }
  },
  buildPlayer() {
    const P = this.$play; P.classList.remove('hidden'); P.textContent = '';
    this.pBtn = h('button.tb', { onclick: () => (this.audio.paused ? this.audio.play() : this.audio.pause()) });
    this.pSeek = h('input', { type: 'range', min: 0, max: 1000, value: 0, oninput: e => { const d = this.durSec(); if (d) { this.audio.currentTime = e.target.value / 1000 * d; this.audioTick(true); } } });
    this.pTicks = h('div.ticks'); const seekWrap = h('div.seekwrap', this.pSeek, this.pTicks);
    this.waveform(seekWrap);
    this.pTime = h('span.rt', '0:00');
    const speeds = [1, 1.25, 1.5, 2, 0.75, 0.5]; let si = 0;
    const sp = h('button.tb.txt-btn', { text: '1x', onclick: () => { si = (si + 1) % speeds.length; this.audio.playbackRate = speeds[si]; sp.textContent = speeds[si] + 'x'; } });
    const jump = h('button.tb' + (this.seekMode ? '.on' : ''), { title: 'Tap your writing to jump to that moment', html: ico('pen', 18), onclick: e => { this.seekMode = !this.seekMode; e.currentTarget.classList.toggle('on', this.seekMode); this.setMode(this.mode); UI.toast(this.seekMode ? 'Tap handwriting to jump to it in the recording' : 'Jump mode off'); } });
    P.append(...[this.pBtn, h('span.pname', this.curRec.name), seekWrap, this.pTime, sp, h('button.tb', { title: 'Bookmarks', 'aria-label': 'Bookmarks', html: ico('bookmark', 18), onclick: () => this.marksDialog() }), this.hasSync ? jump : null, h('button.tb', { title: 'Close', html: ico('x', 18), onclick: () => this.closePlayer() })].filter(Boolean));   // (an empty slot used to show up as the word "null")
    this.playUI(); this.drawTicks();
  },
  drawTicks() {
    if (!this.pTicks || !this.curRec) return; this.pTicks.textContent = ''; const d = Math.max(1, this.durSec() * 1000);
    for (const m of this.curRec.marks || []) this.pTicks.append(h('i.tick', { style: { left: Math.min(100, m.t / d * 100) + '%' }, title: (m.label || 'Bookmark') + ' ' + this.fmt(m.t) }));
  },
  async marksDialog() {
    const rec = this.curRec; if (!rec) return; rec.marks = rec.marks || [];
    const body = h('div.tlines');
    const draw = () => {
      body.textContent = ''; if (!rec.marks.length) body.append(h('p.muted', 'No bookmarks yet. Use the flag button while recording, or Add at current time while playing.'));
      rec.marks.slice().sort((a, b) => a.t - b.t).forEach(m => body.append(h('div.mrow',
        h('button.tline', { onclick: () => { this.audio.currentTime = m.t / 1000; this.audio.play(); } }, h('b', this.fmt(m.t)), ' ' + (m.label || 'Bookmark')),
        h('button.tb.sm', { title: 'Rename', 'aria-label': 'Rename bookmark', html: ico('type', 16), onclick: async () => { const v = await UI.prompt('Bookmark name', m.label || ''); if (v != null) { m.label = v.trim(); this.touch(); draw(); this.drawTicks(); } } }),
        h('button.tb.sm.danger', { title: 'Delete', 'aria-label': 'Delete bookmark', html: ico('trash', 16), onclick: () => { rec.marks = rec.marks.filter(x => x !== m); this.touch(); draw(); this.drawTicks(); } }))));
    }; draw();
    await UI.modal('Bookmarks: ' + rec.name, body, [{ label: 'Close', value: null }, { label: 'Add at current time', primary: true, onClick: () => { rec.marks.push({ t: Math.round(this.audio.currentTime * 1000), label: '' }); this.touch(); draw(); this.drawTicks(); } }]);
  },
  playUI() { if (this.pBtn) this.pBtn.innerHTML = ico(this.audio.paused ? 'play' : 'pause', 18); },
  audioTick(force) {
    if (!this.pSeek) return; const a = this.audio, d = this.durSec() || 1;
    this.pSeek.value = Math.round(a.currentTime / d * 1000); this.pTime.textContent = this.fmt(a.currentTime * 1000) + ' / ' + this.fmt(d * 1000);
    if (this.hasSync) { const now = performance.now(); if (force || now - (this._lt || 0) > 140) { this._lt = now; this.syncLimit = a.currentTime * 1000; this.layers.forEach(l => l.render()); } }
  },
  seekAt(page, pt) {
    let best = null, bd = 18;
    for (const s of page.strokes) { if (!this.linked(s)) continue; for (const p of s.pts) { const d = Math.hypot(p[0] - pt[0], p[1] - pt[1]); if (d < bd) { bd = d; best = s; } } }
    if (best) { this.audio.currentTime = best.rt / 1000; this.audio.play(); this.audioTick(true); } else UI.toast('No linked writing here');
  },
  /* The recording's waveform behind the slider (wavesurfer.js, vendor/wavesurfer.min.js). It draws from the same audio
     the player uses (no second copy plays), in the theme's colours: played part in the accent colour, the rest muted.
     Recordings longer than 45 minutes keep the plain slider (the whole file would have to be decoded on the phone). */
  waveform(wrap) {
    this.dropWave();
    const rec = this.curRec;
    if (!window.WaveSurfer || !rec || (rec.dur || 0) > 45 * 60000) return;
    const box = h('div.wave'), cs = getComputedStyle(document.documentElement), col = v => cs.getPropertyValue(v).trim();
    wrap.prepend(box); wrap.classList.add('has-wave');
    const off = () => { wrap.classList.remove('has-wave'); box.remove(); this.dropWave(); };   // could not draw: plain slider
    try {
      this.wave = WaveSurfer.create({ container: box, media: this.audio, height: 30, barWidth: 2, barGap: 1, barRadius: 2, normalize: true,
        interact: false, cursorWidth: 0, waveColor: col('--muted') || '#9d9ba6', progressColor: col('--accent') || '#b8a4ff' });
      this.wave.on('error', off);
    } catch (e) { off(); }
  },
  dropWave() { if (this.wave) { try { this.wave.destroy(); } catch (e) { /* already gone */ } this.wave = null; } },
  closePlayer(quiet) {
    this.dropWave();
    if (this.$play) { this.$play.classList.add('hidden'); this.$play.textContent = ''; }
    this.audio.pause(); this.seekMode = false; this.syncLimit = null; this.syncRec = null; this.pSeek = null;
    if (!quiet && this.layers.length) { this.layers.forEach(l => l.render()); this.setMode(this.mode); }
  },
  async recordingsMenu() {
    const recs = this.doc.recordings;
    UI.sheet('Recordings', recs.map(r => ({ label: r.name, sub: this.fmt(r.dur) + (r.transcript && r.transcript.length ? ' · transcript' : ''), icon: 'play', onClick: () => UI.sheet(r.name, [
      { label: 'Play', icon: 'play', onClick: () => this.playRec(r.id) },
      { label: 'Bookmarks', icon: 'bookmark', sub: (r.marks && r.marks.length ? r.marks.length : 'None'), onClick: async () => { await this.playRec(r.id); this.marksDialog(); } },
      { label: 'Transcript', icon: 'type', sub: r.transcript && r.transcript.length ? 'Available' : 'Not yet', onClick: () => Assist.transcript(r) },
      { label: 'Rename', icon: 'type', onClick: async () => { const n = await UI.prompt('Rename recording', r.name); if (n) { r.name = n; this.touch(); } } },
      { label: 'Save audio file', icon: 'download', onClick: async () => { const b = await DB.getBlob(r.blob, this.key); if (b) Platform.saveFile(b, r.name.replace(/[^\w -]/g, '') + (b.type.includes('mp4') ? '.m4a' : '.webm')); } },
      { label: 'Delete', icon: 'trash', danger: true, onClick: async () => { if (await UI.confirm('Delete this recording? Linked writing stays.', 'Delete', true)) { this.doc.recordings = this.doc.recordings.filter(x => x !== r); await DB.delBlob(r.blob); this.activeEl().querySelectorAll(`[data-rec="${r.id}"]`).forEach(x => x.remove()); this.touch(); } } }]) })).concat([recs.length ? { divider: true } : null, { label: 'Add an audio file…', icon: 'upload', sub: 'Import a recording to play and transcribe', onClick: async () => { const f = (await UI.pickFile('audio/*', false))[0]; if (f) this.importAudio(f); } }]));
  },

};
