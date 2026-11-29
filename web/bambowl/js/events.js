/* Events and redeem codes (1.6.7). An event the owner runs shows as a banner at the top of Recipes with your progress
   and a countdown; when you've done it, you claim its reward (Bambits and/or an item) once. A redeem code (typed in
   from Account › Redeem a code) sends Bambits or an item, with the code's message, to Mail. Everything is decided on Bambowl's server
   (supabase/migrations/bambowl_events.sql): what's on, your progress from synced data, codes and their limits. */
var Events = (function () {
  var CACHE = 'bambowl_events', $ = function (id) { return document.getElementById(id); };
  var E = cached(), asking = null, lastAsk = 0, sel = null, busy = false;
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || []; } catch (e) { return []; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(E)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  function hex(v, d) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d; }
  function n(x) { return Number(x || 0).toLocaleString(); }
  function left(at) {
    var ms = Date.parse(at) - Date.now(); if (!(ms > 0)) return 'Ended';
    var mins = Math.ceil(ms / 6e4), d = Math.floor(mins / 1440), h = Math.floor(mins % 1440 / 60), m = mins % 60;
    return 'Ends in ' + (d ? d + 'd' + (h ? ' ' + h + 'h' : '') : h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + ' min');
  }

  /* ---------- the server ---------- */
  function refresh(force) {
    if (!signed()) { if (E.length) { E = []; persist(); banner(); } return Promise.resolve(E); }
    if (asking) return asking;
    if (!force && Date.now() - lastAsk < 30000) return Promise.resolve(E);
    lastAsk = Date.now();
    return (asking = Cloud.rpc('bambowl_events_now', { tz: zone() }).then(function (r) {
      if (Array.isArray(r)) { E = r; persist(); banner(); if (isOpen('modal-event') && sel) { sel = get(sel.id) || sel; sheet(); } }
      return E;
    }, function () { return E; }).then(function (r) { asking = null; return r; }));
  }
  function get(id) { return E.filter(function (e) { return e.id === id; })[0] || null; }

  /* ---------- the banner at the top of Recipes ---------- */
  function banner() {
    var host = $('event-banner'); if (!host) return;
    var e = signed() ? E.filter(function (x) { return !x.claimed; })[0] : null;
    if (!e) { host.hidden = true; host.innerHTML = ''; return; }
    var pct = Math.round(100 * Math.min(1, e.progress / e.goal));
    host.hidden = false;
    host.style.setProperty('--ev', hex(e.color, '#0E9670'));
    host.innerHTML = '<button class="ev-banner' + (e.done ? ' done' : '') + '" id="ev-open"><span class="ev-ic">' + bbi(e.icon || '🎉') + '</span>' +
      '<span class="txt"><b>' + escapeHtml(e.name) + '</b><span class="ev-line"><span class="ach-bar"><i style="width:' + pct + '%"></i></span>' +
      '<i>' + (e.done ? 'Done! Claim your reward' : Math.min(e.progress, e.goal) + '/' + e.goal + ' · ' + left(e.ends_at)) + '</i></span></span>' + ic('chevR') + '</button>';
    $('ev-open').onclick = function () { show(e.id); };
  }
  function show(id) { sel = get(id); if (!sel) return; sheet(); openOverlay('modal-event', function () { sel = null; }); }
  function sheet() {
    var e = sel, host = $('event-sheet'); if (!e || !host) return;
    var pct = Math.round(100 * Math.min(1, e.progress / e.goal)), it = e.item;
    host.style.setProperty('--ev', hex(e.color, '#0E9670'));
    host.innerHTML = '<button class="iconbtn gift-x" data-ev-close aria-label="Close">' + ic('x') + '</button>' +
      '<div class="ev-big">' + bbi(e.icon || '🎉') + '</div><p class="ach-kicker">Event</p><h3>' + escapeHtml(e.name) + '</h3>' +
      (e.description ? '<p>' + escapeHtml(e.description) + '</p>' : '') +
      '<div class="ach-bar big"><i style="width:' + pct + '%"></i></div><p class="ach-prog">' + Math.min(e.progress, e.goal) + ' of ' + e.goal + ' · ' + left(e.ends_at) + '</p>' +
      (e.reward ? '<p class="ach-reward">' + Bambits.coin() + '<b>' + (e.claimed ? '+' + n(e.reward) + ' Bambits earned' : n(e.reward) + ' Bambits') + '</b></p>' : '') +
      (it && window.Cosmetics ? '<div class="ach-item"><span class="ach-item-pic">' + Cosmetics.preview(it) + '</span><b>' + (e.claimed ? '+ ' : 'And ') + escapeHtml(it.name) +
        ({ avatar_frame: ' frame', bubble_frame: ' chat bubble', collectible: '' }[it.type] || '') + '</b></div>' : '') +
      (e.claimed ? '<button class="btn btn-outline" data-ev-close>Close</button>'
        : e.done ? '<button class="btn btn-primary ev-claim" id="ev-claim"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Claiming…' : 'Claim reward') + '</button>'
        : '<button class="btn btn-outline" data-ev-close>Keep going</button>');
    host.querySelectorAll('[data-ev-close]').forEach(function (b) { b.onclick = function () { goBack(); }; });
    if ($('ev-claim')) $('ev-claim').onclick = claim;
  }
  function claim() {
    if (busy || !sel) return;
    if (navigator.onLine === false) { toast('You’re offline. Connect to claim.'); return; }
    busy = true; sheet();
    var id = sel.id;
    Cloud.rpc('bambowl_claim_event', { event: id, tz: zone() }).then(function (r) {
      E = r.events || E; persist();
      sel = get(id) || Object.assign({}, sel, { claimed: true }); sel.claimed = true;
      toast('Reward claimed' + (r.reward ? ': +' + n(r.reward) + ' Bambits' : ''));
      if (window.Bambits) Bambits.refresh(true);
      if (r.item && window.Cosmetics) Cosmetics.refresh(true);
      if (window.Season) Season.refresh(true);                    // pass points
    }, function (e) { toast(e.message || 'Couldn’t claim. Try again.'); lastAsk = 0; refresh(true); })
      .then(function () { busy = false; banner(); if (isOpen('modal-event')) sheet(); });
  }

  /* ---------- redeem a code ---------- */
  function redeem() {
    if (!signed()) return;
    $('code-sheet').innerHTML = '<button class="iconbtn gift-x" data-code-close aria-label="Close">' + ic('x') + '</button>' +
      '<h3>Redeem a code</h3><p>Got a code from Bambowl? Type it here.</p>' +
      '<input type="text" id="code-input" class="code-input" maxlength="30" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="PANDA-2026">' +
      '<p class="code-msg" id="code-msg"></p>' +
      '<button class="btn btn-primary" id="code-go">Redeem</button>';
    $('code-sheet').querySelectorAll('[data-code-close]').forEach(function (b) { b.onclick = function () { goBack(); }; });
    var go = function () {
      var v = $('code-input').value.trim(), msg = $('code-msg'), b = $('code-go');
      if (!v) { msg.textContent = 'Type the code first.'; return; }
      if (navigator.onLine === false) { msg.textContent = 'You’re offline. Connect to redeem.'; return; }
      b.disabled = true; b.textContent = 'Checking…'; msg.textContent = '';
      Cloud.rpc('bambowl_redeem', { code: v }).then(function (r) {
        if (r && r.error) { msg.textContent = r.error; return; }
        var got = [r.bambits ? n(r.bambits) + ' Bambits' : '', r.item ? r.item.name : ''].filter(Boolean).join(' and ');
        $('code-sheet').innerHTML = '<div class="ev-big">' + bbi('🎉') + '</div><h3>Code accepted!</h3>' +
          (r.item && window.Cosmetics ? '<div class="sh-big">' + Cosmetics.preview(r.item, r.item.type === 'avatar_frame' ? 'big' : 'xl') + '</div>' : '') +
          (r.message ? '<p class="code-note">“' + escapeHtml(r.message) + '”</p>' : '') +
          '<p class="sh-done">' + escapeHtml(got) + ' ' + (r.mail ? 'waiting in your Mail' : 'added') + '</p>' +
          (r.mail && window.Mail ? '<button class="btn btn-primary" id="code-mail">Open Mail</button>' : '') + '<button class="btn btn-outline" data-code-close>Done</button>';
        $('code-sheet').querySelectorAll('[data-code-close]').forEach(function (x) { x.onclick = function () { goBack(); }; });
        if ($('code-mail')) $('code-mail').onclick = function () { while (openStack.length) goBack(); Mail.open('mail'); };
        if (r.mail && window.Mail) Mail.refresh(true);
        else { if (window.Bambits) Bambits.refresh(true); if (r.item && window.Cosmetics) Cosmetics.refresh(true); }
      }, function (e) { msg.textContent = e.message || 'Couldn’t check the code. Try again.'; })
        .then(function () { var x = $('code-go'); if (x) { x.disabled = false; x.textContent = 'Redeem'; } });
    };
    $('code-go').onclick = go;
    $('code-input').onkeydown = function (e) { if (e.key === 'Enter') go(); };
    openOverlay('modal-code');
    setTimeout(function () { var i = $('code-input'); if (i) i.focus(); }, 250);
  }

  /* ---------- when to ask ---------- */
  var lastSync = Cloud.info().lastSync;
  Cloud.onChange(function () {
    var i = Cloud.info();
    if (!i.signedIn) { if (E.length) { E = []; persist(); banner(); } return; }
    if (i.lastSync && i.lastSync !== lastSync) { lastSync = i.lastSync; refresh(); }
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && signed()) refresh(); });
  setInterval(function () { if (!document.hidden) banner(); }, 60000);       // the countdown

  return { start: function () { banner(); if (signed()) refresh(true); }, refresh: refresh, open: show, redeem: redeem, list: function () { return E; } };
})();
