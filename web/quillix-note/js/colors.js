/* Quillix Note colour picker: quick palette popover (colour sets, recent colours, "none") and a full dialog with a
   13x13 swatch grid, a hue/saturation spectrum with brightness, hex and R/G/B fields and a current-vs-new preview.
   Global: ColorPicker */
const ColorPicker = {
  SETS: [
    ['Basic', ['#3b3b3b', '#000000', '#7a7a7a', '#ffffff', '#e5283a', '#f26b1d', '#f5b400', '#2fa84f', '#0fa3a3', '#1e88e5', '#3949ab', '#7b3fd1', '#d63ea0', '#8d5524', '#1e3a8a', '#14532d']],
    ['Vivid', ['#ff1744', '#ff5722', '#ff9100', '#ffd600', '#c6ff00', '#00e676', '#1de9b6', '#00e5ff', '#00b0ff', '#2979ff', '#651fff', '#d500f9', '#f50057', '#ff4081', '#76ff03', '#ffea00']],
    ['Pastel', ['#ffb3ba', '#ffcba4', '#ffe5a0', '#fff6a5', '#d9f7b0', '#b5ead7', '#a8e6e2', '#aee1f9', '#b5c7f7', '#c9b8f5', '#e4c1f9', '#f7c5e0', '#f1e3d3', '#d7e3fc', '#e2ece9', '#fde2e4']],
    ['Earth', ['#5d4037', '#795548', '#a1887f', '#d7ccc8', '#6d4c41', '#8d6e63', '#bf8040', '#c49a6c', '#556b2f', '#6b8e23', '#808000', '#b5a642', '#704214', '#9c6644', '#7f5539', '#ddb892']],
    ['Deep', ['#7f1d1d', '#7c2d12', '#78350f', '#713f12', '#365314', '#14532d', '#134e4a', '#164e63', '#0c4a6e', '#1e3a8a', '#312e81', '#4c1d95', '#581c87', '#701a75', '#831843', '#1f2937']],
    ['Greys', ['#ffffff', '#f2f2f2', '#e0e0e0', '#cccccc', '#b3b3b3', '#999999', '#808080', '#666666', '#595959', '#4d4d4d', '#3b3b3b', '#333333', '#262626', '#1a1a1a', '#0d0d0d', '#000000']],
  ],
  HUES: [0, 30, 45, 60, 120, 150, 180, 210, 240, 270, 300, 330],
  LIGHT: [94, 87, 80, 72, 64, 56, 49, 43, 37, 31, 25, 19, 13],

  /* ---------- colour maths ---------- */
  norm(c) {
    if (!c || typeof c !== 'string') return null; c = c.trim().toLowerCase();
    let m = /^#?([0-9a-f]{3})$/.exec(c); if (m) return '#' + m[1].split('').map(x => x + x).join('');
    m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/.exec(c); if (m) return '#' + m[1];
    m = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c); if (m) return this.rgbHex(+m[1], +m[2], +m[3]);
    return null;
  },
  hexRgb(x) { const n = parseInt(this.norm(x).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; },
  rgbHex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); },
  hsl(hh, s, l) { s /= 100; l /= 100; const k = n => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return this.rgbHex(f(0) * 255, f(8) * 255, f(4) * 255); },
  hsvRgb(hh, s, v) { const f = n => { const k = (n + hh / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; },
  rgbHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = 0; if (d) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh = (hh * 60 + 360) % 360; return [hh, mx ? d / mx : 0, mx]; },
  grid() {
    if (this._grid) return this._grid; const rows = [];
    for (let r = 0; r < 13; r++) {
      const g = Math.round(255 * (1 - r / 12)), row = [this.rgbHex(g, g, g)];
      for (const hu of this.HUES) row.push(this.hsl(hu, r < 2 ? 85 : 92, this.LIGHT[r]));
      rows.push(row);
    }
    return (this._grid = rows);
  },

  /* ---------- recent colours (per device convenience) ---------- */
  recent() { try { return JSON.parse(localStorage.getItem(QX.key('qx.recentColors')) || '[]').filter(c => this.norm(c)).slice(0, 12); } catch (e) { return this._rec || []; } },
  remember(c) {
    c = this.norm(c); if (!c) return; const list = [c, ...this.recent().filter(x => x !== c)].slice(0, 12); this._rec = list;
    try { localStorage.setItem(QX.key('qx.recentColors'), JSON.stringify(list)); } catch (e) { /* storage blocked */ }
  },
  setIdx() { try { return Math.min(this.SETS.length - 1, +localStorage.getItem(QX.key('qx.colorSet')) || 0); } catch (e) { return this._set || 0; } },
  saveSet(i) { this._set = i; try { localStorage.setItem(QX.key('qx.colorSet'), i); } catch (e) { /* storage blocked */ } },

  /* ---------- quick popover ----------
     o: {value, none: label|null, onPick(color|'none'), title}. Buttons keep focus where it was (text selection survives). */
  /* Samsung-style colour card: title, colour-set button and close in the header, one row of swatches per page (swipe for
     more pages), a spectrum swatch at the end that opens the full picker. o: {title, value, none: label|null, onPick} */
  popover(anchor, o) {
    if (Panel.isOpen(anchor)) { Panel.close(); return null; }
    const cur = this.norm(o.value);
    // opened from the ribbon the card stays open after a pick (a tap outside closes it), so colours can be tried in a row
    const pick = c => { const stay = Ribbon.isOpen(); if (!stay) this.closePopover(); if (c !== 'none') this.remember(c); o.onPick(c); if (stay) body.querySelectorAll('.cs').forEach(b => b.classList.toggle('on', c === 'none' ? b.classList.contains('nonesw') : b.title === c)); };
    let si = this.setIdx(), mode = 'swatches';
    const body = h('div.sp-colbody');
    const more = () => h('button.cs.rainbow', { title: 'More colours', 'aria-label': 'More colours', onclick: async () => { this.closePopover(); const c = await this.open({ title: o.title, value: cur || '#3b3b3b' }); if (c) o.onPick(c); } });
    const sw = c => h('button.cs' + (cur === c ? '.on' : ''), { title: c, 'aria-label': 'Colour ' + c, style: { background: c }, onclick: () => pick(c) });
    const draw = () => {
      body.textContent = '';
      if (mode === 'sets') {
        const L = h('div.sp-sets');
        this.SETS.forEach(([name, cols], i) => L.append(h('button.sp-set' + (i === si ? '.on' : ''), { onclick: () => { si = i; this.saveSet(i); mode = 'swatches'; draw(); } }, h('span.sp-setname', name), h('span.sp-setcols', cols.slice(0, 8).map(c => h('i', { style: { background: c } }))))));
        body.append(L); return;
      }
      const cols = this.SETS[si][1], rec = this.recent(), pages = [cols.slice(0, 8), cols.slice(8, 16)];
      if (rec.length) pages.push(rec.slice(0, 8));
      const track = h('div.sp-track'), dots = h('div.sp-dots');
      pages.forEach((pg, i) => {
        const row = h('div.sp-page');
        if (o.none) row.append(h('button.cs.nonesw' + (!cur ? '.on' : ''), { title: o.none, 'aria-label': o.none, onclick: () => pick('none') }));
        pg.forEach(c => row.append(sw(c))); row.append(more());
        track.append(row); dots.append(h('i' + (i === 0 ? '.on' : ''), { title: i === 2 ? 'Recent colours' : '' }));
      });
      track.addEventListener('scroll', () => { const i = Math.round(track.scrollLeft / (track.clientWidth || 1)); [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i)); }, { passive: true });
      body.append(track, dots);
    };
    draw();
    const setsBtn = h('button.sp-hbtn', { title: 'Colour sets', 'aria-label': 'Colour sets', html: '<svg width="22" height="22" viewBox="0 0 22 22"><circle cx="5" cy="7" r="2.6" fill="#ff5a5f"/><circle cx="11" cy="7" r="2.6" fill="#ffc93c"/><circle cx="17" cy="7" r="2.6" fill="#3ddc97"/><circle cx="5" cy="14" r="2.6" fill="#4f8cff"/><circle cx="11" cy="14" r="2.6" fill="#a66cff"/><circle cx="17" cy="14" r="2.6" fill="#ff7ac6"/></svg>', onclick: () => { mode = mode === 'sets' ? 'swatches' : 'sets'; draw(); } });
    return Panel.open(anchor, { title: o.title || 'Colour', head: [setsBtn], body, cls: 'sp-color' });
  },
  /* show a floating panel next to anchor; one at a time, closes on outside tap, Escape or Android back.
     Wide cards sit across the screen like Samsung's; lists sit next to their button. Above the button when it is low. */
  floatAt(anchor, box, opt = {}) {
    this.closePopover(); document.body.appendChild(box);
    const r = anchor.getBoundingClientRect(), vw = innerWidth, vh = (window.visualViewport && visualViewport.height) || innerHeight;
    if (opt.wide) box.style.width = Math.min(440, vw - 24) + 'px';
    // a tool of the phone toolbar or the ribbon: a speech bubble pointing at the tool (Ribbon.placeBubble)
    const bub = Ribbon.bubble(anchor, box);
    if (bub) { box.classList.add('glass', 'bubble'); box.style.width = bub.width + 'px'; }
    const bw = box.offsetWidth, bh = box.offsetHeight, above = r.top > vh * 0.45;
    let x = opt.wide ? (vw < 600 ? 12 : Math.max(12, Math.min(vw - bw - 12, r.left))) : Math.max(8, Math.min(vw - bw - 8, r.left + r.width / 2 - bw / 2));
    let y = above ? r.top - bh - 10 : r.bottom + 10;
    y = Math.max(8, Math.min(vh - bh - 8, y));
    if (bub) Ribbon.placeBubble(box, bub); else { box.style.left = x + 'px'; box.style.top = y + 'px'; }
    const off = e => {
      if (box.contains(e.target) || anchor.contains(e.target)) return;
      const tool = e.target.closest && e.target.closest('.rb-tool');
      if (tool && tool._orig === anchor) return;   // the same tool in the ribbon: its own tap closes the card
      this._closedBy = e; this.closePopover();   // a tap outside only closes the panel: the click it would make is swallowed
      if (Ribbon.isOpen() && e.target.closest && e.target.closest('.ribbon, #textBar')) return;   // except a tap on another tool: that tool works straight away
      const kill = ev => { ev.preventDefault(); ev.stopPropagation(); }; document.addEventListener('click', kill, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', kill, true), 500);
    };
    const esc = e => { if (e.key === 'Escape') this.closePopover(); };
    setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', esc); }, 0);
    this._pop = { box, off, esc, anchor };
    return box;
  },
  closePopover() { const p = this._pop; if (!p) return; p.box.remove(); if (p.onClose) p.onClose(); document.removeEventListener('pointerdown', p.off, true); document.removeEventListener('keydown', p.esc); this._pop = null; },

  /* ---------- full dialog. Resolves '#rrggbb' or null. ---------- */
  async open(o = {}) {
    const start = this.norm(o.value) || '#3b3b3b';
    let [hu, sa, va] = this.rgbHsv(...this.hexRgb(start)), col = start, tab = 'swatches';
    const nowSw = h('span.cp-new'), oldSw = h('span.cp-old', { style: { background: start }, title: 'Current', onclick: () => set(start) });
    const hex = h('input.cp-hex', { type: 'text', maxlength: 40, spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Colour code (hex, rgb or a name)' });
    const rgbIn = ['R', 'G', 'B'].map(l => h('input.cp-num', { type: 'number', min: 0, max: 255, 'aria-label': l }));
    const gridEl = h('div.cp-grid', { role: 'grid', 'aria-label': 'Swatches' });
    this.grid().forEach(row => row.forEach(c => gridEl.append(h('button.cg', { 'data-c': c, title: c, 'aria-label': c, style: { background: c }, onclick: () => set(c) }))));
    const spec = h('canvas.cp-spec', { width: 360, height: 200, 'aria-label': 'Spectrum' }), knob = h('span.cp-knob');
    const bright = h('input.cp-bright', { type: 'range', min: 0, max: 100, 'aria-label': 'Brightness' }), brLbl = h('span.cp-pct');
    const specWrap = h('div.cp-specwrap', spec, knob);
    const paintSpec = () => {
      const ctx = spec.getContext('2d'), W = spec.width, H = spec.height, img = ctx.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = this.hsvRgb(x / W * 360, 1 - y / H, va); const i = (y * W + x) * 4; img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255; }
      ctx.putImageData(img, 0, 0);
    };
    const tabs = h('div.seg.cp-tabs'), swPane = h('div.cp-pane', gridEl), spPane = h('div.cp-pane', specWrap, h('div.cp-brow', h('span', 'Brightness'), bright, brLbl));
    const showTab = t => { tab = t; tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); swPane.hidden = t !== 'swatches'; spPane.hidden = t !== 'spectrum'; if (t === 'spectrum') paintSpec(); };
    tabs.append(h('button', { 'data-t': 'swatches', onclick: () => showTab('swatches') }, 'Swatches'), h('button', { 'data-t': 'spectrum', onclick: () => showTab('spectrum') }, 'Spectrum'));
    const ui = (from) => {
      nowSw.style.background = col; if (from !== 'hex') hex.value = col.toUpperCase();
      if (from !== 'rgb') this.hexRgb(col).forEach((v, i) => { rgbIn[i].value = v; });
      gridEl.querySelectorAll('.cg').forEach(b => b.classList.toggle('on', b.dataset.c === col));
      knob.style.left = (hu / 360 * 100) + '%'; knob.style.top = ((1 - sa) * 100) + '%'; knob.style.background = col;
      bright.value = Math.round(va * 100); brLbl.textContent = Math.round(va * 100) + '%';
      bright.style.background = `linear-gradient(90deg,#000,${this.rgbHex(...this.hsvRgb(hu, sa, 1))})`;
    };
    const set = (c, from) => { c = this.norm(c); if (!c) return; col = c; const v = this.rgbHsv(...this.hexRgb(c)); if (v[2] > 0 && v[1] > 0) hu = v[0]; if (v[2] > 0) sa = v[1]; const vChanged = Math.abs(v[2] - va) > 1e-3; va = v[2]; ui(from); if (vChanged && tab === 'spectrum') paintSpec(); };
    const fromHsv = () => { col = this.rgbHex(...this.hsvRgb(hu, sa, va)); ui(); };
    const dragSpec = e => { const r = spec.getBoundingClientRect(); hu = Math.max(0, Math.min(359.9, (e.clientX - r.left) / r.width * 360)); sa = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height)); fromHsv(); };
    specWrap.addEventListener('pointerdown', e => { specWrap.setPointerCapture(e.pointerId); dragSpec(e); });
    specWrap.addEventListener('pointermove', e => { if (e.buttons) dragSpec(e); });
    bright.addEventListener('input', () => { va = bright.value / 100; fromHsv(); paintSpec(); });
    // any colour code: #ff5733, ff5733, #f53, rgb(255, 87, 51), hsl(...) or a name such as teal; a pasted one is tidied to #RRGGBB
    const code = v => { v = String(v || '').trim().replace(/;$/, ''); if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) v = '#' + v; const c = Paste.rgb(v); return c && c[3] > 0 ? this.rgbHex(c[0], c[1], c[2]) : null; };
    hex.addEventListener('input', () => { const c = code(hex.value); if (c) set(c, 'hex'); });   // the box is left as typed until it is done (a 3-digit #f53 may still be on its way to 6)
    hex.addEventListener('change', () => { const c = code(hex.value); hex.value = (c || col).toUpperCase(); });
    hex.addEventListener('paste', () => setTimeout(() => { const c = code(hex.value); if (c) hex.value = c.toUpperCase(); }, 0));
    rgbIn.forEach(i => i.addEventListener('input', () => { const v = rgbIn.map(x => Math.max(0, Math.min(255, +x.value || 0))); set(this.rgbHex(...v), 'rgb'); }));
    const rec = this.recent(), recRow = h('div.cp-recent', h('span.cp-lbl', 'Recent'), rec.length ? rec.map(c => h('button.cs', { title: c, 'aria-label': c, style: { background: c }, onclick: () => set(c) })) : h('span.muted', 'Colours you use appear here'));
    const body = h('div.cpick',
      h('div.cp-prev', h('div', h('small', 'Current'), oldSw), h('div', h('small', 'New'), nowSw)),
      tabs, swPane, spPane,
      h('div.cp-fields', h('label', 'Hex', hex), ...rgbIn.map((i, k) => h('label', 'RGB'[k], i))), recRow);
    ui(); showTab('swatches');
    const ok = await UI.modal(o.title || 'Colour', body, [{ label: 'Cancel', value: false }, { label: 'Done', primary: true, value: true }]);
    if (!ok) return null;
    this.remember(col); return col;
  },
};

/* Page colour choices used by the new-note and page-style dialogs. paper = key from Templates.papers or '#rrggbb'. */
ColorPicker.paperOptions = function (paper, set) {
  const out = Object.entries(Templates.papers).map(([k, v]) => h('label.paper-opt',
    h('button.paper' + (k === 'default' ? '.auto' : '') + (k === paper ? '.on' : ''), { type: 'button', title: Templates.PAPER_NAMES[k] || k, 'aria-label': Templates.PAPER_NAMES[k] || k, style: { background: v }, onclick: () => set(k) }),
    Templates.PAPER_NAMES[k] || k));
  const isHex = paper && paper[0] === '#';
  out.push(h('label.paper-opt', h('button.paper' + (isHex ? '.on' : '.custom'), { type: 'button', title: 'Custom colour', 'aria-label': 'Custom page colour', style: isHex ? { background: paper } : {},
    onclick: async () => { const c = await ColorPicker.open({ title: 'Page colour', value: isHex ? paper : '#fff8e7' }); if (c) set(c); } }), 'Custom'));
  return out;
};
