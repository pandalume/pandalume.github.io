/* Sounds and vibration (1.6.13). Short, soft sounds for what happens in Bambowl: a claim, a new message, a timer, a
   step in cooking mode. They were made with earshot (Leonxlnx/earshot, from the Shared AI Library: sounds rendered in
   code, MIT) in its "wood" family, then trimmed, compressed and levelled to full loudness (web/sounds/*.mp3, about 70 KB in all; 1.6.13 made them
   clearly audible at half volume).
   Preferences › Sounds and Vibration switch each off on this device (kept per device, not synced). Nothing plays while
   Bambowl isn't on screen, and the phone's silent mode is respected where the system tells the page (Android: media
   volume). The sounds load after the first screen is drawn, and the audio engine starts on the first tap (browsers
   only allow sound after one). */
var Fx = (function () {
  var KEY = 'bambowl_fx', NAMES = ['tap', 'toggle-on', 'toggle-off', 'success', 'coin', 'unlock', 'message', 'send', 'timer', 'error', 'delete', 'step', 'pop'];
  var LEVEL = { tap: 0.5, 'toggle-on': 0.8, 'toggle-off': 0.8, step: 0.85 };   // the frequent ones a little quieter
  var ctx = null, master = null, buffers = {}, loading = null, last = {};

  function prefs(set) {
    var p = {}; try { p = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* none */ }
    if (set) { p = Object.assign(p, set); try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* full */ } }
    return { sound: p.sound !== false, vibrate: p.vibrate !== false };
  }
  function engine() {
    if (ctx) return ctx;
    var A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    try { ctx = new A(); master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination); } catch (e) { ctx = null; }
    return ctx;
  }
  function load() {
    if (loading) return loading;
    if (!engine()) return Promise.resolve();
    loading = Promise.all(NAMES.map(function (n) {
      return fetch('sounds/' + n + '.mp3').then(function (r) { return r.arrayBuffer(); })
        .then(function (b) { return new Promise(function (ok, no) { ctx.decodeAudioData(b, ok, no); }); })
        .then(function (buf) { buffers[n] = buf; }, function () { /* that one stays silent */ });
    }));
    return loading;
  }
  /* play a sound by name; quietly does nothing when sounds are off, the app is hidden or the sound isn't ready */
  function play(name) {
    if (!prefs().sound || document.hidden || !buffers[name] || !ctx) return;
    var now = Date.now(); if (last[name] && now - last[name] < 70) return;   // a burst of the same thing plays once
    last[name] = now;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      var s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buffers[name]; g.gain.value = LEVEL[name] || 1;
      s.connect(g); g.connect(master); s.onended = function () { s.disconnect(); g.disconnect(); };
      s.start();
    } catch (e) { /* no sound */ }
  }
  /* an alarm (a cooking timer): rings even with Sounds off; false if it isn't loaded, so the caller can beep instead */
  function alarm(name) {
    if (!buffers[name] || !engine()) return false;
    try { if (ctx.state === 'suspended') ctx.resume(); var s = ctx.createBufferSource(); s.buffer = buffers[name]; s.connect(ctx.destination); s.onended = function () { s.disconnect(); }; s.start(); return true; }
    catch (e) { return false; }
  }
  /* a short vibration, unless Vibration is off */
  function buzz(pattern) { if (!prefs().vibrate) return; try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* none */ } }

  // the audio engine may only start from a tap; the sounds load once the first screen is up
  function unlock() { var c = engine(); if (c && c.state === 'suspended') c.resume(); document.removeEventListener('pointerdown', unlock, true); }
  document.addEventListener('pointerdown', unlock, true);
  // switches everywhere click softly as they change (read before the switch's own handler, which may redraw it)
  document.addEventListener('click', function (e) {
    var sw = e.target.closest && e.target.closest('.switch');
    if (sw) { var was = sw.classList.contains('on'); setTimeout(function () { play(was ? 'toggle-off' : 'toggle-on'); }, 0); }
  }, true);

  return { play: play, buzz: buzz, alarm: alarm, load: load, prefs: prefs };
})();
