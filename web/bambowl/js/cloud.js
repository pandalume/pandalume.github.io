/* Google account, through Bambowl's own Supabase project ("bambowl"; until 1.3.0 it shared "jon-apps").
   - Sign in with Google through Zenith's sign-in page (Studio Standards §12, 1.6.9): a Chrome custom tab opens
     https://pandalume.github.io/signin/?return=com.jon.bambowl://signin&nonce=<SHA-256 of a one-time secret>, Google
     answers there, and the page comes back to com.jon.bambowl://signin#id_token=... (com.jon.bambowl.dev:// in Bambowl
     Dev). The token is exchanged with Supabase (grant_type=id_token, with the secret as nonce) for the usual session, so
     it's the same account as before. The secret lives in memory only. The older way (Supabase's own Google page, PKCE:
     ...://auth-callback?code=...) stays as a fallback: offered when the new way fails, or by a long press on Sign in
     with Google, and in a plain browser.
   - Everyone signed in: recipes, cookbooks, tags, meal plan, groceries, profile and preferences (My fridge is kept with them) sync between their phones.
   - The owner gets an email for each new person and may allow them the shared AI (supabase/functions/bambowl-ai);
     only those people see and use Tidy up ("Bambowl AI"), up to their profile level's daily amount.
     Nobody else is shown that this exists.
   - Each recipe's main photo syncs as a small copy (about 60 KB) in Supabase Storage, photos/<user id>/<recipe id>.jpg;
     records carry only photoRev, its version. Gallery photos stay on the phone.
   The social sign-ins (and an owner's own AI key) stay on each phone and are never synced. */
var Cloud = (function () {
  var BASE = 'https://fsacovgrwokekxjghawb.supabase.co';
  var KEY = 'sb_publishable__6XZPLPldwkUiycVETKCJw_xsudGZEO';   // publishable: safe in an app, data is protected by row-level security
  var STORE = 'bambowl_cloud_v2', OLD_STORE = 'bambowl_cloud_v1';
  var PHOTO_MAX = 640;   // synced copy of a main photo: longest side in px (JPEG, about 60 KB)
  // c = { session:{access, refresh, expires, uid, email, name}, ai, owner, lastPull, hashes:{'kind|id':hash}, echo, photos:{recipe id: rev on the server}, lastSync, verifier, moved }
  var c = load(), busy = null, timer = null, listeners = [];

  function load() {
    var v = {}; try { v = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { /* none */ }
    var old = null; try { old = JSON.parse(localStorage.getItem(OLD_STORE)); } catch (e) { /* none */ }
    if (old) { localStorage.removeItem(OLD_STORE); if (old.session) v.moved = true; }     // signed in on 1.3.0: ask to sign in once more
    return v;
  }
  function persist() { try { localStorage.setItem(STORE, JSON.stringify(c)); } catch (e) { /* full */ } }
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) { console.error(e); } }); }
  function redirect() { return Native.isAndroid ? Native.appId() + '://auth-callback' : location.origin + location.pathname; }

  /* ---------- auth ---------- */
  function b64url(bytes) {
    var s = ''; bytes.forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  var SIGNIN_PAGE = 'https://pandalume.github.io/signin/';
  var secret = null;                                  // this sign-in's secret: memory only, never stored or sent but to Supabase
  function hex(bytes) { return Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  /* The web app (pandalume.github.io/web/bambowl/, Studio Standards §12–13): the same page, answering to the web app's
     own address. Going there leaves this page, so the secret waits in this tab's sessionStorage (never localStorage,
     never sent anywhere but to Supabase), and is deleted the moment the answer comes back or after 15 minutes. */
  var WEB_HOME = 'https://pandalume.github.io/web/bambowl/', WEB_SECRET = 'bambowl:signin';
  function onWebApp() { return !Native.isAndroid && location.origin + location.pathname.replace(/index\.html$/, '') === WEB_HOME; }
  function signIn() {
    if (onWebApp()) {
      var s = hex(crypto.getRandomValues(new Uint8Array(32)));
      try { sessionStorage.setItem(WEB_SECRET, JSON.stringify({ s: s, at: Date.now() })); } catch (e) { toast('This browser blocks sign-in storage. Try another browser.'); return Promise.resolve(); }
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (h) {
        try { saveStateNow(); } catch (e) { /* nothing to save */ }
        location.href = SIGNIN_PAGE + '?return=' + encodeURIComponent(WEB_HOME) + '&nonce=' + hex(new Uint8Array(h));
      });
    }
    if (!Native.isAndroid) return signInOld();
    secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)).then(function (h) {
      Native.openAuth(SIGNIN_PAGE + '?return=' + encodeURIComponent(Native.appId() + '://signin') + '&nonce=' + hex(new Uint8Array(h)));
    });
  }
  /* the older way, through Supabase's own Google page (kept as a fallback) */
  function signInOld() {
    var v = b64url(crypto.getRandomValues(new Uint8Array(32)));
    c.verifier = v; persist();
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)).then(function (h) {
      Native.openAuth(BASE + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(redirect()) +
        '&code_challenge=' + b64url(new Uint8Array(h)) + '&code_challenge_method=s256&prompt=select_account');
    });
  }
  function keepSession(j) {
    var u = j.user || {}, m = u.user_metadata || {};
    c.session = { access: j.access_token, refresh: j.refresh_token, expires: Date.now() + (j.expires_in || 3600) * 1000,
                  uid: u.id || (c.session && c.session.uid), email: u.email || (c.session && c.session.email), name: m.full_name || m.name || (c.session && c.session.name) || '' };
    persist();
  }
  function authPost(grant, body) {
    return Native.http({ method: 'POST', url: BASE + '/auth/v1/token?grant_type=' + grant, headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), timeout: 20000 })
      .then(function (res) {
        var j = {}; try { j = JSON.parse(res.body); } catch (e) { /* not JSON */ }
        if (res.status !== 200) { var e = new Error(j.error_description || j.msg || j.message || 'Sign-in failed (' + res.status + ').'); e.status = res.status; throw e; }
        return j;
      });
  }
  /* com.jon.bambowl://signin#id_token=... (or #error=...): the answer from Zenith's sign-in page */
  function finishZenith(url) {
    var q = new URLSearchParams(url.slice(url.indexOf('#') + 1)), tok = q.get('id_token'), mine = secret;
    secret = null;
    if (!tok) {
      var why = q.get('error') || '';
      toast(why === 'access_denied' || !why ? 'Google sign-in was cancelled' : 'Google sign-in didn’t finish. Try again.');
      return Promise.resolve();
    }
    if (!mine) { toast('Sign-in expired. Try again.'); return Promise.resolve(); }      // the app restarted meanwhile
    c.signingIn = true; emit();
    return authPost('id_token', { provider: 'google', id_token: tok, nonce: mine }).then(signedIn, function (e) {
      c.signingIn = false; emit();
      // the fallback: the older way still works while the new one is being set up
      if (!Native.isAndroid) { toast(e.message || 'Google sign-in failed. Try again.'); return; }
      confirmDialog('Couldn’t sign in', (e.message || 'Google sign-in failed.') + ' Try the other way to sign in with Google?', 'Try again', function () { signInOld(); });
    });
  }
  function signedIn(j) {
    c.verifier = ''; c.signingIn = false; c.moved = false; keepSession(j);
    toast('Signed in as ' + c.session.email);
    emit(); sync();                                             // show the account and start syncing at once
    checkAccess().then(emit);                                   // AI access is looked up alongside
  }
  /* com.jon.bambowl://auth-callback?code=... (or ?error=...), the older way; or the new page's answer */
  function finishSignIn(url) {
    if (/^[a-z0-9.]+:\/\/signin\b/i.test(url)) return finishZenith(url);
    var q = new URL(url.replace(/#/, '?')).searchParams, code = q.get('code');
    if (!code) { toast(q.get('error_description') || 'Google sign-in was cancelled'); return Promise.resolve(); }
    if (!c.verifier) { toast('Sign-in expired. Try again.'); return Promise.resolve(); }
    c.signingIn = true; emit();                                   // the account screen shows "Signing you in…" right away
    return authPost('pkce', { auth_code: code, code_verifier: c.verifier }).then(signedIn, function (e) { c.signingIn = false; toast(e.message); emit(); });
  }
  function token() {
    if (!c.session) return Promise.reject(new Error('Not signed in'));
    if (Date.now() < c.session.expires - 60000) return Promise.resolve(c.session.access);
    return authPost('refresh_token', { refresh_token: c.session.refresh }).then(function (j) { keepSession(j); return c.session.access; }, function (e) {
      if (e.status === 400 || e.status === 401) { forget(); toast('Your Google sign-in expired. Sign in again to keep syncing.'); }
      throw e;
    });
  }
  function api(method, path, body, extra, wait) {
    return token().then(function (t) {
      return Native.http({ method: method, url: BASE + path, timeout: wait || 60000, body: body == null ? '' : JSON.stringify(body),
        headers: Object.assign({ apikey: KEY, authorization: 'Bearer ' + t, 'content-type': 'application/json' }, extra || {}) });
    });
  }
  function checkAccess() {
    return api('POST', '/functions/v1/bambowl-access', {}).then(function (res) {
      if (res.status === 200) { var j = JSON.parse(res.body); c.ai = !!j.ai; c.owner = !!j.owner; persist(); }
    }, function () { /* offline: keep what we knew */ });
  }
  function forget() { c = { lastSync: 0 }; persist(); emit(); }
  function signOut() {
    var s = c.session, push = Native.pushToken();
    if (s && push) api('POST', '/rest/v1/rpc/bambowl_forget_device', { tok: push }).catch(function () {});   // no alerts for this phone
    forget();
    if (s) Native.http({ method: 'POST', url: BASE + '/auth/v1/logout', headers: { apikey: KEY, authorization: 'Bearer ' + s.access }, body: '', timeout: 10000 }).catch(function () {});
  }

  /* ---------- sync ---------- */
  var hash = Store.hash;
  function syncedPrefs() { var p = Object.assign({}, state.prefs); delete p.ai; return p; }
  /* every syncable piece of the app's data, keyed 'kind|id' */
  function records() {
    var out = {};
    state.recipes.forEach(function (r) { out['recipe|' + r.id] = Object.assign({}, r, { image: undefined, gallery: undefined }); });   // photos sync on their own
    state.cookbooks.forEach(function (b) { out['cookbook|' + b.id] = b; });
    state.tags.forEach(function (t) { out['tag|' + t.id] = t; });
    Object.keys(state.mealPlan).forEach(function (d) { out['plan|' + d] = state.mealPlan[d]; });
    out['list|groceries'] = state.groceries;
    out['meta|profile'] = state.profile;
    out['meta|prefs'] = syncedPrefs();
    return out;
  }
  function upsertById(arr, item) { var i = arr.findIndex(function (x) { return x.id === item.id; }); if (i >= 0) arr[i] = item; else arr.push(item); }
  function apply(kind, id, data, deleted) {
    var lists = { recipe: 'recipes', cookbook: 'cookbooks', tag: 'tags' };
    if (kind === 'recipe' && !deleted) {
      var mine = getRecipe(id);                                    // this phone's photo and gallery stay; a changed photo is downloaded
      data.gallery = mine && mine.gallery || [];
      // until the new photo is downloaded (photosDown). A record with no photo version at all (saved by 1.6.7 before the
      // fix in store.js) says nothing about the photo: this phone's stays. Only "" means the photo was removed.
      data.image = mine && mine.image && (data.photoRev || data.photoRev === undefined) ? mine.image : null;
      if (data.photoRev === undefined && mine && mine.photoRev) data.photoRev = mine.photoRev;
      upsertById(state.recipes, data);
    } else if (lists[kind]) {
      if (deleted) state[lists[kind]] = state[lists[kind]].filter(function (x) { return x.id !== id; });
      else upsertById(state[lists[kind]], data);
    } else if (kind === 'plan') {
      if (deleted) delete state.mealPlan[id]; else state.mealPlan[id] = data;
    } else if (kind === 'list' && id === 'groceries') {
      state.groceries = deleted ? [] : (data || []);
    } else if (kind === 'meta' && id === 'profile' && !deleted) {
      state.profile = Object.assign(state.profile, data);
    } else if (kind === 'meta' && id === 'prefs' && !deleted) {
      var ai = state.prefs.ai; state.prefs = Object.assign(state.prefs, data); state.prefs.ai = ai;
    }
  }
  /* server -> phone. First a light list of what changed, then the content of only those records
     (not the ones this phone just uploaded itself). A record changed on this phone since the last sync keeps the
     phone's version (it is uploaded next), except on a phone's first sync, where the account's lists, plan and profile win. */
  function pull(now) {
    var first = !c.lastPull, changed = false, since = c.lastPull ? new Date(Date.parse(c.lastPull) - 5000).toISOString() : '', meta = [];
    function list(after) {
      return api('GET', '/rest/v1/bambowl_records?select=kind,id,deleted,updated_at&order=updated_at.asc&limit=1000' +
                 (after ? '&updated_at=gt.' + encodeURIComponent(after) : '')).then(function (res) {
        if (res.status !== 200) throw new Error('Sync failed (' + res.status + ').');
        var rows = JSON.parse(res.body); meta = meta.concat(rows);
        if (rows.length === 1000) return list(rows[999].updated_at);
      });
    }
    function contents(rows) {
      var got = {}, chunks = [];
      for (var i = 0; i < rows.length; i += 15) chunks.push(rows.slice(i, i + 15));
      return chunks.reduce(function (p, ch) {
        return p.then(function () {
          var or = '(' + ch.map(function (r) { return 'and(kind.eq.' + r.kind + ',id.eq."' + r.id + '")'; }).join(',') + ')';
          return api('GET', '/rest/v1/bambowl_records?select=kind,id,data&or=' + encodeURIComponent(or)).then(function (res) {
            if (res.status !== 200) throw new Error('Sync failed (' + res.status + ').');
            JSON.parse(res.body).forEach(function (r) { got[r.kind + '|' + r.id] = r.data; });
          });
        });
      }, Promise.resolve()).then(function () { return got; });
    }
    return list(since).then(function () {
      if (first && meta.length) dropStarters(now);
      var todo = meta.filter(function (r) {
        var key = r.kind + '|' + r.id;
        if (r.updated_at > (c.lastPull || '')) c.lastPull = r.updated_at;
        if (c.echo[key] === r.updated_at) return false;                        // this phone's own upload
        var local = now[key], localDirty = local === undefined ? key in c.hashes : hash(local) !== c.hashes[key];   // missing but synced before = deleted here
        var accountWins = first && (r.kind === 'meta' || r.kind === 'list' || r.kind === 'plan');
        return !(localDirty && !accountWins);
      });
      return contents(todo.filter(function (r) { return !r.deleted; })).then(function (data) {
        todo.forEach(function (r) {
          var key = r.kind + '|' + r.id, d = data[key];
          if (!r.deleted && d === undefined) return;                           // changed again meanwhile; next sync
          if (first && key === 'list|groceries' && !r.deleted) {              // first sync: keep both phones' grocery items
            var ids = {}; (d || []).forEach(function (g) { ids[g.id] = 1; });
            var mine = state.groceries.filter(function (g) { return !ids[g.id]; });
            d = (d || []).concat(mine);
            apply(r.kind, r.id, d, false);
            if (!mine.length) c.hashes[key] = hash(d); else delete c.hashes[key];   // merged list is uploaded back
            changed = true; return;
          }
          apply(r.kind, r.id, d, r.deleted);
          if (r.deleted) delete c.hashes[key]; else c.hashes[key] = hash(r.kind === 'meta' && r.id === 'prefs' ? syncedPrefs() : r.kind === 'meta' ? state.profile : d);
          changed = true;
        });
        if (!c.lastPull) c.lastPull = new Date(0).toISOString();
        Object.keys(c.echo).forEach(function (k) { if (c.echo[k] < since) delete c.echo[k]; });
        return changed;
      });
    });
  }
  /* a new phone joining an account that already has recipes: its untouched starter recipes would only be duplicates */
  function dropStarters(now) {
    ['recipes', 'cookbooks', 'tags'].forEach(function (k) {
      state[k] = state[k].filter(function (x) { return !x.starter; });
    });
    Object.keys(now).forEach(function (key) { if (now[key] && now[key].starter) delete now[key]; });
  }
  /* phone -> server: everything whose content changed, plus deletions */
  function push() {
    var now = records(), rows = [];
    Object.keys(now).forEach(function (k) {
      var h = hash(now[k]);
      if (c.hashes[k] !== h) rows.push({ key: k, h: h, body: { kind: k.split('|')[0], id: k.slice(k.indexOf('|') + 1), data: now[k], deleted: false }, size: JSON.stringify(now[k]).length });
    });
    Object.keys(c.hashes).forEach(function (k) {
      if (!(k in now)) rows.push({ key: k, h: undefined, body: { kind: k.split('|')[0], id: k.slice(k.indexOf('|') + 1), data: null, deleted: true }, size: 50 });
    });
    var batches = [], cur = [], size = 0;
    rows.forEach(function (r) { if (cur.length && size + r.size > 1500000) { batches.push(cur); cur = []; size = 0; } cur.push(r); size += r.size; });
    if (cur.length) batches.push(cur);
    return batches.reduce(function (p, b) {
      return p.then(function () {
        return api('POST', '/rest/v1/bambowl_records?on_conflict=user_id,kind,id&select=kind,id,updated_at', b.map(function (r) { return r.body; }),
                   { prefer: 'resolution=merge-duplicates,return=representation' }).then(function (res) {
          if (res.status >= 300) throw new Error('Sync failed (' + res.status + ').');
          JSON.parse(res.body).forEach(function (r) { c.echo[r.kind + '|' + r.id] = r.updated_at; });
          b.forEach(function (r) { if (r.h === undefined) delete c.hashes[r.key]; else c.hashes[r.key] = r.h; });
          persist();
        });
      });
    }, Promise.resolve()).then(function () { return rows.length; });
  }
  /* ---------- main photos ---------- */
  function photoUrl(rid, read) { return BASE + '/storage/v1/object/' + (read ? 'authenticated/' : '') + 'photos/' + c.session.uid + '/' + encodeURIComponent(rid) + '.jpg'; }
  function store(method, rid, body, read) {
    return token().then(function (t) {
      var h = { apikey: KEY, authorization: 'Bearer ' + t };
      if (body) { h['content-type'] = 'image/jpeg'; h['x-upsert'] = 'true'; }
      return fetch(photoUrl(rid, read), { method: method, headers: h, body: body || undefined });
    });
  }
  function smallCopy(dataUrl, max) {
    return new Promise(function (ok, no) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, (max || PHOTO_MAX) / Math.max(img.width, img.height)), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(function (b) { if (b) ok(b); else no(new Error('photo')); }, 'image/jpeg', 0.72);
      };
      img.onerror = function () { no(new Error('photo')); };
      img.src = dataUrl;
    });
  }
  function blobToDataUrl(b) { return new Promise(function (ok) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.readAsDataURL(b); }); }
  /* photos changed on another phone (a newer photoRev than the one stored here) -> downloaded */
  function photosDown() {
    var want = state.recipes.filter(function (r) { return r.photoRev && Store.photoRev(r.id) !== r.photoRev; }), got = 0;
    return want.reduce(function (p, r) {
      return p.then(function () {
        return store('GET', r.id, null, true).then(function (res) {
          if (!res.ok) return;                                    // not uploaded yet: next sync
          return res.blob().then(blobToDataUrl).then(function (data) {
            var now = getRecipe(r.id); if (!now || now.photoRev !== r.photoRev) return;
            Store.arrived(r.id, r.photoRev, data); now.image = data; c.photos[r.id] = r.photoRev; got++;
          });
        }).catch(function (e) { console.error('photo', e); });
      });
    }, Promise.resolve()).then(function () { return got; });
  }
  /* this phone's new or changed photos -> uploaded; photos of deleted recipes or removed photos -> deleted */
  function photosUp() {
    var have = {};
    var up = state.recipes.filter(function (r) {
      if (r.photoRev) have[r.id] = 1;
      return r.image && r.photoRev && Store.photoRev(r.id) === r.photoRev && c.photos[r.id] !== r.photoRev;
    });
    var gone = Object.keys(c.photos).filter(function (rid) { return !have[rid]; });
    return up.reduce(function (p, r) {
      return p.then(function () {
        var rev = r.photoRev;
        return smallCopy(r.image).then(function (b) { return store('POST', r.id, b); }).then(function (res) {
          if (res.ok) { c.photos[r.id] = rev; persist(); } else console.error('photo upload', res.status);   // tried again next sync
        }, function (e) { console.error('photo upload', e); });
      });
    }, Promise.resolve()).then(function () {
      return gone.reduce(function (p, rid) {
        return p.then(function () { return store('DELETE', rid).then(function (res) { if (res.ok || res.status === 404 || res.status === 400) { delete c.photos[rid]; persist(); } }); });
      }, Promise.resolve());
    });
  }

  function sync() {
    if (busy) return busy;
    if (!c.session) return Promise.resolve(false);
    c.hashes = c.hashes || {}; c.echo = c.echo || {}; c.photos = c.photos || {};
    c.syncing = true; emit();
    busy = pull(records()).then(function (changed) {
      if (changed) { saveStateNow(); if (window.refreshAfterSync) refreshAfterSync(); }
      return photosDown();
    }).then(function (got) {
      if (got) { saveStateNow(); if (window.refreshAfterSync) refreshAfterSync(); }
      return photosUp();                                           // before the records, so other phones find the photos
    }).then(push).then(function () { c.lastSync = Date.now(); c.error = ''; return true; }, function (e) { c.error = e.message; console.error('sync', e); return false; })
      .finally(function () { busy = null; c.syncing = false; persist(); emit(); });
    return busy;
  }
  function syncSoon(ms) {
    if (!c.session) return;
    clearTimeout(timer); timer = setTimeout(sync, ms == null ? 4000 : ms);
  }

  /* ---------- shared AI ---------- */
  function aiAvailable() { return !!(c.session && c.ai); }
  function ai(payload) {
    return api('POST', '/functions/v1/bambowl-ai', payload, null).then(function (res) { return res; });
  }

  /* ---------- Discover "Fresh picks" ----------
     Real recipes from free recipe sites in four rows (mains, few, sweets, drinks), picked by the server every few hours
     (supabase/functions/bambowl-discover). Readable without signing in. Cached so opening Discover costs nothing. */
  var FEED = 'bambowl_discover_v3';
  function discover() {
    var cached = null; try { cached = JSON.parse(localStorage.getItem(FEED)); } catch (e) { /* none */ }
    if (cached && Date.now() - cached.at < 30 * 60000) return Promise.resolve(cached);
    return Native.http({ url: BASE + '/rest/v1/bambowl_discover?select=batch,item&item-%3E%3Erow=not.is.null&order=id.desc&limit=60', headers: { apikey: KEY }, timeout: 20000 })
      .then(function (res) {
        if (res.status !== 200) throw new Error('feed ' + res.status);
        var list = JSON.parse(res.body), batch = list.length ? list[0].batch : '';
        var feed = { at: Date.now(), batch: batch, rows: { mains: [], few: [], sweets: [], drinks: [] } };
        list.filter(function (r) { return r.batch === batch; }).reverse()          // the server's order of preference
          .forEach(function (r) { (feed.rows[r.item.row] || []).push(r.item); });
        try { localStorage.setItem(FEED, JSON.stringify(feed)); } catch (e) { /* full */ }
        return feed;
      }).catch(function () { return cached || { at: 0, batch: '', rows: { mains: [], few: [], sweets: [], drinks: [] } }; });
  }

  /* app start / back in the foreground */
  function start() {
    var pending = Native.takeAuth() || (!Native.isAndroid && /[?&]code=/.test(location.search) ? location.href : '');
    if (onWebApp() && /^#(id_token|error)=/.test(location.hash)) {      // back from Zenith's sign-in page
      var answer = location.hash, kept = null;
      history.replaceState(null, '', location.pathname);                // the token never stays in the address bar
      try { kept = JSON.parse(sessionStorage.getItem(WEB_SECRET)); sessionStorage.removeItem(WEB_SECRET); } catch (e) { /* none */ }
      secret = kept && Date.now() - kept.at < 15 * 60e3 ? kept.s : null;
      finishZenith(answer);
    } else if (pending) {
      if (!Native.isAndroid) history.replaceState(null, '', location.pathname);
      finishSignIn(pending);
    } else if (c.session) {
      syncSoon(500);
      checkAccess().then(emit);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !c.session) return;
      syncSoon(300);
      checkAccess().then(emit);
    });
  }
  window.__bambowlAuth = finishSignIn;

  /* Account › Delete my account: the server removes everything (bambowl-account), then this phone signs out.
     Recipes on this phone stay, as after signing out. */
  function deleteAccount() {
    return api('POST', '/functions/v1/bambowl-account', { confirm: 'DELETE' }).then(function (res) {
      var j = {}; try { j = JSON.parse(res.body); } catch (e) { /* not JSON */ }
      if (res.status !== 200 || !j.deleted) throw new Error(j.error || 'Couldn\u2019t delete the account (' + res.status + ').');
      forget();
    });
  }
  /* reports a person to the owner (bambowl-report) */
  /* ctx (optional): where it happened, {context: 'group', ref: group id}; the report then carries what was said there */
  function report(other, reason, note, ctx) {
    var body = { other: other, reason: reason, note: note || '' };
    if (ctx && ctx.context) { body.context = ctx.context; body.ref = ctx.ref; }
    return api('POST', '/functions/v1/bambowl-report', body).then(function (res) {
      var j = {}; try { j = JSON.parse(res.body); } catch (e) { /* not JSON */ }
      if (res.status !== 200) throw new Error(j.error || 'Couldn\u2019t send the report (' + res.status + ').');
    });
  }

  /* for friends.js: database calls (REST and functions) and files, as the signed-in person */
  function rpc(name, args) {
    return api('POST', '/rest/v1/rpc/' + name, args || {}, null, 30000).then(function (res) {      // database calls answer in well under a second
      if (res.status >= 300) {
        var j = {}; try { j = JSON.parse(res.body); } catch (e) { /* not JSON */ }
        // a function's own message for people (raise exception), e.g. "Only the group's owner can do that"
        throw new Error(j.code === 'P0001' && j.message ? j.message : 'Couldn\u2019t reach Bambowl (' + res.status + ').');
      }
      return res.body ? JSON.parse(res.body) : null;
    });
  }
  function rest(method, path, body, extra) {
    return api(method, '/rest/v1/' + path, body, extra).then(function (res) {
      if (res.status >= 300) throw new Error('Couldn\u2019t reach Bambowl (' + res.status + ').');
      return res.body ? JSON.parse(res.body) : null;
    });
  }
  function file(method, path, blob) {           // path inside a bucket, e.g. 'shared/<uid>/x.jpg'
    return token().then(function (t) {
      var h = { apikey: KEY, authorization: 'Bearer ' + t };
      if (blob) { h['content-type'] = blob.type || 'image/jpeg'; h['x-upsert'] = 'true'; }
      return fetch(BASE + '/storage/v1/object/' + (method === 'GET' ? 'authenticated/' : '') + path, { method: method, headers: h, body: blob || undefined });
    });
  }

  /* The web app reads links through Bambowl's server (supabase/functions/bambowl-fetch): a browser may not read
     another site's page. Same answer as Native.http: {status, body}. Signed-in accounts only. */
  function readLink(opt) {
    if (!c.session) return Promise.reject(Object.assign(new Error('Sign in with Google (Account › Google account) to import links in the web app.'), { signIn: true }));
    return api('POST', '/functions/v1/bambowl-fetch', { url: opt.url, method: opt.method || 'GET', headers: opt.headers || {}, body: opt.body || '', binary: !!opt.binary },
      null, Math.max(20000, (opt.timeout || 20000) + 5000)).then(function (res) {
      var j = {}; try { j = JSON.parse(res.body); } catch (e) { /* not JSON */ }
      if (res.status !== 200 || typeof j.body !== 'string') throw new Error(j.error || 'Couldn’t open the link (' + res.status + ').');
      return { status: j.status, body: j.body };
    });
  }

  return {
    readLink: readLink,
    deleteAccount: deleteAccount, report: report, rpc: rpc, rest: rest, file: file, token: token, smallCopy: smallCopy, blobToDataUrl: blobToDataUrl,
    realtimeUrl: function () { return BASE.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + KEY + '&vsn=1.0.0'; },
    uid: function () { return c.session ? c.session.uid : null; },
    start: start, signIn: signIn, signInOld: signInOld, signOut: signOut, sync: sync, changed: function () { syncSoon(); },
    onChange: function (f) { listeners.push(f); },
    info: function () { return { moved: !!c.moved, signingIn: !!c.signingIn, signedIn: !!c.session, email: c.session && c.session.email, name: c.session && c.session.name, owner: !!c.owner, lastSync: c.lastSync || 0, syncing: !!c.syncing, error: c.error || '' }; },
    aiAvailable: aiAvailable, ai: ai, discover: discover,
  };
})();
