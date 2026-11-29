/* Achievements (1.6.7). The server decides everything (supabase/migrations/bambowl_achievements.sql): it works out
   progress from your synced data, unlocks, pays the Bambits and keeps the list friends see. This file asks it now and
   then (after a sync, after the daily gift, when you open your profile), shows an unlock popup for anything new, and
   draws the Achievements page and the badges you pin (up to 3) for friends. Signed out: the old on-phone badges. */
var Achievements = (function () {
  var CACHE = 'bambowl_achievements', $ = function (id) { return document.getElementById(id); };
  var A = cached(), names = cachedNames(), asking = null, lastAsk = 0, queue = [], shown = {}, showing = false, cat = 'all';
  var CATS = [['all', 'All'], ['cooking', 'Cooking'], ['collecting', 'Collecting'], ['social', 'Social'], ['streaks', 'Streaks'], ['games', 'Games'], ['events', 'Events']];
  var RARITY = { common: 'Bronze Bamboo', rare: 'Silver Chopstick', epic: 'Gold Dumpling', legendary: 'Rainbow Ramen' };
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function cachedNames() { try { return JSON.parse(localStorage.getItem(CACHE + '_names')) || {}; } catch (e) { return {}; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(A)); localStorage.setItem(CACHE + '_names', JSON.stringify(names)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function ready() { return signed() && A && A.list; }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function list() { return (A && A.list) || []; }
  function get(id) { return list().filter(function (a) { return a.id === id; })[0] || null; }
  function earned() { return list().filter(function (a) { return a.unlocked_at; }); }
  function pinned() { return (A && A.equipped) || []; }

  /* ---------- asking the server ---------- */
  // at most every 30 s unless something just happened that could unlock one (force)
  function check(force) {
    if (!signed()) return Promise.resolve(null);
    if (asking) return asking;
    if (!force && Date.now() - lastAsk < 30000) return Promise.resolve(A);
    lastAsk = Date.now();
    return (asking = Cloud.rpc('bambowl_achievements').then(function (r) {
      if (!r || !Array.isArray(r.list)) return A;             // not an answer we know: keep what we had
      A = r; persist(); redraw();
      // new ones join the queue once (a check can come back before the server has heard an earlier popup was seen)
      (r.fresh || []).forEach(function (id) { if (get(id) && !shown[id] && queue.indexOf(id) < 0) queue.push(id); });
      if (queue.length) showSoon();
      if (window.Bambits && r.balance != null && r.fresh && r.fresh.length) Bambits.refresh(true);
      if (window.Season && r.fresh && r.fresh.length) Season.refresh(true);                      // pass points
      // an item that came with an achievement (new, or given now for one you already had) and isn't in Cosmetics yet
      if (window.Cosmetics && r.list.some(function (a) { return a.unlocked_at && a.item && !Cosmetics.owns(a.item.id); })) Cosmetics.refresh(true);
      return r;
    }, function () { return A; }).then(function (r) { asking = null; return r; }));
  }
  function loadNames() {
    if (!signed()) return Promise.resolve(names);
    return Cloud.rpc('bambowl_badge_names').then(function (n) { names = n || {}; persist(); return names; }, function () { return names; });
  }
  /* a badge's name and icon, for anyone's profile: yours from your list, others' from the names list */
  function badge(id) {
    var a = get(id);
    if (a && (a.unlocked_at || !a.hidden)) return { name: a.name, icon: a.icon, rarity: a.rarity };
    if (names[id]) return names[id];
    var old = Levels.badge(id);
    return old ? { name: old.name, icon: old.icon, rarity: 'common' } : { name: 'Secret badge', icon: '❓', rarity: 'common', secret: true };
  }

  /* ---------- the unlock popup: one at a time; three or more at once get one summary ---------- */
  function showSoon(tries) {
    tries = tries || 0;
    if (!queue.length || showing) return;
    if (openStack.length || document.hidden) { if (tries < 30) setTimeout(function () { showSoon(tries + 1); }, 2000); return; }
    showing = true;
    var ids = queue.length >= 3 ? queue.splice(0) : [queue.shift()];
    ids.forEach(function (id) { shown[id] = true; });
    renderUnlock(ids); openOverlay('modal-unlock', function () {
      showing = false;
      Cloud.rpc('bambowl_achievements_seen', { ids: ids }).catch(function () {});
      if (queue.length) setTimeout(showSoon, 400);
    });
    confetti($('unlock-content'));
    Fx.buzz([12, 60, 18]); Fx.play('unlock');
  }
  function renderUnlock(ids) {
    var items = ids.map(get).filter(Boolean), total = items.reduce(function (s, a) { return s + (a.reward || 0); }, 0), one = items.length === 1 ? items[0] : null;
    var canPin = one && pinned().length < 3 && pinned().indexOf(one.id) < 0, things = items.filter(function (a) { return a.item; }).map(function (a) { return a.item; });
    var wearable = one && one.item && one.item.type !== 'collectible' && window.Cosmetics ? one.item : null;
    var KIND = { avatar_frame: 'frame', bubble_frame: 'chat bubble', collectible: 'collectible' };
    $('unlock-content').innerHTML = one
      ? '<div class="ach-pop-ic">' + medal(one, 'xl') + '</div><p class="ach-kicker">Achievement unlocked!</p><h3>' + escapeHtml(one.name) + '</h3>' +
        '<p class="ach-rar ' + one.rarity + '">' + RARITY[one.rarity] + '</p><p>' + escapeHtml(one.description) + '</p>' +
        (one.reward ? '<p class="ach-reward">' + Bambits.coin() + '<b>+' + one.reward + ' Bambits</b></p>' : '') +
        (one.item ? '<div class="ach-item">' + (window.Cosmetics ? '<span class="ach-item-pic">' + Cosmetics.preview(Object.assign({ look: {} }, Cosmetics.get(one.item.id) || one.item)) + '</span>' : '') +
          '<b>+ ' + escapeHtml(one.item.name) + ' ' + KIND[one.item.type] + '</b></div>' : '') +
        '<div class="ach-pop-btns">' + (wearable ? '<button class="btn btn-outline" id="unlock-wear">Wear it</button>' : canPin ? '<button class="btn btn-outline" id="unlock-pin">Pin to profile</button>' : '') +
        '<button class="btn btn-go ach-nice" id="unlock-ok">Nice!</button></div>'
      : '<p class="ach-kicker">Achievements unlocked!</p><h3>You earned ' + items.length + '</h3>' +
        '<div class="ach-pop-row">' + items.map(function (a) { return '<div>' + medal(a, 'md') + '<span>' + escapeHtml(a.name) + '</span></div>'; }).join('') + '</div>' +
        (total ? '<p class="ach-reward">' + Bambits.coin() + '<b>+' + total + ' Bambits</b></p>' : '') +
        (things.length ? '<div class="ach-item"><b>+ ' + (things.length === 1 ? escapeHtml(things[0].name) + ' ' + KIND[things[0].type] : things.length + ' items') + ' for your Cosmetics</b></div>' : '') +
        '<div class="ach-pop-btns"><button class="btn btn-outline" id="unlock-all">See all</button><button class="btn btn-go ach-nice" id="unlock-ok">Nice!</button></div>';
    $('unlock-ok').onclick = function () { goBack(); };
    if ($('unlock-pin')) $('unlock-pin').onclick = function () { goBack(); pin(one.id, true); };
    if ($('unlock-wear')) $('unlock-wear').onclick = function () { goBack(); Cosmetics.refresh().then(function () { Cosmetics.wear(wearable.type, wearable.id); }); };
    if ($('unlock-all')) $('unlock-all').onclick = function () { goBack(); setTimeout(open, 250); };
  }
  function confetti(host) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var colors = ['#0E9670', '#2FBF73', '#7FEBC0', '#E3A51E', '#F08A1C', '#19BFE0'];   // Bambowl's own: bamboo greens, gold, persimmon, a little aqua
    for (var i = 0; i < 26; i++) {
      var c = document.createElement('i'); c.className = 'ach-confetti';
      c.style.left = (5 + Math.random() * 90) + '%'; c.style.background = colors[i % colors.length];
      c.style.setProperty('--r', Math.round(Math.random() * 720 - 360) + 'deg'); c.style.setProperty('--x', Math.round(Math.random() * 60 - 30) + 'px');
      c.style.animationDelay = Math.round(Math.random() * 300) + 'ms';
      host.appendChild(c); setTimeout(function (el) { el.remove(); }.bind(null, c), 2200);
    }
  }

  /* ---------- drawing ---------- */
  // the badge in its rarity ring; dimmed while locked
  function medal(a, size) {
    var locked = !a.unlocked_at;
    return '<span class="ach-medal ' + (size || '') + ' ' + a.rarity + (locked ? ' locked' : '') + '"><span>' + bbi(a.icon || '❓') + '</span></span>';
  }
  function tile(a) {
    var locked = !a.unlocked_at, pct = Math.round(100 * Math.min(1, (a.progress || 0) / a.goal));
    return '<button class="ach-tile' + (locked ? ' locked' : '') + '" data-ach="' + a.id + '">' + medal(a) +
      '<b>' + escapeHtml(a.name) + '</b>' +
      (locked ? (a.hidden ? '<i>Keep cooking</i>' : '<span class="ach-bar"><i style="width:' + pct + '%"></i></span><i>' + Math.min(a.progress || 0, a.goal) + '/' + a.goal + '</i>')
              : (pinned().indexOf(a.id) >= 0 ? '<i class="pin">' + ic('pin') + 'Pinned</i>' : '')) + '</button>';
  }
  function closest() {
    return list().filter(function (a) { return !a.unlocked_at && !a.hidden && a.progress > 0; })
      .sort(function (x, y) { return y.progress / y.goal - x.progress / x.goal; }).slice(0, 3);
  }
  function open() { if (!ready()) return; cat = 'all'; renderPanel(); openPanel('panel-achievements'); check(true); }
  function renderPanel() {
    if (!A || !$('ach-content')) return;
    var all = list(), have = earned().length, shown = all.filter(function (a) { return cat === 'all' || a.category === cat; });
    var cats = CATS.filter(function (c) { return c[0] === 'all' || all.some(function (a) { return a.category === c[0]; }); });
    var near = closest();
    $('ach-content').innerHTML =
      '<div class="ach-sum"><b>' + have + '</b> of ' + all.length + ' unlocked</div>' +
      '<div class="chiprow hide-scrollbar ach-cats">' + cats.map(function (c) {
        return '<button class="chip' + (cat === c[0] ? ' active' : '') + '" data-cat="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      (cat === 'all' && near.length ? '<div class="section-row" style="margin-top:4px;"><h2>Closest to unlocking</h2></div><div class="ach-grid">' + near.map(tile).join('') + '</div>' : '') +
      '<div class="section-row"><h2>' + (cat === 'all' ? 'Everything' : CATS.filter(function (c) { return c[0] === cat; })[0][1]) + '</h2></div>' +
      '<div class="ach-grid">' + shown.map(tile).join('') + '</div>' +
      Info.note('panel-achievements', 'Achievements are worked out by Bambowl’s server from your synced recipes, plans and friends. Pin up to 3 for friends to see.', 'Achievements');
    $('ach-content').querySelectorAll('[data-cat]').forEach(function (b) { b.onclick = function () { cat = b.getAttribute('data-cat'); renderPanel(); }; });
    $('ach-content').querySelectorAll('[data-ach]').forEach(function (b) { b.onclick = function () { detail(b.getAttribute('data-ach')); }; });
  }
  function detail(id) {
    var a = get(id); if (!a) return;
    var locked = !a.unlocked_at, on = pinned().indexOf(id) >= 0, pct = Math.round(100 * Math.min(1, (a.progress || 0) / a.goal));
    $('achd-content').innerHTML =
      '<div class="ach-pop-ic">' + medal(a, 'xl') + '</div><h3>' + escapeHtml(a.name) + '</h3>' +
      '<p class="ach-rar ' + a.rarity + '">' + RARITY[a.rarity] + '</p><p>' + escapeHtml(a.description) + '</p>' +
      (locked ? (a.hidden ? '' : '<div class="ach-bar big"><i style="width:' + pct + '%"></i></div><p class="ach-prog">' + Math.min(a.progress || 0, a.goal) + ' of ' + a.goal + '</p>')
              : '<p class="ach-prog">Unlocked ' + new Date(a.unlocked_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) + '</p>') +
      (a.reward ? '<p class="ach-reward">' + Bambits.coin() + '<b>' + (locked ? a.reward + ' Bambits when unlocked' : '+' + a.reward + ' Bambits earned') + '</b></p>' : '') +
      (a.item ? '<div class="ach-item">' + (window.Cosmetics ? '<span class="ach-item-pic">' + Cosmetics.preview(Object.assign({ look: {} }, Cosmetics.get(a.item.id) || a.item)) + '</span>' : '') +
        '<b>' + (locked ? 'And the ' + escapeHtml(a.item.name) + ' ' + ({ avatar_frame: 'frame', bubble_frame: 'chat bubble' }[a.item.type] || 'collectible')
                        : '+ ' + escapeHtml(a.item.name) + ', in your Cosmetics') + '</b></div>' : '') +
      (locked ? '' : '<button class="btn ' + (on ? 'btn-outline' : 'btn-primary') + '" id="achd-pin">' + (on ? 'Unpin from profile' : 'Pin to profile') + '</button>') +
      '<button class="btn btn-ghost" id="achd-close">Close</button>';
    $('achd-close').onclick = function () { goBack(); };
    if ($('achd-pin')) $('achd-pin').onclick = function () { pin(id, !on); };
    openOverlay('modal-ach');
  }
  function pin(id, on) {
    var ids = pinned().filter(function (x) { return x !== id; });
    if (on) { if (ids.length >= 3) { toast('You can pin 3. Unpin one first.'); return; } ids.push(id); }
    Cloud.rpc('bambowl_equip_badges', { ids: ids }).then(function (r) {
      A.equipped = r; persist(); redraw(); toast(on ? 'Pinned to your profile' : 'Unpinned');
      if (isOpen('modal-ach')) detail(id);
    }, function (e) { toast(e.message); });
  }
  function redraw() {
    if (isOpen('panel-achievements')) renderPanel();
    if (isOpen('panel-me') && window.Friends) Friends.redraw();
    if (window.Cosmetics) Cosmetics.redraw();
  }

  /* for the profile page (friends.js): your pinned badges and a way to see them all */
  function profileHtml() {
    if (!ready()) return '';
    var all = list(), have = earned(), pins = pinned().map(get).filter(Boolean);
    var slots = pins.map(function (a) { return '<button class="ach-tile" data-ach="' + a.id + '">' + medal(a) + '<b>' + escapeHtml(a.name) + '</b></button>'; });
    while (slots.length < 3) slots.push('<button class="ach-tile empty" data-achall>' + '<span class="ach-medal empty"><span>' + ic('plus') + '</span></span><b>Pin a badge</b></button>');
    return '<div class="section-row" style="margin-top:0;"><h2>Achievements</h2><button class="btn-text" id="me-ach-all">' + have.length + ' of ' + all.length + ' ›</button></div>' +
      '<div class="ach-grid">' + slots.join('') + '</div>' +
      '<button class="btn btn-outline" id="me-ach-see" style="margin-top:12px;">See all achievements</button>';
  }
  function wireProfile(host) {
    if (!host) return;
    host.querySelectorAll('[data-ach]').forEach(function (b) { b.onclick = function () { open(); setTimeout(function () { detail(b.getAttribute('data-ach')); }, 300); }; });
    host.querySelectorAll('[data-achall]').forEach(function (b) { b.onclick = open; });
    if ($('me-ach-all')) $('me-ach-all').onclick = open;
    if ($('me-ach-see')) $('me-ach-see').onclick = open;
  }

  /* ---------- when to ask ---------- */
  var lastSync = Cloud.info().lastSync;
  Cloud.onChange(function () {
    var i = Cloud.info();
    if (!i.signedIn) { if (A) { A = null; names = {}; persist(); } return; }
    if (i.lastSync && i.lastSync !== lastSync) { lastSync = i.lastSync; check(); }       // a sync finished: new recipes, plans …
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && signed()) check(); });

  return { start: function () { if (signed()) { check(true); loadNames(); } }, check: check, open: open, badge: badge, profileHtml: profileHtml,
           wireProfile: wireProfile, ready: ready, names: loadNames, earned: earned, pinned: pinned, pin: pin, medal: medal };
})();
