/* Friends: add people by exact email or Bambowl ID (they accept), see their profile (level, badges, recipe count),
   and chat: short messages (up to 300 characters) and recipe cards they can save with the photo.
   Server: Bambowl's Supabase project (tables bambowl_profiles, bambowl_links, bambowl_messages; see supabase/schema.sql).
   Live while the app is open through Supabase Realtime (a WebSocket); alerts while it's closed come from Firebase
   (bambowl-push). Needs Google sign-in. Groups (groups.js) share this module's people, connection and recipe cards. */
var Friends = (function () {
  var MAX = 300, CACHE = 'bambowl_friends_v1';
  // me: my profile row; links: friend links I can see; profiles: user id -> profile; unread: user id -> count
  var F = load(), chats = {}, openChat = null, photos = {}, busy = null;

  function load() {
    var v = null; try { v = JSON.parse(localStorage.getItem(CACHE)); } catch (e) { /* none */ }
    return Object.assign(empty(), v || {});
  }
  /* last: user id -> {text, at, mine} of the latest message, for the chat list */
  function empty() { return { me: null, links: [], profiles: {}, unread: {}, last: {}, published: '', device: '', family: [] }; }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(F)); } catch (e) { /* full */ } }
  function me() { return Cloud.uid(); }
  function other(l) { return l.a === me() ? l.b : l.a; }
  function linksOf(kind) {
    return F.links.filter(function (l) {
      if (kind === 'friends') return l.status === 'friends';
      if (kind === 'incoming') return l.status === 'pending' && l.actor !== me();
      if (kind === 'outgoing') return l.status === 'pending' && l.actor === me();
      return l.status === 'blocked';
    }).map(other);
  }
  function profile(uid) { return F.profiles[uid] || { user_id: uid, name: 'Bambowl friend', about: '', level: 1, level_name: '', badges: [], recipe_count: 0 }; }
  function nameOf(uid) { return profile(uid).name || 'Bambowl friend'; }
  function unreadTotal() { return Object.keys(F.unread).reduce(function (n, k) { return n + (F.unread[k] || 0); }, 0); }
  /* messages and requests waiting: the dot on the avatar */
  function attention() { return Cloud.info().signedIn ? unreadTotal() + linksOf('incoming').length + Groups.attention() + (window.Feed ? Feed.unread() : 0) : 0; }
  // a picture, in the frame they wear, with its full effects and animation everywhere (lists, chats, groups),
  // so friends see what someone wears just as they do
  function avatarHtml(p, cls) {
    var n = (p.name || '?').trim();
    var inner = '<span class="fr-av ' + (cls || '') + '">' + (p.avatar ? '<img decoding="async" src="' + escapeHtml(p.avatar) + '" alt="">' : initialsHtml(n)) + '</span>';
    return p.equipped_avatar_frame && window.Cosmetics ? Cosmetics.framed(inner, p.equipped_avatar_frame, cls, false) : inner;
  }
  function mine() { return { name: state.profile.name, avatar: state.profile.avatar, equipped_avatar_frame: window.Cosmetics ? Cosmetics.worn('avatar_frame') : null }; }
  function levelLine(p) { return 'Level ' + (p.level || 1) + (p.level_name ? ' · ' + p.level_name : ''); }
  /* Family (owner accounts only): friends the owner lets use the shared Tidy up. Nobody else sees any of it. */
  function owner() { return !!Cloud.info().owner; }
  function isFamily(uid) { return owner() && (F.family || []).indexOf(uid) >= 0; }

  /* ---------- server ---------- */
  function refresh() {
    if (!Cloud.info().signedIn) return Promise.resolve();
    if (busy) return busy;
    busy = (F.me && F.me.user_id === me() ? Promise.resolve(F.me) : Cloud.rpc('bambowl_me')).then(function (p) {
      F.me = p;
      return Promise.all([Cloud.rest('GET', 'bambowl_links?select=a,b,status,actor,updated_at'),
                          Cloud.rest('GET', 'bambowl_messages?select=sender&recipient=eq.' + me() + '&read_at=is.null&limit=500'),
                          Cloud.rest('GET', 'bambowl_messages?select=sender,recipient,body,title:recipe->>title,created_at&order=id.desc&limit=300'),
                          Cloud.rpc('bambowl_groups').catch(function () { return null; }),      // null: keep the groups we knew
                          Cloud.rest('GET', 'bambowl_post_mutes?select=author').catch(function () { return null; })]);   // friends whose post alerts are off
    }).then(function (r) {
      F.links = r[0]; F.unread = {}; F.last = {};
      if (r[4]) F.postMutes = r[4].map(function (x) { return x.author; });
      if (r[3]) Groups.setList(r[3]);
      r[1].forEach(function (m) { F.unread[m.sender] = (F.unread[m.sender] || 0) + 1; });
      if (openChat && chatVisible() && F.unread[openChat]) { delete F.unread[openChat]; Cloud.rpc('bambowl_mark_read', { other: openChat }).catch(function () {}); }   // being read right now
      r[2].forEach(noteLast);
      var ids = F.links.map(other); Groups.memberIds().forEach(function (u) { if (ids.indexOf(u) < 0) ids.push(u); });
      return ids.length ? Cloud.rest('GET', 'bambowl_profiles?select=user_id,bambowl_id,name,about,avatar,level,level_name,badges,equipped_badges,equipped_avatar_frame,equipped_bubble_frame,recipe_count&user_id=in.(' + ids.join(',') + ')') : [];
    }).then(function (rows) {
      F.profiles = {}; rows.forEach(function (p) { F.profiles[p.user_id] = p; });
      return owner() ? Cloud.rpc('bambowl_family').then(function (ids) { F.family = (ids || []).map(function (x) { return x && typeof x === 'object' ? x.bambowl_family : x; }); }, function () { /* keep what we knew */ }) : (F.family = []);
    }).then(function () {
      persist(); changed();
      if (window.Achievements) Achievements.check();     // new friends, recipes saved by them …
      if (!attention()) Native.clearAlerts('');            // everything seen: no alerts left in the tray
      return Promise.all([publish(), registerDevice()]);
    }).catch(function (e) { console.error('friends', e); }).finally(function () { busy = null; });
    return busy;
  }
  function words(b) { return window.Cosmetics ? Cosmetics.plain(b) : String(b || ''); }   // a sticker reads as "Sticker: <name>"
  /* remembers a message as the latest with that friend (messages come newest first, or live) */
  function noteLast(m) {
    var who = m.sender === me() ? m.recipient : m.sender, had = F.last[who];
    if (had && had.at >= m.created_at) return;
    var title = m.title || (m.recipe && m.recipe.title);
    F.last[who] = { text: title ? 'Recipe: ' + title : words(m.body), at: m.created_at, mine: m.sender === me() };
  }
  /* my public profile: what friends see. Sent only when it changed. */
  var smallAvatar = { src: null, data: null };
  function avatar() {
    var src = state.profile.avatar;
    if (!src) return Promise.resolve(null);
    if (smallAvatar.src === src) return Promise.resolve(smallAvatar.data);
    return downscaleImage(src, 96).then(function (d) { smallAvatar = { src: src, data: d.length < 40000 ? d : null }; return smallAvatar.data; });
  }
  function publish() {
    if (!F.me) return Promise.resolve();
    return avatar().then(function (av) {
      var lv = Levels.current();
      var p = { name: (state.profile.name || '').slice(0, 60), about: (state.profile.about || '').slice(0, 150), avatar: av, level: lv.index + 1, level_name: lv.level.name,
                recipe_count: lv.stats.recipes };          // badges: the server keeps them (achievements, 1.6.7)
      var h = Store.hash(p);
      if (h === F.published) return;
      p.updated_at = new Date().toISOString();
      return Cloud.rest('PATCH', 'bambowl_profiles?user_id=eq.' + me(), p).then(function () { F.published = h; persist(); });
    });
  }
  function registerDevice() {
    var tok = Native.pushToken(), key = me() + '|' + tok;
    if (!tok || F.device === key) return Promise.resolve();
    return Cloud.rpc('bambowl_register_device', { tok: tok }).then(function () { F.device = key; persist(); });
  }

  /* ---------- live updates (Supabase Realtime, Phoenix protocol) ---------- */
  var ws = null, beat = null, ref = 0, wait = 1000, sentToken = '';
  function connect() {
    if (ws || !Cloud.info().signedIn || (document.hidden && !Native.isWindows) || typeof WebSocket === 'undefined') return;
    Cloud.token().then(function (t) {
      if (ws || !Cloud.info().signedIn) return;
      var uid = me(), sock = ws = new WebSocket(Cloud.realtimeUrl());
      var send = function (topic, event, payload) { sock.send(JSON.stringify({ topic: topic, event: event, payload: payload, ref: String(++ref), join_ref: '1' })); };
      sock.onopen = function () {
        wait = 1000; sentToken = t;
        send('realtime:bambowl-' + uid, 'phx_join', { access_token: t, config: { broadcast: { self: false }, presence: { key: '' }, postgres_changes: [
          { event: '*', schema: 'public', table: 'bambowl_messages', filter: 'recipient=eq.' + uid },
          { event: 'INSERT', schema: 'public', table: 'bambowl_messages', filter: 'sender=eq.' + uid },
          { event: '*', schema: 'public', table: 'bambowl_links', filter: 'a=eq.' + uid },
          { event: '*', schema: 'public', table: 'bambowl_links', filter: 'b=eq.' + uid },
          { event: '*', schema: 'public', table: 'bambowl_group_messages' },                    // row-level security: my groups only
          { event: '*', schema: 'public', table: 'bambowl_group_members', filter: 'user_id=eq.' + uid },
          { event: 'INSERT', schema: 'public', table: 'bambowl_mail', filter: 'user_id=eq.' + uid }] } });
        beat = setInterval(function () {
          send('phoenix', 'heartbeat', {});
          Cloud.token().then(function (nt) { if (nt !== sentToken && sock.readyState === 1) { sentToken = nt; send('realtime:bambowl-' + uid, 'access_token', { access_token: nt }); } }, function () {});
        }, 25000);
      };
      sock.onmessage = function (e) {
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.event === 'postgres_changes' && m.payload && m.payload.data) live(m.payload.data);
      };
      sock.onclose = function () {
        clearInterval(beat);
        if (ws !== sock) return;
        ws = null;
        if ((!document.hidden || Native.isWindows) && Cloud.info().signedIn) setTimeout(connect, wait = Math.min(wait * 2, 30000));
      };
    }, function () { /* signed out */ });
  }
  function disconnect() { var s = ws; ws = null; clearInterval(beat); if (s) try { s.close(); } catch (e) { /* closed */ } }
  /* a changed message (read, saved) arrives without its big unchanged parts: the database leaves a long recipe out of
     an update's notice. Without this the recipe card turned into an empty bubble the moment the chat was opened
     (opening marks it read), until the chat was loaded again. */
  function keepBig(old, m) {
    ['recipe', 'photo', 'body'].forEach(function (k) { if (m[k] == null && old[k] != null) m[k] = old[k]; });
    return m;
  }
  function live(d) {
    if (d.table === 'bambowl_links') { refresh(); return; }
    if (d.table === 'bambowl_mail') { if (window.Mail) Mail.arrived(d.record); return; }
    if (String(d.table).indexOf('bambowl_group') === 0) { Groups.live(d); return; }
    var m = d.record; if (!m || !m.id) return;
    var who = m.sender === me() ? m.recipient : m.sender, list = chats[who];
    if (list) { var i = list.findIndex(function (x) { return x.id === m.id; }); if (i >= 0) list[i] = m = keepBig(list[i], m); else list.push(m); }
    if (d.type === 'INSERT') { noteLast(m); persist(); }
    if (d.type === 'INSERT' && m.recipient === me()) {
      if (openChat === who && chatVisible()) markRead(who);
      else {
        F.unread[who] = (F.unread[who] || 0) + 1; persist();
        Fx.play('message'); toastAction(nameOf(who) + ': ' + (m.recipe ? 'sent you a recipe' : words(m.body)), 'Open', function () { openChatWith(who); });
      }
      if (!F.profiles[who]) refresh();
    }
    if (openChat === who) renderChat(true);
    changed();
  }

  /* ---------- panels ---------- */
  var $ = function (id) { return document.getElementById(id); };
  function isOpen(id) { return $(id).classList.contains('open'); }
  function chatVisible() { return isOpen('panel-chat') && !isOpen('panel-shared') && !isOpen('panel-friend') && !isOpen('panel-pick-recipe') && !document.hidden; }
  function tabShown() { return document.getElementById('tab-friends').classList.contains('active'); }
  /* something changed: everything that shows friends redraws */
  function changed() {
    renderAllAvatarButtons();
    var n = attention(), pill = $('nav-friends-count');
    pill.textContent = n > 99 ? '99+' : n; pill.hidden = !n;
    if (tabShown()) renderFriends();
    if (isOpen('panel-account')) renderAccountPanel();
    if (isOpen('panel-me')) renderMe();
    if (window.Mail) Mail.redraw();                            // its Activity tab
    if (isOpen('panel-friend') && shownFriend) renderFriend(shownFriend);
  }

  var asked = false;
  /* the Friends tab (also where an alert or "Add friends" leads) */
  function open() {
    while (goBack()) { /* back to the main screens */ }
    switchTab('friends');
  }
  function shown() {      // the Friends tab became visible
    renderFriends();
    if (window.Feed && Cloud.info().signedIn) { if (tab() === 'feed') Feed.load(); else Feed.peek(); Feed.activity(); }
    Native.clearAlerts('friends');                        // friend requests are on screen
    if (Cloud.info().signedIn) { if (!asked) { asked = true; Native.askNotifications(); } refresh(); }
  }
  /* a friend's profile, then again with their latest level and badges */
  function showFriend(uid) { renderFriend(uid); openPanel('panel-friend'); refresh(); }

  function shortWhen(t) {
    var d = new Date(t), iso = isoDate(d), today = todayISO();
    if (iso === today) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    if (iso === addDays(today, -1)) return 'Yesterday';
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
  /* which part of the Friends tab is showing: 'feed', 'friends' or 'groups' (remembered on this phone) */
  var TAB = 'bambowl_friends_tab';
  function tab() { var v = null; try { v = localStorage.getItem(TAB); } catch (e) { /* none */ } return v === 'friends' || v === 'groups' ? v : 'feed'; }
  function setTab(t) {
    try { localStorage.setItem(TAB, t); } catch (e) { /* full */ }
    renderFriends(); var sc = document.querySelector('#tab-friends .scroll'); if (sc) sc.scrollTop = 0;
    if (t === 'feed' && window.Feed) Feed.load();
  }
  function renderFriends() {
    var host = $('friends-content');
    if (!Cloud.info().signedIn) {
      host.innerHTML = '<p class="panel-intro">Add family and friends to send each other recipes and chat. Friends see your name, picture, profile level, badges and how many recipes you have, never your recipes themselves.</p>' +
        '<p class="panel-intro">Friends need a Google account. Sign in first.</p><button class="btn btn-primary" id="fr-signin">Sign in with Google</button>';
      $('fr-signin').onclick = function () { renderGooglePanel(); openPanel('panel-google'); };
      return;
    }
    var row = function (uid, right, sub) {
      var p = profile(uid), n = F.unread[uid] || 0;
      return '<div class="list-row fr-row" data-uid="' + uid + '">' + avatarHtml(p) +
        '<div class="txt"><div class="t1">' + escapeHtml(nameOf(uid)) + (isFamily(uid) ? '<span class="fr-family">Family</span>' : '') + '</div><div class="t2' + (n ? ' unread' : '') + '">' + escapeHtml(sub || levelLine(p)) + '</div></div>' +
        (n ? '<span class="fr-count">' + n + '</span>' : '') + (right || '') + '</div>';
    };
    var inc = linksOf('incoming'), out = linksOf('outgoing'), fr = linksOf('friends'), bl = linksOf('blocked');
    var at = function (u) { return F.last[u] ? F.last[u].at : ''; };
    fr.sort(function (x, y) { return at(y).localeCompare(at(x)) || nameOf(x).localeCompare(nameOf(y)); });   // latest chat first
    var lv = Levels.current(), fresh = window.Cosmetics ? Cosmetics.newCount() : 0;           // quests, the gift and the season have the Daily button's dot
    // three tabs: Feed (friends' posts), Friends (you, requests, chats) and Groups
    var t = tab(), chatsWaiting = unreadTotal() + inc.length, groupsWaiting = Groups.attention();
    var dot = function (n) { return n ? '<i class="fr-seg-dot" aria-label="' + n + ' new"></i>' : ''; };
    var seg = '<div class="segmented fr-seg" id="fr-seg">' +
      '<button data-ftab="feed"' + (t === 'feed' ? ' class="active"' : '') + '>Feed' + dot(window.Feed && Feed.fresh() && t !== 'feed' ? 1 : 0) + '</button>' +
      '<button data-ftab="friends"' + (t === 'friends' ? ' class="active"' : '') + '>Friends' + dot(t !== 'friends' ? chatsWaiting : 0) + '</button>' +
      '<button data-ftab="groups"' + (t === 'groups' ? ' class="active"' : '') + '>Groups' + dot(t !== 'groups' ? groupsWaiting : 0) + '</button></div>';
    var wireSeg = function () {
      host.querySelectorAll('[data-ftab]').forEach(function (b) { b.onclick = function () { setTab(b.getAttribute('data-ftab')); }; });
    };
    if (t === 'feed') { host.innerHTML = seg + Feed.html(); wireSeg(); Feed.wire(host); return; }
    if (t === 'groups') { host.innerHTML = seg + Groups.sectionHtml(); wireSeg(); Groups.wire(host); return; }
    host.innerHTML = seg +
      '<button class="fr-me" id="fr-me">' + avatarHtml(mine(), 'mid') +
        '<span class="txt"><span class="t1">' + escapeHtml(state.profile.name || 'Your profile') + '</span>' +
        '<span class="t2">Level ' + (lv.index + 1) + ' \u00b7 ' + escapeHtml(lv.level.name) + ' \u00b7 ' + escapeHtml(F.me ? F.me.bambowl_id : '\u2026') + '</span></span>' +
        '<span class="go">' + (fresh ? '<i class="wd-dot" aria-label="Something new"></i>' : '') + 'Profile ' + ic('chevR') + '</span></button>' +
      '<div class="fr-add"><input type="text" id="fr-who" placeholder="Add a friend: email or Bambowl ID" autocomplete="off" autocapitalize="off" spellcheck="false">' +
        '<button class="btn btn-primary btn-sm" id="fr-add">Add</button></div>' +
      '<button class="fr-share" id="fr-share-id">' + ic('share') + 'Share my Bambowl ID' + (F.me ? ' (' + escapeHtml(F.me.bambowl_id) + ')' : '') + '</button>' +
      (inc.length ? '<div class="section-row"><h2>Friend requests</h2></div>' + inc.map(function (u) {
        return row(u, '<div class="fr-btns"><button class="btn btn-sm btn-primary" data-accept="' + u + '">Accept</button><button class="btn btn-sm btn-outline" data-decline="' + u + '">Decline</button></div>');
      }).join('') : '') +
      '<div class="section-row"><h2>Chats</h2></div>' +
      (fr.length ? fr.map(function (u) {
        var l = F.last[u];
        return row(u, l ? '<span class="fr-when">' + escapeHtml(shortWhen(l.at)) + '</span>' : '', l ? (l.mine ? 'You: ' : '') + l.text : 'Say hi \ud83d\udc4b');
      }).join('') : '<p class="fr-empty">No friends yet. Add someone with their email or Bambowl ID above; they accept in their Bambowl. Then chat and send each other recipes here.</p>') +
      (out.length ? '<div class="section-row"><h2>Waiting for them</h2></div>' + out.map(function (u) {
        return row(u, '<button class="btn btn-sm btn-outline" data-cancel="' + u + '">Cancel</button>', 'Request sent');
      }).join('') : '') +
      (bl.length ? '<div class="section-row"><h2>Blocked</h2></div>' + bl.map(function (u) {
        return row(u, '<button class="btn btn-sm btn-outline" data-unblock="' + u + '">Unblock</button>', 'Can\u2019t message you or see you');
      }).join('') : '');
    wireSeg();
    $('fr-me').onclick = showMe;
    $('fr-share-id').onclick = shareId;
    var add = function () {
      var who = $('fr-who').value.trim(); if (!who) return;
      $('fr-add').disabled = true;
      Cloud.rpc('bambowl_add_friend', { who: who }).then(function (r) {
        toast({ sent: 'Request sent. They’ll see it in Bambowl.', friends: 'You’re now friends', already: 'Already friends or waiting for them',
          not_found: 'No one with that email or ID uses Bambowl yet', self: 'That’s you!', unblock_first: 'Unblock them first' }[r] || 'Done');
        if (r === 'sent' || r === 'friends') $('fr-who').value = '';
        return refresh();
      }).catch(function (e) { toast(e.message); }).finally(function () { var b = $('fr-add'); if (b) b.disabled = false; });
    };
    $('fr-add').onclick = add;
    $('fr-who').onkeydown = function (e) { if (e.key === 'Enter') add(); };
    var act = function (sel, fn) { host.querySelectorAll('[' + sel + ']').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); fn(b.getAttribute(sel)); }; }); };
    act('data-accept', function (u) { Cloud.rpc('bambowl_answer_friend', { other: u, accept: true }).then(refresh).then(function () { toast('You’re now friends with ' + nameOf(u)); }); });
    act('data-decline', function (u) { Cloud.rpc('bambowl_answer_friend', { other: u, accept: false }).then(refresh); });
    act('data-cancel', function (u) { Cloud.rpc('bambowl_remove_friend', { other: u }).then(refresh); });
    act('data-unblock', function (u) { Cloud.rpc('bambowl_remove_friend', { other: u }).then(refresh).then(function () { toast('Unblocked'); }); });
    host.querySelectorAll('.fr-row[data-uid]').forEach(function (r) {
      r.onclick = function (e) {                // their picture opens their profile; anywhere else on a friend opens the chat
        var u = r.getAttribute('data-uid');
        if (e.target.closest('.fr-av') || linksOf('friends').indexOf(u) < 0) showFriend(u); else openChatWith(u);
      };
    });
  }

  /* my own profile, as friends see it, with every badge (earned in colour, the rest with how to earn them) */
  function showMe() { renderMe(); openPanel('panel-me'); if (window.Achievements) Achievements.check(); }
  function renderMe() {
    var lv = Levels.current(), badges = Levels.badges(linksOf('friends').length), got = badges.filter(function (b) { return b.got; }).length;
    var signed = Cloud.info().signedIn;
    $('me-content').innerHTML =
      '<div class="fr-head">' + avatarHtml(mine(), 'big') + '<div class="n">' + escapeHtml(state.profile.name || 'Your name') + '</div>' +
        (state.profile.about ? '<div class="fr-about">' + escapeHtml(state.profile.about) + '</div>' : '') +
        '<button class="level-chip" id="me-level">Level ' + (lv.index + 1) + ' \u00b7 ' + escapeHtml(lv.level.name) + ' \u203a</button></div>' +
      (signed && F.me ? '<div class="fr-id"><div><div class="l">Your Bambowl ID</div><div class="v">' + escapeHtml(F.me.bambowl_id) + '</div></div>' +
        '<button class="btn btn-sm btn-outline" id="me-share">' + ic('share') + 'Share</button></div>' :
        '<p class="fr-empty">Sign in with Google (Account \u203a Google account) to get your Bambowl ID and add friends.</p>') +
      (signed && window.Bambits ? Bambits.rowHtml() : '') +
      (signed && window.Cosmetics ? Cosmetics.rowHtml() : '') +
      (signed && window.Season ? Season.rowHtml() : '') +
      '<div class="rd-stats" style="margin:4px 0 18px;">' +
        '<div class="stat"><div class="v">' + lv.stats.recipes + '</div><div class="l">Recipes</div></div>' +
        '<div class="stat"><div class="v">' + lv.stats.cooked + '</div><div class="l">Cooked</div></div>' +
        '<div class="stat"><div class="v">' + linksOf('friends').length + '</div><div class="l">Friends</div></div></div>' +
      (signed && window.Achievements && Achievements.ready() ? Achievements.profileHtml() :          // signed in: the server's achievements
      '<div class="section-row" style="margin-top:0;"><h2>Badges</h2><span class="fresh-when">' + got + ' of ' + badges.length + '</span></div>' +
      '<div class="fr-badges">' + badges.map(function (b) {
        return '<div class="fr-badge' + (b.got ? '' : ' locked') + '"><span>' + bbi(b.icon) + '</span><b>' + escapeHtml(b.name) + '</b>' + (b.got ? '' : '<i>' + escapeHtml(b.how) + '</i>') + '</div>';
      }).join('') + '</div>') +
      Info.note('panel-me', 'Friends see your picture, name, about line, level, badges, recipe count, and the frame and chat style you wear. Never your recipes, unless you send one.', 'What friends see');
    if (window.Achievements) Achievements.wireProfile($('me-content'));
    $('me-level').onclick = function () { renderLevelPanel(); openPanel('panel-level'); };
    if ($('me-bambits')) $('me-bambits').onclick = function () { Bambits.open(); };
    if ($('me-wardrobe')) $('me-wardrobe').onclick = function () { Cosmetics.open(); };
    if ($('me-season')) $('me-season').onclick = function () { Season.open(); };
    if ($('me-share')) $('me-share').onclick = shareId;
  }
  function shareId() {
    if (!F.me) return;
    Native.share('Bambowl', 'Add me on Bambowl, the recipe app: my Bambowl ID is ' + F.me.bambowl_id).then(function (r) { if (r === 'copied') toast('Copied'); });
  }

  /* a friend's profile */
  var shownFriend = null;
  function renderFriend(uid) {
    shownFriend = uid;
    var p = profile(uid), friend = linksOf('friends').indexOf(uid) >= 0, pins = p.equipped_badges || [];
    var got = pins.concat((p.badges || []).filter(function (id) { return pins.indexOf(id) < 0; }));      // pinned ones first
    $('friend-content').innerHTML =
      '<div class="fr-head">' + avatarHtml(p, 'big') + '<div class="n">' + escapeHtml(nameOf(uid)) + '</div>' +
        (p.about ? '<div class="fr-about">' + escapeHtml(p.about) + '</div>' : '') + '<div class="level-chip">' + escapeHtml(levelLine(p)) + '</div></div>' +
      '<div class="rd-stats" style="margin-bottom:18px;"><div class="stat"><div class="v">' + (p.recipe_count || 0) + '</div><div class="l">Recipes</div></div>' +
        '<div class="stat"><div class="v">' + got.length + '</div><div class="l">Badges</div></div></div>' +
      '<div class="section-row" style="margin-top:0;"><h2>Badges</h2></div>' +
      (got.length ? '<div class="fr-badges">' + got.map(function (id) {
        var b = window.Achievements ? Achievements.badge(id) : Levels.badge(id);
        return b ? '<div class="fr-badge' + (pins.indexOf(id) >= 0 ? ' pinned' : '') + '"><span class="ach-medal ' + (b.rarity || 'common') + '"><span>' + bbi(b.icon) + '</span></span><b>' + escapeHtml(b.name) + '</b></div>' : '';
      }).join('') + '</div>' : '<p class="fr-empty">No badges yet.</p>') +
      (friend && owner() ? '<div class="formrow fr-familyrow"><div class="lab">Family<div class="sub">Can use Tidy up on your shared AI, from the next time they open Bambowl. Only you see this.</div></div>' +
        '<button class="switch' + (isFamily(uid) ? ' on' : '') + '" id="fp-family" aria-label="Family"></button></div>' : '') +
      // alerts for this friend's new posts (on unless switched off here; messages always alert)
      (friend ? '<div class="formrow fr-familyrow"><div class="lab">Post alerts<div class="sub">An alert when ' + escapeHtml(nameOf(uid)) + ' shares a new post in the Feed. Messages still alert either way.</div></div>' +
        '<button class="switch' + ((F.postMutes || []).indexOf(uid) < 0 ? ' on' : '') + '" id="fp-postalerts" aria-label="Post alerts"></button></div>' : '') +
      (friend ? '<button class="btn btn-primary" id="fp-chat" style="margin:18px 0 10px;">Message</button>' +
        '<button class="btn btn-outline" id="fp-remove" style="margin-bottom:10px;">Remove friend</button>' : '<div style="height:18px"></div>') +
      (linksOf('blocked').indexOf(uid) < 0 ? '<button class="btn btn-danger" id="fp-block">Block</button>' : '') +
      '<button class="btn-text fp-report" id="fp-report">Report ' + escapeHtml(nameOf(uid)) + '</button>';
    if ($('fp-chat')) $('fp-chat').onclick = function () { goBack(); if (openChat !== uid || !isOpen('panel-chat')) openChatWith(uid); };
    if ($('fp-remove')) $('fp-remove').onclick = function () {
      confirmDialog('Remove ' + nameOf(uid) + '?', 'You won’t be able to message each other until one of you adds the other again. Your chat stays.', 'Remove', function () {
        Cloud.rpc('bambowl_remove_friend', { other: uid }).then(refresh).then(function () { closeTo(); toast('Removed'); });
      });
    };
    $('fp-report').onclick = function (e) { report(uid, e.currentTarget); };
    if ($('fp-family')) $('fp-family').onclick = function () {
      var b = this, on = !isFamily(uid);
      b.disabled = true;
      Cloud.rpc('bambowl_set_family', { other: uid, family: on }).then(function () {
        F.family = (F.family || []).filter(function (x) { return x !== uid; }).concat(on ? [uid] : []);
        persist(); changed();
        if (shownFriend === uid) renderFriend(uid);
        toast(on ? nameOf(uid) + ' is family now' : 'Tidy up is off for ' + nameOf(uid));
      }, function (e) { toast(e.message); b.disabled = false; });
    };
    if ($('fp-block')) $('fp-block').onclick = function () { block(uid); };
    if ($('fp-postalerts')) $('fp-postalerts').onclick = function () {
      var b = this, on = !b.classList.contains('on'), was = (F.postMutes || []).slice();
      F.postMutes = was.filter(function (x) { return x !== uid; }).concat(on ? [] : [uid]); b.classList.toggle('on', on); persist();
      Cloud.rpc('bambowl_post_alerts', { other: uid, on_off: on }).then(function () {
        toast(on ? 'You’ll get an alert when ' + nameOf(uid) + ' posts' : 'No more post alerts from ' + nameOf(uid));
      }, function (e) { F.postMutes = was; persist(); if (shownFriend === uid) renderFriend(uid); toast(e.message || 'Couldn’t change that. Check your connection.'); });
    };
  }
  function block(uid) {
    confirmDialog('Block ' + nameOf(uid) + '?', 'They won’t be able to message you, add you, invite you to a group or see your profile. They aren’t told. You can unblock them in Friends.', 'Block', function () {
      Cloud.rpc('bambowl_block', { other: uid }).then(refresh).then(function () { closeTo(); toast('Blocked'); }, function (e) { toast(e.message); });
    });
  }
  /* report a person to the owner: a reason, an optional note, then the choice to block them too */
  var REASONS = [['spam', 'Spam'], ['harassment', 'Harassment or bullying'], ['inappropriate', 'Inappropriate content'],
                 ['impersonation', 'Pretending to be someone else'], ['other', 'Something else']];
  /* ctx (optional): {context: 'group', ref: group id} when it's about something said in a group */
  function report(uid, anchor, ctx) {
    openContextMenu(anchor, REASONS.map(function (r) {
      return { label: r[1], icon: 'flag', onClick: function () {
        promptDialog('Anything to add? (optional)', '', function (note) {
          Cloud.report(uid, r[0], note, ctx).then(function () {
            if (linksOf('blocked').indexOf(uid) >= 0) { toast('Thanks. Your report was sent.'); return; }
            confirmDialog('Report sent', 'Thanks for telling us. Also block ' + nameOf(uid) + '? They won\u2019t be told.', 'Block', function () {
              Cloud.rpc('bambowl_block', { other: uid }).then(refresh).then(function () { closeTo(); toast('Blocked'); });
            }, { cancelLabel: 'Not now' });
          }, function (e) { toast(e.message); });
        }, { optional: true, ok: 'Send report', placeholder: 'What happened' });
      } };
    }));
  }

  /* back to the friends list */
  function closeTo() { var n = 0; while ((isOpen('panel-friend') || isOpen('panel-chat')) && n++ < 6) goBack(); }

  /* ---------- chat ---------- */
  function openChatWith(uid) {
    openChat = uid;
    $('chat-title').textContent = nameOf(uid);
    $('chat-av').innerHTML = avatarHtml(profile(uid));
    $('chat-input').value = ''; count();
    renderChat(false);
    openPanel('panel-chat', function () { openChat = null; });
    loadChat(uid);
  }
  function loadChat(uid) {
    var q = 'or=' + encodeURIComponent('(and(sender.eq.' + me() + ',recipient.eq.' + uid + '),and(sender.eq.' + uid + ',recipient.eq.' + me() + '))');
    return Cloud.rest('GET', 'bambowl_messages?select=*&' + q + '&order=id.desc&limit=80').then(function (rows) {
      chats[uid] = rows.reverse();
      if (openChat === uid) { renderChat(false); markRead(uid); }
    }).catch(function (e) { toast(e.message); });
  }
  /* the chat is open: its alerts and messages are seen. Asks the server whenever this chat has any unread message from
     them, not only when the count here knew of it (a message that came in while the chat was open, or while Bambowl was
     in the background, would otherwise stay unread on the server and come back later as a "1"). */
  function markRead(uid) {
    Native.clearAlerts('chat-' + uid);
    var unseen = (chats[uid] || []).filter(function (m) { return m.sender === uid && !m.read_at && !m.pending; });
    if (!F.unread[uid] && !unseen.length) return;
    var at = new Date().toISOString();
    unseen.forEach(function (m) { m.read_at = at; });
    delete F.unread[uid]; persist(); changed();
    Cloud.rpc('bambowl_mark_read', { other: uid }).catch(function () {});
  }
  function when(t) { var d = new Date(t); return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
  function day(t) {
    var d = new Date(t), today = todayISO(), iso = isoDate(d);
    return iso === today ? 'Today' : iso === addDays(today, -1) ? 'Yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  // a message in the chat style its sender wore when sending it (the server stamps it on each message, so changing
  // style later never restyles what was already sent); a message still on its way uses what's worn now
  function styleOf(m, mine) { return 'bubble' in m ? m.bubble : mine ? Cosmetics.worn('bubble_frame') : profile(openChat).equipped_bubble_frame; }
  function bub(body, mine, m) {
    if (!window.Cosmetics) return '<div class="bub">' + escapeHtml(body) + '</div>';
    var stk = Cosmetics.stickerOf(body);                    // a sticker: the picture alone, no bubble
    if (stk) return Cosmetics.stickerMsg(stk) || '<div class="bub">' + escapeHtml(Cosmetics.plain(body)) + '</div>';
    return Cosmetics.bubble(body, styleOf(m || {}, mine), mine);
  }
  function renderChat(keepScroll) {
    var list = chats[openChat], host = $('chat-content'), sc = $('chat-scroll');
    var atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
    if (!list) { host.innerHTML = '<p class="fr-empty" style="text-align:center;margin-top:30px;">Loading…</p>'; return; }
    var last = '', html = list.length ? '' : '<p class="fr-empty" style="text-align:center;margin-top:30px;">Say hi, or send ' + escapeHtml(nameOf(openChat)) + ' a recipe.</p>';
    list.forEach(function (m) {
      var d = day(m.created_at); if (d !== last) { html += '<div class="chat-day">' + d + '</div>'; last = d; }
      var mine = m.sender === me();
      html += '<div class="msg ' + (mine ? 'mine' : 'theirs') + (m.failed ? ' failed' : '') + '">';
      if (m.recipe) {
        html += '<button class="msg-recipe" data-mid="' + m.id + '"><span class="ph">' + (m.photo ? '<img decoding="async" alt="" data-photo="' + escapeHtml(m.photo) + '">' : ic('recipe')) + '</span>' +
          '<span class="t">' + escapeHtml(m.recipe.title || 'Recipe') + '</span><span class="m">' + (mine ? 'You sent a recipe' : m.saved_at ? 'Saved · view' : 'Tap to view and save') + '</span></button>';
        if (m.body) html += bub(m.body, mine, m);
      } else html += bub(m.body, mine, m);
      html += '<div class="when">' + (m.pending ? 'Sending…' : m.failed ? 'Not sent · tap to retry' : when(m.created_at) + (mine && m.read_at ? ' · Seen' : '')) + '</div></div>';
    });
    host.innerHTML = html;
    host.querySelectorAll('img[data-photo]').forEach(function (img) { photo(img.getAttribute('data-photo')).then(function (u) { if (u) img.src = u; else img.parentNode.innerHTML = ic('recipe'); }); });
    host.querySelectorAll('[data-mid]').forEach(function (b) {
      b.onclick = function () { var m = (chats[openChat] || []).filter(function (x) { return String(x.id) === b.getAttribute('data-mid'); })[0]; if (m) showShared(m); };
    });
    host.querySelectorAll('.msg.failed').forEach(function (el, i) {
      el.onclick = function () { var f = list.filter(function (m) { return m.failed; })[i]; if (f) { list.splice(list.indexOf(f), 1); post(openChat, f.out); } };
    });
    if (!keepScroll || atEnd) sc.scrollTop = sc.scrollHeight;
  }
  /* a shared photo, as a local address (cached for this session) */
  function photo(path) {
    if (!(path in photos)) photos[path] = Cloud.file('GET', path).then(function (r) { return r.ok ? r.blob().then(function (b) { return URL.createObjectURL(b); }) : null; }, function () { return null; });
    return photos[path];
  }
  function count() {
    var n = $('chat-input').value.length;
    $('chat-count').textContent = n > MAX - 60 ? (MAX - n) + ' left' : '';
    $('chat-send').disabled = !$('chat-input').value.trim();
    autoGrow($('chat-input'));
  }
  /* sends a message row; shown at once, replaced by the saved one */
  function post(uid, out) {
    var temp = { id: 't' + Date.now(), sender: me(), recipient: uid, body: out.body || null, recipe: out.recipe || null, photo: out.photo || null,
                 created_at: new Date().toISOString(), pending: true, out: out };
    (chats[uid] = chats[uid] || []).push(temp);
    if (openChat === uid) renderChat(false);
    return Cloud.rest('POST', 'bambowl_messages?select=*', Object.assign({ recipient: uid }, out), { prefer: 'return=representation' }).then(function (rows) {
      var list = chats[uid], i = list.indexOf(temp), row = rows[0];
      if (list.some(function (m) { return m.id === row.id; })) list.splice(i, 1); else list[i] = row;   // live update got here first
      if (openChat === uid) renderChat(false);
      return row;
    }, function (e) {
      temp.pending = false; temp.failed = true;
      if (openChat === uid) renderChat(false);
      toast(linksOf('friends').indexOf(uid) < 0 ? 'You’re no longer friends, so this can’t be sent' : 'Not sent. Check your connection.');
      throw e;
    });
  }
  function sendText() {
    var t = $('chat-input').value.trim().slice(0, MAX); if (!t || !openChat) return;
    $('chat-input').value = ''; count();
    $('chat-input').focus();                              // the keyboard stays up for the next message
    Fx.play('send'); post(openChat, { body: t }).catch(function () {});
  }
  /* a recipe as a card: its text only (the photo travels separately) */
  function cardOf(r) {
    return { title: r.title || 'Recipe', servings: r.servings, prepMin: r.prepMin, cookMin: r.cookMin, sourceUrl: r.sourceUrl || '', notes: r.notes || '',
             nutrition: r.nutrition || {}, ingredients: (r.ingredients || []).map(function (x) { return { type: x.type, text: x.text }; }),
             instructions: (r.instructions || []).map(function (x) { return { type: x.type, text: x.text }; }) };
  }
  /* a small copy of its main photo in shared/<me>/ (group photos start with "g": kept while the recipe is shared) */
  function uploadShared(r, prefix) {
    if (!r.image) return Promise.resolve(null);
    return Cloud.smallCopy(r.image, 900).then(function (b) {
      var path = 'shared/' + me() + '/' + (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.jpg';
      return Cloud.file('POST', path, b).then(function (res) { return res.ok ? path : null; });
    }).catch(function () { return null; });
  }
  function counted() { state.profile.shared = (state.profile.shared || 0) + 1; saveState(); publish(); if (window.Achievements) Achievements.check(true); }
  /* sends one of my recipes (with a small copy of its main photo, kept until they save it or 30 days) */
  function sendRecipe(uid, r) {
    return uploadShared(r, '').then(function (path) { return post(uid, { recipe: cardOf(r), photo: path }); }).then(counted);
  }

  /* a recipe a friend sent (or someone shared in a group: m.group_id, opt.from): preview, then Save */
  function showShared(m, opt) {
    opt = opt || {};
    var r = m.recipe, mine = m.sender === me(), saved = m.feed ? false : m.group_id ? (m.saved_by || []).indexOf(me()) >= 0 : m.saved_at;
    var lines = function (list, ordered) {
      var n = 0;
      return (list || []).map(function (x) {
        if (x.type === 'heading') return '<div class="ingheading">' + escapeHtml(x.text) + '</div>';
        return ordered ? '<div class="stepline"><div class="num">' + (++n) + '</div><div class="txt">' + escapeHtml(x.text) + '</div></div>' : '<div class="ingline"><div class="txt">• ' + escapeHtml(x.text) + '</div></div>';
      }).join('');
    };
    $('shared-content').innerHTML =
      '<div class="rd-hero shared-hero" id="sh-hero">' + (m.photo ? '' : '<div class="ph">' + ic('recipe') + '</div>') + '</div>' +
      '<div class="rd-body"><div class="fr-from">' + escapeHtml(opt.from || (mine ? 'You sent this to ' + nameOf(m.recipient) : 'From ' + nameOf(m.sender))) + '</div>' +
        '<h1 class="rd-title">' + escapeHtml(r.title || 'Recipe') + '</h1>' +
        '<div class="rd-stats"><div class="stat"><div class="v">' + (r.servings || '—') + '</div><div class="l">Servings</div></div>' +
          '<div class="stat"><div class="v">' + (r.prepMin || 0) + ' min</div><div class="l">Prep</div></div>' +
          '<div class="stat"><div class="v">' + (r.cookMin || 0) + ' min</div><div class="l">Cook</div></div></div>' +
        '<div class="section-row"><h2>Ingredients</h2></div>' + (lines(r.ingredients) || '<p class="fr-empty">None listed.</p>') +
        '<div class="section-row"><h2>Instructions</h2></div>' + (lines(r.instructions, true) || '<p class="fr-empty">None listed.</p>') +
        (r.notes ? '<div class="section-row"><h2>Notes</h2></div><div class="rd-note-box">' + escapeHtml(r.notes) + '</div>' : '') +
        (r.sourceUrl ? '<div class="section-row"><h2>Source</h2></div><div class="rd-note-box" style="word-break:break-all;">' + escapeHtml(r.sourceUrl) + '</div>' : '') +
        '<div style="height:90px"></div></div>';
    $('shared-save').style.display = mine ? 'none' : '';
    $('shared-save').textContent = saved ? 'Save again' : 'Save to my recipes';
    $('shared-save').onclick = function () { save(m, opt.onSaved); };
    if (m.photo) photo(m.photo).then(function (u) { var h = $('sh-hero'); if (h) { if (u) h.style.backgroundImage = 'url(\'' + u + '\')'; else h.innerHTML = '<div class="ph">' + ic('recipe') + '</div>'; } });
    $('shared-content').parentNode.scrollTop = 0;
    openPanel('panel-shared');
  }
  function save(m, onSaved) {
    var btn = $('shared-save'); btn.disabled = true;
    var img = !m.photo ? Promise.resolve(null) : Cloud.file('GET', m.photo).then(function (res) { return res.ok ? res.blob().then(Cloud.blobToDataUrl) : null; }, function () { return null; });
    img.then(function (data) {
      var s = m.recipe, r = blankRecipe(), rows = function (l) { return (l || []).map(function (x) { return { id: uid(), type: x.type === 'heading' ? 'heading' : 'item', text: String(x.text || '') }; }); };
      r.title = s.title || 'Recipe'; r.servings = s.servings || r.servings; r.prepMin = s.prepMin || 0; r.cookMin = s.cookMin || 0;
      r.sourceUrl = s.sourceUrl || ''; r.notes = s.notes || ''; r.nutrition = Object.assign(r.nutrition || {}, s.nutrition || {});
      r.ingredients = rows(s.ingredients); r.instructions = rows(s.instructions);
      if (data) r.image = data;
      state.recipes.push(r); saveState(); renderRecipesTab();
      if (m.feed) {                                         // a newsfeed post's photo stays for everyone
      } else if (m.group_id) {                              // a group's photo stays for the others
        if ((m.saved_by || []).indexOf(me()) < 0) m.saved_by = (m.saved_by || []).concat([me()]);
        Cloud.rpc('bambowl_group_saved', { msg: m.id }).catch(function () {});
      } else {
        m.saved_at = new Date().toISOString();
        Cloud.rpc('bambowl_mark_saved', { msg: m.id }).catch(function () {});
        if (m.photo) Cloud.file('DELETE', m.photo).catch(function () {});        // their copy is no longer needed
      }
      btn.disabled = false; goBack(); if (onSaved) onSaved(); else renderChat(true);
      toastAction('Saved to your recipes', 'Open', function () { openRecipeDetail(r.id); });
    });
  }

  /* pick one of my recipes to send (from a chat, or a group: onPick) */
  function pickRecipe(onPick) {
    $('pick-title').textContent = onPick ? 'Share a recipe' : 'Send a recipe';
    var q = $('pick-search'); q.value = '';
    var draw = function () {
      var t = q.value.trim().toLowerCase();
      var list = state.recipes.filter(function (r) { return !t || (r.title || '').toLowerCase().indexOf(t) >= 0; })
        .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      $('pick-content').innerHTML = list.length ? list.map(function (r) {
        return '<div class="list-row" data-rid="' + r.id + '"><div class="fr-thumb">' + (r.image ? '<img decoding="async" src="' + r.image + '" alt="">' : ic('recipe')) + '</div>' +
          '<div class="txt"><div class="t1">' + escapeHtml(r.title || 'Untitled recipe') + '</div><div class="t2">' + escapeHtml(totalTimeLabel(r)) + '</div></div><div class="chev">' + ic('send') + '</div></div>';
      }).join('') : '<p class="fr-empty">No recipes match.</p>';
      $('pick-content').querySelectorAll('[data-rid]').forEach(function (row) {
        row.onclick = function () {
          var r = getRecipe(row.getAttribute('data-rid')); goBack();
          if (typeof onPick === 'function') onPick(r); else sendRecipe(openChat, r).catch(function () {});
        };
      });
    };
    q.oninput = draw; draw();
    openPanel('panel-pick-recipe');
  }
  /* "Send to a friend" from a recipe page */
  function sendFrom(r) {
    if (!Cloud.info().signedIn) { toast('Sign in with Google to send recipes to friends'); open(); return; }
    var draw = function () {
      var fr = linksOf('friends');
      $('sendto-content').innerHTML = '<p class="panel-intro">Send “' + escapeHtml(r.title || 'this recipe') + '” with its photo. They can save their own copy.</p>' +
        (fr.length ? fr.map(function (u) {
          return '<div class="list-row" data-uid="' + u + '">' + avatarHtml(profile(u)) + '<div class="txt"><div class="t1">' + escapeHtml(nameOf(u)) + '</div><div class="t2">' + escapeHtml(levelLine(profile(u))) + '</div></div><div class="chev">' + ic('send') + '</div></div>';
        }).join('') : '<p class="fr-empty">No friends yet.</p><button class="btn btn-primary" id="sendto-add">Add friends</button>');
      $('sendto-content').querySelectorAll('[data-uid]').forEach(function (row) {
        row.onclick = function () {
          var u = row.getAttribute('data-uid'); goBack(); toast('Sending to ' + nameOf(u) + '…');
          sendRecipe(u, r).then(function () { toastAction('Sent to ' + nameOf(u), 'Open chat', function () { openChatWith(u); }); }, function () {});
        };
      });
      if ($('sendto-add')) $('sendto-add').onclick = function () { goBack(); open(); };
    };
    draw(); openPanel('panel-send-to');
    refresh().then(function () { if (isOpen('panel-send-to')) draw(); });
  }

  /* a tapped alert: {chat: user id}, {group: group id}, {post: post id} or {friends: '1'} */
  function handleOpen(o) {
    if (!o || !Cloud.info().signedIn) return;
    if (o.post) { try { localStorage.setItem(TAB, 'feed'); } catch (e) { /* full */ } }
    else if (o.friends) { try { localStorage.setItem(TAB, 'friends'); } catch (e) { /* full */ } }
    open();
    refresh().then(function () { if (o.chat) openChatWith(o.chat); else if (o.group) Groups.openGroup(o.group); else if (o.post) { Feed.show(+o.post); Feed.activity(true); } });
  }
  window.__bambowlOpen = handleOpen;

  /* ---------- wiring ---------- */
  $('chat-input').addEventListener('input', count);
  $('chat-input').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } });
  $('chat-send').addEventListener('mousedown', function (e) { e.preventDefault(); });   // tapping Send doesn't take focus from the box (or hide the keyboard)
  $('chat-send').addEventListener('click', sendText);
  $('chat-recipe').addEventListener('click', function () { pickRecipe(); });
  $('chat-sticker').addEventListener('click', function () { var to = openChat; if (to && window.Cosmetics) Cosmetics.pickSticker(function (b) { post(to, { body: b }).catch(function () {}); }); });
  $('chat-who').addEventListener('click', function () { if (openChat) showFriend(openChat); });
  $('chat-send').innerHTML = ic('send'); $('chat-recipe').innerHTML = ic('recipe'); $('chat-sticker').innerHTML = ic('sticker');

  function start() {
    if (Cloud.info().signedIn) { changed(); refresh(); connect(); handleOpen(Native.takeOpen()); if (window.Feed) { Feed.peek(); Feed.activity(true); } }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (!Native.isWindows) disconnect(); return; }   // Windows stays connected in the tray, for alerts
    if (!Cloud.info().signedIn) return;
    refresh().then(function () { if (openChat && chatVisible()) loadChat(openChat); Groups.reload(); }); connect(); handleOpen(Native.takeOpen());
  });
  var wasIn = Cloud.info().signedIn;
  Cloud.onChange(function () {
    var on = Cloud.info().signedIn;
    if (on && !wasIn) { F = load(); refresh(); connect(); }
    if (!on && wasIn) { disconnect(); F = empty(); chats = {}; persist(); Groups.reset(); changed(); }
    wasIn = on;
  });

  return { start: start, open: open, shown: shown, redraw: changed, showMe: showMe, mine: mine,
           redrawChat: function () { if (openChat && isOpen('panel-chat')) renderChat(true); }, attention: attention, sendFrom: sendFrom, refresh: refresh, keepBig: keepBig, publish: publish, openChatWith: openChatWith, block: block,
           // for groups.js
           profile: profile, nameOf: nameOf, avatarHtml: avatarHtml, friends: function () { return linksOf('friends'); }, blocked: function () { return linksOf('blocked'); },
           photo: photo, shortWhen: shortWhen, day: day, when: when, showFriend: showFriend, report: report, cardOf: cardOf, uploadShared: uploadShared, counted: counted,
           showShared: showShared, pickRecipe: pickRecipe, tab: tab, setTab: setTab,
           // for mail.js's Activity tab: friend requests waiting, and unread chats (latest first)
           activity: function () { return { requests: linksOf('incoming'), unread: Object.keys(F.unread).filter(function (u) { return F.unread[u]; })
             .map(function (u) { return { uid: u, n: F.unread[u], last: F.last[u] || null }; }).sort(function (a, b) { return ((b.last && b.last.at) || '').localeCompare((a.last && a.last.at) || ''); }) }; } };
})();
