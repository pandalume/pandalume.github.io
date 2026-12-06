/* The friends' newsfeed (1.6.8), a tab inside Friends: friends openly post what they cooked or share a recipe, and only
   their friends see it. A post: words (up to 500 characters), up to 4 photos (shrunk before upload) and/or one recipe
   card friends can save. Friends react with one reaction each (one React button opens the picker; a post shows its top
   three kinds and the total) and leave short comments; the author can edit or delete their post and delete any comment
   on it. A comment alerts the author (bambowl-push).
   Server: bambowl_posts, bambowl_post_reactions, bambowl_post_comments and the bambowl_post_* / bambowl_feed functions
   (supabase/migrations/bambowl_feed.sql); photos in the private "feed" bucket (feed/<author>/…). */
var Feed = (function () {
  var MAX_BODY = 500, MAX_COMMENT = 300, MAX_PHOTOS = 4, PAGE = 15, SEEN = 'bambowl_feed_seen';
  var REACTS = [['like', '👍', 'Like'], ['love', '💚', 'Love it'], ['yum', '😋', 'Yum'], ['drool', '🤤', 'Drooling'], ['fire', '🔥', 'Fire'],
    ['clap', '👏', 'Well done'], ['haha', '😂', 'Haha'], ['wow', '😮', 'Wow'], ['hearteyes', '😍', 'Gorgeous'], ['hundred', '💯', 'Perfect'],
    ['party', '🎉', 'Celebrate'], ['thanks', '🙏', 'Thanks'], ['star', '🌟', 'Star'], ['strong', '💪', 'Strong'], ['aww', '🥺', 'Aww'], ['chef', '👨‍🍳', 'Chef’s kiss']];
  var EMOJI = {}, LABEL = {}; REACTS.forEach(function (r) { EMOJI[r[0]] = r[1]; LABEL[r[0]] = r[2]; });
  var F = { posts: [], loaded: false, loading: null, end: false, newest: 0 };
  var openPost = null, comments = {}, draft = null;
  /* draft: {edit: post id or null, body, photos: [{path} kept | {data} new], pending: photos being prepared,
     recipe: {card, title, path} kept | {card, title, data, fresh} new | null} */

  function $(id) { return document.getElementById(id); }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function me() { return Cloud.uid(); }
  function seen() { try { return +localStorage.getItem(SEEN) || 0; } catch (e) { return 0; } }
  function markSeen() { var n = F.posts.length ? F.posts[0].id : 0; if (n > seen()) { try { localStorage.setItem(SEEN, String(n)); } catch (e) { /* full */ } } }
  /* new friends' posts since the feed was last looked at (the dot on the Feed tab) */
  function fresh() { return F.newest > seen(); }
  function who(uid) { return uid === me() ? Friends.mine() : Friends.profile(uid); }
  function nameOf(uid) { return uid === me() ? (state.profile.name || 'You') : Friends.nameOf(uid); }
  var urls = {};      // feed photos already loaded (path -> blob url), so a redraw shows them at once, without a blink
  function img(path) { return '<img decoding="async" alt="" data-fdsrc="' + escapeHtml(path) + '"' + (urls[path] ? ' src="' + urls[path] + '"' : '') + '>'; }
  function get(id) { return F.posts.filter(function (p) { return String(p.id) === String(id); })[0] || null; }

  /* ---------- loading ---------- */
  function load(more) {
    if (!Cloud.info().signedIn) return Promise.resolve();
    if (F.loading) return F.loading;
    var before = more && F.posts.length ? F.posts[F.posts.length - 1].id : null;
    F.loading = Cloud.rpc('bambowl_feed', { before: before, lim: PAGE }).then(function (rows) {
      rows = rows || [];
      F.posts = more ? F.posts.concat(rows) : rows;
      F.end = rows.length < PAGE; F.loaded = true;
      var theirs = F.posts.filter(function (p) { return p.author !== me(); });
      if (theirs.length) F.newest = Math.max(F.newest, theirs[0].id);
    }).catch(function (e) { if (!F.loaded) F.error = e.message || 'offline'; }).finally(function () { F.loading = null; redraw(); });
    return F.loading;
  }
  /* just checks for new friends' posts (for the dot), without showing the feed */
  function peek() {
    if (!Cloud.info().signedIn) return Promise.resolve();
    return Cloud.rpc('bambowl_feed', { before: null, lim: 5 }).then(function (rows) {
      var t = (rows || []).filter(function (p) { return p.author !== me(); })[0];
      if (t && t.id > F.newest) { F.newest = t.id; Friends.redraw(); }
    }).catch(function () {});
  }

  /* ---------- drawing ---------- */
  function photosHtml(p) {
    var ph = p.photos || []; if (!ph.length) return '';
    return '<div class="fd-photos n' + Math.min(ph.length, 4) + '">' + ph.map(function (path, i) {
      return '<button class="fd-photo" data-pv="' + p.id + ':' + i + '" aria-label="Photo ' + (i + 1) + '">' + img(path) + '</button>';
    }).join('') + '</div>';
  }
  function recipeHtml(p) {
    if (!p.recipe) return '';
    var r = p.recipe, mins = (r.prepMin || 0) + (r.cookMin || 0);
    return '<button class="fd-recipe" data-recipe="' + p.id + '"><span class="fr-thumb">' + (p.recipe_photo ? img(p.recipe_photo) : ic('recipe')) + '</span>' +
      '<span class="txt"><span class="t1">' + escapeHtml(r.title || 'Recipe') + '</span><span class="t2">' +
      escapeHtml([(function (n) { return n + (n === 1 ? ' ingredient' : ' ingredients'); })((r.ingredients || []).filter(function (x) { return x.type !== 'heading'; }).length), mins ? fmtMin(mins) : ''].filter(Boolean).join(' · ')) +
      '</span></span><span class="go">View ' + ic('chevR') + '</span></button>';
  }
  /* under a post: the top three kinds of reaction and how many in all (tap: who reacted) and the comment count, then the
     React and Comment buttons */
  function reactsHtml(p) {
    var counts = p.reactions || {}, kinds = Object.keys(counts).filter(function (k) { return EMOJI[k] && counts[k] > 0; })
      .sort(function (a, b) { return counts[b] - counts[a] || (p.mine === b) - (p.mine === a); });
    var total = kinds.reduce(function (n, k) { return n + counts[k]; }, 0), nc = +p.comments || 0;
    var sum = total || nc ? '<div class="fd-sum">' +
      (total ? '<button class="fd-sum-r" data-reactors="' + p.id + '" aria-label="' + total + (total === 1 ? ' reaction' : ' reactions') + ', see who">' +
        '<span class="fd-emos">' + kinds.slice(0, 3).map(function (k) { return '<i>' + EMOJI[k] + '</i>'; }).join('') + (kinds.length > 3 ? '<b>…</b>' : '') + '</span>' +
        '<span class="n">' + total + '</span></button>' : '<span></span>') +
      (nc ? '<button class="fd-sum-c" data-open="' + p.id + '">' + nc + (nc === 1 ? ' comment' : ' comments') + '</button>' : '') + '</div>' : '';
    var my = p.mine && EMOJI[p.mine];
    return '<div class="fd-rx">' + sum + '<div class="fd-acts">' +
      '<button class="fd-act' + (my ? ' on' : '') + (popped === p.id ? ' pop' : '') + '" data-pick="' + p.id + '" aria-haspopup="true" aria-label="' +
        (my ? 'Your reaction: ' + LABEL[p.mine] + '. Change it' : 'React') + '">' +
        (my ? '<span class="e">' + my + '</span>' + escapeHtml(LABEL[p.mine]) : ic('smile') + 'React') + '</button>' +
      '<button class="fd-act" data-open="' + p.id + '">' + ic('chat') + 'Comment</button></div></div>';
  }
  /* after a reaction: only that post's reaction and comment lines are redrawn (photos and frames stay as they are) */
  function redrawReacts(p) {
    document.querySelectorAll('.fd-post[data-post="' + p.id + '"] .fd-rx').forEach(function (el) {
      var t = document.createElement('div'); t.innerHTML = reactsHtml(p);
      var fresh = t.firstChild; el.parentNode.replaceChild(fresh, el); wireCards(fresh);
    });
  }
  function cardHtml(p, full) {
    var mine = p.author === me();
    return '<article class="fd-post" data-post="' + p.id + '">' +
      '<header class="fd-head"><button class="fd-av" data-person="' + p.author + '">' + Friends.avatarHtml(who(p.author), 'fd') + '</button>' +
        '<div class="txt"><div class="t1">' + escapeHtml(nameOf(p.author)) + '</div><div class="t2">' + escapeHtml(Friends.shortWhen(p.created_at)) + (p.edited_at ? ' · Edited' : '') + '</div></div>' +
        '<button class="iconbtn fd-more" data-more="' + p.id + '" aria-label="' + (mine ? 'Post options' : 'More') + '">' + ic('more') + '</button></header>' +
      (p.body ? '<div class="fd-body' + (full ? '' : ' clamp') + '">' + escapeHtml(p.body) + '</div>' : '') +
      photosHtml(p) + recipeHtml(p) + reactsHtml(p) +
    '</article>';
  }
  function composerHtml() {
    return '<button class="fd-compose" id="fd-new">' + Friends.avatarHtml(Friends.mine(), 'fd') +
      '<span class="ph">What did you cook today?</span><span class="cam">' + ic('camera') + '</span></button>';
  }
  /* the Feed tab's content (drawn inside Friends) */
  function html() {
    if (!F.loaded) {
      if (!F.loading) load();
      return composerHtml() + (F.error ? '<p class="fr-empty">Couldn’t load the feed. Check your connection.</p><button class="btn btn-outline" id="fd-retry">Try again</button>'
        : '<div class="fd-loading">' + [0, 1].map(function () { return '<div class="fd-ghost"></div>'; }).join('') + '</div>');
    }
    var list = F.posts;
    return composerHtml() + (list.length ? list.map(function (p) { return cardHtml(p); }).join('') +
      (F.end ? '<p class="fd-end">You’re all caught up</p>' : '<button class="btn btn-outline fd-more-btn" id="fd-older">Show older posts</button>')
      : '<div class="fd-empty"><div class="big">🍜</div><p>No posts yet. Share what you cooked: your friends will see it here, and you’ll see theirs.</p>' +
        (Friends.friends().length ? '' : '<p class="fd-hint">Add friends in the Friends tab first.</p>') + '</div>');
  }
  function wire(host) {
    if ($('fd-new')) $('fd-new').onclick = function () { compose(); };
    if ($('fd-retry')) $('fd-retry').onclick = function () { F.error = null; load(); redraw(); };
    if ($('fd-older')) $('fd-older').onclick = function () { $('fd-older').disabled = true; load(true); };
    wireCards(host);
    markSeen();
  }
  function wireCards(host) {
    host.querySelectorAll('img[data-fdsrc]').forEach(function (el) {
      if (el.getAttribute('src')) return;
      var path = el.getAttribute('data-fdsrc');
      Friends.photo(path).then(function (u) { if (u) { urls[path] = u; el.src = u; } else el.classList.add('gone'); });
    });
    var on = function (attr, fn) { host.querySelectorAll('[' + attr + ']').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); fn(b.getAttribute(attr), b); }; }); };
    on('data-pick', function (id, b) { picker(id, b); });
    on('data-open', function (id) { show(id, true); });
    on('data-reactors', function (id) { reactors(id); });
    on('data-recipe', function (id) { recipe(id); });
    on('data-more', function (id, b) { more(id, b); });
    on('data-person', function (u) { if (u === me()) Friends.showMe(); else Friends.showFriend(u); });
    on('data-pv', function (v) { var a = v.split(':'); viewPhotos(a[0], +a[1]); });
    host.querySelectorAll('.fd-body.clamp').forEach(function (b) { b.onclick = function () { show(b.closest('[data-post]').getAttribute('data-post')); }; });
  }
  function redraw() {
    if (typeof currentTab !== 'undefined' && currentTab === 'friends' && Friends.tab() === 'feed') Friends.redraw();
    if (openPost && isOpen('panel-post')) renderPost();
  }

  /* ---------- reactions ---------- */
  var popped = null, pick = null;
  function react(id, emoji) {
    var p = get(id); if (!p) return;
    var was = p.mine, now = was === emoji ? null : emoji, c = p.reactions = Object.assign({}, p.reactions || {});
    if (was) { c[was] = (c[was] || 1) - 1; if (!c[was]) delete c[was]; }
    if (now) c[now] = (c[now] || 0) + 1;
    p.mine = now; popped = now ? p.id : null; if (now) Fx.play('pop'); redrawReacts(p); popped = null;
    Cloud.rpc('bambowl_post_react', { post: p.id, emoji: now }).catch(function () {
      p.mine = was; toast('Couldn’t react. Check your connection.'); load();
    });
  }
  /* the reaction picker: every reaction in a bubble over the React button; tapping yours again takes it back */
  function picker(id, anchor) {
    var p = get(id); if (!p) return;
    closePicker(true);
    var app = document.getElementById('app'), ar = app.getBoundingClientRect(), br = anchor.getBoundingClientRect();
    var back = document.createElement('div'); back.className = 'fd-pick-back';
    var box = document.createElement('div'); box.className = 'fd-pick'; box.setAttribute('role', 'menu');
    box.innerHTML = '<div class="fd-pick-grid">' + REACTS.map(function (r, i) {
      return '<button role="menuitem" class="' + (p.mine === r[0] ? 'on' : '') + '" data-k="' + r[0] + '" aria-label="' + r[2] +
        (p.mine === r[0] ? ' (yours: tap to remove)' : '') + '" style="--d:' + (i % 8) * 16 + 'ms">' + r[1] + '</button>';
    }).join('') + '</div><div class="fd-pick-label">' + (p.mine ? 'Tap ' + EMOJI[p.mine] + ' again to remove it' : 'Choose a reaction') + '</div>';
    back.style.zIndex = box.style.zIndex = 60;
    app.appendChild(back); app.appendChild(box);
    var w = box.offsetWidth, h = box.offsetHeight;
    var left = Math.max(8, Math.min(br.left - ar.left - 4, ar.width - w - 8)), top = br.top - ar.top - h - 8, below = top < 8;
    if (below) top = br.bottom - ar.top + 8;
    box.style.left = left + 'px'; box.style.top = top + 'px';
    box.style.transformOrigin = Math.max(20, Math.min(w - 20, br.left - ar.left - left + 40)) + 'px ' + (below ? '0' : '100%');
    box.getBoundingClientRect();     // start from the closed look, then open
    back.classList.add('open'); box.classList.add('open');
    pick = { back: back, box: box };
    pushHistoryFrame('fd-pick', function () { closePicker(); });
    back.onclick = function () { goBack(); };
    box.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { var k = b.getAttribute('data-k'); goBack(); react(id, k); };
    });
  }
  function closePicker(now) {
    if (!pick) return; var k = pick; pick = null;
    for (var i = openStack.length - 1; i >= 0; i--) if (openStack[i].id === 'fd-pick') openStack.splice(i, 1);
    if (now) { k.back.remove(); k.box.remove(); return; }
    k.back.classList.remove('open'); k.box.classList.remove('open');
    setTimeout(function () { k.back.remove(); k.box.remove(); }, 200);
  }
  function reactors(id) {
    Cloud.rpc('bambowl_post_reactors', { post: +id }).then(function (rows) {
      var em = EMOJI;
      $('fd-sheet-title').textContent = 'Reactions';
      $('fd-sheet-content').innerHTML = (rows || []).map(function (r) {
        return '<div class="list-row">' + Friends.avatarHtml(r.user_id === me() ? Friends.mine() : r, 'mid') +
          '<div class="txt"><div class="t1">' + escapeHtml(r.user_id === me() ? 'You' : r.name || 'Bambowl friend') + '</div></div><span class="fd-r-emoji">' + (em[r.emoji] || '') + '</span></div>';
      }).join('') || '<p class="fr-empty">No reactions yet.</p>';
      openPanel('panel-fd-sheet');
    }, function () { toast('Couldn’t load. Check your connection.'); });
  }

  /* ---------- a post and its comments ---------- */
  function show(id, focus) {
    openPost = +id; renderPost(); openPanel('panel-post', function () { openPost = null; });
    loadComments(openPost).then(function () { if (focus && $('fd-c-input')) $('fd-c-input').focus(); });
  }
  function loadComments(id) {
    return Cloud.rpc('bambowl_post_comments', { post: id }).then(function (rows) {
      comments[id] = rows || [];
      var p = get(id); if (p) p.comments = comments[id].length;
      if (openPost === id) renderPost();
    }, function () { if (openPost === id) { comments[id] = comments[id] || []; renderPost(); } });
  }
  function renderPost() {
    var p = get(openPost), host = $('post-content');
    if (!p) { host.innerHTML = '<p class="fr-empty">This post was deleted.</p>'; return; }
    var cs = comments[p.id];
    host.innerHTML = cardHtml(p, true) +
      '<div class="section-row"><h2>Comments</h2></div>' +
      (cs ? (cs.length ? cs.map(function (c) {
        var mine = c.author === me();
        return '<div class="fd-c" data-cid="' + c.id + '"><button class="fd-c-av" data-person="' + c.author + '">' + Friends.avatarHtml(mine ? Friends.mine() : c, 'fd-s') + '</button>' +
          '<div class="fd-c-body"><div class="fd-c-name">' + escapeHtml(mine ? 'You' : c.name || 'Bambowl friend') + '<span>' + escapeHtml(Friends.shortWhen(c.created_at)) + '</span></div>' +
          '<div class="fd-c-text">' + escapeHtml(c.body) + '</div></div>' +
          '<button class="iconbtn fd-c-more" data-cmore="' + c.id + '" aria-label="Comment options">' + ic('more') + '</button></div>';
      }).join('') : '<p class="fr-empty">No comments yet. Say something nice 😋</p>') : '<div class="fd-ghost small"></div>');
    wireCards(host);
    host.querySelectorAll('[data-cmore]').forEach(function (b) { b.onclick = function () { commentMenu(b.getAttribute('data-cmore'), b); }; });
  }
  function count() {
    var t = $('fd-c-input'), n = t.value.length;
    $('fd-c-count').textContent = n > MAX_COMMENT - 60 ? (MAX_COMMENT - n) + ' left' : '';
    $('fd-c-send').disabled = !t.value.trim(); autoGrow(t);
  }
  function sendComment() {
    var t = $('fd-c-input'), body = t.value.trim().slice(0, MAX_COMMENT), id = openPost; if (!body || !id) return;
    $('fd-c-send').disabled = true;
    Cloud.rpc('bambowl_post_comment', { post: id, body: body }).then(function (c) {
      t.value = ''; count();
      (comments[id] = comments[id] || []).push(c);
      var p = get(id); if (p) p.comments = comments[id].length;
      renderPost(); var sc = $('post-scroll'); sc.scrollTop = sc.scrollHeight;
      loadComments(id);
    }, function (e) { toast(e.message || 'Not sent. Check your connection.'); $('fd-c-send').disabled = false; });
  }
  function commentMenu(cid, anchor) {
    var c = (comments[openPost] || []).filter(function (x) { return String(x.id) === String(cid); })[0]; if (!c) return;
    var items = [];
    if (c.can_delete) items.push({ label: 'Delete comment', icon: 'trash', danger: true, onClick: function () {
      Cloud.rpc('bambowl_comment_delete', { comment: c.id }).then(function () { loadComments(openPost); toast('Comment deleted'); }, function () { toast('Couldn’t delete. Check your connection.'); });
    } });
    if (c.author !== me()) items.push({ label: 'Report ' + (c.name || 'this person'), icon: 'flag', onClick: function () { Friends.report(c.author, anchor, { context: 'comment', ref: String(openPost) }); } });
    if (items.length) openContextMenu(anchor, items);
  }
  function more(id, anchor) {
    var p = get(id); if (!p) return;
    if (p.author === me()) {
      openContextMenu(anchor, [{ label: 'Edit post', icon: 'edit', onClick: function () { edit(p); } },
        { label: 'Delete post', icon: 'trash', danger: true, onClick: function () {
        confirmDialog('Delete this post?', 'It goes for everyone, with its photos, reactions and comments.', 'Delete', function () { remove(p); });
      } }]);
    } else {
      openContextMenu(anchor, [
        { label: 'View ' + nameOf(p.author) + '’s profile', icon: 'user', onClick: function () { Friends.showFriend(p.author); } },
        { label: 'Report this post', icon: 'flag', onClick: function () { Friends.report(p.author, anchor, { context: 'post', ref: String(p.id) }); } }]);
    }
  }
  function remove(p) {
    Cloud.rpc('bambowl_post_delete', { post: p.id }).then(function (paths) {
      (paths || []).forEach(function (path) { Cloud.file('DELETE', path).catch(function () {}); });
      F.posts = F.posts.filter(function (x) { return x.id !== p.id; });
      if (openPost === p.id && isOpen('panel-post')) goBack();
      redraw(); toast('Post deleted');
    }, function () { toast('Couldn’t delete. Check your connection.'); });
  }
  function recipe(id) {
    var p = get(id); if (!p || !p.recipe) return;
    Friends.showShared({ id: p.id, feed: true, sender: p.author, recipe: p.recipe, photo: p.recipe_photo },
      { from: p.author === me() ? 'You shared this' : 'Shared by ' + nameOf(p.author), onSaved: function () {} });
  }
  function viewPhotos(id, i) {
    var p = get(id); if (!p) return;
    Promise.all((p.photos || []).map(Friends.photo)).then(function (urls) {
      urls = urls.filter(Boolean); if (urls.length) Photos.view(urls, Math.min(i, urls.length - 1));
    });
  }

  /* ---------- writing or editing a post ---------- */
  function compose() {
    if (!Cloud.info().signedIn) { toast('Sign in with Google to post'); return; }
    if (!draft || draft.edit) draft = { edit: null, body: '', photos: [], pending: 0, recipe: null };
    openDraft();
    setTimeout(function () { var t = $('fdn-text'); if (t && draft && !draft.photos.length && !draft.recipe) t.focus(); }, 320);
  }
  function edit(p) {
    draft = { edit: p.id, body: p.body || '', photos: (p.photos || []).map(function (path) { return { path: path }; }), pending: 0,
      recipe: p.recipe ? { card: p.recipe, title: p.recipe.title, path: p.recipe_photo } : null };
    openDraft();
  }
  function openDraft() {
    $('post-new-title').textContent = draft.edit ? 'Edit post' : 'New post';
    busy(false); renderDraft();
    // back drops an edit; a new post is kept as a draft for next time
    openPanel('panel-post-new', function () { if (draft && draft.edit) draft = null; });
  }
  function thumb(x) { return x.data ? '<img decoding="async" alt="" src="' + x.data + '">' : x.path ? img(x.path) : ''; }
  function renderDraft() {
    var d = draft, n = d.photos.length + d.pending;
    $('post-new-content').innerHTML =
      '<div class="fdn-who">' + Friends.avatarHtml(Friends.mine(), 'fd') + '<div class="txt"><div class="t1">' + escapeHtml(state.profile.name || 'You') + '</div><div class="t2">' + ic('users') + 'Your friends</div></div></div>' +
      '<textarea id="fdn-text" maxlength="' + MAX_BODY + '" rows="4" placeholder="What did you cook? How did it turn out?">' + escapeHtml(d.body) + '</textarea>' +
      '<div class="fdn-count" id="fdn-count"></div>' +
      (n ? '<div class="fdn-photos">' + d.photos.map(function (x, i) {
        return '<div class="fdn-ph">' + thumb(x) + '<button class="fdn-x" data-rmph="' + i + '" aria-label="Remove photo">' + ic('x') + '</button></div>';
      }).join('') + new Array(d.pending + 1).join('<div class="fdn-ph wait" aria-label="Adding photo"></div>') + '</div>' : '') +
      (d.recipe ? '<div class="fdn-recipe"><span class="fr-thumb">' + (thumb(d.recipe) || ic('recipe')) + '</span>' +
        '<span class="txt"><span class="t1">' + escapeHtml(d.recipe.title || 'Recipe') + '</span><span class="t2">Friends can save it to their recipes</span></span>' +
        '<button class="fdn-x" id="fdn-rmrec" aria-label="Remove recipe">' + ic('x') + '</button></div>' : '') +
      '<div class="fdn-tools">' +
        '<button class="btn btn-outline btn-sm" id="fdn-photo"' + (n >= MAX_PHOTOS ? ' disabled' : '') + '>' + ic('camera') + 'Photos ' + n + '/' + MAX_PHOTOS + '</button>' +
        '<button class="btn btn-outline btn-sm" id="fdn-rec">' + ic('recipe') + (d.recipe ? 'Change recipe' : 'Add a recipe') + '</button></div>';
    var host = $('post-new-content');
    host.querySelectorAll('img[data-fdsrc]:not([src])').forEach(function (el) { var path = el.getAttribute('data-fdsrc'); Friends.photo(path).then(function (u) { if (u) { urls[path] = u; el.src = u; } }); });
    var t = $('fdn-text');
    var upd = function () { d.body = t.value; var k = t.value.length; $('fdn-count').textContent = k > MAX_BODY - 80 ? (MAX_BODY - k) + ' left' : ''; ready(); };
    t.oninput = upd; upd();
    $('fdn-photo').onclick = function () { $('file-feed-photos').click(); };
    $('fdn-rec').onclick = function () {
      Friends.pickRecipe(function (r) { d.recipe = { card: Friends.cardOf(r), title: r.title, data: r.image || null, fresh: true }; renderDraft(); });
    };
    if ($('fdn-rmrec')) $('fdn-rmrec').onclick = function () { d.recipe = null; renderDraft(); };
    host.querySelectorAll('[data-rmph]').forEach(function (b) { b.onclick = function () { d.photos.splice(+b.getAttribute('data-rmph'), 1); renderDraft(); }; });
  }
  function ready() {
    var d = draft, b = $('post-new-send');
    b.textContent = d && d.edit ? 'Save' : 'Post';
    b.disabled = !(d && !d.pending && (d.body.trim() || d.photos.length || d.recipe));
  }
  /* new photos: each is shrunk first (a moment per photo), shown as a pulsing tile meanwhile */
  function addPhotos(files) {
    var d = draft, room = MAX_PHOTOS - d.photos.length - d.pending, list = Array.prototype.slice.call(files, 0, Math.max(0, room));
    if (files.length > room) toast('A post holds ' + MAX_PHOTOS + ' photos. Added ' + list.length + '.');
    if (!list.length) return;
    d.pending += list.length; renderDraft();
    list.reduce(function (p, f) {
      return p.then(function () {
        return fileToDataUrl(f).then(function (raw) { return downscaleImage(raw, 1600); })
          .then(function (data) { d.photos.push({ data: data }); }, function () { toast('Couldn’t add that photo'); })
          .then(function () { d.pending--; if (draft === d) renderDraft(); });
      });
    }, Promise.resolve());
  }
  /* a photo as a small jpeg in feed/<me>/ (under the bucket's 300 KB) */
  function upload(dataUrl) {
    var tries = [1080, 820, 640];
    var go = function (i) {
      return Cloud.smallCopy(dataUrl, tries[i]).then(function (b) {
        if (b.size > 290000 && i < tries.length - 1) return go(i + 1);
        var path = 'feed/' + me() + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.jpg';
        return Cloud.file('POST', path, b).then(function (res) { if (!res.ok) throw new Error('upload ' + res.status); return path; });
      });
    };
    return go(0);
  }
  /* the card over the composer while posting: a steaming bowl, what's happening, and a bar that fills as photos go up */
  function busy(on, text, part) {
    var el = $('post-new-busy');
    if (!on) { el.classList.remove('open', 'done'); return; }
    $('post-new-step').textContent = text;
    $('post-new-bar').style.transform = 'scaleX(' + Math.max(0.08, Math.min(1, part)) + ')';
    el.classList.toggle('done', part >= 1);
    el.classList.add('open');
  }
  function publish() {
    var d = draft; if (!d || d.pending) return;
    $('post-new-send').disabled = true;
    var jobs = d.photos.filter(function (x) { return x.data; }).length + (d.recipe && d.recipe.data ? 1 : 0), done = 0, made = [];
    var step = function () {
      busy(true, jobs && done < jobs ? (jobs === 1 ? 'Uploading your photo…' : 'Uploading photos ' + (done + 1) + ' of ' + jobs + '…') : d.edit ? 'Saving…' : 'Posting…',
        (done + 0.4) / (jobs + 1));
    };
    step();
    var up = function (x) {
      if (!x.data) return Promise.resolve(x.path || null);
      return upload(x.data).then(function (path) { made.push(path); done++; step(); return path; });
    };
    // two uploads at a time: quicker than one by one, without swamping a slow connection
    var items = d.photos.slice(), out = new Array(items.length), next = 0;
    var lane = function () { var i = next++; if (i >= items.length) return Promise.resolve(); return up(items[i]).then(function (path) { out[i] = path; return lane(); }); };
    Promise.all([lane(), lane()])
      .then(function () { return d.recipe ? up(d.recipe) : null; })
      .then(function (rp) {
        var args = { body: d.body.trim() || null, photos: out, recipe: d.recipe ? d.recipe.card : null, recipe_photo: rp };
        if (!d.edit) return Cloud.rpc('bambowl_post_create', args);
        args.post = d.edit; return Cloud.rpc('bambowl_post_edit', args);
      })
      .then(function (res) {
        busy(true, d.edit ? 'Saved' : 'Posted', 1);
        if (d.edit) {
          (res.removed || []).forEach(function (path) { Cloud.file('DELETE', path).catch(function () {}); });
          var p = get(d.edit); if (p) Object.assign(p, res.post);
        } else {
          var row = Array.isArray(res) ? res[0] : res;
          F.posts.unshift(Object.assign({ reactions: {}, mine: null, comments: 0 }, row)); markSeen();
          if (d.recipe && d.recipe.fresh) Friends.counted();
        }
        setTimeout(function () {     // a short beat on the tick, then back to the feed
          if (draft === d) draft = null;
          if (isOpen('panel-post-new')) goBack();
          busy(false); redraw(); toast(d.edit ? 'Post updated' : 'Posted for your friends');
        }, 450);
      }, function (e) {
        made.forEach(function (p) { Cloud.file('DELETE', p).catch(function () {}); });
        busy(false); ready();
        toast(e && e.message && !/upload|fetch|network|photo/i.test(e.message) ? e.message : (d.edit ? 'Couldn’t save' : 'Couldn’t post') + '. Check your connection.');
      });
  }

  /* ---------- Activity: reactions and comments on my posts (the bell at the top of Friends) ----------
     From bambowl_activity (supabase/migrations/bambowl_activity.sql): the last 30 days, newest first, and how many are
     new since I last opened it. The count shows on the bell and joins the Friends tab's count; opening the list marks
     everything seen. Asked for when the app starts or comes back, when Friends is opened, and after a comment alert. */
  var A = { items: [], unread: 0, loaded: false }, asking = null, lastAsk = 0;
  function activity(force) {
    if (!Cloud.info().signedIn) return Promise.resolve();
    if (asking) return asking;
    if (!force && Date.now() - lastAsk < 20000) return Promise.resolve();
    lastAsk = Date.now();
    return (asking = Cloud.rpc('bambowl_activity', { lim: 40 }).then(function (r) {
      if (!r) return;
      var was = A.unread; A = { items: r.items || [], unread: +r.unread || 0, loaded: true };
      bell(); if (was !== A.unread) Friends.redraw();
      if (isOpen('panel-activity')) renderActivity();
    }, function () {}).then(function () { asking = null; }));
  }
  function bell() {
    var b = $('btn-activity'); if (!b) return;
    b.hidden = !Cloud.info().signedIn;
    var c = b.querySelector('.hdr-count'), n = A.unread;
    c.textContent = n > 99 ? '99+' : n; c.hidden = !n;
    b.setAttribute('aria-label', 'Activity' + (n ? ': ' + n + ' new' : ''));
  }
  function openActivity() {
    if (!Cloud.info().signedIn) return;
    renderActivity(); openPanel('panel-activity', function () { A.items.forEach(function (x) { x.new = false; }); });
    activity(true).then(function () {
      if (!A.unread) return;
      A.unread = 0; bell(); Friends.redraw();
      Cloud.rpc('bambowl_activity_seen').catch(function () {});
    });
  }
  function renderActivity() {
    var host = $('activity-content'); if (!host) return;
    if (!A.loaded) { host.innerHTML = [0, 1, 2].map(function () { return '<div class="fd-ghost small"></div>'; }).join(''); return; }
    host.innerHTML = A.items.length ? '<div class="av-list">' + A.items.map(function (x) {
      var who = '<b>' + escapeHtml(x.name || 'Bambowl friend') + '</b>';
      var what = x.kind === 'react' ? who + ' reacted ' + (EMOJI[x.emoji] || '') + ' to your post' : who + ' commented: “' + escapeHtml(x.body || '') + '”';
      return '<button class="av-row' + (x.new ? ' new' : '') + '" data-apost="' + x.post_id + '">' +
        '<span class="av-who">' + Friends.avatarHtml({ name: x.name, avatar: x.avatar, equipped_avatar_frame: x.equipped_avatar_frame }, '') + '</span>' +
        '<span class="txt"><span class="t1">' + what + '</span><span class="t2">' + escapeHtml(Friends.shortWhen(x.at)) + (x.post_text && !x.photo ? ' · ' + escapeHtml(x.post_text) : '') + '</span></span>' +
        (x.photo ? '<span class="av-pic">' + img(x.photo) + '</span>' : '') + '</button>';
    }).join('') + '</div><p class="fd-end">Reactions and comments on your posts from the last 30 days</p>'
      : '<div class="fd-empty"><div class="big">🔔</div><p>No activity yet. When friends react to or comment on your posts, it shows here.</p></div>';
    wireCards(host);
    host.querySelectorAll('[data-apost]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-apost'); Feed.show(id); }; });
  }

  /* ---------- wiring ---------- */
  $('file-feed-photos').addEventListener('change', function (e) { if (e.target.files.length && draft) addPhotos(e.target.files); e.target.value = ''; });
  $('post-new-send').addEventListener('click', publish);
  $('fd-c-input').addEventListener('input', count);
  $('fd-c-input').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendComment(); } });
  $('fd-c-send').addEventListener('mousedown', function (e) { e.preventDefault(); });
  $('fd-c-send').addEventListener('click', sendComment);
  $('fd-c-send').innerHTML = ic('send');
  $('post-new-busy').addEventListener('click', function (e) { e.stopPropagation(); });
  Cloud.onChange(function () { if (!Cloud.info().signedIn) { F = { posts: [], loaded: false, loading: null, end: false, newest: 0 }; comments = {}; draft = null; A = { items: [], unread: 0, loaded: false }; } bell(); });
  $('btn-activity').addEventListener('click', openActivity);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) activity(); });

  return { html: html, wire: wire, load: load, peek: peek, fresh: fresh, show: function (id) { load().then(function () { if (get(id)) show(id); else Cloud.rpc('bambowl_feed', { before: +id + 1, lim: 1 }).then(function (r) { if (r && r[0] && r[0].id === +id) { F.posts.push(r[0]); show(id); } }); }); },
           compose: compose, reload: function () { return load(); },
           activity: activity, openActivity: openActivity, unread: function () { return Cloud.info().signedIn ? A.unread : 0; } };
})();
