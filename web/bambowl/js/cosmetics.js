/* Cosmetics and the Wardrobe (1.6.7): avatar frames, chat bubble styles and collectibles. What you own and wear is
   kept on Bambowl's server (supabase/migrations/bambowl_cosmetics.sql); achievements and the Day 7 gift give items, the
   Shop will sell the rest. Until the art arrives, each item is drawn here from its "look" (colours, a pattern, a little
   decoration). Friends and group members see your frame and bubble style; Settings can turn off other people's styles.
   Signed out: none of this shows. */
var Cosmetics = (function () {
  var CACHE = 'bambowl_wardrobe', $ = function (id) { return document.getElementById(id); };
  var C = cached(), looks = cachedLooks(), asking = null, wanted = {}, wantTimer = null, busy = false;
  var tab = 'avatar_frame', filter = 'all', sel = null, seenNow = {};
  var TABS = [['avatar_frame', 'Frames'], ['bubble_frame', 'Bubbles'], ['badges', 'Badges'], ['collectible', 'Collectibles']];
  var RANK = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', special: 'Special' };   // special: given by Bambowl (family, the developer), never sold
  var KIND = { avatar_frame: 'frame', bubble_frame: 'chat bubble', collectible: 'collectible' };
  var PATTERNS = { plain: 1, segments: 1, ticks: 1, swirl: 1, stripes: 1, shine: 1, rainbow: 1 };
  var ART = 'https://fsacovgrwokekxjghawb.supabase.co/storage/v1/object/public/cosmetics/';
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } }
  function cachedLooks() { try { return JSON.parse(localStorage.getItem(CACHE + '_looks')) || {}; } catch (e) { return {}; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(C)); localStorage.setItem(CACHE + '_looks', JSON.stringify(looks)); } catch (e) { /* full */ } }
  function signed() { return Cloud.info().signedIn; }
  function ready() { return signed() && C && C.items; }
  function isOpen(id) { var el = $(id); return !!el && el.classList.contains('open'); }
  var DEV = /\.dev$/.test(Native.appId());                     // Bambowl Dev: the owner also sees hidden items, marked Hidden
  function items(type) { return ((C && C.items) || []).filter(function (i) { return (!type || i.type === type) && (!i.hidden || i.owned || DEV); }); }
  function get(id) { return items().filter(function (i) { return i.id === id; })[0] || null; }
  function worn(kind) { return signed() && C && C.equipped ? C.equipped[kind] || null : null; }
  function newOnes() { return items().filter(function (i) { return i.owned && i.new; }); }

  /* ---------- the server ---------- */
  var again = null;
  // changed: something was just given on the server, so an answer already on its way may be from before it; ask again after
  function refresh(changed) {
    if (!signed()) { if (C) { C = null; persist(); redraw(); } return Promise.resolve(null); }
    if (asking && changed) return again || (again = asking.then(function () { again = null; return refresh(); }));
    if (asking) return asking;
    return (asking = Cloud.rpc('bambowl_wardrobe').then(function (r) {
      if (!r || !Array.isArray(r.items)) return C;
      C = r; if (!C.equipped) C.equipped = { avatar_frame: null, bubble_frame: null, badges: [] };
      r.items.forEach(function (i) { looks[i.id] = { type: i.type, name: i.name, rarity: i.rarity, look: i.look, asset_key: i.asset_key }; });
      persist(); redraw();
      return C;
    }, function () { return C; }).then(function (r) { asking = null; return r; }));
  }
  // what someone else wears that this phone hasn't drawn yet: asked for together, a moment later
  // looks the Shop already sent (so its tiles draw at once)
  function learn(list) {
    (list || []).forEach(function (i) { if (i && i.id && i.type && i.type !== 'booster') looks[i.id] = { type: i.type, name: i.name, rarity: i.rarity, look: i.look, asset_key: i.asset_key }; });
    persist();
  }
  function want(id) {
    if (!id || looks[id] || wanted[id] || !signed()) return;
    wanted[id] = 1; clearTimeout(wantTimer);
    wantTimer = setTimeout(function () {
      var ids = Object.keys(wanted).filter(function (k) { return wanted[k] === 1; }); if (!ids.length) return;
      ids.forEach(function (k) { wanted[k] = 2; });
      Cloud.rpc('bambowl_cosmetic_looks', { ids: ids }).then(function (r) {
        Object.keys(r || {}).forEach(function (k) { looks[k] = r[k]; });
        persist(); redrawOthers();
      }, function () { ids.forEach(function (k) { delete wanted[k]; }); });
    }, 300);
  }
  function wear(kind, id) {
    if (busy || !ready()) return Promise.resolve(null);
    if (navigator.onLine === false) { toast('You’re offline. Connect to change what you wear.'); return Promise.resolve(null); }
    busy = true;
    return Cloud.rpc('bambowl_equip_cosmetic', { kind: kind, item: id }).then(function (r) {
      C.equipped.avatar_frame = r.avatar_frame; C.equipped.bubble_frame = r.bubble_frame; persist(); redraw();
      var i = id && get(id);
      toast(i ? 'Wearing ' + i.name : kind === 'avatar_frame' ? 'Frame taken off' : 'Back to the plain bubble');
      Fx.buzz(10); Fx.play('pop');
      return r;
    }, function (e) { toast(e.message || 'Couldn’t change that. Try again.'); refresh(); return null; })
      .then(function (r) { busy = false; return r; });
  }

  /* ---------- drawing: frames ----------
     A frame is drawn in layers, back to front: 1 an aura behind the picture (rare and up, in the frame's colour), 2 the
     picture itself, 3 the frame's art over the picture's edge (its hole sits 12% in from the edge, so the face stays
     clear), 4 floating sparkles (epic and legendary; still in lists). Art ships with the app (img/cosmetics/<id>.webp,
     sized so the hole's middle is 30.8% of the picture) or comes from Storage (asset_key); without art, the ring is
     drawn from the item's colours and pattern. */
  var BUNDLED = { 'bamboo-ring': 'webp', 'sesame-sprinkle': 'webp', 'noodle-swirl': 'webp', 'nori-wrap': 'webp', 'steam-puff': 'webp',
                  'gold-dumpling': 'webp', 'lantern-glow': 'webp', 'rainbow-ramen': 'webp', 'tamago-stripe': 'webp', 'boba-ring': 'webp',
                  'silver-chopstick': 'webp', 'harvest-moon': 'webp', 'family-table': 'webp', 'pandalume-dev': 'webp', 'jade-dragon': 'webp', 'night-market': 'webp',
                  'pudding-pal': 'webp', 'onigiri-smile': 'webp', 'dumpling-duo': 'webp', 'boba-pal': 'webp', 'mochi-moon': 'webp',
                  'sushi-sleeper': 'webp', 'fortune-friend': 'webp', 'tempura-tumble': 'webp', 'mooncake-glow': 'webp',
                  'pumpkin-pal': 'webp', 'chestnut-crew': 'webp' };                         // collectibles: 3D stickers rendered in Blender
  function hex(v, d) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d; }
  function lookOf(id, type) { var x = id && looks[id]; if (id && !x) want(id); return x && x.type === type ? x : null; }
  // art that moves by itself (rendered as a loop in Blender: the effect is in the material, so each one is its own).
  // These get no drawn sweep, sparkles, glow or edge light on top; still pictures (lists, minis) use <id>-still.webp.
  var ANIM = { 'jade-dragon': 1, 'night-market': 1, 'pandalume-dev': 1, 'family-table': 1, 'rainbow-ramen': 1 };   // bubbles join when their loops are made
  function artOf(id, x, still) { return BUNDLED[id] ? 'img/cosmetics/' + id + (still && ANIM[id] ? '-still' : '') + '.' + BUNDLED[id] : x && x.asset_key ? ART + x.asset_key + '.webp' : null; }
  function sparks(n) { var h = ''; for (var k = 0; k < n; k++) h += '<i></i>'; return '<span class="fx-sparks" aria-hidden="true">' + h + '</span>'; }
  function layers(id, still) {
    var x = lookOf(id, 'avatar_frame'); if (!x) return null;
    var L = x.look || {}, c = L.ring || [], p = PATTERNS[L.pattern] ? L.pattern : 'plain', r = RANK[x.rarity] ? x.rarity : 'common', src = artOf(id, x, still), moving = !!(ANIM[id] && BUNDLED[id]);
    var glow = hex(L.glow) || (hex(c[0]) && hex(c[1]) ? (lum(c[0]) >= lum(c[1]) ? c[0] : c[1]) : hex(c[0], '#8CC152'));   // the brighter colour
    var back = r === 'common' || moving ? '' : '<span class="fx-aura fx-' + r + (still ? ' still' : '') + '" style="--glow:' + glow + '"></span>';
    var front = src ? '<img decoding="async" class="fx-art" alt="" src="' + escapeHtml(src) + '">' :
      '<span class="fx-ring fx-' + p + (still ? ' still' : '') + '" style="--c1:' + hex(c[0], '#8CC152') + ';--c2:' + hex(c[1], '#4F7F2A') + '"></span>' +
      (L.deco ? '<span class="fx-deco">' + escapeHtml(String(L.deco).slice(0, 8)) + '</span>' : '');
    // legendary and special without moving art: a band of light that travels round the ring, then the sparkles
    if (!still && !moving && (r === 'legendary' || r === 'special')) front += '<span class="fx-sweep" aria-hidden="true"></span>';
    if (!still && !moving && (r === 'epic' || r === 'legendary' || r === 'special')) front += sparks(r === 'epic' ? 3 : 4);
    return { back: back, front: front, art: !!src && !!BUNDLED[id], r: r, id: id, moving: moving };
  }
  function ring(id, still) { var l = id && layers(id, still); return l ? l.back + l.front : ''; }
  // a picture (Friends.avatarHtml's) wearing a frame
  function framed(inner, id, cls, still) {
    var l = id && layers(id, still);
    return l ? '<span class="fx fx-r-' + l.r + ' fx-i-' + String(l.id).replace(/[^a-z0-9-]/g, '') + ' ' + (cls || '') + (l.art ? ' art' : '') + (l.moving ? ' anim' : '') + '">' + l.back + inner + l.front + '</span>' : inner;
  }

  /* ---------- drawing: chat bubbles ----------
     Four layers, back to front: 1 the base, a plain shape that stretches to any message (its colour follows the light
     or dark theme), 2 the decoration: corner pieces and edges (a 9-slice picture for items with art, drawn corners for
     the rest), 3 the text, kept inside a safe zone clear of the corners, 4 floating bits (epic and legendary, and items
     whose art has them; they only move in previews). */
  var NINE = {                                    // 9-slice art: the picture, its slices (T R B L, in its pixels), the scale,
    'matcha-mist': { src: 'img/cosmetics/bubble-matcha-mist.webp',          // where the bar's outer edge is (T R B L), the safe zone
      slice: [160, 185, 180, 185], k: 0.165, edge: [58, 26, 62.5, 26.5], pad: [12, 18, 13, 18], bits: ['blossom', 'tealeaf', 'blossom', 'leaf'] } };
  // Jon's bubble art, cut down by art/nine_from_art.py: slices, scale, edge, safe zone
  var ART = {
    'lemon-fizz': [[155, 181, 149, 180], 0.1657, [29, 18, 20, 16], [11, 16, 12, 16], ['lemon', 'fizz', 'fizzsm', 'fizz']],
    'sakura-petal': [[183, 166, 144, 181], 0.1639, [38, 18, 30, 16], [13, 16, 10, 16], ['sakura', 'petal', 'petal', 'sakura']],
    'peach-bun': [[171, 174, 136, 175], 0.1714, [38, 21, 34, 21], [13, 16, 10, 16], ['peach', 'petalpeach', 'leaf']],
    'soy-glaze': [[145, 177, 141, 194], 0.1546, [36, 12, 29, 14], [10, 16, 10, 16], ['soydrop', 'scallion', 'sesame', 'soydrop']],
    'chili-crisp': [[157, 203, 155, 210], 0.1429, [40, 14, 34, 16], [10, 16, 10, 16], ['chili', 'flake', 'sesame', 'flake']],
    'golden-broth': [[126, 153, 104, 154], 0.1948, [33, 21, 26, 21], [10, 16, 10, 16], ['oilring', 'goldstar', 'sparkgold', 'oilring']],
    'midnight-plum': [[137, 139, 119, 139], 0.2158, [28, 19, 35, 18], [13, 16, 10, 16], ['moon', 'sparkpurple', 'star', 'plumflower']] };
  Object.keys(ART).forEach(function (id) { var b = ART[id];
    NINE[id] = { src: 'img/cosmetics/bubble-' + id + '.webp', slice: b[0], k: b[1], edge: b[2], pad: b[3], bits: b[4] }; });
  // the two without supplied art are drawn by art/bubbles.py (build_bubbles.py measures them)
  var DRAWN = {
    'maple-leaf': [[283, 309, 242, 344], [127.0, 66.0, 113.0, 83.0], [12, 16, 10, 16], ['maple', 'acorn', 'maple']] };
  Object.keys(DRAWN).forEach(function (id) { var b = DRAWN[id];
    NINE[id] = { src: 'img/cosmetics/bubble-' + id + '.webp', slice: b[0], k: 0.115, edge: b[1], pad: b[2], bits: b[3] }; });
  // frames modelled and rendered in Blender (art/nine_blender.py prints these): slices, the bubble's edge, safe zone, bits
  var BLENDER = {
    'rainbow-broth': [[140, 154, 113, 153], [44.1, 39.1, 17.1, 38.1], [11, 16, 11, 16], ['naruto', 'sparkpearl', 'egg', 'sparkgold']],
    'pandalume-code': [[132, 143, 118, 144], [36.1, 28.1, 22.1, 29.1], [11, 16, 11, 16], ['codetag', 'sparkviolet', 'crystal']],
    'jade-dragon-scroll': [[150, 171, 136, 172], [54.1, 56.1, 40.1, 57.1], [11, 16, 11, 16], ['cloud', 'pearl', 'cloud', 'sparkjade']],
    'night-market-lanterns': [[122, 171, 115, 172], [26.1, 56.1, 19.1, 57.1], [11, 16, 11, 16], ['lantern', 'skewer', 'goldstar', 'lantern']] };
  Object.keys(BLENDER).forEach(function (id) { var b = BLENDER[id];
    NINE[id] = { src: 'img/cosmetics/bubble-' + id + '.webp', slice: b[0], k: 0.21, edge: b[1], pad: b[2], bits: b[3] }; });
  // bubbles from Jon's own pictures (fx/bubble_cut.py): the picture cut into a 5 x 5 grid's outer ring, so the corners and
  // the middle ornaments keep their true shape and only plain bar stretches. cols / rows: the ring's widths in picture px
  // (1 and 3 stretch); inner: where the text area's edge is (T R B L); pieces: the files in img/cosmetics/bubble-<id>/
  var PIC = {
    'pandalume-code': { k: 0.052, cols: [390, 350, 580, 340, 394], rows: [475, 50, 150, 55, 437], inner: [287, 190, 255, 191], hole: [403, 280, 364, 281], pad: [2, 8.3, 2, 8.3], pieces: 'p00 p01 p02 p03 p04 p10 p14 p20 p24 p30 p34 p40 p41 p42 p43 p44', fx: [['fx0',0,2,287,326,0.4948,0.6853,8.5,8.6],['fx1',0,3,64,314,0.1868,0.6621,4.0,4.2],['fx2',0,1,116,316,0.3314,0.6642,4.0,4.2],['fx3',0,1,280,314,0.8,0.6621,4.1,4.1],['fx4',0,3,228,316,0.6691,0.6642,4.0,4.2],['fx5',2,0,230,88,0.5885,0.5867,13.7,14.9],['fx6',2,4,174,76,0.4429,0.51,13.7,13.7],['fx7',4,2,287,134,0.4948,0.3066,10.3,11.1],['fx8',4,1,102,144,0.2914,0.3295,4.0,4.0],['fx9',4,3,242,144,0.7103,0.3307,4.0,3.9],['fx10',4,1,230,154,0.6586,0.3524,4.2,4.0],['fx11',4,3,112,154,0.3309,0.3524,4.2,4.0]] },
    'jade-dragon-scroll': { k: 0.074, cols: [572, 258, 320, 230, 572], rows: [481, 129, 0, 130, 481], inner: [235, 172, 239, 178], hole: [316, 292, 319, 308], pad: [2, 28, 2, 13], pieces: 'p00 p01 p02 p03 p04 p10 p14 p30 p34 p40 p41 p42 p43 p44', fx: [['fx0',0,0,306,256,0.5358,0.5333,19.6,19.6],['fx1',0,3,202,232,0.8761,0.4834,8.4,14.1],['fx2',0,4,98,208,0.1713,0.4314,5.8,5.7],['fx3',0,2,0,247,0.0,0.5135,6.5,6.4],['fx4',0,2,294,252,0.9203,0.5249,5.7,5.5],['fx5',0,2,150,269,0.4672,0.5593,7.5,6.4],['fx6',0,4,142,356,0.2491,0.7401,6.0,5.9],['fx7',1,4,344,20,0.6023,0.1512,6.1,6.3],['fx8',1,0,260,102,0.4545,0.7907,5.6,5.6],['fx9',4,4,299,89,0.5227,0.185,24.7,33.2],['fx10',4,0,272,27,0.4764,0.0561,5.5,5.6],['fx11',4,0,220,193,0.3837,0.4012,12.5,14.4],['fx12',4,0,449,186,0.785,0.3857,9.2,6.3],['fx13',4,1,252,195,0.9787,0.4054,5.8,5.8],['fx14',4,2,298,196,0.9328,0.4064,5.8,5.7],['fx15',4,2,141,210,0.4406,0.4376,6.7,6.6],['fx16',4,0,297,278,0.5192,0.5769,5.8,5.7]] },
    'night-market-lanterns': { k: 0.05, cols: [440, 260, 340, 336, 440], rows: [544, 46, 110, 60, 544], inner: [186, 164, 239, 167], hole: [308, 278, 319, 275], pad: [2, 7.5, 3, 8.5], pieces: 'p00 p01 p02 p03 p04 p10 p14 p20 p24 p30 p34 p40 p41 p42 p43 p44', fx: [['fx0',0,2,205,198,0.6029,0.3631,4.9,4.9],['fx1',0,3,282,190,0.8408,0.3483,4.0,4.0],['fx2',0,0,248,308,0.5648,0.5671,13.0,14.1],['fx3',0,4,206,299,0.4682,0.5496,12.8,12.4],['fx4',0,1,5,268,0.0192,0.4926,6.8,6.8],['fx5',0,2,308,256,0.9074,0.4715,5.7,5.7],['fx6',0,2,102,262,0.3015,0.4807,5.7,5.7],['fx7',0,3,327,274,0.9732,0.5028,5.6,5.6],['fx8',0,1,210,270,0.8058,0.4972,3.8,3.8],['fx9',0,3,94,271,0.2812,0.4982,3.8,3.8],['fx10',0,4,273,478,0.6205,0.8778,5.6,5.6],['fx11',1,0,224,12,0.5091,0.2609,6.7,8.9],['fx12',3,0,297,56,0.675,0.925,7.6,11.5],['fx13',3,4,264,8,0.6011,0.1333,5.7,5.6],['fx14',4,4,254,188,0.5773,0.3447,3.7,3.7],['fx15',4,2,206,252,0.6059,0.4642,4.9,4.9],['fx16',4,4,210,288,0.4784,0.5303,4.0,4.0],['fx17',4,3,335,323,0.997,0.5938,7.7,5.7],['fx18',4,2,46,324,0.1338,0.5965,5.6,5.6],['fx19',4,1,16,328,0.0635,0.6039,5.6,5.6],['fx20',4,3,116,316,0.3438,0.58,4.0,3.9],['fx21',4,0,282,327,0.6398,0.6011,3.9,3.9]] },
    'rainbow-broth': { k: 0.068, cols: [664, 276, 150, 300, 664], rows: [467, 43, 100, 90, 467], inner: [234, 181, 250, 181], hole: [308, 249, 328, 249], pad: [2, 13, 2, 12], pieces: 'p00 p01 p02 p03 p04 p10 p14 p20 p24 p30 p34 p40 p41 p42 p43 p44', fx: [['fx0',0,4,276,252,0.4157,0.5407,17.0,15.4],['fx1',0,2,88,263,0.59,0.5632,9.9,9.7],['fx2',3,0,230,12,0.3471,0.1389,15.0,19.5],['fx3',2,4,436,74,0.6574,0.735,14.2,14.2],['fx4',4,2,88,182,0.5867,0.3887,9.9,9.7]] }
  };
  Object.keys(PIC).forEach(function (id) { delete NINE[id]; });
  function spark4(c) { return '<svg viewBox="0 0 20 20"><path d="M10 1Q11.3 8.7 19 10Q11.3 11.3 10 19Q8.7 11.3 1 10Q8.7 8.7 10 1Z" fill="' + c + '"/></svg>'; }
  function star5(c, e) { return '<svg viewBox="0 0 20 20"><path d="M10 1.5l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L1.4 7.8l6-.7z" fill="' + c + '" stroke="' + e + '" stroke-width="1" stroke-linejoin="round"/></svg>'; }
  var BITS = {                                    // little drawn bits for layer 4
    blossom: '<svg viewBox="0 0 20 20"><g fill="#FFFFFF" stroke="#C9DDB0" stroke-width=".8"><circle cx="10" cy="4.6" r="3.6"/><circle cx="15.1" cy="8.3" r="3.6"/><circle cx="13.2" cy="14.4" r="3.6"/><circle cx="6.8" cy="14.4" r="3.6"/><circle cx="4.9" cy="8.3" r="3.6"/></g><circle cx="10" cy="10" r="2.4" fill="#F2C744"/></svg>',
    leaf: '<svg viewBox="0 0 20 20"><path d="M3 17C3 8 9 3 18 3c0 9-6 14-15 14z" fill="#7DBB4F" stroke="#3F7A2A" stroke-width="1"/><path d="M4 16 14 6" stroke="#3F7A2A" stroke-width="1" fill="none"/></svg>',
    petalpeach: '<svg viewBox="0 0 20 20"><path d="M10 2C15 6 16 12 10 18 4 12 5 6 10 2z" fill="#FFB49A" stroke="#E07A6A" stroke-width="1"/></svg>',
    petal: '<svg viewBox="0 0 20 20"><path d="M10 18C4 13 4 6 7.5 2.5L10 5l2.5-2.5C16 6 16 13 10 18z" fill="#FFC2D6" stroke="#E06A98" stroke-width="1"/></svg>',
    fizz: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5" fill="rgba(255,255,255,.6)" stroke="#E3B21E" stroke-width="1.6"/><path d="M6 9a4 4 0 0 1 3-3.4" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
    soydrop: '<svg viewBox="0 0 20 20"><path d="M10 2C12 7 15 10 15 13a5 5 0 0 1-10 0c0-3 3-6 5-11z" fill="#5A2E14" stroke="#3A1A08" stroke-width="1"/><ellipse cx="8" cy="12" rx="1.2" ry="2" fill="#fff" opacity=".55"/></svg>',
    sesame: '<svg viewBox="0 0 20 20"><ellipse cx="10" cy="10" rx="4" ry="7" fill="#F7E3B5" stroke="#C9A66B" stroke-width="1" transform="rotate(30 10 10)"/></svg>',
    flake: '<svg viewBox="0 0 20 20"><path d="M4 6l12-2-5 13z" fill="#E5332A" stroke="#8E1416" stroke-width="1" stroke-linejoin="round"/></svg>',
    maple: '<svg viewBox="0 0 20 20"><path d="M10 1l1.8 4.5 2.4-1.5-.6 3.2 4.4-1-2.2 3.6 2.7 1.4-4.6 1.4.5 2.5-4.4-1.6v4.5h-.1v-4.5L5.5 15.4l.5-2.5L1.4 11.5l2.7-1.4-2.2-3.6 4.4 1-.6-3.2 2.4 1.5z" fill="#F07A2A" stroke="#A8451A" stroke-width=".9" stroke-linejoin="round"/></svg>',
    goldstar: star5('#FFD23F', '#B98213'), sparkgold: spark4('#FFC21E'), star: star5('#FFE08A', '#D9A72E'), sparkpurple: spark4('#B79BEA'),
    sparkpearl: spark4('#BFA8FF'), sparkteal: spark4('#3DF0C8'), sparkviolet: spark4('#B78BFF'), sparkjade: spark4('#7FF0C8'),
    tealeaf: '<svg viewBox="0 0 20 20"><path d="M10 2c5 3 6 9 0 16C4 11 5 5 10 2z" fill="#9CCB6B" stroke="#4E7A2E" stroke-width="1"/><path d="M10 4v12" stroke="#4E7A2E" stroke-width=".9"/></svg>',
    lemon: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#FFE27A" stroke="#E3B21E" stroke-width="1.4"/><circle cx="10" cy="10" r="5.6" fill="#FFF3B8"/><path d="M10 4.6v10.8M4.6 10h10.8M6.2 6.2l7.6 7.6M13.8 6.2l-7.6 7.6" stroke="#F2CF4A" stroke-width="1"/></svg>',
    fizzsm: '<svg viewBox="0 0 20 20"><circle cx="7" cy="12" r="4" fill="rgba(255,255,255,.6)" stroke="#E3B21E" stroke-width="1.3"/><circle cx="14" cy="6" r="2.6" fill="rgba(255,255,255,.6)" stroke="#E3B21E" stroke-width="1.1"/></svg>',
    sakura: '<svg viewBox="0 0 20 20"><g fill="#FFC2D6" stroke="#E06A98" stroke-width=".8">' + [0, 72, 144, 216, 288].map(function (a) { return '<path transform="rotate(' + a + ' 10 10)" d="M10 10C7 7 7.5 3 9 1.8L10 3l1-1.2C12.5 3 13 7 10 10z"/>'; }).join('') + '</g><circle cx="10" cy="10" r="1.6" fill="#F2C744"/></svg>',
    peach: '<svg viewBox="0 0 20 20"><path d="M10 6C4 3 2 10 5 14s8 5 10 1 1-11-5-9z" fill="#FFB49A" stroke="#E07A6A" stroke-width="1"/><path d="M10 6c-1 4 0 8 2 11" stroke="#E07A6A" stroke-width=".8" fill="none"/><path d="M10 6c1-3 4-4 6-3-1 3-4 3-6 3z" fill="#7DBB4F" stroke="#3F7A2A" stroke-width=".8"/></svg>',
    scallion: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5" fill="none" stroke="#5FA83A" stroke-width="3"/><circle cx="10" cy="10" r="6.5" fill="none" stroke="#B9E08E" stroke-width="1"/></svg>',
    chili: '<svg viewBox="0 0 20 20"><path d="M5 6c2 6 6 10 12 12-7 1-13-4-13-11z" fill="#E5332A" stroke="#8E1416" stroke-width="1"/><path d="M5 6c-1-2 0-4 2-4" stroke="#3F7A2A" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
    oilring: '<svg viewBox="0 0 20 20"><ellipse cx="10" cy="10" rx="7" ry="5" fill="rgba(255,214,90,.55)" stroke="#E3A81E" stroke-width="1.3"/><ellipse cx="8" cy="8.5" rx="2" ry="1" fill="#fff" opacity=".7"/></svg>',
    moon: '<svg viewBox="0 0 20 20"><path d="M13 2a8 8 0 1 0 5 13A7 7 0 0 1 13 2z" fill="#FFE08A" stroke="#D9A72E" stroke-width="1"/></svg>',
    plumflower: '<svg viewBox="0 0 20 20"><g fill="#D9B8FF" stroke="#8A5FD0" stroke-width=".8">' + [0, 72, 144, 216, 288].map(function (a) { return '<circle transform="rotate(' + a + ' 10 10)" cx="10" cy="5" r="3.3"/>'; }).join('') + '</g><circle cx="10" cy="10" r="2" fill="#FFE08A"/></svg>',
    acorn: '<svg viewBox="0 0 20 20"><path d="M5 9h10c0 5-2 9-5 9s-5-4-5-9z" fill="#C98A4B" stroke="#7A4A1E" stroke-width="1"/><path d="M4 9c0-3 3-5 6-5s6 2 6 5z" fill="#8A5A2B" stroke="#5A3412" stroke-width="1"/><path d="M10 4V1.5" stroke="#5A3412" stroke-width="1.4" stroke-linecap="round"/></svg>',
    naruto: '<svg viewBox="0 0 20 20"><path d="M10 1.5l2 2.2 2.9-.6.6 2.9 2.2 2-2.2 2 .6 2.9-2.9.6-2 2.2-2-2.2-2.9-.6.6-2.9-2.2-2 2.2-2-.6-2.9 2.9.6z" fill="#FFFFFF" stroke="#E8B4C8" stroke-width=".8"/><path d="M10 10c0-1 1.6-1 1.6 0 0 1.8-3.2 1.8-3.2 0 0-2.6 4.8-2.6 4.8 0" stroke="#F07AA0" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
    egg: '<svg viewBox="0 0 20 20"><ellipse cx="10" cy="10" rx="7" ry="8.5" fill="#FFFFFF" stroke="#E5D3B0" stroke-width="1"/><circle cx="10" cy="11" r="4.2" fill="#FFB03A" stroke="#E08A1E" stroke-width=".8"/></svg>',
    codetag: '<svg viewBox="0 0 20 20"><path d="M7 5 2 10l5 5M13 5l5 5-5 5M11.5 3.5l-3 13" stroke="#A374FF" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bambooleaf: '<svg viewBox="0 0 20 20"><path d="M2 16C6 9 11 5 18 3c-3 7-8 11-16 13z" fill="#5CC48A" stroke="#2E7A52" stroke-width="1"/><path d="M3 15 15 6" stroke="#2E7A52" stroke-width=".9"/></svg>',
    crystal: '<svg viewBox="0 0 20 20"><path d="M10 1 15 7 10 19 5 7z" fill="#B78BFF" stroke="#6A3FD0" stroke-width="1" stroke-linejoin="round"/><path d="M5 7h10M10 1v18" stroke="#E2D2FF" stroke-width=".7"/></svg>',
    cloud: '<svg viewBox="0 0 20 20"><path d="M4 14a3.5 3.5 0 0 1 1-6.8A4.5 4.5 0 0 1 13.6 6 3.8 3.8 0 0 1 16 14z" fill="#E8FFF4" stroke="#2FA77A" stroke-width="1.2"/><path d="M8 11c0-1.6 2.6-1.6 2.6 0" stroke="#2FA77A" stroke-width="1" fill="none"/></svg>',
    pearl: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5" fill="#F4FFF9" stroke="#7FD9B0" stroke-width="1.2"/><circle cx="8" cy="8" r="2" fill="#fff"/></svg>',
    lantern: '<svg viewBox="0 0 20 20"><path d="M10 1v2" stroke="#E3A81E" stroke-width="1.2"/><rect x="6.5" y="3" width="7" height="2" rx=".8" fill="#F2B62E"/><ellipse cx="10" cy="10" rx="6" ry="5.2" fill="#E8433A" stroke="#A8231E" stroke-width=".9"/><path d="M10 5v10M7 5.6c-1.6 3-1.6 5.8 0 8.8M13 5.6c1.6 3 1.6 5.8 0 8.8" stroke="#A8231E" stroke-width=".7" fill="none"/><rect x="6.5" y="15" width="7" height="2" rx=".8" fill="#F2B62E"/><path d="M10 17v2.5" stroke="#E8433A" stroke-width="1.4"/></svg>',
    skewer: '<svg viewBox="0 0 20 20"><path d="M2 18 18 2" stroke="#D9B07A" stroke-width="1.4" stroke-linecap="round"/><circle cx="7" cy="13" r="3" fill="#C9652E"/><circle cx="11" cy="9" r="3" fill="#E08A3A"/><circle cx="15" cy="5" r="2.6" fill="#C9652E"/></svg>' };
  // where a bubble's bits float: each item gets its own spots, sizes and tilts round the edge (from its id, so they stay put)
  var SPOTS = ['top:-11px;right:26%', 'top:-10px;left:12%', 'bottom:-11px;left:28%', 'bottom:-10px;right:10%', 'top:38%;right:-12px', 'top:30%;left:-12px',
    'top:-12px;right:-7px', 'bottom:-11px;left:-6px', 'top:-11px;left:46%', 'bottom:-12px;right:44%'];
  function seed(id) { var h = 2166136261; for (var i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return function () { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
  function bitsHtml(id, list, spark) {
    var rnd = seed(String(id)), spots = SPOTS.slice(), out = '';
    list.forEach(function (b, i) {
      var at = spots.splice(Math.floor(rnd() * spots.length), 1)[0], sz = Math.round(9 + rnd() * 6), rot = Math.round(rnd() * 70 - 35), dl = (rnd() * 3).toFixed(2);
      out += '<i style="' + at + ';--bs:' + sz + 'px;--br:' + rot + 'deg;animation-delay:' + dl + 's">' + (spark ? b : (BITS[b] || '')) + '</i>';
    });
    return '<span class="bf-bits' + (spark ? ' spark' : '') + '" aria-hidden="true">' + out + '</span>';
  }
  function lum(h) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function readable(m) { if (!m || !hex(m.bg) || !hex(m.ink)) return false; var a = lum(m.bg), b = lum(m.ink); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5; }
  function onlyEmoji(t) { try { return /^[\p{Extended_Pictographic}\p{Emoji_Component}‍️\s]{1,16}$/u.test(t) && !/^[\d#*\s]+$/.test(t); } catch (e) { return false; } }
  function othersOn() { return !(state.prefs && state.prefs.plainBubbles); }
  function px(v) { return (Math.round(v * 10) / 10) + 'px'; }
  // a message bubble in the sender's style (yours always; others' unless Settings turns them off; plain for emoji-only).
  // live: a preview, where the floating bits move; mini: a small picture of it (tiles, lists), at about 60%
  function bubble(body, id, mine, live, mini) {
    var x = id && (mine || othersOn()) && !onlyEmoji(body || '') ? lookOf(id, 'bubble_frame') : null, L = x && x.look, cls = 'bub', st = '', deco = '', bits = '';
    if (L && readable(L.light) && readable(L.dark)) {
      var r = RANK[x.rarity] ? x.rarity : 'common', n = NINE[id];
      cls += ' bf bf-' + r + ' bf-i-' + String(id).replace(/[^a-z0-9-]/g, '') + (L.light.edge === 'rainbow' ? ' bf-rainbow' : '') + (live ? ' live' : '');
      st = ['l', 'd'].map(function (k) { var m = k === 'l' ? L.light : L.dark;
        return '--bf-bg-' + k + ':' + m.bg + ';--bf-ink-' + k + ':' + m.ink + ';--bf-edge-' + k + ':' + hex(m.edge, m.bg); }).join(';');
      var pc = PIC[id];
      if (pc) {                                                      // layer 2: the picture, in pieces
        var q = mini ? pc.k * 0.6 : pc.k, g = mini ? 0.55 : 1, c_ = pc.cols, r_ = pc.rows, in_ = pc.inner;
        cls += ' bf-nine bf-pic bf-anim' + (mini ? ' mini' : '');            // bf-anim: none of the generic glow or travelling light
        // the bubble's box is the frame's outer edge (like every other bubble), so the frame stays inside the normal size;
        // the text sits inside the frame's opening (hole), plus a little air (pad)
        // the colour behind the text stops halfway under the bar (a clear border), so it never shows past the frame's corners
        var bw = pc.hole.map(function (h, s) { return (h - in_[s]) * q * 0.5; });
        st += ';border-width:' + bw.map(px).join(' ') + ';padding:' + pc.pad.map(function (v, s) { return px((pc.hole[s] - in_[s]) * q - bw[s] + v * g); }).join(' ') +
          ';min-width:' + px((c_[0] + c_[2] + c_[4] - in_[1] - in_[3]) * q) + ';min-height:' + px((r_[0] + r_[2] + r_[4] - in_[0] - in_[2]) * q);
        var fr = function (n) { return 'minmax(0,' + n + 'fr)'; };   // both bands stretch equally, so the middle ornaments stay centred; glows never push a band wider
        deco = '<span class="bf-pic-art" aria-hidden="true" style="top:' + px(-in_[0] * q - bw[0]) + ';right:' + px(-in_[1] * q - bw[1]) + ';bottom:' + px(-in_[2] * q - bw[2]) + ';left:' + px(-in_[3] * q - bw[3]) +
          ';grid-template-columns:' + px(c_[0] * q) + ' ' + fr(1) + ' ' + px(c_[2] * q) + ' ' + fr(1) + ' ' + px(c_[4] * q) +
          ';grid-template-rows:' + px(r_[0] * q) + ' ' + fr(1) + ' ' + px(r_[2] * q) + ' ' + fr(1) + ' ' + px(r_[4] * q) + '">' +
          pc.pieces.split(' ').map(function (p) { return '<i style="grid-area:' + (+p[1] + 1) + '/' + (+p[2] + 1) + ';background-image:url(img/cosmetics/bubble-' + id + '/' + p + '.webp)"></i>'; }).join('') +
          // the glows, glints and steam ride on top as their own small loops, each placed in the cell its centre is in:
          // px from the cell's start in a fixed cell, a share of the cell in one that stretches (so none is cut or stretched)
          (pc.fx || []).map(function (e) {
            var w = e[7] * q / pc.k, h = e[8] * q / pc.k, at = function (band, offPx, frac, size) {
              return band % 2 ? 'calc(' + (frac * 100).toFixed(2) + '% - ' + px(size / 2) + ')' : px(offPx * q - size / 2); };
            return '<b class="bf-fx" style="grid-area:' + (e[1] + 1) + '/' + (e[2] + 1) + ';margin-left:0;--l:' + at(e[2], e[3], e[5], w) + ';--t:' + at(e[1], e[4], e[6], h) +
              ';width:' + px(w) + ';height:' + px(h) + ';background-image:url(img/cosmetics/bubble-' + id + '/' + e[0] + '.webp)"></b>'; }).join('') + '</span>';
      } else if (n) {                                                // layer 2 from the picture; layer 3's safe zone from its corners
        var k = mini ? n.k * 0.6 : n.k, f = mini ? 0.5 : 1;
        var mv = !!ANIM[id], src = mv && mini ? n.src.replace(/\.webp$/, '-still.webp') : n.src;
        cls += ' bf-nine' + (mini ? ' mini' : '') + (mv ? ' bf-anim' : '');
        st += ';padding:' + n.pad.map(function (v) { return px(v * f); }).join(' ');
        deco = '<span class="bf-nine-art" aria-hidden="true" style="top:' + px(-n.edge[0] * k) + ';right:' + px(-n.edge[1] * k) + ';bottom:' + px(-n.edge[2] * k) +
          ';left:' + px(-n.edge[3] * k) + ';border-width:' + n.slice.map(function (v) { return px(v * k); }).join(' ') +
          ';border-image:url(' + src + ') ' + n.slice.join(' ') + ' stretch"></span>';
        if (n.bits && !mini && !mv) bits = bitsHtml(id, n.bits);
      } else {                                                       // layer 2 drawn: two corner pieces in the edge colour, and the item's motif
        deco = '<span class="bf-corner a" aria-hidden="true"></span><span class="bf-corner b" aria-hidden="true"></span>' +
          (L.deco ? '<span class="bf-deco" aria-hidden="true">' + escapeHtml(String(L.deco).slice(0, 8)) + '</span>' : '');
        if (r === 'epic' || r === 'legendary' || r === 'special') bits = bitsHtml(id, r === 'legendary' ? ['✦', '✧', '✦'] : ['✦', '✧'], true);
      }
    } else L = null;
    return '<div class="' + cls + '"' + (st ? ' style="' + st + '"' : '') + '>' + deco + (L ? '<span class="bf-text">' + escapeHtml(body) + '</span>' : escapeHtml(body)) + bits + '</div>';
  }

  /* ---------- drawing: items ---------- */
  function me() { return { name: state.profile.name, avatar: state.profile.avatar }; }
  function sticker(i, big) {
    var L = (i && i.look) || {}, bg = L.bg || [];
    if (i && i.id && BUNDLED[i.id] && i.type !== 'avatar_frame' && i.type !== 'bubble_frame')
      return '<span class="wd-sticker art' + (big ? ' big' : '') + ' r-' + (RANK[i.rarity] ? i.rarity : 'common') + '"><img decoding="async" alt="" src="img/cosmetics/' + i.id + '.' + BUNDLED[i.id] + '"></span>';
    if (L.plain && bbiName(L.emoji)) return '<span class="wd-sticker art' + (big ? ' big' : '') + '">' + bbi(L.emoji) + '</span>';   // a booster: its own object, no frame or background
    return '<span class="wd-sticker' + (big ? ' big' : '') + '" style="--s1:' + hex(bg[0], '#FFF4E0') + ';--s2:' + hex(bg[1], '#FFD9A8') + '">' +
      bbi(L.emoji || '🎁') + '</span>';
  }
  /* ---------- chat stickers: your collectibles, sent as a message ("[sticker:<id>]" is the whole body) ---------- */
  var STK = /^\[sticker:([a-z0-9-]{1,40})\]$/;
  function stickerOf(body) { var m = STK.exec(String(body || '').trim()); return m ? m[1] : null; }
  function stickerName(id) { var i = get(id); return i ? i.name : String(id).split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '); }
  // a message's words for lists and notices: a sticker reads as "Sticker: Pudding Pal"
  function plain(body) { var id = stickerOf(body); return id ? 'Sticker: ' + stickerName(id) : String(body || ''); }
  function stickerMsg(id) {
    if (!BUNDLED[id] || /^bubble-/.test(id)) return null;
    return '<div class="msg-sticker"><img decoding="async" alt="' + escapeHtml(stickerName(id)) + ' sticker" src="img/cosmetics/' + id + '.' + BUNDLED[id] + '"></div>';
  }
  function pickSticker(send) {
    var mine = items('collectible').filter(function (i) { return i.owned && BUNDLED[i.id]; }), more = items('collectible').filter(function (i) { return !i.owned && BUNDLED[i.id]; });
    $('stk-list').innerHTML =
      (mine.length ? '<div class="stk-grid">' + mine.map(function (i) { return '<button class="stk" data-stk="' + i.id + '" aria-label="' + escapeHtml(i.name) + '"><img decoding="async" alt="" src="img/cosmetics/' + i.id + '.' + BUNDLED[i.id] + '"><span>' + escapeHtml(i.name) + '</span></button>'; }).join('') + '</div>'
                   : '<p class="fr-empty">No stickers yet. Your collectibles are your stickers: the Day 7 gift brings one, and the Shop has more.</p>') +
      (more.length ? '<p class="stk-more">' + more.length + ' more to collect' + (mine.length ? '' : '') + ' <button class="btn-text" id="stk-shop">Open the Shop</button></p>' : '');
    $('stk-list').querySelectorAll('[data-stk]').forEach(function (b) { b.onclick = function () { goBack(); send('[sticker:' + b.getAttribute('data-stk') + ']'); }; });
    if ($('stk-shop')) $('stk-shop').onclick = function () { goBack(); if (window.Shop) setTimeout(Shop.open, 250); };
    openOverlay('modal-stickers');
  }
  // the small picture of an item: a frame on your picture, a bubble with "Aa", a collectible
  function preview(i, size) {
    if (!i) return '';
    if (i.type === 'avatar_frame') return framed(Friends.avatarHtml(me(), size || 'wd'), i.id, size || 'wd', size !== 'big');
    if (i.type === 'bubble_frame') return '<span class="msg mine wd-bub' + (size === 'xl' ? ' xl' : '') + '">' + bubble(size === 'xl' ? 'Dinner’s ready! Come and eat' : 'Aa', i.id, true, size === 'xl', size !== 'xl') + '</span>';
    return sticker(i, size === 'xl');
  }

  /* ---------- the Wardrobe ---------- */
  function open(which) {
    if (!signed()) return;
    var fresh = newOnes()[0];                                   // something new: open where it is
    tab = which || (fresh ? fresh.type : tab); filter = 'all'; sel = null; seenNow = {};
    render(); openPanel('panel-wardrobe');
    refresh().then(function () { if (isOpen('panel-wardrobe')) { markSeen(); render(); } });
  }
  function shown() {
    return items(tab).filter(function (i) { return filter === 'all' || (filter === 'new' ? i.owned && (i.new || seenNow[i.id]) : i.rarity === filter); });
  }
  function render() {
    var host = $('wd-content'); if (!host) return;
    if (!ready()) { host.innerHTML = '<p class="fr-empty" style="text-align:center;margin-top:30px;">' + (navigator.onLine === false ? 'You’re offline. Your Cosmetics show once you connect.' : 'Loading…') + '</p>'; bar(); return; }
    var pickFrame = sel && sel.type === 'avatar_frame' ? sel.id : worn('avatar_frame'), pickBub = sel && sel.type === 'bubble_frame' ? sel.id : worn('bubble_frame');
    var nNew = items(tab === 'badges' ? 'none' : tab).filter(function (i) { return i.owned && (i.new || seenNow[i.id]); }).length;
    var rar = ['common', 'rare', 'epic', 'legendary', 'special'].filter(function (r) { return items(tab).some(function (i) { return i.rarity === r; }); });
    var filters = [['all', 'All']].concat(nNew ? [['new', 'New']] : []).concat(rar.map(function (r) { return [r, RANK[r]]; }));
    host.innerHTML =
      '<div class="wd-top"><div class="wd-stage">' + framed(Friends.avatarHtml(me(), 'big'), pickFrame, 'big', false) +
        '<div class="wd-say"><span class="msg mine">' + bubble('Dinner’s ready! Come and eat', pickBub, true) + '</span></div></div></div>' +
      '<div class="chiprow hide-scrollbar wd-tabs">' + TABS.map(function (t) {
        var dot = t[0] !== 'badges' && items(t[0]).some(function (i) { return i.owned && i.new && !seenNow[i.id]; });
        return '<button class="chip' + (tab === t[0] ? ' active' : '') + '" data-wtab="' + t[0] + '">' + t[1] + (dot ? '<i class="wd-dot"></i>' : '') + '</button>'; }).join('') + '</div>' +
      (tab === 'badges' ? badgesHtml() :
        (filters.length > 2 ? '<div class="chiprow hide-scrollbar wd-filters">' + filters.map(function (f) {
          return '<button class="chip sm' + (filter === f[0] ? ' active' : '') + '" data-wfilter="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div>' : '') +
        (shown().length ? '<div class="ach-grid wd-grid">' + shown().map(tile).join('') + '</div>' : '<p class="fr-empty">Nothing here yet.</p>') +
        Info.note('panel-wardrobe', (tab === 'collectible' ? 'Collectibles are your chat stickers: send one with the sticker button in any chat. The Day 7 gift brings a new one each week.'
          : 'Friends and group members see what you wear. Tap one to try it on, then Wear.'), 'Cosmetics'));
    host.querySelectorAll('[data-wtab]').forEach(function (b) { b.onclick = function () { tab = b.getAttribute('data-wtab'); filter = 'all'; sel = null; markSeen(); render(); }; });
    host.querySelectorAll('[data-wfilter]').forEach(function (b) { b.onclick = function () { filter = b.getAttribute('data-wfilter'); render(); }; });
    host.querySelectorAll('[data-wid]').forEach(function (b) { b.onclick = function () { pick(b.getAttribute('data-wid')); }; });
    host.querySelectorAll('[data-wbadge]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-wbadge'); Achievements.pin(id, Achievements.pinned().indexOf(id) < 0); }; });
    if ($('wd-ach')) $('wd-ach').onclick = function () { Achievements.open(); };
    bar();
  }
  function tile(i) {
    var on = worn(i.type) === i.id, picked = sel && sel.id === i.id, isNew = i.owned && (i.new || seenNow[i.id]);
    return '<button class="ach-tile wd-tile' + (i.owned ? '' : ' locked') + (picked ? ' picked' : '') + '" data-wid="' + i.id + '">' +
      (isNew ? '<i class="wd-new">New</i>' : i.hidden && !i.owned ? '<i class="wd-new wd-hid">Hidden</i>' : i.featured && !i.owned ? '<i class="wd-new wd-feat">Featured</i>' : '') +
      (on ? '<i class="wd-on" aria-label="Wearing">' + ic('check') + '</i>' : '') +
      '<span class="wd-pic">' + preview(i) + '</span><b>' + escapeHtml(i.name) + '</b>' +
      '<i class="wd-rar ' + i.rarity + '">' + RANK[i.rarity] + (i.event_year ? ' · Event ' + i.event_year : '') + '</i>' +
      (i.owned ? '' : '<i class="wd-how">' + escapeHtml(i.how || '') + '</i>') + '</button>';
  }
  function badgesHtml() {
    var have = window.Achievements ? Achievements.earned() : [], pins = window.Achievements ? Achievements.pinned() : [];
    return '<div class="ach-sum"><b>' + pins.length + '</b> of 3 pinned for friends to see</div>' +
      (have.length ? '<div class="ach-grid wd-grid">' + have.map(function (a) {
        var on = pins.indexOf(a.id) >= 0;
        return '<button class="ach-tile' + (on ? ' picked' : '') + '" data-wbadge="' + a.id + '">' + (on ? '<i class="wd-on">' + ic('check') + '</i>' : '') +
          Achievements.medal(a) + '<b>' + escapeHtml(a.name) + '</b><i>' + (on ? 'Pinned' : 'Tap to pin') + '</i></button>';
      }).join('') + '</div>' : '<p class="fr-empty">No badges yet. Unlock achievements to earn them.</p>') +
      '<button class="btn btn-outline" id="wd-ach" style="margin-top:14px;">See all achievements</button>';
  }
  function pick(id) {
    var i = get(id); if (!i) return;
    if (i.type === 'collectible') { detail(i); return; }
    sel = sel && sel.id === id ? null : i; render();
  }
  // the bar under the Wardrobe: wear or take off what's picked, or how to get it
  function bar() {
    var b = $('wd-bar'); if (!b) return;
    if (!sel || tab === 'badges' || !ready()) { b.hidden = true; return; }
    var on = worn(sel.type) === sel.id;
    b.hidden = false;
    b.innerHTML = '<div class="txt"><b>' + escapeHtml(sel.name) + '</b><span class="wd-rar ' + sel.rarity + '">' + RANK[sel.rarity] + '</span>' +
      (sel.owned ? '' : '<span class="wd-how">' + escapeHtml(sel.how || '') + '</span>') + '</div>' +
      (sel.owned ? '<button class="btn ' + (on ? 'btn-outline' : 'btn-primary') + '" id="wd-wear">' + (on ? 'Take off' : 'Wear') + '</button>'
       : sel.shop_item && window.Shop ? '<button class="btn btn-outline" id="wd-shop">' + ic('bag') + 'Shop</button>'
                 : '<span class="wd-lock">' + ic('lock') + 'Locked</span>');
    if ($('wd-wear')) $('wd-wear').onclick = function () { wear(sel.type, on ? null : sel.id).then(function (r) { if (r) render(); }); };
    if ($('wd-shop')) $('wd-shop').onclick = function () { Shop.open(sel.shop_item); };
  }
  function detail(i) {
    $('cos-content').innerHTML =
      '<div class="ach-pop-ic">' + sticker(i, true) + '</div><h3>' + escapeHtml(i.name) + '</h3>' +
      '<p class="ach-rar ' + i.rarity + '">' + RANK[i.rarity] + '</p><p>' + escapeHtml(i.description || '') + '</p>' +
      '<p class="ach-prog">' + (i.owned ? (i.source === 'daily_gift' ? 'A Day 7 surprise, ' : i.source === 'season' ? 'From the season pass, ' : 'Yours since ') +
        new Date(i.unlocked_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : escapeHtml(i.how || '')) + '</p>' +
      '<button class="btn btn-ghost" id="cos-close">Close</button>';
    $('cos-close').onclick = function () { goBack(); };
    openOverlay('modal-cos');
  }
  // "New" goes once you've seen it here (it keeps its dot until you leave)
  function markSeen() {
    if (!ready() || tab === 'badges') return;
    var ids = items(tab).filter(function (i) { return i.owned && i.new; }).map(function (i) { return i.id; });
    if (!ids.length) return;
    ids.forEach(function (id) { seenNow[id] = true; });
    Cloud.rpc('bambowl_cosmetics_seen', { ids: ids }).then(function () {
      items().forEach(function (i) { if (ids.indexOf(i.id) >= 0) i.new = false; }); persist(); redrawProfile();
    }, function () {});
  }

  /* ---------- for the profile (friends.js) ---------- */
  function rowHtml() {
    if (!ready()) return '';
    var n = newOnes().length, f = get(worn('avatar_frame')), b = get(worn('bubble_frame'));
    return '<button class="list-row bb-row wd-row" id="me-wardrobe"><span class="wd-row-ic">' + ic('hanger') + (n ? '<i class="wd-dot"></i>' : '') + '</span>' +
      '<div class="txt"><div class="t1">Cosmetics</div><div class="t2">' +
      (n ? n + ' new item' + (n > 1 ? 's' : '') : f || b ? 'Wearing ' + [f && f.name, b && b.name].filter(Boolean).join(' and ') : 'Frames, chat bubbles, collectibles') +
      '</div></div>' + ic('chevR') + '</button>';
  }

  /* ---------- keeping screens up to date ---------- */
  function redrawProfile() { if (window.Friends) Friends.redraw(); }
  function redrawOthers() {
    if (window.Friends) { Friends.redraw(); if (Friends.redrawChat) Friends.redrawChat(); }
    if (window.Groups && Groups.redrawChat) Groups.redrawChat();
    if (isOpen('panel-wardrobe')) render();
  }
  function redraw() { redrawOthers(); }
  document.addEventListener('load', function (e) {             // uploaded art replaces the drawn ring once it loads
    if (e.target && e.target.classList && e.target.classList.contains('fx-art')) e.target.parentNode.classList.add('art');
  }, true);
  document.addEventListener('error', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('fx-art')) e.target.remove();
  }, true);
  Cloud.onChange(function () { if (!signed() && C) { C = null; persist(); redraw(); } });

  return { start: function () { if (signed()) refresh(); }, refresh: refresh, open: open, ready: ready, worn: worn, framed: framed, bubble: bubble,
           preview: preview, sticker: sticker, stickerOf: stickerOf, stickerMsg: stickerMsg, plain: plain, pickSticker: pickSticker, wear: wear, get: get, rowHtml: rowHtml, learn: learn, all: function () { return items(); }, owns: function (id) { var i = get(id); return !!(i && i.owned); }, newCount: function () { return ready() ? newOnes().length : 0; },
           redraw: function () { if (isOpen('panel-wardrobe')) render(); } };
})();
