/* Reading recipe text without AI: a video description or post caption (YouTube, TikTok, Instagram, Facebook,
   Xiaohongshu), typed or pasted text, or text read from a photo.
   - Clean: leaves out hashtags, links, @mentions on their own line, "subscribe / follow" lines, video chapters (0:00 …),
     discount codes and music or business lines. Hashtags become tags; the title loses them.
   - Headings decide the sections, in English or Chinese, with or without emoji, colons or brackets: ingredients
     ("Ingredients", "Full recipe", "What you need", 食材 …), steps ("Method", "Instructions", "Directions", 做法 …),
     nutrition ("Nutrition", "Macros", "Macros & fibre (entire plate)" …), notes ("Notes", "Tips", 小贴士 …), and
     sections that aren't the recipe ("Verdict", "Rating", "Music", "Shop" …), which are left out.
     Credits ("Full credit to @…", "Inspired by …") always go to the notes.
   - An ingredient broken over two lines is joined; "Gelatin powder — 30g" becomes "30g gelatin powder".
   - Serves / makes / prep time / cook time lines fill those fields; nutrition lines fill the nutrition.
   A "Tags: a, b" line gives tags too.
   split(text) gives the parts; sorted(text) writes them back as tidy text with headings (and a Tags line), for the person to check in the
   recipe-text sheet before Continue (which reads it again with split). The AI tidy-up also uses split() as a safety
   net: whatever the AI drops that the text clearly has (an ingredient, a step, a nutrition value) is put back. */
var RecipeText = (function () {
  var ING = /^(ingredients?( list)?|full recipe|the recipe|recipe|what you('|’)?ll need|you('|’)?ll need|what you need|you need|shopping list|for (the )?[\p{L} ]{2,24}|食材|材料|用料|配料|主料|辅料|调料|调味料|酱汁|腌料|准备|准备材料|所需材料|食材准备|材料准备)$/iu;
  var STEP = /^(instructions?|steps?|method|directions?|preparation|how to (make|cook)( it| them| this)?|to make|做法|步骤|制作步骤|做法步骤|制作方法|制作过程|烹饪步骤|烹饪方法|方法|教程|详细做法)$/i;
  var NOTE = /^(notes?|tips?|recipe notes?|chef('|’)?s tips?|storage|to store|serving suggestions?|to serve|equipment|tools( needed)?|小贴士|贴士|小提示|注意|注意事项|温馨提示|心得)$/i;
  var NUT = /^(nutrition( facts| info(rmation)?| per serving)?|per (serving|portion)|nutritional (info(rmation)?|values?|facts)|macros?( ?(&|and) ?(fib(re|er)|calories|nutrition))?|macro(nutrient)?s? breakdown|calories ?(&|and) ?macros|营养成分|营养)$/i;
  var SKIP = /^(verdict|rating|my rating|score|review|my review|final thoughts|music|songs?|sound|chapters|timestamps|links|shop( my [\p{L} ]+)?|merch|affiliate( links)?|follow me|socials?|connect with me|business( inquiries| enquiries)?|contact|disclaimer|faq)$/iu;
  var SUBHEAD = /^for (the )?[\p{L} ]{2,24}$/iu;
  var STEP_NUM = /^(step\s*\d+\s*[:.)\-–]?|第\s*[一二三四五六七八九十百\d]+\s*步\s*[:：、.，,]?|步骤\s*\d+\s*[:：、.]?|\d+\s*[.)、:：）](?!\d)|[①-⑳❶-❿➀-➓]|\d️?⃣)\s*/i;
  var NOISE_TAGS = /^(shorts?|fyp|foryou|foryoupage|viral|reels?|trending|explore|xyzbca|tiktok|youtube|instagram|recipe|recipes)$/i;
  var UNIT = '(?:kg|g|grams?|mg|ml|l|litres?|liters?|cups?|tbsps?|tsps?|tablespoons?|teaspoons?|oz|ounces?|lbs?|pounds?|pinch(?:es)?|cloves?|cans?|slices?|pieces?|sticks?|handfuls?)';
  var QTY = new RegExp('^((?:about|approx\\.?|approximately|around|roughly|~)\\s*)?[\\d¼½¾⅓⅔⅛][\\d.,/¼½¾⅓⅔⅛]*\\s*' + UNIT + '?\\.?(\\s*(?:-|–|to)\\s*[\\d.,/]+\\s*' + UNIT + '?\\.?)?(?![\\p{L}])', 'iu');

  function bare(l) { return l.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{N})）]+$/u, '').trim(); }
  function junk(l) {
    return /^(#[^#\s]+(\[话题\])?#?\s*)+$/u.test(l) || /^@\S+(\s+@\S+)*$/.test(l)
      || /^(subscribe|follow (me|us)|like (and|&) subscribe|please like|turn on notifications|don('|’)t forget to)\b/i.test(l)
      || /^\d{1,2}:\d{2}(:\d{2})?\s/.test(l)                                                    // video chapters
      || /\b(use (my )?code|discount code|promo code|\d+% off|affiliate|sponsored|link in (my )?bio|shop now)\b|#ad\b/i.test(l)
      || /^(music|song|sound|business|email|instagram|tiktok|facebook|twitter|website|patreon|camera|editing)\s*[:：-]/i.test(l)
      || /^(video title|description|comment by the creator|comment the user pointed to)\s*[:：]/i.test(l);
  }
  function credit(l) { return /^(full |all |original )?credits?\b|\b(inspired by|original (recipe|idea|inspiration)|recipe (by|from|adapted from)|adapted from|full credit to)\b/i.test(l); }
  /* one line: Xiaohongshu topics and stickers, trailing hashtags and links out, spaces tidied */
  function tidyLine(l) {
    return l.replace(/#[^#\n]{1,30}\[话题\]#?/g, ' ').replace(/\[[^\]\s]{1,8}R\]/g, '').replace(/https?:\/\/\S+/g, ' ')
      .replace(/(\s#[^\s#]+)+\s*$/u, '').replace(/\s+/g, ' ').trim();
  }
  function kindOf(s) {
    s = bare(s);
    return ING.test(s) ? 'ing' : STEP.test(s) ? 'step' : NUT.test(s) ? 'nut' : NOTE.test(s) ? 'note' : SKIP.test(s) ? 'skip' : '';
  }
  /* a heading line: {kind, rest (text after "Heading:"), paren (what's in brackets after it), sub (a "For the sauce" heading)} */
  function heading(l) {
    var lead = l.replace(/^[^\p{L}\p{N}【\[(（]+/u, '');
    var p = /^(.{1,30}?)\s*[(（]([^)）]{1,40})[)）]\s*$/.exec(bare(lead));
    if (p && kindOf(p[1])) return { kind: kindOf(p[1]), rest: '', paren: p[2].trim(), sub: SUBHEAD.test(bare(p[1])) ? bare(p[1]) : '' };
    var b = bare(l);
    if (b.length <= 30 && kindOf(b)) return { kind: kindOf(b), rest: '', paren: '', sub: SUBHEAD.test(b) ? b : '' };
    var m = /^[【\[(（]\s*([^】\])）]{1,24})\s*[】\])）]\s*[:：]?\s*(.+)$/.exec(lead) || /^(.{1,24}?)\s*[:：]\s*(.+)$/.exec(lead.replace(/^[^\p{L}\p{N}]+/u, ''));
    if (m && kindOf(m[1]) && !SUBHEAD.test(bare(m[1]))) return { kind: kindOf(m[1]), rest: m[2].trim(), paren: '', sub: '' };
    return null;
  }

  /* ---------- nutrition ---------- */
  var NUT_LABEL = [[/^(calories|cals?|kcals?|energy)$/i, 'calories'], [/^(protein)$/i, 'proteinContent'],
    [/^(carbs|carbohydrates?|total carbs|total carbohydrates?)$/i, 'carbohydrateContent'], [/^(fat|fats|total fat)$/i, 'fatContent'],
    [/^(sat(urated)? fat)$/i, 'saturatedFatContent'], [/^(fib(re|er)s?|dietary fib(re|er))$/i, 'fiberContent'],
    [/^(sugars?|total sugars?)$/i, 'sugarContent'], [/^(sodium)$/i, 'sodiumContent']];
  function nutField(label) { label = label.trim(); for (var i = 0; i < NUT_LABEL.length; i++) if (NUT_LABEL[i][0].test(label)) return NUT_LABEL[i][1]; return ''; }
  /* "Calories: 110 cals", "Protein - 14g", "~25g carbs" -> [[field, "110 cals"], …] (several on one line too) */
  var COMMON = /^(calories|proteinContent|carbohydrateContent|fatContent|saturatedFatContent|fiberContent)$/;
  /* loose: inside a nutrition section ("14g protein" too, and sugar and sodium) */
  function nutValues(l, loose) {
    var out = [], s = bare(l).replace(/[~≈]/g, ''), m;
    var re1 = /([\p{L} ]{3,22}?)\s*[:：=-]\s*(\d[\d.,]*\s*(?:kcals?|cals?|calories|g|grams?|mg)?)/giu, re2 = /(\d[\d.,]*)\s*(kcals?|cals?|calories|g|grams?|mg)\s+(?:of\s+)?([\p{L} ]{3,20})/giu;
    while ((m = re1.exec(s))) { var f = nutField(m[1]); if (f) out.push([f, m[2]]); }
    if (!out.length && loose) {
      while ((m = re2.exec(s))) { var f2 = nutField(m[3].trim().split(/\s+(and|&)\s+|,/)[0]); if (f2) out.push([f2, m[1] + ' ' + m[2]]); }
      var c = /(\d[\d.,]*)\s*(kcals?|cals?|calories)\b/i.exec(s);                  // "520 kcal | 18g protein": calories without a label
      if (c && !out.some(function (v) { return v[0] === 'calories'; })) out.unshift(['calories', c[1] + ' ' + c[2]]);
    }
    return loose || out.some(function (v) { return COMMON.test(v[0]); }) ? out : [];
  }
  /* a line of nutrition: in a nutrition section, or "Calories: 250" style anywhere outside the ingredients */
  function isNutLine(l, loose) { var v = nutValues(l, loose); return v.length > 0 && bare(l).length < 90 && v.length >= Math.ceil(bare(l).split(/[,|•·]/).length / 2); }

  /* ---------- other bits ---------- */
  function minutes(s) {
    var h = /(\d+(?:\.\d+)?)\s*(h|hrs?|hours?)\b/i.exec(s), m = /(\d+)\s*(m|mins?|minutes?)\b/i.exec(s), t = 0;
    if (h) t += Math.round(parseFloat(h[1]) * 60);
    if (m) t += parseInt(m[1], 10);
    return t || null;
  }
  /* "Gelatin powder — 30g to 40g (bloomed …)" -> "30g to 40g gelatin powder (bloomed …)"; "Apples — 4 small apples" -> "4 small apples" */
  function amountFirst(l) {
    var m = /^(.{2,40}?)\s+[—–]\s+(.+)$/.exec(l) || /^(.{2,40}?)\s+-\s+(.+)$/.exec(l);
    if (!m || !/^\p{L}/u.test(m[1]) || parseLeadingQty(m[1]) || !QTY.test(m[2])) return l;
    var name = m[1].replace(/[:：]$/, '').trim(), right = m[2].trim();
    var key = name.toLowerCase().split(/\s+/)[0].replace(/(es|s)$/, '');
    if (key.length > 2 && right.toLowerCase().indexOf(key) >= 0) return right;
    var q = QTY.exec(right)[0].trim(), rest = right.slice(QTY.exec(right)[0].length).trim();
    if (/^[A-Z][a-z]/.test(name)) name = name.charAt(0).toLowerCase() + name.slice(1);
    return q + ' ' + name + (rest ? (/^[(,]/.test(rest) ? (rest.charAt(0) === ',' ? '' : ' ') : ', ') + rest : '');
  }
  /* ingredient lines with an unclosed bracket, or ending in "/", carry on in the next line (bullets already off) */
  function joinBroken(list) {
    var out = [];
    list.forEach(function (l) {
      var prev = out[out.length - 1], open = prev ? (prev.match(/[(（]/g) || []).length - (prev.match(/[)）]/g) || []).length : 0;
      if (prev && (open > 0 || /\/$/.test(prev))) out[out.length - 1] = prev + (/\/$/.test(prev) ? '' : ' ') + l;
      else out.push(l);
    });
    return out;
  }
  function hashtags(text) {
    var seen = {}, out = [], re = /#([\p{L}\p{N}_]+)(?:\[话题\])?#?/gu, m;
    while ((m = re.exec(String(text || '')))) {
      var t = m[1];
      if (/^\d+$/.test(t) || NOISE_TAGS.test(t) || seen[t.toLowerCase()]) continue;
      seen[t.toLowerCase()] = 1; out.push(t);
    }
    return out.slice(0, 8);
  }
  /* a post's title: no hashtags, site names or emoji around it */
  function title(t) {
    return String(t || '').replace(/#[^#\s]+(\[话题\])?#?/gu, ' ').replace(/\s*[|·•-]\s*(TikTok|Instagram|Facebook|YouTube|小红书)\s*$/i, '')
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})!?.]+$/gu, '').replace(/\s+/g, ' ').trim()
      .replace(/^(tiktok|instagram|facebook|youtube)$/i, '');
  }

  /* text -> {ingredients: [{type, text}], steps: [{type, text}], notes: [], nutrition: {schema.org fields, servingSize} | null,
              servings, prepMin, cookMin, tags} */
  function key(s) { return bare(title(s)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
  function split(text, titleText) {
    var tags = hashtags(text), named = key(titleText || ''), listed = [];
    var lines = String(text || '').split(/\r?\n/).map(tidyLine).filter(function (l) { return l && !junk(l) && !(named && key(l) === named); });   // the title again: once is enough
    var parts = { pre: [], ing: [], step: [], note: [], nut: [] }, at = 'pre', heads = {}, credits = [], nut = {}, per = '';
    var out = { servings: null, prepMin: null, cookMin: null };
    lines.forEach(function (l) {
      var b = bare(l), m;
      if (credit(b)) { credits.push(l.replace(/^[^\p{L}\p{N}@]+/u, '')); return; }
      if ((m = /^tags?\s*[:：]\s*(.*)$/i.exec(l.replace(/^[^\p{L}\p{N}]+/u, '')))) { listed = listed.concat(m[1].split(/[,，、;#]+/).map(function (t) { return t.trim(); }).filter(Boolean)); return; }   // "Tags: a, b" (sorted() writes it)
      if (b.length < 40 && (m = /^(serves|servings?|yield|makes|portions?)\b\s*[:：-]?\s*(\d+)/i.exec(b))) { out.servings = +m[2]; return; }
      if (b.length < 40 && /^(prep|preparation)( time)?\s*[:：-]/i.test(b)) { out.prepMin = minutes(b); return; }
      if (b.length < 40 && /^(cook|cooking|bake|baking)( time)?\s*[:：-]/i.test(b)) { out.cookMin = minutes(b); return; }
      if (b.length < 40 && /^total( time)?\s*[:：-]/i.test(b)) return;
      var h = heading(l);
      if (h && h.sub && at === 'step') { parts.step.push({ heading: h.sub }); return; }   // "For the sauce" among the steps
      if (h) {
        at = h.kind === 'skip' ? 'skip' : h.kind; heads[at] = true;
        if (h.kind === 'nut' && h.paren) per = h.paren;
        if (h.kind === 'ing' && h.paren && (m = /(serves|makes|for)\s*(\d+)/i.exec(h.paren))) out.servings = +m[2];
        if (h.sub) parts[at === 'step' ? 'step' : 'ing'].push({ heading: h.sub });
        if (h.rest && at !== 'skip') (at === 'nut' ? parts.nut : parts[at]).push(h.rest);
        return;
      }
      if (at === 'skip') return;
      if (at === 'nut' || (at !== 'ing' && isNutLine(l, false))) {
        if (isNutLine(l, at === 'nut')) parts.nut.push(l);
        else if (at === 'nut' && /\bper\b/i.test(b) && b.length < 30) per = b;
        else parts.note.push(l);
        return;
      }
      parts[at].push(l);
    });
    parts.nut.forEach(function (l) { nutValues(l, true).forEach(function (v) { if (!nut[v[0]]) nut[v[0]] = v[1]; }); });
    if (!out.servings && Object.keys(nut).length && /\b(entire|whole|total|batch|all|plate|tray|pan|recipe)\b/i.test(per)) out.servings = 1;   // numbers for the whole lot: one serving

    var ing = parts.ing, steps = parts.step, notes = parts.note.slice();
    var plain = function (x) { return typeof x === 'string'; };
    var sentence = function (l) { return /[.!?]$/.test(l) && l.split(/\s+/).length >= 4; };
    if (!heads.ing && !heads.step) {                     // no headings: amounts and short lines are ingredients; sentences before them an introduction
      var all = parts.pre.concat(parts.note.filter(plain)), firstIng = -1;
      notes = [];
      ing = all.filter(function (l) { return !STEP_NUM.test(l) && (parseLeadingQty(l) || (l.length < 48 && !sentence(l))); });
      all.forEach(function (l, i) { if (firstIng < 0 && ing.indexOf(l) >= 0) firstIng = i; });
      notes = all.filter(function (l, i) { return ing.indexOf(l) < 0 && i < firstIng; });
      steps = all.filter(function (l, i) { return ing.indexOf(l) < 0 && i > firstIng; });
    } else if (!heads.ing) {                             // only a steps heading: what comes before it is the ingredients
      ing = parts.pre;
    } else if (parts.pre.length) {                       // text before the ingredients is an introduction
      notes = parts.pre.concat(notes);
    }
    if (heads.ing && !heads.step && ing.filter(plain).length > 3) {   // ingredients but no steps heading: numbered or long lines are steps
      var moved = ing.filter(function (l) { return plain(l) && (STEP_NUM.test(l) || l.length > 70); });
      if (moved.length) { steps = steps.concat(moved); ing = ing.filter(function (l) { return moved.indexOf(l) === -1; }); }
    }
    // a bulleted list with a few short unbulleted lines between ("Roasted veggies", "Soup"): those name the parts of the dish
    var BUL = /^\s*[•·▪◦●○■□▢✅✔☑➤►▶\-–—*+]\s*/u, pl = ing.filter(plain);
    if (pl.length >= 4 && pl.filter(function (l) { return BUL.test(l); }).length >= pl.length * 0.6) {
      ing = ing.map(function (l, i) {
        var nx = ing[i + 1];
        return plain(l) && !BUL.test(l) && !/\d|[¼½¾⅓⅔⅛]/.test(l) && l.split(/\s+/).length <= 5 && nx && plain(nx) && BUL.test(nx) ? { heading: l.replace(/[:：]\s*$/, '').trim() } : l;
      });
    }
    // ingredients: joined where a line was broken, one per line (Chinese lists), amount first
    var ingOut = [];
    var flush = function (run) {
      joinBroken(run.map(function (l) { return l.replace(/^[^\p{L}\p{N}(（¼½¾⅓⅔⅛~]+/u, '').trim(); }).filter(Boolean)).reduce(function (o, l) { return o.concat(/[、，；;]/.test(l) && !parseLeadingQty(l) && !/[(（]/.test(l) ? l.split(/[、，；;]+/) : [l]); }, [])
        .map(function (l) { return amountFirst(l.replace(/^[^\p{L}\p{N}(（¼½¾⅓⅔⅛~]+/u, '').trim()); })
        .filter(function (l) { return l && !/^ingredients?$/i.test(l); })
        .forEach(function (l) { ingOut.push({ type: 'item', text: l }); });
    };
    var run = [];
    ing.forEach(function (l) { if (plain(l)) run.push(l); else { flush(run); run = []; ingOut.push({ type: 'heading', text: l.heading }); } });
    flush(run);
    // steps: numbers and bullets off; a line that carries on the one before is joined to it
    var stepOut = [];
    steps.forEach(function (l) {
      if (!plain(l)) { stepOut.push({ type: 'heading', text: l.heading }); return; }
      var numbered = STEP_NUM.test(l.replace(/^[^\p{L}\p{N}]+/u, '')), t = l.replace(/^[^\p{L}\p{N}]+/u, '').replace(STEP_NUM, '').replace(/^[^\p{L}\p{N}(（]+/u, '').trim();
      var prev = stepOut[stepOut.length - 1];
      if (!t) return;
      if (prev && prev.type === 'item' && !numbered && /^[a-z]/.test(t) && !/[.!?]$/.test(prev.text)) prev.text += ' ' + t;
      else stepOut.push({ type: 'item', text: t });
    });
    out.ingredients = once(ingOut); out.steps = once(stepOut);
    out.notes = notes.filter(plain).concat(credits);
    out.nutrition = Object.keys(nut).length ? Object.assign({ servingSize: per }, nut) : null;
    var seen = {};
    out.tags = listed.concat(tags).filter(function (t) { var k = t.toLowerCase(); return !seen[k] && (seen[k] = 1); }).slice(0, 10);
    out.headed = { ing: !!heads.ing, step: !!heads.step };   // the text named its sections (so the parts can be relied on)
    return out;
  }

  /* the parts written back as text with headings, for the person to check before Continue */
  /* opt (for Tidy up's input): {nutrition: false, tags: false} leaves those blocks out */
  function sorted(text, titleText, opt) {
    var r = split(text, titleText), blocks = [];
    opt = opt || {};
    var list = function (items, numbered) {
      var n = 0;
      return items.map(function (x) { return x.type === 'heading' ? x.text + ':' : numbered ? (++n) + '. ' + x.text : x.text; }).join('\n');
    };
    if (r.servings) blocks.push('Serves ' + r.servings);
    if (r.ingredients.length) blocks.push('Ingredients\n' + list(r.ingredients));
    if (r.steps.length) blocks.push('Instructions\n' + list(r.steps, true));   // Bambowl's word, whatever the creator called it
    if (r.nutrition && opt.nutrition !== false) {
      var names = { calories: 'Calories', proteinContent: 'Protein', carbohydrateContent: 'Carbohydrates', fatContent: 'Fat', saturatedFatContent: 'Saturated fat',
                    fiberContent: 'Fibre', sugarContent: 'Sugar', sodiumContent: 'Sodium' };
      blocks.push('Nutrition' + (r.nutrition.servingSize ? ' (' + r.nutrition.servingSize + ')' : '') + '\n' +
        Object.keys(names).filter(function (k) { return r.nutrition[k]; }).map(function (k) { return names[k] + ': ' + r.nutrition[k]; }).join('\n'));
    }
    if (r.notes.length) blocks.push('Notes\n' + r.notes.join('\n'));
    var tags = r.tags.concat(hashtags(titleText)).filter(function (t, i, a) { return a.map(function (x) { return x.toLowerCase(); }).indexOf(t.toLowerCase()) === i; }).slice(0, 10);
    if (tags.length && opt.tags !== false) blocks.push('Tags: ' + tags.join(', '));       // read back by split(), so a tag deleted here stays deleted
    return { text: blocks.join('\n\n'), found: r.ingredients.length + r.steps.length > 0, tags: tags };
  }

  /* The same recipe pasted or posted twice (a caption repeated in a comment, a page that prints its recipe again):
     a part that says exactly what an earlier part said is dropped. Parts are the runs between headings; with no
     headings, a second half that repeats the first. Single repeated lines stay ("salt, to taste" in two parts). */
  function once(list) {
    var norm = function (x) { return String(x.text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); };
    var blocks = [], cur = null;
    list.forEach(function (x) { if (x.type === 'heading' || !cur) { cur = { head: x.type === 'heading' ? x : null, items: [] }; blocks.push(cur); } if (x.type !== 'heading') cur.items.push(x); });
    var seen = {}, out = [];
    blocks.forEach(function (b) {
      var k = b.items.map(norm).join('|');
      if (b.items.length >= 2 && seen[k]) return;                      // said before, whatever its heading
      if (b.items.length >= 2) seen[k] = 1;
      if (b.head) out.push(b.head); out = out.concat(b.items);
    });
    var items = out.filter(function (x) { return x.type !== 'heading'; }), n = items.length;
    if (n >= 4 && out.length === n) {                                // no headings: A B C (x) A B C, the end says the start again
      for (var k = Math.floor(n / 2); k >= 2; k--) {
        if (items.slice(0, k).map(norm).join('|') !== items.slice(n - k).map(norm).join('|')) continue;
        var mid = items.slice(k, n - k);
        if (mid.length <= 1) { out = items.slice(0, k).concat(mid.filter(function (x) { return !/[:：]\s*$/.test(x.text); })); break; }   // a lone "…recipe:" between the copies goes too
      }
    }
    return out;
  }
  /* a heading that only names the section ("Full recipe", "Ingredients", "Method"), not a part of the dish ("For the sauce") */
  function generic(t) { var b = bare(String(t || '')); return (ING.test(b) || STEP.test(b)) && !SUBHEAD.test(b); }

  return { split: split, sorted: sorted, title: title, hashtags: hashtags, amountFirst: amountFirst, generic: generic, once: once };
})();
