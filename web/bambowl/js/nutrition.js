/* Nutrition, only as published. Recipe sites publish it in their schema.org Recipe data (the part Google reads);
   Bambowl copies those numbers and never estimates or calculates any. A recipe's nutrition, per serving:
     {cal, protein, carbs, fat, satFat, fibre, sugar, sodium, per, from}
   values are strings ('' = not given); per = the site's serving size when it names one; from = the site the numbers
   were published on ('' when typed in by hand, and editing a number clears it).
   - Importer: a link import keeps the page's nutrition (read()).
   - Fresh picks: the server sends each pick's published nutrition along (supabase/functions/bambowl-discover).
   - backfill(): saved recipes with a recipe-page source and no nutrition are looked up on that page, a few at a time.
     Each source link is checked once (r.nutritionChecked = that link, synced); social and video links are skipped. */
var Nutrition = (function () {
  var FIELDS = [
    { k: 'cal', schema: 'calories', label: 'Calories', unit: 'kcal' },
    { k: 'protein', schema: 'proteinContent', label: 'Protein', unit: 'g' },
    { k: 'carbs', schema: 'carbohydrateContent', label: 'Carbs', unit: 'g' },
    { k: 'fat', schema: 'fatContent', label: 'Fat', unit: 'g' },
    { k: 'satFat', schema: 'saturatedFatContent', label: 'Saturated fat', unit: 'g' },
    { k: 'fibre', schema: 'fiberContent', label: 'Fibre', unit: 'g' },
    { k: 'sugar', schema: 'sugarContent', label: 'Sugar', unit: 'g' },
    { k: 'sodium', schema: 'sodiumContent', label: 'Sodium', unit: 'mg' },
  ];
  var MAX = { kcal: 5000, g: 1000, mg: 50000 };

  /* "250 kcal", "12.5g", "1,200 mg", "0.4 g" (sodium in grams) -> the number in this field's unit, or '' */
  function value(v, unit) {
    if (v && typeof v === 'object') v = v.value != null ? v.value : v['@value'];
    var s = String(v == null ? '' : v).toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2').replace(',', '.');
    var m = /(\d+(?:\.\d+)?)\s*(kcal|kilocalories?|calories?|cal|kj|kilojoules?|mg|milligrams?|g|grams?)?\b/.exec(s);
    if (!m) return '';
    var n = +m[1], u = m[2] || '';
    if (unit === 'kcal') { if (/^k(j|ilojoule)/.test(u)) return ''; }       // only kilojoules published: not converted
    else if (/^(mg|milligram)/.test(u)) { if (unit === 'g') n /= 1000; }
    else if (/^(g|gram)/.test(u)) { if (unit === 'mg') n *= 1000; }
    if (!isFinite(n) || n < 0 || n > MAX[unit]) return '';
    if (unit === 'g' && n < 10) return String(Math.round(n * 10) / 10);
    return String(Math.round(n));
  }
  function host(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

  /* schema.org NutritionInformation (a Recipe's "nutrition") -> a recipe's nutrition, or null when it gives nothing */
  function read(schema, pageUrl) {
    var x = Array.isArray(schema) ? schema[0] : schema;
    if (!x || typeof x !== 'object') return null;
    var out = {};
    FIELDS.forEach(function (f) { out[f.k] = value(x[f.schema], f.unit); });
    if (!has(out)) return null;
    var per = String(x.servingSize || '').replace(/\s+/g, ' ').trim();
    out.per = /[a-z]/i.test(per) && !/^(1|one)?\s*servings?$/i.test(per) && per.length <= 40 ? per : '';
    out.from = host(pageUrl);
    return out;
  }
  function has(n) { return !!n && FIELDS.some(function (f) { return n[f.k] !== '' && n[f.k] != null; }); }
  function empty() { var n = {}; FIELDS.forEach(function (f) { n[f.k] = ''; }); n.per = ''; n.from = ''; return n; }
  /* every field present, for older recipes that only had four */
  function full(n) { return Object.assign(empty(), n || {}); }
  function shown(f, v) { return f.unit === 'kcal' ? v : v + ' ' + f.unit; }

  /* the recipe page's "Nutrition" section ('' when there is none) */
  function sectionHtml(r) {
    var n = r.nutrition;
    if (!has(n)) return '';
    var cells = FIELDS.filter(function (f) { return n[f.k] !== '' && n[f.k] != null; }).map(function (f) {
      return '<div class="nut"><div class="v">' + escapeHtml(shown(f, n[f.k])) + '</div><div class="l">' + f.label + '</div></div>';
    }).join('');
    var note = 'Per serving' + (n.per ? ' (' + escapeHtml(n.per) + ')' : '') + (n.from ? ', as published by ' + escapeHtml(n.from) : '');
    return '<div class="section-row"><h2>Nutrition</h2></div><div class="nut-grid">' + cells + '</div><div class="nut-note">' + note + '</div>';
  }
  /* one line for shared text and printouts */
  function line(n) {
    if (!has(n)) return '';
    return FIELDS.filter(function (f) { return n[f.k] !== '' && n[f.k] != null; }).map(function (f) { return f.label + ' ' + shown(f, n[f.k]); }).join(', ') +
      ' (per serving' + (n.per ? ', ' + n.per : '') + (n.from ? ', as published by ' + n.from : '') + ')';
  }
  /* the edit form's fields, two per row */
  function editHtml(n) {
    n = full(n);
    var rows = '';
    for (var i = 0; i < FIELDS.length; i += 2) {
      rows += '<div class="field-row">' + FIELDS.slice(i, i + 2).map(function (f) {
        return '<div class="field"><label>' + f.label + ' (' + f.unit + ')</label><input type="number" inputmode="decimal" step="any" min="0" data-nut="' + f.k + '" value="' + escapeHtml(n[f.k]) + '"></div>';
      }).join('') + '</div>';
    }
    return rows + (n.from ? '<div class="nut-note" id="edit-nut-from">As published by ' + escapeHtml(n.from) + '</div>' : '');
  }
  function wireEdit(box, draft) {
    draft.nutrition = full(draft.nutrition);
    box.querySelectorAll('[data-nut]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        draft.nutrition[inp.getAttribute('data-nut')] = inp.value;
        draft.nutrition.from = ''; draft.nutrition.per = '';                 // changed by hand: no longer the site's numbers
        var from = document.getElementById('edit-nut-from'); if (from) from.remove();
      });
    });
  }

  /* ---------- filling in saved recipes from their source page ---------- */
  var RESTS = 'bambowl_nutrition_rest', EVERY = 6 * 3600e3, PER_RUN = 4;
  var running = false;
  function rests() { try { return JSON.parse(localStorage.getItem(RESTS)) || {}; } catch (e) { return {}; } }
  function keepRests(v) { try { localStorage.setItem(RESTS, JSON.stringify(v)); } catch (e) { /* full */ } }
  /* a recipe page worth reading: http(s), not social media or video, not checked yet */
  function wanted(r, rest) {
    var u = r.sourceUrl || '';
    if (has(r.nutrition) || !/^https?:\/\//i.test(u) || r.nutritionChecked === u) return false;
    if (Importer.site(u) || Importer.youtubeIds(u) || /(^|\.)(pinterest\.|x\.com|twitter\.com|threads\.net|reddit\.com|youtube\.com|youtu\.be)/i.test(host(u))) return false;
    return !(rest[u] && rest[u] > Date.now());
  }
  /* reads up to a few pages, one after another; recipes that gain nutrition are saved (and sync) */
  function backfill(force) {
    if (running || !Native.isAndroid || typeof state === 'undefined' || !state || document.hidden) return Promise.resolve(0);
    var rest = rests(), last = rest._at || 0;
    if (!force && Date.now() - last < EVERY) return Promise.resolve(0);
    var list = state.recipes.filter(function (r) { return wanted(r, rest); }).slice(0, PER_RUN);
    if (!list.length) return Promise.resolve(0);                          // nothing to read: look again next time (e.g. after a sync)
    rest._at = Date.now(); keepRests(rest);
    running = true;
    var found = 0, chain = Promise.resolve();
    list.forEach(function (r) {
      chain = chain.then(function () {
        var url = r.sourceUrl;
        return Importer.nutritionAt(url).then(function (n) {
          var cur = getRecipe(r.id);
          if (!cur || cur.sourceUrl !== url) return;                         // deleted or changed meanwhile
          if (n && !has(cur.nutrition)) { cur.nutrition = n; found++; }
          cur.nutritionChecked = url;
          saveState();
        }, function () {
          var rs = rests(); rs[url] = Date.now() + 7 * 864e5; keepRests(rs);  // offline or blocked: try again in a week
        });
      });
    });
    return chain.then(function () {
      running = false;
      if (found && typeof refreshAfterSync === 'function') refreshAfterSync();
      return found;
    });
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden && typeof state !== 'undefined' && state) backfill(); });
  return { FIELDS: FIELDS, read: read, has: has, empty: empty, full: full, sectionHtml: sectionHtml, line: line,
           editHtml: editHtml, wireEdit: wireEdit, backfill: backfill };
})();
