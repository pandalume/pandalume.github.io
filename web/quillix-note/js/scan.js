/* Document scan (photo -> crop -> clean up) and printing. Globals: Scanner, Printer */
const Scanner = {
  async capture() { const f = (await UI.pickFile('image/*', false, 'environment'))[0]; if (f) this.edit(f); },
  async load(file) {
    const u = URL.createObjectURL(file);
    try { return await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; }); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  },
  /* auto-detect the paper: the bright region that differs from the darker background, then let the person drag the corners */
  guess(img) {
    const W = 160, H = Math.round(160 * img.naturalHeight / img.naturalWidth), c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) L[k] = 0.3 * d[k * 4] + 0.59 * d[k * 4 + 1] + 0.11 * d[k * 4 + 2];
    const sorted = Array.from(L).sort((a, b) => a - b), thr = (sorted[Math.floor(sorted.length * 0.25)] + sorted[Math.floor(sorted.length * 0.85)]) / 2;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0;
    for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) if (L[y * W + q] > thr) { n++; if (q < x0) x0 = q; if (q > x1) x1 = q; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (n < W * H * 0.15 || (x1 - x0) * (y1 - y0) > W * H * 0.97) return [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]];
    return [[x0 / W, y0 / H], [x1 / W, y0 / H], [x1 / W, y1 / H], [x0 / W, y1 / H]];
  },
  async edit(file) {
    const img = await this.load(file); let pts = this.guess(img), mode = 'enhance';
    const view = h('div.scan-view'), cv = h('canvas.scan-img'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'scan-poly');
    const maxW = Math.min(460, innerWidth - 64), k = Math.min(maxW / img.naturalWidth, (innerHeight * 0.48) / img.naturalHeight), VW = Math.round(img.naturalWidth * k), VH = Math.round(img.naturalHeight * k);
    cv.width = VW; cv.height = VH; cv.getContext('2d').drawImage(img, 0, 0, VW, VH); view.style.width = VW + 'px'; view.style.height = VH + 'px';
    svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`); const poly = document.createElementNS(svg.namespaceURI, 'polygon'); svg.appendChild(poly);
    const knobs = pts.map((_, i) => h('span.scan-knob', { 'data-i': i }));
    const draw = () => { poly.setAttribute('points', pts.map(([a, b]) => a * VW + ',' + b * VH).join(' ')); knobs.forEach((kb, i) => { kb.style.left = pts[i][0] * VW + 'px'; kb.style.top = pts[i][1] * VH + 'px'; }); };
    knobs.forEach((kb, i) => { kb.addEventListener('pointerdown', e => { kb.setPointerCapture(e.pointerId); e.preventDefault(); }); kb.addEventListener('pointermove', e => { if (!e.buttons) return; const r = view.getBoundingClientRect(); pts[i] = [Math.max(0, Math.min(1, (e.clientX - r.left) / VW)), Math.max(0, Math.min(1, (e.clientY - r.top) / VH))]; draw(); }); });
    view.append(cv, svg, ...knobs); draw();
    const seg = h('div.seg', [['original', 'Original'], ['enhance', 'Enhanced'], ['bw', 'Black & white']].map(([v, l]) => h('button' + (v === mode ? '.on' : ''), { onclick: e => { mode = v; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); } }, l)));
    const ok = await UI.modal('Scan document', [h('p.muted', 'Drag the corners to the edges of the page.'), view, h('div.lbl', 'Look'), seg], [{ label: 'Full photo', value: 'full' }, { label: 'Cancel', value: false }, { label: 'Insert', primary: true, value: true }]);
    if (!ok) return;
    if (ok === 'full') pts = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const out = this.warp(img, pts); this.clean(out, mode);
    const blob = await canvasBlob(out, 'image/jpeg', 0.9);
    await Editor.insertImage(new File([blob], 'scan-' + Date.now() + '.jpg', { type: 'image/jpeg' }));
    UI.toast('Scan added');
  },
  /* perspective-correct the quadrilateral into a flat page (inverse bilinear sampling is close enough for a phone photo) */
  warp(img, P) {
    const Wn = img.naturalWidth, Hn = img.naturalHeight, A = P.map(([a, b]) => [a * Wn, b * Hn]);
    const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    let w = Math.max(dist(A[0], A[1]), dist(A[3], A[2])), hh = Math.max(dist(A[0], A[3]), dist(A[1], A[2]));
    const s = Math.min(1, 2000 / Math.max(w, hh)); w = Math.round(w * s); hh = Math.round(hh * s);
    const src = document.createElement('canvas'); src.width = Wn; src.height = Hn; const sx = src.getContext('2d'); sx.drawImage(img, 0, 0); const sd = sx.getImageData(0, 0, Wn, Hn).data;
    const out = document.createElement('canvas'); out.width = w; out.height = hh; const ox = out.getContext('2d'), od = ox.createImageData(w, hh);
    for (let y = 0; y < hh; y++) { const v = y / (hh - 1 || 1); const lx = A[0][0] + (A[3][0] - A[0][0]) * v, ly = A[0][1] + (A[3][1] - A[0][1]) * v, rx = A[1][0] + (A[2][0] - A[1][0]) * v, ry = A[1][1] + (A[2][1] - A[1][1]) * v;
      for (let x = 0; x < w; x++) { const u = x / (w - 1 || 1), px = Math.min(Wn - 1, Math.max(0, Math.round(lx + (rx - lx) * u))), py = Math.min(Hn - 1, Math.max(0, Math.round(ly + (ry - ly) * u))), si = (py * Wn + px) * 4, di = (y * w + x) * 4;
        od.data[di] = sd[si]; od.data[di + 1] = sd[si + 1]; od.data[di + 2] = sd[si + 2]; od.data[di + 3] = 255; } }
    ox.putImageData(od, 0, 0); return out;
  },
  /* "Enhanced": even out shadows and stretch contrast so paper turns white; "Black & white": adaptive threshold */
  clean(c, mode) {
    if (mode === 'original') return;
    const x = c.getContext('2d'), W = c.width, H = c.height, im = x.getImageData(0, 0, W, H), d = im.data;
    const bs = Math.max(8, Math.round(Math.max(W, H) / 24)), gw = Math.ceil(W / bs), gh = Math.ceil(H / bs), bg = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { let m = 0; for (let y = gy * bs; y < Math.min(H, gy * bs + bs); y += 2) for (let q = gx * bs; q < Math.min(W, gx * bs + bs); q += 2) { const i = (y * W + q) * 4, l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; if (l > m) m = l; } bg[gy * gw + gx] = Math.max(60, m); }
    const at = (q, y) => { const fx = Math.min(gw - 1.001, Math.max(0, q / bs - 0.5)), fy = Math.min(gh - 1.001, Math.max(0, y / bs - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      return (bg[y0 * gw + x0] * (1 - tx) + bg[y0 * gw + x1] * tx) * (1 - ty) + (bg[y1 * gw + x0] * (1 - tx) + bg[y1 * gw + x1] * tx) * ty; };
    for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) { const i = (y * W + q) * 4, b = at(q, y) * 0.94;
      if (mode === 'bw') { const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2], v = l > b * 0.78 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; }
      else for (let ch = 0; ch < 3; ch++) { const v = d[i + ch] / b * 255; d[i + ch] = v > 245 ? 255 : Math.max(0, (v - 20) * 1.08); } }
    x.putImageData(im, 0, 0);
  },
};

const Printer = {
  native() { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); },
  async print(note, doc, key) {
    if (this.native()) { UI.toast('Android prints through a PDF: choose Print in the share sheet', 5000); return Exporter.run(note, doc, key, 'pdf'); }
    UI.toast('Preparing pages…', 20000);
    const area = h('div#printArea');
    for (const p of doc.pages) { const c = await Render.pageCanvas(p, { scale: 2, key, textColor: doc.textColor, opts: doc.opts }); area.append(h('img', { src: c.toDataURL('image/png'), alt: '' })); }
    document.body.appendChild(area); UI.toast('', 1);
    await new Promise(r => setTimeout(r, 150));
    const done = () => { area.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done); window.print(); setTimeout(done, 60000);
  },
};
