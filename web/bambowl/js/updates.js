/* "Update available": every time Bambowl opens (and from Help › Check for updates) it reads its Zenith Gen Orbit feed,
   https://pandalume.github.io/api/bambowl/android.json (Studio Standards section 6):
     {"name": "1.6.2", "code": 9, "apk": "https://…/Bambowl-1.6.2.apk", "notes": "One line", "sha256": "…", "size": 8046453, "page": "…"}
   When its code is higher than the installed versionCode, a popup offers the update each time Bambowl opens, however
   often it was turned down, until the update is installed; a bar above the bottom buttons keeps offering it meanwhile.
   "Opens" means a fresh start, or coming back after 30 minutes or more away (not a quick switch to copy a link).
   Neither shows over another sheet or dialog (a shared link being imported, What's new): then it waits for the next open.
   Update (one tap): the app downloads the APK itself with a progress bar, checks its SHA-256 and size, and hands it to
   Android's installer, which asks to confirm. Anything that goes wrong opens Bambowl's Zenith page in the browser
   (the feed's "page"), whose Download button works: never the feed's github.com APK address, which Android hands to
   the GitHub app on phones that have it (Studio Standards §6). Nothing is installed without the person tapping Update
   and confirming. */
var Updates = (function () {
  // the published web app (its index.html carries the web version, tools/build-web.mjs) checks its own feed (below)
  if (Native.isWebApp) return WebUpdates();
  // Windows (desktop/, from 1.6.12) reads windows.json: {name, notes, page, files: {setup: {url, size, sha256}, portable}};
  // the installed copy updates itself with the checked Setup file, the portable copy opens the page to download
  var WIN = Native.isWindows;
  var MANIFEST = 'https://pandalume.github.io/api/bambowl/' + (WIN ? 'windows' : 'android') + '.json', PAGE = 'https://pandalume.github.io/apps/bambowl/';
  var KEY = 'bambowl_update', AWAY = 30 * 60e3;
  var u = load(), busy = false, asked = false, barClosed = false, hiddenAt = 0;   // asked, barClosed: this open only

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(u)); } catch (e) { /* full */ } }

  /* the newer version on offer, or null */
  function available() {
    var me = Native.appVersion(), l = u.latest;
    if (WIN) return l && newerVersion(l.name, me.name) ? l : null;
    return l && me.code && l.code > me.code ? l : null;
  }
  function check() {
    if (Native.isDev()) return Promise.resolve(null);                   // Bambowl Dev: updates come from the PC, not Zenith
    return Native.http({ url: MANIFEST + '?t=' + Date.now(), timeout: 15000 }).then(function (res) {
      if (res.status === 404) { u.latest = null; u.at = Date.now(); persist(); show(); return null; }   // no release yet
      if (res.status !== 200) throw new Error('update check ' + res.status);
      var j = JSON.parse(res.body);
      if (WIN && j && j.files) {                                      // the Windows feed in the Android shape
        var s = j.files.setup || {};
        j = { name: j.name, code: 0, apk: s.url || j.page, sha256: s.sha256, size: s.size, notes: j.notes, page: j.page };
        if (!/^\d+\.\d+\.\d+/.test(j.name || '')) throw new Error('update file');
      } else if (!j || typeof j.code !== 'number' || !/^https:\/\//.test(j.apk || '')) throw new Error('update file');
      u.latest = { name: String(j.name || ''), code: j.code, apk: j.apk, notes: String(j.notes || '').slice(0, 200),
                   sha256: /^[0-9a-f]{64}$/i.test(j.sha256 || '') ? j.sha256 : '', size: +j.size || 0,
                   page: /^https:\/\//.test(j.page || '') && !/(^|\.)github\.com\//.test(String(j.page).replace(/^https:\/\//, '')) ? j.page : PAGE };
      u.at = Date.now(); persist(); show();
      return available();
    }).catch(function () { show(); return available(); });                 // offline: try again next time
  }
  function show() {
    var bar = document.getElementById('update-bar'), l = available();
    if (busy) return;
    if (!l || barClosed) { bar.hidden = true; return; }
    bar.innerHTML = '<span class="txt"><b>Bambowl ' + escapeHtml(l.name) + ' is ready</b>' + (l.notes ? '<small>' + escapeHtml(l.notes) + '</small>' : '') + '</span>' +
      '<button class="btn btn-sm btn-primary" id="update-get">Update</button><button class="iconbtn" id="update-later" aria-label="Later">' + ic('x') + '</button>';
    bar.hidden = false;
    document.getElementById('update-get').onclick = function () { download(l); };
    document.getElementById('update-later').onclick = function () { barClosed = true; bar.hidden = true; };   // until Bambowl opens again
  }
  /* the fallback: Bambowl's page on Zenith Gen Orbit, where Download works on every phone */
  function inBrowser(l, why) {
    toast((why ? why + ' ' : '') + (WIN ? 'Opening Bambowl\u2019s page: download the new version there.' : 'Opening Bambowl\u2019s page: tap Download there, then open the file and tap Install.'));
    Native.openExternal(l.page || PAGE);
  }
  function download(l) {
    if (busy) return;
    if (!Native.canInstall || !l.sha256 || Native.appVersion().portable) return inBrowser(l);
    var bar = document.getElementById('update-bar');
    busy = true;
    bar.innerHTML = '<span class="txt"><b>Downloading Bambowl ' + escapeHtml(l.name) + '…</b><span class="upd-track"><span class="upd-fill" id="update-fill"></span></span></span>';
    bar.hidden = false;
    Native.installUpdate(l.apk, l.sha256, l.size, function (p) {
      var f = document.getElementById('update-fill'); if (f) f.style.transform = 'scaleX(' + Math.max(0, Math.min(1, p)) + ')';
    }).then(function (state) {
      busy = false; show();
      toast(state === 'perm' ? 'Allow Bambowl to install updates in the screen that opened, then tap Update again.'
        : state === 'installing' ? 'Installing… Bambowl will open again in a moment.' : 'Tap Install to finish the update.');
    }, function (e) {
      busy = false; show();
      inBrowser(l, e.message === 'mismatch' ? 'The download didn\u2019t check out, so it was deleted.' : 'Couldn\u2019t download the update here.');
    });
  }

  /* the popup: once per open, never over anything else */
  function offer() {
    var l = available();
    if (!l || asked || busy || openStack.length) return;
    asked = true;
    confirmDialog('Bambowl ' + l.name + ' is ready', (l.notes ? l.notes.replace(/([^.!?])$/, '$1.') + ' ' : '') + 'Update now? Your recipes stay as they are.', 'Update',
      function () { download(l); }, { cancelLabel: 'Not now' });
  }
  /* Bambowl opened: read the feed, then offer the update (a moment later, after anything the open itself shows) */
  function opened() {
    asked = false; barClosed = false;
    return check().then(function (l) { if (l) setTimeout(offer, 1500); return l; });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt >= AWAY) opened(); else show();
  });
  return { check: check, opened: opened, available: available, download: download };
})();

/* The web app (Studio Standards §13; https://pandalume.github.io/web/bambowl/, also on iPhone home screens): a published
   web version reaches people only when their browser fetches it again, and a home-screen web app can stay open for days.
   So, like the APK, it checks for itself: on start and every time it comes back to the screen it reads
   https://pandalume.github.io/api/bambowl/web.json ({"name": "1.6.11", "notes": "…", "url": "…"}, never from a cache) and,
   when its name is newer than this copy's version (web/version.json, also written into index.html by
   tools/build-web.mjs), shows a bar: New version · <notes> · Reload. Only Reload reloads, never by itself, so nothing
   being typed is lost. No service worker, so a reload fetches the new files (their links carry ?v=<version>). */
/* is version a newer than b? (1.6.12 > 1.6.9) */
function newerVersion(a, b) {
  var x = /^(\d+)\.(\d+)\.(\d+)/.exec(String(a || '')), y = /^(\d+)\.(\d+)\.(\d+)/.exec(String(b || ''));
  if (!x || !y) return false;
  for (var i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i];
  return false;
}
function WebUpdates() {
  var FEED = 'https://pandalume.github.io/api/bambowl/web.json';
  var latest = null, barClosed = false, last = 0;

  function parts(v) { var m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v || '')); return m ? [+m[1], +m[2], +m[3]] : null; }
  function newer(a, b) {                                   // is version a newer than b?
    var x = parts(a), y = parts(b); if (!x || !y) return false;
    for (var i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  }
  function mine() { return Native.appVersion().name; }
  function available() { return latest && newer(latest.name, mine()) ? latest : null; }
  function check() {
    if (!parts(mine())) return Promise.resolve(null);       // run from the source folder, not a published web app
    last = Date.now();
    return fetch(FEED + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (r.status === 404) { latest = null; return null; }   // no web release yet
      if (!r.ok) throw new Error('web update check ' + r.status);
      return r.json().then(function (j) {
        latest = j && parts(j.name) ? { name: String(j.name), notes: String(j.notes || '').slice(0, 200) } : null;
        return available();
      });
    }).catch(function () { return available(); }).then(function (l) { show(); return l; });
  }
  function show() {
    var bar = document.getElementById('update-bar'), l = available();
    if (!l || barClosed) { bar.hidden = true; return; }
    bar.innerHTML = '<span class="txt"><b>New version</b>' + (l.notes ? '<small>' + escapeHtml(l.notes) + '</small>' : '') + '</span>' +
      '<button class="btn btn-sm btn-primary" id="update-get">Reload</button><button class="iconbtn" id="update-later" aria-label="Later">' + ic('x') + '</button>';
    bar.hidden = false;
    document.getElementById('update-get').onclick = function () { reload(); };
    document.getElementById('update-later').onclick = function () { barClosed = true; bar.hidden = true; };   // until it comes back to the screen
  }
  function reload() {
    try { saveStateNow(); } catch (e) { /* nothing to save */ }
    location.reload();
  }
  function opened() { barClosed = false; return check(); }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (Date.now() - last > 60e3) opened(); else show();    // back on the screen (a quick flick away doesn't ask again)
  });
  return { check: check, opened: opened, available: available, download: function () { reload(); } };
}
