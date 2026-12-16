/* Quillix Note writing tools borrowed from Word and Excel: the live word count in the page bar, copy formatting
   (Word's format painter), and table sorting and totals. Superscript and subscript are plain toolbar buttons in
   editor.js. Global: Tools */
const Tools = {
  /* ---------------- live word count ----------------
     The page bar shows the note's words, and "12 of 340 words" while text is selected. Tap it for characters, paragraphs
     and reading time. The whole note is only counted again after typing pauses; a selection is counted on its own. */
  _wcT: 0, _total: null, _noteId: null, $wc: null,
  seg: (() => { try { return new Intl.Segmenter(undefined, { granularity: 'word' }); } catch (e) { return null; } })(),
  /* counted like Word: well-known, it's, 3.5 and e-mail are one word each; Chinese, Japanese and Thai, written without
     spaces, are split into words by the browser's own dictionary */
  CJK: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu,
  wordsIn(s) {
    if (!s) return 0; let n = 0;
    const rest = s.replace(this.CJK, m => { if (this.seg) { for (const x of this.seg.segment(m)) if (x.isWordLike) n++; } else n += [...m].length; return ' '; });
    return n + (rest.match(/[\p{L}\p{N}\p{M}_]+(?:['’\-‐.,:\/]+[\p{L}\p{N}\p{M}_]+)*/gu) || []).length;
  },
  /* the note's text as it reads: a line break between blocks, chips and other non-text parts left out */
  textOf(root) {
    const out = [], BL = /^(P|DIV|LI|H1|H2|H3|BLOCKQUOTE|PRE|TR|TABLE|UL|OL)$/;
    const walk = n => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) out.push(c.nodeValue);
        else if (c.nodeType === 1) {
          if (c.getAttribute('contenteditable') === 'false') continue;
          if (c.tagName === 'BR') { out.push('\n'); continue; }
          const bl = BL.test(c.tagName); if (bl) out.push('\n');
          if (c.tagName === 'TD' || c.tagName === 'TH') out.push(' ');
          walk(c); if (bl) out.push('\n');
        }
      }
    };
    walk(root); return out.join('');
  },
  stats(s) {
    const flat = s.replace(/ /g, ' '), lines = flat.split('\n'), noNl = lines.join('');
    return { words: this.wordsIn(flat), chars: [...noNl].length, charsNoSpace: [...noNl.replace(/\s+/g, '')].length, paras: lines.filter(l => l.trim()).length };
  },
  txts() { return Editor.doc ? Editor.doc.pages.map(p => Editor.els.get(p.id)).filter(e => e && e.txt).map(e => e.txt) : []; },
  noteText() { return this.txts().map(t => this.textOf(t)).join('\n'); },
  /* the selected text inside the note, or '' */
  selText() {
    const s = window.getSelection(); if (!s.rangeCount || s.isCollapsed) return '';
    const r = s.getRangeAt(0), n = r.commonAncestorContainer, el = n.nodeType === 3 ? n.parentElement : n;
    const pages = document.getElementById('pages'); if (!el || !pages || !pages.contains(el)) return '';
    const box = document.createElement('div'); box.appendChild(r.cloneContents()); return this.textOf(box);
  },
  wcInit() {
    document.addEventListener('selectionchange', () => this.wcSoon(160));
    document.addEventListener('input', e => { if (e.target && e.target.closest && e.target.closest('#pages')) { this._total = null; this.wcSoon(450); } }, true);
  },
  wcSoon(ms) { clearTimeout(this._wcT); this._wcT = setTimeout(() => this.wcPaint(), ms); },
  dirty() { this._total = null; this.wcSoon(60); },
  fmt: n => n.toLocaleString(),
  wcPaint() {
    const b = this.$wc; if (!b) return;
    if (!Editor.note || !Editor.doc) { b.hidden = true; return; }
    if (this._noteId !== Editor.note.id) { this._noteId = Editor.note.id; this._total = null; }
    if (this._total === null) this._total = this.wordsIn(this.noteText());
    const sel = this.selText(), sw = sel ? this.wordsIn(sel) : 0, total = this._total;
    const label = sel ? this.fmt(sw) + ' of ' + this.fmt(total) + ' words' : this.fmt(total) + (total === 1 ? ' word' : ' words');
    b.hidden = false;
    if (b.textContent !== label) { b.textContent = label; b.setAttribute('aria-label', label + ': show the word count'); }
    b.classList.toggle('sel', !!sel);
  },
  wcButton() {
    this.$wc = h('button.wcount', { type: 'button', title: 'Word count', 'aria-label': 'Word count', onpointerdown: e => e.preventDefault(), onclick: () => this.wcDetails() });
    this.wcSoon(0); return this.$wc;
  },
  wcDetails() {
    const sel = this.selText(), all = this.stats(this.noteText()), part = sel ? this.stats(sel) : null;
    const mins = w => { const m = w / 230; return w === 0 ? '0 min' : m < 1 ? 'Under 1 min' : Math.round(m) + ' min'; };
    const rows = [['Words', 'words'], ['Characters', 'chars'], ['Characters without spaces', 'charsNoSpace'], ['Paragraphs', 'paras']];
    const tbl = h('table.wc-table', h('thead', h('tr', h('th', ''), part ? h('th', 'Selected') : null, h('th', part ? 'Whole note' : ''))),
      h('tbody', ...rows.map(([l, k]) => h('tr', h('td', l), part ? h('td', this.fmt(part[k])) : null, h('td', this.fmt(all[k])))),
        h('tr', h('td', 'Reading time'), part ? h('td', mins(part.words)) : null, h('td', mins(all.words))),
        h('tr', h('td', 'Pages'), part ? h('td', '') : null, h('td', String(Editor.doc ? Editor.doc.pages.length : 0)))));
    UI.modal('Word count', [tbl, h('p.muted.wc-note', 'Handwriting and pictures are not counted.')], [{ label: 'Done', primary: true, value: true }]);
  },

  /* ---------------- copy formatting (format painter) ----------------
     Tap Copy formatting with the cursor in some text, then select other text: with a mouse it is painted when you let go;
     on a touch screen tap the lit brush again (it fills in once text is selected). The hint is a short message that
     goes away by itself, so nothing covers the note while the brush is on. Double-click / double-tap keeps it on for several pieces; Esc or a
     tap on the button stops. Only the look of the letters is copied (bold, italic, underline, strikethrough, superscript,
     subscript, colour, highlight, font and size), never the text. */
  paint: null, $painter: null, _lastTap: 0,
  painterButton(b) { this.$painter = b; return b; },
  painterTap() {
    const now = performance.now(), dbl = now - this._lastTap < 380; this._lastTap = now;
    if (this.paint) {
      if (dbl && !this.paint.sticky) { this.paint.sticky = true; this.paintHint(); return; }
      if (this.selText()) { this.applyPaint(); return; }
      this.stopPaint(); return;
    }
    const f = this.capture(); if (!f) { UI.toast('Put the cursor in the text whose look you want to copy'); return; }
    this.paint = { f, sticky: false };
    this.$painter && this.$painter.classList.add('on');
    this.paintHint();
  },
  paintHint() {
    const touch = matchMedia('(pointer: coarse)').matches, keep = this.paint && this.paint.sticky;
    if (touch) UI.toast(keep ? 'The brush stays on. Select text, then tap the brush' : 'Formatting copied. Select text, then tap the brush', 2600);
    else UI.toast(keep ? 'Copy formatting stays on. Select text to paint it; Esc to stop' : 'Formatting copied. Select the text to paint it with (double-click the button to keep it on)', 4500);
  },
  /* the look at the start of the selection (or at the cursor) */
  capture() {
    const t = Editor.activeEl(), e = Editor.caretEl(); if (!t || !e || !t.contains(e)) return null;
    const q = c => { try { return document.queryCommandState(c); } catch (err) { return false; } };
    const up = fn => { for (let n = e; n && n !== t; n = n.parentElement) { const v = fn(n); if (v) return v; } return ''; };
    const cs = getComputedStyle(e), blk = e.closest('h1,h2,h3');
    return {
      bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'), sup: q('superscript'), sub: q('subscript'),
      color: up(n => n.style.color || (n.tagName === 'FONT' && n.getAttribute('color')) || ''),
      back: up(n => n.style.backgroundColor || ''),
      font: up(n => n.style.fontFamily || (n.tagName === 'FONT' && n.getAttribute('face')) || ''),
      size: up(n => n.style.fontSize && /px$/.test(n.style.fontSize) ? n.style.fontSize : '') || (blk ? Math.round(parseFloat(cs.fontSize)) + 'px' : '')
    };
  },
  applyPaint() {
    const p = this.paint, t = Editor.activeEl(); if (!p || !t) return;
    if (!this.selText()) { UI.toast('Select the text first', 1600); return; }
    const f = p.f;
    Editor.keepView(() => {
      Editor.restoreSel(t);
      document.execCommand('styleWithCSS', false, false); document.execCommand('removeFormat');
      const q = c => { try { return document.queryCommandState(c); } catch (err) { return false; } };
      for (const [k, c] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough'], ['sup', 'superscript'], ['sub', 'subscript']]) if (!!f[k] !== q(c)) document.execCommand(c);
      document.execCommand('styleWithCSS', false, true);
      if (f.color) document.execCommand('foreColor', false, f.color);
      if (f.back) document.execCommand('hiliteColor', false, f.back);
      if (f.font) document.execCommand('fontName', false, f.font);
      document.execCommand('styleWithCSS', false, false);
    });
    if (f.size) Editor.setSizePx(parseFloat(f.size)); else Editor.touch();
    Editor.updateFormatUI();
    if (p.sticky) UI.toast('Applied. The brush stays on', 1200); else { this.stopPaint(true); UI.toast('Formatting applied', 1200); }
    this.paintReady();
  },
  stopPaint(quiet) {
    if (!this.paint) return; this.paint = null;
    this.$painter && this.$painter.classList.remove('on', 'ready');
    if (!quiet) UI.toast('Copy formatting off', 1200);
  },
  painterInit() {
    // with a mouse, the selection is painted as soon as the button is let go
    document.addEventListener('pointerup', e => { if (!this.paint || e.pointerType !== 'mouse' || !e.target.closest || !e.target.closest('#pages')) return; setTimeout(() => { if (this.paint && this.selText()) this.applyPaint(); }, 0); }, true);
    document.addEventListener('keydown', e => { if (this.paint && e.key === 'Escape') { this.stopPaint(); e.stopPropagation(); } }, true);
    document.addEventListener('selectionchange', () => { if (this.paint) { clearTimeout(this._rdT); this._rdT = setTimeout(() => this.paintReady(), 80); } });
  },
  /* the lit brush fills in while text is selected: one tap paints it */
  paintReady() {
    const b = this.$painter; if (!b) return;
    const on = !!this.paint && !!this.selText(), was = b.classList.contains('ready');
    b.classList.toggle('ready', on);
    if (on !== was) b.title = on ? 'Apply the copied formatting' : 'Copy formatting';
  },

  /* ---------------- tables: sort and totals ---------------- */
  cellText: c => (c ? c.innerText || c.textContent || '' : '').replace(/ /g, ' ').trim(),
  /* a number as people type it in a table: 1,234.50  RM 12  $3  -4  (5)  12%  1.234,5 */
  num(s) {
    const t = String(s || '').replace(/[\s ]/g, '');
    const m = t.match(/^([A-Za-z]{0,3}|[$€£¥₹₩₱฿])?([-−+]?)(\()?([\d.,]*\d[\d.,]*)(\))?(%|[A-Za-z]{0,3})?$/); if (!m) return null;
    let d = m[4]; const lc = d.lastIndexOf(','), ld = d.lastIndexOf('.');
    if (lc > -1 && ld > -1) d = lc > ld ? d.replace(/\./g, '').replace(',', '.') : d.replace(/,/g, '');
    else if (lc > -1) d = /^\d{1,3}(,\d{3})+$/.test(d) ? d.replace(/,/g, '') : d.replace(',', '.');
    else if ((d.match(/\./g) || []).length > 1) d = d.replace(/\./g, '');
    let v = parseFloat(d); if (!isFinite(v)) return null;
    if (m[2] === '-' || m[2] === '−' || (m[3] && m[5])) v = -v;
    const dec = (d.split('.')[1] || '').length;
    return { v, dec, pre: m[1] || '', post: m[6] || '' };
  },
  /* the first row is a header when its cells are header cells, sit in a thead, or are all bold */
  hasHeader(table) {
    const r = table.rows[0]; if (!r || table.rows.length < 2) return false;
    if (r.parentElement.tagName === 'THEAD' || [...r.cells].every(c => c.tagName === 'TH')) return true;
    const filled = [...r.cells].filter(c => this.cellText(c)); if (!filled.length) return false;
    return filled.every(c => { const b = c.querySelector('b,strong'); return !!b && this.cellText(b) === this.cellText(c); });
  },
  isTotalRow: (r, self) => r && /^(total|sum|totals|grand total|jumlah)$/i.test(self.cellText(r.cells[0])),
  bodyRows(table) {
    const rows = [...table.rows]; let a = this.hasHeader(table) ? 1 : 0, z = rows.length;
    if (z - a > 1 && this.isTotalRow(rows[z - 1], this)) z--;
    return { rows: rows.slice(a, z), head: a, total: z < rows.length ? rows[z] : null };
  },
  sortCol(td, dir) {
    const table = td && td.closest('table'); if (!table) return;
    const ci = td.cellIndex, { rows, total } = this.bodyRows(table); if (rows.length < 2) return UI.toast('Nothing to sort yet');
    const before = table.innerHTML, keys = rows.map(r => this.cellText(r.cells[ci]));
    const filled = keys.filter(Boolean), numeric = filled.length && filled.every(k => this.num(k));
    const col = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const order = rows.map((r, i) => ({ r, k: keys[i], i })).sort((a, b) => {
      if (!a.k !== !b.k) return a.k ? -1 : 1;   // empty cells go last either way
      const c = numeric ? this.num(a.k).v - this.num(b.k).v : col.compare(a.k, b.k);
      return (c || a.i - b.i) * (c ? dir : 1);
    });
    const parent = rows[0].parentElement;
    for (const o of order) parent.insertBefore(o.r, total && total.parentElement === parent ? total : null);
    Editor.touch(); Editor.tableUI && Editor.tableUI();
    UI.toast(dir > 0 ? (numeric ? 'Sorted smallest to largest' : 'Sorted A to Z') : (numeric ? 'Sorted largest to smallest' : 'Sorted Z to A'), 5000,
      { label: 'Undo', fn: () => { if (table.isConnected) { table.innerHTML = before; Editor.touch(); Editor.tableUI && Editor.tableUI(); } } });
  },
  /* sum, average, count, smallest and largest of a column; "Add total row" writes the sums of every number column */
  colTotal(td) {
    const table = td && td.closest('table'); if (!table) return;
    const ci = td.cellIndex, { rows, total } = this.bodyRows(table), nums = rows.map(r => this.num(this.cellText(r.cells[ci]))).filter(Boolean);
    if (!nums.length) return UI.toast('No numbers in this column');
    const sum = nums.reduce((a, n) => a + n.v, 0), dec = Math.max(...nums.map(n => n.dec)), f = v => this.numText(v, nums, dec);
    const line = (l, v) => h('tr', h('td', l), h('td', v));
    UI.modal((this.hasHeader(table) && this.cellText(table.rows[0].cells[ci])) || 'Column ' + (ci + 1), h('table.wc-table', h('tbody', line('Total', f(sum)), line('Average', this.numText(sum / nums.length, nums, Math.max(dec, 2))), line('Count', String(nums.length)), line('Smallest', f(Math.min(...nums.map(n => n.v)))), line('Largest', f(Math.max(...nums.map(n => n.v)))))),
      [{ label: 'Close', value: false }, { label: total ? 'Update total row' : 'Add total row', primary: true, value: true }])
      .then(v => { if (v) this.totalRow(table); });
  },
  numText(v, nums, dec) {
    const pre = nums.every(n => n.pre === nums[0].pre) ? nums[0].pre : '', post = nums.every(n => n.post === nums[0].post) ? nums[0].post : '';
    const s = Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return (v < 0 ? '-' : '') + pre + (pre.length > 1 ? ' ' : '') + s + (post && post !== '%' && post.length > 0 ? ' ' : '') + post;
  },
  totalRow(table) {
    const before = table.innerHTML, { rows, total } = this.bodyRows(table), cols = Math.max(...[...table.rows].map(r => r.cells.length));
    const tr = total || document.createElement('tr');
    if (!total) { const last = table.rows[table.rows.length - 1]; for (let i = 0; i < cols; i++) tr.appendChild(document.createElement('td')); last.parentElement.appendChild(tr); }
    let labelled = false;
    for (let i = 0; i < cols; i++) {
      const c = tr.cells[i] || tr.appendChild(document.createElement('td')), vals = rows.map(r => this.cellText(r.cells[i])).filter(Boolean), nums = vals.map(v => this.num(v)).filter(Boolean);
      if (nums.length && nums.length >= vals.length / 2 && !(i === 0 && !total && nums.length < vals.length)) {
        const dec = Math.max(...nums.map(n => n.dec)); c.innerHTML = '<b>' + this.numText(nums.reduce((a, n) => a + n.v, 0), nums, dec).replace(/[<>&]/g, '') + '</b>';
      } else if (!labelled && (i === 0 || !this.cellText(tr.cells[0]))) { c.innerHTML = '<b>Total</b>'; labelled = true; }
      else if (!total) c.innerHTML = '<br>';
    }
    Editor.touch(); Editor.fitPage && Editor.fitPage(Editor.curPage || Editor.doc.pages[0]); Editor.tableUI && Editor.tableUI();
    UI.toast(total ? 'Total row updated' : 'Total row added', 5000, { label: 'Undo', fn: () => { if (table.isConnected) { table.innerHTML = before; Editor.touch(); } } });
  },
  /* the first row as a header row (bold, shaded, stays on top when sorting) or back to a normal row */
  headerRow(table) {
    const r = table && table.rows[0]; if (!r) return;
    const on = [...r.cells].every(c => c.tagName === 'TH');
    for (const c of [...r.cells]) { const n = document.createElement(on ? 'td' : 'th'); n.innerHTML = c.innerHTML || '<br>'; if (c.getAttribute('style')) n.setAttribute('style', c.getAttribute('style')); c.replaceWith(n); }
    Editor.touch(); Editor.tableUI && Editor.tableUI();
    UI.toast(on ? 'The first row is a normal row again' : 'The first row is now a header row', 1800);
  },

  init() { this.wcInit(); this.painterInit(); }
};
Tools.init();
