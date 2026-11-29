/* Recipe photos: the gallery (up to 5 of your own photos per recipe, kept on this phone only, see store.js) and the
   full-screen viewer (swipe between photos, pinch or double-tap to zoom, drag to look around a zoomed photo). */
var Photos = (function () {
  var MAX = 5, GALLERY_PX = 2400, MAIN_PX = 1280;
  var v = null;   // open viewer: {rid, items:[{kind:'main'|'gal', id, src}], i, s, x, y}

  /* ---------- gallery strip on the recipe page ---------- */
  function stripHtml(r) {
    var g = r.gallery || [];
    return '<div class="section-row"><h2>Your photos</h2><span class="fresh-when">' + g.length + ' of ' + MAX + '</span></div>' +
      (g.length ? '' : '<p class="rd-gal-hint">Add up to ' + MAX + ' photos of how yours turned out. They stay on this phone.</p>') +
      '<div class="rd-gallery hscroll hide-scrollbar">' +
      g.map(function (id, i) { return '<button class="gthumb" data-gal="' + i + '" aria-label="Photo ' + (i + 1) + '"><img decoding="async" alt="" data-galid="' + escapeHtml(id) + '"></button>'; }).join('') +
      (g.length < MAX ? '<button class="gthumb gadd" id="rd-gal-add">' + ic('camera') + '<span>Add photo</span></button>' : '') +
      '</div>';
  }
  function wireStrip(r) {
    document.querySelectorAll('#rd-scroll img[data-galid]').forEach(function (img) {
      Store.gallery(img.getAttribute('data-galid')).then(function (src) { if (src) img.src = src; });
    });
    document.querySelectorAll('#rd-scroll [data-gal]').forEach(function (b) {
      b.addEventListener('click', function () { open(r.id, (r.image ? 1 : 0) + +b.getAttribute('data-gal')); });
    });
    var add = document.getElementById('rd-gal-add');
    if (add) add.addEventListener('click', function () { document.getElementById('file-gallery-add').click(); });
    var hero = document.querySelector('#rd-scroll .rd-hero');
    if (hero && r.image) hero.addEventListener('click', function (e) { if (!e.target.closest('button')) open(r.id, 0); });
  }
  function add(rid, files) {
    var r = getRecipe(rid); if (!r) return;
    r.gallery = r.gallery || [];
    var room = MAX - r.gallery.length, list = Array.prototype.slice.call(files, 0, Math.max(0, room));
    if (files.length > room) toast('A recipe holds ' + MAX + ' photos. Added ' + list.length + '.');
    list.reduce(function (p, file) {
      return p.then(function () {
        return fileToDataUrl(file).then(function (raw) { return downscaleImage(raw, GALLERY_PX); }).then(function (data) {
          var id = uid();
          return Store.putGallery(id, data).then(function () { r.gallery.push(id); });
        });
      });
    }, Promise.resolve()).then(function () {
      saveState(); renderRecipeDetail();
    }, function () { toast('Couldn’t add that photo'); });
  }
  document.getElementById('file-gallery-add').addEventListener('change', function (e) {
    if (e.target.files.length) add(detailRecipeId, e.target.files);     // added from the open recipe page
    e.target.value = '';
  });

  /* ---------- viewer ---------- */
  var $ = function (id) { return document.getElementById(id); };
  function open(rid, index) {
    var r = getRecipe(rid); if (!r) return;
    var items = (r.image ? [{ kind: 'main', src: r.image }] : []).concat((r.gallery || []).map(function (id) { return { kind: 'gal', id: id, src: '' }; }));
    if (!items.length) return;
    v = { rid: rid, items: items, i: Math.min(index || 0, items.length - 1), s: 1, x: 0, y: 0 };
    $('pv-track').innerHTML = items.map(function (it, i) { return '<div class="pv-slide"><img decoding="async" alt="" draggable="false" data-pv="' + i + '"' + (it.src ? ' src="' + it.src + '"' : '') + '></div>'; }).join('');
    items.forEach(function (it, i) {
      if (it.kind === 'gal') Store.gallery(it.id).then(function (src) { it.src = src || ''; var img = $('pv-track').querySelector('[data-pv="' + i + '"]'); if (img && src) img.src = src; });
    });
    show(false);
    openOverlay('photo-viewer', function () { v = null; $('pv-track').innerHTML = ''; });
  }
  /* any photos by address (a friend's newsfeed post): look only, nothing to change */
  function view(srcs, index) {
    var items = (srcs || []).map(function (src) { return { kind: 'url', src: src }; });
    if (!items.length) return;
    v = { rid: null, items: items, i: Math.min(index || 0, items.length - 1), s: 1, x: 0, y: 0 };
    $('pv-track').innerHTML = items.map(function (it, i) { return '<div class="pv-slide"><img decoding="async" alt="" draggable="false" data-pv="' + i + '" src="' + it.src + '"></div>'; }).join('');
    show(false);
    openOverlay('photo-viewer', function () { v = null; $('pv-track').innerHTML = ''; });
  }
  function img() { return $('pv-track').querySelector('[data-pv="' + v.i + '"]'); }
  function paint(animate) {
    var t = img(); if (!t) return;
    t.style.transition = animate ? 'transform .2s ease' : 'none';
    t.style.transform = 'translate(' + v.x + 'px,' + v.y + 'px) scale(' + v.s + ')';
  }
  function show(animate, drag) {
    var tr = $('pv-track');
    tr.style.transition = animate ? 'transform .25s ease' : 'none';
    tr.style.transform = 'translateX(calc(' + (-v.i * 100) + '% + ' + (drag || 0) + 'px))';
    $('pv-count').textContent = v.items.length > 1 ? (v.i + 1) + ' / ' + v.items.length : '';
    var it = v.items[v.i];
    $('pv-actions').innerHTML = it.kind === 'gal'
      ? '<button id="pv-main">' + ic('image') + 'Use as main photo</button><button id="pv-remove">' + ic('trash') + 'Remove</button>' : '';
    if (it.kind === 'gal') { $('pv-main').onclick = makeMain; $('pv-remove').onclick = remove; }
  }
  function go(d) {
    var n = clamp(v.i + d, 0, v.items.length - 1);
    if (n !== v.i) { v.s = 1; v.x = v.y = 0; paint(false); v.i = n; }
    show(true);
  }
  /* keeps a zoomed photo covering the screen: no empty edges when dragged */
  function bound() {
    var t = img(), st = $('pv-stage'); if (!t) return;
    var w = t.offsetWidth * v.s, h = t.offsetHeight * v.s;
    var mx = Math.max(0, (w - st.clientWidth) / 2), my = Math.max(0, (h - st.clientHeight) / 2);
    v.x = clamp(v.x, -mx, mx); v.y = clamp(v.y, -my, my);
  }

  var pts = {}, g = null, lastTap = 0;
  var stage = $('pv-stage');
  stage.addEventListener('pointerdown', function (e) {
    if (!v) return;
    stage.setPointerCapture(e.pointerId);
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(pts);
    if (ids.length === 2) {
      var a = pts[ids[0]], b = pts[ids[1]];
      g = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y), s: v.s, x: v.x, y: v.y };
    } else if (ids.length === 1) {
      g = { sx: e.clientX, sy: e.clientY, x: v.x, y: v.y, moved: false };
    }
  });
  stage.addEventListener('pointermove', function (e) {
    if (!v || !pts[e.pointerId] || !g) return;
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(pts);
    if (g.pinch && ids.length === 2) {
      var a = pts[ids[0]], b = pts[ids[1]];
      v.s = clamp(g.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d, 1, 5);
      v.x = g.x * v.s / g.s; v.y = g.y * v.s / g.s; bound(); paint(false);
    } else if (!g.pinch) {
      var dx = e.clientX - g.sx, dy = e.clientY - g.sy;
      if (Math.abs(dx) + Math.abs(dy) > 8) g.moved = true;
      if (v.s > 1) { v.x = g.x + dx; v.y = g.y + dy; bound(); paint(false); }
      else show(false, dx);                                          // swipe to the next photo
    }
  });
  function up(e) {
    if (!pts[e.pointerId]) return;
    delete pts[e.pointerId];
    if (!v || !g) return;
    if (g.pinch) { if (!Object.keys(pts).length) { g = null; if (v.s < 1.05) { v.s = 1; v.x = v.y = 0; } paint(true); } return; }
    var dx = e.clientX - g.sx;
    if (!g.moved) {                                                  // a tap: double tap zooms in or back out
      var now = Date.now();
      if (now - lastTap < 300) { lastTap = 0; if (v.s > 1) { v.s = 1; v.x = v.y = 0; } else v.s = 2.5; bound(); paint(true); }
      else lastTap = now;
    } else if (v.s === 1) {
      go(dx < -60 ? 1 : dx > 60 ? -1 : 0);
    }
    g = null;
  }
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  $('pv-close').innerHTML = ic('chevL');
  $('pv-close').addEventListener('click', function () { goBack(); });

  function after(r) { saveState(); renderRecipeDetail(); }
  function makeMain() {
    var r = getRecipe(v.rid), it = v.items[v.i]; if (!r || !it.src) return;
    var at = r.gallery.indexOf(it.id), oldMain = r.image;
    downscaleImage(it.src, MAIN_PX).then(function (main) {
      var keep = oldMain ? uid() : null;                             // the old main photo moves into the gallery
      return (keep ? Store.putGallery(keep, oldMain) : Promise.resolve()).then(function () {
        if (keep) r.gallery[at] = keep; else r.gallery.splice(at, 1);
        r.image = main;
        after(r); goBack(); toast('Main photo changed');
      });
    });
  }
  function remove() {
    var r = getRecipe(v.rid), it = v.items[v.i]; if (!r) return;
    var at = r.gallery.indexOf(it.id), data = it.src;
    r.gallery.splice(at, 1);
    after(r); goBack();
    toastAction('Photo removed', 'Undo', function () {
      Store.putGallery(it.id, data).then(function () { r.gallery.splice(at, 0, it.id); after(r); });
    });
  }

  return { stripHtml: stripHtml, wireStrip: wireStrip, open: open, view: view, MAX: MAX };
})();
