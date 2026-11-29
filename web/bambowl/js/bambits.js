/* Bambits (1.6.7): an earned-only currency (never bought: no in-app purchases) and the daily gift.
   Everything that changes Bambits happens on the server (supabase/migrations/bambowl_bambits.sql): this file shows
   the balance (a chip in the header and a row on your profile), the daily gift (a popup once a day when it's ready,
   also reachable from the chip) and the history. The server works out "today" in your time zone, so changing the
   phone's clock changes nothing. Signed out: none of this shows. */
var Bambits = (function () {
  var CACHE = 'bambowl_bambits', $ = function (id) { return document.getElementById(id); };
  var W = cached(), busy = false, shownFor = '', history = [], more = true;
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(W)); } catch (e) { /* full */ } }
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  function localDay() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function signed() { return Cloud.info().signedIn; }
  function on() { return signed() && W && (!W.features || W.features.bambits !== false); }
  function n(x) { return Number(x || 0).toLocaleString(); }
  var COIN = '<span class="bb-coin" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 4.4v11.4" stroke-width="2.3" stroke-linecap="round" fill="none"/><path d="M8.3 8.4h3.4M8.3 12.2h3.4" stroke-width="1.2" stroke-linecap="round" fill="none"/><path d="M10.7 8.1c1.1-2.4 3-3.5 4.9-3.3-.5 2.1-2.3 3.2-4.9 3.3zM9.3 11.9c-1-2-2.7-3-4.4-2.8.4 1.8 1.9 2.8 4.4 2.8z" stroke-width="0"/></svg></span>';

  /* ---------- the balance ---------- */
  var asking = null, again = null;      // one request at a time: start-up and sign-in can both ask for the wallet
  // changed: the balance just changed on the server (an achievement paid), so an answer already on its way may be from
  // before that; ask once more after it instead of sharing it
  function refresh(changed) {
    if (!signed()) { W = null; persist(); paint(); return Promise.resolve(null); }
    if (asking && changed) return again || (again = asking.then(function () { again = null; return refresh(); }));
    if (asking) return asking;
    return (asking = Cloud.rpc('bambowl_wallet', { tz: zone() }).then(function (w) {
      if (!w) return W;                                  // nothing back (an older server): keep what we had
      var was = W && W.balance;
      W = w; W.at = Date.now(); persist(); paint(was);
      if (w.welcome) toast('Welcome to Bambits! Here are ' + w.welcome + ' to start.');
      offerGift();
      return w;
    }, function () { paint(); return W; }).then(function (w) { asking = null; return w; }));
  }
  function paint(from) {
    var chip = $('bb-chip'); if (!chip) return;
    chip.hidden = !on();
    if (!on()) { if (window.Quests && Quests.paintButton) Quests.paintButton(); return; }
    countTo($('bb-chip-n'), from == null ? W.balance : from, W.balance);
    chip.setAttribute('aria-label', n(W.balance) + ' Bambits. Open the Shop');
    if (isOpen('panel-bambits')) renderPanel();
    if (window.Quests && Quests.paintButton) Quests.paintButton();          // today's gift puts a dot on the Daily button
    if (isOpen('panel-me') && window.Friends) Friends.redraw();
    if (window.Shop) Shop.redraw();
  }
  function countTo(el, a, b) {
    if (!el) return;
    if (a === b || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = n(b); return; }
    var t0 = performance.now(), d = 700;
    (function step(t) { var k = Math.min(1, (t - t0) / d); el.textContent = n(Math.round(a + (b - a) * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }

  /* ---------- the daily gift ---------- */
  // once a day when it's ready, after whatever else is showing (What's new, an update) has closed
  function offerGift(tries) {
    tries = tries || 0;
    if (!on() || !W.gift || !W.gift.can_claim || W.features.daily_gift === false) return;
    var day = localDay(); if (shownFor === day || seen() === day) return;
    if (openStack.length || document.hidden) { if (tries < 15) setTimeout(function () { offerGift(tries + 1); }, 2000); return; }
    shownFor = day; seen(day); showGift();
  }
  function seen(v) { try { if (v) localStorage.setItem(CACHE + '_seen', v); return localStorage.getItem(CACHE + '_seen'); } catch (e) { return ''; } }
  function showGift() {
    if (!on() || !W.gift) return;
    renderGift(); openOverlay('modal-gift');
  }
  function renderGift(justGot, surprise) {
    var g = W.gift, d = g.day, done = g.claimed_today;
    var tiles = g.days.map(function (amt, i) {
      var k = i + 1, cls = k < d || (done && k === d) ? 'got' : k === d ? 'today' : '';
      return '<div class="bb-day ' + cls + (k === g.days.length ? ' big' : '') + '"><span class="l">Day ' + k + '</span>' +
        (cls === 'got' ? '<span class="tick">' + ic('check') + '</span>' : cls === 'today' ? '<span class="box">' + bbi('🎁') + '</span>' : COIN) +
        '<b>' + amt + (k === g.days.length && window.Cosmetics ? '<span class="bb-plus"> + surprise</span>' : '') + '</b></div>';
    }).join('');
    $('gift-content').innerHTML =
      '<button class="iconbtn gift-x" data-close-gift aria-label="Close">' + ic('x') + '</button>' +
      '<h3>Daily gift</h3>' +
      '<p class="gift-streak">' + streakLine(g, done) + '</p>' +
      '<div class="bb-days">' + tiles + '</div>' +
      (g.bonus && !done ? '<p class="gift-bonus">+' + g.bonus + ' streak bonus today!</p>' : '') +
      (g.can_save && !done ? '<div class="gift-save"><p>You missed yesterday. Keep your ' + g.lost_streak + '-day streak?</p>' +
        '<button class="btn btn-outline" id="gift-save">' + bbi('streak-saver') + ' Use a Streak Saver (' + g.savers + ' left)</button></div>' : '') +
      (done && surprise && window.Cosmetics ? '<div class="gift-surprise">' + Cosmetics.sticker(surprise, true) + '<p><b>Surprise! ' + escapeHtml(surprise.name) + '</b>' +
                '<span>joined your collection</span></p></div>' : '') +
      (done ? '<p class="gift-next">' + (justGot ? '+' + justGot + ' Bambits!' : 'Claimed today. Next one ' + nextIn(g.next_at) + '.') + '</p>' +
              (done && surprise && window.Cosmetics ? '<div class="ach-pop-btns"><button class="btn btn-outline" id="gift-see">See it</button><button class="btn btn-outline" data-close-gift>Done</button></div>'
                : '<button class="btn btn-outline" data-close-gift>Done</button>')
            : '<button class="btn btn-go gift-claim" id="gift-claim"' + (navigator.onLine === false ? ' disabled' : '') + '>Claim ' + g.amount + (g.bonus ? ' + ' + g.bonus : '') + ' Bambits</button>' +
              (navigator.onLine === false ? '<p class="gift-next">You’re offline. Connect to claim.</p>' : ''));
    $('gift-content').querySelectorAll('[data-close-gift]').forEach(function (b) { b.onclick = function () { goBack(); }; });
    if ($('gift-claim')) $('gift-claim').onclick = claim;
    if ($('gift-save')) $('gift-save').onclick = useSaver;
    if ($('gift-see')) $('gift-see').onclick = function () { goBack(); setTimeout(function () { Cosmetics.open('collectible'); }, 250); };
  }
  // a Streak Saver (from the Shop): yesterday counts as kept, so today carries the streak on
  function useSaver() {
    if (busy) return; busy = true;
    var b = $('gift-save'); if (b) { b.disabled = true; b.textContent = 'Saving…'; }
    Cloud.rpc('bambowl_use_streak_saver', { tz: zone() }).then(function (g) {
      W.gift = g; persist(); renderGift(); paint(); toast('Streak saved! Day ' + g.day + ' today.');
      if (window.Shop) Shop.refresh();
    }, function (e) { toast(e.message || 'Couldn’t use it. Try again.'); refresh(); })
      .then(function () { busy = false; });
  }
  // done: the streak counts today. Not yet: yesterday's streak, which today's gift keeps going
  function streakLine(g, done) {
    if (g.can_save && !done) return 'Your streak is about to reset.';
    if (g.broken && !done) return 'Your streak reset. Back to Day 1.';
    var s = done ? g.streak : g.streak - 1;
    if (s < 1) return 'Come back every day for bigger gifts';
    return s + '-day streak' + (s >= 3 ? ' ' + bbi('🔥') : '') + (done ? '' : '. Claim to keep it going.');
  }
  function nextIn(at) {
    var ms = Date.parse(at) - Date.now(); if (!(ms > 0)) return 'soon';
    var h = Math.floor(ms / 3600000), m = Math.round((ms % 3600000) / 60000);
    return h ? 'in ' + h + 'h ' + m + 'm' : 'in ' + Math.max(1, m) + ' min';
  }
  function claim() {
    if (busy) return; busy = true;
    var b = $('gift-claim'), from = W.balance; if (b) { b.disabled = true; b.textContent = 'Claiming…'; }
    Cloud.rpc('bambowl_daily_gift', { tz: zone() }).then(function (r) {
      W.gift = r.gift; W.balance = r.balance; persist();
      if (!r.claimed) { renderGift(); toast('Today’s gift is already claimed.'); paint(from); return; }
      W.week_earned = (W.week_earned || 0) + r.amount + (r.bonus || 0);
      burst(); renderGift(r.amount + (r.bonus || 0), r.surprise); paint(from); history = []; more = true;
      if (window.Achievements) setTimeout(function () { Achievements.check(true); }, 1800);      // streak achievements
      if (r.surprise && window.Cosmetics) Cosmetics.refresh(true);                              // the Day 7 collectible
      if (window.Season) setTimeout(function () { Season.refresh(true); }, 2500);                // pass points (and any achievement)
      Fx.buzz(18); Fx.play('coin');
      // the claimed gift stays open until Done is tapped (it used to close itself after a moment)
    }, function (e) {
      toast(e.message || 'Couldn’t claim. Try again.');
      if (b) { b.disabled = false; b.textContent = 'Claim ' + W.gift.amount + ' Bambits'; }
      refresh();
    }).then(function () { busy = false; });
  }
  // a short shower of coins from the gift (skipped when the phone asks for less motion)
  function burst() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var host = $('gift-content'), r = host.getBoundingClientRect();
    for (var i = 0; i < 14; i++) {
      var c = document.createElement('span'); c.className = 'bb-fly'; c.innerHTML = COIN;
      var a = Math.PI * (1.05 + Math.random() * 0.9), dist = 70 + Math.random() * 90;
      c.style.left = (r.width / 2 - 11) + 'px'; c.style.top = (r.height * 0.42) + 'px';
      c.style.setProperty('--dx', Math.round(Math.cos(a) * dist) + 'px'); c.style.setProperty('--dy', Math.round(Math.sin(a) * dist) + 'px');
      c.style.animationDelay = (i * 25) + 'ms';
      host.appendChild(c); setTimeout(function (el) { el.remove(); }.bind(null, c), 1300);
    }
  }

  /* ---------- the Bambits page: balance, this week, the gift, history ---------- */
  var REASON = { welcome: ['Welcome gift', 'gift'], daily_gift: ['Daily gift', 'gift'], achievement: ['Achievement', 'trophy'], quest: ['Quest', 'check'],
                 game: ['Game', 'star'], event: ['Event', 'star'], code: ['Redeem code', 'gift'], gift: ['Gift from a friend', 'gift'],
                 purchase: ['Shop', 'bag'], admin: ['From Bambowl', 'star'], season: ['Season pass', 'star'] };
  function what(l) {
    var r = REASON[l.reason] || [l.reason, 'star'], m;
    if (l.reason === 'daily_gift' && (m = /^day-(\d+)$/.exec(l.ref || ''))) return 'Daily gift · Day ' + m[1];
    if (l.reason === 'daily_gift' && (m = /^streak-(\d+)$/.exec(l.ref || ''))) return m[1] + '-day streak bonus';
    if (l.reason === 'quest' && /^chest:/.test(l.ref || '')) return 'Quests · bonus chest';
    if (l.reason === 'code' && l.ref) return 'Redeem code · ' + l.ref;
    if (l.reason === 'season' && (m = /:(\d+)$/.exec(l.ref || ''))) return 'Season pass · Tier ' + m[1];
    if (l.reason === 'event') { var ev = window.Events && Events.list().filter(function (e) { return e.id === l.ref; })[0]; return 'Event' + (ev ? ' · ' + ev.name : ''); }
    if (l.reason === 'purchase') { var nm = (window.Shop && Shop.name(l.ref)) || (window.Cosmetics && Cosmetics.get(l.ref) || {}).name; return 'Shop' + (nm ? ' · ' + nm : ''); }
    return r[0];
  }
  function open() { if (!on()) return; renderPanel(); openPanel('panel-bambits'); history = []; more = true; loadMore(); refresh(); }
  function renderPanel() {
    if (!W) return;
    $('bambits-content').innerHTML =
      '<div class="bb-head">' + COIN + '<div class="v" id="bb-panel-n">' + n(W.balance) + '</div><div class="l">Bambits</div>' +
        '<div class="bb-week"><span>Earned this week <b class="plus">+' + n(W.week_earned) + '</b></span><span>Spent <b class="minus">' + n(W.week_spent) + '</b></span></div></div>' +
      '<div class="section-row"><h2>History</h2></div>' +
      '<div id="bb-history">' + historyHtml() + '</div>' +
      Info.note('panel-bambits', 'Bambits come from the daily gift, quests, achievements, events and the season pass, and are spent in the Shop (tap your Bambits at the top). They can never be bought with money.', 'Bambits');
    wireMore();
  }
  function historyHtml() {
    if (!history.length) return '<p class="fr-empty">' + (more ? 'Loading…' : 'Nothing yet.') + '</p>';
    return history.map(function (l) {
      return '<div class="list-row bb-line"><span class="bb-ic">' + ic((REASON[l.reason] || [0, 'star'])[1]) + '</span>' +
        '<div class="txt"><div class="t1">' + escapeHtml(what(l)) + '</div><div class="t2">' + escapeHtml(when(l.created_at)) + '</div></div>' +
        '<b class="' + (l.amount > 0 ? 'plus' : 'minus') + '">' + (l.amount > 0 ? '+' : '−') + n(Math.abs(l.amount)) + '</b></div>';
    }).join('') + (more ? '<button class="btn btn-sm btn-outline bb-more" id="bb-more">Show more</button>' : '');
  }
  function when(iso) {
    var d = new Date(iso), today = new Date(), y = new Date(Date.now() - 864e5);
    var t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === today.toDateString()) return 'Today, ' + t;
    if (d.toDateString() === y.toDateString()) return 'Yesterday, ' + t;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  }
  function wireMore() { if ($('bb-more')) $('bb-more').onclick = loadMore; }
  function loadMore() {
    var last = history.length ? history[history.length - 1].id : null;
    return Cloud.rest('GET', 'bambowl_ledger?select=id,amount,reason,ref,created_at&order=id.desc&limit=30' + (last ? '&id=lt.' + last : '')).then(function (rows) {
      history = history.concat(rows || []); more = (rows || []).length === 30;
      if ($('bb-history')) { $('bb-history').innerHTML = historyHtml(); wireMore(); }
    }, function () { more = false; if ($('bb-history')) $('bb-history').innerHTML = historyHtml(); });
  }

  /* for the profile page (friends.js): a row with the balance */
  function rowHtml() {
    if (!on()) return '';
    return '<button class="list-row bb-row" id="me-bambits">' + COIN + '<div class="txt"><div class="t1">Bambits</div><div class="t2">' +
'Balance and history' + '</div></div><b>' + n(W.balance) + '</b>' + ic('chevR') + '</button>';
  }

  /* ---------- wiring ---------- */
  $('bb-chip').onclick = function () { if (window.Shop) Shop.open(); else if (W && W.gift && W.gift.can_claim) showGift(); else open(); };
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !signed()) return;
    if (!W || Date.now() - (W.at || 0) > 10 * 60000 || (W.gift && Date.parse(W.gift.next_at) <= Date.now())) refresh();   // a new day, or a while away
  });
  window.addEventListener('online', function () { if (isOpen('modal-gift')) renderGift(); });
  Cloud.onChange(function () { if (signed() && !W) refresh(); if (!signed() && W) { W = null; persist(); paint(); } });

  return { refresh: refresh, open: open, showGift: showGift, rowHtml: rowHtml, coin: function () { return COIN; }, gift: function () { return W ? W.gift : null; }, redrawPanel: function () { if (W && isOpen('panel-bambits')) renderPanel(); },
           balance: function () { return W ? W.balance : 0; }, start: function () { paint(); if (signed()) refresh(); } };
})();
