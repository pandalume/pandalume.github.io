/* Bambowl's storage on the phone: IndexedDB (the app's own database, hundreds of MB), not localStorage (5–10 MB).
   - "records": one entry per piece of data, keyed like the sync ('recipe|<id>', 'plan|<day>', 'meta|prefs', ...).
     Saving writes only the entries whose content changed.
   - "photos": each recipe's main photo ('main|<recipe id>' -> {rev, data}) and gallery photos ('gal|<photo id>' -> data URL).
     Recipe records keep only photoRev (the main photo's version) and gallery (photo ids); photos are stored once.
   1.3.0 and earlier kept everything in localStorage under 'bambowl_state_v1'; it is moved over once, then removed. */
var Store = (function () {
  var DB = 'bambowl', LEGACY = 'bambowl_state_v1', THEME = 'bambowl_theme';
  var db = null, saved = {}, mains = {}, photoKeys = {}, writing = Promise.resolve();
  var incoming = {};         // main photos the sync just downloaded: recipe id -> {rev, data}
  var pendingGallery = {};   // gallery photos being written

  /* content fingerprint; keys sorted (the server stores JSON with its own key order). Shared with cloud.js. */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function hash(v) { var str = typeof v === 'string' ? v : canon(v), h = 5381; for (var i = 0; i < str.length; i++) h = (h * 33 ^ str.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + ':' + str.length; }

  function req(r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); }
  function tx(stores, mode, fn) {
    return new Promise(function (ok, no) {
      var t = db.transaction(stores, mode), out = fn(t);
      t.oncomplete = function () { ok(out); }; t.onerror = t.onabort = function () { no(t.error || new Error('storage')); };
    });
  }
  function open() {
    return new Promise(function (ok, no) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('records'); r.result.createObjectStore('photos'); };
      r.onsuccess = function () { db = r.result; ok(); }; r.onerror = function () { no(r.error); };
    });
  }

  /* app data -> {key: record}; recipes without their photo data */
  function split(s) {
    var out = {};
    s.recipes.forEach(function (r) { var c = Object.assign({}, r); delete c.image; out['recipe|' + r.id] = c; });
    s.cookbooks.forEach(function (b) { out['cookbook|' + b.id] = b; });
    s.tags.forEach(function (t) { out['tag|' + t.id] = t; });
    Object.keys(s.mealPlan).forEach(function (d) { out['plan|' + d] = s.mealPlan[d]; });
    out['list|groceries'] = s.groceries;
    out['meta|profile'] = s.profile;
    out['meta|prefs'] = s.prefs;
    out['meta|week'] = s.weekAnchor;
    return out;
  }
  function join(recs, base) {
    var s = base;
    s.recipes = []; s.cookbooks = []; s.tags = []; s.mealPlan = {}; s.groceries = [];
    Object.keys(recs).forEach(function (k) {
      var kind = k.slice(0, k.indexOf('|')), id = k.slice(k.indexOf('|') + 1), v = recs[k];
      if (kind === 'recipe') { v.image = mains[id] ? mains[id].data : null; s.recipes.push(v); }
      else if (kind === 'cookbook') s.cookbooks.push(v);
      else if (kind === 'tag') s.tags.push(v);
      else if (kind === 'plan') s.mealPlan[id] = v;
      else if (k === 'list|groceries') s.groceries = v;
      else if (k === 'meta|profile') s.profile = Object.assign(s.profile, v);
      else if (k === 'meta|prefs') s.prefs = Object.assign(s.prefs, v);
      else if (k === 'meta|week') s.weekAnchor = v;
    });
    s.recipes.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    return s;
  }

  /* -> the saved app data (or null on a first start), after moving 1.3.0's localStorage data over */
  function load(base) {
    return open().then(function () {
      return tx(['records', 'photos'], 'readonly', function (t) {
        var o = { recs: {}, main: {}, keys: [] };
        var cur = t.objectStore('records').openCursor();
        cur.onsuccess = function () { var c = cur.result; if (c) { o.recs[c.key] = c.value; c.continue(); } };
        var pc = t.objectStore('photos').openCursor();
        pc.onsuccess = function () {
          var c = pc.result; if (!c) return;
          o.keys.push(c.key);
          if (String(c.key).indexOf('main|') === 0) o.main[c.key.slice(5)] = c.value;
          c.continue();
        };
        return o;
      });
    }).then(function (o) {
      mains = o.main; photoKeys = {}; o.keys.forEach(function (k) { photoKeys[k] = 1; });
      var legacy = null; try { legacy = JSON.parse(localStorage.getItem(LEGACY)); } catch (e) { /* none */ }
      if (!Object.keys(o.recs).length) {
        if (!legacy) return null;
        var s = Object.assign(base, legacy);
        return save(s).then(function () { localStorage.removeItem(LEGACY); return s; });   // moved: free the old space
      }
      saved = {}; Object.keys(o.recs).forEach(function (k) { saved[k] = hash(o.recs[k]); });
      return join(o.recs, base);
    });
  }

  /* writes what changed since the last save. A new main photo gets a new photoRev (the sync uses it);
     a photo that arrived from the sync already carries the account's photoRev. Gallery photos no recipe uses are removed. */
  function save(s) {
    var now = split(s), puts = {}, dels = [], photoPuts = {}, photoDels = [], used = {};
    s.recipes.forEach(function (r) {
      var had = mains[r.id];
      var got = incoming[r.id]; delete incoming[r.id];
      if (r.image && (!had || had.data !== r.image)) {
        r.photoRev = got && got.data === r.image ? got.rev : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        mains[r.id] = photoPuts['main|' + r.id] = { rev: r.photoRev, data: r.image };
        now['recipe|' + r.id].photoRev = r.photoRev;
      } else if (r.image && had && r.photoRev === undefined) {   // (a newer version from the sync is left alone: its photo is on its way)
        // same photo, but the recipe lost its photo version (Save in the editor puts back a copy made before the version
        // was set): give it back, so the sync uploads the photo and never reads the recipe as having none
        r.photoRev = had.rev; now['recipe|' + r.id].photoRev = had.rev;
      } else if (!r.image && had) {
        delete mains[r.id]; photoDels.push('main|' + r.id);
        r.photoRev = ''; now['recipe|' + r.id].photoRev = '';
      }
      (r.gallery || []).forEach(function (id) { used['gal|' + id] = 1; });
    });
    Object.keys(mains).forEach(function (id) { if (!now['recipe|' + id]) { delete mains[id]; photoDels.push('main|' + id); } });
    Object.keys(photoKeys).forEach(function (k) { if (k.indexOf('gal|') === 0 && !used[k] && !pendingGallery[k]) photoDels.push(k); });
    Object.keys(now).forEach(function (k) { var h = hash(now[k]); if (saved[k] !== h) { puts[k] = now[k]; saved[k] = h; } });
    Object.keys(saved).forEach(function (k) { if (!(k in now)) { dels.push(k); delete saved[k]; } });
    try { localStorage.setItem(THEME, s.prefs.theme || 'system'); } catch (e) { /* full */ }
    if (!Object.keys(puts).length && !dels.length && !Object.keys(photoPuts).length && !photoDels.length) return writing;
    Object.keys(photoPuts).forEach(function (k) { photoKeys[k] = 1; });
    photoDels.forEach(function (k) { delete photoKeys[k]; });
    writing = writing.then(function () {
      return tx(['records', 'photos'], 'readwrite', function (t) {
        var rs = t.objectStore('records'), ps = t.objectStore('photos');
        Object.keys(puts).forEach(function (k) { rs.put(puts[k], k); });
        dels.forEach(function (k) { rs.delete(k); });
        Object.keys(photoPuts).forEach(function (k) { ps.put(photoPuts[k], k); });
        photoDels.forEach(function (k) { ps.delete(k); });
      });
    }).catch(function (e) { saved = {}; console.error('save failed', e); throw e; });   // next save rewrites everything
    return writing;
  }

  /* gallery photos: stored at once, so a photo is never kept only in memory */
  function putGallery(id, data) {
    pendingGallery['gal|' + id] = 1; photoKeys['gal|' + id] = 1;
    writing = writing.then(function () { return tx(['photos'], 'readwrite', function (t) { t.objectStore('photos').put(data, 'gal|' + id); }); })
      .then(function () { delete pendingGallery['gal|' + id]; });
    return writing;
  }
  function gallery(id) { return writing.then(function () { return tx(['photos'], 'readonly', function (t) { return req(t.objectStore('photos').get('gal|' + id)); }); }); }
  function photoRev(rid) { return mains[rid] ? mains[rid].rev : ''; }
  /* the sync downloaded a recipe's main photo: it keeps the account's photoRev when saved */
  function arrived(rid, rev, data) { incoming[rid] = { rev: rev, data: data }; }

  /* bytes used by Bambowl on this phone (all its storage), or null if the phone can't tell */
  function usage() { return navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().then(function (e) { return e.usage; }) : Promise.resolve(null); }

  return { load: load, save: save, putGallery: putGallery, gallery: gallery, photoRev: photoRev, arrived: arrived, usage: usage, hash: hash, flushed: function () { return writing; } };
})();
