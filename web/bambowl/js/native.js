/* Bridge to the Android host (window.BambowlAndroid, see android/.../MainActivity.java).
   Every call has a browser fallback, so the same web/ folder also runs in a normal browser. */
var Native = (function () {
  var A = window.BambowlAndroid || null;
  var pending = {}, seq = 0, updWait = {};
  window.__bambowlNote = function (id) { var f = Native._notes && Native._notes[id]; if (f) { delete Native._notes[id]; try { f(); } catch (e) { console.error(e); } } };
  window.__bambowlUpd = function (id, state, v) { var f = updWait[id]; if (f) f(state, v); };

  /* the host calls this when an HTTP request it ran for us finishes */
  window.__bambowlHttpDone = function (id, status, body, error) {
    var p = pending[id]; if (!p) return;
    delete pending[id];
    if (error) p.reject(new Error(error)); else p.resolve({ status: status, body: body });
  };

  function utf8ToB64(text) {
    var bytes = new TextEncoder().encode(text), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  return {
    isAndroid: !!A,          // a native host: the Android app, or the Windows app (desktop/preload.cjs gives the same bridge)
    isWindows: !!window.BambowlDesktop,
    /* the published web app (tools/build-web.mjs writes its version into index.html), not the source opened in a browser */
    isWebApp: !A && !!document.querySelector('meta[name="bambowl-web-version"]'),

    /* save a text file to Downloads (Android) or trigger a browser download */
    saveFile: function (name, mime, text) {
      if (A) return A.saveFile(name, mime, utf8ToB64(text));
      var url = URL.createObjectURL(new Blob([text], { type: mime }));
      var a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      return 'Downloads';
    },

    /* system share sheet */
    share: function (title, text) {
      if (A && !window.BambowlDesktop) { A.shareText(title, text); return Promise.resolve(true); }
      if (navigator.share) return navigator.share({ title: title, text: text }).then(function () { return true; }, function () { return false; });
      if (navigator.clipboard) return navigator.clipboard.writeText(text).then(function () { return 'copied'; });
      return Promise.resolve(false);
    },

    /* print a self-contained HTML page (Android print service / browser print dialog) */
    print: function (title, html) {
      if (A) { A.printHtml(title, html); return true; }
      var w = window.open('', '_blank'); if (!w) return false;
      w.document.write(html); w.document.close();
      setTimeout(function () { try { w.print(); } catch (e) { /* closed */ } }, 300);
      return true;
    },

    /* HTTP without CORS limits on Android (the host makes the request); plain fetch in a browser.
       opt.binary: the body comes back base64-encoded (photos). */
    http: function (opt) {
      var method = opt.method || 'GET', headers = opt.headers || {}, body = opt.body || '', timeout = opt.timeout || 120000;
      if (A) {
        return new Promise(function (resolve, reject) {
          var id = 'h' + (++seq);
          pending[id] = { resolve: resolve, reject: reject };
          A.http(id, method, opt.url, JSON.stringify(headers), body, timeout, !!opt.binary);
        });
      }
      var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, timeout);
      return fetch(opt.url, { method: method, headers: headers, body: method === 'GET' ? undefined : body, signal: ctl.signal })
        .then(function (r) {
          if (!opt.binary) return r.text().then(function (b) { return { status: r.status, body: b }; });
          return r.arrayBuffer().then(function (buf) {
            var bytes = new Uint8Array(buf), bin = '';
            for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            return { status: r.status, body: btoa(bin) };
          });
        })
        .finally(function () { clearTimeout(t); });
    },

    /* Bambowl's own browser, which keeps you signed in to sites.
       mode 'import': shows "Import this page", which sends the page to window.__bambowlImported({url, title, text}).
       mode 'signin': a plain browser for signing in. Returns false outside the Android app. */
    openBrowser: function (url, mode) { if (!A) return false; A.openBrowser(url, mode || 'import'); return true; },

    /* sign out of every site used in Bambowl's browser (recipes and settings are untouched) */
    signOutSites: function () { if (A) A.signOutSites(); },

    /* names (never values) of the cookies Bambowl's browser holds for a site: shows whether you're signed in */
    cookieNames: function (url) { return A ? String(A.cookieNames(url) || '').split(',').filter(Boolean) : []; },

    /* sign out of one site: urls of that site, e.g. ['https://www.facebook.com', 'https://m.facebook.com'] */
    signOutSite: function (urls) { if (A) A.signOutSite(urls.join(',')); },

    /* Google sign-in page: a Chrome custom tab on Android (returns to <app id>://auth-callback), the same tab in a browser */
    openAuth: function (url) { if (A) A.openAuth(url); else location.href = url; },

    /* sign-in result that launched the app (once), '' if none */
    takeAuth: function () { return A ? String(A.takeAuth() || '') : ''; },

    /* this phone's push-alert address (Firebase), '' outside the Android app or before Firebase has given one */
    pushToken: function () { return A && A.pushToken ? String(A.pushToken() || '') : ''; },

    /* what a tapped alert should open ({chat: user id} or {friends: '1'}), once; null if nothing */
    takeOpen: function () { if (!A || !A.takeOpen) return null; var s = String(A.takeOpen() || ''); return s ? JSON.parse(s) : null; },

    /* the installed app's version {name, code}; in a browser, the web app's version, which tools/build-web.mjs writes
       into index.html (<meta name="bambowl-web-version">, the same as web/version.json; "web" when run from the source) */
    appVersion: function () {
      var v = null; try { v = A && A.appVersion ? JSON.parse(A.appVersion()) : null; } catch (e) { /* old host */ }
      if (v && v.code) return v;
      var m = document.querySelector('meta[name="bambowl-web-version"]');
      return { name: (m && m.content) || 'web', code: 0, web: true };
    },
    /* the app's id: com.jon.bambowl, or com.jon.bambowl.dev in the separate "Bambowl Dev" test app */
    appId: function () { return Native.appVersion().id || 'com.jon.bambowl'; },
    isDev: function () { return /\.dev$/.test(Native.appId()); },

    /* keeps the screen on (cooking mode); in a browser, the Screen Wake Lock where available */
    keepAwake: function (on) {
      if (A && A.keepAwake) { A.keepAwake(!!on); return; }
      try {
        if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { Native._lock = l; }, function () {});
        else if (!on && Native._lock) { Native._lock.release(); Native._lock = null; }
      } catch (e) { /* not supported */ }
    },

    /* one-tap update: download, check SHA-256 and size, hand to Android's installer. Resolves "ok" (installer shown)
       or "perm" (Android asked to allow installs from Bambowl first); rejects on any failure. Android only. */
    canInstall: !!(A && A.installUpdate),
    installUpdate: function (url, sha, size, onProgress) {
      return new Promise(function (resolve, reject) {
        var id = ++seq;
        updWait[id] = function (state, v) {
          if (state === 'p') { if (onProgress) onProgress(+v); return; }
          delete updWait[id];
          if (state === 'err') reject(new Error(v || 'failed')); else resolve(state);
        };
        A.installUpdate(id, url, sha, size || 0);
      });
    },

    /* hands-free cooking: the phone's speech recognition and text-to-speech. Events arrive at
       window.__bambowlVoice({type: 'listening' | 'partial' | 'heard' (texts) | 'spoken' | 'voices' (list) |
       'denied' | 'error' | 'noSpeech'}). Voice settings ({engine, name, rate, online}) are kept per phone in
       localStorage 'bambowl_voice'. In a browser, the Web Speech API stands in where it exists. */
    voice: {
      settings: function (set) {
        var v = {}; try { v = JSON.parse(localStorage.getItem('bambowl_voice')) || {}; } catch (e) { /* none */ }
        if (set) { v = Object.assign(v, set); try { localStorage.setItem('bambowl_voice', JSON.stringify(v)); } catch (e) { /* full */ } }
        return { engine: v.engine || '', name: v.name || '', label: v.label || '', rate: +v.rate || 1, online: !!v.online };
      },
      available: function () {
        if (A) return !!(A.voiceAvailable && A.voiceAvailable());
        return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
      },
      canSpeak: function () { return A ? !!A.speak : !!window.speechSynthesis; },
      /* the language to listen and speak in while cooking: '' (the phone's own, for English recipes) or 'zh-CN' */
      lang: function (l) { Native._voiceLang = l || ''; if (A && A.voiceLang) A.voiceLang(Native._voiceLang); },
      start: function () {
        if (A) { A.voiceStart(Native.voice.settings().online); return; }
        var R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R || Native._rec) return;
        var r = Native._rec = new R(); r.continuous = true; r.interimResults = true; r.maxAlternatives = 5; r.lang = Native._voiceLang || navigator.language || 'en-US';
        r.onstart = function () { window.__bambowlVoice({ type: 'listening' }); };
        r.onresult = function (e) {
          var x = e.results[e.results.length - 1], texts = [];
          for (var i = 0; i < x.length; i++) texts.push(x[i].transcript);
          window.__bambowlVoice({ type: x.isFinal ? 'heard' : 'partial', texts: texts });
          if (x.isFinal) window.__bambowlVoice({ type: 'listening' });
        };
        r.onerror = function (e) { if (e.error === 'not-allowed') window.__bambowlVoice({ type: 'denied' }); };
        r.onend = function () { if (Native._rec === r) try { r.start(); } catch (err) { /* stopped */ } };
        r.start();
      },
      stop: function () {
        if (A) { A.voiceStop(); return; }
        var r = Native._rec; Native._rec = null; if (r) try { r.stop(); } catch (e) { /* stopped */ }
        if (window.speechSynthesis) speechSynthesis.cancel();
      },
      speak: function (text, opt) {
        var v = Object.assign(Native.voice.settings(), opt || {});
        if (A) { A.speak(text, v.engine, v.name, v.rate); return; }
        if (!window.speechSynthesis) return;
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(text);
        var pick = speechSynthesis.getVoices().filter(function (x) { return x.name === v.name; })[0];
        if (Native._voiceLang) u.lang = Native._voiceLang; else if (pick) u.voice = pick;
        u.rate = v.rate;
        u.onend = function () { window.__bambowlVoice({ type: 'spoken' }); };
        speechSynthesis.speak(u);
      },
      stopSpeaking: function () { if (A) A.stopSpeaking(); else if (window.speechSynthesis) speechSynthesis.cancel(); },
      /* the phone's offline English voices: [{engine, engineName, name, locale, gender}] */
      voices: function () {
        return new Promise(function (resolve) {
          if (A && A.ttsVoices) { Native._voicesWait = resolve; A.ttsVoices(); setTimeout(function () { if (Native._voicesWait === resolve) { Native._voicesWait = null; resolve([]); } }, 8000); return; }
          var list = window.speechSynthesis ? speechSynthesis.getVoices() : [];
          resolve(list.filter(function (x) { return /^en/i.test(x.lang) && x.localService !== false; }).map(function (x) {
            return { engine: '', engineName: 'Browser', name: x.name, locale: x.lang, gender: /female/i.test(x.name) ? 'female' : /\bmale/i.test(x.name) ? 'male' : '' };
          }));
        });
      }
    },

    /* Windows: a desktop notification while Bambowl isn't in front (app.js toastAction); clicking it runs fn */
    notify: function (text, fn) {
      if (!A || !A.notify) return;
      var id = 'n' + (++seq); Native._notes = Native._notes || {}; Native._notes[id] = fn;
      var keys = Object.keys(Native._notes); if (keys.length > 20) delete Native._notes[keys[0]];
      A.notify(String(text), id);
    },

    /* opens a link outside Bambowl (the phone's browser), e.g. to download an update */
    openExternal: function (url) { if (A) location.href = url; else window.open(url, '_blank', 'noopener'); },

    /* clears Bambowl's alerts from the notification tray: one tag ('chat-<user id>', 'friends') or all for '' */
    clearAlerts: function (tag) { if (A && A.clearAlerts) A.clearAlerts(tag || ''); },

    /* asks for Android's permission to show alerts (Android 13 and newer; earlier versions allow them) */
    askNotifications: function () { if (A && A.askNotifications) A.askNotifications(); },

    /* is the phone / browser in dark mode? */
    systemDark: function () { return A ? A.isSystemDark() : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); },

    /* match the Android status/navigation bars to the app theme */
    setBars: function (dark, color) { if (A) A.setBars(!!dark, color); },
  };
})();
