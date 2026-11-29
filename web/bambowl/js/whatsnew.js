/* "What's new in <version>": shown once, the first time Bambowl opens after an update (Studio Standards section 9),
   and from Help › What's new. The text is Store listing\whats-new.txt, copied in between the WN markers below by
   tools/whats-new.mjs before every build (the build stops if that file is for another version). Never downloaded. */
var WhatsNew = (function () {
  var NOTES = /*WN*/{"ver":"1.6.13","line":"Sounds, a new launch screen, smoother motion, and Bambowl on Windows and the web.","items":["A new launch animation that flows into Bambowl in light or dark mode, and your recipes show first","Soft sounds for claims, messages, timers and cooking steps; turn Sounds or Vibration off in Preferences","Sheets, dialogs and buttons open and press with a softer, springier feel, and animations stop when they can't be seen","Turns animations down when your phone's Remove animations setting is on","New Windows app: recipe links, hands-free cooking with Windows' own speech, and alerts from the tray","New web app: use Bambowl in a browser or add it to an iPhone home screen, with the same account","In the web app, recipe links import once you sign in, and anything only the apps can do is marked","Shop items that need a level now check the level from your synced recipes and cooking"]}/*WN*/;
  var SEEN = 'bambowl_seen_version';

  function version() { var v = Native.appVersion(); return v.code ? String(v.name).replace(/-dev$/, '') : NOTES.ver; }   // Bambowl Dev is "1.6.4-dev"
  function seen(v) { try { if (v === undefined) return localStorage.getItem(SEEN); localStorage.setItem(SEEN, v); } catch (e) { return null; } }

  function show() {
    if (!NOTES.ver) { toast('No notes for this version.'); return; }
    document.getElementById('whatsnew-title').textContent = 'What’s new in ' + NOTES.ver;
    document.getElementById('whatsnew-line').textContent = NOTES.line;
    document.getElementById('whatsnew-items').innerHTML = NOTES.items.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('');
    openOverlay('modal-whatsnew');
  }
  /* once per version: not on a fresh install, not twice, not over another dialog (then it just counts as seen).
     An install from before this feature (nothing remembered yet, but recipes saved) counts as an update. */
  function afterStart(freshInstall) {
    var v = version(), last = seen();
    if (last === v) return;
    seen(v);
    if (freshInstall || v !== NOTES.ver || !NOTES.items.length && !NOTES.line) return;
    setTimeout(function () { if (!openStack.length) show(); }, 900);
  }

  document.getElementById('btn-whatsnew-ok').addEventListener('click', function () { goBack(); });
  return { show: show, afterStart: afterStart, notes: function () { return NOTES; } };
})();
