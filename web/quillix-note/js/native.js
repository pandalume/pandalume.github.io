/* The web version (Studio Standards §13) lives on the studio's shared address next to its other web apps, so every name
   it stores under (database, saved settings, caches) starts with its id. QX_WEB is only set by the web build. */
window.QX = { web: !!window.QX_WEB, key: function (k) { return (window.QX_WEB ? 'quillix-note:' : '') + k; } };

/* if the startup screen's script could not load, the app still starts: deferred work simply runs straight away */
if (!window.Boot) { var bt = document.getElementById('boot'); if (bt) bt.remove(); window.Boot = { done: true, q: [], after: function (fn) { setTimeout(fn, 0); }, ready: function () { }, finish: function () { } }; }

/* Android (Capacitor) bridge: exposes the QuillixNative plugin as window.QuillixNative, the same interface Electron's preload provides.
   Does nothing in a normal browser or in the Windows app. */
(function () {
  var C = window.Capacitor;
  if (!C || window.QuillixNative || !(C.isNativePlatform && C.isNativePlatform())) return;
  var P = C.Plugins && C.Plugins.QuillixNative; if (!P) return;
  window.QuillixNative = {
    platform: 'android',
    saveFile: function (name, mime, data) { return P.saveFile({ name: name, mime: mime, data: data }).then(function (r) { if (typeof UI !== 'undefined') UI.toast('Saved to Downloads: ' + (r && r.name || name), 4000); }); },
    shareFile: function (name, mime, data) { return P.shareFile({ name: name, mime: mime, data: data }); },
    openUrl: function (url) { return P.openUrl({ url: url }); },
    /* reminders that fire while the app is closed: the full list of upcoming ones replaces what is scheduled */
    syncReminders: function (items) { return P.syncReminders({ items: items }); },
    notifyPermission: function () { return P.notifyPermission().then(function (r) { return !!(r && r.granted); }); },
    saveBackup: function (name, data, keep) { return P.saveBackup({ name: name, data: data, keep: keep || 5 }).then(function (r) { return r && r.where; }); },
    /* what the app was opened with: {openNote:id} from a reminder, or {title, text, files} shared from another app */
    takeIntent: function () {
      return P.takeIntent().then(function (r) {
        r = r || {};
        if (!r.files || !r.files.length) return r;
        return Promise.all(r.files.map(function (f) {
          return fetch(C.convertFileSrc(f.path)).then(function (x) { return x.blob(); }).then(function (b) { return new File([b], f.name, { type: f.type || b.type || '' }); });
        })).then(function (files) { r.files = files; return r; });
      });
    },
    onIntent: function (cb) { try { P.addListener('intent', cb); } catch (e) { /* older build */ } },
    /* version for About and the update check: {name, code} */
    appInfo: function () { return P.appInfo(); },
    /* while text is selected the note runs behind the keyboard (Editor.selectAssist); resolves {ok} (Android 11+) */
    kbOverlay: function (on) { return P.kbOverlay({ on: !!on }).catch(function () { return { ok: false }; }); },
    selHold: function (on) { return P.selHold({ on: !!on }).catch(function () { return { ok: false }; }); },
    showKeyboard: function () { return P.showKeyboard ? P.showKeyboard({}).catch(function () { return { ok: false }; }) : Promise.resolve({ ok: false }); },
    hideKeyboard: function () { return P.hideKeyboard ? P.hideKeyboard({}).catch(function () { return { ok: false }; }) : Promise.resolve({ ok: false }); },
    toolsOpen: function (on) { return P.toolsOpen ? P.toolsOpen({ on: !!on }).catch(function () { return { ok: false }; }) : Promise.resolve({ ok: false }); },
    selEdge: function (o) { return P.selEdge ? P.selEdge(o || { on: false }).catch(function () { return { ok: false }; }) : Promise.resolve({ ok: false }); },
    /* handwriting to text with Google ML Kit on the phone: payload is JSON {lang, download, lines}; resolves to the text */
    recognizeInk: function (payload) { return P.recognizeInk({ data: payload }).then(function (r) { return (r && r.text) || ''; }, function (e) { throw new Error(e && e.message || String(e)); }); },
    inkModels: function () { return P.inkModels(); },
    inkDownload: function (lang) { return P.inkDownload({ lang: lang }); },
    inkDelete: function (lang) { return P.inkDelete({ lang: lang }); },
    /* one-tap update: download the APK, check it against the feed's SHA-256 and size, then open Android's installer.
       Resolves 'installing', or 'permission' when the user first has to allow Quillix Note to install updates. */
    installUpdate: function (url, sha256, size, onProgress) {
      var handle = null, done = function () { if (handle && handle.remove) handle.remove(); };
      return Promise.resolve(P.addListener('updateProgress', function (e) { if (onProgress && e) onProgress(e.done || 0, e.total || 0); }))
        .then(function (h) { handle = h; return P.downloadUpdate({ url: url, sha256: sha256, size: size || 0 }); })
        .then(function (r) { done(); return r && r.status; }, function (e) { done(); throw new Error(e && e.message || String(e)); });
    },
    /* picked files are copied into the app cache natively, then read through Capacitor's local file URL */
    pickFiles: function (accept, multiple, capture) {
      var MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', quillix: 'application/zip', inkpad: 'application/zip', zip: 'application/zip', md: 'text/markdown', txt: 'text/plain' };
      var req = capture ? P.capturePhoto() : P.pickFiles({ accept: accept || '', multiple: !!multiple });
      return req.then(function (r) {
        return Promise.all((r.files || []).map(function (f) {
          return fetch(C.convertFileSrc(f.path)).then(function (x) { return x.blob(); }).then(function (b) {
            var ext = (f.name.split('.').pop() || '').toLowerCase();
            return new File([b], f.name, { type: f.type || MIME[ext] || b.type || '' });
          });
        }));
      });
    }
  };
})();
