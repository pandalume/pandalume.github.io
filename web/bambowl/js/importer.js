/* Recipe from a link.
   Turns a URL into either a finished recipe (recipe sites publish a machine-readable copy) or raw text for Tidy up.
     result = { recipe: {...} }                      exact recipe, no AI needed
            | { text, title }                        text for Tidy up
     plus   source (URL to keep), imageUrl (photo to attach, optional)
   Throws an Error with .blocked = true when the site hides the content; the in-app browser can then be offered. */
var Importer = (function () {
  var UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  var DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  // background reads say honestly what they are: sites that turn away a request posing as a browser often let this in
  var BAMBOWL_UA = 'Mozilla/5.0 (compatible; Bambowl/1.6; +https://pandalume.github.io)';

  function blocked(msg) { var e = new Error(msg); e.blocked = true; return e; }
  /* the Android app reads the page itself; the web app asks Bambowl's server (Cloud.readLink), since browsers may not */
  function get(opt) { return Native.isAndroid ? Native.http(opt) : Cloud.readLink(opt); }

  function fetchText(url, ua) {
    return get({ url: url, headers: { 'user-agent': ua || UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' }, timeout: 25000 })
      .then(function (res) {
        if (res.status >= 400) throw blocked('The site answered ' + res.status + '.');
        if (/captcha-form|unusual traffic from your computer|g-recaptcha|consent\.youtube\.com/i.test(res.body.slice(0, 20000))) throw blocked('The site asked for a robot check.');
        return res.body;
      }, function (e) {
        if (!Native.isAndroid) throw e;                     // the server's own reason (sign in, too many, can't open)
        throw new Error('Could not open the link. Check your internet connection.');
      });
  }
  function addNote(notes, line) { return [notes, line].filter(Boolean).join('\n\n'); }
  function doc(html) { return new DOMParser().parseFromString(html, 'text/html'); }
  function meta(d, key) {
    var el = d.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]');
    return el ? (el.getAttribute('content') || '').trim() : '';
  }
  function decode(s) { var t = document.createElement('textarea'); t.innerHTML = String(s == null ? '' : s); return t.value.replace(/\s+/g, ' ').trim(); }
  function absUrl(u, base) { try { return new URL(u, base).href; } catch (e) { return ''; } }

  /* ---------- schema.org Recipe (JSON-LD) ---------- */
  function findRecipeNode(d) {
    return findRecipeInScripts([].map.call(d.querySelectorAll('script[type="application/ld+json"]'), function (s) { return s.textContent; }));
  }
  function findRecipeInScripts(scripts) {
    var found = null;
    function walk(n) {
      if (found || !n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      var t = n['@type'];
      if (t === 'Recipe' || (Array.isArray(t) && t.indexOf('Recipe') >= 0)) { found = n; return; }
      walk(n['@graph']); walk(n.mainEntity); walk(n.mainEntityOfPage);
    }
    scripts.forEach(function (txt) {
      try { walk(JSON.parse(txt)); } catch (e) {
        try { walk(JSON.parse(txt.replace(/[\u0000-\u001f]+/g, ' '))); } catch (e2) { /* broken JSON-LD */ }
      }
    });
    return found;
  }
  function minutes(iso) {
    var m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(String(iso || ''));
    if (!m) return null;
    var v = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
    return v > 0 ? v : null;
  }
  function firstInt(y) {
    var list = Array.isArray(y) ? y : [y];
    for (var i = 0; i < list.length; i++) { var m = /\d+/.exec(String(list[i] || '')); if (m) return +m[0]; }
    return null;
  }
  function imageOf(img) {
    if (!img) return '';
    if (Array.isArray(img)) return imageOf(img[img.length > 1 ? 1 : 0]) || imageOf(img[0]);
    if (typeof img === 'object') return img.url || img.contentUrl || '';
    return String(img);
  }
  function steps(ins) {
    var out = [];
    (function add(x) {
      if (!x) return;
      if (typeof x === 'string') { decode(x).split(/\n+|(?<=\.)\s{2,}/).forEach(function (s) { s = s.trim(); if (s) out.push({ type: 'item', text: s }); }); return; }
      if (Array.isArray(x)) { x.forEach(add); return; }
      var t = x['@type'];
      if (t === 'HowToSection' || (Array.isArray(t) && t.indexOf('HowToSection') >= 0)) {
        if (x.name) out.push({ type: 'heading', text: decode(x.name) });
        add(x.itemListElement);
      } else if (x.text || x.name) out.push({ type: 'item', text: decode(x.text || x.name) });
      else if (x.itemListElement) add(x.itemListElement);
    })(ins);
    return out.map(function (s) { return { id: uid(), type: s.type, text: s.text.replace(/^\d+[.)]\s+/, '') }; });
  }
  /* Recipe sites pad their published recipe: brand suggestions in brackets, and variations ("For spicy noodles: add …")
     listed as extra steps, with their ingredients mixed into the main list. Keep the main recipe; move the rest to notes. */
  var ASIDE = /\s*\((?:such as|like|e\.g\.|i (?:use|used|like|love|prefer)|my (?:favou?rite|go-to)|affiliate|see (?:the )?(?:notes?|below|above|post|recipe card))[^)]*\)/gi;
  var EXTRA_STEP = /^(?:variations?|optional|tips?|notes?|storage|to store|make[- ]ahead|to make ahead|substitutions?|serving suggestions?|for (?:a |an |the )?[^:.]{2,50}(?:version|variation|option|noodles|style|twist)?)\s*:\s*/i;
  var SWAP = /\b(?:in place of|instead of|as a substitute|for (?:the )?(?:spicy|vegan|vegetarian|gluten-free|dairy-free) (?:version|option))\b/i;
  var FILLER = /^(?:about|approximately|large|medium|small|fresh|freshly|chopped|minced|diced|sliced|grated|ground|finely|roughly|thinly|whole|dried|cup|cups|tablespoons?|teaspoons?|tbsp|tsp|ounces?|oz|pounds?|lbs?|grams?|ml|liters?|cloves?|pinch|dash|each|plus|more|for|and|the|with|serving|taste|optional|reserved|divided|packed|room|temperature|unsalted|salted|extra|virgin|into|pieces?|halved|cubed|softened|melted|cold|warm|hot|thin|thick)$/i;
  function keyWords(t) {
    return t.replace(/\([^)]*\)/g, ' ').toLowerCase().split(/[^a-z]+/).filter(function (w) { return w.length > 3 && !FILLER.test(w); })
      .map(function (w) { return w.replace(/(es|s)$/, ''); });
  }
  function cleanExact(r) {
    var extras = [];
    // trailing variation/tip steps
    while (r.instructions.length && r.instructions[r.instructions.length - 1].type === 'item' && EXTRA_STEP.test(r.instructions[r.instructions.length - 1].text)) {
      extras.unshift(r.instructions.pop().text);
    }
    // a trailing "Variations"/"Notes" section heading
    var last = r.instructions[r.instructions.length - 1];
    if (last && last.type === 'heading' && /variation|note|tip|storage|substitut/i.test(last.text)) r.instructions.pop();
    var main = r.instructions.map(function (s) { return s.text; }).join(' ').toLowerCase(), extraText = extras.join(' ').toLowerCase();
    var moved = [];
    r.ingredients = r.ingredients.filter(function (i) {
      if (i.type !== 'item') return true;
      var words = keyWords(i.text);
      var inMain = words.some(function (w) { return main.indexOf(w) >= 0; });
      var swap = SWAP.test(i.text), inExtra = words.some(function (w) { return extraText.indexOf(w) >= 0; });
      if (swap || (!inMain && inExtra && words.length)) { moved.push(i.text); return false; }
      return true;
    });
    r.ingredients.forEach(function (i) { i.text = i.text.replace(ASIDE, '').trim(); });
    r.instructions.forEach(function (s) { s.text = s.text.replace(ASIDE, '').trim(); });
    var notes = [];
    if (extras.length) notes.push(extras.map(function (t) { return '\u2022 ' + t.replace(ASIDE, ''); }).join('\n'));
    if (moved.length) notes.push('Extra ingredients for the variations:\n' + moved.map(function (t) { return '\u2022 ' + t.replace(ASIDE, ''); }).join('\n'));
    r.notes = notes.join('\n\n');
    return r;
  }

  function fromSchema(n, pageUrl) {
    var prep = minutes(n.prepTime), cook = minutes(n.cookTime), total = minutes(n.totalTime);
    if (!cook && total && prep && total > prep) cook = total - prep;
    var r = {
      title: decode(n.name),
      servings: firstInt(n.recipeYield),
      prepMin: prep, cookMin: cook || (!prep ? total : null),
      ingredients: (Array.isArray(n.recipeIngredient) ? n.recipeIngredient : n.ingredients || [])
        .map(function (s) { return decode(s); }).filter(Boolean).map(function (s) { return { id: uid(), type: 'item', text: s }; }),
      instructions: steps(n.recipeInstructions),
      notes: '',
      nutrition: Nutrition.read(n.nutrition, pageUrl) || Nutrition.empty(),   // only what the page publishes
    };
    if (!r.ingredients.length && !r.instructions.length) return null;
    cleanExact(r);
    return { recipe: r, imageUrl: absUrl(imageOf(n.image), pageUrl) };
  }

  /* ---------- readable text of an ordinary page ---------- */
  function pageText(d) {
    d.querySelectorAll('script,style,noscript,svg,nav,header,footer,aside,form,iframe,[aria-hidden="true"],.comments,#comments').forEach(function (e) { e.remove(); });
    var root = d.querySelector('[itemtype*="Recipe"],.wprm-recipe,.tasty-recipes,article,main,[role="main"]') || d.body;
    if (!root) return '';
    var BLOCK = /^(P|DIV|LI|H[1-6]|TR|BR|SECTION|ARTICLE|UL|OL|TABLE|BLOCKQUOTE|PRE)$/;
    var out = [];
    (function walk(n) {
      if (n.nodeType === 3) { out.push(n.nodeValue); return; }
      if (n.nodeType !== 1) return;
      var b = BLOCK.test(n.tagName);
      if (b) out.push('\n');
      if (n.tagName === 'LI') out.push('- ');
      n.childNodes.forEach(walk);
      if (b) out.push('\n');
    })(root);
    return out.join('').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 16000);
  }

  /* ---------- YouTube ---------- */
  function youtubeIds(u) {
    var url; try { url = new URL(u); } catch (e) { return null; }
    var h = url.hostname.replace(/^(www|m|music)\./, ''), v = null;
    if (h === 'youtu.be') v = url.pathname.slice(1, 12);
    else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
      v = url.searchParams.get('v');
      var m = /^\/(shorts|live|embed|v)\/([\w-]{11})/.exec(url.pathname);
      if (!v && m) v = m[2];
    }
    if (!v || !/^[\w-]{11}$/.test(v)) return null;
    return { video: v, comment: url.searchParams.get('lc') || null };
  }
  /* YouTube's own web endpoint (what youtube.com itself calls): no API key or sign-in needed */
  var YT_CTX = { client: { clientName: 'WEB', clientVersion: '2.20251015.01.00', hl: 'en', gl: 'US' } };
  function yti(path, body) {
    return get({ method: 'POST', url: 'https://www.youtube.com/youtubei/v1/' + path + '?prettyPrint=false',
      headers: { 'user-agent': DESKTOP_UA, 'content-type': 'application/json', origin: 'https://www.youtube.com', 'accept-language': 'en-US,en;q=0.9' },
      body: JSON.stringify(Object.assign({ context: YT_CTX }, body)), timeout: 20000 })
      .then(function (res) {
        if (res.status !== 200) throw blocked('YouTube answered ' + res.status + '.');
        return JSON.parse(res.body);
      }, function (e) { throw Native.isAndroid ? new Error('Could not reach YouTube. Check your internet connection.') : e; });
  }
  function findAll(o, key, out) {
    out = out || [];
    if (Array.isArray(o)) o.forEach(function (v) { findAll(v, key, out); });
    else if (o && typeof o === 'object') Object.keys(o).forEach(function (k) { if (k === key) out.push(o[k]); findAll(o[k], key, out); });
    return out;
  }
  function runsText(t) { return t ? (t.content != null ? t.content : (t.simpleText || (t.runs || []).map(function (r) { return r.text; }).join(''))) : ''; }
  /* title and description from the same endpoint, when the watch page is refused */
  function ytNextDetails(id) {
    return yti('next', { videoId: id }).then(function (j) {
      var p = findAll(j, 'videoPrimaryInfoRenderer')[0], d = findAll(j, 'attributedDescriptionBodyText')[0] || findAll(j, 'attributedDescription')[0];
      var owner = findAll(j, 'videoOwnerRenderer')[0];
      if (!p) throw blocked('YouTube didn’t share the video details.');
      return { title: runsText(p.title), description: runsText(d), channelId: owner ? findAll(owner, 'browseId')[0] || '' : '', author: owner ? runsText(owner.title) : '',
               thumb: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' };
    });
  }
  function ytScrape(id) {   // no key: read the watch page (may hit YouTube's robot check)
    // the desktop page carries the video details as plain JSON (the mobile page encodes them differently)
    return fetchText('https://www.youtube.com/watch?v=' + id + '&hl=en', DESKTOP_UA).then(function (html) {
      var start = html.indexOf('ytInitialPlayerResponse = '), json = null;
      if (start >= 0) {
        var i = html.indexOf('{', start), depth = 0, inStr = false, esc = false;
        for (var k = i; k < html.length; k++) {
          var c = html[k];
          if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
          if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { json = html.slice(i, k + 1); break; }
        }
      }
      var vd = null; try { vd = JSON.parse(json).videoDetails; } catch (e) { /* layout changed */ }
      if (!vd) throw blocked('YouTube did not share the video details.');
      var th = (vd.thumbnail && vd.thumbnail.thumbnails) || [];
      return { title: vd.title || '', description: vd.shortDescription || '', channelId: vd.channelId || '', author: vd.author || '', thumb: th.length ? th[th.length - 1].url : '' };
    });
  }
  function ytVideo(id) {
    return ytScrape(id).catch(function () { return ytNextDetails(id); });
  }
  /* the creator's own comments (often the pinned recipe) and the comment a link points to */
  function ytComments(v, commentId) {
    return yti('next', { videoId: v }).then(function (j) {
      var token = null;
      findAll(j, 'itemSectionRenderer').forEach(function (sec) {
        if (token || sec.sectionIdentifier !== 'comment-item-section') return;
        token = findAll(sec, 'token')[0] || null;
      });
      var picked = '', creator = [], pages = commentId ? 4 : 1;
      function page(tok, n) {
        if (!tok || n >= pages) return Promise.resolve();
        return yti('next', { continuation: tok }).then(function (c) {
          findAll(c, 'commentEntityPayload').forEach(function (e) {
            var text = runsText(e.properties && e.properties.content), id = e.properties && e.properties.commentId;
            if (commentId && id === commentId) picked = text;
            if (e.author && e.author.isCreator && text.length > 60 && creator.length < 3 && creator.indexOf(text) < 0) creator.push(text);
          });
          if (!commentId || picked) return;
          var items = [];
          (c.onResponseReceivedEndpoints || []).forEach(function (a) { var x = a.reloadContinuationItemsCommand || a.appendContinuationItemsAction; if (x && x.continuationItems) items = items.concat(x.continuationItems); });
          var more = items.length && items[items.length - 1].continuationItemRenderer;
          return page(more ? findAll(more, 'token')[0] : null, n + 1);
        });
      }
      return page(token, 0).then(function () { return { picked: picked, creator: creator, missed: !!commentId && !picked }; });
    }).catch(function () { return { picked: '', creator: [], missed: !!commentId, failed: true }; });
  }
  /* links in a description that may lead to the full written recipe */
  function recipeLinks(text) {
    return (String(text).match(/https?:\/\/[^\s)"'<>]+/g) || []).filter(function (u) {
      return !/youtu\.?be|instagram|tiktok|facebook|fb\.watch|twitter|x\.com|threads\.net|pinterest|amazon|amzn|bit\.ly\/?$|patreon|linktr\.ee|spotify|apple\.com|discord|whatsapp|t\.me|paypal|ko-fi|buymeacoffee/i.test(u);
    }).slice(0, 4);
  }
  /* the nutrition a recipe page publishes, or null (Nutrition.backfill); fails when the page can't be read */
  function nutritionAt(url) {
    var read = function (html) { var r = findRecipeNode(doc(html)); return r ? Nutrition.read(r.nutrition, url) : null; };
    return fetchText(url, BAMBOWL_UA).then(read, function () { return fetchText(url).then(read); });
  }
  function tryRecipeSite(url) {
    return fetchText(url).then(function (html) { var r = findRecipeNode(doc(html)); return r ? fromSchema(r, url) : null; }, function () { return null; });
  }
  function fromYouTube(ids, commentUrl, status) {
    var extraComment = commentUrl && youtubeIds(commentUrl);
    var commentId = (extraComment && extraComment.comment) || ids.comment;
    status('Reading the YouTube video…');
    return ytVideo(ids.video).then(function (video) {
      var source = 'https://www.youtube.com/watch?v=' + ids.video;
      // the description often links to the full recipe on the creator's site: an exact recipe beats a summary
      var links = recipeLinks(video.description), chain = Promise.resolve(null);
      links.forEach(function (l) { chain = chain.then(function (hit) { if (hit) return hit; status('Checking the recipe link in the description…'); return tryRecipeSite(l).then(function (r) { if (r) r.linkUsed = l; return r; }); }); });
      return chain.then(function (site) {
        if (site && !commentId) {
          site.recipe.notes = addNote(site.recipe.notes, 'Video: ' + source);
          return { recipe: site.recipe, imageUrl: site.imageUrl || video.thumb, source: site.linkUsed };
        }
        status('Reading comments…');
        return ytComments(ids.video, commentId).then(function (c) {
          var parts = ['Video title: ' + video.title], kept = [];
          // creators often pin the description again as a comment: the same recipe twice came out with doubled
          // ingredients. A text that another one already says (nearly all of its lines) is left out.
          var say = function (label, t) { if (t && !repeats(t, kept)) { kept.push(t); parts.push(label + ':\n' + t); } };
          if (c.picked) kept.push(c.picked);                       // the comment the person pointed to always stays
          say('Description', video.description);
          if (c.picked) parts.push('Comment the user pointed to:\n' + c.picked);
          c.creator.forEach(function (t) { say('Comment by the creator', t); });
          var text = parts.join('\n\n');
          var note = c.missed ? 'The linked comment was not found among the first comments.' : '';
          if (site) { site.recipe.notes = addNote(site.recipe.notes, 'Video: ' + source); return { recipe: site.recipe, imageUrl: site.imageUrl || video.thumb, source: site.linkUsed, note: note }; }
          if (!/\d/.test(text) || text.length < 120) {
            var e = blocked(c.failed ? 'No recipe in the description, and YouTube didn’t share the comments.' : 'No recipe found in the description or the creator’s comments. Bambowl can’t read what’s said or shown in a video.');
            throw e;
          }
          return { text: text, title: video.title, imageUrl: video.thumb, source: source, note: note };
        });
      });
    });
  }

  /* ---------- TikTok / Instagram / Facebook: captions only, when the site shares them ---------- */
  function fromTikTok(url, status) {
    status('Reading the TikTok caption…');
    return fetchText(url).then(function (html) {
      var d = doc(html), desc = '', cover = '';
      var s = d.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
      try {
        var item = JSON.parse(s.textContent).__DEFAULT_SCOPE__['webapp.video-detail'].itemInfo.itemStruct;
        desc = item.desc || ''; cover = (item.video && (item.video.originCover || item.video.cover)) || '';
      } catch (e) { desc = meta(d, 'og:description') || meta(d, 'description'); cover = meta(d, 'og:image'); }
      if (desc.length < 60) throw blocked('No recipe in the TikTok caption, or TikTok only shared part of it. Bambowl can’t read what’s said or shown in a video.');
      return { text: desc, title: meta(d, 'og:title'), imageUrl: cover, source: url };
    });
  }
  function fromInstagram(url, status) {
    var m = /instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)/.exec(url);
    if (!m) throw blocked('That Instagram link is not a post or reel.');
    status('Reading the Instagram caption…');
    return fetchText('https://www.instagram.com/p/' + m[2] + '/embed/captioned/').then(function (html) {
      var d = doc(html), cap = d.querySelector('.Caption'), img = d.querySelector('.EmbeddedMediaImage');
      if (cap) cap.querySelectorAll('.CaptionUsername,.CaptionComments').forEach(function (e) { e.remove(); });
      var text = cap ? cap.textContent.replace(/\s+\n/g, '\n').trim() : '';
      if (text.length < 60) throw blocked('Instagram did not share the caption.');
      return { text: text, title: '', imageUrl: img ? img.getAttribute('src') : '', source: url };
    }, function (e) { throw blocked(e.message); });
  }
  function fromFacebook(url, status) {
    status('Reading the Facebook post…');
    return fetchText(url).then(function (html) {
      var d = doc(html), desc = meta(d, 'og:description');
      if (desc.length < 120 || /log in|sign up/i.test(desc)) throw blocked('Facebook needs you to be signed in to show this post.');
      return { text: desc, title: meta(d, 'og:title'), imageUrl: meta(d, 'og:image'), source: url };
    }, function () { throw blocked('Facebook needs you to be signed in to show this post.'); });
  }

  /* ---------- Xiaohongshu (RED): the note's own text and first photo, from the data its page carries ----------
     Share links (xhslink.com, or xiaohongshu.com with xsec_token) open without signing in; a bare note address does not. */
  function xhsNote(html) {
    var i = html.indexOf('window.__INITIAL_STATE__=');
    if (i < 0) return null;
    var s;
    try { s = JSON.parse(html.slice(i + 25, html.indexOf('</script>', i)).replace(/\bundefined\b/g, 'null')); } catch (e) { return null; }
    var map = (s.note && s.note.noteDetailMap) || {}, found = null;
    Object.keys(map).forEach(function (k) { var n = map[k] && map[k].note; if (!found && n && (n.desc || n.title)) found = n; });
    if (!found && s.noteData && s.noteData.data) found = s.noteData.data.noteData || null;   // the phone version of the page
    return found;
  }
  function xhsPhoto(n) {
    var img = (n.imageList || [])[0];
    if (!img) return '';
    var dft = (img.infoList || []).filter(function (x) { return x.imageScene === 'WB_DFT'; })[0];
    return String((dft && dft.url) || img.urlDefault || img.url || '').replace(/^http:\/\//, 'https://');
  }
  function fromXiaohongshu(url, status) {
    status('Reading the Xiaohongshu note…');
    var u = url.replace(/^http:\/\//i, 'https://');        // Android won't follow a redirect from http to https
    var gone = function () { return blocked('Xiaohongshu didn’t share this note with apps. Links copied from its Share button work best.'); };
    return fetchText(u, DESKTOP_UA).then(function (html) {
      var n = xhsNote(html);
      if (n) return n;
      var next = /https?:\/\/www\.xiaohongshu\.com\/(?:discovery\/item|explore)\/[^"'\s<>\\]+/.exec(html.replace(/\\u002F/gi, '/'));   // a short link's redirect page
      return next ? fetchText(decode(next[0]).replace(/^http:/, 'https:'), DESKTOP_UA).then(xhsNote) : null;
    }).then(function (n) {
      if (!n) throw gone();
      var desc = String(n.desc || '').replace(/#([^#\n]{1,30})\[话题\]#?/g, '#$1 ').replace(/\[[^\]\s]{1,8}R\]/g, '').replace(/[ \t]+\n/g, '\n').trim();
      if (desc.length < 30) throw new Error('This note keeps its recipe in its photos or video, not in text. Save the recipe photo, then use + › Photo of a recipe.');
      return { text: desc, title: String(n.title || '').trim(), imageUrl: xhsPhoto(n), source: u };
    });
  }

  /* ---------- any other page ---------- */
  function fromPage(url, status) {
    status('Reading the page…');
    return fetchText(url).then(function (html) {
      var d = doc(html), node = findRecipeNode(d);
      var exact = node && fromSchema(node, url);
      if (exact) { exact.source = url; return exact; }
      var img = absUrl(meta(d, 'og:image'), url), title = meta(d, 'og:title') || (d.title || '').trim();
      var text = pageText(d);
      if (text.length < 150) throw blocked('The page did not include readable recipe text.');
      return { text: text, title: title, imageUrl: img, source: url };
    });
  }

  function site(url) {
    var h; try { h = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
    if (/(^|\.)tiktok\.com$/.test(h)) return 'tiktok';
    if (/(^|\.)instagram\.com$/.test(h)) return 'instagram';
    if (/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/.test(h)) return 'facebook';
    if (/(^|\.)(xiaohongshu\.com|xhslink\.com)$/.test(h)) return 'xiaohongshu';
    return '';
  }

  /* captions and pages often just link to the creator's recipe page: use its exact recipe when there is one */
  function preferLinkedRecipe(res, status) {
    if (!res || res.recipe || !res.text) return Promise.resolve(res);
    var links = recipeLinks(res.text).filter(function (l) { return l !== res.source; }).slice(0, 3), chain = Promise.resolve(null);
    links.forEach(function (l) {
      chain = chain.then(function (hit) {
        if (hit) return hit;
        status('Checking the recipe link in the post…');
        return tryRecipeSite(l).then(function (r) { if (r) r.linkUsed = l; return r; });
      });
    });
    return chain.then(function (site) {
      if (!site) {
        // the linked page blocked apps: keep its address so it can be opened in Bambowl's browser later
        if (links.length) res.note = [res.note, 'Recipe page: ' + links[0]].filter(Boolean).join('\n');
        return res;
      }
      site.recipe.notes = addNote(site.recipe.notes, 'Found via: ' + res.source);
      return { recipe: site.recipe, imageUrl: site.imageUrl || res.imageUrl, source: site.linkUsed };
    });
  }

  /* page imported from Bambowl's browser -> same result shape as read().
     ld: the page's JSON-LD scripts (separated by \u0000); a recipe there is exact. */
  function fromText(text, title, url, status, ld, imageUrl) {
    status = status || function () {};
    var node = ld ? findRecipeInScripts(String(ld).split('\u0000')) : null;
    var exact = node && fromSchema(node, url);
    if (exact) { exact.source = url; exact.imageUrl = exact.imageUrl || imageUrl; return Promise.resolve(exact); }
    return preferLinkedRecipe({ text: text, title: title, source: url, imageUrl: imageUrl }, status);
  }

  /* first http(s) link inside shared text such as "Check this out! https://..." */
  function findUrl(text) {   // stops at the first non-ASCII character: shared text often runs straight on ("…/AbCd，复制本条信息")
    var m = /https?:\/\/[^\s<>"'\u0080-\uffff]+/.exec(String(text || '')); return m ? m[0].replace(/[.,!?)\]]+$/, '') : '';
  }

  /* url (+ optional separate comment link) -> result; status(msg) reports progress */
  function read(url, commentUrl, status) {
    status = status || function () {};
    url = findUrl(url) || '';
    commentUrl = findUrl(commentUrl) || '';
    if (!url && commentUrl) url = commentUrl;
    return Promise.resolve().then(function () {
      if (!url) throw new Error('Paste a link that starts with http.');
      var yt = youtubeIds(url) || (commentUrl && youtubeIds(commentUrl));
      if (yt) return fromYouTube(yt, commentUrl, status);
      if (commentUrl && commentUrl !== url) throw blocked('Apps can’t read a single comment on this site.');
      var s = site(url);
      var p = s === 'tiktok' ? fromTikTok(url, status) : s === 'instagram' ? fromInstagram(url, status) : s === 'facebook' ? fromFacebook(url, status)
        : s === 'xiaohongshu' ? fromXiaohongshu(url, status) : fromPage(url, status);
      return p.then(function (res) { return preferLinkedRecipe(res, status); });
    });
  }

  /* photo URL -> downscaled data URL (or '' if it can't be fetched) */
  function photo(imageUrl) {
    if (!imageUrl) return Promise.resolve('');
    return get({ url: imageUrl, headers: { 'user-agent': UA }, timeout: 20000, binary: true }).then(function (res) {
      if (res.status !== 200 || !res.body) return '';
      var type = /\.png(\?|$)/i.test(imageUrl) ? 'image/png' : /\.webp(\?|$)/i.test(imageUrl) ? 'image/webp' : 'image/jpeg';
      return downscaleImage('data:' + type + ';base64,' + res.body, 1280);
    }, function () { return ''; });
  }

  /* ---------- settings: Account > Social sign-ins ---------- */
  /* sites you can sign in to in Bambowl's browser. signedIn: the cookie a site sets only for a signed-in session.
     The language parameters keep the sign-in pages in English. */
  var SITES = [
    { key: 'facebook', name: 'Facebook', urls: ['https://www.facebook.com', 'https://m.facebook.com'], signedIn: 'c_user', login: 'https://m.facebook.com/login/?locale=en_US' },
    { key: 'instagram', name: 'Instagram', urls: ['https://www.instagram.com'], signedIn: 'sessionid', login: 'https://www.instagram.com/accounts/login/?hl=en' },
    { key: 'tiktok', name: 'TikTok', urls: ['https://www.tiktok.com'], signedIn: 'sessionid', login: 'https://www.tiktok.com/login?lang=en' },
  ];
  function isSignedIn(site) {
    return site.urls.some(function (u) { return Native.cookieNames(u).indexOf(site.signedIn) >= 0; });
  }
  function signedInNames() { return SITES.filter(isSignedIn).map(function (s) { return s.name; }); }
  function renderPanel() {
    var host = document.getElementById('links-content'), android = Native.isAndroid;
    host.innerHTML =
      '<p class="panel-intro">Facebook, Instagram and TikTok hide most posts and all comments from apps. Sign in to them here, once, so Bambowl\u2019s browser can open those posts for you. These sign-ins are separate from your Google account; Bambowl only checks whether you\u2019re signed in and never sees your password.</p>' +
      (android
        ? SITES.map(function (s, i) {
            var on = isSignedIn(s);
            return '<div class="formrow"><div><div class="lab">' + s.name + '</div><div class="site-state' + (on ? ' on' : '') + '">' + (on ? 'Signed in' : 'Not signed in') + '</div></div>' +
              (on ? '<button class="btn btn-outline btn-sm" data-signout="' + i + '">Sign out</button>' : '<button class="btn btn-primary btn-sm" data-signin="' + i + '">Sign in</button>') + '</div>';
          }).join('') +
          '<div class="formrow"><div><div class="lab">YouTube</div><div class="site-state on">No sign-in needed</div></div></div>' +
          '<div class="formrow"><div><div class="lab">Xiaohongshu</div><div class="site-state on">No sign-in needed for links from its Share button</div></div></div>' +
          '<p class="panel-intro" style="margin-top:12px;">When a post won\u2019t import, Bambowl offers Open the post: scroll to the caption or comment with the recipe, then tap Import this page. YouTube descriptions and the creator\u2019s own comments are read automatically.</p>' +
          '<div class="formrow"><div class="lab">Sign out of all sites</div><button class="btn btn-danger btn-sm" id="sites-signout">Sign out</button></div>'
        : '<p class="panel-intro">Signing in to Facebook, Instagram and TikTok is available in the Android and Windows apps.</p>');

    var $ = function (id) { return document.getElementById(id); };
    host.querySelectorAll('[data-signin]').forEach(function (b) {
      b.addEventListener('click', function () { Native.openBrowser(SITES[+b.getAttribute('data-signin')].login, 'signin'); });
    });
    host.querySelectorAll('[data-signout]').forEach(function (b) {
      var site = SITES[+b.getAttribute('data-signout')];
      b.addEventListener('click', function () {
        confirmDialog('Sign out of ' + site.name + '?', 'Only Bambowl\u2019s browser is signed out. Your recipes are not affected.', 'Sign out', function () {
          Native.signOutSite(site.urls); toast('Signed out of ' + site.name); renderPanel();
        });
      });
    });
    if ($('sites-signout')) $('sites-signout').addEventListener('click', function () {
      confirmDialog('Sign out of all sites?', 'Facebook, Instagram, TikTok and any other site used in Bambowl’s browser. Your recipes are not affected.', 'Sign out', function () {
        Native.signOutSites(); toast('Signed out of all sites'); setTimeout(renderPanel, 300);
      });
    });
  }

  /* does text t only say again what one of the others says? (its lines, ignoring case, spacing and bullets: 85% found) */
  function repeats(t, others) {
    var norm = function (x) { return String(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); };
    var lines = String(t).split(/\n+/).map(norm).filter(function (l) { return l.length > 3; });
    if (lines.length < 3) return false;
    return others.some(function (o) {
      var hay = ' ' + norm(o) + ' ';
      return lines.filter(function (l) { return hay.indexOf(' ' + l + ' ') >= 0; }).length >= lines.length * 0.85;
    });
  }
  return { read: read, fromText: fromText, repeats: repeats, photo: photo, findUrl: findUrl, renderPanel: renderPanel, signedInNames: signedInNames, youtubeIds: youtubeIds, site: site, nutritionAt: nutritionAt };
})();
