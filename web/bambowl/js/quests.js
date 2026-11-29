/* Daily (1.6.7): the Daily button in the Recipes header opens one page with today's gift, the quests (3 daily and 3
   weekly goals picked by Bambowl's server for each person, with Bambits to claim and a bonus chest once all of today's
   are claimed; supabase/migrations/bambowl_quests.sql) and the season pass. Progress is worked out on the server from
   your synced data in that day or week, in your time zone, so this file just asks now and then (after a sync, when the
   app comes back on screen). The button has a dot while the gift, a quest or a season reward waits. */
var Quests = (function () {
  var CACHE = 'bambowl_quests', $ = function (id) { return document.getElementById(id); };
  var Q = cached(), asking = null, lastAsk = 0, busy = false;
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(Q)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function ready() { return signed() && Q && Q.open; }
  function all() { return ready() ? (Q.daily || []).concat(Q.weekly || []) : []; }
  function claimable() { return ready() ? all().filter(function (q) { return q.done && !q.claimed; }).length + (Q.chest && Q.chest.ready ? 1 : 0) : 0; }
  function n(x) { return Number(x || 0).toLocaleString(); }

  /* ---------- the server ---------- */
  // at most every 20 s unless something just happened (force)
  function refresh(force) {
    if (!signed()) { if (Q) { Q = null; persist(); redraw(); } return Promise.resolve(null); }
    if (asking) return asking;
    if (!force && Date.now() - lastAsk < 20000) return Promise.resolve(Q);
    lastAsk = Date.now();
    return (asking = Cloud.rpc('bambowl_quests', { tz: zone() }).then(function (r) {
      if (r && typeof r.open === 'boolean') { Q = r; Q.at = Date.now(); persist(); redraw(); }
      return Q;
    }, function () { return Q; }).then(function (r) { asking = null; return r; }));
  }
  function claim(id) {
    if (busy) return;
    if (navigator.onLine === false) { toast('You’re offline. Connect to claim.'); return; }
    busy = true; render();
    Cloud.rpc('bambowl_claim_quest', { quest: id, tz: zone() }).then(function (r) {
      Q = r.quests; Q.at = Date.now(); persist();
      toast((id === 'chest' ? 'Bonus chest: +' : '+') + n(r.reward) + ' Bambits');
      Fx.buzz(14); Fx.play('coin');
      if (window.Bambits) Bambits.refresh(true);
      if (window.Season) Season.refresh(true);                    // quests earn pass points
    }, function (e) { toast(e.message || 'Couldn’t claim. Try again.'); lastAsk = 0; refresh(true); })
      .then(function () { busy = false; redraw(); });
  }

  /* ---------- the Quests page ---------- */
  function open() { if (!signed()) return; render(); openPanel('panel-quests'); refresh(true); if (window.Bambits) Bambits.refresh(); }
  function resets(at) {
    var ms = Date.parse(at) - Date.now(); if (!(ms > 0)) return 'soon';
    var mins = Math.ceil(ms / 6e4), d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
    return 'in ' + (d ? d + 'd' + (h ? ' ' + h + 'h' : '') : h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + ' min');
  }
  function row(q) {
    var pct = Math.round(100 * Math.min(1, q.progress / q.goal));
    var right = q.claimed ? '<span class="qs-claimed">' + ic('check') + 'Claimed</span>'
      : q.done ? '<button class="btn btn-sm btn-go qs-claim" data-claim="' + q.id + '"' + (busy ? ' disabled' : '') + '>Claim</button>'
      : '<span class="qs-reward">' + Bambits.coin() + '<b>' + n(q.reward) + '</b></span>';
    return '<div class="qs-row' + (q.claimed ? ' claimed' : q.done ? ' done' : '') + '"><span class="qs-ic">' + bbi(q.icon) + '</span>' +
      '<div class="txt"><div class="t1">' + escapeHtml(q.title) + '</div>' +
      '<div class="qs-prog"><span class="ach-bar"><i style="width:' + pct + '%"></i></span><i>' + Math.min(q.progress, q.goal) + '/' + q.goal + '</i></div></div>' + right + '</div>';
  }
  // today's gift, at the top of the Daily page
  function giftCard() {
    var g = window.Bambits && Bambits.gift(); if (!g) return '';
    var ready = g.can_claim;
    return '<button class="bb-giftcard dl-gift' + (ready ? ' ready' : '') + '" id="dl-gift"><span class="box">' + bbi('🎁') + '</span><span class="txt"><b>' +
      (ready ? 'Today’s gift is ready' : 'Daily gift claimed') + '</b><span>' +
      (ready ? 'Day ' + g.day + ': ' + g.amount + ' Bambits' + (g.bonus ? ' + ' + g.bonus + ' bonus' : '') : g.streak + '-day streak · next one ' + resets(g.next_at)) +
      '</span></span>' + (ready ? '<span class="btn btn-sm btn-go">Claim</span>' : ic('chevR')) + '</button>';
  }
  function render() {
    var host = $('quests-content'); if (!host) return;
    var gift = giftCard();
    if (!Q || !Q.open) {                                       // the gift still shows when quests can't
      host.innerHTML = gift + (!Q ? '<p class="fr-empty" style="text-align:center;margin-top:30px;">' + (navigator.onLine === false ? 'You’re offline. Quests show once you connect.' : 'Loading…') + '</p>'
        : '<div class="sh-closed"><span>' + bbi('🧭') + '</span><h3>Quests are resting</h3><p>Come back a little later.</p></div>') +
        (window.Season && Season.ready() ? '<div class="qs-season">' + Season.rowHtml('qs-season') + '</div>' : '');
      wire(host); return;
    }
    var c = Q.chest || {}, left = (Q.daily || []).filter(function (q) { return !q.claimed; }).length;
    host.innerHTML = gift +
      '<div class="section-row"' + (gift ? '' : ' style="margin-top:0;"') + '><h2>Today’s quests</h2><span class="fresh-when">New ones ' + resets(Q.next_day) + '</span></div>' +
      '<div class="qs-list">' + (Q.daily || []).map(row).join('') + '</div>' +
      (c.amount ? '<div class="qs-chest' + (c.ready ? ' ready' : c.claimed ? ' opened' : '') + '"><span class="box">' + bbi(c.claimed ? '📦' : '🎁') + '</span>' +
        '<div class="txt"><b>' + (c.claimed ? 'Chest opened' : 'Bonus chest') + '</b><span>' +
        (c.claimed ? 'See you tomorrow for more' : c.ready ? 'All of today’s quests claimed!' : left === 1 ? 'Claim the last one to open it' : 'Claim all ' + left + ' to open it') + '</span></div>' +
        (c.ready ? '<button class="btn btn-sm btn-go" data-claim="chest"' + (busy ? ' disabled' : '') + '>Open +' + n(c.amount) + '</button>'
                 : c.claimed ? '' : '<span class="qs-reward">' + Bambits.coin() + '<b>' + n(c.amount) + '</b></span>') + '</div>' : '') +
      '<div class="section-row"><h2>This week</h2><span class="fresh-when">New ones ' + resets(Q.next_week) + '</span></div>' +
      '<div class="qs-list">' + (Q.weekly || []).map(row).join('') + '</div>' +
      (window.Season && Season.ready() ? '<div class="qs-season">' + Season.rowHtml('qs-season') + '</div>' : '') +
      Info.note('panel-quests', 'Bambowl’s server counts what you do from your synced recipes, plans and chats, in your time zone. Finished quests wait for you to claim them until the day or week ends.', 'Quests');
    wire(host);
  }
  function wire(host) {
    if ($('dl-gift')) $('dl-gift').onclick = function () { Bambits.showGift(); };
    if ($('qs-season')) $('qs-season').onclick = function () { Season.open(); };
    host.querySelectorAll('[data-claim]').forEach(function (b) { b.onclick = function () { claim(b.getAttribute('data-claim')); }; });
  }

  /* ---------- for the profile (friends.js) and the Bambits page ---------- */
  function rowHtml() {
    if (!ready()) return '';
    var k = claimable(), d = (Q.daily || []).filter(function (q) { return !q.claimed; }).length;
    return '<button class="list-row bb-row qs-entry" id="me-quests"><span class="wd-row-ic">' + ic('flag') + (k ? '<i class="wd-dot"></i>' : '') + '</span>' +
      '<div class="txt"><div class="t1">Quests</div><div class="t2">' + (k ? k + ' ready to claim' : d ? d + ' left today' : 'All done today') + '</div></div>' +
      ic('chevR') + '</button>';
  }
  // the Daily button in the Recipes header: shown when signed in; a dot while the gift, a quest or a season reward waits
  function paintButton() {
    var b = $('btn-daily'); if (!b) return;
    var g = window.Bambits && Bambits.gift(), show = signed() && (!!g || ready());
    b.hidden = !show;
    var waiting = show && ((g && g.can_claim) || claimable() > 0 || (window.Season && Season.claimable() > 0));
    b.querySelector('.hdr-dot').hidden = !waiting;
    b.setAttribute('aria-label', 'Daily' + (waiting ? ': something to claim' : ''));
    if (isOpen('panel-quests')) render();
    if (window.fitHeader) fitHeader();
  }
  function redraw() {
    paintButton();
    if (window.Friends) Friends.redraw();                      // the profile row and the dot on your Profile button
    if (isOpen('panel-bambits') && window.Bambits) Bambits.redrawPanel && Bambits.redrawPanel();
  }

  /* ---------- when to ask ---------- */
  var lastSync = Cloud.info().lastSync;
  Cloud.onChange(function () {
    var i = Cloud.info();
    if (!i.signedIn) { if (Q) { Q = null; persist(); redraw(); } return; }
    if (i.lastSync && i.lastSync !== lastSync) { lastSync = i.lastSync; refresh(); }      // you cooked, planned, added …
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && signed() && (!Q || Date.now() - (Q.at || 0) > 60000 || (Q.next_day && Date.parse(Q.next_day) <= Date.now()))) refresh(true);
  });

  $('btn-daily').onclick = open;
  return { start: function () { paintButton(); if (signed()) refresh(true); }, refresh: refresh, open: open, rowHtml: rowHtml, claimable: claimable, ready: ready,
           paintButton: paintButton };
})();
