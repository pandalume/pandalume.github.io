/* "What's new in <version>": shown once, the first time Bambowl opens after an update (Studio Standards section 9),
   and from Help › What's new. The text is Store listing\whats-new.txt, copied in between the WN markers below by
   tools/whats-new.mjs before every build (the build stops if that file is for another version). Never downloaded. */
var WhatsNew = (function () {
  var NOTES = /*WN*/{"ver":"1.6.14","line":"Fixes for Back, deleting recipes, and how times and counts are shown.","items":["Back now closes an open menu instead of the screen behind it, and menus no longer stay on screen after you move on","Tapping a recipe twice quickly no longer makes the next Back press do nothing","Deleting a recipe from its edit screen now also takes it off your meal plan, so the day no longer shows as planned","Long cooking times show in hours, like 12h 15m, on recipe cards, shared recipes and posts","Counts read correctly for one, like 1 Cookbook and 1 ingredient","In cooking mode, a full stop after a timer stays on the same line"]}/*WN*/;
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
