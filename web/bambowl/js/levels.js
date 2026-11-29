/* Profile levels, earned by using Bambowl. The same table is in supabase/functions/_shared/common.ts,
   which enforces the daily AI tidy-ups for people allowed to use the shared AI. Starter recipes don't count. */
var Levels = (function () {
  var LEVELS = [
    { name: 'Sprout', ai: 3, need: {} },
    { name: 'Seedling', ai: 5, need: { recipes: 5 } },
    { name: 'Bamboo Shoot', ai: 8, need: { recipes: 15, cooked: 3 } },
    { name: 'Bamboo Grove', ai: 12, need: { recipes: 30, cooked: 10, planned: 7 } },
    { name: 'Panda Chef', ai: 15, need: { recipes: 50, cooked: 25, planned: 20, cookbooks: 3 } },
  ];
  var LABELS = { recipes: 'recipes saved', cooked: 'recipes cooked', planned: 'days planned', cookbooks: 'cookbooks made' };

  function stats() {
    var mine = state.recipes.filter(function (r) { return !r.starter; });
    return {
      recipes: mine.length,
      cooked: mine.filter(function (r) { return r.cooked && r.cooked.isCooked; }).length,
      planned: Object.keys(state.mealPlan).filter(function (d) {
        var day = state.mealPlan[d] || {};
        return Object.keys(day).some(function (k) { return Array.isArray(day[k]) && day[k].length; });
      }).length,
      cookbooks: state.cookbooks.filter(function (b) { return !b.starter; }).length,
    };
  }
  function meets(level, s) { return Object.keys(level.need).every(function (k) { return (s[k] || 0) >= level.need[k]; }); }

  /* {index, level, next, stats, progress 0..1 toward next} */
  function current() {
    var s = stats(), at = 0;
    LEVELS.forEach(function (l, i) { if (meets(l, s)) at = i; });
    var next = LEVELS[at + 1] || null, progress = 1;
    if (next) {
      var keys = Object.keys(next.need);
      progress = keys.reduce(function (sum, k) { return sum + Math.min(1, (s[k] || 0) / next.need[k]); }, 0) / keys.length;
    }
    return { index: at, level: LEVELS[at], next: next, stats: s, progress: progress };
  }

  /* achievement badges, shown on your profile to friends. friends: how many friends you have (friends.js) */
  var BADGES = [
    { id: 'first-recipe', name: 'First recipe', icon: '\ud83d\udcd6', how: 'Save your first recipe', got: function (s) { return s.recipes >= 1; } },
    { id: 'first-cook', name: 'First cook', icon: '\ud83c\udf73', how: 'Mark a recipe as cooked', got: function (s) { return s.cooked >= 1; } },
    { id: 'five-star', name: 'Five stars', icon: '\u2b50', how: 'Rate a dish you cooked 5 stars', got: function (s) { return s.fiveStar >= 1; } },
    { id: 'photo-chef', name: 'Photo chef', icon: '\ud83d\udcf8', how: 'Have 5 recipes with photos', got: function (s) { return s.photos >= 5; } },
    { id: 'week-planner', name: 'Week planner', icon: '\ud83d\udcc5', how: 'Plan meals on 7 days', got: function (s) { return s.planned >= 7; } },
    { id: 'cookbook-maker', name: 'Cookbook maker', icon: '\ud83d\udcda', how: 'Make your own cookbook', got: function (s) { return s.cookbooks >= 1; } },
    { id: 'collector', name: 'Collector', icon: '\ud83c\udf8b', how: 'Save 25 recipes', got: function (s) { return s.recipes >= 25; } },
    { id: 'friendly', name: 'Friendly panda', icon: '\ud83d\udc3c', how: 'Add a friend', got: function (s) { return s.friends >= 1; } },
    { id: 'sharer', name: 'Sharer', icon: '\ud83c\udf81', how: 'Send a friend a recipe', got: function (s) { return s.shared >= 1; } },
  ];
  function badges(friends) {
    var s = stats(), mine = state.recipes.filter(function (r) { return !r.starter; });
    s.fiveStar = mine.filter(function (r) { return r.cooked && r.cooked.rating === 5; }).length;
    s.photos = mine.filter(function (r) { return !!r.image; }).length;
    s.friends = friends || 0; s.shared = state.profile.shared || 0;
    return BADGES.map(function (b) { return { id: b.id, name: b.name, icon: b.icon, how: b.how, got: b.got(s) }; });
  }
  function badge(id) { return BADGES.filter(function (b) { return b.id === id; })[0] || null; }

  return { all: LEVELS, labels: LABELS, current: current, badges: badges, badge: badge };
})();
