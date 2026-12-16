/* Quillix Note "more": handwriting auto-index, folder tree helpers, reusable templates, search helpers.
   Later sections (links, history, slash menu, palette, sharing) are appended below. Global: More */
const More = {
  /* ---------------- handwriting auto-index (offline only) ----------------
     Pages with ink are read in the background with the bundled offline OCR (or the native recogniser) so handwriting becomes
     searchable without any manual step. Nothing leaves the device and locked notes are never indexed. */
  inkSig(strokes) { let n = 0; for (const s of strokes) n += (s.pts ? s.pts.length : 0) + 1; return strokes.length + ':' + n + ':' + (strokes.length ? strokes[strokes.length - 1].id || '' : ''); },
  _q: Promise.resolve(),
  queueIndex() {
    if (!App.prefs || App.prefs.inkIndex === false || !Editor.note || Editor.note.locked || Editor.key) return;
    clearTimeout(this._t); const id = Editor.note.id; this._t = setTimeout(() => this.indexOpen(id), 4000);
  },
  async indexPage(page) {
    const strokes = page.strokes || [], sig = this.inkSig(strokes), ver = HW.engine();
    if (page.inkSig === sig && page.inkV === ver) return false;
    if (!strokes.length) { const had = !!page.inkIdx; delete page.inkIdx; page.inkSig = sig; page.inkV = ver; return had; }
    let text = '';
    try {
      if (HW.native()) {
        // every chosen language reads the page, so a search finds words in any of them; a reader that is not on the
        // device yet is fetched once (Android), and a language Windows does not have is skipped
        const parts = [];
        for (const l of HW.langs()) {
          try { parts.push(await HW.viaNative(strokes, l, true)); }
          catch (e) { if (/download|too long/.test(e.message || '')) throw e; }
        }
        text = parts.join(' ');
      } else text = await HW.ocr(HW.canvas(strokes));
    } catch (e) { return false; }
    page.inkIdx = text.replace(/\s+/g, ' ').trim().slice(0, 4000); page.inkSig = sig; page.inkV = ver; return true;
  },
  indexOpen(noteId) {
    this._q = this._q.then(async () => {
      if (!Editor.note || Editor.note.id !== noteId || Editor.note.locked || Editor.key) return;
      let changed = false;
      for (const p of Editor.doc.pages) { if (!Editor.note || Editor.note.id !== noteId) return; if (await this.indexPage(p)) changed = true; }
      if (changed && Editor.note && Editor.note.id === noteId) Editor.touch();
    }).catch(() => { });
    return this._q;
  },
  /* when the reader or the handwriting languages change (an app update, a new language), every note's handwriting is
     read again in the background a little after start, so search keeps finding it */
  upgradeIndex(delay = 15000) {
    if (!App.prefs || App.prefs.inkIndex === false || App.prefs.inkIndexed === HW.engine()) return;
    clearTimeout(this._ut);
    this._ut = setTimeout(async () => {
      const eng = HW.engine();
      try { await this.indexAll(); if (HW.engine() === eng) { App.prefs.inkIndexed = eng; App.savePrefs(); } await App.refresh(); } catch (e) { /* tried again next start */ }
    }, delay);
  },
  /* Note pictures in the list are drawn in the look they were made in (a "default" page is near-black in the dark theme and
     white in the light one, and "Adjust page colours in dark mode" changes others). When that look changes, the pictures
     are redrawn in the background, one note at a time while the app is idle, and the list updates as they finish. Pictures
     made before this was tracked count as dark (the app's default). Locked notes and notes with covers are left alone. */
  thumbLook() { return (Templates.themeDark() ? 'd' : 'l') + (Templates.adjustDark ? 'a' : ''); },
  refreshThumbs() {
    const run = this._rtRun = (this._rtRun || 0) + 1;
    clearTimeout(this._rt);
    Boot.after(() => { this._rt = setTimeout(() => this._redraw(run).catch(() => { }), 250); });
  },
  async _redraw(run) {
    const look = this.thumbLook(), idle = () => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 600 }) : setTimeout(r, 40)));
    const todo = App.notes.filter(n => n.thumb && !n.locked && !n.cover && (n.thumbLook || 'd') !== look);
    let since = 0;
    for (const n of todo) {
      if (run !== this._rtRun) return;                                   // the look changed again: that run takes over
      if (Editor.note && Editor.note.id === n.id) continue;              // the open note redraws its own picture on close
      await idle();
      try {
        const doc = await DB.getDoc(n.id); if (!doc || !doc.pages || !doc.pages[0] || doc.cipher) continue;
        const c = await Render.pageCanvas(doc.pages[0], { scale: 0.45, text: true, textColor: doc.textColor, opts: doc.opts, live: true });
        if (run !== this._rtRun) return;
        // re-read the stored note right before saving: never bring back a deleted note, never put a readable picture on
        // a note locked meanwhile, and leave notes that changed or were opened while drawing (their own save redraws them)
        const cur = await DB.getNote(n.id);
        if (!cur || cur.locked || cur.cover || cur.modified !== n.modified || (Editor.note && Editor.note.id === n.id)) continue;
        cur.thumb = c.toDataURL('image/jpeg', 0.6); cur.thumbLook = look;
        await DB.putNote(cur); App.noteSaved(cur);
        if (++since >= 6) { since = 0; if (!Editor.note) App.renderList(); }
      } catch (e) { /* a picture is optional */ }
    }
    if (run === this._rtRun && since && !Editor.note) App.renderList();
  },
  /* settings action: index every unlocked note with handwriting that has not been read yet */
  async indexAll(progress) {
    const todo = App.notes.filter(n => n.hasInk && !n.locked && !n.trashedAt && n.id !== (Editor.note && Editor.note.id)); let done = 0;
    for (const n of todo) { await this.indexNote(n.id); progress && progress(++done, todo.length); }
    return done;
  },
  /* read the handwriting of a note that is not open (saved straight to its stored copy) */
  async indexNote(id) {
    if (Editor.note && Editor.note.id === id) return false;
    const doc = await DB.getDoc(id); if (!doc || !doc.pages) return false; let ch = false;
    for (const p of doc.pages) if (await this.indexPage(p)) ch = true;
    if (!ch || (Editor.note && Editor.note.id === id)) return false;
    const meta = await DB.getNote(id); if (!meta || meta.locked) return false;
    Editor.indexMeta(meta, doc); await DB.putDoc(JSON.parse(JSON.stringify(doc, InkTools.strip))); await DB.putNote(meta); App.noteSaved(meta);
    return true;
  },
  /* a note closed before its new writing was read: read it now in the background */
  indexLater(id) {
    if (!App.prefs || App.prefs.inkIndex === false) return;
    this._q = this._q.then(async () => { if (await this.indexNote(id)) await App.refresh(); }).catch(() => { });
  },
  /* one-time upgrade of list metadata (flags used by the search filters) for notes saved by older versions */
  async migrate() {
    for (const n of App.notes.slice()) {
      if (n.idxV >= 4 || n.locked) continue;
      const doc = await DB.getDoc(n.id); if (!doc || !doc.pages) continue;
      Editor.indexMeta(n, doc); await DB.putNote(n);
    }
  },

  /* ---------------- search ---------------- */
  FILTERS: [['ink', 'Handwriting', n => n.hasInk], ['img', 'Images', n => n.flags && n.flags.img], ['audio', 'Audio', n => n.flags && n.flags.audio], ['todo', 'Checklists', n => n.flags && n.flags.todo],
    ['table', 'Tables', n => n.flags && n.flags.table], ['link', 'Links', n => n.flags && n.flags.link], ['pdf', 'PDF / imported', n => n.flags && n.flags.pdf], ['rem', 'Reminder', n => Reminders.active(n)],
    ['week', 'This week', n => (n.modified || 0) > Date.now() - 7 * 864e5], ['lock', 'Locked', n => n.locked]],
  match(n, q) {
    if (!q) return true;
    const hay = (n.title || '').toLowerCase() + ' ' + (n.searchText || '') + ' ' + (n.tags || []).join(' ').toLowerCase();
    const phrases = []; q = q.replace(/"([^"]+)"/g, (_, p) => { phrases.push(p); return ' '; });
    return phrases.every(p => hay.includes(p)) && q.split(/\s+/).filter(Boolean).every(w => hay.includes(w));
  },
  snippet(n, q) {
    if (!q || !n.searchText || n.locked) return '';
    const w = q.replace(/"/g, '').split(/\s+/).filter(Boolean)[0]; if (!w) return '';
    const ti = (n.title || '').toLowerCase(); let t = n.searchText; if (ti && t.startsWith(ti + ' ')) t = t.slice(ti.length + 1); const i = t.indexOf(w); if (i < 0) return '';
    const a = Math.max(0, i - 28), b = Math.min(t.length, i + w.length + 48);
    return (a ? '…' : '') + t.slice(a, i) + '\u0001' + t.slice(i, i + w.length) + '\u0002' + t.slice(i + w.length, b) + (b < t.length ? '…' : '');
  },

  /* ---------------- folder tree ---------------- */
  treeOrder(folders) {
    const kids = new Map(); const ids = new Set(folders.map(f => f.id));
    for (const f of folders) { const p = f.parentId && ids.has(f.parentId) && f.parentId !== f.id ? f.parentId : null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(f); }
    const out = [], seen = new Set(), walk = (p, d) => { for (const f of (kids.get(p) || []).sort((a, b) => a.name.localeCompare(b.name))) { if (seen.has(f.id)) continue; seen.add(f.id); f._d = d; out.push(f); walk(f.id, d + 1); } };
    walk(null, 0); for (const f of folders) if (!seen.has(f.id)) { f._d = 0; out.push(f); }   // cycles from a bad sync: show them at the top
    return out;
  },
  descendants(id) { const s = new Set([id]); let grew = true; while (grew) { grew = false; for (const f of App.folders) if (f.parentId && s.has(f.parentId) && !s.has(f.id)) { s.add(f.id); grew = true; } } return s; },
  folderPath(id) { const out = []; let f = App.folders.find(x => x.id === id), n = 0; while (f && n++ < 12) { out.unshift(f.name); f = App.folders.find(x => x.id === f.parentId); } return out.join(' / '); },

  /* ---------------- reusable templates ----------------
     A template is a hidden note (note.template = true) so it syncs, backs up and keeps its images like any other note. */
  async clonePages(pages, srcNoteId, srcKey, dstNoteId, dstKey) {
    let s = JSON.stringify(pages, InkTools.strip); const map = new Map();
    for (const b of await DB.blobsOf(srcNoteId)) {
      if (!s.includes(b.id)) continue;
      const blob = await DB.getBlob(b.id, srcKey); if (!blob) continue;
      const nid = b.id.replace(/-[a-z0-9]{4}$/, '') + '-' + DB.uid().replace(/[^\w]/g, '').slice(0, 6); map.set(b.id, nid);
      await DB.putBlob(nid, dstNoteId, blob, dstKey); s = s.split(b.id).join(nid);
    }
    const out = JSON.parse(s);
    for (const p of out) { const nid = 'p' + DB.uid().replace(/[^\w]/g, '').slice(0, 10); s = null; p.id = nid; }
    return out;
  },
  async saveTemplate(pages, name) {
    Editor.flushText();
    const id = DB.uid(), now = Date.now(), src = Editor.note, copy = await this.clonePages(pages, src.id, Editor.key, id, null);
    const note = { id, title: name, template: true, folderId: null, tags: [], pinned: false, locked: false, created: now, modified: now, trashedAt: null, preview: '', searchText: '', pageCount: copy.length, thumb: null };
    try { const c = await Render.pageCanvas(copy[0], { scale: 0.4, key: null, text: true, textColor: Editor.doc.textColor, opts: Editor.doc.opts, live: true }); note.thumb = c.toDataURL('image/jpeg', 0.6); } catch (e) { /* thumbnail optional */ }
    await DB.putNote(note); await DB.putDoc({ id, v: 1, pages: copy, recordings: [], textColor: Editor.doc.textColor, opts: Editor.doc.opts });
    App.noteSaved(note); App.notes.length; UI.toast('Saved as template "' + name + '"'); return note;
  },
  async saveTemplateDialog(wholeNote) {
    if (!Editor.note) return;
    const name = await UI.prompt(wholeNote ? 'Save note as template' : 'Save page as template', Editor.$title.value.trim() || 'My template', { ok: 'Save', message: 'Appears under "My templates" when you create a note from a template. Locked notes can be saved too; the template itself is not locked.' });
    if (!name) return;
    Editor.flushText(); await this.saveTemplate(wholeNote ? Editor.doc.pages : [Editor.doc.pages[Editor.curIndex()]], name.trim().slice(0, 60));
    await App.refresh();
  },
  templates() { return App.notes.filter(n => n.template && !n.trashedAt).sort((a, b) => (b.modified || 0) - (a.modified || 0)); },
  async useTemplate(t) {
    const doc = await DB.getDoc(t.id); if (!doc || !doc.pages) return UI.toast('Template is empty');
    const id = DB.uid(), now = Date.now(), fid = App.view.startsWith('f:') ? App.view.slice(2) : null;
    const pages = await this.clonePages(doc.pages, t.id, null, id, null);
    for (const p of pages) { delete p.inkSig; }
    const note = { id, title: '', folderId: fid, tags: [], pinned: false, locked: false, created: now, modified: now, trashedAt: null, preview: '', searchText: '', pageCount: pages.length, thumb: null };
    const nd = { id, v: 1, pages, recordings: [], textColor: doc.textColor, opts: doc.opts };
    await DB.putNote(note); await DB.putDoc(nd); App.noteSaved(note); await App.show(note, nd, null, { mode: 'text', focusText: true });
  },
  async templateMenu(t, after) {
    UI.sheet(t.title || 'Template', [{ label: 'Rename', icon: 'type', onClick: async () => { const v = await UI.prompt('Rename template', t.title, { ok: 'Rename' }); if (v) { t.title = v.trim(); t.modified = Date.now(); await DB.putNote(t); await App.refresh(); after && after(); } } },
      { label: 'Delete template', icon: 'trash', danger: true, onClick: async () => { if (await UI.confirm('Delete template "' + t.title + '"?', 'Delete', true)) { await DB.deleteNote(t.id); Sync.pushDelete(t.id); await App.refresh(); after && after(); } } }]);
  },
};

/* ======================= editor extras: links, images, video, ruler, scroll direction ======================= */
Object.assign(More, {
  /* ---------- auto link detection: typing a URL or email then space/Enter turns it into a link ---------- */
  URL_RE: /(^|[\s(])((?:https?:\/\/|www\.)[^\s<>"]+[^\s<>".,;:!?)\]]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)$/i,
  autoLink(e) {
    if (e.inputType !== 'insertText' && e.inputType !== 'insertParagraph') return;
    if (e.inputType === 'insertText' && e.data !== ' ') return;
    const sel = window.getSelection(); if (!sel.rangeCount || !sel.isCollapsed) return;
    let node = sel.anchorNode, off = sel.anchorOffset;
    if (e.inputType === 'insertParagraph') {                       // caret is in the new block; the URL ends the previous one
      let blk = node.nodeType === 3 ? node.parentElement : node; while (blk && blk.parentElement && !blk.previousElementSibling) blk = blk.parentElement;
      const prev = blk && blk.previousElementSibling; if (!prev) return;
      const w = document.createTreeWalker(prev, NodeFilter.SHOW_TEXT); let last = null; while (w.nextNode()) last = w.currentNode; if (!last) return; node = last; off = last.textContent.length;
    } else if (node.nodeType !== 3) return;
    if (node.parentElement && node.parentElement.closest('a')) return;
    const before = node.textContent.slice(0, e.inputType === 'insertText' ? Math.max(0, off - 1) : off).replace(/[\s ]+$/, '');
    const m = this.URL_RE.exec(before); if (!m) return;
    const tok = m[2], start = before.length - tok.length, isMail = !/^(https?:|www\.)/i.test(tok);
    const r = document.createRange(); r.setStart(node, start); r.setEnd(node, start + tok.length);
    const a = document.createElement('a'); a.href = isMail ? 'mailto:' + tok : (/^www\./i.test(tok) ? 'https://' + tok : tok);
    try { r.surroundContents(a); } catch (err) { /* selection crossed an element: leave as text */ }
  },

  /* ---------- image rotate / crop ---------- */
  async imgBitmap(img) { const b = await DB.getBlob(img.dataset.blob, Editor.key); if (!b) throw new Error('Image data missing'); return { blob: b, bmp: await createImageBitmap(b) }; },
  async replaceImage(img, canvas, type) {
    const nb = await canvasBlob(canvas, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92); if (!nb) throw new Error('the picture could not be saved');
    const id = await Editor.putBlob(nb, 'img'), u = URL.createObjectURL(nb); Editor.urls.push(u);
    // a fresh picture element takes the old one's place: Android's WebView can keep showing the old picture when only
    // the address of an existing one changes, until something else on the page redraws
    const ni = img.cloneNode(false); ni.classList.remove('sel'); ni.removeAttribute('width'); ni.removeAttribute('height'); ni.dataset.blob = id; ni.src = u;
    try { await whileDrawing(Promise.race([ni.decode(), new Promise(r => setTimeout(r, 1500))])); } catch (e) { /* shown when ready */ }
    Editor.hideImgBar(); img.replaceWith(ni);
    const pg = Editor.doc && Editor.doc.pages.find(p => { const e = Editor.els.get(p.id); return e && e.txt.contains(ni); });
    if (pg) Editor.fitPage(pg);   // it can change shape (rotate, crop): the page grows to fit straight away
    Editor.touch(); requestAnimationFrame(() => Editor.showImgBar(ni));
    return ni;
  },
  async rotateImage(img, deg = 90) {
    try {
      const { blob, bmp } = await this.imgBitmap(img), q = ((deg % 360) + 360) % 360, swap = q === 90 || q === 270;
      const c = document.createElement('canvas'); c.width = swap ? bmp.height : bmp.width; c.height = swap ? bmp.width : bmp.height;
      const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(q * Math.PI / 180); x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
      await this.replaceImage(img, c, blob.type);
    } catch (e) { UI.toast('Could not rotate: ' + (e.message || e)); }
  },
  async cropImage(img) {
    let data; try { data = await this.imgBitmap(img); } catch (e) { return UI.toast(e.message); }
    const { blob, bmp } = data, url = URL.createObjectURL(blob);
    const sc = Math.min(Math.min(360, innerWidth - 90) / bmp.width, 300 / bmp.height, 1), W = Math.round(bmp.width * sc), H = Math.round(bmp.height * sc);
    const r = { x: 0, y: 0, w: W, h: H }, MIN = 24;
    const box = h('div.cropbox', { style: { width: W + 'px', height: H + 'px' } }), pic = h('img', { src: url, draggable: false, alt: '' }), selEl = h('div.cropsel');
    const hs = ['nw', 'ne', 'sw', 'se'].map(k => h('i.ch.' + k, { 'data-h': k })); selEl.append(...hs); box.append(pic, selEl);
    const paint = () => { selEl.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; }; paint();
    let drag = null;
    box.addEventListener('pointerdown', e => { const t = e.target.closest('[data-h]'), inSel = e.target === selEl; if (!t && !inSel) return; e.preventDefault(); box.setPointerCapture(e.pointerId); drag = { k: t ? t.dataset.h : 'move', x: e.clientX, y: e.clientY, r: Object.assign({}, r) }; });
    box.addEventListener('pointermove', e => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y, o = drag.r, k = drag.k;
      if (k === 'move') { r.x = Math.max(0, Math.min(W - o.w, o.x + dx)); r.y = Math.max(0, Math.min(H - o.h, o.y + dy)); }
      else {
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (k.includes('w')) x0 = Math.max(0, Math.min(x1 - MIN, o.x + dx)); else x1 = Math.min(W, Math.max(x0 + MIN, x1 + dx));
        if (k.includes('n')) y0 = Math.max(0, Math.min(y1 - MIN, o.y + dy)); else y1 = Math.min(H, Math.max(y0 + MIN, y1 + dy));
        Object.assign(r, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      } paint();
    });
    const end = () => { drag = null; }; box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    const res = await UI.modal('Crop image', [h('p.muted', 'Drag the corners or the frame.'), box], [{ label: 'Cancel', value: false }, { label: 'Crop', primary: true, value: true }]);
    URL.revokeObjectURL(url); if (!res) return;
    const k = 1 / sc, sx = Math.round(r.x * k), sy = Math.round(r.y * k), sw = Math.max(1, Math.min(bmp.width - sx, Math.round(r.w * k))), sh = Math.max(1, Math.min(bmp.height - sy, Math.round(r.h * k)));
    if (sw >= bmp.width - 1 && sh >= bmp.height - 1) return;
    const c = document.createElement('canvas'); c.width = sw; c.height = sh; c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
    await this.replaceImage(img, c, blob.type);
  },

  /* ---------- video ---------- */
  async insertVideo(file) {
    if (!file || !/^video\//.test(file.type)) return;
    if (file.size > 250 * 1048576 && !await UI.confirm('This video is ' + Math.round(file.size / 1048576) + ' MB. Large videos make the note slow to open, back up and sync. Add it anyway?', 'Add video')) return;
    file = await DB.mem(file); const id = await Editor.putBlob(file, 'vid'), t = Editor.activeEl(); t.focus();
    const sel = window.getSelection(); if (!sel.rangeCount || !t.contains(sel.anchorNode)) { const r = document.createRange(); r.selectNodeContents(t); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
    document.execCommand('insertHTML', false, `<video data-blob="${id}" contenteditable="false" controls preload="metadata" playsinline style="width:80%"></video><br>`);
    await Editor.resolveBlobs(t); Editor.touch();
  },

  /* ---------- delete images/videos that were replaced or removed (keeps backups and sync small) ---------- */
  async gcBlobs() {
    if (!Editor.note || !Editor.doc) return 0;
    const whole = JSON.stringify(Editor.doc), keep = new Set(); let n = 0;
    for (const v of await DB.kvGet('ver:' + Editor.note.id, [])) (v.blobIds || []).forEach(i => keep.add(i));
    for (const b of await DB.blobsOf(Editor.note.id)) { if (!/^(img|vid)-/.test(b.id) || keep.has(b.id)) continue; if (!whole.includes(b.id)) { await DB.delBlob(b.id); n++; } }
    return n;
  },

  /* ---------- ruler / straight edge ---------- */
  toggleRuler() {
    const E = Editor;
    if (E.ruler) { const e = E.els.get(E.ruler.pageId); if (e && e.rulerEl) e.rulerEl.remove(); E.ruler = null; E.syncDrawUI(); return; }
    const page = E.doc.pages[E.curIndex()], e = E.els.get(page.id); if (!e) return;
    const W = E.pw(page), sc = E.$scroll, vis = (sc.scrollTop / E.zoom - e.el.offsetTop) + sc.clientHeight / E.zoom / 2;
    const r = E.ruler = { pageId: page.id, cx: W / 2, cy: Math.max(120, Math.min(page.h - 120, vis)), a: 0, L: Math.min(W - 60, 520), T: 56 };
    const el = e.rulerEl = h('div.ruler'), body = h('div.rbody', { title: 'Drag to move' }), knob = h('div.rknob', { title: 'Drag to rotate' }), close = h('button.rclose', { title: 'Remove ruler', 'aria-label': 'Remove ruler', onclick: () => this.toggleRuler() }, '×');
    for (let i = 0; i <= 10; i++) el.append(h('i.rt', { style: { left: (i * 10) + '%' } }));
    el.append(body, knob, close); e.el.append(el);
    const paint = () => { el.style.cssText = `width:${r.L}px;height:${r.T}px;left:${r.cx - r.L / 2}px;top:${r.cy - r.T / 2}px;transform:rotate(${r.a}rad)`; }; paint();
    const pageXY = ev => e.layer.toPage(ev);
    let d = null;
    body.addEventListener('pointerdown', ev => { ev.preventDefault(); body.setPointerCapture(ev.pointerId); const p = pageXY(ev); d = { m: 'move', dx: r.cx - p[0], dy: r.cy - p[1] }; });
    knob.addEventListener('pointerdown', ev => { ev.preventDefault(); knob.setPointerCapture(ev.pointerId); d = { m: 'rot' }; });
    const mv = ev => { if (!d) return; const p = pageXY(ev); if (d.m === 'move') { r.cx = p[0] + d.dx; r.cy = p[1] + d.dy; } else { let a = Math.atan2(p[1] - r.cy, p[0] - r.cx); const snap = Math.round(a / (Math.PI / 12)) * (Math.PI / 12); if (Math.abs(a - snap) < 0.05) a = snap; r.a = a; r.L = Math.max(160, Math.min(900, Math.hypot(p[0] - r.cx, p[1] - r.cy) * 2)); } paint(); };
    for (const t of [body, knob]) { t.addEventListener('pointermove', mv); t.addEventListener('pointerup', () => { d = null; }); t.addEventListener('pointercancel', () => { d = null; }); }
    E.syncDrawUI(); UI.toast('Ruler on: start a line next to its edge to draw straight. Drag the middle to move, the dot to rotate.', 4500);
  },

  /* ---------- horizontal page scroll ---------- */
  setHMode(on) {
    Editor.hMode = !!on; Editor.savePrefs(); Editor.$pages.classList.toggle('hmode', Editor.hMode); Editor.layoutPages(); Editor.fit(); Editor.updatePageInfo();
    if (Editor.hMode) Editor.$scroll.scrollLeft = 0;
  },
});

/* ======================= writing flow: "/" menu, markdown shortcuts, note links, outline, focus, read aloud ======================= */
Object.assign(More, {
  BL: 'p,div,li,h1,h2,h3,blockquote,pre',
  caretBlock(txt) {
    const sel = window.getSelection(); if (!sel.rangeCount) return null; let n = sel.anchorNode; if (!n || !txt.contains(n)) return null;
    n = n.nodeType === 3 ? n.parentElement : n; const b = n.closest(this.BL); return b && b !== txt && txt.contains(b) ? b : null;
  },
  /* ---------- markdown shortcuts: "# ", "## ", "- ", "1. ", "[] ", "> " at the start of a line; "---" or "```" then Enter ---------- */
  mdInput(e, txt) {
    if (App.prefs.mdShortcuts === false) return;
    const sel = window.getSelection(); if (!sel.rangeCount || !sel.isCollapsed) return;
    if (e.inputType === 'insertText' && e.data === ' ') {
      const node = sel.anchorNode; if (!node || node.nodeType !== 3) return;
      const blk = this.caretBlock(txt); let str, start;
      if (blk) { const r = document.createRange(); r.setStart(blk, 0); r.setEnd(node, sel.anchorOffset); str = r.toString(); start = r; }
      else { const p = node.previousSibling; if (p && !(p.nodeType === 1 && /^(BR|DIV|P|UL|OL|H[1-3]|BLOCKQUOTE|PRE|HR|TABLE)$/.test(p.tagName))) return; str = node.textContent.slice(0, sel.anchorOffset); start = document.createRange(); start.setStart(node, 0); start.setEnd(node, sel.anchorOffset); }
      str = str.replace(/ /g, ' ');
      const m = /^(#{1,3}|[-*+]|\d{1,3}[.)]|\[\s?\]|\[[xX]\]|>)\s$/.exec(str); if (!m) return;
      if (blk && blk.closest('li') && /^[-*+]|^\d/.test(m[1])) return;       // already in a list: leave the text alone
      const tok = m[1]; start.deleteContents();
      let holder = blk;
      if (!holder) { holder = document.createElement('div'); node.replaceWith(holder); holder.append(node); }                        // bare text at the page root: give the line a block of its own
      if (!holder.textContent) holder.innerHTML = '<br>';
      const cr = document.createRange(); if (holder.firstChild && holder.firstChild.nodeType === 3) cr.setStart(holder.firstChild, 0); else cr.setStart(holder, 0); cr.collapse(true); sel.removeAllRanges(); sel.addRange(cr);
      if (tok[0] === '#') Editor.exec('formatBlock', 'h' + tok.length);
      else if (tok === '>') Editor.exec('formatBlock', 'blockquote');
      else if (/^[-*+]$/.test(tok)) Editor.exec('insertUnorderedList');
      else if (/^\d/.test(tok)) Editor.exec('insertOrderedList');
      else { Editor.checklist(); if (/x/i.test(tok)) { const li = Editor.closest('ul.todo > li'); if (li) li.classList.add('done'); } }
    } else if (e.inputType === 'insertParagraph') {
      let blk = this.caretBlock(txt); if (!blk) return; const prev = blk.previousElementSibling; if (!prev) return;
      const t = prev.textContent.trim();
      if (t === '---' && /^(DIV|P)$/.test(prev.tagName)) { const hr = document.createElement('hr'); prev.replaceWith(hr); }
      else if (t === '```' && /^(DIV|P)$/.test(prev.tagName)) { const pre = document.createElement('pre'); pre.append(document.createElement('br')); prev.replaceWith(pre); blk.remove(); const r = document.createRange(); r.setStart(pre, 0); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
    }
  },

  /* ---------- "/" block menu ---------- */
  SLASH: [
    ['Normal text', 'normal text body paragraph plain', 'type', () => Editor.normalText()],
    ['Heading 1', 'h1 title', 'type', () => Editor.exec('formatBlock', 'h1')], ['Heading 2', 'h2 heading', 'type', () => Editor.exec('formatBlock', 'h2')], ['Heading 3', 'h3 subheading', 'type', () => Editor.exec('formatBlock', 'h3')],
    ['Bulleted list', 'ul bullets list', 'ul', () => Editor.exec('insertUnorderedList')], ['Numbered list', 'ol numbers list', 'ol', () => Editor.exec('insertOrderedList')], ['Checklist', 'todo task check', 'todo', () => Editor.checklist()],
    ['Quote', 'quote blockquote', 'indent', () => Editor.exec('formatBlock', 'blockquote')], ['Code block', 'code pre', 'file', () => Editor.exec('formatBlock', 'pre')], ['Divider', 'hr line divider', 'minus', () => Editor.exec('insertHorizontalRule')],
    ['Table', 'table grid', 'table', () => Editor.insertTable()], ['Link to a note', 'note link wiki', 'link', () => More.linkPicker()], ['Image or video', 'image photo video picture', 'image', () => Editor.imageMenu()],
    ['Today\'s date', 'date today time', 'bookmark', () => Editor.exec('insertText', new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }))],
    ['Voice recording', 'mic record audio', 'mic', () => Editor.recToggle()], ['Handwriting', 'draw pen ink', 'pen', () => Editor.setMode('draw')],
  ],
  slash: null,
  /* the note menu's "Writing shortcuts" guide */
  shortcutsGuide() {
    const row = (k, d) => h('div.sg-row', h('code', k), h('span', d));
    UI.modal('Writing shortcuts', [
      h('p.muted', 'Type these at the start of a line, then a space:'),
      row('#', 'Heading 1'), row('##', 'Heading 2'), row('###', 'Heading 3'), row('-', 'Bulleted list'), row('1.', 'Numbered list'), row('[]', 'Checklist'), row('[x]', 'Ticked checklist item'), row('>', 'Quote'),
      h('p.muted', 'Type these on their own line, then Enter:'), row('---', 'Divider line'), row('```', 'Code block'),
      h('p.muted', 'Slash menu: type / at the start of a line to pick a block (normal text, headings, lists, table, picture, recording…). Keep typing to filter; tap elsewhere to close it.'),
      h('p.muted', 'Back to normal text: tap / and choose Normal text, or press Backspace at the very start of a heading or quote.'),
      h('p.muted', 'Tables: the + under a table adds a row, the + beside it a column. Tab moves to the next cell.'),
      h('p.muted', 'Turn these on or off in Settings › Advanced.')], [{ label: 'Got it', primary: true, value: true }]);
  },
  closeSlash() { if (this.slash) { this.slash.el.remove(); this.slash = null; } if (this._slashAway) { document.removeEventListener('pointerdown', this._slashAway, true); this._slashAway = null; } },
  slashInput(e, txt) {
    if (App.prefs.slashMenu === false) return;
    const sel = window.getSelection(); if (!sel.rangeCount || !sel.isCollapsed) return this.closeSlash();
    const node = sel.anchorNode, off = sel.anchorOffset;
    if (!this.slash) {
      if (e.inputType !== 'insertText' || e.data !== '/' || !node || node.nodeType !== 3) return;
      const before = node.textContent.slice(0, off - 1); if (before.trim() !== '') return;                 // only at the start of a line
      const blk = this.caretBlock(txt), pn = node.previousSibling; if (!blk && pn && !(pn.nodeType === 1 && /^(BR|DIV|P)$/.test(pn.tagName))) return;
      this.slash = { node, start: off - 1, txt, sel: 0, q: '', el: h('div.slashmenu', { role: 'listbox' }) }; document.body.appendChild(this.slash.el);
      // a tap anywhere else (the page, the toolbar, another line) closes the menu and keeps the "/" as typed
      this._slashAway = e => { if (this.slash && !this.slash.el.contains(e.target)) this.closeSlash(); }; document.addEventListener('pointerdown', this._slashAway, true);
      const rc = sel.getRangeAt(0).cloneRange(); rc.collapse(true); let rect = rc.getBoundingClientRect(); if (!rect.width && !rect.height) rect = (node.parentElement || txt).getBoundingClientRect();
      const s = this.slash.el.style; s.left = Math.max(8, Math.min(innerWidth - 260, rect.left)) + 'px'; s.top = Math.min(innerHeight - 280, rect.bottom + 6) + 'px';
    }
    const S = this.slash; if (node !== S.node || off <= S.start) return this.closeSlash();
    S.q = node.textContent.slice(S.start + 1, off).toLowerCase(); if (/\s/.test(S.q) && S.q.length > 12) return this.closeSlash();
    S.items = this.SLASH.filter(x => !S.q || (x[0] + ' ' + x[1]).toLowerCase().includes(S.q)); if (!S.items.length) return this.closeSlash();
    S.sel = Math.min(S.sel, S.items.length - 1); this.drawSlash();
  },
  drawSlash() {
    const S = this.slash; S.el.textContent = '';
    S.items.forEach((it, i) => S.el.append(h('button.sl-item' + (i === S.sel ? '.on' : ''), { type: 'button', role: 'option', onpointerdown: ev => ev.preventDefault(), onclick: () => this.pickSlash(i) }, h('span', { html: ico(it[2], 18) }), it[0])));
    const on = S.el.querySelector('.on'); on && on.scrollIntoView({ block: 'nearest' });
  },
  pickSlash(i) {
    const S = this.slash; if (!S) return; const it = S.items[i]; const sel = window.getSelection();
    try { const r = document.createRange(); r.setStart(S.node, S.start); r.setEnd(sel.anchorNode === S.node ? S.node : S.node, Math.min(S.node.textContent.length, sel.anchorOffset)); r.deleteContents(); } catch (e) { /* node changed */ }
    this.closeSlash();
    try { if (!S.node.textContent) { const blk = this.caretBlock(S.txt); if (!blk || blk === S.txt) { const rg = document.createRange(); rg.selectNode(S.node); rg.deleteContents(); S.txt.focus(); document.execCommand('insertHTML', false, '<div><br></div>'); } } } catch (e) { /* fall through */ }
    it[3](); Editor.touch();
  },
  slashKey(e) {
    const S = this.slash; if (!S) return false;
    if (e.key === 'ArrowDown') { S.sel = (S.sel + 1) % S.items.length; this.drawSlash(); }
    else if (e.key === 'ArrowUp') { S.sel = (S.sel - 1 + S.items.length) % S.items.length; this.drawSlash(); }
    else if (e.key === 'Enter' || e.key === 'Tab') this.pickSlash(S.sel);
    else if (e.key === 'Escape') this.closeSlash();
    else return false;
    e.preventDefault(); e.stopPropagation(); return true;
  },

  /* ---------- links between notes ---------- */
  noteLinkHref: id => 'quillix:note/' + id,
  linkIds(html) { const out = new Set(), re = /quillix:note\/([\w-]+)/g; let m; while ((m = re.exec(html || ''))) out.add(m[1]); return [...out]; },
  async linkPicker() {
    const cur = Editor.note && Editor.note.id, q = h('input', { type: 'search', placeholder: 'Find a note to link', autocomplete: 'off' }), list = h('div.pick');
    const cand = () => App.notes.filter(n => !n.trashedAt && !n.template && n.id !== cur && (!q.value.trim() || More.match(n, q.value.trim().toLowerCase()))).sort((a, b) => (b.modified || 0) - (a.modified || 0)).slice(0, 40);
    return new Promise(res => {
      let done = false; const fin = v => { if (!done) { done = true; document.querySelector('.modal-back') && document.querySelector('.modal-back').remove(); res(v); } };
      const draw = () => { list.textContent = ''; const L = cand(); if (!L.length) list.append(h('p.muted', 'No matching notes.')); for (const n of L) list.append(h('button.pick-item', { type: 'button', onclick: () => fin(n) }, h('b', n.title || n.preview.slice(0, 40) || 'Untitled'), h('small', App.fmtDate(n.modified)))); };
      q.addEventListener('input', draw); q.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = cand()[0]; if (f) fin(f); } }); draw();
      UI.modal('Link to a note', [q, list], [{ label: 'Cancel', value: false }]).then(() => fin(null)); setTimeout(() => q.focus(), 60);
    }).then(n => { if (!n) return; const t = Editor.activeEl(); t.focus(); Editor.exec('insertHTML', `<a href="${this.noteLinkHref(n.id)}">${(n.title || 'Untitled').replace(/[<>&"]/g, '')}</a>&nbsp;`); });
  },
  linkInput(e, txt) {                                           // typing [[ opens the picker
    if (e.inputType !== 'insertText' || e.data !== '[') return; const sel = window.getSelection(), node = sel.anchorNode; if (!node || node.nodeType !== 3 || sel.anchorOffset < 2) return;
    if (node.textContent.slice(sel.anchorOffset - 2, sel.anchorOffset) !== '[[') return;
    const r = document.createRange(); r.setStart(node, sel.anchorOffset - 2); r.setEnd(node, sel.anchorOffset); r.deleteContents(); this.linkPicker();
  },
  async openNoteLink(id) {
    const n = await DB.getNote(id); if (!n || n.trashedAt) return UI.toast('That note is no longer available');
    await App.closeEditor(); await App.openNote(id);
  },
  backlinks(n) {
    const L = App.notes.filter(x => !x.trashedAt && !x.template && x.id !== n.id && (x.links || []).includes(n.id));
    UI.sheet('Linked from', L.length ? L.map(x => ({ label: x.title || x.preview.slice(0, 40) || 'Untitled', icon: 'file', onClick: async () => { await App.closeEditor(); App.openNote(x.id); } })) : [{ label: 'No other note links here yet', disabled: true }]);
  },

  /* ---------- outline ---------- */
  outline() {
    const items = []; Editor.doc.pages.forEach((p, i) => { const e = Editor.els.get(p.id); if (!e) return; e.txt.querySelectorAll('h1,h2,h3').forEach(el => { const t = el.textContent.trim(); if (t) items.push({ el, t, lvl: +el.tagName[1], page: i }); }); });
    if (!items.length) return UI.sheet('Outline', [{ label: 'No headings yet. Use the Style menu or type "# " at the start of a line.', disabled: true }]);
    UI.sheet('Outline', items.map(x => ({ label: '  '.repeat(x.lvl - 1) + x.t, sub: 'Page ' + (x.page + 1), icon: 'type', onClick: () => { Editor.setMode('text'); x.el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } })));
  },
  /* ---------- focus mode ---------- */
  focus(on) {
    Editor.$ed.classList.toggle('focus', on); if (on) Ribbon.close();
    let b = document.getElementById('focusExit');
    if (on && !b) { b = h('button#focusExit.btn', { onclick: () => this.focus(false) }, 'Exit focus'); document.body.appendChild(b); } else if (!on && b) b.remove();
    setTimeout(() => Editor.applyZoom && Editor.applyZoom(), 50);
  },
  /* ---------- read aloud ---------- */
  reading: false,
  readAloud() {
    const ss = window.speechSynthesis; if (!ss) return UI.toast('Reading aloud is not available in this browser');
    if (this.reading) { ss.cancel(); this.reading = false; return UI.toast('Stopped reading'); }
    const text = Editor.plainText().replace(/\s+/g, ' ').trim(); if (!text) return UI.toast('Nothing to read yet');
    const parts = text.match(/[^.!?\n]+[.!?]*\s*/g) || [text]; this.reading = true; ss.cancel();
    const chunks = []; let cur = ''; for (const p of parts) { if ((cur + p).length > 200) { if (cur) chunks.push(cur); cur = p; } else cur += p; } if (cur) chunks.push(cur);
    chunks.forEach((c, i) => { const u = new SpeechSynthesisUtterance(c); if (i === chunks.length - 1) u.onend = () => { this.reading = false; }; u.onerror = () => { this.reading = false; }; ss.speak(u); });
    UI.toast('Reading aloud. Open this menu again to stop.');
  },
  /* ---------- today's note ---------- */
  async dailyNote() {
    const title = new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const ex = App.notes.find(n => !n.trashedAt && !n.template && n.title === title && (n.tags || []).includes('daily'));
    if (ex) return App.openNote(ex.id);
    await App.newNote({ mode: 'text', title }); Editor.note.tags = ['daily']; Editor.touch();
  },
});

/* ======================= version history ======================= */
Object.assign(More, {
  MAX_VERSIONS: 12, SNAP_EVERY: 10 * 60000,
  hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return s.length + ':' + h; },
  /* called by Editor.save before it overwrites the stored copy: keeps the previous state if the last snapshot is older than 10 minutes */
  async snapshot(n, force, label) {
    if (n.template) return;
    const key = 'ver:' + n.id, vs = await DB.kvGet(key, []), last = vs[vs.length - 1];
    if (!force && last && Date.now() - last.at < this.SNAP_EVERY) return;
    const old = await DB.getDoc(n.id); if (!old) return;
    const str = JSON.stringify(old), sig = this.hash(str); if (last && last.sig === sig) { if (label && !last.label) { last.label = label; await DB.kvSet(key, vs); } return; }
    if (str.length < 500) return;
    const ids = (await DB.blobsOf(n.id)).map(b => b.id);
    const e = Object.assign({ at: force ? Date.now() : (n.modified || Date.now()), sig, words: n.words || 0, pages: n.pageCount || (old.pages ? old.pages.length : 0), blobIds: ids, label: label || null }, old.cipher ? { cipher: old.cipher } : { doc: old });
    vs.push(e); while (vs.length > this.MAX_VERSIONS) vs.shift();
    await DB.kvSet(key, vs);
  },
  dropVersions: id => DB.del('kv', 'ver:' + id),
  async versionsDialog() {
    const n = Editor.note; if (!n) return; await Editor.save(true);
    const vs = (await DB.kvGet('ver:' + n.id, [])).slice().reverse();
    const body = h('div.vlist');
    if (!vs.length) body.append(h('p.muted', 'No earlier copies yet. Quillix Note keeps a copy of the note as it was before an editing session, at most one every 10 minutes, and the last ' + this.MAX_VERSIONS + ' copies. Copies stay on this device.'));
    for (const v of vs) {
      body.append(h('div.vrow', h('span', new Date(v.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), h('small', v.pages + ' page' + (v.pages === 1 ? '' : 's') + (v.words ? ' · ' + v.words + ' words' : '') + (v.label ? ' · ' + v.label : ''))),
        h('button.btn', { onclick: () => { document.querySelector('.modal-back') && document.querySelector('.modal-back').remove(); this.restore(v, false); } }, 'Restore'),
        n.locked ? null : h('button.btn', { onclick: () => { document.querySelector('.modal-back') && document.querySelector('.modal-back').remove(); this.restore(v, true); } }, 'Copy')));
    }
    UI.modal('Version history', body, [{ label: 'Close', primary: true, value: true }]);
  },
  async restore(v, asCopy) {
    const n = Editor.note; if (!n) return;
    if (asCopy) {
      const id = DB.uid(), now = Date.now(), pages = await this.clonePages(v.doc.pages, n.id, Editor.key, id, null);
      const meta = { id, title: (n.title || 'Untitled') + ' (earlier copy)', folderId: n.folderId, tags: (n.tags || []).slice(), pinned: false, locked: false, created: now, modified: now, trashedAt: null, preview: '', searchText: '', pageCount: pages.length, thumb: null };
      const doc = { id, v: 1, pages, recordings: JSON.parse(JSON.stringify(v.doc.recordings || [])), textColor: v.doc.textColor, opts: v.doc.opts };
      Editor.indexMeta(meta, doc); await DB.putNote(meta); await DB.putDoc(doc); await App.refresh(); return UI.toast('Saved as a separate note');
    }
    if (!await UI.confirm('Replace the note with this earlier copy? The current version is kept in the history so you can come back.', 'Restore', false, 'Restore this version')) return;
    await Editor.save(true); await this.snapshot(n, true, 'Before restore');
    const id = n.id; let doc;
    if (v.cipher) doc = { id, v: 1, cipher: v.cipher }; else doc = Object.assign({}, v.doc, { id });
    Editor.noSave = true; await App.closeEditor(); Editor.noSave = false;
    const meta = await DB.getNote(id); meta.modified = Date.now();
    if (!meta.locked) { Editor.indexMeta(meta, doc); }
    await DB.putDoc(doc); await DB.putNote(meta); await App.refresh(); await App.openNote(id); UI.toast('Restored');
  },
});

/* ======================= command palette (Ctrl+K) ======================= */
Object.assign(More, {
  initKeys() {
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); this.palette(); }
      else if (e.key === 'Escape' && Editor.$ed && Editor.$ed.classList.contains('focus') && !document.querySelector('.modal-back,.palette')) this.focus(false);
    }, true);
  },
  actions() {
    const ed = !!Editor.note, A = [];
    const a = (label, icon, run, when = 'both') => { if (when === 'both' || (when === 'editor') === ed) A.push({ label, icon, run }); };
    a('New text note', 'type', () => App.newNote({ mode: 'text' }), 'home'); a('New handwritten note', 'pen', () => App.newNote({ mode: 'draw' }), 'home'); a('Today\'s note', 'bookmark', () => this.dailyNote(), 'both');
    a('New note from template', 'grid', () => App.templateNew(), 'home'); a('Show open tasks', 'todo', () => { App.view = 'tasks'; App.renderSide(); App.renderList(); }, 'home'); a('Show pinned', 'pin', () => { App.view = 'pinned'; App.renderSide(); App.renderList(); }, 'home');
    a('Show all notes', 'file', () => { App.view = 'all'; App.renderSide(); App.renderList(); }, 'home'); a('Settings', 'settings', () => App.settings(), 'both');
    a('Switch theme', 'sun', () => { const o = ['system', 'light', 'dark']; App.prefs.theme = o[(o.indexOf(App.prefs.theme) + 1) % 3]; App.savePrefs(); App.applyTheme(); UI.toast('Theme: ' + App.prefs.theme); });
    a('Back up everything', 'download', async () => { await Lazy.load('vendor/jszip.min.js'); Platform.deliver(await DB.exportAll(), 'Quillix-Note-backup-' + new Date().toISOString().slice(0, 10) + '.quillix'); }, 'both');
    a('Export everything as Markdown', 'download', () => this.exportMarkdown(), 'both');
    a('Outline', 'menu', () => this.outline(), 'editor'); a('Focus mode', 'scan', () => this.focus(true), 'editor'); a('Read aloud', 'play', () => this.readAloud(), 'editor'); a('Version history', 'restore', () => this.versionsDialog(), 'editor');
    a('Insert link to a note', 'link', () => this.linkPicker(), 'editor'); a('Export or share this note', 'share', () => App.exportMenu(), 'editor'); a('Note details', 'file', () => App.details(), 'editor');
    a('Switch to handwriting', 'pen', () => Editor.setMode('draw'), 'editor'); a('Switch to typing', 'type', () => Editor.setMode('text'), 'editor'); a('Ruler on / off', 'minus', () => { Editor.setMode('draw'); this.toggleRuler(); }, 'editor');
    a('Customise text toolbar', 'settings', () => Editor.customizeBar('txt'), 'editor'); a('Customise pen toolbar', 'settings', () => Editor.customizeBar('draw'), 'editor');
    a('Save note as template', 'copy', () => this.saveTemplateDialog(true), 'editor'); a('Close note', 'back', () => App.back(), 'editor');
    return A;
  },
  results(q) {
    q = q.trim().toLowerCase(); const out = [], acts = this.actions();
    if (!q) { acts.slice(0, 8).forEach(x => out.push({ k: 'act', x })); App.notes.filter(n => !n.trashedAt && !n.template).sort((a, b) => (b.modified || 0) - (a.modified || 0)).slice(0, 8).forEach(n => out.push({ k: 'note', n })); return out; }
    const cmdOnly = q[0] === '>', qq = cmdOnly ? q.slice(1).trim() : q;
    for (const x of acts) if (!qq || qq.split(/\s+/).every(w => x.label.toLowerCase().includes(w))) out.push({ k: 'act', x });
    if (!cmdOnly) {
      const notes = App.notes.filter(n => !n.trashedAt && !n.template && this.match(n, qq));
      const score = n => ((n.title || '').toLowerCase().startsWith(qq) ? 0 : (n.title || '').toLowerCase().includes(qq) ? 1 : 2);
      notes.sort((a, b) => score(a) - score(b) || (b.modified || 0) - (a.modified || 0)).slice(0, 30).forEach(n => out.push({ k: 'note', n, qq }));
    }
    return out.slice(0, 40);
  },
  palette() {
    if (document.getElementById('palette')) return;
    const wasEd = !!Editor.note, input = h('input', { type: 'text', placeholder: 'Search notes or run a command  ( > for commands )', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Command palette' }), list = h('div.plist', { role: 'listbox' });
    const box = h('div.palette#palette', { onclick: e => { if (e.target === box) close(); } }, h('div.pbox', input, list)); let sel = 0, res = [];
    const close = () => { box.remove(); };
    const run = i => { const r = res[i]; if (!r) return; close(); if (r.k === 'act') r.x.run(); else (async () => { if (Editor.note) await App.closeEditor(); App.openNote(r.n.id); })(); };
    const draw = () => { res = this.results(input.value); sel = Math.min(sel, Math.max(0, res.length - 1)); list.textContent = '';
      if (!res.length) list.append(h('p.muted', { style: { padding: '12px 16px' } }, 'Nothing found.'));
      res.forEach((r, i) => { const row = h('button.pit' + (i === sel ? '.on' : ''), { type: 'button', role: 'option', onclick: () => run(i) });
        if (r.k === 'act') row.append(h('span', { html: ico(r.x.icon, 18) }), r.x.label, h('small', 'Command'));
        else { row.append(h('span', { html: ico(r.n.locked ? 'lock' : 'file', 18) }), (r.n.title || r.n.preview.slice(0, 40) || 'Untitled'), h('small', App.fmtDate(r.n.modified))); }
        list.append(row); }); const on = list.querySelector('.on'); on && on.scrollIntoView({ block: 'nearest' }); };
    input.addEventListener('input', () => { sel = 0; draw(); });
    input.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { sel = Math.min(res.length - 1, sel + 1); draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); } else if (e.key === 'Enter') { run(sel); e.preventDefault(); } else if (e.key === 'Escape') { close(); e.preventDefault(); e.stopPropagation(); } });
    document.body.appendChild(box); draw(); input.focus();
  },

  /* ======================= export everything as Markdown ======================= */
  async exportMarkdown() {
    await Lazy.load('vendor/jszip.min.js'); const z = new JSZip(), used = new Set(), map = new Map(), jobs = [];
    const safe = s => (s || 'Untitled').replace(/[\\/:*?"<>|#^\[\]\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
    const pathFor = n => { const dir = n.folderId ? this.folderPath(n.folderId).split(' / ').map(safe).join('/') + '/' : ''; let base = dir + safe(n.title || n.preview.slice(0, 40)), p = base + '.md', i = 2; while (used.has(p.toLowerCase())) p = base + ' ' + (i++) + '.md'; used.add(p.toLowerCase()); return p; };
    const notes = App.notes.filter(n => !n.trashedAt && !n.template && !n.locked), skipped = App.notes.filter(n => !n.trashedAt && !n.template && n.locked).length;
    for (const n of notes) map.set(n.id, pathFor(n));
    let done = 0;
    for (const n of notes) {
      const doc = await DB.getDoc(n.id); if (!doc || !doc.pages) continue; const path = map.get(n.id), up = '../'.repeat(path.split('/').length - 1), imgMap = {}; let body = '';
      for (let i = 0; i < doc.pages.length; i++) {
        const p = doc.pages[i], root = document.createElement('div'); root.innerHTML = SAN.clean(p.html || '');
        for (const el of root.querySelectorAll('img[data-blob],video[data-blob]')) {
          const id = el.dataset.blob, b = await DB.getBlob(id, null); if (!b) continue; const ext = ((b.type || '').split('/')[1] || 'bin').replace(/[^\w]/g, '').replace('jpeg', 'jpg').slice(0, 5);
          z.file('assets/' + id + '.' + ext, b); imgMap[id] = encodeURI(up + 'assets/' + id + '.' + ext);
        }
        let md = htmlToText(root.innerHTML, true, imgMap);
        if (p.strokes && p.strokes.length) {
          try { const c = await Render.pageCanvas(p, { scale: 1.5, key: null, text: false }); const fn = 'assets/' + n.id.slice(0, 8) + '-p' + (i + 1) + '.png'; z.file(fn, await Render.toBlob(c)); md += '\n\n![Handwriting, page ' + (i + 1) + '](' + encodeURI(up + fn) + ')'; } catch (e) { /* skip image */ }
          const t = ((p.inkText || '') + ' ' + (p.inkIdx || '')).trim(); if (t) md += '\n\n> Handwriting: ' + t.replace(/\s+/g, ' ');
        }
        body += (i ? '\n\n---\n\n' : '') + md.trim();
      }
      body = body.replace(/\]\(quillix:note\/([\w-]+)\)/g, (m, id) => map.has(id) ? '](' + encodeURI(up + map.get(id)) + ')' : '](#)');
      const fm = ['---', 'title: ' + JSON.stringify(n.title || ''), 'created: ' + new Date(n.created || Date.now()).toISOString(), 'modified: ' + new Date(n.modified || Date.now()).toISOString(), n.tags && n.tags.length ? 'tags: [' + n.tags.join(', ') + ']' : null, n.folderId ? 'folder: ' + JSON.stringify(this.folderPath(n.folderId)) : null, '---', ''].filter(x => x !== null).join('\n');
      z.file(path, fm + '\n' + (n.title ? '# ' + n.title + '\n\n' : '') + body + '\n'); done++;
    }
    const blob = await z.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    await Platform.deliver(blob, 'Quillix-Note-markdown-' + new Date().toISOString().slice(0, 10) + '.zip', 'Quillix Note notes');
    UI.toast('Exported ' + done + ' note(s)' + (skipped ? '. ' + skipped + ' locked note(s) were left out' : ''), 6000);
    return { done, skipped };
  },
});
