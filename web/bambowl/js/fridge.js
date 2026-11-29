/* My fridge (1.6.7): a list of what you have at home, kept beside the grocery list (Groceries › My fridge).
   With it the app can say what a recipe still needs:
   - a recipe's page marks the ingredients you don't have and offers "Add missing to groceries";
   - Groceries › + › "From a recipe" adds a recipe's missing ingredients (all of them while the fridge is empty);
   - "What can I cook?" (moved here from Discover) ranks your saved recipes by what's in the fridge, or searches them
     by any ingredient you type;
   - groceries you tick off can be moved into the fridge.
   Matching is by the ingredient's name (Kitchen.parse's key): "chicken" covers "500 g chicken thigh". Salt, pepper,
   water, oil and sugar always count as there. The list lives in state.prefs.fridge, so it syncs with your preferences
   (an older Bambowl on another phone keeps it untouched). */
var Fridge = (function () {
  var $ = function (id) { return document.getElementById(id); };
  var view = 'buy', q = '';
  function items() { if (!Array.isArray(state.prefs.fridge)) state.prefs.fridge = []; return state.prefs.fridge; }
  function keys() { return items().map(function (f) { return f.key; }); }
  function count() { return items().length; }
  // lines like "2 eggs" or "Chicken thigh": kept by name, once each
  function add(lines) {
    var have = {}, n = 0; items().forEach(function (f) { have[f.key] = 1; });
    lines.forEach(function (l) {
      var p = Kitchen.parse(l), name = String(p.name || '').trim().slice(0, 60);
      if (!name || !p.key || have[p.key]) return;
      have[p.key] = 1; items().push({ id: uid(), name: name.charAt(0).toUpperCase() + name.slice(1), key: p.key }); n++;
    });
    if (n) saveState();
    return n;
  }
  function remove(id) { state.prefs.fridge = items().filter(function (f) { return f.id !== id; }); saveState(); }

  // a recipe against the fridge; null while the fridge is empty (nothing to compare with)
  function check(r) { return count() && r ? Kitchen.needs(r, keys()) : null; }
  // the lines to buy for a recipe: what's missing, or everything while the fridge is empty
  function toBuy(r) {
    var c = check(r);
    return (c ? c.missing : (r.ingredients || []).filter(function (i) { return i.type !== 'heading'; })).map(function (i) { return i.text; }).filter(Boolean);
  }
  function addMissing(r) {
    var lines = toBuy(r);
    if (!lines.length) { toast('You have everything for this one'); return; }
    var res = addGroceryLines(lines);
    view = 'buy'; switchTab('groceries'); renderGroceriesTab();
    groceryToast(res, (count() ? 'Missing ingredient' : 'Ingredient') + (lines.length === 1 ? '' : 's') + ' added: ' + lines.length);
  }
  // the line under "Ingredients" on a recipe's page
  function summaryHtml(r) {
    var total = (r.ingredients || []).filter(function (i) { return i.type !== 'heading'; }).length;
    if (!total) return '';
    var c = check(r), all = c && !c.missing.length;
    return '<div class="fg-sum' + (all ? ' ok' : '') + '" id="fg-sum"><span class="txt">' +
      (!c ? 'List what you have in Groceries › My fridge to see what’s missing here.'
          : all ? ic('check') + ' You have everything in My fridge'
          : '<b>' + c.missing.length + ' missing</b> · you have ' + c.have.length + ' of ' + c.total) + '</span>' +
      (all ? '' : '<button class="btn btn-sm btn-outline" id="fg-add">' + (c ? 'Add missing to groceries' : 'Add to groceries') + '</button>') + '</div>';
  }
  function wireSummary(r) { if ($('fg-add')) $('fg-add').onclick = function () { addMissing(r); }; }
  function missingIds(r) { var c = check(r), m = {}; if (c) c.missing.forEach(function (i) { m[i.id] = 1; }); return m; }

  /* ---------- Groceries: the To buy | My fridge switch ---------- */
  function tabsHtml() {
    return '<div class="fg-tabs" role="tablist"><button role="tab" data-fgview="buy" class="' + (view === 'buy' ? 'on' : '') + '">To buy' +
      (state.groceries.length ? ' <i>' + state.groceries.filter(function (g) { return !g.checked; }).length + '</i>' : '') + '</button>' +
      '<button role="tab" data-fgview="fridge" class="' + (view === 'fridge' ? 'on' : '') + '">My fridge' + (count() ? ' <i>' + count() + '</i>' : '') + '</button></div>';
  }
  function wireTabs(host) {
    host.querySelectorAll('[data-fgview]').forEach(function (b) { b.onclick = function () { view = b.getAttribute('data-fgview'); renderGroceriesTab(); }; });
  }
  function recipeRow(x) {
    return '<div class="list-row" data-rid="' + x.r.id + '"><div class="fr-thumb">' + (x.r.image ? '<img decoding="async" src="' + x.r.image + '" alt="">' : ic('recipe')) + '</div>' +
      '<div class="txt"><div class="t1">' + escapeHtml(x.r.title || 'Untitled recipe') + '</div><div class="t2">Uses ' + escapeHtml(x.used.join(', ')) +
      (x.missing.length ? ' · also needs ' + escapeHtml(x.missing.slice(0, 3).join(', ')) + (x.missing.length > 3 ? '…' : '') : ' · nothing else needed') +
      '</div></div><div class="chev">' + ic('chevR') + '</div></div>';
  }
  function resultsHtml() {
    var typed = q.trim(), list = Kitchen.cookable(typed || keys()).slice(0, typed ? 20 : 8);
    if (!typed && !count()) return '<p class="fr-empty">Type an ingredient to search your saved recipes, or add what you have below to see what you can cook.</p>';
    if (!list.length) return '<p class="fr-empty">' + (typed ? 'None of your saved recipes use that yet. Try another ingredient.' : 'None of your saved recipes use what’s in your fridge yet.') + '</p>';
    return (typed ? '' : '<div class="gsec">With what’s in your fridge</div>') + list.map(recipeRow).join('');
  }
  function renderResults() {
    var box = $('wcic-results'); if (!box) return;
    box.innerHTML = resultsHtml();
    box.querySelectorAll('[data-rid]').forEach(function (row) { row.onclick = function () { openRecipeDetail(row.getAttribute('data-rid')); }; });
  }
  function render(host) {
    var list = items().slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    host.innerHTML = tabsHtml() +
      '<div class="wcic"><div class="section-row" style="margin-top:0;"><h2>What can I cook?</h2></div>' +
      '<div class="searchbar">' + ic('search') + '<input type="text" id="wcic-have" placeholder="Search your recipes by ingredient, e.g. chicken" autocomplete="off" value="' + escapeHtml(q) + '"></div>' +
      '<div id="wcic-results"></div></div>' +
      '<div class="section-row"><h2>In my fridge (' + list.length + ')</h2>' + (list.length ? '<button class="link" id="fg-clear">Clear</button>' : '') + '</div>' +
      (list.length ? '<div class="fg-chips">' + list.map(function (f) {
        return '<span class="fg-chip">' + escapeHtml(f.name) + '<button data-fgdel="' + f.id + '" aria-label="Remove ' + escapeHtml(f.name) + '">' + ic('x') + '</button></span>'; }).join('') + '</div>'
        : '<p class="fr-empty">Nothing here yet. Tap + to list what you have at home: Bambowl then shows what each recipe is still missing.</p>');
    wireTabs(host);
    var have = $('wcic-have');
    have.addEventListener('input', debounce(function () { q = have.value; renderResults(); }, 250));
    renderResults();
    host.querySelectorAll('[data-fgdel]').forEach(function (b) { b.onclick = function () { remove(b.getAttribute('data-fgdel')); renderGroceriesTab(); }; });
    if ($('fg-clear')) $('fg-clear').onclick = function () {
      confirmDialog('Empty My fridge?', 'Everything listed in My fridge will be removed. Your grocery list stays.', 'Empty', function () { state.prefs.fridge = []; saveState(); renderGroceriesTab(); });
    };
  }
  // ticked-off groceries go into the fridge and leave the list
  function moveChecked() {
    var got = state.groceries.filter(function (g) { return g.checked; });
    if (!got.length) return;
    var n = add(got.map(function (g) { return g.text; }));
    state.groceries = state.groceries.filter(function (g) { return !g.checked; });
    saveState(); renderGroceriesTab();
    toast(got.length + ' item' + (got.length === 1 ? '' : 's') + ' moved to My fridge' + (n < got.length ? ' (' + (got.length - n) + ' already there)' : ''));
  }

  /* ---------- + : the add sheet serves whichever view is showing; "From a recipe" picks one ---------- */
  function openAdd() {
    var f = view === 'fridge';
    $('addgroceries-title').textContent = f ? 'Add to My fridge' : 'Add to groceries';
    $('groceries-paste').placeholder = f ? 'What do you have? One per line, e.g. eggs, chicken, rice' : 'Type or paste multiple ingredients — one per line';
    $('btn-groceries-recipe').hidden = f || !state.recipes.length;
    $('groceries-paste').value = '';
    openOverlay('modal-addgroceries');
    setTimeout(function () { $('groceries-paste').focus(); }, 220);
  }
  function submitAdd() {
    var lines = $('groceries-paste').value.split(/\r?\n|,/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) { toast('Type at least one item'); return; }
    goBack();
    if (view === 'fridge') { var n = add(lines); renderGroceriesTab(); toast(n ? n + ' item' + (n === 1 ? '' : 's') + ' added to My fridge' : 'Already in My fridge'); }
    else { lines = $('groceries-paste').value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
           groceryToast(addGroceryLines(lines), lines.length + ' item' + (lines.length === 1 ? '' : 's') + ' added'); }
  }
  var pq = '';
  function renderPicker() {
    var t = pq.trim().toLowerCase(), list = state.recipes.filter(function (r) { return !t || (r.title || '').toLowerCase().indexOf(t) >= 0; })
      .sort(function (a, b) { return (a.title || '').localeCompare(b.title || ''); });
    $('fg-pick-list').innerHTML = list.length ? list.map(function (r) {
      var c = check(r), n = toBuy(r).length;
      return '<div class="list-row" data-rid="' + r.id + '"><div class="fr-thumb">' + (r.image ? '<img decoding="async" src="' + r.image + '" alt="">' : ic('recipe')) + '</div>' +
        '<div class="txt"><div class="t1">' + escapeHtml(r.title || 'Untitled recipe') + '</div><div class="t2">' +
        (!n ? (c ? 'You have everything' : 'No ingredients yet') : c ? n + ' missing of ' + c.total : n + ' ingredient' + (n === 1 ? '' : 's')) + '</div></div>' +
        (n ? '<span class="btn btn-sm btn-outline">Add</span>' : '') + '</div>';
    }).join('') : '<p class="fr-empty">No recipe by that name.</p>';
    $('fg-pick-list').querySelectorAll('[data-rid]').forEach(function (row) {
      row.onclick = function () { var r = getRecipe(row.getAttribute('data-rid')); if (!toBuy(r).length) { toast(check(r) ? 'You have everything for this one' : 'That recipe has no ingredients yet'); return; } goBack(); addMissing(r); };
    });
  }
  function openPicker() {
    goBack(); pq = ''; $('fg-pick-q').value = '';
    $('fg-pick-intro').textContent = count() ? 'Pick a recipe: what’s missing from My fridge goes on your list.' : 'Pick a recipe: its ingredients go on your list. (List what you have in My fridge to add only what’s missing.)';
    renderPicker(); openOverlay('modal-fridgepick');
  }
  function wire() {
    $('btn-groceries-recipe').onclick = openPicker;
    $('fg-pick-q').addEventListener('input', debounce(function () { pq = $('fg-pick-q').value; renderPicker(); }, 200));
  }

  wire();   // this file loads after the page and app.js
  return { view: function () { return view; }, show: function (v) { view = v; }, count: count, items: items, add: add, check: check, addMissing: addMissing,
           summaryHtml: summaryHtml, wireSummary: wireSummary, missingIds: missingIds, tabsHtml: tabsHtml, wireTabs: wireTabs, render: render,
           moveChecked: moveChecked, openAdd: openAdd, submitAdd: submitAdd, wire: wire };
})();
