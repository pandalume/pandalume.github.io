/* Startup screen (#boot in index.html): a quill writing, animated with GSAP (vendor/gsap.min.js, GreenSock's free
   standard licence). 1.5 s from the first paint to the notes:

     0–480 ms     the iridescent quill glides into place (x 16→0 px, y −12→0 px, rotate 8°→0, ease-out), as a hand
                  poised to write
     340–1020 ms  the ink flourish is written left to right from the nib (a stroke-dashoffset pen over the pre-rendered
                  glowing swoosh)
     880–1300 ms  a pre-rendered soft glow fades in behind the feather (to 0.85) and the name rises 8 px into place
     1300–1500 ms clean cross-fade onto the notes

   The feather, its colours and every glow are baked into small pictures (img/boot-*.webp), so nothing is blurred or
   re-coloured while it plays: the quill, the glow and the name move only by transform and opacity. The one exception is
   the pen that writes the ink: a single stroke's dash, used as a mask over the swoosh picture (a tiny area).

   The screen never takes taps (pointer-events: none), so the app loads and works underneath it. Work that can wait
   (sync, the update check, What's new, note indexing) goes in Boot.after() and runs once the screen has gone. With
   reduced motion the screen is skipped; if GSAP cannot load, the finished logo shows and fades. Everything (timelines,
   the element, the queue) is released when it ends.

   The earlier "bloom" version is kept in build/startup-bloom/. */
window.Boot = (function () {
  var el = document.getElementById('boot');
  var still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var G = window.gsap, intro = null, outro = null, played = false, want = false, gone = false;
  var CAP = 1750;   // the latest the hand-off may start after launch (only if start-up is slow); normally it follows the writing
  var B = {
    done: false, q: [],
    after: function (fn) { if (B.done) setTimeout(fn, 0); else B.q.push(fn); },
    /* App.init calls this once the notes are drawn: hand off as soon as the writing has played */
    ready: function () {
      if (want) return; want = true;
      if (!el || still) return leave();
      if (!G) return setTimeout(leave, Math.max(0, 700 - performance.now()));
      if (played) leave();   // otherwise the intro's onComplete hands off
    },
    finish: function () {
      if (B.done) return; B.done = true;
      var q = B.q; B.q = [];
      q.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
    }
  };
  function riseList() {
    var list = document.getElementById('list');
    if (list && !still) { list.classList.add('list-in'); setTimeout(function () { list.classList.remove('list-in'); }, 700); }
  }
  function end() {
    if (intro) intro.kill(); if (outro) outro.kill(); intro = outro = null;
    if (el && el.parentNode) el.remove(); el = null;
    B.finish();
  }
  function leave() {
    if (gone) return; gone = true;
    riseList();
    if (!el || still) return end();
    if (!G) { el.classList.add('out'); setTimeout(end, 200); return; }
    outro = G.to(el, { autoAlpha: 0, duration: 0.2, ease: 'power1.out', onComplete: end });
    setTimeout(end, 450);   // never leave the screen up if a frame is missed
  }
  function play() {
    var $ = function (s) { return el.querySelector(s); };
    G.config({ autoSleep: 60 });
    var pen = $('.bt-pen'), len = Math.ceil(pen.getTotalLength ? pen.getTotalLength() : 400) + 2;   // the pen's real length, so the dash moves smoothly
    intro = G.timeline({ onComplete: function () { played = true; if (want) leave(); } })
      .fromTo($('.bt-q'), { x: 16, y: -12, rotation: 8, autoAlpha: 0, transformOrigin: '19.5% 90.2%' },
        { x: 0, y: 0, rotation: 0, autoAlpha: 1, duration: 0.48, ease: 'power3.out' }, 0)
      .set($('.bt-ink'), { autoAlpha: 1 }, 0.34)
      .fromTo(pen, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.68, ease: 'power1.inOut' }, 0.34)
      .fromTo($('.bt-glow'), { autoAlpha: 0 }, { autoAlpha: 0.85, duration: 0.42, ease: 'power1.out' }, 0.88)
      .fromTo($('.bt-name'), { y: 8, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.42, ease: 'power2.out' }, 0.88);
  }

  if (!el) return B;
  if (still) { el.remove(); el = null; return B; }
  if (!G) { el.classList.add('bt-static'); setTimeout(function () { B.ready(); }, Math.max(0, CAP - performance.now())); return B; }
  // start once the pictures are decoded (tiny and local), but never wait more than 0.15 s for them
  var imgs = Array.prototype.slice.call(el.querySelectorAll('img')), started = false;
  var go = function () { if (started || !el) return; started = true; play(); };
  Promise.all(imgs.map(function (i) { return i.decode ? i.decode().catch(function () { }) : null; })).then(go);
  setTimeout(go, 150);
  // the latest hand-off, even if start-up is slow or fails
  setTimeout(function () { want = true; leave(); }, Math.max(0, CAP - performance.now()));
  return B;
})();
