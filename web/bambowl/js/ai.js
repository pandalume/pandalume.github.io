/* AI tidy-up: turns messy pasted or photographed recipe text into a structured recipe.
   Available only to accounts an owner switched to Family (Friends › profile): they use "Bambowl AI" through Bambowl's server (Cloud.ai), up to their
   profile level's daily amount. Everyone else never sees AI in the app (body.no-ai hides every trace of it).
   Owner accounts also get a developer section: their own OpenRouter key and model, used first. */
var AI = (function () {
  var BASE = 'https://openrouter.ai/api/v1';
  /* the few free models offered, best first; whichever OpenRouter still lists are shown */
  var FEATURED = ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free'];
  var MAX_SHOWN = 4;

  function cfg() {
    var a = state.prefs.ai;
    if (!a || (a.preset && a.preset !== 'openrouter')) a = state.prefs.ai = { apiKey: '', model: '' };   // other servers are no longer offered
    delete a.preset; delete a.baseUrl;
    return a;
  }
  /* owners: their own key first; without one (or when it refuses), the shared AI */
  function owner() { return !!(window.Cloud && Cloud.info().owner); }
  function ownReady() { var c = cfg(); return owner() && !!(c.apiKey.trim() && c.model.trim()); }
  function sharedReady() { return !!(window.Cloud && Cloud.aiAvailable()); }
  function ready() { return ownReady() || sharedReady(); }
  /* shows or hides everything about AI in the app */
  function applyVisibility() { document.body.classList.toggle('no-ai', !ready() && !owner()); }
  function label() { return ownReady() ? modelName(cfg().model.trim()) : sharedReady() ? 'Bambowl AI' : ''; }
  function modelName(id) { return id.replace(/:free$/, '').split('/').pop(); }
    function headers() {
    return { 'content-type': 'application/json', authorization: 'Bearer ' + cfg().apiKey.trim(), 'X-Title': 'Bambowl' };
  }
  function errorMsg(res) {
    try { var j = JSON.parse(res.body); return String((j.error && (j.error.message || j.error)) || j.message || ''); } catch (e) { return (res.body || '').slice(0, 160); }
  }
  /* a refusal about the key or account (stop) vs. one about this model only (skip it): OpenRouter answers 403 for both */
  function keyProblem(res) {
    if (res.status === 401) return true;
    if (res.status !== 403) return false;
    var m = errorMsg(res);
    return /\bkey\b|disabled|banned|account|user not found/i.test(m) && !/model|only available|not available|harness|:free\b/i.test(m);
  }
  /* models that refused to work with an app like this (403 about the model, or a 402 "not free"): skipped for a week */
  var UNUSABLE = 'bambowl_ai_unusable';
  function unusableList() { try { return JSON.parse(localStorage.getItem(UNUSABLE)) || {}; } catch (e) { return {}; } }
  function usable(id) { var t = unusableList()[id]; return !t || t < Date.now(); }
  function markUnusable(id) { var u = unusableList(); u[id] = Date.now() + 7 * 864e5; try { localStorage.setItem(UNUSABLE, JSON.stringify(u)); } catch (e) { /* full */ } }

  function errorText(res) {
    var msg = errorMsg(res);
    if (keyProblem(res)) return 'OpenRouter rejected the key. Check it in Account \u203a AI tidy-up' + (msg ? ' (' + msg + ').' : '.');
    if (res.status === 403) return 'That model can\u2019t be used from Bambowl' + (msg ? ' (' + msg + ')' : '') + '. Pick another one.';
    if (res.status === 402) return 'That model is not free. Pick one of the free models in Account \u203a AI tidy-up.';
    if (res.status === 404) return 'OpenRouter no longer offers that model. Pick another in Account \u203a AI tidy-up.';
    if (res.status === 429) return 'Today\u2019s free OpenRouter limit is used up, or the model is busy. Try again later or pick another model.';
    return 'OpenRouter replied ' + res.status + (msg ? ': ' + msg : '');
  }
  function reachError(e) {
    var m = String(e && e.message || e);
    if (/timeout|timed out/i.test(m)) return 'The model took too long to answer. Try again or pick another model.';
    return 'Could not reach OpenRouter. Check your internet connection.';
  }

  /* the featured free models OpenRouter still offers (public list, no key needed) */
  var known = [], names = {};   // the free models from the last list (for falling back) and their friendly names
  function listModels() {
    return Native.http({ url: BASE + '/models', timeout: 15000 }).then(function (res) {
      if (res.status !== 200) throw new Error('OpenRouter replied ' + res.status + '.');
      var all = (JSON.parse(res.body).data || []).filter(function (m) { return /:free$/.test(m.id); });
      var byId = {}; all.forEach(function (m) { byId[m.id] = m; });
      all = all.filter(function (m) { return usable(m.id); });      // ones that refused to work lately stay hidden
      var picked = FEATURED.filter(function (id) { return byId[id] && usable(id); }).map(function (id) { return byId[id]; });
      all.sort(function (a, b) { return (b.context_length || 0) - (a.context_length || 0); }).forEach(function (m) {
        if (picked.length < MAX_SHOWN && picked.indexOf(m) < 0 && (m.context_length || 0) >= 32000) picked.push(m);
      });
      known = picked.map(function (m) { return m.id; });
      return picked.slice(0, MAX_SHOWN).map(function (m) {
        var name = (m.name || modelName(m.id)).replace(/^[^:]+:\s*/, '').replace(/\s*\(free\)\s*$/i, '');
        names[m.id] = name; return { id: m.id, name: name };
      });
    }, function (e) { throw new Error(reachError(e)); });
  }

  function content(res) {
    var j = JSON.parse(res.body);
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  }
  /* the chosen model first; if it's busy (429), gone (404) or down (5xx), the next free models in turn (up to 4 in all).
     Resolves with the text; ownChat.used says which model answered. */
  function ownChat(messages, wantJson) {
    var chosen = cfg().model.trim();
    var order = [chosen].concat(known.length ? known : FEATURED).filter(function (id, i, a) { return id && a.indexOf(id) === i && (id === chosen || usable(id)); }).slice(0, 4);
    function attempt(i, json, think) {
      var payload = { model: order[i], messages: messages, temperature: 0.1, stream: false, max_tokens: 3000 };
      if (!think) payload.reasoning = { effort: 'none' };      // tidying needs no thinking first; without it answers come several times faster
      if (json) payload.response_format = { type: 'json_object' };
      return Native.http({ method: 'POST', url: BASE + '/chat/completions', headers: headers(), body: JSON.stringify(payload), timeout: 180000 })
        .then(function (res) {
          // some free models reject response_format: retry once without it
          if (res.status === 400 && json && /response_format|json/i.test(res.body)) return attempt(i, false, think);
          if (res.status === 400 && !think && /reason|effort|thinking/i.test(res.body)) return attempt(i, json, true);   // a model that must think
          var modelRefused = res.status === 402 || (res.status === 403 && !keyProblem(res));
          if (modelRefused) markUnusable(order[i]);
          if ((res.status === 429 || res.status === 404 || res.status >= 500 || modelRefused) && i + 1 < order.length) {
            ownChat.skipped.push({ id: order[i], unusable: modelRefused });
            return attempt(i + 1, wantJson);
          }
          if (res.status !== 200) { var e = new Error(errorText(res)); e.fallback = [401, 402, 403, 429].indexOf(res.status) >= 0; throw e; }
          var text = content(res);
          if (!text.trim() && i + 1 < order.length) return attempt(i + 1, wantJson);
          ownChat.used = order[i];
          return text;
        }, function (e) { throw new Error(reachError(e)); });
    }
    ownChat.used = ''; ownChat.skipped = [];
    return attempt(0, wantJson);
  }
  function sharedChat(messages, wantJson) {
    var payload = { messages: messages, temperature: 0.1 };
    if (wantJson) payload.response_format = { type: 'json_object' };
    return Cloud.ai(payload).then(function (res) {
      if (res.status === 400 && wantJson && /response_format|json/i.test(res.body)) return sharedChat(messages, false);
      if (res.status !== 200) {
        var msg = ''; try { var j = JSON.parse(res.body); msg = j.error && (j.error.message || j.error) || ''; } catch (e) { /* not JSON */ }
        throw new Error(res.status === 429 && !msg ? 'The shared AI is busy. Wait a minute and try again.' : (msg || 'Shared AI replied ' + res.status));
      }
      return content(res);
    }, function () { throw new Error('Could not reach the shared AI. Check your internet connection.'); });
  }
  function chat(messages, wantJson) {
    if (!ownReady()) return sharedChat(messages, wantJson);
    return ownChat(messages, wantJson).catch(function (e) {
      if (e.fallback && sharedReady()) return sharedChat(messages, wantJson);
      throw e;
    });
  }

  /* What Tidy up asks for. The AI only writes what needs its wording: the parts the app reads exactly by itself
     (nutrition when the text has it, hashtag tags) aren't asked for, so the answer is shorter and comes sooner. */
  function system(wantNutrition, toEnglish) {
    return [
      'You turn recipe text (a video description, a post caption, a web page, typed text, or text read from a photo) into a clean, polished recipe.',
      'Reply with ONE JSON object and nothing else, shaped like:',
      '{"translated":false,"title":"","servings":null,"prepMin":null,"cookMin":null,"ingredients":["<amount unit ingredient, preparation>"],"instructions":["<one step>"],"notes":""' +
        (wantNutrition ? ',"nutrition":{"calories":"","protein":"","carbs":"","fat":"","saturatedFat":"","fibre":"","sugar":"","sodium":"","per":""}' : '') + '}',
      'Rules:',
      toEnglish ? '- Language: write the whole answer in English, translating the recipe faithfully (keep the dish’s own name in brackets after the English title). Set "translated" to true.'
                : '- Language: a recipe written in English stays in English, and one written in Chinese stays in Chinese (the same script, Simplified or Traditional): never translate those, and set "translated" to false. A recipe in any other language is translated faithfully into English (keep the dish’s own name in brackets after the English title), with "translated" set to true.',
      '- True to the recipe: every ingredient and every step in the text is in your answer, in the same order, with every quantity, unit, time, temperature, speed, piece of equipment, visual cue and optional touch ("dust with icing sugar if you like"). Never drop, merge, invent or change one; add no times or amounts the text doesn’t give.',
      '- Polished wording: write each ingredient as "amount unit ingredient, preparation" ("Gelatin powder — 30g to 40g" becomes "30–40 g gelatin powder"). Rewrite each step as clear, direct instructions in your own words: no numbers or labels, no chatter, no repeats. Fix typos and OCR mistakes; a line broken in the middle is one item.',
      '- One array item per ingredient and one per step of the original (keep the creator’s step count).',
      '- Only a real part of the dish gets a heading item, starting with "## " ("## For the sauce"). Never add a heading that just means ingredients or method ("Full recipe", "Ingredients", "Method").',
      '- servings, prepMin, cookMin: integers from the text, or null.',
      '- title: the title given with the text, as the creator wrote it but without hashtags, emoji, channel or site names. Reword it only if it isn’t the dish’s name ("You won’t believe this!"); with no title given, a short plain one for the dish.',
      '- notes: one to three short sentences: the creator’s introduction in brief, tips, storage, serving ideas or variations, and any credit to the original creator (keep their @name). No ratings, verdicts, promotions, codes or links.',
      '- Leave out brand suggestions such as "(such as Brand X)" or "(I use …)".'
    ].concat(wantNutrition ? ['- nutrition: as the text gives it, under any label ("Macros", "cals", "Carbohydrates", "Fibre"), as number and unit ("110 kcal", "14 g"); per: what it is for ("per serving", "entire plate"). Empty strings for anything not given.'] : [])
     .join('\n');
  }

  function parseJson(text) {
    text = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');   // reasoning models may think out loud first
    var a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('The model did not return a recipe. Try again or pick a different model.');
    return JSON.parse(text.slice(a, b + 1));
  }
  function lines(arr) {
    return (Array.isArray(arr) ? arr : []).map(function (s) { return String(s || '').trim(); }).filter(Boolean).map(function (s) {
      var h = /^#{1,3}\s*/.test(s);
      return { id: uid(), type: h ? 'heading' : 'item', text: s.replace(/^#{1,3}\s*/, '').replace(/^(\d+[.)]\s+|[-•*]\s+)/, '') };
    });
  }
  function int(v) { var n = parseInt(v, 10); return isFinite(n) && n >= 0 ? n : null; }

  /* The AI's answer checked against what the text plainly says (RecipeText.split, the same reading Continue uses):
     an ingredient, step, nutrition value, tag or credit that the text clearly has and the AI dropped is put back.
     So Tidy up is never less complete than Continue; it only reads more neatly. */
  var STOP = ['cup', 'cups', 'tbsp', 'tsp', 'teaspoon', 'teaspoons', 'tablespoon', 'tablespoons', 'gram', 'grams', 'small', 'large', 'medium', 'big',
              'about', 'approx', 'approximately', 'around', 'and', 'the', 'for', 'with', 'into', 'fresh', 'chopped', 'sliced', 'diced', 'minced',
              'peeled', 'cored', 'ground', 'optional', 'pinch', 'some', 'few', 'piece', 'pieces', 'whole', 'half', 'can', 'cans', 'to'];
  var NUT_KEYS = { calories: 'calories', protein: 'proteinContent', carbs: 'carbohydrateContent', fat: 'fatContent', saturatedFat: 'saturatedFatContent',
                   fibre: 'fiberContent', fiber: 'fiberContent', sugar: 'sugarContent', sodium: 'sodiumContent' };
  function nums(t) { return (String(t).match(/\d+(?:[.,]\d+)?|[¼½¾⅓⅔⅛]/g) || []).map(function (v) { return v.replace(',', '.'); }); }
  function checked(r, j, text, titleHint) {
    var n = RecipeText.split(text), row = function (x) { return { id: uid(), type: x.type, text: x.text }; };
    var items = function (l) { return l.filter(function (x) { return x.type === 'item'; }); };
    var words = function (s) {
      return String(s).toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^\p{L}]+/u).filter(function (w) { return w.length > 2 && STOP.indexOf(w) < 0; });
    };
    var near = function (a, b) { return a === b || (a.length > 3 && b.length > 3 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)); };
    // only where the text names its sections ("Ingredients", "Method" …) is the plain reading sure enough to correct the AI
    var real = function (x) { return x.type !== 'heading' || !RecipeText.generic(x.text); };   // "Full recipe", "Method": not a part of the dish
    r.ingredients = r.ingredients.filter(real); r.instructions = r.instructions.filter(real);
    var tr = j.translated === true;        // the answer is in another language than the text: counts and numbers can be compared, words can't
    var nIng = n.headed.ing ? items(n.ingredients) : [], aIng = items(r.ingredients);
    if (nIng.length && aIng.length < Math.ceil(nIng.length / 2)) r.ingredients = n.ingredients.map(row);      // most of them went missing
    else if (!tr) {
      var have = aIng.map(function (x) { return words(x.text); }).concat([words(r.notes)]);   // moved to the notes (a variation) counts as kept
      nIng.forEach(function (x) {
        var key = words(x.text).slice(0, 3);
        var found = !key.length || have.some(function (h) { return key.some(function (k) { return h.some(function (w) { return near(w, k); }); }); });
        if (!found) r.ingredients.push(row(x));
      });
    }
    if (n.headed.step && items(n.steps).length >= 2 && items(r.instructions).length < items(n.steps).length) r.instructions = n.steps.map(row);   // steps lost or merged
    else if (n.headed.step && items(n.steps).length === items(r.instructions).length) {
      // the creator's numbered steps, one for one: a reworded step that lost a number, added one the text never gave
      // ("about 10 minutes"), or lost much of what the step says (under 60% of its words; good rewrites keep 69% or more of
      // them, ones that dropped the blender or "until it triples" kept 50 to 55%), is replaced by the creator's own step
      var src = nums(text), ns = items(n.steps), k = 0;
      r.instructions = r.instructions.map(function (x) {
        if (x.type !== 'item') return x;
        var o = ns[k++], a = nums(x.text), b = nums(o.text);
        var lost = b.some(function (v) { return a.indexOf(v) < 0; }), made = a.some(function (v) { return src.indexOf(v) < 0; });
        var ow = words(o.text), aw = words(x.text);
        var kept = ow.filter(function (w) { return aw.some(function (v) { return near(v, w); }); }).length;
        if (checked.log) checked.log.push(Math.round(100 * kept / ow.length));   // (tests)
        return !tr && (lost || made || (ow.length >= 6 && kept / ow.length < 0.6)) ? row(o) : x;
      });
    }
    var a = j.nutrition && typeof j.nutrition === 'object' ? j.nutrition : {}, nut = {};
    Object.keys(NUT_KEYS).forEach(function (k) { var v = String(a[k] == null ? '' : a[k]).trim(); if (/\d/.test(v) && !nut[NUT_KEYS[k]]) nut[NUT_KEYS[k]] = v; });
    if (n.nutrition) Object.keys(n.nutrition).forEach(function (k) { if (k !== 'servingSize' && !nut[k]) nut[k] = n.nutrition[k]; });
    r.nutrition = Object.keys(nut).length ? Object.assign({ servingSize: String(a.per || '').trim() || (n.nutrition && n.nutrition.servingSize) || '' }, nut) : null;
    if (r.servings == null) r.servings = n.servings;
    if (r.prepMin == null) r.prepMin = n.prepMin;
    if (r.cookMin == null) r.cookMin = n.cookMin;
    r.tags = RecipeText.hashtags((Array.isArray(j.tags) ? j.tags : []).map(function (t) { return '#' + String(t).replace(/^#/, '').replace(/\s+/g, ''); }).join(' ')
      + ' ' + (titleHint || '') + ' ' + n.tags.map(function (t) { return '#' + t; }).join(' '));
    var said = r.notes.toLowerCase();                    // a credit to the original creator stays
    (tr ? [] : n.notes).filter(function (l) { return /credit|inspired|adapted|original/i.test(l); }).forEach(function (l) {
      var key = (/@[\w.]+/.exec(l) || [l.slice(0, 24)])[0].toLowerCase();
      if (said.indexOf(key) < 0) r.notes = (r.notes ? r.notes + '\n' : '') + l;
    });
    if (!r.notes && n.notes.length) r.notes = n.notes.join('\n');
    r.ingredients = RecipeText.once(r.ingredients); r.instructions = RecipeText.once(r.instructions);   // a part the AI wrote twice
    r.translated = tr;
    return r;
  }

  /* text -> partial recipe {title, servings, prepMin, cookMin, ingredients[], instructions[], notes, tags[], nutrition (schema.org fields)}
     Text with clear sections goes to the AI already sorted (junk lines out, broken lines joined), without the nutrition and
     tags the app has read itself. If the AI hasn't answered in 25 seconds and the app's own reading is complete, that is
     used instead (r.unpolished), so nobody waits on a slow free model. */
  var WAIT = 25000;
  function tidy(text, titleHint) {
    var n = RecipeText.split(text, titleHint), sure = n.headed.ing && n.headed.step && n.ingredients.length && n.steps.length;
    var input = sure ? RecipeText.sorted(text, titleHint, { nutrition: false, tags: false }).text : text;
    var user = (titleHint ? 'Title given with the text: ' + titleHint + '\n\n' : '') + 'Recipe text:\n' + input;
    var asked = chat([{ role: 'system', content: system(!n.nutrition) }, { role: 'user', content: user }], true).then(function (out) {
      var j = parseJson(out);
      var r = { title: RecipeText.title(j.title) || RecipeText.title(titleHint), servings: int(j.servings), prepMin: int(j.prepMin), cookMin: int(j.cookMin),
                ingredients: lines(j.ingredients), instructions: lines(j.instructions), notes: String(j.notes || '').replace(/^#{1,3}\s*/gm, '').trim() };
      r = checked(r, j, text, titleHint);
      if (!r.ingredients.length && !r.instructions.length) throw new Error('No recipe found in this text. If there is one, try again or pick a different model.');
      return r;
    });
    if (!sure) return asked;
    return Promise.race([asked, new Promise(function (ok) { setTimeout(ok, tidy.wait || WAIT); }).then(function () {
      var r = checked({ title: RecipeText.title(titleHint), servings: null, prepMin: null, cookMin: null, ingredients: [], instructions: [], notes: '' }, {}, text, titleHint);
      r.ingredients = n.ingredients.map(function (x) { return { id: uid(), type: x.type, text: x.text }; });
      r.instructions = n.steps.map(function (x) { return { id: uid(), type: x.type, text: x.text }; });
      r.notes = n.notes.join('\n'); r.unpolished = true;
      return r;
    })]);
  }

  /* A recipe's language, from its own text: 'zh' when it is mostly Chinese characters, otherwise 'en' (what the app
     speaks and shows by default). Cooking mode's voice follows it; Chinese recipes can be translated to English. */
  function langOf(r) {
    var t = [r.title].concat((r.instructions || []).map(function (x) { return x.text; }), (r.ingredients || []).map(function (x) { return x.text; })).join(' ');
    var han = (t.match(/[\u3400-\u9FFF]/g) || []).length, letters = (t.match(/[A-Za-z]/g) || []).length;
    return han >= 8 && han > letters * 0.6 ? 'zh' : 'en';
  }
  /* a saved recipe -> the same recipe in English {title, ingredients[], instructions[], notes}; headings kept */
  function translate(r) {
    var block = function (l) { return (l || []).map(function (x) { return (x.type === 'heading' ? '## ' : '- ') + x.text; }).join('\n'); };
    var text = 'Title: ' + (r.title || '') + '\n\nIngredients:\n' + block(r.ingredients) + '\n\nInstructions:\n' + block(r.instructions) + (r.notes ? '\n\nNotes:\n' + r.notes : '');
    return chat([{ role: 'system', content: system(false, true) }, { role: 'user', content: 'Recipe text:\n' + text }], true).then(function (out) {
      var j = parseJson(out), ing = lines(j.ingredients), ins = lines(j.instructions);
      var count = function (l) { return (l || []).filter(function (x) { return x.type !== 'heading'; }).length; };
      if (!ing.length && !ins.length) throw new Error('The translation came back empty. Try again.');
      if (count(ing) < count(r.ingredients) || count(ins) < count(r.instructions)) throw new Error('The translation left something out. Try again.');
      return { title: RecipeText.title(j.title) || r.title, ingredients: ing, instructions: ins, notes: String(j.notes || '').replace(/^#{1,3}\s*/gm, '').trim() };
    });
  }

  /* ---------- settings panel (only reachable when AI is available, or for owners) ---------- */
  function renderPanel() {
    var c = cfg(), host = document.getElementById('ai-content'), shared = sharedReady(), lv = Levels.current();
    var intro = '<p class="panel-intro">Tidy up turns pasted, photographed or imported recipe text into clean ingredients and steps. Text is sent only when you tap Tidy up.</p>' +
      (shared ? '<div class="ai-status good" style="margin:0 0 14px;">Tidy up is ready: ' + (owner() ? 'unlimited on your account.' :
        lv.level.ai + ' a day at your level (' + escapeHtml(lv.level.name) + '). Level up your profile for more.') + '</div>'
        : '<div class="ai-status" style="margin:0 0 14px;">Tidy up isn\u2019t available on this account yet.</div>');
    if (!owner()) { host.innerHTML = intro; return; }
    intro += '<p class="fr-note" style="margin:-4px 2px 14px;">Family: to let someone use Tidy up on your shared AI, add them as a friend, open their profile in Friends and switch on <b>Family</b>. Only owner accounts see this.</p>';
    var guide = [
      'Open <a href="https://openrouter.ai" target="_blank" rel="noopener">openrouter.ai</a> \u203a your picture \u203a <b>Keys</b> \u203a <b>Create key</b>.',
      'Set <b>Credit limit</b> to <b>0</b> so it only works with free models, copy the key (starts with <b>sk-or-</b>) and paste it below.',
      'Pick a model and tap <b>Test</b>.',
    ];
    host.innerHTML = intro +
      '<div class="section-row"><h2>Developer: your own OpenRouter key</h2></div>' +
      '<p class="fr-note" style="margin:-4px 2px 10px;">Only owner accounts see this. Your key is used first and stays on this phone; without it, Tidy up uses Bambowl AI.</p>' +
      '<ol class="ai-guide">' + guide.map(function (g) { return '<li>' + g + '</li>'; }).join('') + '</ol>' +
      '<div class="field"><label>OpenRouter key</label><input type="password" id="ai-key" value="' + escapeHtml(c.apiKey) + '" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-or-\u2026"></div>' +
      '<div class="field"><label>Model</label><div id="ai-models" class="ai-models"><div class="hint">Loading the free models\u2026</div></div></div>' +
      '<button class="btn btn-primary" id="ai-test">Test</button>' +
      '<div class="ai-status" id="ai-status" role="status"></div>';

    var $ = function (id) { return document.getElementById(id); };
    var status = function (msg, kind) { var s = $('ai-status'); s.textContent = msg; s.className = 'ai-status' + (kind ? ' ' + kind : ''); };
    $('ai-key').addEventListener('change', function () { c.apiKey = this.value.trim(); saveState(); });
    function showModels(list) {
      if (!c.model && list.length) { c.model = list[0].id; saveState(); }
      if (c.model && !list.some(function (m) { return m.id === c.model; })) list = [{ id: c.model, name: modelName(c.model) + ' (no longer listed)' }].concat(list);
      $('ai-models').innerHTML = list.map(function (m, i) {
        return '<label class="ai-model"><input type="radio" name="ai-model" value="' + escapeHtml(m.id) + '"' + (m.id === c.model ? ' checked' : '') + '>' +
          '<span>' + escapeHtml(m.name) + (i === 0 && m.id === FEATURED[0] ? ' <em>recommended</em>' : '') + '</span></label>';
      }).join('');
      $('ai-models').querySelectorAll('input').forEach(function (r) { r.addEventListener('change', function () { c.model = this.value; saveState(); }); });
    }
    listModels().then(showModels, function () { showModels(FEATURED.map(function (id) { return { id: id, name: modelName(id) }; })); });
    $('ai-test').addEventListener('click', function () {
      c.apiKey = $('ai-key').value.trim(); saveState();
      if (!c.apiKey) { status('Paste your OpenRouter key first.', 'bad'); return; }
      if (!/^sk-or-/.test(c.apiKey)) { status('That doesn\u2019t look like an OpenRouter key. It should start with sk-or-.', 'bad'); return; }
      var b = this; b.disabled = true; status('Asking ' + modelName(c.model) + ' to tidy a sample recipe\u2026');
      ownChat([{ role: 'system', content: system(true) }, { role: 'user', content: 'Recipe text:\npancakes\n1 cup flour 1 egg\n3/4 cup milk\nmix everything, fry in a hot pan 2 min each side' }], true)
        .then(function (out) {
          var r = parseJson(out), other = ownChat.used && ownChat.used !== c.model;
          var nice = function (id) { return names[id] || modelName(id); };
          var skip = ownChat.skipped[0] || {};
          var why = skip.unusable ? ' can\u2019t be used from Bambowl (Bambowl will skip it from now on)' : ' wasn\u2019t available right now';
          status('Working. ' + (other ? nice(c.model) + why + ', so ' + nice(ownChat.used) + ' tidied' : 'The model tidied') + ' a sample into \u201c' + (r.title || 'a recipe') + '\u201d.', 'good');
          if (skip.unusable && skip.id === c.model) { c.model = ownChat.used; saveState(); listModels().then(showModels, function () {}); }
        },
              function (e) { status(e.message, 'bad'); })
        .finally(function () { b.disabled = false; });
    });
  }

  return { ready: ready, label: label, tidy: tidy, translate: translate, langOf: langOf, renderPanel: renderPanel, applyVisibility: applyVisibility, owner: owner };
})();
