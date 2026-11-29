/* Mail (1.6.7): Bambowl's own mailbox, game-style, behind the envelope in the Recipes header. Two tabs:
   Mail - messages from Bambowl (a gift from the owner, the reward for a redeem code, an event, news); what's attached
          (Bambits, an item) is claimed here with a tap, once (supabase/migrations/bambowl_mail.sql).
   Activity - friend requests, group invites, unread chats and new reactions or comments on your posts, each opening
          where it's answered (the Friends tab, its chats and the Activity list stay as they are; this is a shortcut).
   The envelope has a dot while there's unread mail or something to claim. New mail arrives at once (realtime, through
   friends.js's connection) and is also asked for when the app starts or comes back on screen. Signed out: hidden. */
var Mail = (function () {
  var CACHE = 'bambowl_mail', $ = function (id) { return document.getElementById(id); };
  var M = cached(), asking = null, lastAsk = 0, busy = false, tab = 'mail', sel = null;
  var KIND = { gift: [bbi('🎁'), 'Gift'], code: [bbi('🎟'), 'Redeem code'], event: [bbi('🎉'), 'Event'], news: [bbi('📰'), 'News'] };
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(M)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function n(x) { return Number(x || 0).toLocaleString(); }
  function items() { return (M && M.items) || []; }
  function get(id) { return items().filter(function (m) { return m.id === id; })[0] || null; }
  function waiting() { return M ? (M.unread || 0) + (M.unclaimed || 0) : 0; }
  function activity() {
    var f = window.Friends && Friends.activity ? Friends.activity() : { requests: [], unread: [] }, g = window.Groups && Groups.activity ? Groups.activity() : { invites: [], unread: [] };
    var posts = window.Feed ? Feed.unread() : 0;      // new reactions and comments on your posts (one row, to the Activity list)
    return { requests: f.requests, chats: f.unread, invites: g.invites, groups: g.unread, posts: posts, count: f.requests.length + f.unread.length + g.invites.length + g.unread.length + (posts ? 1 : 0) };
  }
  function when(iso) {
    var d = new Date(iso), now = new Date(), mins = Math.round((now - d) / 6e4);
    if (mins < 1) return 'Just now'; if (mins < 60) return mins + ' min ago';
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  /* ---------- the server ---------- */
  function refresh(force) {
    if (!signed()) { if (M) { M = null; persist(); } paint(); return Promise.resolve(null); }
    if (asking) return asking;
    if (!force && Date.now() - lastAsk < 20000) return Promise.resolve(M);
    lastAsk = Date.now();
    return (asking = Cloud.rpc('bambowl_mail').then(function (r) {
      if (r && Array.isArray(r.items)) { take(r); }
      return M;
    }, function () { return M; }).then(function (r) { asking = null; paint(); return r; }));
  }
  function take(r) { M = r; M.at = Date.now(); persist(); if (window.Cosmetics) Cosmetics.learn(r.items.map(function (m) { return m.item; }).filter(Boolean)); }
  // a new message, the moment it's sent (realtime)
  function arrived(rec) {
    lastAsk = 0;
    refresh(true).then(function () {
      if (rec && rec.title && !isOpen('panel-mail')) Fx.play('message'), toastAction('Mail: ' + rec.title, 'Open', function () { open(); });
    });
  }
  function claim(which) {
    if (busy) return;
    if (navigator.onLine === false) { toast('You’re offline. Connect to claim.'); return; }
    busy = true; redraw();
    Cloud.rpc('bambowl_mail_claim', { mail: String(which) }).then(function (r) {
      take(r.mail);
      var items = r.items || [];
      toast((r.claimed > 1 ? r.claimed + ' gifts claimed' : 'Claimed') + (r.bambits ? ': +' + n(r.bambits) + ' Bambits' : '') +
        (items.length ? (r.bambits ? ' and ' : ': ') + (items.length === 1 ? items[0].name : items.length + ' items') : ''));
      Fx.buzz(14); Fx.play('coin');
      if (r.bambits && window.Bambits) Bambits.refresh(true);
      if (items.length && window.Cosmetics) Cosmetics.refresh(true);
      if (sel) sel = get(sel.id);
    }, function (e) { toast(e.message || 'Couldn’t claim. Try again.'); lastAsk = 0; refresh(true); })
      .then(function () { busy = false; redraw(); });
  }
  function markRead(ids) {
    ids = ids.filter(function (id) { var m = get(id); return m && !m.read; }); if (!ids.length) return;
    ids.forEach(function (id) { get(id).read = true; }); M.unread = Math.max(0, (M.unread || 0) - ids.length); persist(); paint();
    Cloud.rpc('bambowl_mail_read', { ids: ids }).then(function (r) { take(r); paint(); }, function () {});
  }
  function remove(id) {
    Cloud.rpc('bambowl_mail_delete', { ids: [id] }).then(function (r) { take(r); toast('Deleted'); redraw(); }, function (e) { toast(e.message || 'Couldn’t delete'); });
  }

  /* ---------- the envelope in the header ---------- */
  function paint() {
    var b = $('btn-mail'); if (!b) return;
    b.hidden = !signed();
    var w = signed() ? waiting() : 0;
    b.querySelector('.hdr-dot').hidden = !w;
    b.setAttribute('aria-label', 'Mail' + (w ? ': ' + (M.unclaimed ? M.unclaimed + ' to claim' : M.unread + ' unread') : ''));
    if (window.fitHeader) fitHeader();
    if (isOpen('panel-mail')) render();
  }
  function redraw() { paint(); if (isOpen('modal-mail') && sel) sheet(); }

  /* ---------- the Mail page ---------- */
  function open(which) {
    if (!signed()) return;
    tab = which || (M && !waiting() && activity().count ? 'activity' : 'mail');
    render(); openPanel('panel-mail'); refresh(true);
    if (window.Friends) Friends.refresh();
  }
  function attach(m) {
    if (!m.bambits && !m.item) return '';
    return '<span class="ml-att' + (m.claimed ? ' got' : '') + '">' + (m.item && window.Cosmetics ? '<span class="ml-pic">' + Cosmetics.preview(m.item) + '</span>' : '') +
      (m.bambits ? Bambits.coin() + '<b>' + n(m.bambits) + '</b>' : '') + '</span>';
  }
  function row(m) {
    var k = KIND[m.kind] || KIND.news;
    return '<button class="ml-row' + (m.read ? '' : ' unread') + (m.claim ? ' claim' : '') + '" data-mid="' + m.id + '"><span class="ml-ic">' + k[0] + '</span>' +
      '<span class="txt"><span class="t1">' + escapeHtml(m.title) + '</span><span class="t2">' + escapeHtml(m.body || k[1]) + '</span><span class="t3">' + k[1] + ' · ' + when(m.at) + '</span></span>' +
      '<span class="ml-right">' + attach(m) + (m.claim ? '<span class="ml-claim">Claim</span>' : m.claimed ? '<span class="qs-claimed">' + ic('check') + 'Claimed</span>' : '') + '</span></button>';
  }
  function actRow(id, icon, t1, t2, cls) {
    return '<button class="ml-row act" data-act="' + id + '"><span class="ml-ic' + (cls ? ' ' + cls : '') + '">' + icon + '</span><span class="txt"><span class="t1">' + t1 + '</span>' +
      '<span class="t2">' + t2 + '</span></span>' + ic('chevR') + '</button>';
  }
  function activityHtml() {
    var a = activity(), h = '';
    if (a.posts) h += actRow('posts:', bbi('🔔'), a.posts === 1 ? 'Something new on your posts' : a.posts + ' new reactions and comments on your posts', 'Tap to see who');
    a.requests.forEach(function (u) { h += actRow('req:' + u, Friends.avatarHtml(Friends.profile(u), ''), escapeHtml(Friends.nameOf(u)) + ' wants to be friends', 'Tap to answer in Friends', 'av'); });
    a.invites.forEach(function (g) { h += actRow('inv:' + g.id, bbi(g.icon || '👥'), (g.invited_by ? escapeHtml(Friends.nameOf(g.invited_by)) : 'A friend') + ' invited you to ' + escapeHtml(g.name), 'Tap to answer in Friends'); });
    a.chats.forEach(function (c) { h += actRow('chat:' + c.uid, Friends.avatarHtml(Friends.profile(c.uid), ''), escapeHtml(Friends.nameOf(c.uid)),
      (c.n > 1 ? c.n + ' new messages' : 'A new message') + (c.last && !c.last.mine ? ': ' + escapeHtml(c.last.text) : ''), 'av'); });
    a.groups.forEach(function (g) { h += actRow('group:' + g.id, bbi(g.icon || '👥'), escapeHtml(g.name), (g.unread > 1 ? g.unread + ' new messages' : 'A new message')); });
    return h || '<div class="sh-closed ml-empty"><span>' + bbi('🐼') + '</span><h3>All caught up</h3><p>Friend requests, group invites, new messages and reactions to your posts show here.</p></div>';
  }
  function render() {
    var host = $('mail-content'); if (!host) return;
    var a = activity(), k = M ? M.unclaimed || 0 : 0;
    var tabs = '<div class="segmented ml-tabs"><button class="' + (tab === 'mail' ? 'active' : '') + '" data-tab="mail">Mail' + (M && M.unread ? ' <i class="ml-count">' + M.unread + '</i>' : '') + '</button>' +
      '<button class="' + (tab === 'activity' ? 'active' : '') + '" data-tab="activity">Activity' + (a.count ? ' <i class="ml-count">' + a.count + '</i>' : '') + '</button></div>';
    var body;
    if (tab === 'activity') body = '<div class="ml-list">' + activityHtml() + '</div>';
    else if (!M) body = '<p class="fr-empty" style="text-align:center;margin-top:30px;">' + (navigator.onLine === false ? 'You’re offline. Mail shows once you connect.' : 'Loading…') + '</p>';
    else if (!M.items.length) body = '<div class="sh-closed ml-empty"><span>' + bbi('📭') + '</span><h3>No mail yet</h3><p>Gifts, rewards and news from Bambowl arrive here.</p></div>';
    else body = (k > 1 ? '<button class="btn btn-primary ml-all" id="ml-all"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Claiming…' : 'Claim all ' + k) + '</button>' : '') +
      '<div class="ml-list">' + M.items.map(row).join('') + '</div>' +
      '';
    Info.note('panel-mail', 'Mail is from Bambowl only. Gifts wait here until you claim them; claimed and read mail can be deleted.', 'Mail');
    host.innerHTML = tabs + body;
    host.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { tab = b.getAttribute('data-tab'); render(); }; });
    host.querySelectorAll('[data-mid]').forEach(function (b) { b.onclick = function () { show(+b.getAttribute('data-mid')); }; });
    host.querySelectorAll('[data-act]').forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-act')); }; });
    if ($('ml-all')) $('ml-all').onclick = function () { claim('all'); };
  }
  function go(act) {
    var k = act.split(':')[0], id = act.slice(k.length + 1);
    while (openStack.length) goBack();
    if (k === 'posts') { switchTab('friends'); Feed.openActivity(); }
    else if (k === 'chat') Friends.openChatWith(id);
    else if (k === 'group') Groups.openGroup(id);
    else { var t = document.querySelector('.navbtn[data-tab="friends"]'); if (t) t.click(); }          // requests and invites are answered there
  }

  /* ---------- one message ---------- */
  function show(id) { sel = get(id); if (!sel) return; sheet(); openOverlay('modal-mail', function () { sel = null; }); markRead([id]); }
  function sheet() {
    var m = sel, host = $('mail-sheet'); if (!m || !host) return;
    var k = KIND[m.kind] || KIND.news, it = m.item;
    host.innerHTML = '<button class="iconbtn gift-x" data-ml-close aria-label="Close">' + ic('x') + '</button>' +
      '<div class="ev-big">' + k[0] + '</div><p class="ach-kicker">' + k[1] + ' · from Bambowl</p><h3>' + escapeHtml(m.title) + '</h3>' +
      (m.body ? '<p class="ml-body">' + escapeHtml(m.body) + '</p>' : '') + '<p class="ml-when">' + new Date(m.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '</p>' +
      (m.bambits || it ? '<div class="ml-gifts">' + (m.bambits ? '<div class="ml-gift">' + Bambits.coin() + '<b>' + n(m.bambits) + ' Bambits</b></div>' : '') +
        (it && window.Cosmetics ? '<div class="ml-gift"><span class="ml-pic">' + Cosmetics.preview(it) + '</span><b>' + escapeHtml(it.name) + '</b></div>' : '') + '</div>' : '') +
      (m.claim ? '<button class="btn btn-primary" id="ml-claim"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Claiming…' : 'Claim') + '</button>'
        : (m.claimed ? '<p class="ml-got">' + ic('check') + 'Claimed' + (it ? ', in your Cosmetics' : '') + '</p>' : '') +
          '<div class="btn-row"><button class="btn btn-ghost" id="ml-del">Delete</button><button class="btn btn-outline" data-ml-close>Close</button></div>');
    host.querySelectorAll('[data-ml-close]').forEach(function (b) { b.onclick = function () { goBack(); }; });
    if ($('ml-claim')) $('ml-claim').onclick = function () { claim(m.id); };
    if ($('ml-del')) $('ml-del').onclick = function () { var id = m.id; goBack(); remove(id); };
  }

  /* ---------- when to ask ---------- */
  Cloud.onChange(function () { if (!signed()) { if (M) { M = null; persist(); } paint(); } else if (!M) refresh(true); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && signed()) refresh(); });
  $('btn-mail').onclick = function () { open(); };

  return { start: function () { paint(); if (signed()) refresh(true); }, refresh: refresh, open: open, arrived: arrived, waiting: waiting,
           redraw: function () { if (isOpen('panel-mail')) render(); } };
})();
