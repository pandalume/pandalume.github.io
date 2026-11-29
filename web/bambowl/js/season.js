/* The season pass (1.6.7): a free reward track that runs for a few weeks. You earn pass points by using Bambowl (the
   daily gift, quests, cooking, new recipes, achievements, events) and each tier gives Bambits or an item to claim; the
   top tier is a frame only that season gives. Everything is worked out on Bambowl's server
   (supabase/migrations/bambowl_season.sql); this file asks now and then and shows the Season pass page, a row on your
   profile and the Bambits page, and a small banner on Recipes when a reward is waiting. */
var Season = (function () {
  var CACHE = 'bambowl_season', $ = function (id) { return document.getElementById(id); };
  var S = cached(), asking = null, lastAsk = 0, busy = false;
  var TYPE = { avatar_frame: 'Frame', bubble_frame: 'Chat bubble', collectible: 'Collectible' }, RARE = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', special: 'Special' };
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(S)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function hex(v, d) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d; }
  function n(x) { return Number(x || 0).toLocaleString(); }
  function ready() { return signed() && !!S && S.open && Date.parse(S.ends_at) > Date.now(); }
  function tiers() { return ready() ? S.tiers || [] : []; }
  function claimable() { return tiers().filter(function (t) { return t.reached && !t.claimed; }).length; }
  function reached() { var r = 0; tiers().forEach(function (t) { if (t.reached) r = t.tier; }); return r; }
  function nextTier() { return tiers().filter(function (t) { return !t.reached; })[0] || null; }
  function left(at) {
    var ms = Date.parse(at) - Date.now(); if (!(ms > 0)) return 'Ended';
    var mins = Math.ceil(ms / 6e4), d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
    return 'Ends in ' + (d ? d + 'd' + (h ? ' ' + h + 'h' : '') : h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + ' min');
  }

  /* ---------- the server ---------- */
  function refresh(force) {
    if (!signed()) { if (S) { S = null; persist(); redraw(); } return Promise.resolve(null); }
    if (asking) return asking;
    if (!force && Date.now() - lastAsk < 30000) return Promise.resolve(S);
    lastAsk = Date.now();
    return (asking = Cloud.rpc('bambowl_season', { tz: zone() }).then(function (r) {
      if (r && typeof r.open === 'boolean') { take(r); redraw(); }
      return S;
    }, function () { return S; }).then(function (r) { asking = null; return r; }));
  }
  function take(r) {
    S = r; S.at = Date.now(); persist();
    if (window.Cosmetics && S.open) Cosmetics.learn((S.tiers || []).map(function (t) { return t.item; }).filter(Boolean));
  }
  function claim(which) {
    if (busy) return;
    if (navigator.onLine === false) { toast('You’re offline. Connect to claim.'); return; }
    busy = true; render();
    Cloud.rpc('bambowl_claim_tier', { tier: String(which), tz: zone() }).then(function (r) {
      take(r.season);
      var items = r.items || [];
      toast(items.length === 1 && !r.bambits ? items[0].name + ' is in your Cosmetics'
        : (r.claimed > 1 ? r.claimed + ' rewards claimed' : 'Reward claimed') + (r.bambits ? ': +' + n(r.bambits) + ' Bambits' : '') +
          (items.length ? (r.bambits ? ' and ' : ': ') + (items.length === 1 ? items[0].name : items.length + ' items') : ''));
      Fx.buzz(14); Fx.play('success');
      if (r.bambits && window.Bambits) Bambits.refresh(true);
      if (items.length && window.Cosmetics) Cosmetics.refresh(true);
    }, function (e) { toast(e.message || 'Couldn’t claim. Try again.'); lastAsk = 0; refresh(true); })
      .then(function () { busy = false; redraw(); });
  }

  /* ---------- the Season pass page ---------- */
  function open() { if (!signed()) return; render(); openPanel('panel-season'); refresh(true); }
  function tierRow(t) {
    var cls = t.claimed ? ' claimed' : t.reached ? ' ready' : '', it = t.item;
    var pic = it && window.Cosmetics ? '<span class="ss-pic">' + Cosmetics.preview(it) + '</span>' : '<span class="ss-pic coin">' + Bambits.coin() + '</span>';
    var right = t.claimed ? '<span class="qs-claimed">' + ic('check') + 'Claimed</span>'
      : t.reached ? '<button class="btn btn-sm btn-go qs-claim" data-tier="' + t.tier + '"' + (busy ? ' disabled' : '') + '>Claim</button>'
      : '<span class="ss-togo">' + ic('lock') + n(t.points - S.points) + ' to go</span>';
    return '<div class="ss-tier' + cls + (it ? ' item' : '') + (t.tier === S.tiers.length ? ' top' : '') + '"><span class="ss-num">' + t.tier + '</span>' + pic +
      '<div class="txt"><div class="t1">' + escapeHtml(it ? it.name : n(t.bambits) + ' Bambits') + '</div><div class="t2">' +
      (it ? (TYPE[it.type] || 'Item') + ' · <b>' + (RARE[it.rarity] || '') + '</b>' : n(t.points) + ' points') + '</div></div>' + right + '</div>';
  }
  function earnRows() {
    var w = S.worth || {}, q = S.quest_points || {}, p = S.parts || {};
    var rows = [
      [bbi('🎁'), 'Daily gift', '+' + n(w.gift) + ' each day you claim it', p.gifts],
      [bbi('🧭'), 'Quests', '+' + n(q.daily) + ' daily, +' + n(q.weekly) + ' weekly, +' + n(w.chest) + ' bonus chest', p.quests],
      [bbi('🍳'), 'Cooking', '+' + n(w.cooked) + ' a recipe cooked, up to ' + n(w.cooked_per_day) + ' a day', p.cooking],
      [bbi('📖'), 'New recipes', '+' + n(w.added) + ' a recipe added, up to ' + n(w.added_per_day) + ' a day', p.recipes],
      [bbi('🏆'), 'Achievements', '+' + n(w.achievement) + ' for each one you unlock', p.achievements],
      [bbi('🎉'), 'Events', '+' + n(w.event) + ' for each one you finish', p.events]];
    return rows.map(function (r) {
      return '<div class="ss-earn"><span class="qs-ic">' + r[0] + '</span><div class="txt"><div class="t1">' + r[1] + '</div><div class="t2">' + escapeHtml(r[2]) + '</div></div>' +
        '<b' + (r[3] ? '' : ' class="none"') + '>' + n(r[3]) + '</b></div>';
    }).join('');
  }
  // between seasons: what you got from the one that just ended
  function recapHtml(r) {
    var got = (r.bambits ? '<div class="ss-got"><span class="ss-pic coin">' + Bambits.coin() + '</span><b>' + n(r.bambits) + ' Bambits</b></div>' : '') +
      (r.items || []).map(function (it) {
        return '<div class="ss-got"><span class="ss-pic">' + (window.Cosmetics ? Cosmetics.preview(it) : '') + '</span><b>' + escapeHtml(it.name) + '</b><i>' + (TYPE[it.type] || '') + '</i></div>';
      }).join('');
    $('season-content').style.setProperty('--ss', hex(r.color, '#E07B39'));
    return '<div class="ss-head"><div class="ss-top"><span class="ss-ic">' + bbi(r.icon || '🍂') + '</span><div class="txt"><span class="ss-kicker">Season ended</span>' +
        '<b>' + escapeHtml(r.name) + '</b></div></div>' +
        '<div class="ss-pts"><b>' + n(r.points) + '</b><span>points</span></div>' +
        '<div class="ss-meta"><span>' + (r.claimed ? 'You claimed ' + n(r.claimed) + ' of ' + n(r.tiers) + ' rewards' : 'No rewards claimed') + '</span></div></div>' +
      (got ? '<div class="section-row"><h2>What you got</h2></div><div class="ss-track">' + got + '</div>' : '') +
      Info.note('panel-season', 'Rewards not claimed by the end of a season are gone; what you claimed is yours to keep. A new season starts soon.', 'Season pass');
  }
  function render() {
    var host = $('season-content'); if (!host) return;
    if (!S) { host.innerHTML = '<p class="fr-empty" style="text-align:center;margin-top:30px;">' + (navigator.onLine === false ? 'You’re offline. The pass shows once you connect.' : 'Loading…') + '</p>'; return; }
    if (!ready()) { host.innerHTML = S.recap ? recapHtml(S.recap) : '<div class="sh-closed"><span>' + bbi('🌱') + '</span><h3>No season right now</h3><p>A new one starts soon. What you claimed stays yours.</p></div>'; return; }
    var nt = nextTier(), cur = reached(), prev = cur ? S.tiers[cur - 1].points : 0, k = claimable();
    var pct = nt ? Math.round(100 * Math.max(0, Math.min(1, (S.points - prev) / (nt.points - prev)))) : 100;
    host.style.setProperty('--ss', hex(S.color, '#E07B39'));
    host.innerHTML =
      '<div class="ss-head"><div class="ss-top"><span class="ss-ic">' + bbi(S.icon || '🍂') + '</span><div class="txt"><span class="ss-kicker">Season pass · free</span>' +
        '<b>' + escapeHtml(S.name) + '</b></div><span class="ss-ends">' + ic('clock') + left(S.ends_at).replace('Ends in ', '') + '</span></div>' +
        '<div class="ss-pts"><b>' + n(S.points) + '</b><span>points</span></div>' +
        '<div class="ach-bar big"><i style="width:' + pct + '%"></i></div>' +
        '<div class="ss-meta"><span>Tier ' + cur + ' of ' + S.tiers.length + '</span><span>' + (nt ? n(nt.points - S.points) + ' more for tier ' + nt.tier : 'Every tier reached!') + '</span></div></div>' +
      (k > 1 ? '<button class="btn btn-primary ss-all" data-tier="all"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Claiming…' : 'Claim all ' + k + ' rewards') + '</button>' : '') +
      '<div class="section-row"><h2>Rewards</h2><span class="fresh-when">Items only this season</span></div>' +
      '<div class="ss-track">' + S.tiers.map(tierRow).join('') + '</div>' +
      '<div class="section-row"><h2>Earn points</h2><span class="fresh-when">Yours so far</span></div>' +
      '<div class="qs-list">' + earnRows() + '</div>' +
      Info.note('panel-season', 'The pass is free for everyone. Bambowl’s server counts what you do while the season is on, from your synced recipes and claims. ' +
        'Claim rewards before the season ends: what you claim is yours to keep, and rewards not claimed by then are gone.', 'Season pass');
    host.querySelectorAll('[data-tier]').forEach(function (b) { b.onclick = function () { claim(b.getAttribute('data-tier')); }; });
  }

  /* ---------- elsewhere: the profile, the Bambits page, Recipes ---------- */
  function rowHtml(id) {
    if (!ready() && !(signed() && S && S.recap)) return '';
    if (!ready()) return '<button class="list-row bb-row" id="' + (id || 'me-season') + '"><span class="wd-row-ic ss-row-ic">' + bbi(S.recap.icon || '🍂') + '</span>' +
      '<div class="txt"><div class="t1">Season pass</div><div class="t2">' + escapeHtml(S.recap.name) + ' has ended · see what you got</div></div>' + ic('chevR') + '</button>';
    var k = claimable();
    return '<button class="list-row bb-row" id="' + (id || 'me-season') + '"><span class="wd-row-ic ss-row-ic">' + bbi(S.icon || '🍂') + (k ? '<i class="wd-dot"></i>' : '') + '</span>' +
      '<div class="txt"><div class="t1">Season pass</div><div class="t2">' + (k ? k + (k === 1 ? ' reward' : ' rewards') + ' to claim' : 'Tier ' + reached() + ' of ' + S.tiers.length + ' · ' + left(S.ends_at).replace('Ends', 'ends')) + '</div></div>' +
      ic('chevR') + '</button>';
  }
  function banner() {
    var host = $('season-banner'); if (!host) return;
    var k = claimable();
    if (!k) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    host.style.setProperty('--ev', hex(S.color, '#E07B39'));
    host.innerHTML = '<button class="ev-banner done ss-banner" id="ss-open"><span class="ev-ic">' + bbi(S.icon || '🍂') + '</span>' +
      '<span class="txt"><b>Season pass</b><span class="ev-line"><i>' + (k === 1 ? 'A reward is' : k + ' rewards are') + ' ready to claim</i></span></span>' + ic('chevR') + '</button>';
    $('ss-open').onclick = open;
  }
  function redraw() {
    if (isOpen('panel-season')) render();
    banner();
    if (window.Friends) Friends.redraw();                      // the profile row
    if (window.Quests && Quests.paintButton) Quests.paintButton();   // the Daily button's dot
    if (isOpen('panel-bambits') && window.Bambits && Bambits.redrawPanel) Bambits.redrawPanel();
  }

  /* ---------- when to ask ---------- */
  var lastSync = Cloud.info().lastSync;
  Cloud.onChange(function () {
    var i = Cloud.info();
    if (!i.signedIn) { if (S) { S = null; persist(); redraw(); } return; }
    if (i.lastSync && i.lastSync !== lastSync) { lastSync = i.lastSync; refresh(); }        // you cooked, added …
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && signed() && (!S || Date.now() - (S.at || 0) > 60000)) refresh(true);
  });

  return { start: function () { banner(); if (signed()) refresh(true); }, refresh: refresh, open: open, rowHtml: rowHtml, claimable: claimable, ready: ready };
})();
