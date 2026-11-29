/* Runs in <head> before first paint: resolves the theme preference so there is no light flash in dark mode. */
(function () {
  var pref = 'system';
  try {
    var s = JSON.parse(localStorage.getItem('bambowl_state_v1') || '{}');      // 1.3.0 and earlier, until moved
    pref = localStorage.getItem('bambowl_theme') || (s && s.prefs && s.prefs.theme) || pref;
  } catch (e) { /* first run */ }
  var sys = window.BambowlAndroid ? BambowlAndroid.isSystemDark() : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  var dark = pref === 'dark' || (pref === 'system' && sys);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  if (!window.BambowlAndroid) document.documentElement.classList.add('is-web');   // the web app: .web-only / .app-only text, "Android app" tags
})();
