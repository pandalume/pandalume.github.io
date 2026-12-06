/* Cooking mode: one step at a time in big type, the screen kept on, swipe or tap for the next step. Times written in
   a step ("simmer 10 minutes", "bake 25–30 mins") become buttons that start a timer; several can run at once and they
   keep running after cooking mode is closed (a small pill shows the next one). A finished timer beeps and vibrates. */
var Cook = (function () {
  var $ = function (id) { return document.getElementById(id); };
  var cur = null;           // {rid, steps:[{text, section}], i, factor}
  var timers = [];          // {id, label, step, rid, end, total, done}
  var tick = null, audio = null;

  var WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30, half: 0.5 };
  var TIME = /(\d+(?:[.,]\d+)?|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty)(?:\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?))?\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/gi;
  function seconds(n, upTo, unit) {
    var v = parseFloat(String(upTo || n).replace(',', '.'));
    if (isNaN(v)) v = WORDS[String(n).toLowerCase()] || 0;
    var u = unit.toLowerCase();
    return Math.round(v * (/^h/.test(u) ? 3600 : /^m/.test(u) ? 60 : 1));
  }
  /* step text with each time turned into a timer button */
  function withTimers(text) {
    var out = '', last = 0, m;
    TIME.lastIndex = 0;
    while ((m = TIME.exec(text))) {
      var sec = seconds(m[1], m[2], m[3]);
      if (sec < 5 || sec > 24 * 3600) continue;
      // a full stop or comma right after the time stays with its button instead of wrapping onto a line of its own
      var after = /^[.,;:!?)。，]+/.exec(text.slice(m.index + m[0].length)), tail = after ? after[0] : '';
      out += escapeHtml(text.slice(last, m.index)) + '<span class="tchip-wrap"><button class="tchip" data-sec="' + sec + '">' + ic('clock') + escapeHtml(m[0]) + '</button>' + escapeHtml(tail) + '</span>';
      last = m.index + m[0].length + tail.length;
    }
    return out + escapeHtml(text.slice(last));
  }
  function fmt(s) {
    s = Math.max(0, Math.ceil(s));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
  }

  /* ---------- cooking mode ---------- */
  function start(rid, factor) {
    var r = getRecipe(rid); if (!r) return;
    var steps = [], section = '';
    (r.instructions || []).forEach(function (s) {
      if (s.type === 'heading') section = s.text; else if (String(s.text).trim()) steps.push({ text: s.text, section: section });
    });
    if (!steps.length) { toast('Add some steps to this recipe first'); return; }
    cur = { rid: rid, steps: steps, i: 0, factor: factor || 1, units: r.units || '', lang: window.AI && AI.langOf ? AI.langOf(r) : 'en' };
    $('cook-title').textContent = r.title || 'Cooking';
    $('cook-ings').hidden = true;
    render();
    openPanel('panel-cook', function () { HandsFree.closed(); Native.keepAwake(false); cur = null; renderPill(); });
    Native.keepAwake(true);
    HandsFree.opened();
  }
  function render() {
    var s = cur.steps[cur.i], last = cur.i === cur.steps.length - 1;
    $('cook-count').textContent = 'Step ' + (cur.i + 1) + ' of ' + cur.steps.length;
    $('cook-bar').style.transform = 'scaleX(' + ((cur.i + 1) / cur.steps.length) + ')';   // scaleX, not width: no reflow
    $('cook-step').innerHTML = (s.section ? '<div class="cook-sec">' + escapeHtml(s.section) + '</div>' : '') +
      '<div class="cook-num">' + (cur.i + 1) + '</div><p>' + withTimers(Kitchen.temps(s.text, cur.units)) + '</p>';
    $('cook-prev').disabled = cur.i === 0;
    $('cook-next').textContent = last ? 'Done' : 'Next';
    $('cook-step').querySelectorAll('.tchip').forEach(function (b) {
      b.onclick = function () { startTimer(+b.getAttribute('data-sec'), 'Step ' + (cur.i + 1), b.textContent); };
    });
    renderTimers();
  }
  function go(d) {
    if (!cur) return;
    if (d > 0 && cur.i === cur.steps.length - 1) return finish();
    var was = cur.i; cur.i = clamp(cur.i + d, 0, cur.steps.length - 1); if (cur.i !== was) Fx.play('step'); render();
    $('cook-scroll').scrollTop = 0;
    HandsFree.stepShown();
  }
  function finish() {
    var r = getRecipe(cur.rid);
    if (r && !r.cooked.isCooked) {
      confirmDialog('All done!', 'Mark “' + (r.title || 'this recipe') + '” as cooked? You can rate it on the recipe page.', 'Mark as cooked', function () {
        if (!r.cooked.isCooked) stampCooked(r);
        r.cooked.isCooked = true; saveState(); goBack(); renderRecipeDetail(); toast('Marked as cooked');
      }, { cancelLabel: 'Not now', onCancel: function () { goBack(); } });
    } else goBack();
  }
  function ingredients(show) {
    var r = getRecipe(cur.rid), box = $('cook-ings');
    if (!box.hidden && !show) { box.hidden = true; return; }
    box.innerHTML = '<h3>Ingredients</h3>' + ((r.ingredients || []).map(function (x) {
      if (x.type === 'heading') return '<div class="ingheading">' + escapeHtml(x.text) + '</div>';
      return '<div class="cook-ing">' + escapeHtml(Kitchen.convertLine(cur.factor !== 1 ? scaleIngredientText(x.text, cur.factor) : x.text, cur.units)) + '</div>';
    }).join('') || '<p class="fr-empty">No ingredients listed.</p>');
    box.hidden = false;
    return (r.ingredients || []).filter(function (x) { return x.type !== 'heading' && String(x.text).trim(); })
      .map(function (x) { return Kitchen.convertLine(cur.factor !== 1 ? scaleIngredientText(x.text, cur.factor) : x.text, cur.units); });
  }
  /* for hands-free: the step on screen, the first timer in it, and silencing finished timers */
  function now() {
    if (!cur) return null;
    var s = cur.steps[cur.i];
    return { n: cur.i + 1, of: cur.steps.length, last: cur.i === cur.steps.length - 1, text: Kitchen.temps(s.text, cur.units) };
  }
  function startStepTimer() {
    var b = $('cook-step').querySelector('.tchip'); if (!b) return '';
    b.click(); return b.textContent.trim();
  }
  function stopRinging() {
    var done = timers.filter(function (t) { return t.done; });
    done.forEach(function (t) { remove(t.id); });
    if (done.length) document.getElementById('toast').classList.remove('show', 'has-action');
    return done.length;
  }

  /* ---------- timers ---------- */
  function startTimer(sec, step, text) {
    var label = text.trim();
    timers.push({ id: uid(), label: label, step: step, rid: cur ? cur.rid : null, end: Date.now() + sec * 1000, total: sec, done: false });
    toast('Timer started: ' + label);
    run();
  }
  function run() {
    renderTimers(); renderPill();
    if (tick || !timers.length) return;
    tick = setInterval(function () {
      var now = Date.now();
      timers.forEach(function (t) { if (!t.done && t.end <= now) { t.done = true; ring(t); } });
      if (!timers.length) { clearInterval(tick); tick = null; }
      renderTimers(); renderPill();
    }, 500);
  }
  function ring(t) {
    HandsFree.timerDone(t.label, t.step);
    toastAction('⏰ ' + t.label + ' (' + t.step + ') is done', 'OK', function () { remove(t.id); });
    Fx.buzz([400, 200, 400, 200, 400]);
    if (Fx.alarm('timer')) return;                          // the bell (it rings even with Sounds off: it's an alarm)
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.45, 0.9].forEach(function (at) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(0.0001, audio.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.4, audio.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.35);
        o.start(audio.currentTime + at); o.stop(audio.currentTime + at + 0.4);
      });
    } catch (e) { /* no sound */ }
  }
  function remove(id) { timers = timers.filter(function (t) { return t.id !== id; }); renderTimers(); renderPill(); }
  function renderTimers() {
    var box = $('cook-timers'); if (!box) return;
    box.innerHTML = timers.map(function (t) {
      var left = (t.end - Date.now()) / 1000;
      return '<div class="ctimer' + (t.done ? ' done' : '') + '"><span class="t">' + (t.done ? 'Done' : fmt(left)) + '</span>' +
        '<span class="l">' + escapeHtml(t.label) + ' · ' + escapeHtml(t.step) + '</span>' +
        '<button class="iconbtn" data-stop="' + t.id + '" aria-label="Stop">' + ic('x') + '</button></div>';
    }).join('');
    box.querySelectorAll('[data-stop]').forEach(function (b) { b.onclick = function () { remove(b.getAttribute('data-stop')); }; });
  }
  /* outside cooking mode: the next timer, tap to go back to the recipe's cooking mode */
  function renderPill() {
    var pill = $('timer-pill'), live = timers.filter(function (t) { return !t.done; }).sort(function (a, b) { return a.end - b.end; });
    var done = timers.filter(function (t) { return t.done; });
    if (cur || !timers.length) { pill.hidden = true; return; }
    var t = done[0] || live[0];
    pill.innerHTML = ic('clock') + '<b>' + (t.done ? 'Done' : fmt((t.end - Date.now()) / 1000)) + '</b><span>' + escapeHtml(t.label) + (timers.length > 1 ? ' +' + (timers.length - 1) : '') + '</span>';
    pill.classList.toggle('done', !!t.done);
    pill.hidden = false;
    pill.onclick = function () { if (t.rid && getRecipe(t.rid)) start(t.rid); else if (t.done) remove(t.id); };
  }

  /* ---------- wiring ---------- */
  $('cook-prev').addEventListener('click', function () { go(-1); });
  $('cook-next').addEventListener('click', function () { go(1); });
  $('cook-ing-btn').addEventListener('click', function () { ingredients(); });
  $('cook-ing-btn').innerHTML = ic('list') + '<span>Ingredients</span>';
  var sx = null, sy = 0;
  $('cook-scroll').addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  $('cook-scroll').addEventListener('touchend', function (e) {
    if (sx == null) return;
    var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  });
  document.addEventListener('keydown', function (e) {
    if (!cur || /input|textarea/i.test((e.target || {}).tagName || '')) return;
    if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1);
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && cur) Native.keepAwake(true); });

  $('cook-voice').innerHTML = ic('mic');
  $('cook-voice').addEventListener('click', function () { HandsFree.toggle(); });

  return { start: start, go: go, now: now, lang: function () { return cur ? cur.lang : 'en'; }, showIngredients: function () { return ingredients(true) || []; },
           startStepTimer: startStepTimer, stopRinging: stopRinging, timers: function () { return timers; }, _withTimers: withTimers };
})();
