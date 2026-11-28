/* Quillix Note ink engine: vector strokes, pens, eraser, lasso, shape snapping.
   Plain script. Globals: Geo, Shapes, InkTools, InkLayer. */

const Geo = {
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
  segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    if (!l2) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  },
  bbox(pts) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return [x0, y0, x1, y1];
  },
  pathLen(pts) { let l = 0; for (let i = 1; i < pts.length; i++) l += Geo.dist(pts[i - 1], pts[i]); return l; },
  inPoly(pt, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  },
  rdp(pts, eps) {
    if (pts.length < 3) return pts.slice();
    let dmax = 0, idx = 0;
    const a = pts[0], b = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) { const d = Geo.segDist(pts[i], a, b); if (d > dmax) { dmax = d; idx = i; } }
    if (dmax > eps) {
      const l = Geo.rdp(pts.slice(0, idx + 1), eps), r = Geo.rdp(pts.slice(idx), eps);
      return l.slice(0, -1).concat(r);
    }
    return [a, b];
  },
};

/* ---------------- ruler / straight edge ----------------
   host.ruler = { pageId, cx, cy, a (radians), L, T }. A stroke that starts within 24 px of either long edge is projected onto that edge. */
const Ruler = {
  edges(r) { const u = [Math.cos(r.a), Math.sin(r.a)], n = [-u[1], u[0]], hl = r.L / 2, ht = r.T / 2; return [-1, 1].map(sd => ({ p0: [r.cx - u[0] * hl + n[0] * ht * sd, r.cy - u[1] * hl + n[1] * ht * sd], p1: [r.cx + u[0] * hl + n[0] * ht * sd, r.cy + u[1] * hl + n[1] * ht * sd] })); },
  lineFor(host, page, pt) {
    const r = host.ruler; if (!r || r.pageId !== page.id) return null; let best = null, bd = 24;
    for (const e of this.edges(r)) { const d = Geo.segDist(pt, e.p0, e.p1); if (d < bd) { bd = d; best = e; } }
    return best;
  },
  proj(l, pt) {
    const dx = l.p1[0] - l.p0[0], dy = l.p1[1] - l.p0[1], t = Math.max(0, Math.min(1, ((pt[0] - l.p0[0]) * dx + (pt[1] - l.p0[1]) * dy) / (dx * dx + dy * dy)));
    return [l.p0[0] + dx * t, l.p0[1] + dy * t];
  },
};

/* ---------------- shape recognition (hold still at end of stroke) ---------------- */
const Shapes = {
  ellipse(cx, cy, ra, rb) { const out = []; for (let i = 0; i <= 72; i++) { const t = i / 72 * Math.PI * 2; out.push([cx + ra * Math.cos(t), cy + rb * Math.sin(t), 0.5]); } return out; },
  /* regular n-sided polygon around (cx, cy), first corner at angle a0 */
  regular(n, cx, cy, r, a0) { const P = []; for (let i = 0; i < n; i++) { const a = a0 + i * 2 * Math.PI / n; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return P; },
  angleAt(P, i) { const n = P.length, a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n]; let d = Math.abs(Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) * 180 / Math.PI; return d > 180 ? 360 - d : d; },
  /* Perfect mode for corner shapes: equal sides become regular, right angles become exact, near-square becomes square */
  perfect(P, bb) {
    const n = P.length, cx = P.reduce((s, p) => s + p[0], 0) / n, cy = P.reduce((s, p) => s + p[1], 0) / n;
    const sides = P.map((p, i) => Geo.dist(p, P[(i + 1) % n])), mean = sides.reduce((a, b) => a + b, 0) / n;
    const even = sides.every(l => Math.abs(l - mean) / mean < 0.2);
    // a corner straight up (or a flat side at the bottom) when the drawing is close to that
    const upright = (n, a0) => { const step = 2 * Math.PI / n, target = -Math.PI / 2, d = ((a0 - target) % step + step * 1.5) % step - step / 2; return Math.abs(d) < 14 * Math.PI / 180 ? a0 - d : a0; };
    if (n === 4) {
      const right = [0, 1, 2, 3].every(i => Math.abs(Shapes.angleAt(P, i) - 90) < 22);
      if (right) {
        // exact rectangle along the drawn direction (a square when the sides are nearly equal)
        let vx = 0, vy = 0; for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], t = Math.atan2(b[1] - a[1], b[0] - a[0]) * 4; vx += Math.cos(t); vy += Math.sin(t); }
        let th = Math.atan2(vy, vx) / 4; if (Math.abs(th) < 10 * Math.PI / 180) th = 0;
        const c = Math.cos(-th), s = Math.sin(-th), R = P.map(p => [(p[0] - cx) * c - (p[1] - cy) * s, (p[0] - cx) * s + (p[1] - cy) * c]);
        const b = Geo.bbox(R); let hw = (b[2] - b[0]) / 2, hh = (b[3] - b[1]) / 2;
        if (Math.abs(hw - hh) / Math.max(hw, hh) < 0.15) hw = hh = (hw + hh) / 2;
        const c2 = Math.cos(th), s2 = Math.sin(th), Q = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(q => [cx + q[0] * c2 - q[1] * s2, cy + q[0] * s2 + q[1] * c2]);
        return { type: hw === hh ? 'square' : 'rectangle', pts: Shapes.sample(Q, true) };
      }
      if (even) {   // rhombus: a diamond when it stands on a corner
        const w = (bb[2] - bb[0]) / 2, h = (bb[3] - bb[1]) / 2, m = Math.abs(w - h) / Math.max(w, h) < 0.15 ? (w + h) / 2 : 0;
        const hw = m || w, hh = m || h, X = (bb[0] + bb[2]) / 2, Y = (bb[1] + bb[3]) / 2;
        return { type: 'diamond', pts: Shapes.sample([[X, Y - hh], [X + hw, Y], [X, Y + hh], [X - hw, Y]], true) };
      }
      return null;
    }
    if (n === 3) {
      const ri = [0, 1, 2].find(i => Math.abs(Shapes.angleAt(P, i) - 90) < 12);
      if (ri != null) {   // right triangle: legs along the axes when drawn roughly that way
        const c = P[ri], a = P[(ri + 1) % 3], b = P[(ri + 2) % 3];
        const ax = Math.abs(a[0] - c[0]) > Math.abs(a[1] - c[1]), A = ax ? [a[0], c[1]] : [c[0], a[1]], B = ax ? [c[0], b[1]] : [b[0], c[1]];
        return { type: 'right triangle', pts: Shapes.sample([c, A, B], true) };
      }
    }
    if (!even) return null;
    const r = P.reduce((s, p) => s + Geo.dist(p, [cx, cy]), 0) / n, a0 = upright(n, Math.atan2(P[0][1] - cy, P[0][0] - cx));
    return { type: ['', '', '', 'triangle', 'square', 'pentagon', 'hexagon'][n], pts: Shapes.sample(Shapes.regular(n, cx, cy, r, a0), true) };
  },
  /* drawn by dragging from a to b (the shape tool). keep: equal width and height, lines at 15° steps */
  KINDS: ['line', 'arrow', 'rectangle', 'ellipse', 'triangle', 'rtriangle', 'diamond', 'pentagon', 'hexagon', 'star'],
  make(kind, a, b, keep) {
    let x0 = a[0], y0 = a[1], x1 = b[0], y1 = b[1];
    if (kind === 'line' || kind === 'arrow') {
      let L = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
      const step = 15 * Math.PI / 180, q = Math.round(ang / step) * step;
      if (keep || Math.abs(ang - q) < 3 * Math.PI / 180) ang = q;
      x1 = x0 + L * Math.cos(ang); y1 = y0 + L * Math.sin(ang);
      if (kind === 'line') return Shapes.sample([[x0, y0], [x1, y1]], false);
      const hl = Math.min(26, Math.max(8, L * 0.28)), w1 = ang + Math.PI - 0.45, w2 = ang + Math.PI + 0.45;
      return Shapes.sample([[x0, y0], [x1, y1], [x1 + hl * Math.cos(w1), y1 + hl * Math.sin(w1)]], false)
        .concat(Shapes.sample([[x1, y1], [x1 + hl * Math.cos(w2), y1 + hl * Math.sin(w2)]], false));
    }
    let w = x1 - x0, h = y1 - y0;
    const near = Math.abs(Math.abs(w) - Math.abs(h)) / Math.max(1, Math.abs(w), Math.abs(h)) < 0.08;
    if (keep || near) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    const L = Math.min(x0, x0 + w), T = Math.min(y0, y0 + h), R = Math.max(x0, x0 + w), B = Math.max(y0, y0 + h), X = (L + R) / 2, Y = (T + B) / 2, rx = (R - L) / 2, ry = (B - T) / 2;
    const fit = P => { const b = Geo.bbox(P), sx = 2 / (b[2] - b[0]), sy = 2 / (b[3] - b[1]); return P.map(p => [X + ((p[0] - b[0]) * sx - 1) * rx, Y + ((p[1] - b[1]) * sy - 1) * ry]); };   // a unit shape stretched to fill the dragged box
    if (kind === 'rectangle') return Shapes.sample([[L, T], [R, T], [R, B], [L, B]], true);
    if (kind === 'ellipse') return Shapes.ellipse(X, Y, rx, ry);
    if (kind === 'triangle') return Shapes.sample([[X, T], [R, B], [L, B]], true);
    if (kind === 'rtriangle') return Shapes.sample([[L, T], [L, B], [R, B]], true);
    if (kind === 'diamond') return Shapes.sample([[X, T], [R, Y], [X, B], [L, Y]], true);
    if (kind === 'pentagon' || kind === 'hexagon') { const n = kind === 'pentagon' ? 5 : 6; return Shapes.sample(fit(Shapes.regular(n, 0, 0, 1, -Math.PI / 2)), true); }
    if (kind === 'star') { const P = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1, t = -Math.PI / 2 + i * Math.PI / 5; P.push([r * Math.cos(t), r * Math.sin(t)]); } return Shapes.sample(fit(P), true); }
    return Shapes.sample([[x0, y0], [x1, y1]], false);
  },
  sample(poly, closed, step = 5) {
    const out = [];
    const n = poly.length;
    const lim = closed ? n : n - 1;
    for (let i = 0; i < lim; i++) {
      const a = poly[i], b = poly[(i + 1) % n], l = Geo.dist(a, b), k = Math.max(1, Math.round(l / step));
      for (let j = 0; j < k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k, 0.5]);
    }
    out.push([...(closed ? poly[0] : poly[n - 1]).slice(0, 2), 0.5]);
    return out;
  },
  /* perfect: exact geometry (squares, circles, equal sides, lines at 15° steps) instead of keeping the drawn proportions */
  recognize(pts, perfect) {
    if (pts.length < 8) return null;
    const len = Geo.pathLen(pts);
    if (len < 24) return null;
    const first = pts[0], last = pts[pts.length - 1];
    const chord = Geo.dist(first, last);
    const bb = Geo.bbox(pts), w = bb[2] - bb[0], h = bb[3] - bb[1], diag = Math.hypot(w, h);

    // straight line
    if (chord / len > 0.93) {
      let a = [first[0], first[1]], b = [last[0], last[1]];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, m = ((ang % 180) + 180) % 180;
      if (perfect) { const L = Geo.dist(a, b), q = Math.round(ang / 15) * 15 * Math.PI / 180; b = [a[0] + L * Math.cos(q), a[1] + L * Math.sin(q)]; }
      else if (m < 4 || m > 176) b[1] = a[1];            // snap horizontal
      else if (Math.abs(m - 90) < 4) b[0] = a[0];   // snap vertical
      return { type: 'line', pts: Shapes.sample([a, b], false) };
    }
    // closed shapes
    if (chord > 0.2 * len || w < 12 || h < 12) return null;
    const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2, ra = w / 2, rb = h / 2;
    let err = 0;
    for (const p of pts) err += Math.abs(Math.hypot((p[0] - cx) / ra, (p[1] - cy) / rb) - 1);
    err /= pts.length;
    const poly = Geo.rdp(pts.map(p => [p[0], p[1]]).concat([[first[0], first[1]]]), 0.06 * diag);
    poly.pop(); // drop closing duplicate
    let polyFits = false;
    if (poly.length >= 5 && poly.length <= 6) {   // a hexagon is nearly round: compare how well each fits
      let ep = 0; for (const q of pts) { let m = 1e9; for (let i = 0; i < poly.length; i++) m = Math.min(m, Geo.segDist(q, poly[i], poly[(i + 1) % poly.length])); ep += m; }
      polyFits = ep / pts.length < err * (ra + rb) / 2 * 0.6;
    }
    if (err < 0.09 && poly.length > 5 && !polyFits) {
      const round = Math.abs(w - h) / Math.max(w, h) < (perfect ? 0.25 : 0.12);
      if (perfect && round) return { type: 'circle', pts: Shapes.ellipse(cx, cy, (w + h) / 4, (w + h) / 4) };
      return { type: round ? 'circle' : 'ellipse', pts: Shapes.ellipse(cx, cy, ra, rb) };
    }
    if (perfect && poly.length >= 3 && poly.length <= 6) { const r = Shapes.perfect(poly, bb); if (r) return r; }
    if (poly.length === 3) return { type: 'triangle', pts: Shapes.sample(poly, true) };
    if (poly.length === 4) {
      let rightish = true;
      for (let i = 0; i < 4; i++) {
        const p0 = poly[(i + 3) % 4], p1 = poly[i], p2 = poly[(i + 1) % 4];
        const a1 = Math.atan2(p0[1] - p1[1], p0[0] - p1[0]), a2 = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
        let d = Math.abs(a1 - a2) * 180 / Math.PI; if (d > 180) d = 360 - d;
        if (Math.abs(d - 90) > 22) rightish = false;
      }
      let axis = true;
      for (let i = 0; i < 4; i++) {
        const a = poly[i], b = poly[(i + 1) % 4], m = ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) % 90 + 90) % 90;
        if (m > 10 && m < 80) axis = false;
      }
      if (rightish && axis) return { type: 'rectangle', pts: Shapes.sample([[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]], true) };
      return { type: rightish ? 'rectangle' : 'quad', pts: Shapes.sample(poly, true) };
    }
    if (poly.length === 5 || poly.length === 6) return { type: 'polygon', pts: Shapes.sample(poly, true) };
    return null;
  },
};

/* ---------------- pens ---------------- */
const InkTools = (() => {
  const PENS = {
    ballpoint:   { name: 'Ballpoint',    size: 2.4, alpha: 1,    min: 0.8,  press: 1,   taper: 0, cap: 'round' },
    fountain:    { name: 'Fountain pen', size: 4,   alpha: 1,    min: 0.25, press: 1.2, taper: 1, cap: 'round' },
    pencil:      { name: 'Pencil',       size: 3,   alpha: 0.75, min: 0.7,  press: 1,   taper: 0, cap: 'round', soft: true },
    marker:      { name: 'Marker',       size: 8,   alpha: 0.92, min: 1,    press: 1,   taper: 0, cap: 'round', fixed: true },
    brush:       { name: 'Brush',        size: 10,  alpha: 1,    min: 0.15, press: 1.6, taper: 1, cap: 'round' },
    calligraphy: { name: 'Calligraphy',  size: 7,   alpha: 1,    nib: true, angle: -Math.PI / 4 },
    highlighter: { name: 'Highlighter',  size: 16,  alpha: 0.38, min: 1,    press: 1,   taper: 0, cap: 'butt', fixed: true },
  };
  const isPen = id => !!PENS[id];

  const widthAt = (def, base, p, i, n) => {
    let w = def.fixed ? base : base * (def.min + (1 - def.min) * Math.pow(Math.max(0.05, p), def.press));
    if (def.taper) { const f = Math.min(1, (i + 1) / 5, (n - i) / 7); w *= 0.3 + 0.7 * f; }
    return Math.max(0.5, w);
  };
  const quadThrough = (ctx, a) => {
    for (let i = 1; i < a.length - 1; i++) ctx.quadraticCurveTo(a[i][0], a[i][1], (a[i][0] + a[i + 1][0]) / 2, (a[i][1] + a[i + 1][1]) / 2);
    ctx.lineTo(a[a.length - 1][0], a[a.length - 1][1]);
  };

  function drawStroke(ctx, s, alphaMul = 1) {
    const def = PENS[s.tool] || PENS.ballpoint, P = s.pts, n = P.length;
    if (!n) return;
    ctx.save();
    ctx.fillStyle = s.color; ctx.strokeStyle = s.color;
    const sa = s.a == null ? 1 : s.a; ctx.globalAlpha = def.alpha * alphaMul * sa;
    if (n === 1 || (n === 2 && P[0][0] === P[1][0] && P[0][1] === P[1][1])) {
      ctx.beginPath(); ctx.arc(P[0][0], P[0][1], widthAt(def, s.w, P[0][2], 3, 9) / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return;
    }
    if (def.nib) {
      const dx = Math.cos(def.angle), dy = Math.sin(def.angle);
      for (let i = 0; i < n - 1; i++) {
        const hw = s.w * (0.5 + 0.5 * P[i][2]) / 2, hw2 = s.w * (0.5 + 0.5 * P[i + 1][2]) / 2;
        ctx.beginPath();
        ctx.moveTo(P[i][0] + dx * hw, P[i][1] + dy * hw); ctx.lineTo(P[i + 1][0] + dx * hw2, P[i + 1][1] + dy * hw2);
        ctx.lineTo(P[i + 1][0] - dx * hw2, P[i + 1][1] - dy * hw2); ctx.lineTo(P[i][0] - dx * hw, P[i][1] - dy * hw);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore(); return;
    }
    // ribbon polygon with smoothed edges
    const L = [], R = [], hws = [];
    for (let i = 0; i < n; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const hw = widthAt(def, s.w, P[i][2], i, n) / 2; hws.push(hw);
      L.push([P[i][0] - ty * hw, P[i][1] + tx * hw]); R.push([P[i][0] + ty * hw, P[i][1] - tx * hw]);
    }
    const build = (ox, oy) => {
      ctx.beginPath();
      ctx.moveTo(L[0][0] + ox, L[0][1] + oy);
      quadThrough(ctx, L.map(q => [q[0] + ox, q[1] + oy]));
      const e = P[n - 1], ea = Math.atan2(L[n - 1][1] - e[1], L[n - 1][0] - e[0]);
      if (def.cap === 'round') ctx.arc(e[0] + ox, e[1] + oy, hws[n - 1], ea, ea - Math.PI, true);
      else ctx.lineTo(R[n - 1][0] + ox, R[n - 1][1] + oy);
      const Rr = R.slice().reverse().map(q => [q[0] + ox, q[1] + oy]);
      quadThrough(ctx, Rr);
      const st = P[0], sa = Math.atan2(R[0][1] - st[1], R[0][0] - st[0]);
      if (def.cap === 'round') ctx.arc(st[0] + ox, st[1] + oy, hws[0], sa, sa - Math.PI, true);
      ctx.closePath(); ctx.fill();
    };
    build(0, 0);
    if (def.soft) { ctx.globalAlpha = 0.22 * alphaMul * sa; build(0.45, 0.35); }
    ctx.restore();
  }

  /* bounding box of a stroke (cached on the object; keys starting with _ are never saved) */
  function bbox(s) {
    if (!s._bb) { const b = Geo.bbox(s.pts), m = (PENS[s.tool] ? s.w : 2) + 1; s._bb = [b[0] - m, b[1] - m, b[2] + m, b[3] + m]; }
    return s._bb;
  }
  const strip = (k, v) => (k[0] === '_' ? undefined : v);
  const cloneStroke = s => JSON.parse(JSON.stringify(s, strip));
  const newId = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

  return { PENS, isPen, drawStroke, bbox, strip, cloneStroke, newId };
})();

/* ---------------- per-page ink layer ---------------- */
class InkLayer {
  /* host contract: PAGE_W, tool{id,color,size,eraserMode,eraserSize,shapeAssist}, penOnly, zoom, pinching,
     recTime() -> ms|null, syncLimit -> ms|null, pushCmd(cmd), changed(page), touchedByPen(), lastPenAt */
  constructor(page, host) {
    this.page = page; this.host = host; this.W = page.w || host.PAGE_W; this.H = page.h;
    this.enabled = false; this.cur = null; this.sel = new Set(); this.session = null; this.lassoPts = null; this.raf = 0;
    this.el = document.createElement('div'); this.el.className = 'ink-wrap';
    this.cv = document.createElement('canvas'); this.cv.className = 'ink-base';
    this.live = document.createElement('canvas'); this.live.className = 'ink-live';
    this.ring = document.createElement('div'); this.ring.className = 'eraser-ring';
    this.selEl = null;
    this.el.append(this.cv, this.live, this.ring);
    this.cx = this.cv.getContext('2d'); this.lx = this.live.getContext('2d');
    this.bind();
    this.setSize(page.h);
  }

  get scale() { return canvasScale(Math.min(3, (window.devicePixelRatio || 1) * Math.max(1, this.host.zoom || 1)), this.W || 600, this.H || 848); }

  setSize(h) {
    this.H = h; const s = this.scale;
    for (const c of [this.cv, this.live]) { c.style.width = this.W + 'px'; c.style.height = h + 'px'; }
    this.cv.width = Math.round(this.W * s); this.cv.height = Math.round(h * s);
    this.sizeLive();
    this.render();
  }
  /* the layer for strokes being drawn only needs its full size while drawing is on; in typing it stays tiny, which keeps
     long notes within what a phone can hold */
  sizeLive() {
    const s = this.scale, w = this.enabled ? Math.round(this.W * s) : 1, h = this.enabled ? Math.round(this.H * s) : 1;
    if (this.live.width !== w || this.live.height !== h) { this.live.width = w; this.live.height = h; }
  }
  enable(on) { this.enabled = on; this.sizeLive(); this.el.classList.toggle('active', on); if (!on) { this.clearSelection(); this.ring.style.display = 'none'; } }

  render(skip) {
    const ctx = this.cx, s = this.scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    const lim = this.host.syncLimit;
    for (const st of this.page.strokes) {
      if (skip && skip.has(st.id)) continue;
      InkTools.drawStroke(ctx, st, (lim != null && st.rt != null && st.rt > lim && (!st.rr || st.rr === this.host.syncRec)) ? 0.12 : 1);
    }
  }
  clearLive() { this.lx.setTransform(1, 0, 0, 1, 0, 0); this.lx.clearRect(0, 0, this.live.width, this.live.height); this.lx.setTransform(this.scale, 0, 0, this.scale, 0, 0); }

  toPage(e) {
    const r = this.cv.getBoundingClientRect();
    return [(e.clientX - r.left) * (this.W / r.width), (e.clientY - r.top) * (this.H / r.height)];
  }

  /* ---------- pointer handling ---------- */
  bind() {
    const cv = this.cv;
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    cv.addEventListener('pointerup', e => this.up(e));
    cv.addEventListener('pointercancel', e => this.up(e, true));
    cv.addEventListener('pointerleave', () => { this.ring.style.display = 'none'; });
    cv.addEventListener('contextmenu', e => e.preventDefault());
  }

  toolFor(e) {
    const t = this.host.tool.id;
    if (e.pointerType === 'pen') {
      if (e.buttons & 32) return 'eraser';   // eraser end of the pen
      if (e.buttons & 2) return 'lasso';     // barrel button
    }
    return t;
  }

  down(e) {
    if (e.pointerType === 'pen') this.host.lastPenAt = Date.now();
    if (!this.enabled) return;
    if (e.pointerType === 'touch') {
      if (this.host.penOnly || this.host.pinching) return;                       // host pans / pinches instead
      if (Date.now() - (this.host.lastPenAt || 0) < 900 || Math.max(e.width, e.height) > 36) return; // palm rejection
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (this.host.seekMode) { this.host.seekAt(this.page, this.toPage(e)); return; }  // jump recording to tapped writing
    this.cv.setPointerCapture(e.pointerId);
    this.pid = e.pointerId;
    const tool = this.toolFor(e); let pt = this.toPage(e);
    this.rl = InkTools.isPen(tool) ? Ruler.lineFor(this.host, this.page, pt) : null; if (this.rl) pt = Ruler.proj(this.rl, pt);
    this.activeTool = tool;
    if (tool !== 'lasso') this.clearSelection();
    if (tool === 'eraser') {
      this.session = { steps: [] };
      this.eraseAt(pt);
    } else if (tool === 'lasso') {
      this.clearSelection();
      this.lassoPts = [pt];
    } else {
      const def = InkTools.PENS[tool] || InkTools.PENS.ballpoint, rt = this.host.recTime();
      this.cur = { id: InkTools.newId(), tool, color: this.host.tool.color, w: this.host.tool.size, ...(this.host.tool.alpha != null && this.host.tool.alpha < 1 ? { a: this.host.tool.alpha } : {}), pts: [[pt[0], pt[1], this.pressure(e, null)]] };
      if (rt != null) { this.cur.rt = Math.round(rt); const rid = this.host.recId && this.host.recId(); if (rid) this.cur.rr = rid; }
      this.last = { x: pt[0], y: pt[1], t: performance.now(), p: this.cur.pts[0][2] }; this.holdAt = null;
      // shape tool (Shapes card): the stroke is a perfect shape stretched from where the pen went down to where it is now
      this.shapeKind = (e.pointerType !== 'pen' || !(e.buttons & 2)) && this.host.shapeDraw || null;
      if (this.shapeKind) { this.rl = null; this.shape0 = [pt[0], pt[1]]; this.shapeEnd = null; this.cur.shape = this.shapeKind; this.cur.pts = [[pt[0], pt[1], 0.5], [pt[0], pt[1], 0.5]]; }
      this.snapped = false;
      this.schedule();
    }
  }

  pressure(e, prev) {
    if (e.pointerType === 'pen' && e.pressure > 0) return Math.round(e.pressure * 100) / 100;
    // mouse / finger: simulate pressure from speed so pens still feel alive
    if (!prev) return 0.55;
    const sp = prev.speed || 0;
    const target = Math.max(0.25, Math.min(0.9, 0.95 - sp * 0.35));
    return Math.round((prev.p * 0.75 + target * 0.25) * 100) / 100;
  }

  move(e) {
    if (e.pointerType === 'pen' && (e.buttons || e.pressure > 0)) this.host.lastPenAt = Date.now();   // touching, not hovering
    if (!this.enabled) return;
    const tool = this.host.tool.id;
    if ((tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32))) && e.pointerType !== 'touch') {
      const pt = this.toPage(e), sz = this.host.tool.eraserSize;
      this.ring.style.cssText = `display:block;width:${sz}px;height:${sz}px;left:${pt[0] - sz / 2}px;top:${pt[1] - sz / 2}px`;
    } else this.ring.style.display = 'none';
    if (e.pointerId !== this.pid) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) {
      let pt = this.toPage(ev); if (this.rl) pt = Ruler.proj(this.rl, pt);
      if (this.session) { this.eraseAt(pt); continue; }
      if (this.lassoPts) { this.lassoPts.push(pt); this.schedule(); continue; }
      if (this.shapeKind && this.cur) { this.shapeEnd = pt; this.cur.pts = Shapes.make(this.shapeKind, this.shape0, pt, this.host.shapeKeep); continue; }
      if (!this.cur || this.snapped) continue;
      const lp = this.cur.pts[this.cur.pts.length - 1];
      const smooth = this.rl ? 1 : (ev.pointerType === 'pen' ? 0.8 : 0.5);
      const x = lp[0] + (pt[0] - lp[0]) * smooth, y = lp[1] + (pt[1] - lp[1]) * smooth;
      const d = Math.hypot(x - lp[0], y - lp[1]);
      if (d < 0.7) continue;
      const now = performance.now(), dt = Math.max(1, now - this.last.t), speed = d / dt;
      const p = this.pressure(ev, { p: this.last.p, speed });
      this.last = { x, y, t: now, p };
      this.cur.pts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, p]);
    }
    if (this.cur && this.shapeKind) this.schedule();
    else if (this.cur && !this.snapped) {
      this.schedule();
      // hold still at the end of a stroke to turn it into a clean shape. The S Pen keeps reporting tiny movements and
      // pressure changes while held, so only a real move (a few pixels on screen) restarts the wait.
      const lp = this.cur.pts[this.cur.pts.length - 1], a = this.holdAt, z = this.host.zoom || 1;
      if (!a || Math.hypot(lp[0] - a[0], lp[1] - a[1]) * z > 4) {
        this.holdAt = [lp[0], lp[1]]; clearTimeout(this.holdT);
        if (this.host.tool.shapeAssist !== false && this.cur.tool !== 'calligraphy' && !this.rl) this.holdT = setTimeout(() => this.snap(), 600);
      }
    }
  }

  snap() {
    if (!this.cur || this.snapped) return;
    const r = Shapes.recognize(this.cur.pts, this.host.tool.snapMode === 'perfect');
    if (r) { this.cur.pts = r.pts; this.cur.shape = r.type; this.snapped = true; this.schedule(); if (navigator.vibrate) navigator.vibrate(12); }
  }

  schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.drawLive(); }); }
  drawLive() {
    this.clearLive();
    if (this.cur) InkTools.drawStroke(this.lx, this.cur);
    if (this.lassoPts && this.lassoPts.length > 1) {
      const c = this.lx; c.save(); c.setLineDash([6, 5]); c.lineWidth = 1.5; c.strokeStyle = '#2563eb'; c.fillStyle = 'rgba(37,99,235,.08)';
      c.beginPath(); c.moveTo(...this.lassoPts[0]); for (const p of this.lassoPts) c.lineTo(p[0], p[1]); c.closePath(); c.fill(); c.stroke(); c.restore();
    }
  }

  up(e, cancelled) {
    if (e.pointerId !== this.pid) return;
    this.pid = null; clearTimeout(this.holdT);
    try { this.cv.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (this.session) {
      const steps = this.session.steps; this.session = null;
      if (steps.length) { this.host.pushCmd({ page: this.page.id, steps }); this.host.changed(this.page); }
      return;
    }
    if (this.lassoPts) {
      const poly = this.lassoPts; this.lassoPts = null; this.clearLive();
      if (cancelled) return;
      const tap = poly.every(q => Math.hypot(q[0] - poly[0][0], q[1] - poly[0][1]) < 8);
      if (tap && this.host.inkClip && this.host.inkClip.length) { this.offerPaste(poly[0]); return; }
      this.selectInPoly(poly);
      return;
    }
    if (this.cur) {
      const s = this.cur, kind = this.shapeKind; this.cur = null; this.shapeKind = null; this.clearLive();
      if (cancelled) return;
      if (kind && Geo.dist(this.shape0, this.shapeEnd || this.shape0) < 4) return;   // a tap with the shape tool draws nothing
      if (s.pts.length === 1) s.pts.push([s.pts[0][0], s.pts[0][1], s.pts[0][2]]);
      this.page.strokes.push(s);
      InkTools.drawStroke(this.cx, s, 1);
      this.host.pushCmd({ page: this.page.id, steps: [{ rm: [], add: [{ s, i: this.page.strokes.length - 1 }] }] });
      this.host.changed(this.page);
    }
  }
  /* abort any stroke in progress (used when a second finger lands) */
  cancel() { this.cur = null; this.shapeKind = null; this.lassoPts = null; this.session = null; this.pid = null; clearTimeout(this.holdT); this.clearLive(); }

  /* ---------- eraser ---------- */
  eraseAt(pt) {
    const r = this.host.tool.eraserSize / 2, area = this.host.tool.eraserMode === 'area', S = this.page.strokes;
    let changed = false;
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i], b = InkTools.bbox(s);
      if (pt[0] < b[0] - r || pt[0] > b[2] + r || pt[1] < b[1] - r || pt[1] > b[3] + r) continue;
      const rad = r + (s.w || 2) / 2;
      let hit = false;
      for (let k = 0; k < s.pts.length; k++) {
        const d = k ? Geo.segDist(pt, s.pts[k - 1], s.pts[k]) : Geo.dist(pt, s.pts[0]);
        if (d <= rad) { hit = true; break; }
      }
      if (!hit) continue;
      changed = true;
      if (!area) {
        S.splice(i, 1);
        this.session.steps.push({ rm: [{ s, i }], add: [] });
      } else {
        // split into runs of points that survive the eraser
        const runs = []; let run = [];
        for (let k = 0; k < s.pts.length; k++) {
          const p = s.pts[k];
          let inside = Geo.dist(pt, p) <= rad;
          if (!inside && k) inside = Geo.segDist(pt, s.pts[k - 1], p) <= r * 0.35 && false; // endpoints only; dense points make this unnecessary
          if (inside) { if (run.length) runs.push(run); run = []; } else run.push(p);
        }
        if (run.length) runs.push(run);
        const pieces = runs.filter(r2 => r2.length >= 2).map(r2 => Object.assign(InkTools.cloneStroke(s), { id: InkTools.newId(), pts: r2.map(q => q.slice()) }));
        S.splice(i, 1, ...pieces);
        this.session.steps.push({ rm: [{ s, i }], add: pieces.map((p, k) => ({ s: p, i: i + k })) });
      }
    }
    if (changed) this.render();
  }

  /* ---------- commands (undo/redo) ---------- */
  applyCmd(cmd, undo) {
    const S = this.page.strokes;
    const removeById = id => { const j = S.findIndex(x => x.id === id); if (j >= 0) S.splice(j, 1); };
    const insert = list => list.slice().sort((a, b) => a.i - b.i).forEach(o => S.splice(Math.min(o.i, S.length), 0, o.s));
    if (cmd.kind === 'xform') {
      for (const it of cmd.items) { const st = S.find(x => x.id === it.id); if (st) { Object.assign(st, JSON.parse(JSON.stringify(undo ? it.before : it.after))); delete st._bb; } }
    } else if (!undo) {
      for (const step of cmd.steps) { step.rm.forEach(o => removeById(o.s.id)); insert(step.add); }
    } else {
      for (const step of cmd.steps.slice().reverse()) { step.add.forEach(o => removeById(o.s.id)); insert(step.rm); }
    }
    this.clearSelection();
    this.render();
    this.host.changed(this.page);
  }

  /* ---------- lasso selection ---------- */
  selectInPoly(poly) {
    if (poly.length < 3) return;
    const picked = [];
    for (const s of this.page.strokes) {
      const step = Math.max(1, Math.floor(s.pts.length / 24)); let inside = 0, tot = 0;
      for (let i = 0; i < s.pts.length; i += step) { tot++; if (Geo.inPoly(s.pts[i], poly)) inside++; }
      if (tot && inside / tot >= 0.5) picked.push(s.id);
    }
    this.sel = new Set(picked);
    this.showSelection();
  }
  selectAll() { this.sel = new Set(this.page.strokes.map(s => s.id)); this.showSelection(); }
  hasSelection() { return this.sel.size > 0; }
  selected() { return this.page.strokes.filter(s => this.sel.has(s.id)); }
  clearSelection() { this.sel = new Set(); if (this.selEl) { this.selEl.remove(); this.selEl = null; } this.closePaste(); }
  /* Samsung-style paste: after Copy or Cut, tap with the selection tool where the strokes should go (any page) */
  offerPaste(pt) {
    this.closePaste();
    const el = document.createElement('div'); el.className = 'ink-paste';
    el.style.cssText = `left:${pt[0]}px;top:${pt[1]}px`;
    el.innerHTML = '<button type="button">Paste</button>';
    el.addEventListener('pointerdown', ev => ev.stopPropagation());
    el.querySelector('button').addEventListener('click', () => { this.closePaste(); this.pasteAt(pt); });
    this.el.appendChild(el); this.pasteEl = el;
  }
  closePaste() { if (this.pasteEl) { this.pasteEl.remove(); this.pasteEl = null; } }
  /* the copied strokes land with their top-left corner at pt, kept inside the page */
  pasteAt(pt) {
    const clip = this.host.inkClip; if (!clip || !clip.length) return;
    let b = [1e9, 1e9, -1e9, -1e9];
    for (const st of clip) { const q = InkTools.bbox(st); b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])]; }
    const w = b[2] - b[0], h = b[3] - b[1];
    const x = Math.max(0, Math.min(this.W - w, pt[0])), y = Math.max(0, Math.min(this.H - h, pt[1]));
    this.pasteBy(x - b[0], y - b[1]);
  }

  selBox() {
    const L = this.selected(); if (!L.length) return null;
    let b = [1e9, 1e9, -1e9, -1e9];
    for (const s of L) { const q = InkTools.bbox(s); b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])]; }
    return b;
  }

  showSelection() {
    if (this.selEl) { this.selEl.remove(); this.selEl = null; }
    const b = this.selBox(); if (!b) return;
    const el = document.createElement('div'); el.className = 'ink-sel';
    el.style.cssText = `left:${b[0]}px;top:${b[1]}px;width:${b[2] - b[0]}px;height:${b[3] - b[1]}px`;
    el.innerHTML = '<div class="bar"><button data-a="text">To text</button><button data-a="cut">Cut</button><button data-a="copy">Copy</button><button data-a="dup">Duplicate</button><button data-a="color">Colour</button><button data-a="del" class="danger">Delete</button></div>' +
      ['nw', 'ne', 'sw', 'se'].map(h => `<i class="h ${h}" data-h="${h}"></i>`).join('');
    this.el.appendChild(el); this.selEl = el;
    el.addEventListener('pointerdown', ev => this.selDown(ev, ev.target.dataset.h || null));
    el.querySelector('.bar').addEventListener('pointerdown', ev => ev.stopPropagation());
    el.querySelector('.bar').addEventListener('click', ev => { const a = ev.target.dataset.a; if (a) this.selAction(a); });
    // a selection near the right edge would push its bar off the screen: slide the bar left to fit
    const bar = el.querySelector('.bar'), z = (this.host && this.host.zoom) || 1;
    requestAnimationFrame(() => { const r = bar.getBoundingClientRect(), over = r.right - (innerWidth - 8); if (over > 0) bar.style.left = (-Math.min(over, Math.max(0, r.left - 8)) / z) + 'px'; });
  }

  selAction(a) {
    if (a === 'text') { if (this.host.convertInk) this.host.convertInk(); }
    else if (a === 'del') this.deleteSel();
    else if (a === 'color') { const b = this.selEl && this.selEl.querySelector('[data-a=color]'); if (b) ColorPicker.popover(b, { title: 'Colour', value: (this.selected()[0] || {}).color, onPick: c => this.recolor(c) }); }
    else if (a === 'copy') { this.host.inkClip = this.selected().map(InkTools.cloneStroke); if (typeof UI !== 'undefined') UI.toast('Copied. Tap with the selection tool where it should go, then Paste.', 4500); }
    else if (a === 'cut') { this.host.inkClip = this.selected().map(InkTools.cloneStroke); this.deleteSel(); this.clearSelection(); if (typeof UI !== 'undefined') UI.toast('Cut. Tap with the selection tool where it should go, then Paste.', 4500); }
    else if (a === 'dup') { this.host.inkClip = this.selected().map(InkTools.cloneStroke); this.paste(24); }
  }

  deleteSel() {
    const L = this.selected(); if (!L.length) return;
    const steps = L.map(s => ({ rm: [{ s, i: this.page.strokes.indexOf(s) }], add: [] }));
    // remove from the end so recorded indices stay valid when replayed in order
    steps.sort((a, b) => b.rm[0].i - a.rm[0].i);
    const cmd = { page: this.page.id, steps };
    this.applyCmd(cmd, false); this.host.pushCmd(cmd);
  }

  paste(off = 24) { this.pasteBy(off, off); }
  pasteBy(dx, dy) {
    const clip = this.host.inkClip; if (!clip || !clip.length) return;
    const fresh = clip.map(InkTools.cloneStroke).map(s => { s.id = InkTools.newId(); s.pts = s.pts.map(p => [p[0] + dx, p[1] + dy, p[2]]); delete s.rt; delete s.rr; return s; });
    const steps = fresh.map(s => ({ rm: [], add: [{ s, i: this.page.strokes.length }] }));
    const cmd = { page: this.page.id, steps };
    this.applyCmd(cmd, false); this.host.pushCmd(cmd);
    this.sel = new Set(fresh.map(s => s.id)); this.showSelection();
  }

  recolor(color) {
    const items = this.selected().map(s => ({ id: s.id, before: { color: s.color }, after: { color } }));
    if (!items.length) return;
    const cmd = { page: this.page.id, kind: 'xform', items };
    const keep = new Set(this.sel);
    this.applyCmd(cmd, false); this.host.pushCmd(cmd);
    this.sel = keep; this.showSelection();
  }

  selDown(ev, handle) {
    if (ev.target.closest('.bar')) return;
    ev.preventDefault(); ev.stopPropagation();
    const el = this.selEl, L = this.selected(), b = this.selBox();
    el.setPointerCapture(ev.pointerId);
    const start = this.toPage(ev);
    const orig = L.map(s => ({ id: s.id, pts: s.pts.map(p => p.slice()), w: s.w }));
    const skip = new Set(this.sel);
    this.render(skip);
    const ax = handle && handle.includes('w') ? b[2] : b[0], ay = handle && handle.includes('n') ? b[3] : b[1];
    const bw = b[2] - b[0], bh = b[3] - b[1];
    const apply = pt => {
      let k = 1, dx = 0, dy = 0;
      if (!handle) { dx = pt[0] - start[0]; dy = pt[1] - start[1]; }
      else {
        const sx = (pt[0] - ax) / ((handle.includes('w') ? b[0] : b[2]) - ax || 1), sy = (pt[1] - ay) / ((handle.includes('n') ? b[1] : b[3]) - ay || 1);
        k = Math.max(0.1, Math.min(8, (sx + sy) / 2));
      }
      L.forEach((s, i) => {
        const o = orig[i];
        s.pts = o.pts.map(p => handle ? [ax + (p[0] - ax) * k, ay + (p[1] - ay) * k, p[2]] : [p[0] + dx, p[1] + dy, p[2]]);
        s.w = handle ? Math.max(0.6, o.w * k) : o.w; delete s._bb;
      });
      this.clearLive();
      for (const s of L) InkTools.drawStroke(this.lx, s);
      const nb = this.selBox();
      el.style.cssText = `left:${nb[0]}px;top:${nb[1]}px;width:${nb[2] - nb[0]}px;height:${nb[3] - nb[1]}px`;
    };
    const mv = e => { if (e.pointerId === ev.pointerId) apply(this.toPage(e)); };
    const end = e => {
      if (e.pointerId !== ev.pointerId) return;
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
      const items = L.map((s, i) => ({ id: s.id, before: { pts: orig[i].pts, w: orig[i].w }, after: { pts: s.pts.map(p => p.slice()), w: s.w } }));
      this.clearLive(); this.render();
      const moved = items.some(it => it.before.pts[0][0] !== it.after.pts[0][0] || it.before.pts[0][1] !== it.after.pts[0][1]);
      if (moved) { this.host.pushCmd({ page: this.page.id, kind: 'xform', items }); this.host.changed(this.page); }
      this.showSelection();
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }

  /* draw all strokes into an external context (export, thumbnails, OCR) */
  drawInto(ctx, scale = 1) {
    ctx.save(); ctx.scale(scale, scale);
    for (const s of this.page.strokes) InkTools.drawStroke(ctx, s);
    ctx.restore();
  }
}

if (typeof module !== 'undefined') module.exports = { Geo, Shapes, InkTools, InkLayer };
