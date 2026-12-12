/* Quillix Note optional cloud sync via Supabase REST (no SDK). Exposes global Sync.
   Server setup SQL is in supabase.sql. Conflict-safe: see "sync engine v2" below. */
const Sync = (() => {
  let cfg = null; // {url, anon, session:{access_token, refresh_token, user:{id}}}

  // The TinyAi-Personal Supabase project (personal apps). The publishable key is meant to ship inside apps; access is
  // decided by the row level security rules in supabase.sql. The app signs in with Google only.
  const DEFAULT = { url: 'https://oeffkydfujcasphguxjr.supabase.co', anon: 'sb_publishable_xzUHvWx6GUc-NiL7cAhNHg_CjcC7IbJ' };
  const RETIRED = ['https://pykapdlugnxluxqhoviw.supabase.co'];   // deleted project: devices still pointing there move over and sign in again
  async function load() {
    cfg = await DB.kvGet('sync', null);
    if (cfg && RETIRED.includes(cfg.url)) { cfg = { session: null, lastSync: 0 }; await DB.kvSet('sync', cfg); }
    if (!cfg || !cfg.url || !cfg.anon) cfg = Object.assign({ session: null, lastSync: 0 }, cfg || {}, DEFAULT);
    return cfg;
  }
  const save = () => DB.kvSet('sync', cfg);
  const configured = () => !!(cfg && cfg.url && cfg.anon);
  const signedIn = () => !!(cfg && cfg.session);

  function headers(extra) {
    return Object.assign({ apikey: cfg.anon, Authorization: 'Bearer ' + (cfg.session ? cfg.session.access_token : cfg.anon), 'Content-Type': 'application/json' }, extra || {});
  }

  async function auth(path, body) {
    const r = await fetch(cfg.url + '/auth/v1/' + path, { method: 'POST', headers: { apikey: cfg.anon, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error_description || j.msg || j.message || 'Auth failed'), { status: r.status, code: j.error_code || j.code || j.error || '' });
    return j;
  }

  /* email + password sign-in: not offered in the app (Google only); kept for the test harness's stand-in server */
  async function signIn(url, anon, email, password) {
    cfg = { url: (url || DEFAULT.url).replace(/\/+$/, ''), anon: anon || DEFAULT.anon, session: null, lastSync: 0 };
    cfg.session = await auth('token?grant_type=password', { email, password }); cfg.session._at = Date.now(); cfg.signedInAt = Date.now();
    cfg.email = email;
    await save();
  }
  async function signOut() { if (cfg) { cfg.session = null; delete cfg.expired; await save(); } }

  /* ---- Sign in with Google through Zenith's sign-in page (Studio Standards §12) ----
     Google stays on pandalume.github.io (the studio's own address, so Google can show the studio's name), and the page
     hands back an ID token carrying the SHA-256 of a secret only this sign-in knows; Supabase checks the secret, so a
     stolen token is useless. The secret lives in memory only and goes nowhere but Supabase.
     Android: a Custom Tab, back through com.jon.quillixnote://signin. Windows: the system browser, back to a one-off
     127.0.0.1 listener (QuillixNative.signinPrepare/signinOpen, electron/main.mjs). A plain browser uses the older way. */
  const ZEN = 'https://pandalume.github.io/signin/';
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  const cancelled = () => Object.assign(new Error('Sign-in was cancelled'), { cancelled: true });
  async function signInGoogle() {
    if (!configured()) await load();
    const N = window.QuillixNative, Cap = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() ? Capacitor.Plugins : null;
    if (!(N && N.signinPrepare) && !(Cap && Cap.Browser && Cap.App)) return QX.web ? signInGoogleWeb() : signInGoogleLegacy();
    const secret = hex(crypto.getRandomValues(new Uint8Array(32))), nonce = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
    const page = r => ZEN + '?' + new URLSearchParams({ return: r, nonce });
    if (late) { late.stop(); late = null; }
    let back;
    if (N && N.signinPrepare) back = await N.signinOpen(page(await N.signinPrepare()));
    else {
      const QN = Cap.QuillixNative;
      if (QN && QN.authTab) {
        // Chrome's Auth Tab hands the page's answer straight back. If Zenith is installed as an app on the phone, Android
        // opens the sign-in page there instead: the Auth Tab reports closed, and the answer arrives a moment later through
        // the app's own link. So listen for that link too, give it a moment, and keep listening for a while after that.
        const L = appLink(Cap); await L.ready;
        const at = await QN.authTab({ url: page(APP_RETURN), scheme: 'com.jon.quillixnote' }).catch(() => ({ unsupported: true }));
        if (at.unsupported) L.stop();
        else {
          back = at.url || await Promise.race([L.got, new Promise(res => setTimeout(res, 4000))]);
          if (!back) { lateAnswer(L, secret); throw cancelled(); }
          L.stop();
        }
      }
      if (!back) { // browsers without the Auth Tab: a Custom Tab, and the page links back through the app's own scheme
        const r = APP_RETURN;
        back = await new Promise((res, rej) => {
          let got = false; const hs = [];
          const end = () => { clearTimeout(t); hs.forEach(x => { try { x && x.remove && x.remove(); } catch (e) { /* gone */ } }); };
          const t = setTimeout(() => { end(); rej(new Error('Google sign-in timed out')); }, 300000);
          Promise.all([
            Cap.App.addListener('appUrlOpen', e => { if (e && e.url && e.url.startsWith(r)) { got = true; end(); res(e.url); } }),
            // the Custom Tab was closed without an answer: give a late answer a moment, then call it cancelled
            Cap.Browser.addListener ? Cap.Browser.addListener('browserFinished', () => setTimeout(() => { if (!got) { end(); rej(cancelled()); } }, 1500)) : null,
          ]).then(x => { hs.push(...x); return Cap.Browser.open({ url: page(r) }); }).catch(e => { end(); rej(e); });
        });
        try { await Cap.Browser.close(); } catch (e) { /* already closed */ }
      }
    }
    return finishZenith(back, secret);
  }
  const APP_RETURN = 'com.jon.quillixnote://signin';
  /* The web version (§13): Zenith's sign-in page returns to the web app's own address (same site) with the answer after
     '#'. The page is left for Google, so the secret waits in this browser's storage, under the app's own name, for at
     most 10 minutes, and is removed the moment the answer is back (finishRedirect). */
  const WEB_KEY = () => QX.key('signin');
  async function signInGoogleWeb() {
    const secret = hex(crypto.getRandomValues(new Uint8Array(32))), nonce = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
    try { localStorage.setItem(WEB_KEY(), JSON.stringify({ s: secret, at: Date.now() })); } catch (e) { throw new Error('This browser blocks storage, so sign-in cannot finish. Turn off private browsing and try again.'); }
    location.href = location.origin + '/signin/?' + new URLSearchParams({ return: location.origin + location.pathname, nonce });   // the studio's page on this same site
    return new Promise(() => { });   // the page is on its way to Google
  }
  let late = null;
  /* the next time the app is opened with its sign-in link */
  function appLink(Cap) {
    let h = null, done; const got = new Promise(res => { done = res; });
    const ready = Promise.resolve(Cap.App.addListener('appUrlOpen', e => { if (e && e.url && e.url.startsWith(APP_RETURN)) done(e.url); })).then(x => { h = x; });
    return { got, ready, stop: () => ready.then(() => { try { h && h.remove && h.remove(); } catch (e) { /* gone */ } }) };
  }
  /* an answer that arrives after the app already said "cancelled" (for example a tap on "Go back to the app" later):
     still finish signing in, and tell the app (window event "quillix-signin") */
  function lateAnswer(L, secret) {
    const t = setTimeout(() => { L.stop(); if (late === L) late = null; }, 300000); late = L;
    L.got.then(async url => {
      clearTimeout(t); L.stop(); if (late !== L) return; late = null;
      try { const s = await finishZenith(url, secret); if (s) window.dispatchEvent(new CustomEvent('quillix-signin')); } catch (e) { /* cancelled or failed: nothing to do */ }
    });
  }
  async function finishZenith(back, secret) {
    const a = new URLSearchParams(String(back || '').split('#')[1] || ''), err = a.get('error'), token = a.get('id_token');
    if (err === 'access_denied' || (!err && !token)) throw cancelled();
    if (err) throw new Error('Google sign-in failed: ' + err);
    return setSession(await auth('token?grant_type=id_token', { provider: 'google', id_token: token, nonce: secret }));
  }

  /* ---- older way, kept as a hidden fallback: Google sign-in through Supabase Auth (PKCE) ----
     Windows app: a one-off listener on 127.0.0.1 receives the redirect (QuillixNative.oauthPrepare/oauthOpen, electron/main.mjs).
     Android app: the browser returns to com.jon.quillixnote://auth-callback (Capacitor App + Browser plugins).
     Plain browser: the page redirects to Google and finishes on reload (finishRedirect). */
  const b64url = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  async function pkce() { const v = b64url(crypto.getRandomValues(new Uint8Array(48))); return { v, c: b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))) }; }
  const authorizeUrl = (redirect, challenge) => cfg.url + '/auth/v1/authorize?' + new URLSearchParams({ provider: 'google', redirect_to: redirect, code_challenge: challenge, code_challenge_method: 's256', prompt: 'select_account' });
  async function exchange(code, verifier) { return setSession(await auth('token?grant_type=pkce', { auth_code: code, code_verifier: verifier })); }
  async function setSession(s) {
    if (cfg.session && cfg.session.user && s.user && cfg.session.user.id !== s.user.id) cfg.lastSync = 0;
    s._at = Date.now(); cfg.session = s; cfg.signedInAt = Date.now(); cfg.email = (s.user && s.user.email) || cfg.email; cfg.lastSync = cfg.lastSync || 0;
    delete cfg.expired;
    await save(); return s;
  }
  async function signInGoogleLegacy() {
    if (!configured()) await load();
    const { v, c } = await pkce(), N = window.QuillixNative;
    const Cap = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() ? Capacitor.Plugins : null;
    let back;
    if (N && N.oauthPrepare) {
      const redirect = await N.oauthPrepare();
      back = await N.oauthOpen(authorizeUrl(redirect, c));
    } else if (Cap && Cap.Browser && Cap.App) {
      const redirect = 'com.jon.quillixnote://auth-callback';
      back = await new Promise((res, rej) => {
        let handle = null; const t = setTimeout(() => { if (handle) handle.remove(); rej(new Error('Google sign-in timed out')); }, 300000);
        Promise.resolve(Cap.App.addListener('appUrlOpen', e => { if (e && e.url && e.url.startsWith(redirect)) { clearTimeout(t); if (handle) handle.remove(); res(e.url); } }))
          .then(h => { handle = h; return Cap.Browser.open({ url: authorizeUrl(redirect, c) }); }).catch(e => { clearTimeout(t); rej(e); });
      });
      try { await Cap.Browser.close(); } catch (e) { /* already closed */ }
    } else {
      sessionStorage.setItem(QX.key('quillix-pkce'), v);
      location.href = authorizeUrl(location.origin + location.pathname, c);
      return null;
    }
    const u = new URL(back), err = u.searchParams.get('error_description') || u.searchParams.get('error');
    if (err) throw new Error('Google sign-in failed: ' + err);
    const code = u.searchParams.get('code'); if (!code) throw new Error('Google sign-in was cancelled');
    return exchange(code, v);
  }
  async function finishRedirect() {
    if (QX.web && /(^|&)(id_token|error)=/.test(location.hash.slice(1))) {
      const back = location.hash; history.replaceState(null, '', location.pathname + location.search);   // the answer leaves the address bar at once
      let saved = null; try { saved = JSON.parse(localStorage.getItem(WEB_KEY()) || 'null'); localStorage.removeItem(WEB_KEY()); } catch (e) { /* storage blocked */ }
      const err = new URLSearchParams(back.slice(1)).get('error');
      if (err === 'access_denied') throw Object.assign(new Error('Sign-in cancelled. Your notes stay on this device.'), { cancelled: true });
      if (err) throw new Error('Google sign-in failed: ' + err);
      if (!saved || !saved.s || Date.now() - (saved.at || 0) > 600000) throw new Error('Sign-in took too long or was started elsewhere. Please sign in again.');
      if (!configured()) await load();
      try { await finishZenith(back, saved.s); } catch (e) { if (e && e.cancelled) throw Object.assign(new Error('Sign-in cancelled. Your notes stay on this device.'), { cancelled: true }); throw e; }
      return true;
    }
    const p = new URLSearchParams(location.search), code = p.get('code'), v = sessionStorage.getItem(QX.key('quillix-pkce'));
    if (!code || !v) return false;
    sessionStorage.removeItem(QX.key('quillix-pkce')); history.replaceState(null, '', location.pathname);
    await exchange(code, v); return true;
  }

  /* Keeping the sign-in alive. Supabase gives a short-lived access key (about an hour) and a refresh key that can be used
     ONCE: each refresh hands back a new pair and retires the old refresh key. So:
       - refresh only when the access key is about to run out (or the server refused it), never on every sync;
       - one refresh at a time: sync, the 15-second check and shared notes all wait for the same one;
       - save the new pair straight away.
     If the server says the refresh key is not valid any more (for example the app was closed in the middle of a refresh
     on an earlier day), this device's sign-in cannot be repaired: it signs out of sync, remembers the account, says so
     once, and asks to sign in again. Before, it kept the dead key and failed with "Sync error 401" every 15 seconds. */
  let refreshing = null;
  const EXPIRED_MSG = 'Sync is paused on this device because its sign-in expired. Sign in again in Settings › Cloud sync to carry on. Your notes here are kept.';
  const expiredError = () => Object.assign(new Error(EXPIRED_MSG), { expired: true });
  function freshFor() {   // ms the access key is still good for (0 if unknown)
    const s = cfg && cfg.session; if (!s) return 0;
    const exp = s.expires_at ? s.expires_at * 1000 : (s._at && s.expires_in ? s._at + s.expires_in * 1000 : 0);
    return Math.max(0, exp - Date.now());
  }
  function refresh(force) {
    if (!cfg || !cfg.session || !cfg.session.refresh_token) return Promise.resolve();
    if (!force && freshFor() > 120000) return Promise.resolve();
    if (!refreshing) refreshing = (async () => {
      const used = cfg.session.refresh_token;
      try {
        const s = await auth('token?grant_type=refresh_token', { refresh_token: used });
        s._at = Date.now();
        if (cfg.session && cfg.session.refresh_token === used) { cfg.session = s; await save(); }
      } catch (e) {
        if (e && (e.status === 400 || e.status === 401 || e.status === 403) && cfg.session && cfg.session.refresh_token === used) {
          cfg.expired = { email: cfg.email || (cfg.session.user && cfg.session.user.email) || '', at: Date.now(), code: e.code || String(e.status) };
          cfg.session = null; await save();
          try { window.dispatchEvent(new CustomEvent('quillix-sync-expired')); } catch (x) { /* no window */ }
          throw expiredError();
        }
        /* offline or the server is busy: keep the current keys and try again next time */
      } finally { refreshing = null; }
    })();
    return refreshing;
  }

  async function rest(method, path, body, extra) {
    if (!cfg.session && cfg.expired) throw expiredError();
    await refresh();
    let r = await fetch(cfg.url + '/rest/v1/' + path, { method, headers: headers(extra), body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && cfg.session) {
      await refresh(true);
      if (!cfg.session) throw expiredError();
      r = await fetch(cfg.url + '/rest/v1/' + path, { method, headers: headers(extra), body: body ? JSON.stringify(body) : undefined });
    }
    if (!r.ok) throw new Error('Sync error ' + r.status + ': ' + (await r.text()).slice(0, 200));
    const t = await r.text(); return t ? JSON.parse(t) : null;   // return=minimal answers 201/204 with an empty body
  }

  const objPath = id => cfg.session.user.id + '/' + id;
  async function uploadBlob(rec) {
    await refresh(); if (!cfg.session) throw expiredError();
    const body = rec.enc ? new Blob([rec.data], { type: 'application/octet-stream' }) : rec.data;
    const r = await fetch(cfg.url + '/storage/v1/object/quillix/' + objPath(rec.id), {
      method: 'POST', headers: { apikey: cfg.anon, Authorization: 'Bearer ' + cfg.session.access_token, 'x-upsert': 'true',
        'Content-Type': rec.enc ? 'application/octet-stream' : (rec.type || 'application/octet-stream') }, body });
    if (!r.ok) throw new Error('Blob upload failed ' + r.status);
  }
  async function downloadBlob(id, meta) {
    await refresh(); if (!cfg.session) throw expiredError();
    const r = await fetch(cfg.url + '/storage/v1/object/authenticated/quillix/' + objPath(id), { headers: { apikey: cfg.anon, Authorization: 'Bearer ' + cfg.session.access_token } });
    if (!r.ok) return;
    const buf = await r.arrayBuffer();
    if (meta.enc) await DB.put('blobs', { id, noteId: meta.noteId, type: meta.type, enc: true, iv: new Uint8Array(meta.iv), data: buf });
    else await DB.put('blobs', { id, noteId: meta.noteId, type: meta.type, enc: false, data: new Blob([buf], { type: meta.type }) });
  }

  /* ================= sync engine v2 =================
     The server table keeps one row per note/folder: id, updated_at (a version stamp), deleted, doc.
     Every device remembers, per note, the version it last saw on the server (state.notes[id].v) and the local
     `modified` value at that moment (state.notes[id].m). From that it can always tell who changed what:
       - local changed   = note.modified !== m
       - server changed  = server updated_at !== v
     Download: a server change is applied only if the note did not also change here; if both changed, the local
       version is kept as a separate "(conflict copy)" note and the server version takes the original's place.
     Upload: a change is written with "update only if the server still has version v" (compare-and-swap), so an
       upload can never overwrite an edit made on another device; if it was changed there, the same conflict copy
       rule applies. New notes are inserted; a clash on insert is treated the same way.
     What is on the server is found from a small manifest (id + version for every row), so device clocks being
     out of step never hide a change. Nothing is ever silently thrown away. */
  const STATE_KEY = 'syncstate';
  let state = null;
  async function loadState() {
    if (!state) state = await DB.kvGet(STATE_KEY, null);
    if (!state || !state.notes) state = { notes: {}, folders: {} };
    return state;
  }
  const saveState = () => DB.kvSet(STATE_KEY, state);
  const device = () => { const p = window.QuillixNative && QuillixNative.platform; return p === 'android' ? 'phone' : p === 'windows' ? 'PC' : 'browser'; };

  async function manifest() {
    const out = [];
    for (let off = 0; ; off += 1000) {
      const rows = await rest('GET', 'quillix_items?select=id,kind,updated_at,deleted&order=id.asc&limit=1000&offset=' + off);
      out.push(...rows); if (rows.length < 1000) break;
    }
    return out;
  }
  async function fetchRows(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 20) {
      const part = ids.slice(i, i + 20).map(id => '"' + String(id).replace(/"/g, '') + '"').join(',');
      out.push(...await rest('GET', 'quillix_items?select=*&id=in.(' + encodeURIComponent(part) + ')'));
    }
    return out;
  }

  async function applyRemote(row) {
    const { meta, doc, blobs } = row.doc || {};
    if (!meta || !doc) return false;
    for (const b of blobs || []) { if (!(await DB.get('blobs', b.id))) await downloadBlob(b.id, b); }
    // the note open in the editor is swapped in place so a stale copy in memory can never be saved over it
    const E = window.Editor, open = E && E.note && E.note.id === row.id;
    let d = doc;
    if (open && meta.locked) { if (!E.key) return false; try { d = Object.assign({ id: row.id }, await Vault.decryptJSON(E.key, doc.cipher)); } catch (e) { return false; } }
    await DB.putNote(meta); await DB.putDoc(doc);
    if (open) {   // swap the open note in place (without the editor saving its now-stale copy over it)
      const keep = E.noSave; E.noSave = true;
      try { await E.open(meta, d, E.key, { focusText: false }); } finally { E.noSave = keep; }
      if (typeof UI !== 'undefined') UI.toast('Updated with changes from your other device');
    }
    state.notes[row.id] = { v: row.updated_at, m: meta.modified };
    return true;
  }

  /* both sides changed: keep the local version as a new note, then let the server version take the original id */
  async function keepBoth(local, row) {
    const doc = await DB.getDoc(local.id);
    if (row && !row.deleted && row.doc && row.doc.doc && doc && JSON.stringify(row.doc.doc) === JSON.stringify(doc)) {   // same content after all
      state.notes[local.id] = { v: row.updated_at, m: local.modified }; return 0;
    }
    if (doc) {
      const id = DB.uid(); let s = JSON.stringify(doc);
      for (const b of await DB.blobsOf(local.id)) {
        const nid = b.id + '-' + id.replace(/[^\w]/g, '').slice(0, 4);
        await DB.put('blobs', Object.assign({}, b, { id: nid, noteId: id, synced: false })); s = s.split(b.id).join(nid);
      }
      const out = JSON.parse(s); out.id = id;
      const when = new Date(local.modified || Date.now()).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      // the copy keeps the date its contents were written, so it sits where it belongs in the list instead of jumping to
      // the top and looking like the newest version (the date is also in its title)
      const meta = Object.assign({}, local, { id, title: (local.title || 'Untitled') + ' (conflict copy · ' + device() + ' ' + when + ')', modified: local.modified || Date.now(), pinned: false });
      delete meta.shared;
      await DB.putDoc(out); await DB.putNote(meta);
    }
    if (row && !row.deleted) await applyRemote(row);
    else { delete state.notes[local.id]; }
    return 1;
  }

  async function pushNote(n, base, uid) {
    const doc = await DB.getDoc(n.id); if (!doc) return 'skip';
    const blobMeta = [];
    for (const b of await DB.blobsOf(n.id)) {
      blobMeta.push({ id: b.id, noteId: b.noteId, type: b.type, enc: b.enc, iv: b.iv ? Array.from(b.iv) : null });
      if (!b.synced) { await uploadBlob(b); b.synced = true; await DB.put('blobs', b); }
    }
    const v = Math.max(n.modified || 0, (base || 0) + 1);
    const body = { kind: 'note', updated_at: v, deleted: false, doc: { meta: n, doc, blobs: blobMeta } };
    if (base == null) {
      try { await rest('POST', 'quillix_items', [Object.assign({ id: n.id, user_id: uid }, body)], { Prefer: 'return=minimal' }); }
      catch (e) { if (/ 409:/.test(e.message)) return 'conflict'; throw e; }
    } else {
      const done = await rest('PATCH', 'quillix_items?id=eq.' + encodeURIComponent(n.id) + '&updated_at=eq.' + base + '&select=id', body, { Prefer: 'return=representation' });
      if (!done || !done.length) return 'conflict';
    }
    state.notes[n.id] = { v, m: n.modified };
    return 'ok';
  }

  /* mode: 'both' (default) | 'up' (send this device's changes only) | 'down' (fetch other devices' changes only).
     Returns {pushed, pulled, conflicts, changed:[ids]}. One run at a time: a second caller shares the running one. */
  let running = null, wiping = false;
  function run(onProgress, mode) {
    if (typeof onProgress === 'string') { mode = onProgress; onProgress = null; }
    if (wiping) return Promise.reject(new Error('Deleting your cloud data…'));
    if (!running) running = runOnce(onProgress, mode || 'both').finally(() => { running = null; });
    return running;
  }
  async function runOnce(onProgress, mode) {
    if (configured() && !signedIn() && cfg.expired) throw expiredError();
    if (!configured() || !signedIn()) throw new Error('Sync is not set up');
    await refresh(); await loadState();
    if (window.Editor && Editor.note && Editor.dirty) await Editor.save(true);   // the open note's latest typing counts as a local change
    if (state.user && state.user !== cfg.session.user.id) state = { notes: {}, folders: {} };   // another account: start fresh
    state.user = cfg.session.user.id;
    // "Delete my cloud data" was used on another device: stop syncing here instead of sending everything back
    const wiped = +(((cfg.session.user || {}).user_metadata || {}).quillix_wiped_at) || 0;
    if (wiped > (state.wipeSeen || 0)) {
      if (Object.keys(state.notes).length && (cfg.signedInAt || 0) < wiped) {
        await forgetSynced(wiped); cfg.session = null; cfg.lastSync = 0; await save();
        const e = new Error('Your cloud data was deleted from another device, so this device signed out of sync. Your notes here are kept.'); e.wiped = true; throw e;
      }
      if (Object.keys(state.notes).length) { await forgetSynced(wiped); cfg.lastSync = 0; state.user = cfg.session.user.id; }   // signed in again since: start over
      state.wipeSeen = wiped; await saveState();
    }
    const uid = cfg.session.user.id, legacy = cfg.lastSync || 0;   // pre-v2 devices: notes edited after their last sync count as changed here
    const say = m => onProgress && onProgress(m);
    let pushed = 0, pulled = 0, conflicts = 0; const changed = [];
    say('Checking what changed…');
    const man = await manifest(), remote = new Map(man.map(r => [r.id, r]));
    const locals = await DB.listNotes(), byId = new Map(locals.map(n => [n.id, n]));
    const localChanged = n => { const st = state.notes[n.id]; if (st) return n.modified !== st.m; const r = remote.get(n.id); return !r || (r.updated_at !== n.modified && (n.modified || 0) > legacy); };

    // ---- download
    if (mode !== 'up') {
      say('Downloading changes…');
      const want = [];
      for (const r of man) {
        if (r.kind === 'folder') continue;
        const st = state.notes[r.id], cur = byId.get(r.id);
        if (st && st.v === r.updated_at) continue;                                   // nothing new on the server
        if (!st && cur && cur.modified === r.updated_at) { state.notes[r.id] = { v: r.updated_at, m: cur.modified }; continue; }   // first v2 run: already identical
        if (r.deleted && !cur) { state.notes[r.id] = { v: r.updated_at, m: null }; continue; }
        want.push(r.id);
      }
      for (const row of await fetchRows(want)) {
        const cur = byId.get(row.id), dirty = cur && localChanged(cur);
        if (row.deleted) {
          if (dirty) continue;                                                       // edited here after it was deleted elsewhere: keep it, the upload restores it
          await DB.deleteNote(row.id); state.notes[row.id] = { v: row.updated_at, m: null }; pulled++; changed.push(row.id); continue;
        }
        if (dirty) { conflicts += await keepBoth(cur, row); changed.push(row.id); continue; }
        if (await applyRemote(row)) { pulled++; changed.push(row.id); }
      }
      for (const r of man) if (r.kind === 'folder') {
        const cur = (await DB.listFolders()).find(f => f.id === r.id);
        if (cur && (cur.modified || 0) >= r.updated_at) continue;
        const [row] = await fetchRows([r.id]); if (row && row.doc) { await DB.putFolder(row.doc); pulled++; }
      }
      await saveState();
    }

    // ---- upload
    if (mode !== 'down') {
      say('Uploading changes…');
      for (const n0 of await DB.listNotes()) {
        if (!localChanged(n0)) continue;
        const n = (await DB.getNote(n0.id)) || n0, r = remote.get(n.id), st = state.notes[n.id];
        const base = r ? (st ? st.v : r.updated_at) : null;   // gone from the server (cloud data deleted): send it as new
        const res = await pushNote(n, base, uid);
        if (res === 'ok') pushed++;
        else if (res === 'conflict') {
          const [row] = await fetchRows([n.id]);
          conflicts += await keepBoth(n, row); changed.push(n.id);
          // the conflict copy is a brand new note: send it straight away
          for (const c of (await DB.listNotes()).filter(x => !state.notes[x.id] && !remote.has(x.id) && x.id !== n.id && localChanged(x))) { if (await pushNote(c, null, uid) === 'ok') pushed++; }
        }
        await saveState();
      }
      for (const f of await DB.listFolders()) {
        const r = remote.get(f.id);
        if ((f.modified || 0) > (r ? r.updated_at : -1)) {
          await rest('POST', 'quillix_items?on_conflict=id', [{ id: f.id, user_id: uid, kind: 'folder', updated_at: f.modified, deleted: !!f.deleted, doc: f }],
            { Prefer: 'resolution=merge-duplicates,return=minimal' });
          pushed++;
        }
      }
    }
    cfg.lastSync = Date.now(); cfg.lastMode = mode;
    await save(); await saveState();
    return { pushed, pulled, conflicts, changed };
  }

  /* Cheap "anything new?" check (newest 25 rows only) so another device's edits show up within a minute.
     Anything it misses (e.g. a device whose clock is behind) is still caught by the next full run. */
  async function peek() {
    if (!configured() || !signedIn()) return false;
    await loadState();
    const rows = await rest('GET', 'quillix_items?select=id,kind,updated_at&order=updated_at.desc&limit=25');
    return rows.some(r => r.kind === 'note' && (!state.notes[r.id] || state.notes[r.id].v !== r.updated_at));
  }

  /* Tell the server a note was permanently deleted so other devices drop it. */
  async function pushDelete(id) {
    if (!configured() || !signedIn()) return;
    try {
      await loadState();
      const v = Date.now();
      await rest('PATCH', 'quillix_items?id=eq.' + encodeURIComponent(id), { updated_at: v, deleted: true, doc: {} }, { Prefer: 'return=minimal' });
      state.notes[id] = { v, m: null }; await saveState();
    } catch (e) { /* offline: ignore */ }
  }

  /* ---- Settings > Cloud sync > Delete my cloud data ----
     Removes everything this account synced: notes and folders (quillix_items), their files, and the notes it shared
     (with their people and files). The notes on this device are kept and this device signs out. A timestamp in the
     account's own profile tells the other devices, which then sign out at their next sync instead of uploading again. */
  async function authUser(body) {
    const r = await fetch(cfg.url + '/auth/v1/user', { method: 'PUT', headers: headers(), body: JSON.stringify(body) });
    if (!r.ok) throw new Error('Could not update your account (' + r.status + ').');
    const u = await r.json(); if (u && u.id) cfg.session.user = u;
    return u;
  }
  async function removeFiles(prefix) {
    for (let round = 0; round < 50; round++) {
      const r = await fetch(cfg.url + '/storage/v1/object/list/quillix', { method: 'POST', headers: headers(), body: JSON.stringify({ prefix, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } }) });
      if (!r.ok) throw new Error('Could not list your files (' + r.status + ').');
      const names = (await r.json()).filter(o => o && o.name && o.id !== null).map(o => prefix + '/' + o.name);
      if (!names.length) return;
      const d = await fetch(cfg.url + '/storage/v1/object/quillix', { method: 'DELETE', headers: headers(), body: JSON.stringify({ prefixes: names }) });
      if (!d.ok) throw new Error('Could not delete your files (' + d.status + ').');
    }
    throw new Error('Some files could not be deleted.');
  }
  async function forgetSynced(at) {
    state = { notes: {}, folders: {}, wipeSeen: at || Date.now() }; await saveState();
    for (const b of await DB.all('blobs')) if (b.synced || b.shUp) { b.synced = false; delete b.shUp; await DB.put('blobs', b); }
    const E = window.Editor;
    for (const n of await DB.listNotes()) if (n.shared && n.shared.role === 'owner') {   // shared by this account: not shared any more
      delete n.shared; await DB.putNote(n);
      if (E && E.note && E.note.id === n.id) delete E.note.shared;
    }
  }
  async function deleteCloud(onProgress) {
    if (!configured() || !signedIn()) throw new Error('You are not signed in.');
    if (running) { try { await running; } catch (e) { /* carry on */ } }
    wiping = true;
    try {
      const say = m => onProgress && onProgress(m);
      await refresh(); await loadState();
      const uid = cfg.session.user.id, at = Date.now();
      await authUser({ data: { quillix_wiped_at: at } });   // first, so other devices stop sending notes back meanwhile
      say('Removing shared notes…');
      for (const n of await rest('GET', 'quillix_shared_notes?owner_id=eq.' + encodeURIComponent(uid) + '&select=id')) {
        await rest('DELETE', 'quillix_shares?note_id=eq.' + encodeURIComponent(n.id));
        await removeFiles('shared/' + n.id);
        await rest('DELETE', 'quillix_shared_notes?id=eq.' + encodeURIComponent(n.id));
      }
      say('Removing pictures and recordings…');
      await removeFiles(uid);
      say('Removing notes…');
      await rest('DELETE', 'quillix_items?user_id=eq.' + encodeURIComponent(uid));
      if ((await rest('GET', 'quillix_items?select=id&limit=1')).length) throw new Error('Some notes are still on the server.');
      await forgetSynced(at);
      cfg.session = null; cfg.lastSync = 0; await save();
      return true;
    } finally { wiping = false; }
  }

  return { load, configured, signedIn, signIn, signOut, signInGoogle, signInGoogleLegacy, finishRedirect, DEFAULT, run, peek, pushDelete, rest, deleteCloud, refresh, getCfg: () => cfg, info: () => cfg && { url: cfg.url, email: cfg.email, lastSync: cfg.lastSync, expired: cfg.expired || null } };
})();

/* Auto sync: keeps the cloud copy current so an unfinished note is not lost if the app is closed or the device sleeps.
   Notes are always saved on the device within a second of typing; this pushes them to Supabase too:
   a few seconds after changes stop, every 5 minutes while the app is open (plus a tiny check for other devices' changes every 15 seconds while it is on screen), when the app goes to the background or
   comes back, when the connection returns, and right before the Windows app closes. Each run also counts as activity
   for the Supabase project, which stops the free plan pausing it while you use any app on it at least weekly. */
const AutoSync = {
  busy: false, timer: null, last: 0, lastError: '',
  on() { return window.App && App.prefs.autoSync !== false && Sync.configured() && Sync.signedIn(); },
  soon(ms) {                                            // debounce, but never wait more than 15 s after the first change
    if (!this.on() || this.busy) return; clearTimeout(this.timer);
    if (!this.first) this.first = Date.now();
    const wait = Math.max(0, Math.min(ms == null ? 5000 : ms, this.first + 15000 - Date.now()));
    this.timer = setTimeout(() => this.now(), wait);
  },
  async now(force) {
    if (this.busy && force && this.cur) { await this.cur.catch(() => { }); }   // closing: wait for the run in progress, then push again
    if (!this.on() || this.busy || navigator.onLine === false) return false;
    this.cur = this._run(); return this.cur;
  },
  async _run() {
    this.busy = true; clearTimeout(this.timer); this.first = 0;
    try {
      if (window.Editor && Editor.note && Editor.dirty) await Editor.save(true);
      const r = await Sync.run(); this.last = Date.now(); this.lastError = '';
      if (r.pulled || r.conflicts || r.pushed) await App.refresh();
      if (r.conflicts) UI.toast(r.conflicts === 1 ? 'A note was changed on two devices. Both versions are kept: look for "(conflict copy)".' : r.conflicts + ' notes were changed on two devices. Both versions are kept: look for "(conflict copy)".', 8000);
      return true;
    } catch (e) { this.lastError = e.message || String(e); console.warn('auto sync', e); return false; }
    finally { this.busy = false; }
  },
  status() {
    if (!this.on()) return App.prefs.autoSync === false ? 'Off' : (Sync.info() || {}).expired ? 'Paused · sign in again' : 'Sign in to turn on';
    if (this.lastError) return 'Last attempt failed: ' + this.lastError.slice(0, 60);
    const t = this.last || (Sync.info() || {}).lastSync; if (!t) return 'On';
    const m = Math.round((Date.now() - t) / 60000); return 'On · last synced ' + (m < 1 ? 'just now' : m + ' min ago');
  },
  init() {
    const putNote = DB.putNote, putFolder = DB.putFolder;
    DB.putNote = async n => { const r = await putNote(n); if (!AutoSync.busy) AutoSync.soon(); return r; };
    DB.putFolder = async f => { const r = await putFolder(f); if (!AutoSync.busy) AutoSync.soon(); return r; };
    setInterval(() => this.now(), 5 * 60000);
    // the sign-in expired during a background sync: say so once, instead of failing quietly
    window.addEventListener('quillix-sync-expired', () => { try { UI.pageRefresh(); UI.toast('Sync is paused: this device needs to sign in again. Settings › Cloud sync.', 9000); } catch (e) { /* no page open */ } });
    // quick check every 15 s while the app is on screen (newest 25 versions, ~2 KB), so the other device's edits show up fast
    setInterval(async () => { if (document.hidden || this.busy || !this.on() || navigator.onLine === false) return; try { if (await Sync.peek()) this.now(); } catch (e) { /* offline */ } }, 15000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.now(true); else this.soon(1500); });
    window.addEventListener('online', () => this.soon(1500));
    window.addEventListener('pagehide', () => { if (window.Editor && Editor.note) Editor.save(true); });
    // Windows app: main process waits for this before closing the window (up to a few seconds)
    window.__beforeQuit = async () => {
      try { if (window.Editor && Editor.note) await Editor.save(true); } catch (e) { /* saved locally anyway */ }
      if (this.on()) await Promise.race([this.now(true), new Promise(r => setTimeout(r, 6000))]);
      return true;
    };
    // Android app: sync when the app is sent to the background
    try { const P = window.Capacitor && Capacitor.Plugins; if (P && P.App) P.App.addListener('appStateChange', s => { if (!s.isActive) this.now(true); else this.soon(1500); }); } catch (e) { /* not in the Android app */ }
    this.soon(3000);
  },
};
