/* Note covers: themed designs, plain colour + pattern, or your own photo (pan / zoom / rotate / brightness / contrast /
   saturation inside a fixed cover frame), with an editable label placed top, middle or bottom on a card, a colour or
   nothing at all. Global: Covers */
const Covers = {
  W: 240, H: 272,
  patterns: [['none', 'Plain'], ['dots', 'Dots'], ['stripes', 'Stripes'], ['waves', 'Waves'], ['grid', 'Grid'], ['rings', 'Rings']],
  colors: ['#2563eb', '#0ea5e9', '#14b8a6', '#16a34a', '#eab308', '#f97316', '#e11d48', '#7c3aed', '#334155', '#78716c'],
  THEMES: {
    aurora: { name: 'Aurora', g: ['#1b1036', '#3b1d6e', '#0f4c5c'], fx: 'aurora' },
    midnight: { name: 'Midnight', g: ['#0b1026', '#1e1b4b', '#312e81'], fx: 'stars' },
    sunset: { name: 'Sunset', g: ['#fb923c', '#f43f5e', '#7c3aed'], fx: 'sun' },
    ocean: { name: 'Ocean', g: ['#38bdf8', '#0369a1', '#0c2d5a'], fx: 'waves' },
    forest: { name: 'Forest', g: ['#3f6212', '#14532d', '#052e16'], fx: 'pines' },
    blush: { name: 'Blush', g: ['#fde2e4', '#fbcfe8', '#f9a8d4'], fx: 'dots', ink: 'dark' },
    mint: { name: 'Mint', g: ['#d1fae5', '#a7f3d0', '#5eead4'], fx: 'stripes', ink: 'dark' },
    lemon: { name: 'Lemon', g: ['#fef9c3', '#fde047', '#facc15'], fx: 'rings', ink: 'dark' },
    lavender: { name: 'Lavender', g: ['#ede9fe', '#c4b5fd', '#8b5cf6'], fx: 'waves' },
    kraft: { name: 'Kraft', g: ['#d6b48a', '#c8a27a', '#b88d61'], fx: 'kraft', ink: 'dark' },
    leather: { name: 'Leather', g: ['#5b3a29', '#3f2a1e', '#2a1b13'], fx: 'leather' },
    graphite: { name: 'Graphite', g: ['#374151', '#1f2937', '#111827'], fx: 'grid' },
  },
  _m: new Map(),

  /* ---------- normalising (older covers were just {bg, pattern}) ---------- */
  norm(c) {
    c = Object.assign({}, c || {});
    if (!c.kind) c.kind = c.theme ? 'theme' : c.img ? 'photo' : 'color';
    if (!c.bg) c.bg = this.colors[0]; if (!c.pattern) c.pattern = 'dots';
    c.label = Object.assign({ show: true, text: '', pos: 'middle', bg: 'card', bgColor: '#ffffff', color: '' }, c.label || {});
    return c;
  },

  /* ---------- background art ---------- */
  pattern(ctx, w, h, p, light) {
    const u = w / 240; ctx.save(); ctx.strokeStyle = light ? 'rgba(255,255,255,.32)' : 'rgba(30,30,40,.16)'; ctx.fillStyle = light ? 'rgba(255,255,255,.26)' : 'rgba(30,30,40,.13)'; ctx.lineWidth = 2.5 * u;
    if (p === 'dots') for (let y = 14 * u; y < h; y += 24 * u) for (let x = 14 * u; x < w; x += 24 * u) { ctx.beginPath(); ctx.arc(x, y, 3.2 * u, 0, 7); ctx.fill(); }
    else if (p === 'stripes') for (let x = -h; x < w; x += 22 * u) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke(); }
    else if (p === 'waves') for (let y = 20 * u; y < h; y += 26 * u) { ctx.beginPath(); for (let x = 0; x <= w; x += 4) ctx.lineTo(x, y + Math.sin(x / (18 * u)) * 7 * u); ctx.stroke(); }
    else if (p === 'grid') { ctx.lineWidth = 1.2 * u; for (let x = 0; x < w; x += 20 * u) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); } for (let y = 0; y < h; y += 20 * u) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); } }
    else if (p === 'rings') for (let r = 30 * u; r < w * 1.6; r += 30 * u) { ctx.beginPath(); ctx.arc(w, h, r, 0, 7); ctx.stroke(); }
    ctx.restore();
  },
  theme(ctx, w, h, t) {
    const T = this.THEMES[t] || this.THEMES.aurora, u = w / 240, g = ctx.createLinearGradient(0, 0, w * 0.6, h);
    T.g.forEach((c, i) => g.addColorStop(i / (T.g.length - 1), c)); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.save();
    const rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(7);
    switch (T.fx) {
      case 'aurora': ['rgba(126,243,255,.35)', 'rgba(155,140,255,.35)', 'rgba(255,134,216,.3)'].forEach((c, i) => { ctx.strokeStyle = c; ctx.lineWidth = 26 * u; ctx.beginPath(); for (let x = -20; x <= w + 20; x += 6) ctx.lineTo(x, h * (0.25 + i * 0.13) + Math.sin(x / (40 * u) + i) * 22 * u); ctx.stroke(); }); break;
      case 'stars': for (let i = 0; i < 70; i++) { ctx.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.6})`; ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, (0.6 + rnd() * 1.6) * u, 0, 7); ctx.fill(); } ctx.fillStyle = 'rgba(255,240,200,.9)'; ctx.beginPath(); ctx.arc(w * 0.76, h * 0.2, 20 * u, 0, 7); ctx.fill(); ctx.fillStyle = T.g[1]; ctx.beginPath(); ctx.arc(w * 0.8, h * 0.18, 17 * u, 0, 7); ctx.fill(); break;
      case 'sun': ctx.fillStyle = 'rgba(255,236,170,.85)'; ctx.beginPath(); ctx.arc(w / 2, h * 0.62, 56 * u, 0, 7); ctx.fill(); ctx.fillStyle = T.g[2]; for (let i = 0; i < 6; i++) ctx.fillRect(0, h * 0.62 + i * 10 * u, w, (2 + i) * u); ctx.fillStyle = 'rgba(40,10,60,.55)'; ctx.fillRect(0, h * 0.78, w, h); break;
      case 'waves': for (let i = 0; i < 7; i++) { ctx.fillStyle = `rgba(255,255,255,${0.06 + i * 0.025})`; ctx.beginPath(); ctx.moveTo(0, h); for (let x = 0; x <= w; x += 4) ctx.lineTo(x, h * (0.35 + i * 0.09) + Math.sin(x / (26 * u) + i * 1.3) * 9 * u); ctx.lineTo(w, h); ctx.fill(); } break;
      case 'pines': for (let i = 0; i < 14; i++) { const x = rnd() * w, b = h * (0.6 + rnd() * 0.45), s = (24 + rnd() * 40) * u; ctx.fillStyle = `rgba(${rnd() < .5 ? '10,40,20' : '30,70,30'},.75)`; ctx.beginPath(); ctx.moveTo(x, b - s * 2); ctx.lineTo(x + s * 0.6, b); ctx.lineTo(x - s * 0.6, b); ctx.fill(); } ctx.fillStyle = 'rgba(255,255,230,.18)'; ctx.beginPath(); ctx.arc(w * 0.25, h * 0.18, 26 * u, 0, 7); ctx.fill(); break;
      case 'kraft': for (let i = 0; i < 260; i++) { ctx.strokeStyle = `rgba(90,60,30,${0.05 + rnd() * 0.08})`; ctx.lineWidth = 0.8 * u; const x = rnd() * w, y = rnd() * h; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 18 * u, y + (rnd() - 0.5) * 4 * u); ctx.stroke(); } ctx.setLineDash([5 * u, 4 * u]); ctx.strokeStyle = 'rgba(90,60,30,.5)'; ctx.lineWidth = 1.5 * u; ctx.strokeRect(10 * u, 10 * u, w - 20 * u, h - 20 * u); break;
      case 'leather': for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`; ctx.fillRect(rnd() * w, rnd() * h, 2 * u, 2 * u); } ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(w * 0.82, 0, 14 * u, h); ctx.setLineDash([6 * u, 4 * u]); ctx.strokeStyle = 'rgba(230,200,160,.55)'; ctx.lineWidth = 1.6 * u; ctx.strokeRect(9 * u, 9 * u, w - 18 * u, h - 18 * u); break;
      default: this.pattern(ctx, w, h, T.fx, T.ink !== 'dark');
    }
    ctx.restore();
  },
  /* background image (no label) as a data URL, cached */
  bgURL(c) {
    c = this.norm(c);
    if (c.kind === 'photo' && c.img) return c.img;
    const k = c.kind === 'theme' ? 't:' + c.theme : 'c:' + c.bg + c.pattern; if (this._m.has(k)) return this._m.get(k);
    const cv = document.createElement('canvas'); cv.width = this.W * 2; cv.height = this.H * 2; const x = cv.getContext('2d');
    if (c.kind === 'theme') this.theme(x, cv.width, cv.height, c.theme); else { x.fillStyle = c.bg; x.fillRect(0, 0, cv.width, cv.height); this.pattern(x, cv.width, cv.height, c.pattern, Templates.lum(c.bg) < 0.55); }
    const u = cv.toDataURL('image/jpeg', 0.85); this._m.set(k, u); return u;
  },
  inkFor(c) {
    const L = c.label; if (L.color) return L.color;
    if (L.bg === 'card') return '#1f2937';
    if (L.bg === 'color') return Templates.lum(L.bgColor) > 0.45 ? '#1f2937' : '#ffffff';
    return c.kind === 'theme' && (this.THEMES[c.theme] || {}).ink === 'dark' ? '#1f2937' : '#ffffff';
  },
  /* the cover as an element: picture + live label (so renaming the note updates the label) */
  el(n, cover) {
    const c = this.norm(cover || n.cover), L = c.label, box = h('div.coverbox', { style: { backgroundImage: `url("${this.bgURL(c)}")` } });
    if (L.show) {
      const text = (L.text || n.title || 'Untitled').slice(0, 80), lab = h('div.cv-label.cv-' + L.pos + '.cvb-' + L.bg, text);
      lab.style.color = this.inkFor(c); if (L.bg === 'color') lab.style.background = L.bgColor;
      box.append(lab);
    }
    return box;
  },
  url(n) { return this.bgURL(n.cover); },

  /* ---------- photo: bake the adjusted crop ---------- */
  async loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); },
  async fileToSrc(file) {
    const u = URL.createObjectURL(file);
    try { const img = await this.loadImg(u), k = Math.min(1, 1100 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.86); }
    finally { URL.revokeObjectURL(u); }
  },
  /* adj: s = zoom (1 = cover fits the frame), x/y = offset in frame widths, r = rotation (deg), b/ct/sat = filters (%) */
  paint(ctx, img, adj, W, H) {
    const rot = (adj.r || 0) % 360, side = rot % 180 !== 0, iw = side ? img.naturalHeight : img.naturalWidth, ih = side ? img.naturalWidth : img.naturalHeight;
    const base = Math.max(W / iw, H / ih), s = base * (adj.s || 1);
    ctx.save(); ctx.filter = `brightness(${adj.b || 100}%) contrast(${adj.ct || 100}%) saturate(${adj.sat == null ? 100 : adj.sat}%)`;
    ctx.translate(W / 2 + (adj.x || 0) * W, H / 2 + (adj.y || 0) * W); ctx.rotate(rot * Math.PI / 180); ctx.scale(s, s);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2); ctx.restore();
  },
  async bake(src, adj) {
    const img = await this.loadImg(src), c = document.createElement('canvas'); c.width = this.W * 2; c.height = this.H * 2;
    const x = c.getContext('2d'); x.fillStyle = '#111'; x.fillRect(0, 0, c.width, c.height); this.paint(x, img, adj, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.84);
  },

  /* ---------- dialog ---------- */
  async dialog(n, onDone) {
    const cv = this.norm(n.cover || { kind: 'theme', theme: 'aurora' }); if (!n.cover) cv.kind = 'theme', cv.theme = 'aurora';
    cv.adj = Object.assign({ s: 1, x: 0, y: 0, r: 0, b: 100, ct: 100, sat: 100 }, cv.adj || {});
    let photo = cv.src ? await this.loadImg(cv.src).catch(() => null) : null, tab = cv.kind;
    const prevWrap = h('div.cv-prevwrap'), body = h('div.cv-dlg');
    const FW = Math.min(innerHeight < 760 ? 140 : 170, innerWidth - 120), FH = Math.round(FW * this.H / this.W);
    /* live preview; drag the label up or down to move it */
    const preview = () => {
      prevWrap.textContent = '';
      const shown = Object.assign({}, cv); if (cv.kind === 'photo') shown.img = shown._live || shown.img;
      const el = this.el(n, shown); el.classList.add('cv-big'); el.style.width = FW + 'px'; el.style.height = FH + 'px';
      if (cv.kind === 'photo' && photo) { const c = h('canvas', { width: this.W * 2, height: this.H * 2, style: { position: 'absolute', inset: 0, width: '100%', height: '100%' } }); this.paint(c.getContext('2d'), photo, cv.adj, c.width, c.height); el.style.backgroundImage = 'none'; el.prepend(c); }
      const lab = el.querySelector('.cv-label');
      if (lab) {
        lab.style.cursor = 'ns-resize'; lab.style.touchAction = 'none'; lab.title = 'Drag up or down';
        lab.addEventListener('pointerdown', e => { lab.setPointerCapture(e.pointerId); e.preventDefault(); });
        lab.addEventListener('pointermove', e => { if (!e.buttons) return; const r = el.getBoundingClientRect(), f = (e.clientY - r.top) / r.height, p = f < 0.36 ? 'top' : f > 0.64 ? 'bottom' : 'middle'; if (p !== cv.label.pos) { cv.label.pos = p; preview(); labelUI(); } });
      }
      prevWrap.append(el);
    };
    /* ----- tabs ----- */
    const tabs = h('div.seg'), pane = h('div.cv-pane');
    const showTab = t => { tab = t; tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); drawPane(); };
    [['theme', 'Themes'], ['color', 'Colour'], ['photo', 'Photo']].forEach(([t, l]) => tabs.append(h('button', { 'data-t': t, onclick: () => showTab(t) }, l)));
    const drawPane = () => {
      pane.textContent = '';
      if (tab === 'theme') {
        const g = h('div.cv-themes');
        for (const [k, T] of Object.entries(this.THEMES)) g.append(h('button.cv-th' + (cv.kind === 'theme' && cv.theme === k ? '.on' : ''), { onclick: () => { cv.kind = 'theme'; cv.theme = k; preview(); drawPane(); } }, h('span', { style: { backgroundImage: `url("${this.bgURL({ kind: 'theme', theme: k })}")` } }), T.name));
        pane.append(g);
      } else if (tab === 'color') {
        const row = h('div.paper-row'); this.colors.forEach(c => row.append(h('button.paper' + (cv.kind === 'color' && cv.bg === c ? '.on' : ''), { 'aria-label': c, style: { background: c }, onclick: () => { cv.kind = 'color'; cv.bg = c; preview(); drawPane(); } })));
        row.append(h('button.paper.custom', { title: 'More colours', 'aria-label': 'More colours', onclick: async () => { const c = await ColorPicker.open({ title: 'Cover colour', value: cv.bg }); if (c) { cv.kind = 'color'; cv.bg = c; preview(); drawPane(); } } }));
        const pats = h('div.seg.cv-pats', this.patterns.map(([p, l]) => h('button' + (cv.kind === 'color' && cv.pattern === p ? '.on' : ''), { onclick: () => { cv.kind = 'color'; cv.pattern = p; preview(); drawPane(); } }, l)));
        pane.append(h('div.lbl', 'Colour'), row, h('div.lbl', 'Pattern'), pats);
      } else {
        const pick = async capture => {
          let f;
          f = (await UI.pickFile('image/*', false, capture ? 'environment' : null))[0];
          if (!f) return; try { cv.src = await this.fileToSrc(f); photo = await this.loadImg(cv.src); cv.kind = 'photo'; cv.adj = { s: 1, x: 0, y: 0, r: 0, b: 100, ct: 100, sat: 100 }; preview(); drawPane(); } catch (e) { UI.toast('That picture could not be opened'); }
        };
        pane.append(h('div.cv-photobtns', h('button.btn', { onclick: () => pick(false) }, 'Choose picture'), h('button.btn', { onclick: () => pick(true) }, 'Camera')));
        if (photo) { cv.kind = 'photo'; pane.append(this.adjuster(photo, cv.adj, () => preview())); preview(); }
        else pane.append(h('p.muted', 'Pick a picture, then drag, zoom and rotate it inside the frame. Only what is inside the outline shows on the cover.'));
      }
    };
    /* ----- label ----- */
    const labBox = h('div.cv-labbox');
    const labelUI = () => {
      const L = cv.label; labBox.textContent = '';
      const show = h('input', { type: 'checkbox', id: 'cvShow' }); show.checked = L.show; show.onchange = () => { L.show = show.checked; preview(); labelUI(); };
      const txt = h('input', { type: 'text', value: L.text, placeholder: (n.title || 'Untitled') + ' (note title)', maxlength: 80, 'aria-label': 'Label text', oninput: e => { L.text = e.target.value; preview(); } });
      const seg = (opts, cur, fn) => h('div.seg', opts.map(([v, l]) => h('button' + (cur === v ? '.on' : ''), { onclick: () => { fn(v); preview(); labelUI(); } }, l)));
      const bgClr = h('button.paper' + (L.bg === 'color' ? '.on' : '.custom'), { style: L.bg === 'color' ? { background: L.bgColor } : {}, title: 'Label background colour', 'aria-label': 'Label background colour', onclick: async () => { const c = await ColorPicker.open({ title: 'Label background', value: L.bgColor }); if (c) { L.bg = 'color'; L.bgColor = c; preview(); labelUI(); } } });
      const inkClr = h('button.paper' + (L.color ? '.on' : '.custom'), { style: L.color ? { background: L.color } : {}, title: 'Label text colour', 'aria-label': 'Label text colour', onclick: async () => { const c = await ColorPicker.open({ title: 'Label text colour', value: L.color || this.inkFor(cv) }); if (c) { L.color = c; preview(); labelUI(); } } });
      labBox.append(h('label.chk-row', { for: 'cvShow' }, show, ' Show label'));
      if (!L.show) return;
      labBox.append(txt, h('div.lbl', 'Position'), seg([['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], L.pos, v => { L.pos = v; }),
        h('div.lbl', 'Label background'), h('div.cv-row', seg([['card', 'White card'], ['none', 'Transparent'], ['color', 'Colour']], L.bg, v => { L.bg = v; }), bgClr),
        h('div.lbl', 'Label text'), h('div.cv-row', seg([['', 'Auto'], ['#ffffff', 'White'], ['#1f2937', 'Dark']], ['', '#ffffff', '#1f2937'].includes(L.color) ? L.color : 'x', v => { L.color = v; }), inkClr));
    };
    body.append(prevWrap, tabs, pane, h('div.lbl', 'Label'), labBox);
    showTab(tab); labelUI(); preview();
    const r = await UI.modal('Note cover', body, [{ label: 'Cancel', value: false }, { label: 'Remove cover', value: 'rm' }, { label: 'Apply', primary: true, value: true }]);
    if (r === 'rm') { delete n.cover; onDone(); return; }
    if (!r) return;
    if (cv.kind === 'photo') { if (!cv.src) return UI.toast('Choose a picture first'); cv.img = await this.bake(cv.src, cv.adj); } else { delete cv.img; delete cv.src; }
    delete cv._live; n.cover = cv; onDone();
  },
  /* the photo adjuster: fixed cover outline, image movable/zoomable under it, the part outside the outline is dimmed */
  adjuster(img, adj, onChange) {
    const SW = Math.min(300, innerWidth - 96), SH = Math.round(SW * 1.05), FW = Math.round(SW * 0.66), FH = Math.round(FW * this.H / this.W), fx = (SW - FW) / 2, fy = (SH - FH) / 2;
    const c = h('canvas.cv-stage', { width: SW * 2, height: SH * 2, style: { width: SW + 'px', height: SH + 'px' } }), x = c.getContext('2d');
    const draw = () => {
      x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#0b0b0d'; x.fillRect(0, 0, c.width, c.height);
      x.save(); x.scale(2, 2); x.translate(fx, fy); this.paint(x, img, adj, FW, FH); x.restore();
      x.fillStyle = 'rgba(8,8,10,.62)'; x.beginPath(); x.rect(0, 0, c.width, c.height); x.rect(fx * 2, fy * 2, FW * 2, FH * 2); x.fill('evenodd');
      x.strokeStyle = '#fff'; x.lineWidth = 3; x.strokeRect(fx * 2, fy * 2, FW * 2, FH * 2);
      x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 1; for (let i = 1; i < 3; i++) { x.beginPath(); x.moveTo((fx + FW * i / 3) * 2, fy * 2); x.lineTo((fx + FW * i / 3) * 2, (fy + FH) * 2); x.moveTo(fx * 2, (fy + FH * i / 3) * 2); x.lineTo((fx + FW) * 2, (fy + FH * i / 3) * 2); x.stroke(); }
    };
    const changed = () => { draw(); onChange(); zoom.value = Math.round(adj.s * 100); };
    const ptrs = new Map(); let last = null, pinch = null;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: adj.s }; } });
    c.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()]; adj.s = Math.max(1, Math.min(6, pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d)); changed(); return; }
      adj.x += (e.clientX - last[0]) / FW; adj.y += (e.clientY - last[1]) / FW; last = [e.clientX, e.clientY]; changed();
    });
    const up = e => { ptrs.delete(e.pointerId); pinch = null; if (ptrs.size === 1) last = [...ptrs.values()][0]; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => { e.preventDefault(); adj.s = Math.max(1, Math.min(6, adj.s * (e.deltaY < 0 ? 1.08 : 0.93))); changed(); }, { passive: false });
    const zoom = h('input', { type: 'range', min: 100, max: 600, value: Math.round(adj.s * 100), 'aria-label': 'Zoom', oninput: e => { adj.s = e.target.value / 100; draw(); onChange(); } });
    const slider = (label, key, min, max) => h('div.pp-row', h('span.pp-lbl', label), h('input.pp-size', { type: 'range', min, max, value: adj[key], 'data-k': key, 'aria-label': label, oninput: e => { adj[key] = +e.target.value; draw(); onChange(); } }));
    draw();
    const wrap = h('div.cv-adj');
    wrap.append(h('div.cv-stagewrap', c),
      h('div.pp-row', h('span.pp-lbl', 'Zoom'), zoom, h('button.tb.sm', { title: 'Rotate 90°', 'aria-label': 'Rotate 90 degrees', html: ico('rotate', 16), onclick: () => { adj.r = ((adj.r || 0) + 90) % 360; changed(); } }), h('button.tb.sm.txt-btn', { title: 'Reset', onclick: () => { Object.assign(adj, { s: 1, x: 0, y: 0, r: 0, b: 100, ct: 100, sat: 100 }); wrap.querySelectorAll('input[data-k]').forEach(i => { i.value = adj[i.dataset.k]; }); changed(); } }, 'Reset')),
      slider('Brightness', 'b', 40, 160), slider('Contrast', 'ct', 50, 160), slider('Colour', 'sat', 0, 200));
    return wrap;
  },
};
