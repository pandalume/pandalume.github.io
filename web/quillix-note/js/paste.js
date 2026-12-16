/* Quillix Note: pasting formatted text (global: Paste).
   What other apps put on the clipboard, turned into Quillix's own formatting:
   - AI chat apps' copy buttons (ChatGPT, Claude, Gemini, Venice...) and many text apps copy Markdown as plain text
     (**bold**, # headings, - lists, | tables |, ``` code): it is turned into real formatting instead of showing the marks.
   - Text selected on a web page comes with the page's look written into every element (on a dark page: near-white text
     on a dark background, which pasted onto a light note was invisible). The meaning is kept (bold, italic, underline,
     strike, headings, lists, checklists, quotes, code, tables, links, real colours such as red text or a yellow
     highlight); the page's own fonts, sizes, greys and backgrounds are left behind, so it takes on the note's look.
   - Word: its lists are paragraphs with drawn bullets; they become real lists (nested levels kept). Excel: the cells'
     formatting lives in a style sheet; it is kept on the table. Google Docs: everything sits inside a "not bold" bold.
   - Rows of text separated by tabs (spreadsheets that copy plain text only) become a table.
   - Copying inside Quillix marks the copy, so pasting it back keeps everything as it was.
   Ctrl+Shift+V (and a pasted plain text that is not Markdown) stays plain text. Everything still goes through SAN. */
const Paste = {
  MARK: '<!--quillix-clip-->',

  /* {html, text} from the clipboard -> {html, how} to insert, or {text} to leave as plain text */
  convert(html, text, opts = {}) {
    html = html || ''; text = text || '';
    if (opts.plain) return { text };
    if (html && html.includes(this.MARK)) return { html: SAN.clean(html), how: 'quillix' };
    if (html && /<[a-z!]/i.test(html)) {
      const how = /urn:schemas-microsoft-com:office:excel|ProgId content=Excel/i.test(html) ? 'excel' : /urn:schemas-microsoft-com:office:word|class=["']?Mso|mso-list/i.test(html) ? 'word' : /docs-internal-guid/.test(html) ? 'gdocs' : 'web';
      const out = this.fromHTML(html, how);
      // some apps wrap their Markdown in a bit of HTML: no formatting in the HTML, Markdown in the text
      if (!/<(b|strong|i|em|u|s|h[1-6]|ul|ol|table|pre|code|blockquote|a|hr|sup|sub)\b/i.test(out) && this.isMarkdown(text)) return { html: this.fromMarkdown(text), how: 'markdown' };
      if (out.replace(/<[^>]*>/g, '').trim() || /<(img|table|hr)\b/i.test(out)) return { html: out, how };
    }
    if (!text) return { text };
    if (this.isTable(text)) return { html: this.fromTable(text), how: 'table' };
    if (this.isMarkdown(text)) return { html: this.fromMarkdown(text), how: 'markdown' };
    return { text };
  },

  /* ---------- Markdown ---------- */
  isMarkdown(t) {
    if (!t || t.length > 400000) return false;
    const L = t.split(/\r?\n/);
    let strong = 0, list = 0;
    if (/(\*\*|__)(?=\S)[\s\S]+?\S\1/.test(t)) strong++;                                   // **bold** or __bold__
    if (/(^|[\s(])(\*|_)(?=[^\s*_])[^*_\n]+?[^\s*_]\2(?=[\s.,;:!?)]|$)/m.test(t) && /[a-z]{2}/i.test(t)) list++;   // *italic*
    if (/^```/m.test(t) || /^~~~/m.test(t)) strong++;
    if (/`[^`\n]+`/.test(t)) list++;
    if (/\[[^\]\n]+\]\((https?:|mailto:)[^)\s]+\)/.test(t)) strong++;
    if (/~~(?=\S)[^~\n]+\S~~/.test(t)) strong++;
    for (const l of L) {
      if (/^#{1,6}\s+\S/.test(l)) strong++;
      else if (/^\s*[-*+]\s+\[[ xX]\]\s/.test(l)) strong++;
      else if (/^\s*\|.*\|\s*$/.test(l) && L.some(x => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(x))) strong++;
      else if (/^\s*([-*+]|\d{1,3}[.)])\s+\S/.test(l)) list++;
      else if (/^>\s?\S/.test(l)) list++;
      else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) list++;
    }
    return strong >= 1 || list >= 2;
  },
  fromMarkdown(t) {
    const src = t.replace(/\r\n?/g, '\n').replace(/^(\s*)(\d{1,3})\)(\s)/gm, '$1$2.$3');   // 1) lists, as chat apps write them
    let html;
    if (window.marked && marked.parse) html = marked.parse(src, { gfm: true, breaks: true, async: false });
    else html = src.split('\n').map(l => '<div>' + l.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</div>').join('');
    return this.fromHTML(html, 'markdown');
  },

  /* plain text of several lines as lines of the note (the browser's own paste wrote a fixed font size into each line) */
  plainHTML(t) {
    const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\t/g, '    ').replace(/ {2}/g, ' &nbsp;');
    return t.replace(/\r\n?/g, '\n').split('\n').map(l => '<div>' + (esc(l) || '<br>') + '</div>').join('');
  },

  /* ---------- rows of text with tabs ---------- */
  isTable(t) {
    const L = t.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
    if (L.length < 2) return false;
    const n = (L[0].match(/\t/g) || []).length;
    return n >= 1 && L.every(l => (l.match(/\t/g) || []).length === n);
  },
  fromTable(t) {
    const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const rows = t.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(l => '<tr>' + l.split('\t').map(c => '<td>' + (esc(c.trim()) || '<br>') + '</td>').join('') + '</tr>');
    return '<table><tbody>' + rows.join('') + '</tbody></table><div><br></div>';
  },

  /* ---------- HTML from another app ---------- */
  fromHTML(html, how) {
    const doc = new DOMParser().parseFromString(html, 'text/html'), body = doc.body;
    if (how === 'excel' || how === 'word') this.inlineSheet(doc);
    if (how === 'word') this.wordLists(doc);
    // Google Docs wraps everything in a bold that is set to not bold
    body.querySelectorAll('b[id^="docs-internal-guid"]').forEach(b => this.unwrap(b));
    // maths written with KaTeX / MathJax: its TeX source, readable
    body.querySelectorAll('.katex, mjx-container, .MathJax').forEach(k => {
      const tex = k.querySelector('annotation[encoding="application/x-tex"]'); const s = doc.createElement('code');
      s.textContent = tex ? tex.textContent.trim() : (k.textContent || '').trim(); k.replaceWith(s);
    });
    body.querySelectorAll('.katex-mathml, [aria-hidden="true"].katex-html').forEach(e => e.remove());
    // task lists: a checkbox at the start of a list item
    body.querySelectorAll('li input[type="checkbox"]').forEach(cb => {
      const li = cb.closest('li'); if (!li) return;
      if (cb.checked || cb.hasAttribute('checked')) li.classList.add('done');
      li.dataset.todo = '1'; cb.remove();
    });
    body.querySelectorAll('ul, ol').forEach(l => { const items = [...l.children].filter(c => c.tagName === 'LI'); if (items.length && items.every(li => li.dataset.todo)) { const u = l.tagName === 'UL' ? l : this.retag(l, 'ul'); u.classList.add('todo'); } });
    body.querySelectorAll('li[data-todo]').forEach(li => li.removeAttribute('data-todo'));
    // tags Quillix does not have, as the nearest it has
    const map = { h4: 'h3', h5: 'h3', h6: 'h3', del: 's', strike: 's', ins: 'u', mark: 'span', cite: 'i', dfn: 'i', var: 'i', kbd: 'code', samp: 'code', tt: 'code', big: 'span', small: 'span', center: 'div', figcaption: 'div', caption: 'div', dt: 'div', dd: 'div', summary: 'div' };
    for (const [from, to] of Object.entries(map)) body.querySelectorAll(from).forEach(e => { const n = this.retag(e, to); if (from === 'mark') n.setAttribute('style', 'background-color:#fde047'); });
    // the look written into each element: its meaning kept, the rest left behind
    for (const el of [...body.querySelectorAll('*')]) this.restyle(el, how);
    // a list item holding a single paragraph (Google Docs, Markdown with blank lines): just the text
    body.querySelectorAll('li > p:only-child, td > p:only-child, th > p:only-child').forEach(p => this.unwrap(p));
    body.querySelectorAll('pre code').forEach(c => this.unwrap(c));
    body.querySelectorAll('span:not([style]):not([class])').forEach(s => this.unwrap(s));
    body.querySelectorAll('table').forEach(t => { if (!t.nextElementSibling) t.after(doc.createElement('div')); });
    body.querySelectorAll('table + div:empty').forEach(d => d.appendChild(doc.createElement('br')));
    return SAN.clean(body.innerHTML.replace(/<!--[\s\S]*?-->/g, ''));
  },
  unwrap(el) { const p = el.parentNode; if (!p) return; while (el.firstChild) p.insertBefore(el.firstChild, el); el.remove(); },
  retag(el, tag) {
    const n = el.ownerDocument.createElement(tag);
    for (const a of el.attributes) n.setAttribute(a.name, a.value);
    while (el.firstChild) n.appendChild(el.firstChild);
    el.replaceWith(n); return n;
  },
  wrap(el, tag) { const w = el.ownerDocument.createElement(tag); while (el.firstChild) w.appendChild(el.firstChild); el.appendChild(w); },

  /* a CSS colour as [r, g, b, a], or null */
  rgb(c) {
    if (!c) return null; c = c.trim().toLowerCase();
    if (/^(transparent|inherit|initial|currentcolor|windowtext|auto|none|unset)$/.test(c)) return null;
    const cv = this._cv || (this._cv = document.createElement('canvas').getContext('2d'));
    cv.fillStyle = '#010203'; cv.fillStyle = c; const v = cv.fillStyle;
    if (v === '#010203' && c !== '#010203') return null;
    let m = /^#([0-9a-f]{6})$/.exec(v); if (m) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
    m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(v); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null;
  },
  /* a colour someone chose (red text, a yellow highlight), not a page's black, white or grey */
  real(c, forBack) {
    const v = this.rgb(c); if (!v || v[3] < 0.3) return false;
    const [r, g, b] = v.map((x, i) => i < 3 ? x / 255 : x), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
    return s > 0.35 && (forBack ? l > 0.3 : l > 0.18 && l < 0.85);
  },
  restyle(el, how) {
    const tag = el.tagName.toLowerCase(), st = el.style;
    if (!el.getAttribute('style') && !el.getAttribute('color') && !el.getAttribute('align')) return;
    const fw = st.fontWeight, fs = st.fontStyle, td = (st.textDecorationLine || st.textDecoration || '') + ' ' + (el.style.getPropertyValue('text-decoration') || ''), va = st.verticalAlign;
    const isBold = /^(bold|bolder|[6-9]00)$/.test(fw), notBold = /^(normal|lighter|[1-4]00)$/.test(fw);
    const heading = /^(h[1-6]|th)$/.test(tag);
    // a site's own colours for code and links are its look, not a choice
    const color = !el.closest('code,pre,a,kbd,samp,h1,h2,h3,h4,h5,h6') && this.real(st.color || el.getAttribute('color')) ? (st.color || el.getAttribute('color')) : null;
    const inline = !/^(p|div|li|ul|ol|h[1-6]|blockquote|pre|table|tbody|thead|tr|td|th|body|section|article|header|footer|main|nav|aside)$/.test(tag);
    const backV = st.backgroundColor || (st.background && !/url\(/i.test(st.background) ? st.background.split(/\s+(?![^(]*\))/)[0] : '');
    const back = inline && this.real(backV, true) ? backV : null;
    const align = st.textAlign || el.getAttribute('align');
    const keepAlign = /^(center|right|justify)$/.test(align) && /^(p|div|h[1-3]|td|th|li)$/.test(tag);
    // the formatting the look carried
    if ((tag === 'b' || tag === 'strong') && notBold) { el.removeAttribute('style'); this.unwrap(el); return; }
    const kids = [];
    if (isBold && !heading && tag !== 'b' && tag !== 'strong') kids.push('b');
    if (/italic|oblique/.test(fs) && tag !== 'i' && tag !== 'em') kids.push('i');
    if (/underline/.test(td) && tag !== 'u' && tag !== 'a') kids.push('u');
    if (/line-through/.test(td) && tag !== 's') kids.push('s');
    if (va === 'super' && tag !== 'sup') kids.push('sup'); else if (va === 'sub' && tag !== 'sub') kids.push('sub');
    if ((tag === 'i' || tag === 'em') && /^normal$/.test(fs)) { el.removeAttribute('style'); this.unwrap(el); return; }
    const keep = [];
    if (color) keep.push('color:' + color);
    if (back) { keep.push('background-color:' + backV); const v = this.rgb(backV); if (!color && v && (v[0] * 0.299 + v[1] * 0.587 + v[2] * 0.114) > 150) keep.push('color:#111111'); }   // a light highlight stays readable on a dark page
    if (keepAlign) keep.push('text-align:' + align);
    el.removeAttribute('color'); el.removeAttribute('align'); el.removeAttribute('face'); el.removeAttribute('size');
    if (keep.length) el.setAttribute('style', keep.join(';')); else el.removeAttribute('style');
    if (/^(td|th|table|col|tr)$/.test(tag)) { el.removeAttribute('width'); el.removeAttribute('height'); }
    for (const k of kids.reverse()) this.wrap(el, k);
  },
  /* Excel and Word keep part of the formatting in a style sheet by class: written onto the cells */
  inlineSheet(doc) {
    const css = [...doc.querySelectorAll('style')].map(s => s.textContent).join('\n').replace(/<!--|-->/g, '');
    const rules = []; css.replace(/([^{}]+)\{([^}]*)\}/g, (_, sel, body) => { sel.split(',').forEach(s => { const m = /^\s*(?:[a-z]+)?\.([\w-]+)\s*$/i.exec(s); if (m) rules.push([m[1], body]); }); });
    for (const [cls, body] of rules) {
      const decl = body.split(';').map(d => d.trim()).filter(d => /^(font-weight|font-style|text-decoration|color|background|background-color|text-align)\s*:/i.test(d)).join(';');
      if (!decl) continue;
      doc.querySelectorAll('.' + CSS.escape(cls)).forEach(e => e.setAttribute('style', decl + ';' + (e.getAttribute('style') || '')));
    }
  },
  /* Word: list paragraphs (mso-list:lN levelM, with a drawn bullet or number) as real nested lists */
  wordLists(doc) {
    const isItem = p => p && p.nodeType === 1 && /mso-list:\s*l\d+\s+level\d+/i.test(p.getAttribute('style') || '');
    for (const p of [...doc.body.querySelectorAll('p')]) {
      if (!p.isConnected || !isItem(p) || isItem(p.previousElementSibling)) continue;
      // a run of list paragraphs
      const run = []; let n = p; while (isItem(n)) { run.push(n); n = n.nextElementSibling; }
      const root = doc.createElement('div'); p.before(root);
      const stack = [];   // [level, listElement]
      for (const it of run) {
        const lvl = +(/level(\d+)/i.exec(it.getAttribute('style'))[1]), id = (/mso-list:\s*(l\d+)/i.exec(it.getAttribute('style')) || [])[1];
        const marker = [...it.querySelectorAll('[style*="mso-list"]')].filter(s => /mso-list:\s*Ignore/i.test(s.getAttribute('style'))).map(s => s.textContent).join('').trim();
        const ordered = /^(\(?[0-9]+|[a-z]|[ivxlc]+)[.)]/i.test(marker);
        it.querySelectorAll('[style*="mso-list"]').forEach(s => { if (/mso-list:\s*Ignore/i.test(s.getAttribute('style'))) s.remove(); });
        while (stack.length && stack[stack.length - 1][0] > lvl) stack.pop();
        // another list (Word's list number) or bullets turning into numbers at the same level: a new list
        if (stack.length && stack[stack.length - 1][0] === lvl && (stack[stack.length - 1][2] !== id || (stack[stack.length - 1][1].tagName === 'OL') !== ordered)) stack.pop();
        if (!stack.length || stack[stack.length - 1][0] < lvl) {
          const list = doc.createElement(ordered ? 'ol' : 'ul');
          const parentLi = stack.length ? stack[stack.length - 1][1].lastElementChild : null;
          (parentLi || root).appendChild(list); stack.push([lvl, list, id]);
        }
        const li = doc.createElement('li'); while (it.firstChild) li.appendChild(it.firstChild);
        stack[stack.length - 1][1].appendChild(li); it.remove();
      }
      this.unwrap(root);
    }
  },

  /* ---------- copying out of a note: marked, so a paste back into Quillix keeps everything ---------- */
  copy(e, txt, cut) {
    const s = getSelection(); if (!s.rangeCount || s.isCollapsed || !e.clipboardData) return;
    const r = s.getRangeAt(0); if (!txt.contains(r.commonAncestorContainer)) return;
    const box = document.createElement('div'); box.appendChild(r.cloneContents());
    // inside a list or a heading: keep the list or heading around the copied part
    const anc = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    const keepIn = anc && anc.closest && anc.closest('h1,h2,h3,blockquote,pre,b,strong,i,em,u,s');
    let inner = box.innerHTML;
    if (keepIn && txt.contains(keepIn) && keepIn !== txt) { const w = keepIn.cloneNode(false); w.innerHTML = inner; inner = w.outerHTML; }
    e.clipboardData.setData('text/html', this.MARK + SAN.clean(inner));
    e.clipboardData.setData('text/plain', s.toString());
    e.preventDefault();
    if (cut && txt.isContentEditable) document.execCommand('delete');
  },
};
