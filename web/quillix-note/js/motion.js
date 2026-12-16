/* Motion for the notes list and for opening / closing a note (Shared AI Library handoff, 12 Dec 2026; values from
   jakubkrehel better-motion: panels 350-450 ms, exits shorter, ease cubic-bezier(0.2, 0, 0, 1); Studio Standards §11).

   - The notes list animates notes that are added, removed or moved (auto-animate, vendor/auto-animate.min.js, MIT).
     App.renderList keeps the cards that did not change, so only real changes move. Switching folder, view, search or
     layout draws the new list at once: things seen that often should not animate.
   - Opening a note grows its card (or the + button, for a new note) into the note; closing shrinks the note back into
     its card. This uses the browser's own view transitions. With reduced motion it is a short cross-fade instead, and
     where view transitions are missing (older browsers) the note simply opens, as before.
   Only transform and opacity animate (the browser animates snapshots), nothing runs while idle, and every class and
   name set for a transition is removed when it ends. */
const Motion = {
  reduced: () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches),
  list: null, _key: null, _wait: null, _hold: false, _t: 0, _vt: null,

  initList(el) {
    if (this.list || !window.autoAnimate || !el) return;
    try { this.list = autoAnimate(el, { duration: 240, easing: 'cubic-bezier(0.2, 0, 0, 1)' }); } catch (e) { this.list = null; }   // respects reduced motion by itself
  },
  /* App.renderList calls this just before it changes the list. key = what is being shown (view, search, filters,
     layout): a new key draws at once; the same key (notes saved, synced, sorted, deleted) animates the changes. */
  listWillChange(key) {
    const same = key === this._key; this._key = key;
    if (!this.list) return;
    // a redraw of the same view while a view switch is still settling must not switch animation back on early
    if (same && this._wait) { this.list.disable(); return; }
    clearTimeout(this._t);
    if (same && !this._hold) { this.list.enable(); return; }
    this.list.disable();
    const tok = this._wait = {};
    // auto-animate handles the change in the next animation frame; switch back on after that, so later changes animate
    // again (two frames, then a timer as a fallback for a hidden page where frames do not run)
    const on = () => { if (this._wait !== tok) return; this._wait = null; clearTimeout(this._t); if (!this._hold && this.list && this._key === key) this.list.enable(); };
    requestAnimationFrame(() => requestAnimationFrame(on)); this._t = setTimeout(on, 250);
  },
  hold(on) {   // no list animation while a note opens or closes (the view transition takes pictures of the page)
    this._hold = on; if (!this.list) return;
    if (on) this.list.disable(); else requestAnimationFrame(() => requestAnimationFrame(() => { if (!this._hold && !this._wait && this.list) this.list.enable(); }));
  },

  /* Run update() (which shows or hides the editor) inside a view transition.
     from: the element the note grows out of / shrinks back into (a card or the + button), or a function that finds it
     after the update (closing: the list is redrawn first). open: true when opening. Returns update()'s result. */
  async morph(update, { from = null, open = true } = {}) {
    const root = document.documentElement, ed = document.getElementById('editor');
    if (!document.startViewTransition || this._vt || document.hidden) return update();
    const rm = this.reduced(), NAME = 'qx-note';
    const find = () => { const el = typeof from === 'function' ? from() : from; return el && el.isConnected && el.getClientRects().length ? el : null; };
    const name = (el, on) => { if (el) el.style.viewTransitionName = on ? NAME : ''; };
    const before = rm ? null : open ? find() : ed;
    let after = null, result, done, failed = false;
    root.classList.add(open ? 'vt-open' : 'vt-close'); if (rm) root.classList.add('vt-reduced');
    name(before, true); this.hold(true);
    const finish = () => { name(before, false); name(after, false); root.classList.remove('vt-open', 'vt-close', 'vt-reduced'); this.hold(false); this._vt = null; };
    let t;
    try {
      t = document.startViewTransition(async () => {
        name(before, false);
        done = Promise.resolve().then(update).then(r => { result = r; }, e => { failed = e; });
        // never freeze the screen on a slow note: take the "after" picture by 450 ms at the latest
        await Promise.race([done, new Promise(r => setTimeout(r, 450))]);
        // let the note settle (fit to width, reading position). Timers, not animation frames: the browser draws no
        // frames while it waits for this update, so a frame wait would hang until its 4-second time-out
        await new Promise(r => setTimeout(r, 48));
        if (!rm) { after = open ? ed : find(); name(after, true); }
      });
    } catch (e) { finish(); return update(); }
    this._vt = t;
    t.ready.catch(() => { /* skipped (e.g. the page was hidden): the update still ran */ });
    t.finished.then(finish, finish);
    try { await t.updateCallbackDone; } catch (e) { /* the update itself still runs */ }
    await done;
    if (failed) throw failed;
    // closing: give the note's card the focus (keyboard users carry on from there); opening keeps the editor's own focus
    if (!open && after && after.focus && (!document.activeElement || document.activeElement === document.body || (ed && ed.contains(document.activeElement)))) after.focus({ preventScroll: true });
    return result;
  },
};
