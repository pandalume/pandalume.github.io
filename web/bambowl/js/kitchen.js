/* Kitchen helpers that work on the phone, no AI:
   - Groceries: understands "2 large onions, chopped" as 2 × onion, merges duplicates (2 onions + 1 onion = 3 onions,
     250 g + 0.5 kg = 750 g), sorts items into shop sections, and shares the list (WhatsApp or any app).
   - Units: shows a recipe in metric or US measures (cups <-> ml, oz <-> g, °F <-> °C).
   - What can I cook: ranks your saved recipes by what's in your fridge, and says what a recipe still needs (fridge.js).
   - Meal plan: copy last week, repeat a day, clear the week. */
var Kitchen = (function () {

  /* ---------- reading an ingredient line ---------- */
  var UNITS = {   // spelling -> [unit, family, size in the family's base (ml, g, piece)]
    tsp: ['tsp', 'vol', 5], teaspoon: ['tsp', 'vol', 5], teaspoons: ['tsp', 'vol', 5],
    tbsp: ['tbsp', 'vol', 15], tbs: ['tbsp', 'vol', 15], tablespoon: ['tbsp', 'vol', 15], tablespoons: ['tbsp', 'vol', 15],
    cup: ['cup', 'vol', 240], cups: ['cup', 'vol', 240], c: ['cup', 'vol', 240],
    ml: ['ml', 'vol', 1], milliliter: ['ml', 'vol', 1], milliliters: ['ml', 'vol', 1], millilitre: ['ml', 'vol', 1], millilitres: ['ml', 'vol', 1],
    l: ['l', 'vol', 1000], liter: ['l', 'vol', 1000], liters: ['l', 'vol', 1000], litre: ['l', 'vol', 1000], litres: ['l', 'vol', 1000],
    'fl oz': ['fl oz', 'vol', 29.57], pint: ['pint', 'vol', 473], pints: ['pint', 'vol', 473], quart: ['quart', 'vol', 946], quarts: ['quart', 'vol', 946],
    g: ['g', 'mass', 1], gram: ['g', 'mass', 1], grams: ['g', 'mass', 1], gr: ['g', 'mass', 1],
    kg: ['kg', 'mass', 1000], kilogram: ['kg', 'mass', 1000], kilograms: ['kg', 'mass', 1000],
    oz: ['oz', 'mass', 28.35], ounce: ['oz', 'mass', 28.35], ounces: ['oz', 'mass', 28.35],
    lb: ['lb', 'mass', 453.6], lbs: ['lb', 'mass', 453.6], pound: ['lb', 'mass', 453.6], pounds: ['lb', 'mass', 453.6],
    clove: ['clove', 'clove', 1], cloves: ['clove', 'clove', 1], can: ['can', 'can', 1], cans: ['can', 'can', 1],
    pinch: ['pinch', 'pinch', 1], slice: ['slice', 'slice', 1], slices: ['slice', 'slice', 1], bunch: ['bunch', 'bunch', 1], bunches: ['bunch', 'bunch', 1],
    stalk: ['stalk', 'stalk', 1], stalks: ['stalk', 'stalk', 1], sprig: ['sprig', 'sprig', 1], sprigs: ['sprig', 'sprig', 1],
    packet: ['packet', 'packet', 1], packets: ['packet', 'packet', 1], pack: ['packet', 'packet', 1], packs: ['packet', 'packet', 1]
  };
  var UNIT_RE = /^(fl\.?\s*oz|tablespoons?|teaspoons?|tbsp|tbs|tsp|cups?|c|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|grams?|gr|g|kilograms?|kg|ounces?|oz|pounds?|lbs?|pints?|quarts?|cloves?|cans?|pinch|slices?|bunch(?:es)?|stalks?|sprigs?|packets?|packs?)\.?(?=\s|$)/i;
  var DROP = /\b(fresh(ly)?|large|small|medium|big|extra|ripe|organic|whole|chopped|finely|roughly|minced|diced|sliced|grated|peeled|crushed|optional|about|heaped|level|good|quality|to taste|plus more|for serving)\b/gi;

  function singular(w) {
    if (/(ss|us|is)$/.test(w)) return w;
    if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (/(oes|ches|shes|xes)$/.test(w)) return w.slice(0, -2);
    if (/ves$/.test(w)) return w.slice(0, -3) + 'f';
    return w.replace(/s$/, '');
  }
  /* "2 large onions, chopped" -> {qty: 2, unit: null, name: 'onions', key: 'onion'} */
  function parse(line) {
    var text = String(line).trim(), p = parseLeadingQty(text), qty = p ? p.qty : null, rest = p ? p.rest : text, unit = null;
    var m = rest.match(UNIT_RE);
    if (m && qty != null) { var u = UNITS[m[1].toLowerCase().replace(/\.\s*|\s+/g, ' ').replace('fl oz', 'fl oz')] || UNITS[m[1].toLowerCase().replace(/[.\s]/g, '')]; if (u) { unit = u; rest = rest.slice(m[0].length).trim(); } }
    rest = rest.replace(/^of\s+/i, '');
    var name = rest.split(/,|\(|;| - /)[0].trim() || rest;
    var key = name.toLowerCase().replace(DROP, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).map(singular).join(' ');
    return { qty: qty, unit: unit, name: name, key: key || name.toLowerCase() };
  }
  function amount(qty, unit) {
    if (qty == null) return '';
    if (!unit) return formatQty(qty);
    var u = unit[0], q = qty;
    if (u === 'g' && q >= 1000) { u = 'kg'; q = q / 1000; } else if (u === 'ml' && q >= 1000) { u = 'l'; q = q / 1000; }
    return formatQty(Math.round(q * 100) / 100) + ' ' + (u === 'cup' && q > 1 ? 'cups' : u);
  }
  function display(qty, unit, name) {
    var a = amount(qty, unit);
    if (!a) return name;
    if (!unit && qty > 1 && !/s$/i.test(name) && /^[a-z]/i.test(name) && name.split(' ').length <= 3) name = plural(name);
    return a + ' ' + name;
  }
  function plural(n) { return /(s|x|ch|sh)$/i.test(n) ? n + 'es' : /[^aeiou]y$/i.test(n) ? n.slice(0, -1) + 'ies' : /o$/i.test(n) ? n + 'es' : n + 's'; }

  /* ---------- shop sections ---------- */
  var SECTIONS = [
    ['Fruit & veg', /\b(onion|garlic|ginger|shallot|tomato|potato|carrot|celery|pepper|chilli|chili|capsicum|lettuce|spinach|kale|cabbage|bok choy|broccoli|cauliflower|cucumber|zucchini|courgette|eggplant|aubergine|mushroom|corn|pea|bean sprout|spring onion|scallion|leek|herb|cilantro|coriander|parsley|basil|mint|dill|thyme|rosemary|lemongrass|lime|lemon|orange|apple|banana|berr|grape|mango|pineapple|melon|avocado|pandan|squash|pumpkin|sweet potato|radish|beet|asparagus|okra|kangkung|choy sum)\b/],
    ['Meat & seafood', /\b(chicken|beef|pork|lamb|mutton|duck|turkey|bacon|ham|sausage|mince|steak|rib|prawn|shrimp|fish|salmon|tuna|cod|squid|crab|clam|mussel|anchov|ikan bilis|fillet|thigh|breast|wing)\b/],
    ['Dairy & eggs', /\b(milk|cream|butter|cheese|yogurt|yoghurt|egg|ghee|parmesan|mozzarella|cheddar|feta|ricotta|mascarpone|condensed)\b/],
    ['Bakery', /\b(bread|bun|roll|tortilla|wrap|pita|baguette|croissant|naan|pastry|puff pastry|dumpling wrapper|wonton wrapper)\b/],
    ['Rice, pasta & grains', /\b(rice|pasta|spaghetti|noodle|macaroni|penne|oat|quinoa|couscous|barley|vermicelli|udon|ramen|flour|cornstarch|cornflour|breadcrumb|panko)\b/],
    ['Sauces & spices', /\b(soy sauce|oyster sauce|fish sauce|sauce|ketchup|mayo|mustard|vinegar|oil|salt|pepper|spice|cumin|turmeric|paprika|cinnamon|nutmeg|clove|star anise|five[- ]spice|curry|chili flake|sesame|miso|paste|stock|broth|bouillon|honey|syrup|sugar|vanilla|baking powder|baking soda|yeast|cocoa|chocolate|jam)\b/],
    ['Tins & dry goods', /\b(can|canned|tin|coconut milk|bean|lentil|chickpea|nut|almond|peanut|cashew|walnut|raisin|seed|dried)\b/],
    ['Frozen', /\b(frozen|ice cream|ice)\b/],
    ['Drinks', /\b(juice|soda|water|tea|coffee|wine|beer|rum|vodka|gin|whisk|tonic|cordial)\b/]
  ];
  function section(key) {
    if (/coconut (milk|cream)|\b(canned|tinned)\b/.test(key)) return 'Tins & dry goods';
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i][1].test(key)) return SECTIONS[i][0];
    return 'Other';
  }

  /* ---------- groceries ---------- */
  /* adds lines to the list, merging into what's already there (and not checked off) */
  function addLines(lines) {
    var added = 0, merged = 0;
    lines.forEach(function (line) {
      line = String(line).trim(); if (!line) return;
      var p = parse(line), fam = p.unit ? p.unit[1] : (p.qty != null ? 'count' : 'none');
      var had = state.groceries.filter(function (g) { return !g.checked && g.key === p.key && g.fam === fam; })[0];
      if (had && p.qty != null && had.qty != null) {
        if (p.unit) {                       // same family: add in base units, show in the existing unit (g/kg, ml/l adjust)
          var base = had.qty * had.unit[2] + p.qty * p.unit[2], u = had.unit;
          if (u[0] === 'kg') u = UNITS.g; if (u[0] === 'l') u = UNITS.ml;
          had.qty = base / u[2]; had.unit = u;
        } else had.qty += p.qty;
        had.text = display(had.qty, had.unit, had.name); merged++;
        return;
      }
      if (had && p.qty == null && had.qty == null) { merged++; return; }   // "salt" twice is still just salt
      state.groceries.push({ id: uid(), text: p.qty != null ? display(p.qty, p.unit, p.name) : line, name: p.name, key: p.key,
        qty: p.qty, unit: p.unit, fam: fam, section: section(p.key), checked: false });
      added++;
    });
    return { added: added, merged: merged };
  }
  /* items from older versions get their section and merge key on first use */
  function upgrade() {
    state.groceries.forEach(function (g) {
      if (g.key) return;
      var p = parse(g.text);
      g.name = p.name; g.key = p.key; g.qty = p.qty; g.unit = p.unit; g.fam = p.unit ? p.unit[1] : (p.qty != null ? 'count' : 'none'); g.section = section(p.key);
    });
  }
  function grouped(list) {
    var order = SECTIONS.map(function (s) { return s[0]; }).concat(['Other']), by = {};
    list.forEach(function (g) { (by[g.section || 'Other'] = by[g.section || 'Other'] || []).push(g); });
    return order.filter(function (s) { return by[s]; }).map(function (s) { return [s, by[s]]; });
  }
  function shareText() {
    var need = state.groceries.filter(function (g) { return !g.checked; });
    if (!need.length) return '';
    return '🛒 Shopping list (' + need.length + ')\n' + grouped(need).map(function (s) {
      return '\n*' + s[0] + '*\n' + s[1].map(function (g) { return '☐ ' + g.text; }).join('\n');
    }).join('\n') + '\n\nFrom Bambowl';
  }
  function share(anchor) {
    var text = shareText();
    if (!text) { toast('Nothing left to buy'); return; }
    openContextMenu(anchor, [
      { label: 'Send on WhatsApp', icon: 'send', onClick: function () { Native.openExternal('https://wa.me/?text=' + encodeURIComponent(text)); } },
      { label: 'Share another way', icon: 'share', onClick: function () { Native.share('Shopping list', text).then(function (r) { if (r === 'copied') toast('List copied'); }); } }
    ]);
  }

  /* ---------- units ---------- */
  var MODE_NAMES = { '': 'As written', metric: 'Metric', us: 'US cups' };
  function nice(n) { return n >= 100 ? Math.round(n / 5) * 5 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10; }
  function toMetric(qty, u) {
    if (u[1] === 'vol') { var ml = qty * u[2]; return ml >= 1000 ? [nice(ml / 1000), 'l'] : [nice(ml), 'ml']; }
    if (u[1] === 'mass') { var g = qty * u[2]; return g >= 1000 ? [Math.round(g / 100) / 10, 'kg'] : [nice(g), 'g']; }
    return null;
  }
  function toUS(qty, u) {
    if (u[1] === 'vol') {
      var ml = qty * u[2];
      if (ml >= 60) return [Math.round(ml / 240 * 4) / 4, 'cup'];
      if (ml >= 15) return [Math.round(ml / 15 * 2) / 2, 'tbsp'];
      return [Math.round(ml / 5 * 4) / 4, 'tsp'];
    }
    if (u[1] === 'mass') { var g = qty * u[2]; return g >= 454 ? [Math.round(g / 453.6 * 4) / 4, 'lb'] : [Math.round(g / 28.35 * 4) / 4 || 0.25, 'oz']; }
    return null;
  }
  /* one ingredient line in another measuring system ('' = as written) */
  function convertLine(text, mode) {
    if (!mode) return text;
    var p = parseLeadingQty(text); if (!p) return temps(text, mode);
    var m = p.rest.match(UNIT_RE); if (!m) return temps(text, mode);
    var u = UNITS[m[1].toLowerCase().replace(/[.\s]/g, '')] || UNITS[m[1].toLowerCase()]; if (!u) return text;
    var already = mode === 'metric' ? /^(g|kg|ml|l|tsp|tbsp)$/.test(u[0]) : /^(cup|tbsp|tsp|oz|lb|fl oz|pint|quart)$/.test(u[0]);   // spoons are used everywhere
    if (already || (mode === 'us' && u[0] !== 'g' && u[0] !== 'kg' && u[0] !== 'ml' && u[0] !== 'l')) return temps(text, mode);
    var to = mode === 'metric' ? toMetric(p.qty, u) : toUS(p.qty, u); if (!to) return text;
    var unit = to[1] === 'cup' && to[0] > 1 ? 'cups' : to[1];
    return formatQty(to[0]) + ' ' + unit + ' ' + p.rest.slice(m[0].length).trim();
  }
  /* oven temperatures in step text: 350°F -> 175°C and back */
  function temps(text, mode) {
    if (!mode) return text;
    return String(text).replace(/(\d{2,3})\s*°?\s*(F|C)\b(?!\w)/g, function (all, n, s) {
      n = +n;
      if (mode === 'metric' && s === 'F') return Math.round((n - 32) * 5 / 9 / 5) * 5 + '°C';
      if (mode === 'us' && s === 'C') return Math.round((n * 9 / 5 + 32) / 5) * 5 + '°F';
      return all;
    });
  }

  /* ---------- what can I cook, and what a recipe still needs ---------- */
  var BASICS = /\b(salt|pepper|water|oil|sugar)\b/;                 // nobody lists these in their fridge
  // "chicken, 2 eggs and rice" -> ['chicken', 'egg', 'rice'] (the same reading as an ingredient's key)
  function haveWords(have) {
    if (Array.isArray(have)) return have.filter(Boolean);
    return String(have || '').toLowerCase().split(/[,\n;]+|\band\b/).map(function (w) { return parse(w.trim()).key; }).filter(function (w) { return w.length > 1; });
  }
  function has(key, words) { return words.some(function (w) { return key === w || (' ' + key + ' ').indexOf(' ' + w + ' ') >= 0; }); }
  // have: typed text, or a list of keys (My fridge). Your saved recipes that use any of it, best match first
  function cookable(have) {
    var words = haveWords(have);
    if (!words.length) return [];
    return state.recipes.map(function (r) {
      var keys = (r.ingredients || []).filter(function (i) { return i.type !== 'heading'; }).map(function (i) { return parse(i.text).key; });
      var used = words.filter(function (w) { return keys.some(function (k) { return has(k, [w]); }); });
      var missing = keys.filter(function (k) { return !BASICS.test(k) && !has(k, words); });
      return { r: r, used: used, missing: missing };
    }).filter(function (x) { return x.used.length; })
      .sort(function (a, b) { return b.used.length - a.used.length || a.missing.length - b.missing.length; });
  }
  // a recipe against what you have: which ingredient lines are covered and which are missing (basics count as covered)
  function needs(r, have) {
    var words = haveWords(have), out = { total: 0, have: [], missing: [] };
    (r.ingredients || []).forEach(function (i) {
      if (i.type === 'heading' || !String(i.text || '').trim()) return;
      var k = parse(i.text).key; out.total++;
      (BASICS.test(k) || has(k, words) ? out.have : out.missing).push(i);
    });
    return out;
  }

  /* ---------- meal plan ---------- */
  function addDayInto(from, to) {
    var src = state.mealPlan[from]; if (!src) return 0;
    var dst = ensureMealDay(to), n = 0;
    Object.keys(src).forEach(function (m) {
      (src[m] || []).forEach(function (rid) { if (getRecipe(rid) && dst[m].indexOf(rid) < 0) { dst[m].push(rid); n++; } });
    });
    return n;
  }
  function copyLastWeek(weekStart) {
    var n = 0;
    for (var i = 0; i < 7; i++) n += addDayInto(addDays(weekStart, i - 7), addDays(weekStart, i));
    return n;
  }
  function clearWeek(weekStart) { for (var i = 0; i < 7; i++) delete state.mealPlan[addDays(weekStart, i)]; }

  return { parse: parse, addLines: addLines, upgrade: upgrade, grouped: grouped, shareText: shareText, share: share,
           convertLine: convertLine, temps: temps, MODE_NAMES: MODE_NAMES, cookable: cookable, needs: needs, haveWords: haveWords,
           addDayInto: addDayInto, copyLastWeek: copyLastWeek, clearWeek: clearWeek };
})();
