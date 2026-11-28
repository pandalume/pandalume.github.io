/* Samsung-style floating cards and dropdown lists used by the toolbars. They never take focus, so the text selection
   (and the keyboard) stay put while you pick a style, size, font, colour or alignment. Global: Panel */
const Panel = {
  /* o: {title, head: [extra header buttons], body: Node|Node[], list: dropdown look, cls, close: show the X (default true)} */
  open(anchor, o) {
    const keep = e => { if (!e.target.closest('input,textarea,select')) e.preventDefault(); };
    const box = h('div.sp' + (o.list ? '.sp-list' : '') + (o.cls ? '.' + o.cls : ''), { role: 'dialog', 'aria-label': o.title || 'Options', onpointerdown: keep, onmousedown: keep });
    if (o.title) box.append(h('div.sp-head', h('span.sp-title', o.title), ...(o.head || []), o.close === false ? null : h('button.sp-x', { title: 'Close', 'aria-label': 'Close', html: ico('x', 15), onclick: () => this.close() })));
    box.append(...[].concat(o.body).filter(Boolean));
    ColorPicker.floatAt(anchor, box, { wide: !o.list });
    if (o.onClose && ColorPicker._pop) ColorPicker._pop.onClose = o.onClose;
    return box;
  },
  close() { ColorPicker.closePopover(); },
  isOpen(anchor) { return !!(ColorPicker._pop && (!anchor || ColorPicker._pop.anchor === anchor)); },
  /* dropdown list: items [{value, label, style}] with a tick on the current one */
  list(anchor, items, current, onPick, o = {}) {
    if (this.isOpen(anchor)) { this.close(); return null; }
    const ul = h('div.sp-items');
    for (const it of items) ul.append(h('button.sp-item' + (it.value === current ? '.on' : ''), { type: 'button', onclick: () => { this.close(); onPick(it.value); } }, h('span.sp-lab', { style: it.style || {} }, it.label), h('span.sp-check', { html: it.value === current ? ico('check', 18) : '' })));
    const box = this.open(anchor, { list: true, body: ul, close: false, cls: o.cls, title: o.title });
    const on = ul.querySelector('.on'); if (on) ul.scrollTop = on.offsetTop - ul.clientHeight / 2 + on.offsetHeight / 2;
    return box;
  },
  /* a single row of icon buttons (alignment) */
  row(anchor, items, current, onPick) {
    if (this.isOpen(anchor)) { this.close(); return null; }
    const r = h('div.sp-iconrow', items.map(it => h('button.sp-ibtn' + (it.value === current ? '.on' : ''), { type: 'button', title: it.label, 'aria-label': it.label, html: ico(it.icon, 22), onclick: () => { this.close(); onPick(it.value); } })));
    return this.open(anchor, { list: true, body: r, close: false, cls: 'sp-pill' });
  },
};
