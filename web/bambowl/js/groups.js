/* Groups (1.6.7): up to 5 people chat and share recipes together, shown in the Friends tab above the chats.
   Anyone in a group invites their own Bambowl friends; an invite counts toward the 5 until it is answered. The owner
   (whoever made the group, then the longest-standing member) renames it, removes people or ends it.
   Server: bambowl_groups, bambowl_group_members, bambowl_group_messages and the bambowl_group_* functions
   (supabase/migrations/bambowl_groups.sql). The list comes with Friends.refresh; live updates arrive on friends.js's
   Realtime connection; alerts come from bambowl-push. People, recipe cards and the recipe preview are friends.js's. */
var Groups = (function () {
  var CACHE = 'bambowl_groups_v1', MAX = 300, SIZE = 5;
  var COLORS = ['bamboo', 'persimmon', 'sky', 'grape', 'berry', 'gold'];
  var EMOJI = ['🍲', '🥟', '🍜', '🍣', '🍕', '🍰', '🥗', '🌮',
               '🍛', '🧁', '🍳', '☕'];
  var list = cached(), msgs = {}, shared = {}, openId = null, view = 'chat';
  var $ = function (id) { return document.getElementById(id); };

  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || []; } catch (e) { return []; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(list)); } catch (e) { /* full */ } }
  function me() { return Cloud.uid(); }
  function get(id) { return list.filter(function (g) { return g.id === id; })[0] || null; }
  function joined() { return list.filter(function (g) { return g.role !== 'invited'; }); }
  function invites() { return list.filter(function (g) { return g.role === 'invited'; }); }
  function people(g, withInvites) { return (g.members || []).filter(function (m) { return withInvites || m.status === 'member'; }); }
  function blocked(uid) { return uid !== me() && Friends.blocked().indexOf(uid) >= 0; }
  function first(uid) { return uid === me() ? 'You' : Friends.nameOf(uid).split(' ')[0]; }

  /* ---------- the list (from Friends.refresh) ---------- */
  function setList(rows) {
    var was = openId && get(openId);
    list = rows || []; persist();
    if (was && !get(openId)) { closeAll(); toast('You\u2019re no longer in ' + was.name); }    // removed, or the group ended
    else if (was) { head(get(openId)); if (isOpen('panel-group-info')) renderInfo(); }       // new people, name or owner
  }
  function reset() { list = []; msgs = {}; shared = {}; persist(); }
  /* everyone in my groups (and who invited me): their profiles come with the friends' */
  function memberIds() {
    var ids = {};
    list.forEach(function (g) { people(g, true).forEach(function (m) { ids[m.user_id] = 1; }); if (g.invited_by) ids[g.invited_by] = 1; });
    delete ids[me()];
    return Object.keys(ids);
  }
  /* new group messages (not in muted groups) and invites: part of the count on the Friends button */
  function attention() { return joined().reduce(function (n, g) { return n + (g.muted ? 0 : g.unread || 0); }, 0) + invites().length; }
  function activity(g) { return g.last ? g.last.created_at : g.at || ''; }

  function disc(g, cls) {
    return '<span class="gr-ic gc-' + (COLORS.indexOf(g.color) >= 0 ? g.color : 'bamboo') + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + bbi(g.icon || EMOJI[0]) + '</span>';
  }
  function eventText(m) {
    var who = m.sender === me() ? 'You' : Friends.nameOf(m.sender), b = String(m.body || '');
    if (b === 'created') return who + ' made the group';
    if (b === 'joined') return who + ' joined';
    if (b === 'left') return who + ' left';
    if (b === 'renamed') return who + ' renamed the group';
    if (b.indexOf('removed:') === 0) { var t = b.slice(8); return who + ' removed ' + (t === me() ? 'you' : Friends.nameOf(t)); }
    return '';
  }
  function words(b) { return window.Cosmetics ? Cosmetics.plain(b) : String(b || ''); }
  function lastLine(g) {
    var l = g.last;
    if (!l) return 'Say hi';
    if (l.kind === 'event') return eventText(l);
    return first(l.sender) + ': ' + (l.title ? 'Recipe: ' + l.title : words(l.body));
  }

  /* the Friends tab: invites, then my groups (latest first) */
  function sectionHtml() {
    var inv = invites(), mine = joined().slice().sort(function (a, b) { return activity(b).localeCompare(activity(a)); });
    var html = inv.length ? '<div class="section-row"><h2>Group invites</h2></div>' + inv.map(function (g) {
      return '<div class="list-row fr-row gr-row" data-gid="' + g.id + '">' + disc(g) +
        '<div class="txt"><div class="t1">' + escapeHtml(g.name) + '</div><div class="t2">' +
          escapeHtml((g.invited_by ? Friends.nameOf(g.invited_by) : 'A friend') + ' invited you · ' + people(g).length + ' in it') + '</div></div>' +
        '<div class="fr-btns"><button class="btn btn-sm btn-primary" data-gjoin="' + g.id + '">Join</button>' +
          '<button class="btn btn-sm btn-outline" data-gdecline="' + g.id + '">Decline</button></div></div>';
    }).join('') : '';
    html += '<div class="section-row"><h2>Groups</h2><button class="link" id="gr-new">' + ic('plus') + 'New group</button></div>';
    html += mine.length ? mine.map(function (g) {
      var n = g.unread || 0;
      return '<div class="list-row fr-row gr-row" data-gid="' + g.id + '">' + disc(g) +
        '<div class="txt"><div class="t1">' + escapeHtml(g.name) + (g.muted ? '<span class="fr-family gr-quiet">Muted</span>' : '') + '</div>' +
          '<div class="t2' + (n ? ' unread' : '') + '">' + escapeHtml(lastLine(g)) + '</div></div>' +
        (n ? '<span class="fr-count' + (g.muted ? ' quiet' : '') + '">' + (n > 99 ? '99+' : n) + '</span>' : '') +
        '<span class="fr-when">' + escapeHtml(Friends.shortWhen(activity(g))) + '</span></div>';
    }).join('') : '<p class="fr-empty">Chat and share recipes with up to 4 friends at once.</p>';
    return html;
  }
  function wire(host) {
    var on = function (attr, fn) { host.querySelectorAll('[' + attr + ']').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); fn(b.getAttribute(attr), b); }; }); };
    on('data-gjoin', function (id, b) { answer(id, true, b); });
    on('data-gdecline', function (id, b) { answer(id, false, b); });
    if ($('gr-new')) $('gr-new').onclick = function () { edit(null); };
    host.querySelectorAll('.gr-row').forEach(function (r) {
      r.onclick = function () { var g = get(r.getAttribute('data-gid')); if (g && g.role !== 'invited') openGroup(g.id); };
    });
  }
  function answer(id, yes, btn) {
    var g = get(id), name = g ? g.name : 'the group';
    btn.disabled = true;
    Cloud.rpc('bambowl_group_answer', { g: id, accept: yes }).then(function (r) {
      toast({ joined: 'You joined ' + name, declined: 'Invite declined', cant: 'You can’t join this group', gone: 'This invite has ended' }[r] || 'Done');
      if (r === 'joined' && window.Achievements) Achievements.check(true);      // Group Chef
      return Friends.refresh().then(function () { if (r === 'joined') openGroup(id); });
    }).catch(function (e) { toast(e.message); btn.disabled = false; });
  }

  /* ---------- a group: chat and shared recipes ---------- */
  function visible() { return openId && openStack.length && openStack[openStack.length - 1].id === 'panel-group' && !document.hidden; }
  function openGroup(id) {
    var g = get(id); if (!g || g.role === 'invited') return;
    openId = id; view = 'chat';
    head(g);
    $('group-input').value = ''; count();
    show();
    openPanel('panel-group', function () { openId = null; });
    loadChat(id);
  }
  function head(g) {
    $('group-ic').innerHTML = disc(g, 'sm');
    $('group-title').textContent = g.name;
    var ps = people(g);
    $('group-sub').textContent = ps.map(function (m) { return first(m.user_id); }).join(', ');
  }
  function show() {
    document.querySelectorAll('#group-seg button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    $('panel-group').classList.toggle('gr-recipes', view === 'recipes');
    if (view === 'chat') render(false); else { renderShared(); loadShared(openId); }
  }
  function loadChat(id) {
    return Cloud.rest('GET', 'bambowl_group_messages?select=*&group_id=eq.' + id + '&order=id.desc&limit=80').then(function (rows) {
      msgs[id] = rows.reverse();
      if (openId === id) { if (view === 'chat') render(false); markRead(id); }
    }).catch(function (e) { toast(e.message); });
  }
  function reload() { if (openId && visible()) { var g = get(openId); if (!g || g.role === 'invited') { goBack(); return; } head(g); loadChat(openId); } }
  /* seen: the server is told whenever this group has anything newer than what it knew */
  function markRead(id) {
    Native.clearAlerts('group-' + id);
    var g = get(id); if (!g) return;
    var l = msgs[id] || [], top = l.length ? l[l.length - 1].id : 0;
    if (!g.unread && g.readTo === top) return;
    g.unread = 0; g.readTo = top; persist(); Friends.redraw();
    Cloud.rpc('bambowl_group_read', { g: id }).catch(function () {});
  }
  // a message in the chat style its sender wore when sending it (stamped by the server; never restyled later)
  function bub(m) {
    var mine = m.sender === me();
    if (!window.Cosmetics) return '<div class="bub">' + escapeHtml(m.body) + '</div>';
    var stk = Cosmetics.stickerOf(m.body);                  // a sticker: the picture alone, no bubble
    if (stk) return Cosmetics.stickerMsg(stk) || '<div class="bub">' + escapeHtml(Cosmetics.plain(m.body)) + '</div>';
    return Cosmetics.bubble(m.body, 'bubble' in m ? m.bubble : mine ? Cosmetics.worn('bubble_frame') : Friends.profile(m.sender).equipped_bubble_frame, mine);
  }
  function render(keepScroll) {
    var l = msgs[openId], host = $('group-content'), sc = $('group-scroll');
    var atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
    if (!l) { host.innerHTML = '<p class="fr-empty" style="text-align:center;margin-top:30px;">Loading…</p>'; return; }
    var g = get(openId), lastDay = '', prev = null, html = '';
    l.forEach(function (m) {
      if (blocked(m.sender)) return;                           // people you blocked: nothing of theirs shows
      var d = Friends.day(m.created_at); if (d !== lastDay) { html += '<div class="chat-day">' + d + '</div>'; lastDay = d; prev = null; }
      if (m.kind === 'event') { html += '<div class="gr-event">' + escapeHtml(eventText(m)) + '</div>'; prev = null; return; }
      var mine = m.sender === me(), saved = (m.saved_by || []).length;
      html += '<div class="msg ' + (mine ? 'mine' : 'theirs') + (m.failed ? ' failed' : '') + '" data-gm="' + m.id + '">';
      if (!mine && prev !== m.sender) html += '<div class="gr-who">' + escapeHtml(Friends.nameOf(m.sender)) + '</div>';
      if (m.recipe) {
        html += '<button class="msg-recipe" data-grecipe="' + m.id + '"><span class="ph">' + (m.photo ? '<img decoding="async" alt="" data-photo="' + escapeHtml(m.photo) + '">' : ic('recipe')) + '</span>' +
          '<span class="t">' + escapeHtml(m.recipe.title || 'Recipe') + '</span><span class="m">' +
          (mine ? 'You shared a recipe' + (saved ? ' · Saved by ' + saved : '') : (m.saved_by || []).indexOf(me()) >= 0 ? 'Saved · view' : 'Tap to view and save') + '</span></button>';
        if (m.body) html += bub(m);
      } else html += bub(m);
      html += '<div class="when">' + (m.pending ? 'Sending…' : m.failed ? 'Not sent · tap to retry' : Friends.when(m.created_at)) + '</div></div>';
      prev = m.sender;
    });
    host.innerHTML = html || '<p class="fr-empty" style="text-align:center;margin-top:30px;">Say hi, or share a recipe with ' + escapeHtml(g ? g.name : 'the group') + '.</p>';
    host.querySelectorAll('img[data-photo]').forEach(function (img) { Friends.photo(img.getAttribute('data-photo')).then(function (u) { if (u) img.src = u; else img.parentNode.innerHTML = ic('recipe'); }); });
    host.querySelectorAll('[data-grecipe]').forEach(function (b) { b.onclick = function () { var m = find(b.getAttribute('data-grecipe')); if (m) view1(m); }; });
    host.querySelectorAll('.msg[data-gm]').forEach(function (el) {
      var m = find(el.getAttribute('data-gm'));
      if (m && m.failed) el.onclick = function () { l.splice(l.indexOf(m), 1); post(openId, m.out); };
      el.addEventListener('contextmenu', function (e) { if (m && !m.pending && !m.failed) { e.preventDefault(); options(m, el); } });   // a long press
    });
    if (!keepScroll || atEnd) sc.scrollTop = sc.scrollHeight;
  }
  function find(id) { return (msgs[openId] || []).concat(shared[openId] || []).filter(function (m) { return String(m.id) === String(id); })[0]; }
  /* a long press on a message: take it back (yours, or anything if you're the owner), or report who sent it */
  function options(m, el) {
    var g = get(openId), items = [];
    if (m.sender === me() || (g && g.role === 'owner')) items.push({ label: m.recipe ? 'Remove from the group' : 'Remove message', icon: 'trash', danger: true, onClick: function () { unsend(m); } });
    if (m.sender !== me()) items.push({ label: 'Report ' + Friends.nameOf(m.sender), icon: 'flag', onClick: function () { Friends.report(m.sender, el, { context: 'group', ref: m.group_id }); } });
    if (items.length) openContextMenu(el, items);
  }
  function unsend(m) {
    var id = openId;
    confirmDialog(m.recipe ? 'Remove this recipe?' : 'Remove this message?', 'It goes for everyone in the group. Anyone who already saved the recipe keeps their copy.', 'Remove', function () {
      Cloud.rpc('bambowl_group_unsend', { msg: m.id }).then(function () { drop(m.id); if (openId === id) show(); return Friends.refresh(); }, function (e) { toast(e.message); });
    });
  }
  function drop(mid) {
    Object.keys(msgs).forEach(function (k) { msgs[k] = msgs[k].filter(function (x) { return x.id !== mid; }); });
    Object.keys(shared).forEach(function (k) { shared[k] = shared[k].filter(function (x) { return x.id !== mid; }); });
  }
  /* a recipe someone shared: the preview (friends.js), then Save */
  function view1(m) {
    var g = get(m.group_id);
    Friends.showShared(m, { from: (m.sender === me() ? 'You shared this' : 'Shared by ' + Friends.nameOf(m.sender)) + (g ? ' in ' + g.name : ''),
                           onSaved: function () { if (openId === m.group_id) show(); } });
  }

  /* the Recipes view: everything shared in the group, newest first */
  function loadShared(id) {
    return Cloud.rest('GET', 'bambowl_group_messages?select=id,group_id,sender,recipe,photo,saved_by,created_at&group_id=eq.' + id + '&recipe=not.is.null&order=id.desc&limit=100').then(function (rows) {
      shared[id] = rows;
      if (openId === id && view === 'recipes') renderShared();
    }).catch(function (e) { toast(e.message); });
  }
  function renderShared() {
    var l = (shared[openId] || []).filter(function (m) { return !blocked(m.sender); }), host = $('group-content');
    host.innerHTML = '<button class="btn btn-outline gr-share" id="gr-share">' + ic('plus') + 'Share a recipe</button>' +
      (!shared[openId] ? '<p class="fr-empty" style="text-align:center;margin-top:20px;">Loading…</p>' :
       l.length ? l.map(function (m) {
         var n = (m.saved_by || []).length;
         return '<div class="list-row" data-grecipe="' + m.id + '"><div class="fr-thumb">' + (m.photo ? '<img decoding="async" alt="" data-photo="' + escapeHtml(m.photo) + '">' : ic('recipe')) + '</div>' +
           '<div class="txt"><div class="t1">' + escapeHtml(m.recipe.title || 'Recipe') + '</div><div class="t2">' +
             escapeHtml(first(m.sender) + ' · ' + Friends.shortWhen(m.created_at) + (n ? ' · Saved by ' + n : '')) + '</div></div><div class="chev">' + ic('chevR') + '</div></div>';
       }).join('') : '<p class="fr-empty" style="text-align:center;margin-top:20px;">No recipes shared yet. Share your first one!</p>');
    host.querySelectorAll('img[data-photo]').forEach(function (img) { Friends.photo(img.getAttribute('data-photo')).then(function (u) { if (u) img.src = u; else img.parentNode.innerHTML = ic('recipe'); }); });
    host.querySelectorAll('[data-grecipe]').forEach(function (r) {
      r.onclick = function () { var m = find(r.getAttribute('data-grecipe')); if (m) view1(m); };
      r.addEventListener('contextmenu', function (e) { var m = find(r.getAttribute('data-grecipe')); if (m) { e.preventDefault(); options(m, r); } });
    });
    $('gr-share').onclick = share;
    $('group-scroll').scrollTop = 0;
  }

  /* ---------- sending ---------- */
  function count() {
    var n = $('group-input').value.length;
    $('group-count').textContent = n > MAX - 60 ? (MAX - n) + ' left' : '';
    $('group-send').disabled = !$('group-input').value.trim();
    autoGrow($('group-input'));
  }
  /* shown at once, replaced by the saved one */
  function post(id, out) {
    var temp = { id: 't' + Date.now(), group_id: id, sender: me(), kind: 'chat', body: out.body || null, recipe: out.recipe || null, photo: out.photo || null,
                 saved_by: [], created_at: new Date().toISOString(), pending: true, out: out };
    (msgs[id] = msgs[id] || []).push(temp);
    if (openId === id && view === 'chat') render(false);
    return Cloud.rpc('bambowl_group_send', Object.assign({ g: id }, out)).then(function (row) {
      var l = msgs[id], i = l.indexOf(temp);
      if (l.some(function (m) { return m.id === row.id; })) l.splice(i, 1); else l[i] = row;   // the live update got here first
      noteLast(row);
      if (row.recipe && shared[id]) shared[id].unshift(row);
      if (openId === id) { if (view === 'chat') render(false); else renderShared(); }
      return row;
    }, function (e) {
      temp.pending = false; temp.failed = true;
      if (openId === id && view === 'chat') render(false);
      toast(/not in this group/.test(e.message) ? 'You’re no longer in this group' : 'Not sent. Check your connection.');
      throw e;
    });
  }
  function noteLast(m) {
    var g = get(m.group_id); if (!g) return;
    if (g.last && g.last.id >= m.id) return;
    g.last = { id: m.id, sender: m.sender, kind: m.kind, body: m.body, title: m.recipe ? m.recipe.title : null, created_at: m.created_at };
    if (m.sender === me()) g.readTo = m.id;
    persist(); Friends.redraw();
  }
  function sendText() {
    var t = $('group-input').value.trim().slice(0, MAX); if (!t || !openId) return;
    $('group-input').value = ''; count();
    $('group-input').focus();                               // the keyboard stays up for the next message
    Fx.play('send'); post(openId, { body: t }).catch(function () {});
  }
  /* one of my recipes, with a small copy of its photo (kept while it's shared in the group) */
  function share() {
    var id = openId;
    Friends.pickRecipe(function (r) {
      toast('Sharing “' + (r.title || 'your recipe') + '”…');
      Friends.uploadShared(r, 'g').then(function (path) { return post(id, { recipe: Friends.cardOf(r), photo: path }); })
        .then(function () { Friends.counted(); toast('Shared with the group'); }, function () {});
    });
  }

  /* ---------- live (from friends.js) ---------- */
  function live(d) {
    if (d.table === 'bambowl_group_members') { Friends.refresh(); return; }   // invited, removed, made owner
    if (d.type === 'DELETE') {
      var gone = d.old_record && d.old_record.id;
      if (gone) { drop(gone); if (openId) show(); Friends.refresh(); }
      return;
    }
    var m = d.record; if (!m || !m.id) return;
    var g = get(m.group_id), l = msgs[m.group_id];
    var s = shared[m.group_id], j = s ? s.findIndex(function (x) { return x.id === m.id; }) : -1;
    if (l) { var i = l.findIndex(function (x) { return x.id === m.id; }); if (i >= 0) l[i] = m = Friends.keepBig(l[i], m); else if (d.type === 'INSERT') l.push(m); }
    if (j >= 0) m = Friends.keepBig(s[j], m);                 // an update's notice leaves a long recipe out (see Friends.keepBig)
    if (s && m.recipe) { if (j >= 0) s[j] = m; else if (d.type === 'INSERT') s.unshift(m); }
    if (d.type === 'INSERT') {
      if (!g || m.kind === 'event') Friends.refresh();       // someone joined, left or renamed the group
      if (g) {
        var fresh = !g.last || m.id > g.last.id;               // a refresh may have counted it already
        noteLast(m);
        if (fresh && m.sender !== me() && m.kind === 'chat' && !blocked(m.sender)) {
          if (openId === m.group_id && visible()) markRead(m.group_id);
          else {
            g.unread = (g.unread || 0) + 1; persist();
            if (!g.muted) Fx.play('message'), toastAction(g.name + ' · ' + first(m.sender) + ': ' + (m.recipe ? 'shared a recipe' : words(m.body)), 'Open', function () { while (goBack()) { /* back to the main screens */ } openGroup(m.group_id); });
          }
        }
      }
    }
    if (openId === m.group_id) { if (g) head(g); if (view === 'chat') render(true); else renderShared(); }
    Friends.redraw();
  }

  /* ---------- group info: people, invites, mute, leave ---------- */
  function info() { renderInfo(); openPanel('panel-group-info'); }
  function renderInfo() {
    var g = get(openId); if (!g) return;
    var owner = g.role === 'owner', all = people(g, true), room = SIZE - all.length;
    $('ginfo-content').innerHTML =
      '<div class="fr-head">' + disc(g, 'big') + '<div class="n">' + escapeHtml(g.name) + '</div>' +
        '<div class="fr-about">' + people(g).length + ' of ' + SIZE + ' people' + (all.length > people(g).length ? ' · ' + (all.length - people(g).length) + ' invited' : '') + '</div>' +
        (owner ? '<button class="level-chip" id="gi-edit">' + ic('edit') + 'Edit name, icon and colour</button>' : '') + '</div>' +
      '<div class="section-row" style="margin-top:0;"><h2>People</h2></div>' +
      all.map(function (m) {
        var you = m.user_id === me(), p = you ? Friends.mine() : Friends.profile(m.user_id), canGo = !you && (owner || (m.status === 'invited' && m.invited_by === me()));
        var sub = m.role === 'owner' ? 'Owner' : m.status === 'invited' ? 'Invited' : 'Member';
        return '<div class="list-row fr-row" data-guser="' + m.user_id + '">' + Friends.avatarHtml(p) +
          '<div class="txt"><div class="t1">' + escapeHtml(you ? 'You' : Friends.nameOf(m.user_id)) + '</div><div class="t2">' + sub + '</div></div>' +
          (canGo ? '<button class="btn btn-sm btn-outline" data-gremove="' + m.user_id + '">' + (m.status === 'invited' ? 'Cancel invite' : 'Remove') + '</button>' : '') +
          (you ? '' : '<button class="iconbtn gr-more" data-gmore="' + m.user_id + '" aria-label="More for ' + escapeHtml(Friends.nameOf(m.user_id)) + '">' + ic('more') + '</button>') + '</div>';
      }).join('') +
      (room > 0 ? '<button class="btn btn-primary" id="gi-invite" style="margin:14px 0 4px;">' + ic('plus') + 'Invite friends</button>' :
                  '<p class="fr-note">The group is full (5 of 5).</p>') +
      '<div class="formrow" style="margin-top:10px;"><div class="lab">Mute<div class="sub">No alerts and no count on the Friends button. New messages still show here.</div></div>' +
        '<button class="switch' + (g.muted ? ' on' : '') + '" id="gi-mute" aria-label="Mute"></button></div>' +
      '<button class="btn btn-outline" id="gi-leave" style="margin-top:18px;">Leave group</button>' +
      (owner ? '<button class="btn btn-danger" id="gi-close" style="margin-top:10px;">End group for everyone</button>' : '') +
      '<p class="fr-note">' + Info.btn('group-privacy', 'Who sees what') + ' Who sees what in a group</p>';
    Info.set('group-privacy', 'People in a group see each other’s name, picture, level and badges, everything said in the group and the recipes shared in it. Never anyone’s other recipes.', 'In a group');
    if ($('gi-edit')) $('gi-edit').onclick = function () { edit(g.id); };
    if ($('gi-invite')) $('gi-invite').onclick = invite;
    $('ginfo-content').querySelectorAll('[data-guser]').forEach(function (r) {
      r.onclick = function (e) { var u = r.getAttribute('data-guser'); if (e.target.closest('button') || u === me()) return; Friends.showFriend(u); };
    });
    $('ginfo-content').querySelectorAll('[data-gmore]').forEach(function (b) {      // report or block someone in the group
      b.onclick = function (e) {
        e.stopPropagation();
        var u = b.getAttribute('data-gmore'), items = [{ label: 'View profile', icon: 'user', onClick: function () { Friends.showFriend(u); } },
          { label: 'Report ' + Friends.nameOf(u), icon: 'flag', onClick: function () { Friends.report(u, b, { context: 'group', ref: g.id }); } }];
        if (Friends.blocked().indexOf(u) < 0) items.push({ label: 'Block ' + Friends.nameOf(u), icon: 'block', danger: true, onClick: function () { Friends.block(u); } });
        openContextMenu(b, items);
      };
    });
    $('ginfo-content').querySelectorAll('[data-gremove]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var u = b.getAttribute('data-gremove'), invited = people(g, true).some(function (m) { return m.user_id === u && m.status === 'invited'; });
        var go = function () { Cloud.rpc('bambowl_group_remove', { g: g.id, other: u }).then(Friends.refresh).then(after, function (e2) { toast(e2.message); }); };
        if (invited) go();
        else confirmDialog('Remove ' + Friends.nameOf(u) + '?', 'They leave ' + g.name + ' and can no longer see its chat or recipes. Recipes they saved stay theirs.', 'Remove', go);
      };
    });
    $('gi-mute').onclick = function () {
      var b = this, on = !g.muted; b.disabled = true;
      Cloud.rpc('bambowl_group_mute', { g: g.id, muted: on }).then(function () { g.muted = on; persist(); Friends.redraw(); renderInfo(); toast(on ? 'Muted' : 'Alerts are on'); },
        function (e) { toast(e.message); b.disabled = false; });
    };
    $('gi-leave').onclick = function () {
      var alone = people(g).length === 1;
      confirmDialog('Leave ' + g.name + '?', alone ? 'You’re the last one here, so the group ends: its chat and shared recipes go.' :
        owner ? 'The person who has been in the group longest becomes its owner.' : 'You can come back if someone invites you again.', 'Leave', function () {
        Cloud.rpc('bambowl_group_leave', { g: g.id }).then(function () { closeAll(); toast('You left ' + g.name); return Friends.refresh(); }, function (e) { toast(e.message); });
      });
    };
    if ($('gi-close')) $('gi-close').onclick = function () {
      confirmDialog('End ' + g.name + '?', 'Its chat and shared recipes go for everyone. This can’t be undone. Recipes people saved stay theirs.', 'End group', function () {
        Cloud.rpc('bambowl_group_close', { g: g.id }).then(function () { closeAll(); toast('Group ended'); return Friends.refresh(); }, function (e) { toast(e.message); });
      });
    };
  }
  function after() { var g = get(openId); if (!g) { closeAll(); return; } head(g); if (isOpen('panel-group-info')) renderInfo(); }
  function isOpen(id) { return $(id).classList.contains('open'); }
  function closeAll() { var n = 0; while ((isOpen('panel-group') || isOpen('panel-group-info') || isOpen('panel-group-edit') || isOpen('panel-group-invite')) && n++ < 8) goBack(); }

  /* ---------- pick friends (new group, invite) ---------- */
  function pickerHtml(ids, max) {
    if (!ids.length) return '<p class="fr-empty">No friends to invite yet. Add friends in the Friends tab first.</p>';
    return '<p class="fr-note gr-pick-note" style="margin:0 2px 6px;">Up to ' + max + (max === 1 ? ' friend' : ' friends') + '.</p>' + ids.map(function (u) {
      return '<button class="list-row gr-pick" data-pick="' + u + '">' + Friends.avatarHtml(Friends.profile(u)) +
        '<span class="txt"><span class="t1">' + escapeHtml(Friends.nameOf(u)) + '</span></span><span class="gr-check">' + ic('check') + '</span></button>';
    }).join('');
  }
  function wirePicker(host, max, picked) {
    host.querySelectorAll('[data-pick]').forEach(function (b) {
      b.onclick = function () {
        var u = b.getAttribute('data-pick'), i = picked.indexOf(u);
        if (i >= 0) picked.splice(i, 1);
        else if (picked.length >= max) { toast(max ? 'A group has up to ' + SIZE + ' people' : 'The group is full'); return; }
        else picked.push(u);
        b.classList.toggle('on', picked.indexOf(u) >= 0);
      };
    });
  }
  function byName(a, b) { return Friends.nameOf(a).localeCompare(Friends.nameOf(b)); }

  /* new group (id null) or the owner's edit */
  function edit(id) {
    var g = id ? get(id) : null, icon = g ? g.icon : EMOJI[0], color = g ? g.color : COLORS[0], picked = [];
    var friends = Friends.friends().slice().sort(byName);
    $('gedit-title').textContent = g ? 'Edit group' : 'New group';
    $('gedit-save').textContent = g ? 'Save' : 'Create group';
    $('gedit-content').innerHTML =
      '<div class="gr-preview" id="ge-preview"></div>' +
      '<div class="field"><label for="ge-name">Name</label><input type="text" id="ge-name" maxlength="24" placeholder="Family dinners" value="' + escapeHtml(g ? g.name : '') + '"></div>' +
      '<div class="field"><label>Icon</label><div class="gr-emojis">' + EMOJI.map(function (e) { return '<button class="gr-emoji" data-emoji="' + e + '">' + bbi(e) + '</button>'; }).join('') + '</div></div>' +
      '<div class="field"><label>Colour</label><div class="gr-colors">' + COLORS.map(function (c) { return '<button class="gr-color gc-' + c + '" data-color="' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div></div>' +
      (g ? '' : '<div class="section-row"><h2>Invite friends</h2></div><div id="ge-pick">' + pickerHtml(friends, SIZE - 1) + '</div>') +
      '<div style="height:80px"></div>';
    var paint = function () {
      $('ge-preview').innerHTML = disc({ icon: icon, color: color }, 'big');
      document.querySelectorAll('#gedit-content [data-emoji]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-emoji') === icon); });
      document.querySelectorAll('#gedit-content [data-color]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-color') === color); });
    };
    document.querySelectorAll('#gedit-content [data-emoji]').forEach(function (b) { b.onclick = function () { icon = b.getAttribute('data-emoji'); paint(); }; });
    document.querySelectorAll('#gedit-content [data-color]').forEach(function (b) { b.onclick = function () { color = b.getAttribute('data-color'); paint(); }; });
    if (!g) wirePicker($('ge-pick'), SIZE - 1, picked);
    paint();
    $('gedit-save').disabled = false;
    $('gedit-save').onclick = function () {
      var name = $('ge-name').value.trim().replace(/\s+/g, ' '), btn = this;
      if (name.length < 2) { toast('Give the group a name (2 to 24 characters)'); $('ge-name').focus(); return; }
      btn.disabled = true;
      var done = g ? Cloud.rpc('bambowl_group_edit', { g: g.id, name: name, icon: icon, color: color }).then(function () { return g.id; })
                   : Cloud.rpc('bambowl_group_create', { name: name, icon: icon, color: color, invite: picked });
      done.then(function (gid) {
        return Friends.refresh().then(function () {
          goBack();
          if (g) { toast('Saved'); after(); }
          else { toast(picked.length ? 'Group made. Your friends were invited.' : 'Group made. Invite friends any time.'); openGroup(gid); if (window.Achievements) Achievements.check(true); }
        });
      }, function (e) { toast(e.message); btn.disabled = false; });
    };
    openPanel('panel-group-edit');
    if (!g) setTimeout(function () { $('ge-name').focus(); }, 250);
  }

  /* invite more friends to the open group */
  function invite() {
    var g = get(openId); if (!g) return;
    var inIt = people(g, true).map(function (m) { return m.user_id; });
    var ids = Friends.friends().filter(function (u) { return inIt.indexOf(u) < 0; }).sort(byName), room = SIZE - inIt.length, picked = [];
    $('ginv-content').innerHTML = '<p class="panel-intro">They’ll see the invite in their Friends tab. Each invite holds a place until it’s answered.</p>' + pickerHtml(ids, room);
    wirePicker($('ginv-content'), room, picked);
    $('ginv-send').disabled = false;
    $('ginv-send').onclick = function () {
      if (!picked.length) { toast('Pick at least one friend'); return; }
      var btn = this; btn.disabled = true;
      Cloud.rpc('bambowl_group_invite', { g: g.id, people: picked }).then(function (r) {
        var skipped = (r && r.skipped) || [], why = { already: 'is already in it', full: 'didn’t fit: the group is full', not_friend: 'isn’t your friend', cant: 'can’t be invited' };
        toast(r.invited ? 'Invited ' + r.invited + (skipped.length ? '. ' + Friends.nameOf(skipped[0].user_id) + ' ' + why[skipped[0].why] : '') :
              skipped.length ? Friends.nameOf(skipped[0].user_id) + ' ' + why[skipped[0].why] : 'Nobody was invited');
        return Friends.refresh().then(function () { goBack(); after(); });
      }, function (e) { toast(e.message); btn.disabled = false; });
    };
    openPanel('panel-group-invite');
  }

  /* ---------- wiring ---------- */
  $('group-input').addEventListener('input', count);
  $('group-input').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } });
  $('group-send').addEventListener('mousedown', function (e) { e.preventDefault(); });   // tapping Send keeps the keyboard up
  $('group-send').addEventListener('click', sendText);
  $('group-recipe').addEventListener('click', share);
  $('group-sticker').addEventListener('click', function () { var to = openId; if (to && window.Cosmetics) Cosmetics.pickSticker(function (b) { post(to, { body: b }).catch(function () {}); }); });
  $('group-who').addEventListener('click', info);
  $('group-info').addEventListener('click', info);
  document.querySelectorAll('#group-seg button').forEach(function (b) { b.addEventListener('click', function () { view = b.getAttribute('data-view'); show(); }); });
  $('group-send').innerHTML = ic('send'); $('group-recipe').innerHTML = ic('recipe'); $('group-sticker').innerHTML = ic('sticker'); $('group-info').innerHTML = ic('more');

  return { setList: setList, reset: reset, memberIds: memberIds, attention: attention, sectionHtml: sectionHtml, wire: wire, answer: answer,
           activity: function () { return { invites: invites(), unread: joined().filter(function (g) { return g.unread && !g.muted; }) }; },
           live: live, openGroup: openGroup, reload: reload, list: function () { return list; },
           redrawChat: function () { if (openId && isOpen('panel-group')) render(true); } };
})();
