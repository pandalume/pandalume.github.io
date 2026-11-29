/* Owner tools (1.6.7): only for Bambowl's owner accounts (Account › Owner tools). A few numbers (Bambits in and out,
   gifts, quests, purchases; counts only), sending mail (a message, and Bambits or an item to claim) to someone picked
   from a list or to everyone, making redeem codes (each person can use one once; the limit is for everyone together;
   a message goes to their Mail) and events (with ideas to start from, and an announcement in Mail), and switching codes,
   events and seasons on or off. Items are picked from a list with their pictures. The server checks it's the owner
   for every call (bambowl_admin_* in supabase/migrations/bambowl_events.sql, bambowl_season.sql, bambowl_mail.sql);
   the app only hides the row from everyone else. */
var Admin = (function () {
  var $ = function (id) { return document.getElementById(id); }, D = null, busy = false, ITEMS = null;
  var pick = { to: null, mitem: null, citem: null, eitem: null };          // what's been chosen in the pickers
  var RULES = [['cooked', 'Recipes cooked'], ['added', 'Recipes added'], ['rated', 'Dishes rated'], ['shared', 'Recipes shared'],
               ['messages', 'Messages sent'], ['planned', 'Meals planned'], ['plan_days', 'Days planned this week'], ['cookbooked', 'Cookbooks changed']];
  var TYPE = { avatar_frame: 'Frame', bubble_frame: 'Chat bubble', collectible: 'Collectible' };
  var RANK = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', special: 'Special' };
  // the event assistant: ideas to start from (all of it can be changed before making it)
  var IDEAS = [
    { name: 'Cook-along week', icon: '🍲', rule: 'cooked', goal: 5, days: 7, bambits: 60, desc: 'Cook 5 recipes this week' },
    { name: 'Weekend baker', icon: '🧁', rule: 'cooked', goal: 2, days: 3, bambits: 30, desc: 'Cook 2 recipes over the weekend' },
    { name: 'Recipe hunt', icon: '📖', rule: 'added', goal: 5, days: 7, bambits: 40, desc: 'Add 5 new recipes this week' },
    { name: 'Plan-ahead panda', icon: '🗓️', rule: 'plan_days', goal: 5, days: 7, bambits: 50, desc: 'Plan meals on 5 days this week' },
    { name: 'Share the love', icon: '💌', rule: 'shared', goal: 3, days: 7, bambits: 40, desc: 'Share 3 recipes with friends' },
    { name: 'Taste testers', icon: '⭐', rule: 'rated', goal: 3, days: 7, bambits: 30, desc: 'Rate 3 dishes you cooked' },
    { name: 'Cookbook tidy-up', icon: '📚', rule: 'cookbooked', goal: 3, days: 7, bambits: 30, desc: 'Sort recipes into 3 cookbooks' },
    { name: 'Kitchen chatter', icon: '💬', rule: 'messages', goal: 15, days: 7, bambits: 25, desc: 'Send 15 messages to friends' }];
  var MONTHLY = [   // one idea for each month, shown first
    { name: 'New year, new recipes', icon: '🎆', rule: 'added', goal: 6, days: 10, bambits: 60, desc: 'Add 6 new recipes to start the year' },
    { name: 'Dumpling days', icon: '🥟', rule: 'cooked', goal: 3, days: 10, bambits: 60, desc: 'Cook 3 recipes for the new year feast' },
    { name: 'Spring greens', icon: '🥗', rule: 'cooked', goal: 4, days: 7, bambits: 50, desc: 'Cook 4 fresh recipes this week' },
    { name: 'Picnic planner', icon: '🧺', rule: 'plan_days', goal: 5, days: 7, bambits: 50, desc: 'Plan 5 days of meals this week' },
    { name: 'Mother’s Day menu', icon: '💐', rule: 'shared', goal: 2, days: 7, bambits: 40, desc: 'Share 2 recipes with someone you love' },
    { name: 'Summer noodles', icon: '🍜', rule: 'cooked', goal: 4, days: 7, bambits: 50, desc: 'Cook 4 recipes this week' },
    { name: 'Midyear meal prep', icon: '🍱', rule: 'planned', goal: 7, days: 7, bambits: 50, desc: 'Plan 7 meals this week' },
    { name: 'Merdeka feast', icon: '🎉', rule: 'cooked', goal: 3, days: 7, bambits: 50, desc: 'Cook 3 recipes to celebrate' },
    { name: 'Mooncake month', icon: '🥮', rule: 'cooked', goal: 3, days: 10, bambits: 60, desc: 'Cook 3 recipes for the mid-autumn festival' },
    { name: 'Cosy soups', icon: '🍲', rule: 'cooked', goal: 3, days: 7, bambits: 40, desc: 'Cook 3 warming recipes this week' },
    { name: 'Harvest cook-off', icon: '🍂', rule: 'cooked', goal: 5, days: 10, bambits: 70, desc: 'Cook 5 recipes before the harvest moon' },
    { name: 'Festive feast', icon: '🎄', rule: 'cooked', goal: 4, days: 10, bambits: 70, desc: 'Cook 4 recipes for the holidays' }];
  function n(x) { return Number(x || 0).toLocaleString(); }
  function owner() { return !!(Cloud.info().signedIn && Cloud.info().owner); }
  function day(iso) { return new Date(iso + 'T00:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' }); }
  function when(iso) { return iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '—'; }
  function item(id) { return (ITEMS || []).filter(function (i) { return i.id === id; })[0] || null; }
  function icon(i, cls) { return '<span class="ad-ic' + (cls ? ' ' + cls : '') + '">' + (i && window.Cosmetics ? Cosmetics.preview(i) : '<span class="ad-none">' + ic('x') + '</span>') + '</span>'; }
  function load() {
    var a = Cloud.rpc('bambowl_admin_stats').then(function (r) { D = r; }),
        b = ITEMS ? null : Cloud.rpc('bambowl_admin_items').then(function (r) { ITEMS = r || []; if (window.Cosmetics) Cosmetics.learn(ITEMS); }, function () { ITEMS = []; });
    return Promise.all([a, b]).then(render, function (e) { $('admin-content').innerHTML = '<p class="fr-empty">' + escapeHtml(e.message || 'Couldn’t load.') + '</p>'; });
  }
  function open() { if (!owner()) return; D = null; render(); openPanel('panel-admin'); load(); }

  /* ---------- the page ---------- */
  function pickBtn(id, it, empty) {
    return '<button class="ad-pick" id="' + id + '">' + icon(it) + '<span class="txt"><b>' + (it ? escapeHtml(it.name) : empty) + '</b>' +
      (it ? '<i>' + TYPE[it.type] + ' · ' + RANK[it.rarity] + '</i>' : '<i>Tap to choose</i>') + '</span>' + ic('chevR') + '</button>';
  }
  function toBtn() {
    var t = pick.to;
    return '<button class="ad-pick" id="ad-to">' + (t === '*' ? '<span class="ad-ic ad-all">' + ic('users') + '</span><span class="txt"><b>Everyone</b><i>Every Bambowl account</i></span>'
      : t ? '<span class="ad-ic">' + Friends.avatarHtml(t, 'mid') + '</span><span class="txt"><b>' + escapeHtml(t.name || 'No name') + '</b><i>' + escapeHtml(t.bambowl_id) + '</i></span>'
      : '<span class="ad-ic ad-all">' + ic('user') + '</span><span class="txt"><b>Choose someone</b><i>Search by name or Bambowl ID</i></span>') + ic('chevR') + '</button>';
  }
  function render() {
    var host = $('admin-content'); if (!host) return;
    if (!D || !ITEMS) { host.innerHTML = '<p class="fr-empty" style="text-align:center;margin-top:30px;">Loading…</p>'; return; }
    var idea = MONTHLY[new Date().getMonth()];
    host.innerHTML =
      '<div class="ad-cards"><div><b>' + n(D.wallets) + '</b><span>Wallets</span></div><div><b>' + n(D.in_circulation) + '</b><span>Bambits held</span></div>' +
        '<div class="' + (D.books_balance ? 'good' : 'bad') + '"><b>' + (D.books_balance ? 'Balanced' : 'Check!') + '</b><span>Ledger</span></div></div>' +
      '<div class="section-row"><h2>Last 14 days</h2></div>' +
      '<div class="ad-table"><div class="ad-tr ad-th"><span>Day</span><span>In</span><span>Out</span><span>Gifts</span><span>Quests</span><span>Bought</span></div>' +
        D.days.map(function (d) { return '<div class="ad-tr"><span>' + day(d.day) + '</span><span>' + n(d.earned) + '</span><span>' + n(d.spent) + '</span><span>' + n(d.gifts) + '</span><span>' + n(d.quests) + '</span><span>' + n(d.purchases) + '</span></div>'; }).join('') + '</div>' +
      (D.best_sellers.length ? '<div class="section-row"><h2>Best sellers</h2></div><div class="ad-list">' + D.best_sellers.map(function (b) {
        var it = item(b.item); return '<div class="ad-li">' + icon(it, 'sm') + '<span>' + escapeHtml(it ? it.name : b.item) + '</span><b>' + n(b.sold) + '</b></div>'; }).join('') + '</div>' : '') +
      // mail: to someone (picked from a list) or everyone, with a message and something to claim
      '<div class="section-row"><h2>Send mail</h2><span class="fresh-when">Arrives in their Mail</span></div>' +
      '<div class="ad-form">' + toBtn() +
        '<input id="ad-mtitle" maxlength="80" placeholder="Title">' +
        '<textarea id="ad-mbody" maxlength="600" rows="3" placeholder="Message (they see it in Mail)"></textarea>' +
        '<div class="ad-two"><input id="ad-mamt" type="number" min="0" placeholder="Bambits to claim">' + pickBtn('ad-mitem', item(pick.mitem), 'No item') + '</div>' +
        '<button class="btn btn-primary" id="ad-send">Send</button></div>' +
      // codes
      '<div class="section-row"><h2>Redeem codes</h2></div>' +
      '<div class="ad-form"><div class="ad-two"><input id="ad-ccode" placeholder="CODE" autocapitalize="characters" autocomplete="off"><input id="ad-camt" type="number" min="0" placeholder="Bambits"></div>' +
        pickBtn('ad-citem', item(pick.citem), 'No item') +
        '<div class="ad-two"><label class="ad-lbl">Uses in total<input id="ad-cuses" type="number" min="1" placeholder="No limit"></label>' +
          '<label class="ad-lbl">Days valid<input id="ad-cdays" type="number" min="1" placeholder="No end"></label></div>' +
        '<textarea id="ad-cmsg" maxlength="300" rows="2" placeholder="Message for players (in their Mail with the reward)"></textarea>' +
        '<input id="ad-cnote" maxlength="60" placeholder="Note for you: who it’s for">' +
        '<p class="ad-help">Each person can use a code once. "Uses in total" counts everyone together.</p>' +
        '<button class="btn btn-primary" id="ad-code">Make code</button></div>' +
      codesHtml() +
      // events, with the assistant
      '<div class="section-row"><h2>Events</h2></div>' +
      '<div class="ad-form"><div class="ad-assist"><span class="ad-assist-l">' + ic('sparkle') + 'Start from an idea</span>' +
          '<div class="chiprow hide-scrollbar" id="ad-ideas"><button class="chip ad-idea month" data-idea="m">' + bbi(idea.icon) + ' ' + escapeHtml(idea.name) + '</button>' +
          IDEAS.map(function (x, k) { return '<button class="chip ad-idea" data-idea="' + k + '">' + bbi(x.icon) + ' ' + escapeHtml(x.name) + '</button>'; }).join('') +
          '<button class="chip ad-idea" data-idea="r">' + bbi('🎲') + ' Surprise me</button></div></div>' +
        '<div class="ad-two"><input id="ad-ename" maxlength="40" placeholder="Name"><input id="ad-eicon" maxlength="4" placeholder="Emoji" value="🎉"></div>' +
        '<input id="ad-edesc" maxlength="120" placeholder="What to do (shown to everyone)">' +
        '<div class="ad-two"><select id="ad-erule">' + RULES.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') + '</select>' +
          '<input id="ad-egoal" type="number" min="1" placeholder="Goal"></div>' +
        '<div class="ad-two"><input id="ad-edays" type="number" min="1" max="60" placeholder="Days it runs"><input id="ad-estart" type="number" min="0" placeholder="Starts in (days)"></div>' +
        '<div class="ad-two"><input id="ad-eamt" type="number" min="0" placeholder="Bambits">' + pickBtn('ad-eitem', item(pick.eitem), 'No item') + '</div>' +
        '<label class="ad-check"><input type="checkbox" id="ad-eann" checked> Tell everyone in Mail</label>' +
        '<button class="btn btn-primary" id="ad-event">Make event</button></div>' +
      '<div class="ad-list">' + (D.events.length ? D.events.map(function (e) {
        return '<div class="ad-li"><span><b>' + escapeHtml(e.name) + '</b><i>' + when(e.starts_at) + ' to ' + when(e.ends_at) + ' · ' + n(e.claims) + ' claimed</i></span>' +
          '<button class="switch' + (e.active ? ' on' : '') + '" data-tog="event" data-ref="' + escapeHtml(e.id) + '" aria-label="On"></button></div>';
      }).join('') : '<p class="fr-empty">No events yet.</p>') + '</div>' +
      (D.seasons ? '<div class="section-row"><h2>Season pass</h2></div>' +
      '<div class="ad-list">' + (D.seasons.length ? D.seasons.map(function (x) {
        if (x.waiting) return '<div class="ad-li"><span><b>' + escapeHtml(x.name) + '</b><i>Waiting to start · ' + n(x.tiers) + ' tiers · runs 6 weeks once started</i></span>' +
          '<button class="btn btn-sm btn-accent ad-start" data-start="' + escapeHtml(x.id) + '" data-name="' + escapeHtml(x.name) + '">Start</button></div>';
        return '<div class="ad-li"><span><b>' + escapeHtml(x.name) + '</b><i>' + when(x.starts_at) + ' to ' + when(x.ends_at) + ' · ' + n(x.tiers) + ' tiers · ' +
          n(x.players) + (x.players === 1 ? ' player' : ' players') + ' claimed ' + n(x.claims) + '</i></span>' +
          '<button class="switch' + (x.active ? ' on' : '') + '" data-tog="season" data-ref="' + escapeHtml(x.id) + '" aria-label="On"></button></div>';
      }).join('') : '<p class="fr-empty">No seasons yet.</p>') + '</div>' +
      '<p class="fr-note">New seasons and their tiers go in through the table editor (bambowl_seasons with started = false, bambowl_season_tiers); start them here.</p>' : '') +
      '<p class="fr-note">Only owner accounts see this page, and the server checks it for every change. Numbers are counts only, never anyone’s own activity. People are found by name or Bambowl ID, never by email.</p>';
    wire();
  }
  /* the codes: working ones first; ended ones (expired, used up or switched off) folded away below them */
  function codeState(c) {
    if (c.expires_at && Date.parse(c.expires_at) < Date.now()) return ['Expired', 'end'];
    if (c.max_uses && c.uses >= c.max_uses) return ['Used up', 'end'];
    return c.active ? ['Live', 'live'] : ['Off', 'off'];
  }
  function codeRow(c) {
    var it = item(c.item), st = codeState(c);
    return '<div class="ad-li' + (st[1] === 'live' ? '' : ' dim') + '">' + icon(it, 'sm') + '<span><span><b>' + escapeHtml(c.code) + '</b> · ' + [c.bambits ? n(c.bambits) + ' Bambits' : '', it ? escapeHtml(it.name) : ''].filter(Boolean).join(' + ') +
        ' <em class="ad-st ' + st[1] + '">' + st[0] + '</em></span>' +
      '<i>' + n(c.uses) + (c.max_uses ? ' of ' + n(c.max_uses) : '') + ' used · ' + (c.expires_at ? (st[0] === 'Expired' ? 'ended ' : 'ends ') + when(c.expires_at) : 'no end') + (c.note ? ' · ' + escapeHtml(c.note) : '') + '</i></span>' +
      (st[1] === 'end' ? '' : '<button class="switch' + (c.active ? ' on' : '') + '" data-tog="code" data-ref="' + escapeHtml(c.code) + '" aria-label="' + (c.active ? 'On: people can redeem it. Tap to switch off' : 'Off: nobody can redeem it. Tap to switch on') + '"></button>') +
      '<button class="iconbtn ad-more" data-cmore="' + escapeHtml(c.code) + '" aria-label="More for ' + escapeHtml(c.code) + '">' + ic('more') + '</button></div>';
  }
  function codesHtml() {
    if (!D.codes.length) return '<div class="ad-list"><p class="fr-empty">No codes yet.</p></div>';
    var live = D.codes.filter(function (c) { return codeState(c)[1] !== 'end'; }), ended = D.codes.filter(function (c) { return codeState(c)[1] === 'end'; });
    return '<p class="ad-help">The switch turns a code on or off: while it’s off nobody can redeem it, and you can switch it back on. ⋯ deletes a code for good.</p>' +
      '<div class="ad-list" id="ad-codes">' + (live.length ? live.slice(0, showAllLive ? live.length : 6).map(codeRow).join('') : '<p class="fr-empty">No codes working right now.</p>') +
      (live.length > 6 && !showAllLive ? '<button class="btn btn-ghost btn-sm" id="ad-live-more">Show ' + (live.length - 6) + ' more</button>' : '') + '</div>' +
      (ended.length ? '<details class="ad-ended"' + (openEnded ? ' open' : '') + '><summary>Ended codes (' + ended.length + ')</summary><div class="ad-list">' + ended.map(codeRow).join('') + '</div></details>' : '');
  }
  var showAllLive = false, openEnded = false;
  function val(id) { var e = $(id); return e ? e.value.trim() : ''; }
  function num(id) { var v = val(id); return v === '' ? null : Math.max(0, parseInt(v, 10) || 0); }
  function act(fn, args, done) {
    if (busy) return; busy = true;
    Cloud.rpc(fn, args).then(function (r) { toast(done(r)); return load(); }, function (e) {
      // no answer in time (a weak connection): it may still have gone through, so look again before trying once more
      if (/timeout|IOException|Socket/i.test(e.message || '')) { toast('Bambowl didn’t answer in time. Checking…'); return load(); }
      toast(e.message || 'Didn’t work');
    })
      .then(function () { busy = false; });
  }
  function fill(x) {
    $('ad-ename').value = x.name; $('ad-eicon').value = x.icon; $('ad-edesc').value = x.desc; $('ad-erule').value = x.rule;
    $('ad-egoal').value = x.goal; $('ad-edays').value = x.days; $('ad-eamt').value = x.bambits; $('ad-estart').value = '';
  }
  function wire() {
    $('ad-to').onclick = function () {
      var keep = snapshot();
      pickUser(function (u) {
        pick.to = u; render(); restore(keep);
        var t = $('ad-mtitle');                                   // a gift to one person gets a title ready; everyone gets your own
        if (u === '*' && t.value === 'A gift from Bambowl') t.value = ''; else if (u !== '*' && !t.value) t.value = 'A gift from Bambowl';
      });
    };
    ['mitem', 'citem', 'eitem'].forEach(function (k) {
      $('ad-' + k).onclick = function () {
        var keep = snapshot();
        pickItem(pick[k], function (id) { pick[k] = id; render(); restore(keep); });
      };
    });
    $('ad-send').onclick = function () {
      var to = pick.to, title = val('ad-mtitle'), amt = num('ad-mamt') || 0, it = item(pick.mitem);
      if (!to) { toast('Choose who it’s for'); return; }
      if (!title) { toast('Give it a title'); return; }
      var what = [amt ? n(amt) + ' Bambits' : '', it ? it.name : ''].filter(Boolean).join(' and ');
      confirmDialog(to === '*' ? 'Send to everyone?' : 'Send to ' + (to.name || to.bambowl_id) + '?',
        '“' + title + '”' + (what ? ' with ' + what + ' to claim' : '') + '. It arrives in ' + (to === '*' ? 'everyone’s' : 'their') + ' Mail.', 'Send', function () {
        act('bambowl_admin_mail', { to_id: to === '*' ? '*' : to.bambowl_id, title: title, body: val('ad-mbody'), bambits: amt, item: pick.mitem, kind: to === '*' ? 'news' : 'gift' },
            function (r) { pick.mitem = null; return r.sent === 1 ? 'Sent' : 'Sent to ' + n(r.sent) + ' people'; });
      });
    };
    $('ad-code').onclick = function () {
      act('bambowl_admin_code', { code: val('ad-ccode'), bambits: num('ad-camt') || 0, item: pick.citem, max_uses: num('ad-cuses'), days: num('ad-cdays'), note: val('ad-cnote'), message: val('ad-cmsg') },
          function (r) { pick.citem = null; return 'Code ' + r.code + ' made'; });
    };
    $('admin-content').querySelectorAll('[data-idea]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-idea');
        fill(k === 'm' ? MONTHLY[new Date().getMonth()] : k === 'r' ? IDEAS.concat(MONTHLY)[Math.floor(Math.random() * (IDEAS.length + MONTHLY.length))] : IDEAS[+k]);
        $('admin-content').querySelectorAll('.ad-idea').forEach(function (x) { x.classList.toggle('active', x === b); });
      };
    });
    $('ad-event').onclick = function () {
      var name = val('ad-ename');
      act('bambowl_admin_event', { id: name, name: name, rule: val('ad-erule'), goal: num('ad-egoal') || 0, days: num('ad-edays') || 0, bambits: num('ad-eamt') || 0,
                                   item: pick.eitem, icon: val('ad-eicon'), description: val('ad-edesc'), starts_in_days: num('ad-estart') || 0, announce: $('ad-eann').checked },
          function () { pick.eitem = null; if (window.Events) Events.refresh(true); if (window.Mail) Mail.refresh(true); return 'Event made'; });
    };
    $('admin-content').querySelectorAll('[data-start]').forEach(function (b) {
      b.onclick = function () {
        var end = new Date(Date.now() + 42 * 864e5).toLocaleDateString([], { day: 'numeric', month: 'short' });
        confirmDialog('Start ' + b.getAttribute('data-name') + ' now?', 'It runs 6 weeks, to ' + end + '. Everyone signed in on Bambowl 1.6.7 sees the pass, and its items appear in Cosmetics.', 'Start', function () {
          act('bambowl_admin_start_season', { ref: b.getAttribute('data-start'), weeks: 6 }, function () { if (window.Season) Season.refresh(true); return 'Season started'; });
        });
      };
    });
    if ($('ad-live-more')) $('ad-live-more').onclick = function () { var keep = snapshot(); showAllLive = true; render(); restore(keep); };
    var ed = $('admin-content').querySelector('.ad-ended'); if (ed) ed.addEventListener('toggle', function () { openEnded = ed.open; });
    $('admin-content').querySelectorAll('[data-cmore]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-cmore');
        openContextMenu(b, [{ label: 'Delete code', icon: 'trash', danger: true, onClick: function () {
          confirmDialog('Delete ' + code + ' for good?', 'Nobody can redeem it any more, and its record of who used it goes too. Rewards already given stay given.', 'Delete', function () {
            act('bambowl_admin_code_delete', { ref: code }, function () { return 'Code ' + code + ' deleted'; });
          });
        } }]);
      };
    });
    $('admin-content').querySelectorAll('[data-tog]').forEach(function (b) {
      b.onclick = function () {
        var on = !b.classList.contains('on');
        act('bambowl_admin_toggle', { kind: b.getAttribute('data-tog'), ref: b.getAttribute('data-ref'), on_off: on }, function () { if (window.Events) Events.refresh(true); if (window.Season) Season.refresh(true); return on ? 'Switched on' : 'Switched off'; });
      };
    });
  }
  // what's typed in the forms, kept while a picker redraws the page
  function snapshot() { var v = {}; $('admin-content').querySelectorAll('input,textarea,select').forEach(function (e) { if (e.id) v[e.id] = e.type === 'checkbox' ? e.checked : e.value; }); return v; }
  function restore(v) { Object.keys(v).forEach(function (id) { var e = $(id); if (e) { if (e.type === 'checkbox') e.checked = v[id]; else e.value = v[id]; } }); }

  /* ---------- the pickers: a Bambowl sheet that scrolls, with pictures ---------- */
  function sheet(title, html, onSearch) {
    $('pick-sheet').innerHTML = '<div class="pk-head"><h3>' + title + '</h3><button class="iconbtn" data-pk-close aria-label="Close">' + ic('x') + '</button></div>' +
      (onSearch ? '<div class="searchbar pk-search">' + ic('search') + '<input type="text" id="pk-q" placeholder="Search" autocomplete="off"></div>' : '') +
      '<div class="pk-list hide-scrollbar" id="pk-list">' + html + '</div>';
    $('pick-sheet').querySelector('[data-pk-close]').onclick = function () { goBack(); };
    if (onSearch) { var t = null; $('pk-q').oninput = function () { clearTimeout(t); t = setTimeout(function () { onSearch($('pk-q').value.trim()); }, 250); }; }
    openOverlay('modal-pick');
  }
  function pickItem(current, done) {
    var tabs = [['', 'All'], ['avatar_frame', 'Frames'], ['bubble_frame', 'Bubbles'], ['collectible', 'Collectibles']], tab = '';
    function rows(q) {
      var l = ITEMS.filter(function (i) { return (!tab || i.type === tab) && (!q || i.name.toLowerCase().indexOf(q.toLowerCase()) >= 0); });
      return '<div class="chiprow pk-tabs">' + tabs.map(function (t) { return '<button class="chip' + (t[0] === tab ? ' active' : '') + '" data-pk-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<button class="pk-row' + (!current ? ' on' : '') + '" data-pk=""><span class="ad-ic"><span class="ad-none">' + ic('x') + '</span></span><span class="txt"><b>No item</b><i>Bambits only</i></span></button>' +
        l.map(function (i) {
          return '<button class="pk-row' + (i.id === current ? ' on' : '') + '" data-pk="' + i.id + '">' + icon(i) + '<span class="txt"><b>' + escapeHtml(i.name) + '</b><i>' + TYPE[i.type] + ' · ' +
            '<span class="pk-rar ' + i.rarity + '">' + RANK[i.rarity] + '</span>' + (i.active === false ? ' · hidden for now' : '') + '</i></span></button>';
        }).join('') + (l.length ? '' : '<p class="fr-empty">Nothing matches.</p>');
    }
    function draw(q) {
      $('pk-list').innerHTML = rows(q || '');
      $('pk-list').querySelectorAll('[data-pk-tab]').forEach(function (b) { b.onclick = function () { tab = b.getAttribute('data-pk-tab'); draw($('pk-q').value.trim()); }; });
      $('pk-list').querySelectorAll('[data-pk]').forEach(function (b) { b.onclick = function () { goBack(); done(b.getAttribute('data-pk') || null); }; });
    }
    sheet('Choose an item', '', draw); draw('');
  }
  function pickUser(done) {
    var seq = 0, got = [];
    function draw() {
      $('pk-list').innerHTML = '<button class="pk-row" data-pu="*"><span class="ad-ic ad-all">' + ic('users') + '</span><span class="txt"><b>Everyone</b><i>Every Bambowl account</i></span></button>' +
        (got === null ? '<p class="fr-empty">Looking…</p>' : got.length ? got.map(function (u, k) {
          return '<button class="pk-row" data-pu="' + k + '"><span class="ad-ic">' + Friends.avatarHtml(u, 'mid') + '</span><span class="txt"><b>' + escapeHtml(u.name || 'No name') + '</b><i>' +
            escapeHtml(u.bambowl_id) + ' · Level ' + (u.level || 1) + ' · ' + n(u.recipes) + ' recipes</i></span></button>';
        }).join('') : '<p class="fr-empty">No one found.</p>');
      $('pk-list').querySelectorAll('[data-pu]').forEach(function (b) {
        b.onclick = function () { var k = b.getAttribute('data-pu'); goBack(); done(k === '*' ? '*' : got[+k]); };
      });
    }
    function search(q) {
      var my = ++seq; got = null; draw();
      Cloud.rpc('bambowl_admin_users', { q: q }).then(function (r) { if (my !== seq) return; got = r || []; draw(); }, function (e) { if (my !== seq) return; got = []; draw(); toast(e.message || 'Couldn’t search'); });
    }
    sheet('Send to', '', search); search('');
  }
  return { open: open, owner: owner };
})();
