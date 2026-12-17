/* Quillix Note UI helpers: icons, toast, modal, confirm, prompt, bottom sheet, popup menu. Globals: ICONS, ico, h, UI */
const ICONS = {
  back: 'M15 18l-6-6 6-6', undo: 'M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3',
  sup: 'M4 8l8 11 M12 8l-8 11 M15.5 5.2a2 2 0 0 1 3.7 1c0 1.2-1.2 2-3.7 4.3h4', sub: 'M4 5l8 11 M12 5l-8 11 M15.5 14.7a2 2 0 0 1 3.7 1c0 1.2-1.2 2-3.7 4.3h4',
  painter: 'M5 3h12a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M18 5.5h2v5h-8v3.5 M11 14h2v7h-2z',
  sortUp: 'M7 20V4 M3 8l4-4 4 4 M13 6h8 M13 12h6 M13 18h4', sortDown: 'M7 4v16 M3 16l4 4 4-4 M13 6h4 M13 12h6 M13 18h8', sigma: 'M18 5H6l6 7-6 7h12',
  more: 'M12 5h.01 M12 12h.01 M12 19h.01', plus: 'M12 5v14 M5 12h14', minus: 'M5 12h14', up: 'M18 15l-6-6-6 6', down: 'M6 9l6 6 6-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3',
  bold: 'M6 4h8a4 4 0 0 1 0 8H6z M6 12h9a4 4 0 0 1 0 8H6z', italic: 'M19 4h-9 M14 20H5 M15 4L9 20',
  underline: 'M6 3v7a6 6 0 0 0 12 0V3 M4 21h16', strike: 'M17 6a5 5 0 0 0-5-2c-3 0-5 1.5-5 4 0 4 10 2 10 6 0 2.5-2 4-5 4a5 5 0 0 1-5-2 M4 12h16',
  ul: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01', ol: 'M10 6h11 M10 12h11 M10 18h11 M4 6h1v4 M4 10h2 M6 18H4c0-1 2-2 2-3s-1-1.5-2-1',
  todo: 'M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  alignL: 'M17 10H3 M21 6H3 M21 14H3 M17 18H3', alignC: 'M18 10H6 M21 6H3 M21 14H3 M18 18H6', alignR: 'M21 10H7 M21 6H3 M21 14H3 M21 18H7',
  indent: 'M3 8l4 4-4 4 M11 6h10 M11 12h10 M11 18h10', outdent: 'M7 8l-4 4 4 4 M11 6h10 M11 12h10 M11 18h10',
  image: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M21 15l-5-5L5 21',
  mic: 'M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z M19 10v2a7 7 0 0 1-14 0v-2 M12 19v4 M8 23h8',
  table: 'M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18 M15 3v18',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  pen: 'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z', type: 'M4 7V4h16v3 M9 20h6 M12 4v16',
  eraser: 'M20 20H9l-5.5-5.5a2 2 0 0 1 0-2.8L12 3.2a2 2 0 0 1 2.8 0l5.5 5.5a2 2 0 0 1 0 2.8L12 20 M7 8l9 9',
  lasso: 'M12 4c5 0 9 2 9 5s-4 5-9 5-9-2-9-5 4-5 9-5z M12 14c0 3-1 5-3 6',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  pin: 'M12 17v5 M9 3h6l-1 7 3 3v2H7v-2l3-3z', lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4', unlock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 7.5-2',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3', upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12',
  settings: 'M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6',
  menu: 'M3 6h18 M3 12h18 M3 18h18', grid: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
  x: 'M18 6L6 18 M6 6l12 12', check: 'M20 6L9 17l-5-5',
  zoomIn: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3 M11 8v6 M8 11h6', zoomOut: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3 M8 11h6',
  cloud: 'M18 10h-1.3A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z', file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6',
  copy: 'M9 9h11v11H9z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1', share: 'M4 12v8h16v-8 M16 6l-4-4-4 4 M12 2v13',
  pause: 'M6 4h4v16H6z M14 4h4v16h-4z', play: 'M5 3l14 9-14 9z', stop: 'M5 5h14v14H5z', layers: 'M12 2l10 5-10 5L2 7z M2 17l10 5 10-5 M2 12l10 5 10-5',
  scan: 'M4 7V4h3 M20 7V4h-3 M4 17v3h3 M20 17v3h-3 M8 12h8', tag: 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z M7 7h.01',
  restore: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5', star: 'M12 2l3.1 6.3 7 1-5 4.9 1.2 6.9L12 17.8 5.7 21l1.2-6.9-5-4.9 7-1z', sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4',
  hand: 'M18 11V6a2 2 0 0 0-4 0 M14 10V4a2 2 0 0 0-4 0v2 M10 10.5V6a2 2 0 0 0-4 0v8 M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.4 16a2 2 0 0 1 3-2.6L8 15',
  sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  shape: 'M3 3h8v8H3z M13 21a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z M21 3l-4 8h8z', rotate: 'M21 12a9 9 0 1 1-3-6.7 M21 4v5h-5',
};
Object.assign(ICONS, { chev: 'M9 18l6-6-6-6', print: 'M6 9V3h12v6 M6 18H4.5A2.5 2.5 0 0 1 2 15.5v-4A2.5 2.5 0 0 1 4.5 9h15a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5H18 M6 14h12v7H6z', user: 'M20 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-7A4.5 4.5 0 0 0 4 19.5V21 M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', spacing: 'M11 6h10 M11 12h10 M11 18h10 M5 4v16 M2.5 6.5L5 4l2.5 2.5 M2.5 17.5L5 20l2.5-2.5', alignJ: 'M21 10H3 M21 6H3 M21 14H3 M21 18H3', divider: 'M3 12h18 M8 6h8 M8 18h8', hilite: 'M4 21h16 M7 4h10 M12 4v12 M9 16h6', grip: 'M9 6h.01 M15 6h.01 M9 12h.01 M15 12h.01 M9 18h.01 M15 18h.01', select: 'M5 3l14 9-6 1.5L10 20z', spen2text: 'M3 17l6-6 3 3-6 6H3z M13 7l3-3 3 3-3 3z M14 18h7 M17 15v6', clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2', ruler: 'M3 17L17 3l4 4L7 21z M7 13l2 2 M10 10l2 2 M13 7l2 2', clearfmt: 'M4 7V4h16v3 M9 20h6 M14 4l-4 16 M15 15l6 6 M21 15l-6 6', bookmark: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z', bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M13.7 21a2 2 0 0 1-3.4 0' });
const ico = (n, s = 20) => `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[n] || ''}"/></svg>`;

/* Android's WebView only runs some background picture work (turning a canvas into a file, decoding a picture) when the
   screen redraws, and with nothing moving it waits for the next touch. whileDrawing keeps asking for redraws until the
   job is done; canvasBlob is canvas.toBlob that always finishes (and falls back to encoding straight away). */
function whileDrawing(p) {
  let on = true; const tick = () => { if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  return Promise.resolve(p).finally(() => { on = false; });
}
function canvasBlob(c, type = 'image/png', q) {
  return whileDrawing(new Promise(res => {
    let done = false; const fin = b => { if (!done) { done = true; res(b || null); } };
    const now = () => { if (done) return; try { const u = c.toDataURL(type, q), i = u.indexOf(','), s = atob(u.slice(i + 1)), a = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) a[k] = s.charCodeAt(k); fin(new Blob([a], { type: u.slice(5, u.indexOf(';')) || type })); } catch (e) { fin(null); } };
    try { c.toBlob(fin, type, q); } catch (e) { now(); }
    setTimeout(now, 1500);
  }));
}

/* tiny element builder: h('div.cls#id', {attr}, child...) */
function h(sel, attrs, ...kids) {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const el = document.createElement(m[1] || 'div');
  (m[2] || '').replace(/([.#])([\w-]+)/g, (_, t, n) => { if (t === '.') el.classList.add(n); else el.id = n; });
  if (attrs && typeof attrs === 'object' && !(attrs instanceof Node) && !Array.isArray(attrs)) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'html') el.innerHTML = v; else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  } else if (attrs != null) kids.unshift(attrs);
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

const UI = {
  /* action: {label, fn} shows a button on the toast (one tap, then it goes) */
  toast(msg, ms = 2400, action) {
    let t = document.getElementById('toast');
    if (!t) { t = h('div#toast'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.toggle('act', !!action);
    if (action) t.appendChild(h('button.toast-act', { type: 'button', onpointerdown: e => e.preventDefault(), onclick: () => { t.classList.remove('show'); action.fn(); } }, action.label));
    t.classList.add('show'); clearTimeout(UI._tt);
    UI._tt = setTimeout(() => t.classList.remove('show'), ms);
  },
  /* let something animate out before it is removed (class .out); it stops counting as open straight away */
  leave(el, ms = 170) { if (!el || el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), ms); },
  /* generic modal; returns {close, el}. */
  modal(title, body, buttons = []) {
    return new Promise(res => {
      const back = h('div.modal-back');
      const box = h('div.modal', { role: 'dialog', 'aria-label': title });
      const close = v => { UI.leave(back, 170); document.removeEventListener('keydown', onKey); res(v); };
      const onKey = e => { if (e.key === 'Escape' && back === [...document.querySelectorAll('.modal-back:not(.out)')].pop()) close(null); };
      document.addEventListener('keydown', onKey);
      back.addEventListener('pointerdown', e => { if (e.target === back) e.preventDefault(); }); back.addEventListener('click', e => { if (e.target === back) close(null); });
      box.append(h('div.modal-title', title), h('div.modal-body', body));
      if (buttons.length) box.append(h('div.modal-actions', buttons.map(b => h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), { onclick: () => b.onClick ? b.onClick(close) : close(b.value) }, b.label))));
      back.append(box); document.body.appendChild(back);
      const f = box.querySelector('input,textarea,select'); if (f) setTimeout(() => f.focus(), 30);
    });
  },
  confirm(msg, ok = 'OK', danger = false, title = 'Confirm') {
    return UI.modal(title, h('p', msg), [{ label: 'Cancel', value: false }, { label: ok, value: true, primary: !danger, danger }]).then(v => !!v);
  },
  prompt(title, value = '', opts = {}) {
    const inp = h(opts.multiline ? 'textarea' : 'input', { type: opts.password ? 'password' : 'text', value: opts.multiline ? null : value, placeholder: opts.placeholder || '', rows: opts.multiline ? 6 : null, autocomplete: 'off' });
    if (opts.multiline) inp.value = value;
    const extra = opts.extra ? opts.extra : null;
    return new Promise(res => {
      UI.modal(title, [opts.message ? h('p', opts.message) : null, inp, extra], [
        { label: 'Cancel', onClick: c => { c(null); res(null); } },
        { label: opts.ok || 'OK', primary: true, onClick: c => { c(inp.value); res(inp.value); } }]).then(v => res(v));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !opts.multiline) document.querySelector('.modal-actions .primary').click(); });
    });
  },
  /* bottom sheet / popup list. items: {label, icon, onClick, danger, checked, sub, divider}, {header: 'Section'}, or an
     on/off item {label, sub, toggle: true|false, onToggle(on)} whose sub can be a function of the new state.
     o.back: a back arrow in the title that returns to the sheet this one came from. */
  sheet(title, items, o = {}) {
    const back = h('div.sheet-back'), box = h('div.sheet');
    const close = () => UI.leave(back, 180); back._close = close;
    back.addEventListener('pointerdown', e => { if (e.target === back) e.preventDefault(); }); back.addEventListener('click', e => { if (e.target === back) close(); });
    if (title) box.append(h('div.sheet-title' + (o.back ? '.has-back' : ''), o.back ? h('button.sheet-back-btn', { type: 'button', title: 'Back', 'aria-label': 'Back', html: ico('back', 18), onclick: () => { close(); o.back(); } }) : null, h('span', title)));
    for (const it of items.filter(Boolean)) {
      if (it.divider) { box.append(h('div.sheet-div')); continue; }
      if (it.header) { box.append(h('div.sheet-head', it.header)); continue; }
      if (it.note) { box.append(h('p.sheet-note', it.note)); continue; }
      if (it.toggle != null) {
        let on = !!it.toggle; const fsub = typeof it.sub === 'function', sub = it.sub ? h('small', fsub ? it.sub(on) : it.sub) : null, sw = h('span.sw' + (on ? '.on' : ''));
        const row = h('button.sheet-item.tgl' + (it.disabled ? '.disabled' : ''), { type: 'button', role: 'switch', 'aria-checked': String(on), disabled: it.disabled, onclick: async () => {
          on = !on; sw.classList.toggle('on', on); row.setAttribute('aria-checked', String(on)); if (sub && fsub) sub.textContent = it.sub(on);
          try { await it.onToggle(on); } catch (e) { console.warn(e); }
        } }, it.icon ? h('span.si', { html: ico(it.icon, 20) }) : h('span.si'), h('span.sl', it.label, sub), sw);
        box.append(row); continue;
      }
      box.append(h('button.sheet-item' + (it.danger ? '.danger' : '') + (it.disabled ? '.disabled' : ''), {
        disabled: it.disabled, onclick: () => { close(); it.onClick && it.onClick(); } },
        it.icon ? h('span.si', { html: ico(it.icon, 20) }) : h('span.si'), h('span.sl', it.label, it.sub ? h('small', it.sub) : null), it.checked ? h('span.sc', { html: ico('check', 18) }) : it.more ? h('span.sm', { html: ico('chev', 18) }) : null));
    }
    back.append(box); document.body.appendChild(back);
    return close;
  },
  /* ================= full-screen settings pages (Settings, Default note style, a note's Note style) =================
     UI.page(build) opens a page over the app; a row that opens another page pushes it, and the back arrow, Escape or
     Android back returns. build(state) gives {title, body, tabs} and runs again whenever something changes (also after
     a dialog or list shown on top of the page closes), so every row always shows its current value.
     body: {head: 'Section'}, {card: [rows]}, {note: 'grey text'}, {el: element}.
     rows: {label, value (accent line), sub (grey line), more (chevron), link, danger, disabled, onClick},
           on/off {label, sub (text or fn(on)), toggle, onToggle(on)}, choice {label, sub, radio, side, onClick}, {el}.
     tabs: [{label, icon}] shown as a bar at the bottom; build reads state.tab. */
  _pg: null,
  page(build) {
    let P = this._pg;
    if (!P) {
      // the note lets go of the cursor, so Android's cursor handle is not left floating over the page
      const a = document.activeElement; if (a && a.isContentEditable) { a.blur(); const sl = window.getSelection(); if (sl) sl.removeAllRanges(); }
      const root = h('div.spage', { role: 'dialog', 'aria-modal': 'true' }), head = h('div.spage-head'), body = h('div.spage-body'), tabs = h('div.spage-tabs');
      root.append(head, body, tabs); document.body.append(root);
      P = this._pg = { root, head, body, tabs, stack: [], rid: 0 };
      P.mo = new MutationObserver(ms => { for (const m of ms) for (const n of m.removedNodes) if (n.classList && (n.classList.contains('modal-back') || n.classList.contains('sheet-back'))) return this.pageRefresh(); });
      P.mo.observe(document.body, { childList: true });
      // capture phase: runs before a dialog's own Escape handler, so Escape closes the dialog first and the page next time
      P.esc = e => { if (e.key === 'Escape' && this._pg && !document.querySelector('.modal-back:not(.out),.sheet-back:not(.out)') && !(typeof ColorPicker !== 'undefined' && ColorPicker._pop)) { e.preventDefault(); this.pageBack(); } };
      window.addEventListener('keydown', P.esc, true);
    } else P.stack[P.stack.length - 1].scroll = P.body.scrollTop;
    P.stack.push({ build, scroll: 0, tab: 0 });
    return this.pageRender(false, P.stack.length > 1 ? 'fwd' : null);
  },
  pageOpen() { return !!this._pg; },
  pageRefresh() { if (this._pg) return this.pageRender(true); },
  pageBack() {
    const P = this._pg; if (!P) return false;
    P.stack.pop();
    if (!P.stack.length) this.pageClose(); else this.pageRender(false, 'back');
    return true;
  },
  pageClose() {
    const P = this._pg; if (!P) return;
    P.mo.disconnect(); window.removeEventListener('keydown', P.esc, true); this.leave(P.root, 200); this._pg = null;
  },
  async pageRender(keep, dir) {
    const P = this._pg; if (!P) return; const top = P.stack[P.stack.length - 1], id = ++P.rid;
    if (keep) top.scroll = P.body.scrollTop;
    let d; try { d = await top.build(top); } catch (e) { console.warn(e); return; }
    if (this._pg !== P || id !== P.rid || !d) return;
    P.head.textContent = '';
    P.head.append(h('button.spage-back', { type: 'button', title: 'Back', 'aria-label': 'Back', html: ico('back', 22), onclick: () => this.pageBack() }), h('h1.spage-title', d.title));
    const inner = h('div.spage-in' + (dir ? '.' + dir : ''));
    for (const b of (d.body || []).filter(Boolean)) inner.append(this.pageBlock(b));
    P.body.textContent = ''; P.body.append(inner);
    P.tabs.textContent = ''; P.root.classList.toggle('has-tabs', !!d.tabs);
    if (d.tabs) P.tabs.append(h('div.spage-tabbar', { role: 'tablist' }, d.tabs.map((t, i) => h('button' + (i === top.tab ? '.on' : ''), {
      type: 'button', role: 'tab', 'aria-selected': String(i === top.tab), onclick: () => { if (top.tab === i) return; top.tab = i; top.scroll = 0; this.pageRender(); } },
      h('span.tbi', { html: ico(t.icon, 20) }), h('span', t.label)))));
    P.body.scrollTop = top.scroll || 0;
  },
  pageBlock(b) {
    if (b.head) return h('div.pg-head', b.head);
    if (b.note) return h('p.pg-note', b.note);
    if (b.el) return b.el;
    const c = h('div.pg-card' + (b.cls ? '.' + b.cls : ''));
    for (const r of (b.card || []).filter(Boolean)) c.append(this.pageRow(r));
    return c;
  },
  pageRow(it) {
    if (it.el) return h('div.prow.pcustom', it.el);
    const fsub = typeof it.sub === 'function', sub = it.sub ? h('small', fsub ? it.sub(!!it.toggle) : it.sub) : null;
    const txt = h('span.pl', h('span.pt', it.label), it.value ? h('span.pval', it.value) : null, sub);
    if (it.toggle != null) {
      let on = !!it.toggle; const sw = h('span.sw' + (on ? '.on' : ''));
      const row = h('button.prow.tgl' + (it.disabled ? '.disabled' : ''), { type: 'button', role: 'switch', 'aria-checked': String(on), disabled: !!it.disabled, onclick: async () => {
        on = !on; sw.classList.toggle('on', on); row.setAttribute('aria-checked', String(on)); if (sub && fsub) sub.textContent = it.sub(on);
        try { await it.onToggle(on); } catch (e) { console.warn(e); }
      } }, txt, sw);
      return row;
    }
    if (it.radio != null) return h('button.prow.rad' + (it.radio ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(!!it.radio), onclick: () => it.onClick && it.onClick() }, h('span.rb'), txt, it.side ? h('span.pside', { html: it.side }) : null);
    return h('button.prow' + (it.danger ? '.danger' : '') + (it.disabled ? '.disabled' : ''), { type: 'button', disabled: !!it.disabled, onclick: () => it.onClick && it.onClick() },
      txt, it.more ? h('span.pm', { html: ico('chev', 18) }) : it.link ? h('span.pm', { html: ico('share', 16) }) : null);
  },
  /* drag a row by its handle to a new place in its list. The row follows the finger, the rows it passes glide aside, and on
     release it settles into the gap; done(ids) gets the new order (rows carry data-id). The list scrolls near its edges. */
  dragSort(e, row, list, done) {
    e.preventDefault(); const pid = e.pointerId;
    const rows = [...list.querySelectorAll('.drow')], from = rows.indexOf(row), rects = rows.map(r => r.getBoundingClientRect()), rh = rects[from].height;
    const scroller = row.closest('.spage-body') || list.parentElement, s0 = scroller.scrollTop, y0 = e.clientY; let lastY = y0, to = from, raf = 0;
    row.classList.add('dragging'); list.classList.add('sorting');
    for (const r of rows) if (r !== row) r.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
    const update = () => {
      const dy = lastY - y0 + scroller.scrollTop - s0, c = rects[from].top + rh / 2 + dy;
      row.style.transform = 'translateY(' + dy + 'px)';
      to = 0; rects.forEach((r, i) => { if (i !== from && r.top + r.height / 2 < c) to++; });
      rows.forEach((r, i) => { if (r === row) return; const sh = from < to && i > from && i <= to ? -rh : from > to && i >= to && i < from ? rh : 0; r.style.transform = sh ? 'translateY(' + sh + 'px)' : ''; });
    };
    const tick = () => { const b = scroller.getBoundingClientRect(), d = lastY < b.top + 64 ? -8 : lastY > b.bottom - 64 ? 8 : 0; if (d) { const was = scroller.scrollTop; scroller.scrollTop += d; if (scroller.scrollTop !== was) update(); } raf = requestAnimationFrame(tick); };
    const move = ev => { if (ev.pointerId === pid) { lastY = ev.clientY; update(); } };
    const end = ev => {
      if (ev.pointerId !== pid) return; cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      const off = to > from ? rects[to].bottom - rects[from].bottom : rects[to].top - rects[from].top;
      row.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; row.style.transform = 'translateY(' + off + 'px)';
      setTimeout(() => {
        const ids = rows.map(r => r.dataset.id); ids.splice(to, 0, ids.splice(from, 1)[0]);
        for (const r of rows) { r.style.transition = ''; r.style.transform = ''; }
        if (to > from) rows[to].after(row); else if (to < from) rows[to].before(row);
        row.classList.remove('dragging'); list.classList.remove('sorting'); done(ids);
      }, 210);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); raf = requestAnimationFrame(tick);
  },
  /* drop-down menu under a button (the note's ⋯ menu, like Samsung Notes'): rows in groups split by dashed lines, on/off
     rows with switches (the menu stays open), rows with a › open their sub-list in the same menu, and a row of icon
     buttons at the end. items: {label, value, onClick, sub: [items], toggle, onToggle, danger, disabled}, {sep: true},
     {icons: [{icon, label, short, on, danger, onClick}]} */
  menu(anchor, items, o = {}) {
    document.querySelectorAll('.nmenu-back').forEach(e => e.remove());
    const back = h('div.sheet-back.nmenu-back'), box = h('div.nmenu.iri', { role: 'menu', 'aria-label': o.label || 'Menu' });
    const close = () => UI.leave(back, 150); back._close = close;
    back.addEventListener('pointerdown', e => { if (e.target === back) e.preventDefault(); });
    back.addEventListener('click', e => { if (e.target === back) close(); });
    const place = () => {
      const vw = innerWidth, vh = (window.visualViewport && visualViewport.height) || innerHeight, r = anchor && anchor.getBoundingClientRect(), up = !!r && r.top > vh * .55;
      box.style.right = (r ? Math.max(8, vw - r.right) : 8) + 'px'; box.classList.toggle('up', up);
      if (up) { box.style.top = 'auto'; box.style.bottom = (vh - r.top + 8) + 'px'; box.style.maxHeight = (r.top - 16) + 'px'; }
      else { const top = r ? Math.min(r.bottom + 6, vh - 160) : 56; box.style.top = top + 'px'; box.style.maxHeight = (vh - top - 10) + 'px'; }
    };
    const show = (list, title, prev, dir) => {
      box.textContent = ''; box.scrollTop = 0; const inner = h('div.nm-in' + (dir ? '.' + dir : '')); box.append(inner);
      if (title) inner.append(h('button.nm-item.nm-back', { type: 'button', onclick: () => show(prev[0], prev[1], prev[2], 'back') }, h('span.nm-c', { html: ico('back', 18) }), h('b', title)), h('div.nm-sep'));
      for (const it of list.filter(Boolean)) {
        if (it.sep) { inner.append(h('div.nm-sep')); continue; }
        if (it.icons) {
          inner.append(h('div.nm-icons', it.icons.filter(Boolean).map(b => h('button.nm-ib' + (b.on ? '.on' : '') + (b.danger ? '.danger' : ''), {
            type: 'button', title: b.label, 'aria-label': b.label, 'aria-pressed': b.on != null ? String(!!b.on) : null, onclick: () => { close(); b.onClick(); } },
            h('span', { html: ico(b.icon, 22) }), h('small', b.short || b.label)))));
          continue;
        }
        if (it.toggle != null) {
          let on = !!it.toggle; const sw = h('span.sw' + (on ? '.on' : ''));
          const row = h('button.nm-item.tgl', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(on), onclick: async () => {
            on = !on; sw.classList.toggle('on', on); row.setAttribute('aria-checked', String(on));
            try { await it.onToggle(on); } catch (e) { console.warn(e); }
          } }, h('span.nm-l', it.label), sw);
          inner.append(row); continue;
        }
        inner.append(h('button.nm-item' + (it.danger ? '.danger' : '') + (it.disabled ? '.disabled' : '') + (it.checked ? '.on' : ''), { type: 'button', role: it.checked != null ? 'menuitemradio' : 'menuitem', 'aria-checked': it.checked != null ? String(!!it.checked) : null, disabled: !!it.disabled, onclick: () => {
          if (it.sub) return show(it.sub, it.label, [list, title, prev], 'fwd');
          close(); it.onClick && it.onClick();
        } }, h('span.nm-l', it.label, it.value ? h('small', it.value) : null), it.sub ? h('span.nm-c', { html: ico('chev', 16) }) : it.checked ? h('span.nm-c.nm-ck', { html: ico('check', 17) }) : null));
      }
    };
    show(items); back.append(box); document.body.append(back); place();
    return close;
  },
  /* Open the system file picker. On Android the picked files are only readable while their <input> exists, so files are
     copied into memory before the input goes away (very large ones keep the input around for a while instead). */
  async pickFile(accept, multiple, capture) {
    if (window.QuillixNative && QuillixNative.pickFiles) {
      try { return await QuillixNative.pickFiles(accept, multiple, capture); } catch (e) { UI.toast(String(e && e.message || e)); return []; }
    }
    return new Promise(res => {
      const i = h('input', { type: 'file', accept, multiple, capture: capture || null, style: { display: 'none' } });
      i.addEventListener('change', async () => {
        const out = [];
        for (const f of Array.from(i.files || [])) {
          let copy = null;
          if (f.size <= 80 * 1048576) for (const wait of [0, 120, 350, 800, 1600]) {   // Android can need a moment before a picked file is readable
            if (wait) await new Promise(r => setTimeout(r, wait));
            try { copy = new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified }); break; } catch (e) { console.warn('pick read retry', e && e.message); }
          }
          out.push(copy || f);
        }
        res(out); setTimeout(() => i.remove(), 600000);
      });
      i.addEventListener('cancel', () => { res([]); i.remove(); });
      document.body.appendChild(i); i.click();
    });
  },
};

UI.TEXT_PRESETS = [['#3b3b3b', 'Dark grey'], ['#000000', 'Black'], ['#1e3a8a', 'Navy'], ['#14532d', 'Forest'], ['#7f1d1d', 'Maroon'], ['#78350f', 'Brown'], ['#581c87', 'Purple'], ['#ffffff', 'White']];
/* Colour chooser dialog. o: {title, message, current(null = follow default), defaultColor, resetLabel, offerDefault}
   Resolves {action:'apply', color|null, makeDefault} | {action:'reset'} | null (cancelled). */
UI.colorChoice = async function (o) {
  let pick = o.current || null; const eff = () => (pick || o.defaultColor);
  const row = h('div.paper-row'), more = h('button.btn.cp-morebtn', { type: 'button', onclick: async () => { const c = await ColorPicker.open({ title: o.title, value: eff() }); if (c) { pick = c; draw(); } } });
  const draw = () => {
    row.textContent = ''; const cur = eff().toLowerCase(); let hit = false;
    UI.TEXT_PRESETS.forEach(([c, t]) => { if (cur === c) hit = true; row.append(h('button.paper' + (cur === c ? '.on' : ''), { title: t, 'aria-label': t, style: { background: c }, onclick: () => { pick = c; draw(); } })); });
    if (!hit) row.append(h('button.paper.on', { title: cur, 'aria-label': 'Chosen colour ' + cur, style: { background: cur } }));
    more.textContent = ''; more.append(h('span.cs.rainbow', { style: { width: '20px', minWidth: '20px', marginRight: '8px', verticalAlign: '-5px' } }), 'More colours');
  };
  draw();
  const chk = o.offerDefault ? h('input', { type: 'checkbox', id: 'mkDef' }) : null;
  const body = [o.message ? h('p.muted', o.message) : null, row, h('div', { style: { marginTop: '12px' } }, more), chk ? h('label.chk-row', { for: 'mkDef' }, chk, ' Also use this colour as the default for all notes') : null];
  const r = await UI.modal(o.title, body, [{ label: 'Cancel', value: false }, { label: o.resetLabel, value: 'reset' }, { label: 'Apply', primary: true, value: true }]);
  if (r === 'reset') return { action: 'reset' };
  if (!r) return null;
  return { action: 'apply', color: pick, makeDefault: !!(chk && chk.checked) };
};

/* S Pen on sliders: some Android WebViews treat a pen drag on a range slider as a tap, so pen drags are followed here:
   the value tracks the pen tip from press to lift, with the usual input/change events. Fingers and mice keep the
   browser's own behaviour. */
document.addEventListener('pointerdown', e => {
  const s = e.target;
  if (e.pointerType !== 'pen' || !(s instanceof HTMLInputElement) || s.type !== 'range' || s.disabled) return;
  e.preventDefault();
  const min = s.min === '' ? 0 : +s.min, max = s.max === '' ? 100 : +s.max, step = s.step === 'any' ? 0 : (+s.step || 1);
  const set = x => {
    const r = s.getBoundingClientRect(), th = 16;
    const f = Math.max(0, Math.min(1, (x - r.left - th / 2) / Math.max(1, r.width - th)));
    let v = min + f * (max - min); if (step) v = Math.round((v - min) / step) * step + min;
    v = +Math.max(min, Math.min(max, v)).toFixed(6);
    if (+s.value !== v) { s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }
  };
  try { s.setPointerCapture(e.pointerId); } catch (x) { /* already released */ }
  set(e.clientX);
  const mv = ev => { if (ev.pointerId === e.pointerId) set(ev.clientX); };
  const up = ev => {
    if (ev.pointerId !== e.pointerId) return;
    s.removeEventListener('pointermove', mv); s.removeEventListener('pointerup', up); s.removeEventListener('pointercancel', up);
    s.dispatchEvent(new Event('change', { bubbles: true }));
  };
  s.addEventListener('pointermove', mv); s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
}, true);

/* How sharp (pixels per page unit) a page canvas can be. A long note at a high zoom asked for canvases too large for the
   browser (it then drew a broken-picture sign over the page), so each canvas stays within a pixel budget and the
   largest side a canvas can have; only very long notes lose a little sharpness. */
function canvasScale(want, w, h) {
  // phones and tablets have far smaller limits than computers (and share them with everything else on screen)
  const touch = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches), AREA = touch ? 6e6 : 16e6, SIDE = touch ? 8192 : 16000;
  return Math.max(0.5, Math.min(want, Math.sqrt(AREA / Math.max(1, w * h)), SIDE / Math.max(1, h), SIDE / Math.max(1, w)));
}
