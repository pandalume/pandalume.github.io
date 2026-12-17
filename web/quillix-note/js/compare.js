/* Compare (1.5.11): two notes, or a note and some pasted text, side by side or in one view, all worked out on the device
   (no AI). The texts are lined up paragraph by paragraph first, so long notes stay quick and a rewritten paragraph is
   matched with the one it replaced; inside matched paragraphs the words (or sentences) are compared. A paragraph that was
   moved somewhere else is shown as moved, not as removed and added. Global: Compare */
Object.assign(ICONS, {
  swap: 'M7 20V4 M3 8l4-4 4 4 M17 4v16 M21 16l-4 4-4-4',
  compare: 'M12 3v18 M4 6h5 M4 10h5 M4 14h5 M15 6h5 M15 10h5 M15 14h3',
});
const Compare = {
  /* ---------- text ---------- */
  WORD: /[\p{L}\p{N}\p{M}]+(?:['’.,:\/-][\p{L}\p{N}\p{M}]+)*|[^\s\p{L}\p{N}\p{M}]/gu,
  paras(text) { return String(text || '').replace(/\r/g, '').split(/\n+/).map(s => s.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(Boolean); },
  /* tokens with the spacing after each kept for showing the text as it was */
  tokens(p, o) {
    const out = []; let m; this.WORD.lastIndex = 0;
    while ((m = this.WORD.exec(p))) {
      const t = m[0], end = m.index + t.length, ws = /^\s*/.exec(p.slice(end))[0], punct = !/[\p{L}\p{N}]/u.test(t);
      let k = o.ignoreCase ? t.toLocaleLowerCase() : t;
      if (o.ignorePunct) k = punct ? '' : k.replace(/[^\p{L}\p{N}\p{M}]/gu, '');
      out.push({ t, ws, k, punct });
    }
    return out;
  },
  sentences(p) { return p.split(/(?<=[.!?…。！？])\s+(?=\S)/u).filter(Boolean); },
  key(s, o) { let k = s; if (o.ignoreCase) k = k.toLocaleLowerCase(); if (o.ignorePunct) k = k.replace(/[^\p{L}\p{N}\p{M}\s]/gu, ''); return k.replace(/\s+/g, ' ').trim(); },
  words(s) { return (String(s).match(/[\p{L}\p{N}]+/gu) || []).length; },

  /* ---------- Myers' difference: ops [['=', i, j, n] | ['-', i, n] | ['+', j, n]] over two key arrays. Gives up past
     `limit` edit steps (returns null), so a huge rewrite can never freeze the app; it is then shown as replaced. */
  myers(A, B, limit = 2500) {
    // the same start and end are taken off first: most edits touch a small part of a long text
    let p = 0, N0 = A.length, M0 = B.length;
    while (p < N0 && p < M0 && A[p] === B[p]) p++;
    let q = 0; while (q < N0 - p && q < M0 - p && A[N0 - 1 - q] === B[M0 - 1 - q]) q++;
    const a = A.slice(p, N0 - q), b = B.slice(p, M0 - q), N = a.length, M = b.length, ops = [];
    if (p) ops.push(['=', 0, 0, p]);
    if (N || M) {
      const max = Math.min(N + M, limit), off = max + 1, V = new Int32Array(2 * max + 3), trace = [];
      let found = -1;
      for (let d = 0; d <= max && found < 0; d++) {
        trace.push(V.slice(off - d - 1, off + d + 2));   // V as it was before step d, k from -d-1 to d+1
        for (let k = -d; k <= d; k += 2) {
          let x = (k === -d || (k !== d && V[off + k - 1] < V[off + k + 1])) ? V[off + k + 1] : V[off + k - 1] + 1, y = x - k;
          while (x < N && y < M && a[x] === b[y]) { x++; y++; }
          V[off + k] = x;
          if (x >= N && y >= M) { found = d; break; }
        }
      }
      if (found < 0) return null;
      const mid = []; let x = N, y = M;
      for (let d = found; d > 0; d--) {
        const v = trace[d], at = k => v[k + d + 1], k = x - y;
        const pk = (k === -d || (k !== d && at(k - 1) < at(k + 1))) ? k + 1 : k - 1, px = at(pk), py = px - pk;
        while (x > px && y > py) { mid.push(['=', p + x - 1, p + y - 1, 1]); x--; y--; }
        if (x === px) mid.push(['+', p + y - 1, 1]); else mid.push(['-', p + x - 1, 1]);
        x = px; y = py;
      }
      while (x > 0 && y > 0) { mid.push(['=', p + x - 1, p + y - 1, 1]); x--; y--; }
      ops.push(...mid.reverse());
    }
    if (q) ops.push(['=', N0 - q, M0 - q, q]);
    const out = [];   // runs of the same kind together
    for (const op of ops) {
      const l = out[out.length - 1];
      if (l && l[0] === op[0] && (op[0] !== '=' || (l[1] + l[3] === op[1] && l[2] + l[3] === op[2])) && (op[0] === '=' || l[1] + l[2] === op[1])) l[l.length - 1] += op[op.length - 1];
      else out.push(op.slice());
    }
    return out;
  },
  /* the whole of A replaced by the whole of B, when the texts are too different to line up */
  replaced(n, m) { return [n ? ['-', 0, n] : null, m ? ['+', 0, m] : null].filter(Boolean); },
  /* how alike two paragraphs are (shared words), 0..1 */
  alike(a, b, o) {
    const w = s => this.key(s, o).split(/[^\p{L}\p{N}]+/u).filter(Boolean), A = w(a), B = w(b); if (!A.length || !B.length) return 0;
    const m = new Map(); for (const x of A) m.set(x, (m.get(x) || 0) + 1);
    let same = 0; for (const x of B) { const c = m.get(x); if (c) { same++; m.set(x, c - 1); } }
    return 2 * same / (A.length + B.length);
  },

  /* ---------- the comparison ---------- */
  run(textA, textB, o) {
    const PA = this.paras(textA), PB = this.paras(textB), KA = PA.map(p => this.key(p, o)), KB = PB.map(p => this.key(p, o));
    const ops = this.myers(KA, KB) || this.replaced(PA.length, PB.length);
    const rows = [];   // {kind: same|pair|del|ins|movedFrom|movedTo, a, b, parts}
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (op[0] === '=') { for (let n = 0; n < op[3]; n++) rows.push({ kind: 'same', a: op[1] + n, b: op[2] + n }); continue; }
      // a removed run next to an added run: pair up the paragraphs that were rewritten, in order
      let dels = [], ins = [];
      while (i < ops.length && ops[i][0] !== '=') { const p = ops[i]; for (let n = 0; n < p[2]; n++) (p[0] === '-' ? dels : ins).push(p[1] + n); i++; }
      i--;
      rows.push(...this.pairUp(dels, ins, PA, PB, o));
    }
    // moves: a paragraph removed in one place and added unchanged somewhere else
    const delRows = rows.filter(r => r.kind === 'del'), insRows = rows.filter(r => r.kind === 'ins');
    for (const d of delRows) {
      const m = insRows.find(r => r.kind === 'ins' && KB[r.b] === KA[d.a] && KA[d.a].length > 0);
      if (m) { d.kind = 'movedFrom'; m.kind = 'movedTo'; d.to = m; m.from = d; }
    }
    // moved and also edited: a removed and an added paragraph far apart that are still mostly the same words
    for (const d of rows) {
      if (d.kind !== 'del') continue;
      let best = null, bs = 0.6;
      for (const r of rows) if (r.kind === 'ins') { const s = this.alike(PA[d.a], PB[r.b], o); if (s > bs) { bs = s; best = r; } }
      if (best) { d.kind = 'movedFrom'; d.to = best; best.kind = 'pair'; best.a = d.a; best.moved = true; best.from = d; }
    }
    // inside rewritten paragraphs: words or sentences
    for (const r of rows) if (r.kind === 'pair') r.parts = o.mode === 'lines' ? null : o.mode === 'sentences' ? this.diffSentences(PA[r.a], PB[r.b], o) : this.diffWords(PA[r.a], PB[r.b], o);
    // numbers
    const st = { wordsA: 0, wordsB: 0, same: 0, added: 0, removed: 0, changed: 0, moved: 0, changes: 0 };
    for (const p of PA) st.wordsA += this.words(p); for (const p of PB) st.wordsB += this.words(p);
    for (const r of rows) {
      if (r.kind === 'same') st.same += this.words(PB[r.b]);
      else if (r.kind === 'movedTo') { st.same += this.words(PB[r.b]); st.moved++; st.changes++; }
      else if (r.kind === 'del') { st.removed += this.words(PA[r.a]); st.changes++; }
      else if (r.kind === 'ins') { st.added += this.words(PB[r.b]); st.changes++; }
      else if (r.kind === 'pair') {
        if (r.moved) st.moved++;
        if (!r.parts) { st.removed += this.words(PA[r.a]); st.added += this.words(PB[r.b]); st.changes++; continue; }
        for (const p of r.parts) {
          if (p.op === '=') st.same += this.words(p.b);
          else if (p.op === '~') { st.changed++; st.changes++; }
          else if (p.op === '-') { st.removed += this.words(p.a); st.changes++; }
          else if (p.op === '+') { st.added += this.words(p.b); st.changes++; }
        }
      }
    }
    st.similar = st.wordsA + st.wordsB ? Math.round(200 * st.same / (st.wordsA + st.wordsB)) : 100;
    if (st.changes && st.similar === 100) st.similar = 99;
    return { PA, PB, rows, st };
  },
  /* rewritten paragraphs: each removed one is matched with the most alike added one after the last match (half alike or
     more), in order; the rest are removed or added whole */
  pairUp(dels, ins, PA, PB, o) {
    const out = []; let j = 0;
    for (const a of dels) {
      let best = -1, bs = 0.45;
      for (let k = j; k < Math.min(ins.length, j + 6); k++) { const s = this.alike(PA[a], PB[ins[k]], o); if (s > bs) { bs = s; best = k; } }
      if (best < 0) { out.push({ kind: 'del', a }); continue; }
      for (; j < best; j++) out.push({ kind: 'ins', b: ins[j] });
      out.push({ kind: 'pair', a, b: ins[best] }); j = best + 1;
    }
    for (; j < ins.length; j++) out.push({ kind: 'ins', b: ins[j] });
    return out;
  },
  /* parts [{op: '=' | '-' | '+' | '~', a, b}] with the text as written (spacing kept); a word swapped for another word
     (a number, a name) is one change '~' */
  diffWords(a, b, o) {
    const TA = this.tokens(a, o), TB = this.tokens(b, o);
    // with Ignore punctuation, punctuation is left out of the comparison and shown as in the second text
    const ia = TA.map((t, i) => i).filter(i => TA[i].k !== ''), ib = TB.map((t, i) => i).filter(i => TB[i].k !== '');
    const ops = this.myers(ia.map(i => TA[i].k), ib.map(i => TB[i].k)) || this.replaced(ia.length, ib.length);
    const txt = (T, from, to) => T.slice(from, to).map(t => t.t + t.ws).join('');
    let parts = [], pa = 0, pb = 0;
    const flushTo = (xa, xb, op) => { const A = txt(TA, pa, xa), B = txt(TB, pb, xb); if (A || B) parts.push({ op, a: A, b: B }); pa = xa; pb = xb; };
    for (const op of ops) {
      if (op[0] === '=') { const s = ia[op[1]], e = ia[op[1] + op[3] - 1] + 1, sb = ib[op[2]], eb = ib[op[2] + op[3] - 1] + 1; if (s > pa || sb > pb) flushTo(s, sb, '±'); flushTo(e, eb, '='); }
      else if (op[0] === '-') { const e = ia[op[1] + op[2] - 1] + 1; parts.push({ op: '-', a: txt(TA, pa, e), b: '' }); pa = e; }
      else { const e = ib[op[1] + op[2] - 1] + 1; parts.push({ op: '+', a: '', b: txt(TB, pb, e) }); pb = e; }
    }
    if (pa < TA.length || pb < TB.length) flushTo(TA.length, TB.length, '±');
    // '±' is punctuation-only (ignored): shown as in the second text, counted as the same
    parts = parts.map(p => p.op === '±' ? { op: '=', a: p.a, b: p.b } : p);
    return this.tidy(parts);
  },
  diffSentences(a, b, o) {
    const SA = this.sentences(a), SB = this.sentences(b);
    const ops = this.myers(SA.map(s => this.key(s, o)), SB.map(s => this.key(s, o))) || this.replaced(SA.length, SB.length);
    const parts = [], j = s => s + ' ';
    for (const op of ops) {
      if (op[0] === '=') parts.push({ op: '=', a: SA.slice(op[1], op[1] + op[3]).map(j).join(''), b: SB.slice(op[2], op[2] + op[3]).map(j).join('') });
      else if (op[0] === '-') parts.push({ op: '-', a: SA.slice(op[1], op[1] + op[2]).map(j).join(''), b: '' });
      else parts.push({ op: '+', a: '', b: SB.slice(op[1], op[1] + op[2]).map(j).join('') });
    }
    return this.tidy(parts);
  },
  /* easier to read: a removed bit right before an added bit is one change; a single short word left the same between
     two changes ("the", "a") joins them, so a rewritten phrase reads as one change instead of confetti */
  tidy(parts) {
    let p = parts.filter(x => x.a || x.b);
    for (let i = 1; i < p.length - 1; i++) {
      const x = p[i];
      if (x.op === '=' && p[i - 1].op !== '=' && p[i + 1].op !== '=' && x.b.trim().length <= 3 && x.b.trim().split(/\s+/).length === 1) { p[i] = { op: '~', a: x.a, b: x.b }; }
    }
    const out = [];
    for (const x of p) {
      const l = out[out.length - 1];
      if (l && l.op !== '=' && x.op !== '=') { l.a += x.a; l.b += x.b; l.op = l.a && l.b ? '~' : l.a ? '-' : '+'; }
      else out.push(Object.assign({}, x, { op: x.op === '~' ? (x.a && x.b ? '~' : x.a ? '-' : '+') : x.op }));
    }
    return out;
  },

  /* ---------- where the texts come from ---------- */
  async noteSource(n) {
    if (!n) return null;
    let doc = null;
    if (window.Editor && Editor.note && Editor.note.id === n.id && Editor.doc) { Editor.flushText(); doc = Editor.doc; }
    else if (n.locked) { UI.toast('Open and unlock that note first to compare it'); return null; }
    else doc = await DB.getDoc(n.id);
    if (!doc || !doc.pages) { UI.toast('That note could not be read'); return null; }
    const text = doc.pages.map(p => htmlToText(p.html || '', false)).filter(Boolean).join('\n\n');
    return { kind: 'note', id: n.id, title: n.title || 'Untitled', text };
  },
  async pasted(prev) {
    const ta = h('textarea.cmp-ta', { rows: 8, placeholder: 'Paste or type the text to compare' }, prev && prev.kind === 'text' ? prev.text : '');
    if (navigator.clipboard && navigator.clipboard.readText && !ta.value) navigator.clipboard.readText().then(t => { if (t && !ta.value) ta.value = t; }).catch(() => { });
    const ok = await UI.modal('Text to compare', [ta], [{ label: 'Cancel', value: false }, { label: 'Use this text', primary: true, value: true }]);
    if (!ok || !ta.value.trim()) return null;
    return { kind: 'text', title: 'Pasted text', text: ta.value };
  },
  /* pick the other side: a note (newest first) or pasted text */
  pick(exceptId, prev) {
    return new Promise(res => {
      let chosen = false;
      const take = f => async () => { chosen = true; res(await f()); };
      const notes = App.notes.filter(n => !n.trashedAt && n.id !== exceptId).sort((a, b) => (b.modified || 0) - (a.modified || 0)).slice(0, 80);
      UI.sheet('Compare with', [
        { label: 'Text you paste', icon: 'copy', sub: 'From the clipboard, or typed in', onClick: take(() => this.pasted(prev)) },
        notes.length ? { header: 'Notes' } : null,
        ...notes.map(n => ({ label: n.title || 'Untitled', icon: n.locked ? 'lock' : 'file', sub: new Date(n.modified || n.created).toLocaleDateString(), onClick: take(() => this.noteSource(n)) })),
      ]);
      // closed without a choice (tapping outside, Escape, Back)
      const back = [...document.querySelectorAll('.sheet-back')].pop();
      const mo = new MutationObserver(() => { if (back && !back.isConnected) { mo.disconnect(); if (!chosen) res(null); } });
      mo.observe(document.body, { childList: true });
    });
  },
  /* entry points: from the note menu (this note and another) or the notes list (two selected notes) */
  async withNote(n) { const A = await this.noteSource(n); if (!A) return; const B = await this.pick(n.id); if (B) this.open(A, B); },
  async notes(n1, n2) { const A = await this.noteSource(n1), B = await this.noteSource(n2); if (A && B) this.open(A, B); },

  /* ---------- the Compare page ---------- */
  o: { mode: 'words', ignoreCase: false, ignorePunct: false, view: 'inline', all: false },
  open(A, B) {
    this.A = A; this.B = B; this.at = -1;
    try { Object.assign(this.o, JSON.parse(localStorage.getItem('quillix:compare') || '{}')); } catch (e) { /* defaults */ }
    UI.page(() => this.page());
  },
  save() { try { localStorage.setItem('quillix:compare', JSON.stringify({ mode: this.o.mode, ignoreCase: this.o.ignoreCase, ignorePunct: this.o.ignorePunct, view: this.o.view })); } catch (e) { /* private mode */ } },
  set(k, v) { this.o[k] = v; this.at = -1; this.save(); UI.pageRefresh(); },
  page() {
    const o = this.o, R = this.run(this.A.text, this.B.text, o), st = R.st;
    const src = (side, s) => h('button.prow.cmp-src', { type: 'button', onclick: async () => {
      const other = side === 'A' ? this.B : this.A, picked = await this.pick(other.kind === 'note' ? other.id : null, s);
      if (picked) { if (side === 'A') this.A = picked; else this.B = picked; this.at = -1; UI.pageRefresh(); }
    } }, h('span.cmp-badge.cmp-' + side.toLowerCase(), side), h('span.pl', h('span.pt', s.title), h('small', this.words(s.text) + ' words')), h('span.cmp-chev', { html: ico('chev', 16) }));
    const seg = (key, items) => h('div.seg.cmp-seg', { role: 'radiogroup' }, items.map(([v, l]) => h('button' + (o[key] === v ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(o[key] === v), onclick: () => this.set(key, v) }, l)));
    const chip = (key, l) => h('button.chip' + (o[key] ? '.on' : ''), { type: 'button', 'aria-pressed': String(!!o[key]), onclick: () => this.set(key, !o[key]) }, l);
    const sum = h('div.cmp-sum',
      h('div.cmp-pct', h('b', st.similar + '%'), h('span', 'alike')),
      h('div.cmp-counts', !st.changes ? h('span', 'No differences') : [
        st.removed ? h('span.cmp-k.k-del', st.removed + ' removed') : null, st.added ? h('span.cmp-k.k-ins', st.added + ' added') : null,
        st.changed ? h('span.cmp-k.k-chg', st.changed + ' changed') : null, st.moved ? h('span.cmp-k.k-mov', st.moved + (st.moved === 1 ? ' paragraph moved' : ' paragraphs moved')) : null].filter(Boolean)),
      h('div.cmp-words.muted', st.wordsA + ' words in A · ' + st.wordsB + ' in B'));
    const result = o.view === 'side' ? this.side(R) : this.inline(R);
    const changes = result.querySelectorAll('.cmp-ch').length;
    const nav = h('div.cmp-nav', { role: 'toolbar', 'aria-label': 'Go through the differences' },
      h('button.tb', { type: 'button', 'aria-label': 'Previous difference', html: ico('up', 20), disabled: !changes, onclick: () => this.go(-1) }),
      this.$pos = h('span.cmp-pos', changes ? changes + (changes === 1 ? ' difference' : ' differences') : 'Nothing to go through'),
      h('button.tb', { type: 'button', 'aria-label': 'Next difference', html: ico('down', 20), disabled: !changes, onclick: () => this.go(1) }));
    this.$result = result;
    return { title: 'Compare', body: [
      { el: h('div.pg-card.cmp-sources', h('div.cmp-srcs', src('A', this.A), src('B', this.B)), h('button.cmp-swap', { type: 'button', title: 'Swap A and B', 'aria-label': 'Swap A and B', html: ico('swap', 18), onclick: () => { [this.A, this.B] = [this.B, this.A]; this.at = -1; UI.pageRefresh(); } })) },
      { el: h('div.cmp-opts', seg('mode', [['words', 'Words'], ['sentences', 'Sentences'], ['lines', 'Paragraphs']]), seg('view', [['inline', 'In one'], ['side', 'Side by side']])) },
      { el: h('div.cmp-opts', chip('ignoreCase', 'Ignore capitals'), chip('ignorePunct', 'Ignore punctuation')) },
      { el: h('div.pg-card.cmp-sumcard', sum, h('div.cmp-legend', h('span.k-del', 'Removed'), h('span.k-ins', 'Added'), h('span.k-chg', 'Changed'), h('span.k-mov', 'Moved'))) },
      { el: h('div.pg-card.cmp-result' + (o.view === 'side' ? '.side' : ''), result) },
      { el: nav },
      { card: [{ label: 'Save as a new note', sub: 'The differences, coloured, to keep or share', onClick: () => this.saveNote(R) }] },
    ] };
  },
  /* long runs of unchanged paragraphs fold away (one kept on each side of a change) until "Show all" */
  folded(R) {
    const keep = new Set(), n = R.rows.length;
    R.rows.forEach((r, i) => { if (r.kind !== 'same') for (let k = i - 1; k <= i + 1; k++) keep.add(k); });
    return i => this.o.all || n <= 10 || keep.has(i);
  },
  span(cls, text, ch) { return h('span.' + cls + (ch ? '.cmp-ch' : ''), text); },
  /* side: null (in one), 'A' or 'B' (side by side; the A column carries the marks the arrows go through) */
  partsEl(parts, side) {
    const out = [], A = side === 'A';
    for (const p of parts) {
      if (p.op === '=') out.push(document.createTextNode(side === 'A' ? p.a : p.b));
      else if (!side) {
        if (p.op === '-') out.push(this.span('d-del', p.a, true));
        else if (p.op === '+') out.push(this.span('d-ins', p.b, true));
        else out.push(h('span.d-chg.cmp-ch', { title: 'Was: ' + p.a.trim() }, h('s', p.a.trimEnd()), ' ', h('ins', p.b)));
      }
      else if (p.op === '+') out.push(A ? this.span('d-gap', '', true) : this.span('d-ins', p.b));
      else if (p.op === '-') out.push(A ? this.span('d-del', p.a, true) : this.span('d-gap', ''));
      else out.push(A ? this.span('d-del', p.a, true) : this.span('d-ins', p.b));
    }
    return out;
  },
  inline(R) {
    const box = h('div.cmp-inline'), show = this.folded(R); let hidden = 0;
    const flushHidden = () => { if (hidden) { box.append(h('button.cmp-fold', { type: 'button', onclick: () => this.set('all', true) }, hidden + (hidden === 1 ? ' unchanged paragraph' : ' unchanged paragraphs') + ' · Show')); hidden = 0; } };
    R.rows.forEach((r, i) => {
      if (!show(i)) { hidden++; return; }
      flushHidden();
      if (r.kind === 'same') box.append(h('p.cmp-p', R.PB[r.b]));
      else if (r.kind === 'del') box.append(h('p.cmp-p.p-del.cmp-ch', R.PA[r.a]));
      else if (r.kind === 'ins') box.append(h('p.cmp-p.p-ins.cmp-ch', R.PB[r.b]));
      else if (r.kind === 'movedFrom') box.append(h('p.cmp-p.p-movefrom', 'Moved further ' + (r.to && R.rows.indexOf(r.to) > i ? 'down' : 'up') + ': ' + this.short(R.PA[r.a])));
      else if (r.kind === 'movedTo') box.append(h('p.cmp-p.p-mov.cmp-ch', h('span.cmp-tag', 'Moved'), ' ', R.PB[r.b]));
      else if (!r.parts) box.append(h('p.cmp-p.p-del.cmp-ch', R.PA[r.a]), h('p.cmp-p.p-ins', R.PB[r.b]));
      else box.append(h('p.cmp-p' + (r.moved ? '.p-mov' : ''), r.moved ? [h('span.cmp-tag', 'Moved'), ' '] : null, this.partsEl(r.parts, null)));
    });
    flushHidden();
    if (!R.rows.length) box.append(h('p.muted', 'Both are empty.'));
    return box;
  },
  side(R) {
    const box = h('div.cmp-grid'), show = this.folded(R); let hidden = 0;
    box.append(h('div.cmp-colh', h('span.cmp-badge.cmp-a', 'A'), ' ', this.A.title), h('div.cmp-colh', h('span.cmp-badge.cmp-b', 'B'), ' ', this.B.title));
    const row = (l, r, ch) => { const a = h('div.cmp-cell' + (ch ? '.cmp-ch' : ''), l), b = h('div.cmp-cell', r); box.append(a, b); };
    const flushHidden = () => { if (hidden) { box.append(h('button.cmp-fold.wide', { type: 'button', onclick: () => this.set('all', true) }, hidden + (hidden === 1 ? ' unchanged paragraph' : ' unchanged paragraphs') + ' · Show')); hidden = 0; } };
    R.rows.forEach((r, i) => {
      if (!show(i)) { hidden++; return; }
      flushHidden();
      if (r.kind === 'same') row(R.PA[r.a], R.PB[r.b]);
      else if (r.kind === 'del') row(h('span.d-del', R.PA[r.a]), h('span.d-gap', ''), true);
      else if (r.kind === 'ins') row(h('span.d-gap', ''), h('span.d-ins', R.PB[r.b]), true);
      else if (r.kind === 'movedFrom') row(h('span.d-mov', R.PA[r.a]), h('span.muted.cmp-small', 'Moved ' + (r.to && R.rows.indexOf(r.to) > i ? 'down' : 'up')), false);
      else if (r.kind === 'movedTo') row(h('span.muted.cmp-small', 'Moved here'), h('span.d-mov', R.PB[r.b]), true);
      else if (!r.parts) row(h('span.d-del', R.PA[r.a]), h('span.d-ins', R.PB[r.b]), true);
      else if (r.moved) row(h('span.muted.cmp-small', 'Moved here, and changed'), this.partsEl(r.parts.filter(x => x.op !== '-'), 'B'), true);   // its old wording stays where it was, in A
      else box.append(h('div.cmp-cell', this.partsEl(r.parts, 'A')), h('div.cmp-cell', this.partsEl(r.parts, 'B')));
    });
    flushHidden();
    return box;
  },
  short(s) { s = String(s); return s.length > 90 ? s.slice(0, 88) + '…' : s; },
  /* next / previous difference: brought to the middle of the view and lit for a moment */
  go(dir) {
    const all = [...this.$result.querySelectorAll('.cmp-ch')];
    if (!all.length) return;
    this.at = (this.at + dir + all.length) % all.length;
    const el = all[this.at];
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    for (const e of this.$result.querySelectorAll('.cmp-now')) e.classList.remove('cmp-now');
    el.classList.add('cmp-now');
    if (this.$pos) this.$pos.textContent = (this.at + 1) + ' of ' + all.length;
  },
  /* the differences as a new note: removed words struck through in red, added words underlined in green */
  async saveNote(R) {
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const del = s => '<s style="color:#cf2121">' + esc(s) + '</s>', ins = s => '<u style="color:#2f9e44">' + esc(s) + '</u>';
    let html = '<div><b>' + esc(this.A.title) + '</b> compared with <b>' + esc(this.B.title) + '</b>: ' + R.st.similar + '% alike</div><div><br></div>';
    for (const r of R.rows) {
      if (r.kind === 'same') html += '<div>' + esc(R.PB[r.b]) + '</div>';
      else if (r.kind === 'del' || (r.kind === 'pair' && !r.parts)) html += '<div>' + del(R.PA[r.a]) + '</div>' + (r.kind === 'pair' ? '<div>' + ins(R.PB[r.b]) + '</div>' : '');
      else if (r.kind === 'ins') html += '<div>' + ins(R.PB[r.b]) + '</div>';
      else if (r.kind === 'movedTo') html += '<div><span style="color:#7556ff">[moved]</span> ' + esc(R.PB[r.b]) + '</div>';
      else if (r.kind === 'pair') html += '<div>' + (r.moved ? '<span style="color:#7556ff">[moved]</span> ' : '') + r.parts.map(p => p.op === '=' ? esc(p.b) : p.op === '-' ? del(p.a) : p.op === '+' ? ins(p.b) : del(p.a.trimEnd()) + ' ' + ins(p.b)).join('') + '</div>';
    }
    UI.pageClose();
    await App.newNote({ html, mode: 'text', title: 'Compare: ' + this.A.title + ' and ' + this.B.title });
    UI.toast('Saved as a new note');
  },
};
