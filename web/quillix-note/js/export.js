/* Quillix Note rendering, import (PDF/image), handwriting recognition, export. Globals: Lazy, Platform, Render, Importer, HW, Exporter */

const Lazy = {
  _p: {},
  load(src) {
    if (!this._p[src]) this._p[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete this._p[src]; rej(new Error('Could not load ' + src)); }; document.head.appendChild(s); });
    return this._p[src];
  },
};

const Platform = {
  blobToB64: b => new Promise(res => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(b); }),
  async saveFile(blob, name) {
    if (window.QuillixNative && QuillixNative.saveFile) { QuillixNative.saveFile(name, blob.type || 'application/octet-stream', await this.blobToB64(blob)); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  },
  canShare(blob, name) { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([blob], name, { type: blob.type })] })) || !!(window.QuillixNative && QuillixNative.shareFile); } catch (e) { return false; } },
  async share(blob, name, title) {
    if (window.QuillixNative && QuillixNative.shareFile) { QuillixNative.shareFile(name, blob.type || 'application/octet-stream', await this.blobToB64(blob)); return; }
    try { await navigator.share({ files: [new File([blob], name, { type: blob.type })], title }); } catch (e) { if (e.name !== 'AbortError') throw e; }
  },
  async deliver(blob, name, title) {
    if (this.canShare(blob, name)) UI.sheet('Export ready', [{ label: 'Share…', icon: 'share', onClick: () => this.share(blob, name, title) }, { label: 'Save to device', icon: 'download', onClick: () => this.saveFile(blob, name) }]);
    else { await this.saveFile(blob, name); UI.toast('Saved ' + name); }
  },
};

/* ---------------- page rendering (template + typed text + ink) to a canvas ---------------- */
const Render = {
  PAD: { def: [40, 28, 40, 28], lined: [40, 28, 40, 68], todo: [40, 28, 40, 70], cornell: [100, 28, 40, 28], planner: [76, 28, 40, 84] },
  async loadBgImage(page, key) {
    if (!page.bg || page._bgImg) return;
    const b = await DB.getBlob(page.bg, key); if (!b) return;
    const u = URL.createObjectURL(b);
    page._bgImg = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = u; });
  },
  async blobDataURL(id, key) { const b = await DB.getBlob(id, key); return b ? 'data:' + (b.type || 'image/png') + ';base64,' + await Platform.blobToB64(b) : null; },
  async xhtml(html, key) {
    const holder = document.createElement('div'); holder.innerHTML = SAN.clean(html || '');
    holder.querySelectorAll('video').forEach(v => { const p = document.createElement('p'); p.textContent = '[Video]'; v.replaceWith(p); });
    for (const img of holder.querySelectorAll('img[data-blob]')) { const d = await this.blobDataURL(img.dataset.blob, key); if (d) img.setAttribute('src', d); else img.remove(); }
    return new XMLSerializer().serializeToString(holder);
  },
  async drawText(ctx, page, W, H, s, key, textColor, live = false, opts = null) {
    if (!page.html || !page.html.replace(/<[^>]*>/g, '').trim() && !/<img|<table|<hr/.test(page.html)) return;
    const pad = this.PAD[page.tpl] || this.PAD.def, ink = Templates.inkColor(page, textColor, live);
    const body = await this.xhtml(page.html, key), ns = noteStyle(opts), fs = ns.fs, q = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" class="T" style="--ink:${ink};--fs:${fs}px;--lh:${ns.lh};${ns.ff ? '--ff:' + q(ns.ff) + ';' : ''}box-sizing:border-box;width:${W}px;padding:${pad[0]}px ${pad[1]}px ${pad[2]}px ${pad[3]}px"><style>${TEXT_CSS}</style>${body}</div></foreignObject></svg>`;
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('text render failed')); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    ctx.drawImage(img, 0, 0, W * s, H * s);
  },
  async pageCanvas(page, o = {}) {
    const W = page.w || (window.Editor && Editor.PAGE_W) || 600, s = o.scale || 1, H = page.h;
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * s)); c.height = Math.max(1, Math.round(H * s));
    const ctx = c.getContext('2d');
    await this.loadBgImage(page, o.key);
    if (o.paper !== false) Templates.draw(ctx, page, W, H, s, !!o.live); else { ctx.clearRect(0, 0, c.width, c.height); }
    if (o.text !== false) { try { await this.drawText(ctx, page, W, H, s, o.key, o.textColor, !!o.live, o.opts); } catch (e) { /* text optional */ } }
    if (o.ink !== false && page.strokes.length) { ctx.save(); ctx.scale(s, s); for (const st of page.strokes) InkTools.drawStroke(ctx, st); ctx.restore(); }
    return c;
  },
  toBlob: (c, type = 'image/png', q) => canvasBlob(c, type, q),
};

/* ---------------- import ---------------- */
const Importer = {
  async pdf(file, noteId, key, progress) {
    await Lazy.load('vendor/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      progress && progress(`Importing page ${i} of ${pdf.numPages}…`);
      const pg = await pdf.getPage(i), v1 = pg.getViewport({ scale: 1 }), W = v1.width > v1.height ? Editor.LAND_W : Editor.PAGE_W, vp = pg.getViewport({ scale: (W * 2) / v1.width });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      const blob = await Render.toBlob(c, 'image/jpeg', 0.88), id = 'bg-' + DB.uid().replace(/[^\w]/g, '').slice(0, 20);
      await DB.putBlob(id, noteId, blob, key);
      let txt = ''; try { const tc = await pg.getTextContent(); txt = tc.items.map(t => t.str).join(' ').replace(/\s+/g, ' ').slice(0, 20000); } catch (e) { /* ignore */ }
      pages.push(Editor.newPage('blank', 'white', Object.assign({ h: Math.round(W * v1.height / v1.width), bg: id, srcText: txt }, W !== Editor.PAGE_W ? { w: W } : {})));
    }
    return pages;
  },
  async image(file, noteId, key) {
    const blob = await Editor.shrinkImage(file, 2000);
    const u = URL.createObjectURL(blob);
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; }); URL.revokeObjectURL(u);
    const W = im.naturalWidth > im.naturalHeight ? Editor.LAND_W : Editor.PAGE_W;
    const id = 'bg-' + DB.uid().replace(/[^\w]/g, '').slice(0, 20); await DB.putBlob(id, noteId, blob, key);
    return Editor.newPage('blank', 'white', Object.assign({ h: Math.max(200, Math.min(4000, Math.round(W * im.naturalHeight / im.naturalWidth))), bg: id }, W !== Editor.PAGE_W ? { w: W } : {}));
  },
};

/* ---------------- handwriting recognition ----------------
   1) The app's own on-device reader: Android uses Google ML Kit Digital Ink Recognition (each language's model is
      downloaded once, about 20 MB), Windows uses its built-in handwriting recogniser. The writing never leaves the device.
   2) Otherwise (a plain browser): AI vision when set up and allowed, then bundled Tesseract (offline, English, printed text). */
const HW = {
  LANGS: [['en', 'English'], ['zh', '中文（简体）'], ['ja', '日本語']],
  langName(l) { const f = this.LANGS.find(x => x[0] === l); return f ? f[1] : l; },
  langs() { const l = ((window.App && App.prefs && App.prefs.inkLangs) || ['en']).filter(x => this.LANGS.some(y => y[0] === x)); return l.length ? l : ['en']; },
  native() { return !!(window.QuillixNative && QuillixNative.recognizeInk); },
  onWindows() { return !!(window.QuillixNative && QuillixNative.platform === 'windows'); },
  /* what produced an index, so pages are read again when the reader or the languages change */
  engine() { return (this.native() ? 'n1' : 't1') + ':' + this.langs().join(','); },
  /* strokes grouped into lines of writing, top to bottom; each line keeps the order the strokes were written in */
  lines(strokes) {
    const items = strokes.map((s, i) => ({ s, i, b: InkTools.bbox(s) })).filter(x => x.s.pts && x.s.pts.length).sort((a, b) => (a.b[1] + a.b[3]) - (b.b[1] + b.b[3]));
    const L = [];
    for (const it of items) {
      const cy = (it.b[1] + it.b[3]) / 2, ih = it.b[3] - it.b[1];
      const l = L.find(l => { const ov = Math.min(l.b[3], it.b[3]) - Math.max(l.b[1], it.b[1]), lh = l.b[3] - l.b[1]; return (cy > l.b[1] && cy < l.b[3]) || ov > 0.5 * Math.max(4, Math.min(ih, lh)); });
      if (l) { l.items.push(it); l.b = [Math.min(l.b[0], it.b[0]), Math.min(l.b[1], it.b[1]), Math.max(l.b[2], it.b[2]), Math.max(l.b[3], it.b[3])]; }
      else L.push({ items: [it], b: it.b.slice() });
    }
    // a dot or accent that sits apart (the dot of an i, a tittle, a short dash) belongs to the nearest line, preferring
    // the line below it, instead of becoming a line of its own
    const hs = L.map(l => l.b[3] - l.b[1]).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)] || 0;
    for (const l of L.slice().sort((a, b) => (a.b[3] - a.b[1]) - (b.b[3] - b.b[1]))) {
      if (L.length < 2 || l.b[3] - l.b[1] >= 0.45 * med || l.items.length > 2) continue;
      let best = null, bd = Infinity;
      for (const o of L) { if (o === l) continue; const below = o.b[1] >= l.b[3] - 1, gap = Math.max(0, o.b[1] - l.b[3], l.b[1] - o.b[3]) * (below ? 0.6 : 1); if (gap < bd) { bd = gap; best = o; } }
      if (best && bd < 0.8 * med) { best.items.push(...l.items); best.b = [Math.min(best.b[0], l.b[0]), Math.min(best.b[1], l.b[1]), Math.max(best.b[2], l.b[2]), Math.max(best.b[3], l.b[3])]; L.splice(L.indexOf(l), 1); }
    }
    return L.sort((a, b) => a.b[1] - b.b[1]).map(l => l.items.sort((a, b) => a.i - b.i).map(x => x.s));
  },
  payload(strokes, lang, download) {
    const r = v => Math.round(v * 10) / 10;
    return JSON.stringify({ lang, download: !!download, lines: this.lines(strokes).map(l => l.map(s => ({ pts: (s.pts.length > 1 ? s.pts : [s.pts[0], s.pts[0]]).map(p => [r(p[0]), r(p[1])]) }))) });
  },
  /* plain words for the errors the app's reader can give */
  why(e, lang) {
    const m = String(e && e.message || e || ''), n = this.langName(lang);
    if (/missing/.test(m)) return this.onWindows() ? n + ' handwriting is not set up in Windows yet. In Windows Settings › Time & language › Language & region, add ' + (lang === 'zh' ? 'Chinese (Simplified, China)' : lang === 'ja' ? 'Japanese' : 'English (United States)') + ', then open its Language options and add Handwriting.' : 'The ' + n + ' handwriting reader is not on this phone yet.';
    if (/download/.test(m)) return 'The ' + n + ' handwriting reader downloads once (about 20 MB). Connect to the internet and try again.';
    if (/unsupported/.test(m)) return n + ' handwriting is not supported here.';
    return m || 'Handwriting recognition failed';
  },
  /* the app's reader, with a time limit so a stuck download never blocks anything */
  async viaNative(strokes, lang, download) {
    const p = Promise.resolve(QuillixNative.recognizeInk(this.payload(strokes, lang, download)));
    const t = new Promise((_, rej) => setTimeout(() => rej(new Error('Handwriting recognition took too long')), download ? 200000 : 60000));
    return String(await Promise.race([p, t]) || '').split('\n').map(s => s.trim()).join('\n').trim();
  },
  /* which languages are ready on this device: {en: true, zh: false, ja: false} (null when there is no app reader) */
  async ready() { if (!this.native() || !QuillixNative.inkModels) return null; try { return await QuillixNative.inkModels(); } catch (e) { return null; } },
  /* on the phone, say so when a reader has to be downloaded first */
  async announce(lang) {
    if (this.onWindows()) return;
    const st = await this.ready(); if (st && st[lang] === false) UI.toast('Getting the ' + this.langName(lang) + ' handwriting reader (about 20 MB, only once)…', 20000);
  },
  /* black-on-white bitmap of the given strokes, capped to a size AI vision models accept */
  canvas(strokes) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const s of strokes) { const b = InkTools.bbox(s); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
    const pad = 24, w = x1 - x0 + 2 * pad, hh = y1 - y0 + 2 * pad;
    const k = Math.min(3, Math.max(1.2, 1600 / Math.max(1, w)), 1800 / Math.max(w, hh));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k));
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(k, k); ctx.translate(pad - x0, pad - y0);
    for (const s of strokes) InkTools.drawStroke(ctx, Object.assign({}, s, { a: 1, tool: 'ballpoint', color: '#000', w: Math.max(3.5, Math.min(s.w || 3, 6)) }));
    return c;
  },
  /* AI vision, when set up and allowed. Returns null to fall back to offline OCR. */
  async viaAI(canvas, prompt, system) {
    const c = await AI.cfg(); if (!AI.ready(c) || c.inkAI === false) return null;
    if (!await AI.ensure(!!(window.Editor && Editor.note && Editor.note.locked))) return null;
    try { return await AI.call(system, [AI.imageBlock(canvas), { type: 'text', text: prompt }], 1500); }
    catch (e) { UI.toast('AI could not read it (' + (e.message || e) + '). Using offline recognition.', 6000); return null; }
  },
  async ocr(canvas) {
    await Lazy.load('vendor/tesseract/tesseract.min.js');
    if (!this._w) this._w = await Tesseract.createWorker('eng', 1, { workerPath: new URL('vendor/tesseract/worker.min.js', location.href).href, corePath: new URL('vendor/tesseract/', location.href).href, langPath: new URL('vendor/tesseract/lang', location.href).href, gzip: !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()), workerBlobURL: false , cacheMethod: QX.web ? 'none' : 'write'});
    const r = await this._w.recognize(canvas);
    return r.data.text || '';
  },
  /* order: the app's own reader, then AI vision (optional), then bundled offline Tesseract (English only) */
  async recognize(strokes, lang) {
    lang = lang || this.langs()[0];
    if (this.native()) { await this.announce(lang); return this.viaNative(strokes, lang, true); }
    const c = this.canvas(strokes);
    const ai = await this.viaAI(c, 'Transcribe all of the handwriting in this image exactly as written, keeping line breaks. The writing is in ' + (lang === 'zh' ? 'Simplified Chinese' : lang === 'ja' ? 'Japanese' : 'English') + '. Write maths as plain text (for example 12 + 7 =). If nothing is legible, reply with nothing.', 'You transcribe handwriting from images. Output only the transcription, no commentary.');
    if (ai != null) return ai;
    if (lang !== 'en') throw new Error(this.langName(lang) + ' handwriting is read by the Quillix Note app on Android and Windows (or by AI when it is set up).');
    return this.ocr(c);
  },
  async recognizeBlob(blob) {
    const u = URL.createObjectURL(blob);
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
      const k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(im, 0, 0, c.width, c.height);
      const ai = await this.viaAI(c, 'Extract all of the text in this image, keeping the reading order and line breaks. If there is no text, reply with nothing.', 'You extract text from images. Output only the text, no commentary.');
      return ai != null ? ai : this.ocr(c);
    } finally { URL.revokeObjectURL(u); }
  },
};

/* ---------------- text conversion ---------------- */
function htmlToText(html, md, imgMap) {
  const root = document.createElement('div'); root.innerHTML = SAN.clean(html || '');
  let out = '';
  const inl = n => {
    if (n.nodeType === 3) return n.textContent.replace(/ /g, ' ');
    if (n.nodeType !== 1) return '';
    const t = n.tagName.toLowerCase(); let s = Array.from(n.childNodes).map(inl).join('');
    if (t === 'br') return '\n'; if (t === 'video') return '[video' + (md && imgMap && imgMap[n.dataset.blob] ? '](' + imgMap[n.dataset.blob] + ')' : ']'); if (!md) return t === 'img' ? '[image]' : s;
    if (t === 'b' || t === 'strong' || (n.style && /bold|[6-9]00/.test(n.style.fontWeight))) s = s.trim() ? '**' + s.trim() + '** ' : s;
    if (t === 'i' || t === 'em' || (n.style && n.style.fontStyle === 'italic')) s = s.trim() ? '*' + s.trim() + '* ' : s;
    if (t === 'a') s = '[' + s + '](' + n.getAttribute('href') + ')';
    if (t === 'img') s = '![image]' + (imgMap && imgMap[n.dataset.blob] ? '(' + imgMap[n.dataset.blob] + ')' : '');
    return s;
  };
  const block = (n, ind = '') => {
    if (n.nodeType === 3) { if (n.textContent.trim()) out += n.textContent + '\n'; return; }
    if (n.nodeType !== 1) return;
    const t = n.tagName.toLowerCase();
    if (/^h[1-3]$/.test(t)) out += (md ? '#'.repeat(+t[1]) + ' ' : '') + inl(n).trim() + '\n\n';
    else if (t === 'ul' || t === 'ol') {
      let i = 1; for (const li of n.children) {
        const mark = n.classList.contains('todo') ? (li.classList.contains('done') ? '[x] ' : '[ ] ') : '';
        const sub = Array.from(li.childNodes).filter(c => c.nodeType === 1 && /^(ul|ol)$/i.test(c.tagName));
        const own = Array.from(li.childNodes).filter(c => !sub.includes(c)).map(inl).join('').trim();
        out += ind + (t === 'ol' ? (i++) + '. ' : md || mark ? '- ' : '• ') + mark + own + '\n'; sub.forEach(sn => block(sn, ind + '  '));
      }
      if (!ind) out += '\n';
    } else if (t === 'table') {
      Array.from(n.rows).forEach((r, ri) => { out += '| ' + Array.from(r.cells).map(c => inl(c).replace(/\n/g, ' ').trim()).join(' | ') + ' |\n'; if (md && ri === 0) out += '|' + Array.from(r.cells).map(() => ' --- ').join('|') + '|\n'; }); out += '\n';
    } else if (t === 'hr') out += (md ? '---' : '----------') + '\n\n';
    else if (t === 'blockquote') out += (md ? '> ' : '') + inl(n).trim() + '\n\n';
    else if (t === 'div' || t === 'p') {
      if (Array.from(n.children).some(c => /^(div|p|ul|ol|table|h[1-3]|blockquote|hr)$/i.test(c.tagName))) Array.from(n.childNodes).forEach(c => block(c, ind));
      else out += inl(n).replace(/\n+$/, '') + '\n';
    } else out += inl(n) + '\n';
  };
  Array.from(root.childNodes).forEach(c => block(c));
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------------- export ---------------- */
const Exporter = {
  safe: t => (t || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60),
  async run(note, doc, key, fmt) {
    const name = this.safe(note.title), pages = doc.pages;
    const toast = m => UI.toast(m, 4000);
    toast('Exporting…');
    if (fmt === 'pdf') {
      await Lazy.load('vendor/jspdf.umd.min.js'); const { jsPDF } = window.jspdf; const k = 595.28 / Editor.PAGE_W; let pdf;
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i], c = await Render.pageCanvas(p, { scale: 2, key, textColor: doc.textColor, opts: doc.opts }), w = (p.w || Editor.PAGE_W) * k, h = p.h * k, ori = w > h ? 'l' : 'p';
        if (!pdf) pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation: ori, compress: true }); else pdf.addPage([w, h], ori);
        pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h);
        const txt = htmlToText(p.html) + ' ' + (p.srcText || '') + ' ' + (p.inkText || '');   // invisible layer so the PDF is searchable
        if (txt.trim()) { try { pdf.setFontSize(8); const lines = pdf.splitTextToSize(txt.slice(0, 6000), w - 40); pdf.text(lines.slice(0, Math.floor((h - 40) / 9)), 20, 24, { renderingMode: 'invisible' }); } catch (e) { /* ignore */ } }
      }
      return Platform.deliver(pdf.output('blob'), name + '.pdf', note.title);
    }
    if (fmt === 'png') {
      if (pages.length === 1) return Platform.deliver(await Render.toBlob(await Render.pageCanvas(pages[0], { scale: 2.4, key, textColor: doc.textColor, opts: doc.opts })), name + '.png', note.title);
      await Lazy.load('vendor/jszip.min.js'); const z = new JSZip();
      for (let i = 0; i < pages.length; i++) z.file(`${name}-${i + 1}.png`, await Render.toBlob(await Render.pageCanvas(pages[i], { scale: 2.4, key, textColor: doc.textColor, opts: doc.opts })));
      return Platform.deliver(await z.generateAsync({ type: 'blob' }), name + '-images.zip', note.title);
    }
    if (fmt === 'pptx') {
      await Lazy.load('vendor/pptxgen.bundle.js');
      const pp = new PptxGenJS(), first = pages[0], ar = (first.w || Editor.PAGE_W) / first.h;
      const LW = ar >= 1 ? 10 : 7.5 * ar, LH = ar >= 1 ? 10 / ar : 7.5;          // slide shaped like the first page, in inches
      pp.defineLayout({ name: 'QUILLIX', width: LW, height: LH }); pp.layout = 'QUILLIX'; pp.title = note.title || 'Untitled';
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i], c = await Render.pageCanvas(p, { scale: 2, key, textColor: doc.textColor, opts: doc.opts }), pwid = p.w || Editor.PAGE_W;
        const sc = Math.min(LW / pwid, LH / p.h), iw = pwid * sc, ih = p.h * sc, slide = pp.addSlide();
        slide.background = { color: 'FFFFFF' };
        slide.addImage({ data: c.toDataURL('image/jpeg', 0.92), x: (LW - iw) / 2, y: (LH - ih) / 2, w: iw, h: ih });
        const notes = [htmlToText(p.html), p.inkText, p.srcText].filter(Boolean).join('\n\n'); if (notes.trim()) slide.addNotes(notes.slice(0, 8000));
      }
      return Platform.deliver(await pp.write({ outputType: 'blob' }), name + '.pptx', note.title);
    }
    if (fmt === 'txt' || fmt === 'md') {
      const md = fmt === 'md', body = pages.map(p => htmlToText(p.html, md) + (p.inkText ? '\n\n' + (md ? '> Handwriting: ' : 'Handwriting: ') + p.inkText : '')).filter(Boolean).join(md ? '\n\n---\n\n' : '\n\n');
      return Platform.deliver(new Blob([(md ? '# ' + (note.title || 'Untitled') + '\n\n' : (note.title || 'Untitled') + '\n\n') + body + '\n'], { type: 'text/plain;charset=utf-8' }), name + '.' + fmt, note.title);
    }
    if (fmt === 'html') {
      let out = '';
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i]; const body = await Render.xhtml(p.html, key);
        let ink = '';
        if (p.strokes.length || p.bg) { const c = await Render.pageCanvas(p, { scale: 1.6, key, text: false }); ink = `<img class="ink" alt="Handwriting, page ${i + 1}" src="${c.toDataURL('image/png')}">`; }
        const ns = noteStyle(doc.opts); out += `<section style="color:${Templates.inkColor(p, doc.textColor, false)};font-size:${ns.fs}px;line-height:${ns.lh}${ns.ff ? ';font-family:' + ns.ff.replace(/"/g, "'") : ''}">${ink}${body}</section>`;
      }
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${(note.title || 'Untitled').replace(/[<>&]/g, '')}</title><style>body{font:18px/1.6 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#1a1a1a}section{margin:0 0 32px;padding-bottom:24px;border-bottom:1px solid #ddd}img{max-width:100%}${TEXT_CSS.replace(/\.T(?![\w-])/g, 'section')}</style></head><body><h1>${(note.title || 'Untitled').replace(/[<>&]/g, '')}</h1>${out}</body></html>`;
      return Platform.deliver(new Blob([html], { type: 'text/html' }), name + '.html', note.title);
    }
    if (fmt === 'docx') return Platform.deliver(await this.docx(note, pages, key, doc.textColor), name + '.docx', note.title);
    if (fmt === 'quillix') { await Lazy.load('vendor/jszip.min.js'); return Platform.deliver(await DB.exportAll([note.id]), name + '.quillix', note.title); }
  },

  /* Word: typed text with basic formatting, plus an image of the page whenever it has handwriting or an imported background. */
  async docx(note, pages, key, textColor) {
    await Lazy.load('vendor/jszip.min.js');
    const z = new JSZip(), rels = [], esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let media = 0, body = '';
    const addImg = async (blob, wEmu, hEmu, ext) => {
      const n = ++media, rid = 'rImg' + n; z.file(`word/media/img${n}.${ext}`, blob); rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${n}.${ext}"/>`);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${wEmu}" cy="${hEmu}"/><wp:docPr id="${n}" name="Image ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="img${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };
    const run = (txt, f) => txt ? `<w:r><w:rPr>${f.b ? '<w:b/>' : ''}${f.i ? '<w:i/>' : ''}${f.u ? '<w:u w:val="single"/>' : ''}${f.s ? '<w:strike/>' : ''}${f.c ? `<w:color w:val="${f.c}"/>` : ''}${f.sz ? `<w:sz w:val="${f.sz}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(txt)}</w:t></w:r>` : '';
    const hex = c => { const m = /rgb\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('') : (/^#[0-9a-f]{6}$/i.test(c || '') ? c.slice(1) : null); };
    const inl = async (n, f) => {
      if (n.nodeType === 3) return run(n.textContent.replace(/ /g, ' '), f);
      if (n.nodeType !== 1) return '';
      const t = n.tagName.toLowerCase(), g = Object.assign({}, f);
      if (t === 'br') return '<w:r><w:br/></w:r>';
      if (t === 'img') { const b = n.dataset.blob && await DB.getBlob(n.dataset.blob, key); if (!b) return ''; const im = await createImageBitmap(b); const wpx = Math.min(560, im.width), hpx = Math.round(wpx * im.height / im.width); return addImg(b, wpx * 9525, hpx * 9525, b.type.includes('png') ? 'png' : 'jpeg'); }
      if (t === 'b' || t === 'strong') g.b = 1; if (t === 'i' || t === 'em') g.i = 1; if (t === 'u') g.u = 1; if (t === 's' || t === 'strike') g.s = 1;
      const st = n.style || {}; if (/bold|[6-9]00/.test(st.fontWeight)) g.b = 1; if (st.fontStyle === 'italic') g.i = 1; if (/underline/.test(st.textDecorationLine || st.textDecoration)) g.u = 1; if (/line-through/.test(st.textDecorationLine || st.textDecoration)) g.s = 1;
      const c = hex(st.color); if (c) g.c = c;
      let o = ''; for (const ch of n.childNodes) o += await inl(ch, g); return o;
    };
    const para = (runs, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ''}${o.ind ? `<w:ind w:left="${o.ind}"/>` : ''}${o.al ? `<w:jc w:val="${o.al}"/>` : ''}</w:pPr>${runs}</w:p>`;
    const block = async (n, ind = 0) => {
      if (n.nodeType === 3) return n.textContent.trim() ? para(run(n.textContent, {})) : '';
      if (n.nodeType !== 1) return '';
      const t = n.tagName.toLowerCase(), al = { center: 'center', right: 'right' }[n.style && n.style.textAlign];
      if (/^h[1-3]$/.test(t)) return para(await inl(n, { b: 1 }), { style: 'Heading' + t[1] });
      if (t === 'ul' || t === 'ol') {
        let o = '', i = 1; for (const li of n.children) {
          const mark = n.classList.contains('todo') ? (li.classList.contains('done') ? '☑ ' : '☐ ') : (t === 'ol' ? (i++) + '. ' : '• ');
          const sub = Array.from(li.childNodes).filter(c => c.nodeType === 1 && /^(ul|ol)$/i.test(c.tagName)); let r = run(mark, {});
          for (const c of li.childNodes) if (!sub.includes(c)) r += await inl(c, {}); o += para(r, { ind: 360 + ind });
          for (const sn of sub) o += await block(sn, ind + 360);
        } return o;
      }
      if (t === 'table') { let o = '<w:tbl><w:tblPr><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:color="999999"/>`).join('') + '</w:tblBorders><w:tblW w:w="5000" w:type="pct"/></w:tblPr>'; for (const r of n.rows) { o += '<w:tr>'; for (const c of r.cells) o += '<w:tc>' + para(await inl(c, {})) + '</w:tc>'; o += '</w:tr>'; } return o + '</w:tbl>' + para(''); }
      if (t === 'hr') return para('<w:r><w:t>——————</w:t></w:r>');
      if ((t === 'div' || t === 'p' || t === 'blockquote') && Array.from(n.children).some(c => /^(div|p|ul|ol|table|h[1-3]|blockquote|hr)$/i.test(c.tagName))) { let o = ''; for (const c of n.childNodes) o += await block(c, ind); return o; }
      return para(await inl(n, {}), { al, ind });
    };
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i], root = document.createElement('div'); root.innerHTML = SAN.clean(p.html || '');
      if (i) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      if (i === 0) body += para(run(note.title || 'Untitled', { b: 1, sz: 40 }), { style: 'Title' });
      for (const c of root.childNodes) body += await block(c);
      if (p.strokes.length || p.bg) { const c = await Render.pageCanvas(p, { scale: 1.6, key, text: !!p.bg ? false : false }); const wE = 5760720, hE = Math.round(wE * p.h / (p.w || Editor.PAGE_W)); body += para(await addImg(await Render.toBlob(c), wE, Math.min(hE, 8200000), 'png')); }
    }
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    rels.push('<Relationship Id="rSty" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>');
    const sty = (id, name, sz, b) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr>${b ? '<w:b/>' : ''}<w:sz w:val="${sz}"/></w:rPr></w:style>`;
    z.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:color w:val="' + String(textColor || Templates.defaultColor()).replace('#', '') + '"/><w:sz w:val="22"/></w:rPr></w:style>' + sty('Title', 'Title', 44, 1) + sty('Heading1', 'heading 1', 36, 1) + sty('Heading2', 'heading 2', 30, 1) + sty('Heading3', 'heading 3', 26, 1) + '</w:styles>');
    z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.join('') + '</Relationships>');
    z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
    return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  },
};
