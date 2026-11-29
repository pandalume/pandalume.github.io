/* The Shop (1.6.7): spend Bambits (earned only, never bought with money) on frames, chat bubble styles, collectibles
   and the Streak Saver. Everything is decided on Bambowl's server (supabase/migrations/bambowl_shop.sql): what's on
   sale, prices, stock and limits; a purchase is one transaction there. This file shows the Shop, an item's sheet and
   the buying steps (confirm, then "Added to your Cosmetics"). The Bambits chip in the header opens it. */
var Shop = (function () {
  var CACHE = 'bambowl_shop', $ = function (id) { return document.getElementById(id); };
  var S = cached(), asking = null, sel = null, step = 'view', busy = false, err = '';
  var RANK = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', special: 'Special' };
  var SECTIONS = [['avatar_frame', 'Avatar frames'], ['bubble_frame', 'Chat bubbles'], ['collectible', 'Collectibles'], ['booster', 'Boosters']];
  var BOOSTER = { streak_saver: { emoji: 'streak-saver', plain: true, bg: ['#FFF4E0', '#FFB48A'] } };
  // what the server says, word for word, when a purchase can't happen
  var KNOWN = /Bambits|bought|already|level|restocking|ended|on sale|in the Shop|hold|Slow down|Sign in/i;
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(S)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function online() { return navigator.onLine !== false; }
  function n(x) { return Number(x || 0).toLocaleString(); }
  function items() { return (S && S.items) || []; }
  function get(id) { return items().filter(function (i) { return i.id === id; })[0] || null; }
  function balance() { return window.Bambits && Bambits.balance() != null && S ? Math.max(0, Bambits.balance()) : S ? S.balance : 0; }
  function coin() { return Bambits.coin(); }

  /* ---------- the server ---------- */
  function refresh() {
    if (!signed()) return Promise.resolve(null);
    if (asking) return asking;
    return (asking = Cloud.rpc('bambowl_shop').then(function (r) {
      if (!r || !Array.isArray(r.items)) return S;
      S = r; S.at = Date.now(); persist();
      if (window.Cosmetics) Cosmetics.learn(r.items.filter(function (i) { return i.kind === 'cosmetic'; }).map(function (i) { return i.item; }));
      if (isOpen('panel-shop')) render();
      if (isOpen('modal-shop') && sel) { sel = get(sel.id) || sel; sheet(); }
      return S;
    }, function () { return S; }).then(function (r) { asking = null; return r; }));
  }

  /* ---------- drawing ---------- */
  function pic(i, big) {
    var it = i.item;
    if (i.kind === 'booster') return Cosmetics.sticker({ look: BOOSTER[it.id] || BOOSTER.streak_saver }, big);
    return Cosmetics.preview({ id: it.id, type: it.type, look: it.look }, big ? (it.type === 'avatar_frame' ? 'big' : 'xl') : null);
  }
  function left(i) {                                          // "Ends in 2d 4h", "37 left"
    var out = [];
    if (i.stock_left != null) out.push(i.stock_left > 0 ? n(i.stock_left) + ' left' : 'Sold out');
    if (i.until) {
      var ms = Date.parse(i.until) - Date.now(), mins = Math.max(1, Math.ceil(ms / 6e4)), d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
      out.push(ms <= 0 ? 'Ended' : 'Ends in ' + (d ? d + 'd' + (h ? ' ' + h + 'h' : '') : h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + ' min'));
    }
    return out.join(' · ');
  }
  function changes(at) {                                      // "Changes in 2d 4h"
    var ms = Date.parse(at) - Date.now(); if (!(ms > 0)) return 'Changing now';
    var mins = Math.ceil(ms / 6e4), d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
    return 'Changes in ' + (d ? d + 'd' + (h ? ' ' + h + 'h' : '') : h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + ' min');
  }
  function have(i) { return i.kind === 'booster' ? i.have >= 2 : i.owned || (i.per_user_limit && i.bought >= i.per_user_limit); }
  function tile(i, wide) {
    var tags = (i.new && !have(i) ? '<i class="sh-tag new">New</i>' : '') + (i.limited ? '<i class="sh-tag lim">Limited</i>' : '') +
      (i.required_level && (S.level || 1) < i.required_level ? '<i class="sh-tag lvl">Level ' + i.required_level + '+</i>' : '');
    var price = have(i) ? '<span class="sh-owned">' + ic('check') + (i.kind === 'booster' ? 'You hold 2' : 'Owned') + '</span>'
      : '<span class="sh-price">' + coin() + '<b>' + n(i.price) + '</b></span>';
    return '<button class="ach-tile sh-tile' + (wide ? ' wide' : '') + (have(i) ? ' owned' : '') + (i.stock_left === 0 ? ' gone' : '') + '" data-sid="' + i.id + '">' +
      (tags ? '<span class="sh-tags">' + tags + '</span>' : '') + '<span class="wd-pic">' + pic(i, wide) + '</span>' +
      '<b>' + escapeHtml(i.item.name) + '</b>' + (i.kind === 'booster' ? '' : '<i class="wd-rar ' + i.item.rarity + '">' + RANK[i.item.rarity] + '</i>') +
      (left(i) ? '<i class="sh-left">' + left(i) + '</i>' : '') + price + '</button>';
  }
  function open(focus) {
    if (!signed()) return;
    render(); openPanel('panel-shop');
    refresh().then(function () { if (focus && get(focus)) show(focus); });
    if (window.Bambits) Bambits.refresh();
  }
  function render() {
    var host = $('shop-content'); if (!host) return;
    if (!S) { host.innerHTML = '<p class="fr-empty" style="text-align:center;margin-top:30px;">' + (online() ? 'Loading…' : 'You’re offline. The Shop shows once you connect.') + '</p>'; return; }
    if (!S.open) {
      host.innerHTML = '<div class="sh-closed"><span>' + bbi('🛒') + '</span><h3>The Shop is restocking</h3><p>Come back a little later. Your Bambits are safe.</p></div>'; return;
    }
    var feat = items().filter(function (i) { return i.featured; }), lim = items().filter(function (i) { return i.limited && !i.featured; });
    host.innerHTML =
      (online() ? '' : '<div class="sh-offline">' + ic('cloud') + 'You’re offline. Have a look; buying needs a connection.</div>') +
      '<div class="sh-bal">' + coin() + '<div><b id="sh-bal-n">' + n(balance()) + '</b><span>Bambits to spend</span></div>' +
        '<button class="btn btn-sm btn-outline" id="sh-history">' + ic('clock') + 'History</button></div>' +
      (feat.length ? '<div class="section-row"><h2>Featured</h2>' + (S.featured_until ? '<span class="fresh-when">' + changes(S.featured_until) + '</span>' : '') + '</div><div class="sh-feat hide-scrollbar">' + feat.map(function (i) { return tile(i, true); }).join('') + '</div>' : '') +
      (lim.length ? '<div class="section-row"><h2>Limited time</h2></div><div class="ach-grid sh-grid">' + lim.map(function (i) { return tile(i); }).join('') + '</div>' : '') +
      SECTIONS.map(function (s) {
        var l = items().filter(function (i) { return (i.kind === 'booster' ? 'booster' : i.item.type) === s[0] && !i.featured && !i.limited; });
        return l.length ? '<div class="section-row"><h2>' + s[1] + '</h2></div><div class="ach-grid sh-grid">' + l.map(function (i) { return tile(i); }).join('') + '</div>' : '';
      }).join('') +
      Info.note('panel-shop', 'Bambits come from the daily gift, quests, achievements, events and the season pass, never from money. Things you buy go to your Cosmetics.', 'The Shop');
    host.querySelectorAll('[data-sid]').forEach(function (b) { b.onclick = function () { show(b.getAttribute('data-sid')); }; });
    $('sh-history').onclick = function () { Bambits.open(); };
  }

  /* ---------- an item's sheet: look, buy, done ---------- */
  function show(id) { sel = get(id); if (!sel) return; step = 'view'; err = ''; sheet(); openOverlay('modal-shop', function () { sel = null; }); }
  function sheet() {
    var i = sel, it = i.item, host = $('shop-sheet'); if (!host) return;
    var bal = balance(), need = i.price - bal, lvl = S.level || 1, gone = i.stock_left === 0 || (i.until && Date.parse(i.until) <= Date.now());
    var head = '<button class="iconbtn gift-x" data-shop-close aria-label="Close">' + ic('x') + '</button>' +
      '<div class="sh-big">' + pic(i, true) + '</div><h3>' + escapeHtml(it.name) + '</h3>' +
      (i.kind === 'booster' ? '' : '<p class="ach-rar ' + it.rarity + '">' + RANK[it.rarity] + '</p>') + '<p>' + escapeHtml(it.description || '') + '</p>';
    if (step === 'done') {
      var wear = i.kind === 'cosmetic' && it.type !== 'collectible' && Cosmetics.worn(it.type) !== it.id;
      host.innerHTML = head + '<p class="sh-done">' + (i.kind === 'booster' ? 'Added. You hold ' + i.have + ' of 2.' : 'Added to your Cosmetics') + '</p>' +
        '<div class="ach-pop-btns sh-stack">' + (wear ? '<button class="btn btn-primary" id="sh-wear">Wear it</button>' : '') +
        '<button class="btn btn-outline" data-shop-close>Keep shopping</button></div>';
      if ($('sh-wear')) $('sh-wear').onclick = function () { Cosmetics.wear(it.type, it.id).then(function (r) { if (r) goBack(); }); };
    } else if (step === 'confirm') {
      host.innerHTML = head + '<div class="sh-confirm"><p>Buy <b>' + escapeHtml(it.name) + '</b> for</p><span class="sh-price big">' + coin() + '<b>' + n(i.price) + '</b></span>' +
        '<p class="sh-after">You’ll have ' + n(bal - i.price) + ' Bambits left.</p></div>' +
        (err ? '<p class="sh-err">' + escapeHtml(err) + '</p>' : '') +
        '<div class="ach-pop-btns"><button class="btn btn-outline" id="sh-cancel">Cancel</button>' +
        '<button class="btn btn-primary" id="sh-yes"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Buying…' : err ? 'Try again' : 'Buy') + '</button></div>';
      $('sh-cancel').onclick = function () { if (busy) return; step = 'view'; err = ''; sheet(); };
      $('sh-yes').onclick = buy;
    } else {
      var why = have(i) ? (i.kind === 'booster' ? 'You hold 2, the most you can' : 'You have this') : gone ? (i.stock_left === 0 ? 'Sold out' : 'This has ended')
        : i.required_level && lvl < i.required_level ? 'Reach level ' + i.required_level + ' to buy this'
        : !online() ? 'Connect to buy' : need > 0 ? 'Need ' + n(need) + ' more Bambits' : '';
      var wearIt = i.kind === 'cosmetic' && i.owned && it.type !== 'collectible' && Cosmetics.worn(it.type) !== it.id;
      host.innerHTML = head +
        (left(i) || i.required_level || i.kind === 'booster' ? '<p class="sh-facts">' + [left(i), i.required_level ? 'Level ' + i.required_level + '+' : '',
          i.kind === 'booster' ? 'You hold ' + (i.have || 0) + ' of 2' : ''].filter(Boolean).join(' · ') + '</p>' : '') +
        (have(i) ? '' : '<span class="sh-price big">' + coin() + '<b>' + n(i.price) + '</b></span>') +
        (why ? '<p class="sh-why">' + why + '</p>' : '') +
        (have(i) ? (wearIt ? '<button class="btn btn-primary" id="sh-wear">Wear it</button>' : '') + '<button class="btn btn-outline" data-shop-close>Close</button>'
                 : '<button class="btn btn-primary" id="sh-buy"' + (why ? ' disabled' : '') + '>Buy</button>' +
                   (need > 0 && !gone ? '<button class="btn-text sh-earn" id="sh-earn">How to get Bambits</button>' : ''));
      if ($('sh-buy')) $('sh-buy').onclick = function () { step = 'confirm'; err = ''; sheet(); };
      if ($('sh-wear')) $('sh-wear').onclick = function () { Cosmetics.wear(it.type, it.id).then(function (r) { if (r) goBack(); }); };
      if ($('sh-earn')) $('sh-earn').onclick = function () { goBack(); Bambits.open(); };
    }
    host.querySelectorAll('[data-shop-close]').forEach(function (b) { b.onclick = function () { goBack(); }; });
  }
  // one request at a time; the server checks everything again. After any answer, the Shop and balance come from the server.
  function buy() {
    if (busy || !sel) return;
    if (!online()) { err = 'You’re offline. Connect to buy.'; sheet(); return; }
    busy = true; err = ''; sheet();
    var id = sel.id, before = have(sel);
    Cloud.rpc('bambowl_buy', { item: id }).then(function (r) {
      busy = false;
      return Promise.all([refresh(), window.Bambits ? Bambits.refresh(true) : null, window.Cosmetics ? Cosmetics.refresh(true) : null]).then(function () {
        sel = get(id) || sel; if (r && r.have != null) sel.have = r.have;
        step = 'done'; if (isOpen('modal-shop')) { sheet(); celebrate(); }
        Fx.buzz([10, 40, 16]); Fx.play('success');
      });
    }, function (e) {
      busy = false;
      var msg = e && e.message || '';
      return refresh().then(function () {
        var now = get(id);
        if (now && have(now) && !before) { sel = now; step = 'done'; sheet(); if (window.Bambits) Bambits.refresh(true); return; }   // it went through after all
        sel = now || sel;
        err = KNOWN.test(msg) ? msg : 'Network error. You weren’t charged.';
        if (window.Bambits) Bambits.refresh(true);
        if (/ended|on sale|in the Shop|restocking/i.test(msg)) { step = 'view'; toast(msg); }
        if (isOpen('modal-shop')) sheet();
      });
    });
  }
  function celebrate() {
    var host = $('shop-sheet'); if (!host || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var colors = ['#0E9670', '#2FBF73', '#7FEBC0', '#E3A51E', '#F08A1C', '#19BFE0'];   // Bambowl's own: bamboo greens, gold, persimmon, a little aqua
    for (var k = 0; k < 18; k++) {
      var c = document.createElement('i'); c.className = 'ach-confetti';
      c.style.left = (8 + Math.random() * 84) + '%'; c.style.background = colors[k % colors.length];
      c.style.setProperty('--r', Math.round(Math.random() * 720 - 360) + 'deg'); c.style.setProperty('--x', Math.round(Math.random() * 60 - 30) + 'px');
      host.appendChild(c); setTimeout(function (el) { el.remove(); }.bind(null, c), 2000);
    }
  }
  function redraw() {
    if (isOpen('panel-shop')) render();
    if (isOpen('modal-shop') && sel && step === 'view') sheet();
  }
  Cloud.onChange(function () { if (!signed() && S) { S = null; persist(); } });
  window.addEventListener('online', redraw); window.addEventListener('offline', redraw);

  return { open: open, refresh: refresh, redraw: redraw, name: function (id) { var i = get(id); return i ? i.item.name : null; } };
})();
