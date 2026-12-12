// Small conveniences. Everything works without this script; it only adds comfort.
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const ua = navigator.userAgent, IOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
// iPhone, iPad, Mac and Linux can't run the APK or the Windows app, so their own platform is the web app (if there is one)
const MINE = /Android/i.test(ua) ? 'android' : /Windows/i.test(ua) ? 'windows' : 'web';

// Leaves with a short fade (when motion is allowed); removed as soon as it's done, never left behind.
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
function leave(el, cls = 'out') {
  if (REDUCED.matches || !el.isConnected) return el.remove();
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.remove(), { once: true });
  setTimeout(() => el.remove(), 400);                                // in case the animation never runs (hidden tab)
}
window.zgLeave = leave;
function toast(msg) {
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: msg, role: 'status' });
  document.body.append(t); setTimeout(() => leave(t), 1800);
}
// Runs fn after the first frame is on screen, so start-up work (server calls) never delays the first paint.
window.zgAfterPaint = fn => requestAnimationFrame(() => setTimeout(fn, 0));

// Family & friends and Zenith Owner are "homes": once you're in one, Zenith's Apps link, logo and Home take you
// back there instead of to public Zenith, and other pages (an app's page, What's new, Install help) show a way back.
// Remembered in this browser (signed-in family members, the owner) and per tab (where this visit started).
const HOMES = { '/family/': 'Family & friends', '/owner/': 'Zenith Owner' };
window.zgHome = {
  get() { try { const h = sessionStorage.getItem('zg-home') || localStorage.getItem('zg-home') || ''; return HOMES[h] ? h : ''; } catch { return ''; } },
  // the owner app always wins in its own tab; the Family page doesn't take over a tab the owner app opened
  set(path) {
    try {
      if (path === '/owner/' || !sessionStorage.getItem('zg-home')) sessionStorage.setItem('zg-home', path);
      if (path === '/owner/' || localStorage.getItem('zg-home') !== '/owner/') localStorage.setItem('zg-home', path);
    } catch { /* private window */ }
    homeLinks();
  },
  clear() { try { sessionStorage.removeItem('zg-home'); localStorage.removeItem('zg-home'); } catch { /* ignore */ } },
};
function homeLinks() {
  const home = window.zgHome.get();
  if (!home) return;
  const brand = $('.top .brand'), apps = $('.top nav a[href="/#apps"]'), foot = $('.foot a[href="/"]');
  if (brand) brand.href = home;
  if (apps) apps.href = home;
  if (foot) { foot.href = home; foot.textContent = HOMES[home]; }
  if (location.pathname !== home && !$('.home-back')) {
    const a = Object.assign(document.createElement('a'), { className: 'home-back', href: home, textContent: '← ' + HOMES[home] });
    $('#main')?.prepend(a);
  }
}

// Android APK downloads never open a github.com address. On a phone with the GitHub app installed, Android hands
// github.com links to that app, which only shows "Sign in". And inside the installed Zenith app, github.com opens a
// small browser sheet where Chrome never asks "File might be harmful… Download anyway?", so the APK hangs at 100%.
// So Zenith's server looks up the file's final download address (GitHub doesn't let pages read it), and the page
// goes straight there: Chrome downloads in place and asks properly. Only if that fails twice is the normal link used.
const FAMILY_FN = 'https://oeffkydfujcasphguxjr.supabase.co/functions/v1/family';
const RELEASE_FILE = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//;
window.zgOpenDownload = async url => {
  if (MINE === 'android' && RELEASE_FILE.test(url)) {
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetch(`${FAMILY_FN}?action=link&url=${encodeURIComponent(url)}`);
        const j = await r.json();
        if (j.url) { location.href = j.url; return; }
      } catch { /* try again, then fall back to the normal link */ }
    }
  }
  location.href = url;
};

document.addEventListener('click', async e => {
  const apk = e.target.closest('a[data-kind="apk"], a[href$=".apk"]');
  if (apk && MINE === 'android' && RELEASE_FILE.test(apk.href)) { e.preventDefault(); toast('Starting download…'); window.zgOpenDownload(apk.href); return; }
  const copy = e.target.closest('.copy');
  if (copy) {
    try { await navigator.clipboard.writeText(copy.dataset.copy); toast(copy.dataset.done || 'Copied'); } catch { toast('Copy failed'); }
    return;
  }
  const share = e.target.closest('.share-btn');
  if (share) {
    const d = { title: share.dataset.shareTitle, text: share.dataset.shareText, url: share.dataset.shareUrl };
    if (navigator.share) { try { await navigator.share(d); } catch { /* cancelled */ } }
    else { try { await navigator.clipboard.writeText(d.url); toast('Link copied'); } catch { prompt('Copy this link', d.url); } }
    return;
  }
  const f = e.target.closest('.chip-btn[data-filter]');
  if (f) {
    $$('.chip-btn[data-filter]').forEach(b => b.classList.toggle('on', b === f));
    $$('.app-card[data-platforms]').forEach(c => { c.hidden = !!f.dataset.filter && !c.dataset.platforms.split(' ').includes(f.dataset.filter); });
    $$('.grid').forEach(g => { g.classList.remove('refilter'); void g.offsetWidth; g.classList.add('refilter'); });   // replay the cards' stagger
  }
});

// Your own platform first, and the phone download bar when the download panel is off screen.
document.addEventListener('DOMContentLoaded', () => {
  const launch = $('.zg-launch');                                    // done (or not shown): take it out of the page
  if (launch) {
    if (getComputedStyle(launch).display === 'none') launch.remove();
    else { launch.addEventListener('animationend', e => { if (e.target === launch) launch.remove(); }); setTimeout(() => launch.remove(), 1500); }
  }
  homeLinks();
  const card = MINE && $(`.dl[data-platform="${MINE}"]`);
  if (card) { card.classList.add('mine'); card.parentElement.prepend(card); }
  const bar = $(`.getbar[data-platform="${MINE}"]`) || (MINE !== 'web' || !IOS) && $('.getbar');
  const panels = $('.dls');
  if (bar && panels && 'IntersectionObserver' in window) {
    bar.hidden = false; document.body.style.paddingBottom = '72px';
    new IntersectionObserver(([en]) => bar.classList.toggle('show', !en.isIntersecting && en.boundingClientRect.top < 0)).observe(panels);
  }
  initGallery();
});

// Tap a screenshot to see it large; arrows, swipe and Esc work, and the phone's Back button closes it.
// Works for every gallery on any page (public app pages, and the Family page, which draws its own later).
// Built on the browser's own modal <dialog> (GoogleChrome/modern-web-guidance "dialog", Shared AI Library): the page
// behind goes inert, focus stays inside and returns to the screenshot afterwards, and Esc or Android's back gesture
// close it, with no focus trap or Esc handler of our own.
function initGallery() {
  let imgs = [], i = 0, dlg = null, x0 = null, pushed = false;
  const show = n => {
    i = (n + imgs.length) % imgs.length; const im = $('img', dlg);
    if (im.getAttribute('src')) { im.classList.remove('swap'); void im.offsetWidth; im.classList.add('swap'); }   // replay the fade for the next one
    im.src = imgs[i]; im.alt = `Screenshot ${i + 1} of ${imgs.length}`;
    for (const n of [i - 1, i + 1]) new Image().src = imgs[(n + imgs.length) % imgs.length];   // next ones ready to swipe to
  };
  // our own close (button, tap outside): fade out first; Esc and the back gesture close at once (the browser does it)
  const close = () => { if (!dlg || dlg.classList.contains('closing')) return; const d = dlg;
    if (REDUCED.matches) return d.close();
    d.classList.add('closing'); d.addEventListener('animationend', () => d.close(), { once: true }); setTimeout(() => d.open && d.close(), 300); };
  // Back on phones whose browser doesn't close dialogs by itself: an extra history step that Back takes away
  window.addEventListener('popstate', () => { if (dlg?.open) { pushed = false; dlg.close(); } });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-gallery] .shot');
    if (!b) return;
    const g = b.closest('[data-gallery]'), all = $$('.shot', g);
    imgs = all.map(s => $('img', s)?.src || '').filter(Boolean);
    if (!imgs.length || typeof HTMLDialogElement !== 'function') return;
    dlg = document.createElement('dialog'); dlg.className = 'lightbox'; dlg.setAttribute('aria-label', 'Screenshots'); dlg.setAttribute('closedby', 'any');
    // no caption or counter (like Play's viewer): just the picture, close, and previous/next (or swipe, or arrow keys)
    const ico = d => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    dlg.innerHTML = `<img alt=""><button type="button" class="lb-close" aria-label="Close" autofocus>${ico('M18 6 6 18M6 6l12 12')}</button>` + (imgs.length > 1 ? `<div class="lb-bar"><button type="button" class="lb-prev" aria-label="Previous screenshot">${ico('m15 18-6-6 6-6')}</button><button type="button" class="lb-next" aria-label="Next screenshot">${ico('m9 18 6-6-6-6')}</button></div>` : '');
    dlg.addEventListener('click', ev => { const t = ev.target.closest('button') || ev.target; if (t === dlg || t.matches('.lb-close')) close(); if (t.matches('.lb-next')) show(i + 1); if (t.matches('.lb-prev')) show(i - 1); });
    dlg.addEventListener('keydown', ev => { if (ev.key === 'ArrowRight') show(i + 1); if (ev.key === 'ArrowLeft') show(i - 1); });
    dlg.addEventListener('touchstart', ev => { x0 = ev.touches[0].clientX; }, { passive: true });
    dlg.addEventListener('touchend', ev => { if (x0 == null) return; const dx = ev.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1)); x0 = null; });
    dlg.addEventListener('close', () => { const d = dlg; dlg = null; d.remove(); if (pushed) { pushed = false; history.back(); } });
    document.body.append(dlg);
    show(Math.max(0, all.indexOf(b)));
    dlg.showModal();
    try { history.pushState({ zgLightbox: 1 }, ''); pushed = true; } catch { pushed = false; }
  });
}
