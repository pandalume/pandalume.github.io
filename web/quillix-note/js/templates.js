/* Page backgrounds (paper colour, ruling, imported PDF/image) and shared text-layer CSS. Globals: Templates, TEXT_CSS */
const Templates = {
  /* page styles, drawn by the app (no files): cat = the tab they show under; pad = where typed text starts [top, left] */
  CATS: [['basic', 'Basic'], ['study', 'Study'], ['plan', 'Planners'], ['journal', 'Journals'], ['create', 'Creative']],
  list: [
    { id: 'blank', name: 'Blank', cat: 'basic' }, { id: 'lined', name: 'Lined', cat: 'basic', pad: [40, 68] },
    { id: 'lined_n', name: 'Lined (narrow)', cat: 'basic', pad: [40, 68] }, { id: 'lined_w', name: 'Lined (wide)', cat: 'basic', pad: [40, 68] },
    { id: 'college', name: 'College ruled', cat: 'basic', pad: [96, 88] }, { id: 'grid', name: 'Grid', cat: 'basic' },
    { id: 'grid_s', name: 'Grid (small)', cat: 'basic' }, { id: 'grid_l', name: 'Grid (large)', cat: 'basic' },
    { id: 'dotted', name: 'Dotted', cat: 'basic' }, { id: 'dot_s', name: 'Dotted (small)', cat: 'basic' }, { id: 'dot_l', name: 'Dotted (large)', cat: 'basic' },
    { id: 'iso', name: 'Isometric', cat: 'basic' }, { id: 'hex', name: 'Hexagons', cat: 'basic' },
    { id: 'cornell', name: 'Cornell notes', cat: 'study', pad: [100, 28] }, { id: 'lecture', name: 'Lecture notes', cat: 'study', pad: [128, 68] },
    { id: 'outline', name: 'Outline', cat: 'study', pad: [40, 60] }, { id: 'vocab', name: 'Vocabulary', cat: 'study', pad: [84, 28] },
    { id: 'math', name: 'Maths', cat: 'study', pad: [84, 28] }, { id: 'timetable', name: 'Class timetable', cat: 'study', pad: [80, 28] },
    { id: 'flash', name: 'Flash cards', cat: 'study' }, { id: 'studyplan', name: 'Study plan', cat: 'study', pad: [60, 36] },
    { id: 'todo', name: 'To-do list', cat: 'plan', pad: [40, 70] }, { id: 'daily', name: 'Daily planner', cat: 'plan', pad: [84, 96] },
    { id: 'planner', name: 'Weekly planner', cat: 'plan', pad: [76, 84] }, { id: 'monthly', name: 'Monthly calendar', cat: 'plan', pad: [64, 28] },
    { id: 'yearly', name: 'Year at a glance', cat: 'plan', pad: [64, 28] }, { id: 'habit', name: 'Habit tracker', cat: 'plan', pad: [84, 28] },
    { id: 'goals', name: 'Goals', cat: 'plan', pad: [64, 36] }, { id: 'budget', name: 'Budget', cat: 'plan', pad: [84, 36] },
    { id: 'meals', name: 'Meal planner', cat: 'plan', pad: [84, 28] }, { id: 'kanban', name: 'Project board', cat: 'plan', pad: [92, 28] },
    { id: 'diary', name: 'Daily journal', cat: 'journal', pad: [128, 40] }, { id: 'gratitude', name: 'Gratitude', cat: 'journal', pad: [64, 40] },
    { id: 'reading', name: 'Reading log', cat: 'journal', pad: [84, 28] }, { id: 'travel', name: 'Travel journal', cat: 'journal', pad: [64, 40] },
    { id: 'workout', name: 'Workout log', cat: 'journal', pad: [84, 28] }, { id: 'mood', name: 'Mood tracker', cat: 'journal', pad: [64, 28] },
    { id: 'review', name: 'Movie or book review', cat: 'journal', pad: [64, 40] },
    { id: 'music', name: 'Music staff', cat: 'create' }, { id: 'tab', name: 'Guitar tab', cat: 'create' },
    { id: 'storyboard', name: 'Storyboard', cat: 'create' }, { id: 'comic', name: 'Comic panels', cat: 'create' },
    { id: 'sketch', name: 'Sketch frame', cat: 'create' }, { id: 'practice', name: 'Handwriting practice', cat: 'create' },
    { id: 'recipe', name: 'Recipe card', cat: 'create', pad: [64, 36] },
  ],
  /* 'default' follows the app theme (white in light mode, near-black in dark mode), like Samsung's "Transparent" page. */
  papers: { default: '#ffffff', white: '#ffffff', ivory: '#fbf7ee', gray: '#eceef1', beige: '#f3e9d6', yellow: '#fff9c4', pink: '#fde4ea', blue: '#e3effb', green: '#e6f4e8', lavender: '#efe9fb', dark: '#1e232b', black: '#000000' },
  PAPER_NAMES: { default: 'Default', white: 'White', ivory: 'Ivory', gray: 'Light grey', beige: 'Light beige', yellow: 'Yellow', pink: 'Pastel pink', blue: 'Pale blue', green: 'Mint', lavender: 'Lavender', dark: 'Slate', black: 'Black' },
  DARK_PAGE: '#16171a', adjustDark: false,
  themeDark() { const t = document.documentElement.dataset.theme; return t === 'dark' || (t === 'system' && !!window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); },
  /* live = on screen (follows the theme); exports and prints always use the light version of the default page */
  paperHex(page, live = true) {
    const p = page.paper || 'white';
    if (p === 'default') return live && this.themeDark() ? this.DARK_PAGE : '#ffffff';
    const c = p[0] === '#' ? p : (this.papers[p] || '#ffffff');
    if (live && this.adjustDark && this.themeDark() && this.lum(c) > 0.5) return this.dim(c);
    return c;
  },
  /* "Adjust colours in dark mode": keep the paper's tint but make it a dark page */
  dim(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return this.DARK_PAGE; const v = [0, 2, 4].map(i => parseInt(m[1].substr(i, 2), 16)), b = [22, 23, 26]; return '#' + v.map((x, i) => Math.max(0, Math.min(255, Math.round(b[i] + (x - 235) * 0.55 + 8))).toString(16).padStart(2, "0")).join(''); },
  isDark(page, live = true) { return !page.bg && this.lum(this.paperHex(page, live)) < 0.2; },
  PAD_TOP: 40, LINE: 32,
  DEFAULT_TEXT: '#3b3b3b',   // dark grey, like Samsung Notes (not pure black)
  appDefault: null,           // app-wide choice from Settings (null = factory dark grey)
  setAppDefault(c) { this.appDefault = c || null; },
  defaultColor() { return this.appDefault || this.DEFAULT_TEXT; },
  /* text colour for a page: the note's own colour, else the app-wide default (factory grey turns light on dark paper) */
  lum(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const v = [0, 2, 4].map(i => { const c = parseInt(m[1].substr(i, 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; },
  contrast(a, b) { const x = this.lum(a), y = this.lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); },
  /* text colour for a page: the note's own colour; else the app-wide default if it is readable on this paper (otherwise the
     built-in grey, light on dark paper); an explicit note colour is always honoured. */
  inkColor(page, custom, live = true) {
    if (custom) return custom;
    const dark = this.isDark(page, live), paper = page.bg ? '#ffffff' : this.paperHex(page, live);
    if (this.appDefault && this.contrast(this.appDefault, paper) >= 3) return this.appDefault;
    return dark ? '#e8ecf1' : this.DEFAULT_TEXT;
  },

  /* a small picture of a page style for pickers: drawn at twice the size, with lines thick enough to see when small */
  thumb(tpl, paper, w = 112, land = false) {
    const PW = land ? 848 : 600, PH = land ? 600 : 848, c = document.createElement('canvas'), sc = w * 2 / PW; c.width = w * 2; c.height = Math.round(PH * sc);
    this.draw(c.getContext('2d'), { tpl, paper }, PW, PH, sc, true, 1.5 / sc); return c;
  },
  cat(id) { const t = this.list.find(x => x.id === id); return t ? t.cat : 'basic'; },
  _cat: null,
  /* page-style chooser used everywhere (Default note style, Note style, page style, new note from template): a row of
     category tabs like Samsung Notes and the pictures of one category. Opens on the tab you used last. */
  picker(cur, paper, onPick, w = 104) {
    let cat = this._cat || this.cat(cur);
    const tabs = h('div.tcats', { role: 'tablist', 'aria-label': 'Page style groups' }), grid = h('div.tplpick'), wrap = h('div.tpicker', tabs, grid);
    const draw = () => {
      tabs.textContent = ''; grid.textContent = '';
      for (const [k, l] of this.CATS) tabs.append(h('button' + (k === cat ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(k === cat), onclick: () => { cat = this._cat = k; draw(); } }, l));
      for (const t of this.list.filter(x => x.cat === cat)) grid.append(h('button.tplopt' + (t.id === cur ? '.on' : ''), { type: 'button', 'aria-pressed': String(t.id === cur), onclick: () => { cur = t.id; draw(); onPick(t.id); } }, this.thumb(t.id, paper, w), h('span', t.name)));
      requestAnimationFrame(() => { const on = tabs.querySelector('.on'); if (on) tabs.scrollLeft = Math.max(0, on.offsetLeft - 24); });
    };
    draw(); return wrap;
  },
  draw(ctx, page, W, H, scale = 1, live = true, lw = 1, lk = 1) {   // lk: line spacing compared with the note's own (computers show text smaller)
    const dark = this.isDark(Object.assign({}, page, { bg: null }), live);
    ctx.save(); ctx.scale(scale, scale);
    ctx.fillStyle = this.paperHex(page, live); ctx.fillRect(0, 0, W, H);
    if (page._bgImg) { ctx.drawImage(page._bgImg, 0, 0, W, H); ctx.restore(); return; }
    const line = dark ? 'rgba(255,255,255,.16)' : 'rgba(30,60,120,.16)', strong = dark ? 'rgba(255,255,255,.35)' : 'rgba(30,60,120,.35)';
    ctx.lineWidth = lw; ctx.strokeStyle = line; ctx.fillStyle = line;
    const hl = (y, x0 = 0, x1 = W) => { ctx.beginPath(); ctx.moveTo(x0, y + .5); ctx.lineTo(x1, y + .5); ctx.stroke(); };
    const vl = (x, y0 = 0, y1 = H) => { ctx.beginPath(); ctx.moveTo(x + .5, y0); ctx.lineTo(x + .5, y1); ctx.stroke(); };
    const T = this.PAD_TOP, L = this.LINE * lk, M = 28, X1 = W - M, CW = X1 - M;
    const tint = dark ? 'rgba(255,255,255,.05)' : 'rgba(30,60,120,.055)', ink = dark ? 'rgba(226,232,240,.72)' : 'rgba(51,65,85,.8)', red = 'rgba(220,60,60,.35)';
    const S = c => { ctx.strokeStyle = c; }, dash = on => ctx.setLineDash(on ? [4 * lw, 4 * lw] : []);
    const box = (x, y, w, h, fill) => { if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); } ctx.strokeRect(x + .5, y + .5, w, h); };
    const lab = (t, x, y, sz = 12, al = 'left') => { ctx.save(); ctx.fillStyle = ink; ctx.font = '600 ' + sz + 'px sans-serif'; ctx.textAlign = al; ctx.fillText(t, x, y); ctx.restore(); };
    const tw = (t, sz = 11) => { ctx.save(); ctx.font = '600 ' + sz + 'px sans-serif'; const w = ctx.measureText(t).width; ctx.restore(); return w; };
    const field = (t, x, y, w) => { lab(t, x, y, 11); S(line); hl(y + 4, x + tw(t) + 6, x + w); };
    const rows = (x0, x1, y0, y1, step) => { for (let y = y0 + step; y < y1 - 2; y += step) hl(y, x0, x1); };
    const dots = (step, r) => { ctx.fillStyle = line; for (let y = step; y < H; y += step) for (let x = step; x < W; x += step) { ctx.beginPath(); ctx.arc(x, y, r * lw, 0, 7); ctx.fill(); } };
    const gridL = (step, x0 = 0, y0 = 0, x1 = W, y1 = H) => { for (let y = y0 + step; y < y1; y += step) hl(y, x0, x1); for (let x = x0 + step; x < x1; x += step) vl(x, y0, y1); };
    const head = (t, y = 36) => lab(t.toUpperCase(), M, y, 13);
    const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); };
    const star = (x, y, r) => { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .45 : r; ctx.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); } ctx.closePath(); ctx.stroke(); };
    const check = (x, y) => box(x, y, 14, 14);
    /* table: cols are fractions of the width; a tinted header row with labels, then ruled rows */
    const table = (x, y, w, h, cols, rowH, heads, first, hh = Math.min(rowH, 30)) => {
      S(strong); box(x, y, w, h, null); ctx.fillStyle = tint; ctx.fillRect(x + 1, y + 1, w - 1, hh - 1); hl(y + hh, x, x + w);
      let cx = x; cols.forEach((f, i) => { if (heads && heads[i]) lab(heads[i], cx + 8, y + hh - 10, 11); cx += f * w; if (i < cols.length - 1) { S(line); vl(cx, y, y + h); } });
      S(line); rows(x, x + w, y + hh, y + h, rowH);
      if (first) first.forEach((t, i) => lab(t, x + 8, y + hh + rowH * i + 18, 11));
    };
    switch (page.tpl) {
      case 'lined': for (let y = T + L; y < H - 10; y += L) hl(y, 24, W - 24); S(red); vl(56); break;
      case 'lined_n': for (let y = T + 24 * lk; y < H - 10; y += 24 * lk) hl(y, 24, W - 24); S(red); vl(56); break;
      case 'lined_w': for (let y = T + 44 * lk; y < H - 10; y += 44 * lk) hl(y, 24, W - 24); S(red); vl(56); break;
      case 'college': S(strong); hl(80); S(line); for (let y = 80 + 28 * lk; y < H - 10; y += 28 * lk) hl(y); S(red); vl(72, 0, H); vl(77, 0, H); break;
      case 'grid': for (let y = 28; y < H; y += 28) hl(y); for (let x = 28; x < W; x += 28) vl(x); break;
      case 'grid_s': gridL(18); S(strong); for (let y = 90; y < H; y += 90) hl(y); for (let x = 90; x < W; x += 90) vl(x); break;
      case 'grid_l': gridL(44); break;
      case 'dotted': dots(28, 1.3); break;
      case 'dot_s': dots(18, 1.1); break;
      case 'dot_l': dots(44, 1.7); break;
      case 'iso': { const s = 28, rh = s * .866; ctx.fillStyle = line; for (let j = 1, y = rh; y < H; j++, y += rh) for (let x = (j % 2) * s / 2 + s / 2; x < W; x += s) { ctx.beginPath(); ctx.arc(x, y, 1.4 * lw, 0, 7); ctx.fill(); } break; }
      case 'hex': { const r = 20, hh = Math.sqrt(3) * r; for (let i = 0, x = 0; x < W + r; i++, x += r * 1.5) for (let y = (i % 2) * hh / 2; y < H + hh; y += hh) { ctx.beginPath(); for (let k = 0; k < 6; k++) ctx.lineTo(x + r * Math.cos(k * Math.PI / 3), y + r * Math.sin(k * Math.PI / 3)); ctx.closePath(); ctx.stroke(); } break; }
      case 'cornell': S(strong); hl(96); vl(176, 96, H - 170); hl(H - 170); S(line); for (let y = 96 + L; y < H - 170; y += L) hl(y, 176, W - 20); lab('CUES', 20, 116, 10); lab('SUMMARY', 20, H - 150, 10); break;
      case 'lecture': S(strong); box(M, 22, CW, 86, tint); field('Subject', M + 12, 52, CW * .6); field('Date', M + CW * .66, 52, CW * .34 - 12); field('Topic', M + 12, 88, CW - 24); S(line); for (let y = 128 + L; y < H - 10; y += L) hl(y, 24, W - 24); S(red); vl(56, 116, H); break;
      case 'outline': for (let y = T + L; y < H - 10; y += L) hl(y, M, X1); dash(true); for (const x of [60, 92, 124]) vl(x, T, H - 10); dash(false); break;
      case 'vocab': head('Vocabulary'); table(M, 52, CW, H - 76, [.38, .62], 32, ['Word', 'Meaning']); break;
      case 'math': head('Maths'); field('Date', W * .6, 36, X1 - W * .6); gridL(20, M, 56, X1, H - 24); S(strong); box(M, 56, CW, H - 80); vl(M + Math.round(CW / 40) * 20, 56, H - 24); for (let y = 256; y < H - 40; y += 200) hl(y, M, X1); break;
      case 'timetable': { head('Timetable'); const rh = Math.floor((H - 106) / 9); table(M, 52, CW, rh * 9 + 30, [.16, .168, .168, .168, .168, .168], rh, ['Time', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'], ['1', '2', '3', '4', '5', '6', '7', '8', '9']); break; }
      case 'flash': { const cw = (CW - 16) / 2, ch = (H - 56 - 48) / 4; dash(true); for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) box(M + i * (cw + 16), 28 + j * (ch + 16), cw, ch); dash(false); break; }
      case 'studyplan': head('Study plan'); S(strong); box(M, 52, CW, 110, tint); lab('Goals', M + 12, 72, 11); S(line); rows(M + 12, X1 - 12, 76, 160, 28); table(M, 180, CW, H - 204, [.34, .36, .18, .12], 32, ['Subject', 'Task', 'Due', 'Done']); break;
      case 'todo': for (let y = T + 10 + 40; y < H - 20; y += 40) { hl(y, 70, W - 30); ctx.strokeRect(34.5, y - 28.5, 18, 18); } break;
      case 'daily': {
        head('Daily plan'); field('Date', W * .55, 36, X1 - W * .55); const sx = M + CW * .62, rh = (H - 88) / 15;
        S(strong); box(M, 56, sx - M - 12, H - 80); S(line); for (let i = 0; i < 15; i++) { const y = 56 + rh * i; if (i) hl(y, M, sx - 12); lab((7 + i) + ':00', M + 8, y + 18, 10); } vl(M + 56, 56, H - 24);
        S(strong); box(sx, 56, X1 - sx, 150, tint); lab('Top 3', sx + 10, 76, 11); S(line); for (let i = 0; i < 3; i++) { check(sx + 10, 92 + i * 36); hl(106 + i * 36, sx + 32, X1 - 10); }
        S(strong); box(sx, 222, X1 - sx, H - 246); lab('Notes', sx + 10, 242, 11); S(line); rows(sx + 10, X1 - 10, 248, H - 24, 28); break;
      }
      case 'planner': {
        S(strong); hl(70); const rh = (H - 90) / 7; ctx.font = '600 14px sans-serif'; ctx.fillStyle = dark ? '#cbd5e1' : '#64748b';
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => { const y = 70 + rh * (i + 1); S(line); hl(y); ctx.fillStyle = dark ? '#cbd5e1' : '#64748b'; ctx.fillText(d, 20, y - rh + 24); });
        S(strong); vl(76, 70, H - 20); break;
      }
      case 'monthly': {
        head('Month'); S(line); hl(40, M + tw('MONTH', 13) + 10, W * .5); const top = 56, hh = 24, cw = CW / 7, rh = (H - 24 - top - hh) / 6;
        S(strong); box(M, top, CW, H - 24 - top, null); ctx.fillStyle = tint; ctx.fillRect(M + 1, top + 1, CW - 1, hh - 1);
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => { lab(d, M + cw * i + cw / 2, top + 16, 10, 'center'); if (i) { S(line); vl(M + cw * i, top, H - 24); } });
        S(line); for (let j = 0; j < 6; j++) hl(top + hh + rh * j, M, X1); break;
      }
      case 'yearly': {
        head('Year'); const cols = W > H ? 4 : 3, rws = 12 / cols, g = 12, bw = (CW - g * (cols - 1)) / cols, bh = (H - 56 - 24 - g * (rws - 1)) / rws;
        ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].forEach((m, i) => {
          const x = M + (i % cols) * (bw + g), y = 56 + Math.floor(i / cols) * (bh + g); S(strong); box(x, y, bw, bh, null); ctx.fillStyle = tint; ctx.fillRect(x + 1, y + 1, bw - 1, 22); lab(m, x + 8, y + 16, 11); S(line); rows(x + 8, x + bw - 8, y + 22, y + bh, 22);
        }); break;
      }
      case 'habit': {
        head('Habit tracker'); field('Month', W * .55, 36, X1 - W * .55); const nx = M + CW * .28, cw = (X1 - nx) / 31, rh = 28, top = 56, n = Math.floor((H - 24 - top) / rh);
        S(strong); box(M, top, CW, rh * n); ctx.fillStyle = tint; ctx.fillRect(M + 1, top + 1, CW - 1, rh - 1); lab('Habit', M + 8, top + 19, 11);
        S(line); for (let d = 0; d < 31; d++) { vl(nx + cw * d, top, top + rh * n); lab(String(d + 1), nx + cw * d + cw / 2, top + 18, 7, 'center'); } rows(M, X1, top, top + rh * n, rh); break;
      }
      case 'goals': { head('Goals'); const bh = (H - 56 - 24 - 24) / 3; for (let i = 0; i < 3; i++) { const y = 56 + i * (bh + 12); S(strong); box(M, y, CW, bh, null); ctx.fillStyle = tint; ctx.fillRect(M + 1, y + 1, CW - 1, 30); lab('Goal ' + (i + 1), M + 12, y + 20, 11); S(line); for (let k = y + 62; k < y + bh - 6; k += 32) { check(M + 12, k - 18); hl(k, M + 36, X1 - 12); } } break; }
      case 'budget': {
        head('Budget'); field('Month', W * .55, 36, X1 - W * .55); const h1 = Math.round((H - 160) * .38 / 30) * 30, h2 = Math.round((H - 160) * .62 / 30) * 30;
        lab('Income', M, 66, 11); table(M, 74, CW, h1, [.7, .3], 30, ['Item', 'Amount']); lab('Spending', M, 102 + h1, 11); table(M, 110 + h1, CW, h2, [.7, .3], 30, ['Item', 'Amount']);
        field('Left over', M, H - 22, CW); break;
      }
      case 'meals': { head('Meal planner'); const rh = Math.floor((H * .66 - 82) / 7); table(M, 52, CW, rh * 7 + 30, [.16, .28, .28, .28], rh, ['Day', 'Breakfast', 'Lunch', 'Dinner'], ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']); const y = 94 + rh * 7; S(strong); box(M, y, CW, H - 24 - y, tint); lab('Shopping list', M + 12, y + 20, 11); S(line); rows(M + 12, M + CW / 2 - 8, y + 24, H - 24, 26); rows(M + CW / 2 + 8, X1 - 12, y + 24, H - 24, 26); break; }
      case 'kanban': { head('Project'); field('Due', W * .6, 36, X1 - W * .6); const g = 10, cw = (CW - g * 2) / 3; ['To do', 'Doing', 'Done'].forEach((t, i) => { const x = M + i * (cw + g); S(strong); box(x, 56, cw, H - 80, null); ctx.fillStyle = tint; ctx.fillRect(x + 1, 57, cw - 1, 28); lab(t, x + 10, 75, 11); S(line); dash(true); for (let y = 96; y + 56 < H - 30; y += 70) box(x + 8, y, cw - 16, 56); dash(false); }); break; }
      case 'diary': {
        field('Date', M, 40, CW * .45); lab('Mood', M + CW * .55, 40, 11); S(line); for (let i = 0; i < 5; i++) circle(M + CW * .55 + 52 + i * 26, 36, 9);
        S(strong); hl(64, M, X1); S(line); lab('Today', M, 92, 11); for (let y = 128; y < H - 10; y += L) hl(y, M, X1); break;
      }
      case 'gratitude': {
        head('Gratitude'); field('Date', W * .55, 36, X1 - W * .55); lab('Three good things today', M, 72, 11); S(line);
        for (let i = 0; i < 3; i++) { const y = 84 + i * 58; S(strong); box(M, y, CW, 48, null); lab(String(i + 1), M + 14, y + 30, 14); }
        const y = 270; S(strong); box(M, y, CW, 70, tint); lab('Best moment', M + 12, y + 20, 11); S(line); hl(y + 50, M + 12, X1 - 12); for (let k = y + 104; k < H - 10; k += L) hl(k, M, X1); break;
      }
      case 'reading': head('Reading log'); table(M, 52, CW, H - 76, [.36, .24, .14, .14, .12], 34, ['Title', 'Author', 'Started', 'Finished', 'Rating']); break;
      case 'travel': {
        head('Travel journal'); const ph = Math.round(H * .34); dash(true); S(strong); box(M, 52, CW, ph); dash(false); lab('Photo or ticket', M + CW / 2, 52 + ph / 2 + 4, 11, 'center');
        field('Where', M, 52 + ph + 32, CW * .55); field('When', M + CW * .6, 52 + ph + 32, CW * .4); S(line); for (let y = 52 + ph + 72; y < H - 10; y += L) hl(y, M, X1); break;
      }
      case 'workout': { head('Workout'); field('Date', W * .55, 36, X1 - W * .55); const th = Math.floor((H - 190) / 32) * 32; table(M, 52, CW, th, [.4, .15, .15, .3], 32, ['Exercise', 'Sets', 'Reps', 'Weight']); lab('How it felt', M, 82 + th, 11); S(line); rows(M, X1, 86 + th, H - 10, 30); break; }
      case 'mood': {
        head('Mood tracker'); const top = 52, nx = M + 28, cw = (X1 - nx) / 12, rh = (H - 100 - top) / 32;
        S(strong); box(M, top, CW, rh * 32); ctx.fillStyle = tint; ctx.fillRect(M + 1, top + 1, CW - 1, rh - 1);
        'JFMAMJJASOND'.split('').forEach((m, i) => { lab(m, nx + cw * i + cw / 2, top + rh - 4, 9, 'center'); S(line); vl(nx + cw * i, top, top + rh * 32); });
        S(line); for (let d = 1; d < 32; d++) { hl(top + rh * d, M, X1); lab(String(d), M + 14, top + rh * (d + 1) - 3, 7, 'center'); }
        ['Great', 'Good', 'Okay', 'Low', 'Rough'].forEach((t, i) => { const x = M + i * (CW / 5); circle(x + 10, H - 34, 8); lab(t, x + 24, H - 30, 10); }); break;
      }
      case 'review': {
        head('Review'); const pw = CW * .32, ph = pw * 1.4, rx = M + pw + 18; dash(true); S(strong); box(M, 52, pw, ph); dash(false); lab('Poster or cover', M + pw / 2, 52 + ph / 2, 10, 'center');
        field('Title', rx, 76, X1 - rx); field('By', rx, 112, X1 - rx); field('Date', rx, 148, X1 - rx); lab('Rating', rx, 186, 11); S(line); for (let i = 0; i < 5; i++) star(rx + 70 + i * 24, 182, 9);
        for (let y = 52 + ph + 40; y < H - 10; y += L) hl(y, M, X1); break;
      }
      case 'music': for (let g = 70; g < H - 60; g += 92) for (let k = 0; k < 5; k++) hl(g + k * 10, 24, W - 24); break;
      case 'tab': for (let g = 60; g < H - 70; g += 96) { for (let k = 0; k < 6; k++) hl(g + k * 10, 24, W - 24); S(strong); vl(24, g, g + 50); vl(W - 24, g, g + 50); S(line); ['T', 'A', 'B'].forEach((c, i) => lab(c, 34, g + 14 + i * 15, 11)); } break;
      case 'storyboard': { const cols = W > H ? 3 : 2, rws = W > H ? 2 : 3, g = 16, fw = (CW - g * (cols - 1)) / cols, cellH = (H - 48 - g * (rws - 1)) / rws, fh = Math.min(fw * 9 / 16, cellH - 64);
        for (let i = 0; i < cols; i++) for (let j = 0; j < rws; j++) { const x = M + i * (fw + g), y = 24 + j * (cellH + g); S(strong); box(x, y, fw, fh); lab(String(j * cols + i + 1), x + 8, y + 16, 10); S(line); hl(y + fh + 24, x, x + fw); hl(y + fh + 50, x, x + fw); } break; }
      case 'comic': { const g = 12, top = 24, hh = H - 48, r1 = hh * .3, r2 = hh * .36, r3 = hh - r1 - r2 - g * 2; S(strong);
        box(M, top, CW, r1); box(M, top + r1 + g, CW * .58, r2); box(M + CW * .58 + g, top + r1 + g, CW * .42 - g, r2);
        const w3 = (CW - g * 2) / 3; for (let i = 0; i < 3; i++) box(M + i * (w3 + g), top + r1 + r2 + g * 2, w3, r3); break; }
      case 'sketch': S(strong); box(24, 24, W - 48, H - 48); hl(H - 76, 24, W - 24); field('Title', 40, H - 46, (W - 80) * .6); field('Date', 40 + (W - 80) * .66, H - 46, (W - 80) * .34); break;
      case 'practice': S(red); vl(56); for (let y = 56; y + 48 < H - 10; y += 72) { S(line); hl(y, 24, W - 24); dash(true); hl(y + 16, 24, W - 24); dash(false); S(strong); hl(y + 32, 24, W - 24); S(line); hl(y + 48, 24, W - 24); } break;
      case 'recipe': {
        head('Recipe'); field('Serves', W * .45, 36, CW * .2); field('Time', W * .7, 36, X1 - W * .7); const sx = M + CW * .38;
        S(strong); box(M, 56, sx - M - 12, H - 80, tint); lab('Ingredients', M + 12, 76, 11); S(line); rows(M + 12, sx - 24, 82, H - 24, 28);
        lab('Method', sx + 4, 76, 11); for (let y = 110, n = 1; y < H - 24; y += 32, n++) { hl(y, sx + 26, X1); lab(n + '.', sx + 4, y - 8, 10); } break;
      }
      default: break;
    }
    ctx.restore();
  },
};

/* where typed text starts on each page style (left margin, header boxes) */
(function () {
  const s = document.createElement('style'); s.id = 'tplPad';
  s.textContent = Templates.list.filter(t => t.pad).map(t => '.page.t-' + t.id + ':not(.has-bg) .txt{padding-top:' + t.pad[0] + 'px;padding-left:' + t.pad[1] + 'px}').join('\n');
  document.head.append(s);
})();

/* Text layer styles. `.T` is replaced by the real class when injected; exports use it verbatim. */
/* a note's own text and layout settings (doc.opts) with the app's choices behind them. Notes from before these settings
   keep the text size the app used for every note until then (prefs.legacyFs). */
function noteStyle(opts) {
  const P = (window.App && App.prefs) || {}, o = opts || {};
  return { fs: +o.fs || +P.legacyFs || +P.textPx || 20, ff: typeof o.ff === 'string' ? o.ff : '', lh: +o.lh || 1.6, flow: o.flow === 'pages' ? 'pages' : 'scroll' };
}
const TEXT_CSS = `
.T{font-family:var(--ff,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif);font-size:var(--fs,20px);line-height:var(--lh,1.6);color:var(--ink,#3b3b3b);word-wrap:break-word;overflow-wrap:anywhere;outline:none}
.T h1{font-size:2.0em;line-height:1.3;margin:0}.T h2{font-size:1.6em;line-height:1.35;margin:0}.T h3{font-size:1.25em;line-height:1.45;margin:0}
.T p,.T div{margin:0}.T ul,.T ol{margin:0;padding-left:28px}
.T ul.todo{list-style:none;padding-left:34px}.T ul.todo li{position:relative}
.T ul.todo li::before{content:"";position:absolute;left:-30px;top:7px;width:15px;height:15px;border:2px solid currentColor;border-radius:4px;opacity:.65}
.T ul.todo li.done{text-decoration:line-through;opacity:.55}
.T ul.todo li.done::before{background:#2563eb url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6L9 17l-5-5'/%3E%3C/svg%3E") center/11px no-repeat;border-color:#2563eb;opacity:1}
.T table{border-collapse:collapse;margin:6px 0;width:100%;table-layout:fixed}.T td,.T th{border:1px solid rgba(128,128,128,.55);padding:3px 8px;vertical-align:top;line-height:26px}.T th{font-weight:700;text-align:left;background:rgba(128,128,128,.12)}
.T img{max-width:100%;height:auto;vertical-align:bottom;border-radius:4px}
.T pre{white-space:pre-wrap;font-family:ui-monospace,Consolas,monospace;background:rgba(128,128,128,.14);border-radius:6px;padding:6px 10px;margin:4px 0}.T a{color:#2563eb}.T blockquote{margin:0;padding-left:14px;border-left:3px solid rgba(128,128,128,.5);opacity:.85}.T hr{border:0;border-top:1px solid rgba(128,128,128,.5);margin:12px 0}
.T .audio-chip{display:inline-block;padding:0 12px 0 10px;border-radius:999px;background:rgba(37,99,235,.12);color:#2563eb;font-size:.8em;line-height:26px;cursor:pointer;user-select:none;margin:2px 0}
`;
