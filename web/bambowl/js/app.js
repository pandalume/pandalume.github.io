'use strict';
/* Bambowl — app logic. Data lives on the phone (IndexedDB, see store.js) and, after Google sign-in,
   syncs through Bambowl's Supabase project (cloud.js). */

/* ---------- tiny utils ---------- */
function uid(){ return 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2,8); }
function escapeHtml(s){
  return String(s==null?'':s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
function clamp(n,min,max){ return Math.max(min,Math.min(max,n)); }
function todayISO(){ var d=new Date(); return isoDate(d); }
/* when a recipe was marked cooked, and the hour on this phone (the Midnight Snack achievement looks at the hour) */
function stampCooked(r){ var d=new Date(); r.cooked.at = d.toISOString(); r.cooked.hour = d.getHours(); }
function isoDate(d){
  var y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), day=String(d.getDate()).padStart(2,'0');
  return y+'-'+m+'-'+day;
}
function addDays(iso, n){
  var d = new Date(iso+'T00:00:00');
  d.setDate(d.getDate()+n);
  return isoDate(d);
}
function startOfWeek(iso, mondayStart){
  var d = new Date(iso+'T00:00:00');
  var dow = d.getDay(); // 0 Sun..6 Sat
  var diff = mondayStart ? (dow===0?6:dow-1) : dow;
  d.setDate(d.getDate()-diff);
  return isoDate(d);
}
function fmtDateLong(iso){
  var d = new Date(iso+'T00:00:00');
  return d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
}
function fmtDateShort(iso){
  var d = new Date(iso+'T00:00:00');
  return d.toLocaleDateString(undefined,{weekday:'short'});
}
function debounce(fn,ms){ var t; return function(){ var a=arguments,ctx=this; clearTimeout(t); t=setTimeout(function(){fn.apply(ctx,a);},ms); }; }
function fileToDataUrl(file){
  return new Promise(function(resolve,reject){
    var r = new FileReader();
    r.onload = function(){ resolve(r.result); };
    r.onerror = function(){ reject(new Error('read failed')); };
    r.readAsDataURL(file);
  });
}
/* Downscale an image dataURL (photos straight from a camera are far bigger than a phone screen needs) */
function downscaleImage(dataUrl, maxDim){
  return new Promise(function(resolve){
    var img = new Image();
    img.onload = function(){
      var w = img.width, h = img.height;
      var scale = Math.min(1, maxDim / Math.max(w,h));
      var cw = Math.max(1, Math.round(w*scale)), ch = Math.max(1, Math.round(h*scale));
      var canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = ch;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img,0,0,cw,ch);
      try{ resolve(canvas.toDataURL('image/jpeg',0.82)); }
      catch(e){ resolve(dataUrl); }
    };
    img.onerror = function(){ resolve(dataUrl); };
    img.src = dataUrl;
  });
}

/* Parse a leading numeric quantity off an ingredient line, e.g. "2 1/2 cups flour" */
var UNICODE_FRACTIONS = {'¼':.25,'½':.5,'¾':.75,'⅓':1/3,'⅔':2/3,'⅛':.125,'⅜':.375,'⅝':.625,'⅞':.875};
function parseLeadingQty(text){
  text = text.trim();
  var m = text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(\.\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])\s*(.*)$/);
  if(!m) return null;
  var qtyStr = m[1], rest = m[3];
  var qty;
  if(UNICODE_FRACTIONS[qtyStr]!==undefined){ qty = UNICODE_FRACTIONS[qtyStr]; }
  else if(qtyStr.indexOf('/')>-1 && qtyStr.indexOf(' ')>-1){
    var parts = qtyStr.split(' ');
    var whole = parseFloat(parts[0]);
    var frac = parts[1].split('/');
    qty = whole + (parseFloat(frac[0])/parseFloat(frac[1]));
  } else if(qtyStr.indexOf('/')>-1){
    var frac2 = qtyStr.split('/');
    qty = parseFloat(frac2[0])/parseFloat(frac2[1]);
  } else {
    qty = parseFloat(qtyStr);
  }
  if(isNaN(qty)) return null;
  return { qty: qty, rest: rest };
}
function formatQty(n){
  if(Math.abs(n - Math.round(n)) < 0.01) return String(Math.round(n));
  var whole = Math.floor(n);
  var frac = n - whole;
  var fracs = [[0.125,'⅛'],[0.25,'¼'],[0.333,'⅓'],[0.375,'⅜'],[0.5,'½'],[0.625,'⅝'],[0.667,'⅔'],[0.75,'¾'],[0.875,'⅞']];
  var best=null, bestd=1;
  fracs.forEach(function(f){ var d=Math.abs(f[0]-frac); if(d<bestd){bestd=d;best=f[1];} });
  if(best && bestd<0.06){ return (whole>0?whole+' ':'') + best; }
  return (Math.round(n*100)/100).toString();
}
function scaleIngredientText(text, factor){
  var p = parseLeadingQty(text);
  if(!p) return text;
  var newQty = p.qty * factor;
  return formatQty(newQty) + ' ' + p.rest;
}

/* ---------- SVG icon library (kept tiny & inline) ---------- */
var ICONS = {
  recipe:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  book:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  grip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 9h14M5 15h14"/></svg>',
  edit:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  more:'<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
  share:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-3.9M8.6 13.5l6.8 3.9"/></svg>',
  pin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 5 3.5 3.5V14H6.5v-2.5L10 8z"/><path d="M12 14v7"/></svg>',
  pinFilled:'<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 5 3.5 3.5V14H6.5v-2.5L10 8z"/><path d="M12 14v7" fill="none"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  plus:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  x:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  chevR:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  chevL:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  chevUp:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  chevDown:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  trash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0-1 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 6"/></svg>',
  copy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  print:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><path d="M6 17v4h12v-4"/></svg>',
  bookmark:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  star:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3.5l2.6 5.6 6 .7-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6-4.4-4.2 6-.7z"/></svg>',
  starFill:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.5l2.6 5.6 6 .7-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6-4.4-4.2 6-.7z"/></svg>',
  mic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  flame:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2s-6 6-6 11a6 6 0 0 0 12 0c0-2-1-3-1-3s-.5 2-2 2c1-3-1-5-1-7 0 2-2 3-2 5-1-1-1-3 0-8z"/></svg>',
  serve:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 2v6a3 3 0 0 0 6 0V2M10 8v14M17 2c-2 1-2 4-2 6a2 2 0 0 0 2 2v10"/></svg>',
  cart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6h15l-1.5 9h-12z"/><path d="M6 6L5 2H2"/><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg>',
  compass:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
  search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3" stroke-linecap="round"/></svg>',
  tag:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 12.6L12.6 20.6a2 2 0 0 1-2.8 0l-7.4-7.4V4h9.2l7.4 7.4a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="8.5" r="1.2"/></svg>',
  camera:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M8 6l1.5-2.5h5L16 6"/><circle cx="12" cy="13" r="3.3"/></svg>',
  image:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="M21 15l-5-5-11 11"/></svg>',
  cookbookIco:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  list:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
  chefHat:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17.5V21h10v-3.5"/><path d="M7 17.5A4.5 4.5 0 0 1 6.2 8.6 5 5 0 0 1 12 4.5a5 5 0 0 1 5.8 4.1A4.5 4.5 0 0 1 17 17.5z"/><path d="M7 17.5h10"/></svg>',
  flag:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>',
  gift:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5v7.5h14v-7.5M12 8.5V20M12 8.5C10.5 5 7 4.5 7 6.8 7 8.5 12 8.5 12 8.5zM12 8.5c1.5-3.5 5-4 5-1.7 0 1.7-5 1.7-5 1.7z"/></svg>',
  trophy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/></svg>',
  chart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  mail:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13.5" rx="2.5"/><path d="M3.8 7l8.2 6 8.2-6"/></svg>',
  hanger:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7.5a2 2 0 1 1 2-2"/><path d="M12 7.5v1.2L3.6 15a1.6 1.6 0 0 0 1 2.9h14.8a1.6 1.6 0 0 0 1-2.9L12 8.7"/></svg>',
  lock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  bag:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>',
  block:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></svg>',
  sticker:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h10a4 4 0 0 0 4-4v-7z"/><path d="M14 3v4a3 3 0 0 0 3 3h4"/><path d="M8.5 14.5a4 4 0 0 0 6 0"/><path d="M9 10.5h.01M14 11h.01"/></svg>',
  smile:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.2a4.2 4.2 0 0 0 7 0"/><path d="M9 9.6h.01M15 9.6h.01" stroke-width="2.6"/></svg>',
  chat:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V17.5H4A1.5 1.5 0 0 1 2.5 16V7A1.5 1.5 0 0 1 4 5.5z"/></svg>',
  send:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/></svg>',
  users:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.6 3.6-5 6.5-5s5.5 1.4 6.5 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.2c2.4.2 4.2 1.6 5 4.3"/></svg>',
  user:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4.5 5-6 8-6s6.5 1.5 8 6"/></svg>',
  cog:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  globe:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c2.5 2.7 3.8 6 3.8 9.5s-1.3 6.8-3.8 9.5c-2.5-2.7-3.8-6-3.8-9.5S9.5 5.2 12 2.5z"/></svg>',
  sliders:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h11M4 12h7M4 17h4M17 5v14M17 19l4-4M17 19l-4-4"/></svg>',
  download:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13m0 0l-4.5-4.5M12 16l4.5-4.5"/><path d="M4 19.5h16"/></svg>',
  upload:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V7m0 0l-4.5 4.5M12 7l4.5 4.5"/><path d="M4 19.5h16"/></svg>',
  help:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.2 9a2.8 2.8 0 1 1 4.1 2.5c-.9.5-1.3 1-1.3 2"/><circle cx="12" cy="17" r=".1" fill="currentColor" stroke-width="2.2"/></svg>',
  logout:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9"/><path d="M10 12h11m0 0l-3.5-3.5M21 12l-3.5 3.5"/></svg>',
  panda:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7.5"/><circle cx="6.2" cy="6" r="2.4"/><circle cx="17.8" cy="6" r="2.4"/><circle cx="9" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M11 15.6c.6.5 1.4.5 2 0"/></svg>',
  cloud:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.75 4.75 0 0 1-.5 9.5z"/></svg>',
  link:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/></svg>',
  sparkle:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
  arrowUpDown:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7v13M8 7l-3 3M8 7l3 3M16 20V7m0 13l3-3m-3 3l-3-3"/></svg>'
};
function ic(name){ return ICONS[name] || ''; }
/* Bambowl's own pictures (made in Blender, web/img/icons/) in place of keyboard emoji. Data from the server and older
   records still name an emoji; bbi() turns it into the matching picture, or shows the emoji itself if there is none. */
var BBI = {'🎁':'gift','🔥':'flame','📦':'chest','🧭':'compass','📅':'calendar','🗓':'calendar','⭐':'star','🏆':'trophy','💌':'envelope','📭':'envelope','📮':'mailbox',
  '🍳':'pan','📖':'book','📚':'books','🏛':'books','📸':'camera','📷':'camera','🎋':'bamboo','🐼':'panda','👩‍🍳':'chefhat','🧑‍🍳':'chefhat','🔄':'swap','🛒':'cart',
  '🧺':'basket','🍽':'plate','💖':'heart','👥':'friends','🍲':'pot','🥘':'curry','🍜':'bowl','🎉':'party','🌙':'moon','🌕':'moon','🥄':'spoon','❓':'question','💬':'chat',
  '🏷':'tag','🎟':'ticket','🍂':'leaf','🍁':'leaf','🌱':'sprout','⏰':'alarm','🎲':'dice','🥟':'dumpling','🍣':'sushi','🍕':'pizza','🍰':'cake','🥗':'salad','🌮':'taco',
  '🍛':'curry','🧁':'cupcake','☕':'coffee','🍱':'bento','🥮':'mooncake','💐':'bouquet','🎄':'tree','🎆':'fireworks','📰':'news','🛟':'streak-saver','🏮':'lantern'};
function bbiName(e){ e = String(e == null ? '' : e).replace(/\uFE0F/g, '').trim(); return BBI[e] || (/^[a-z-]+$/.test(e) && Object.keys(BBI).some(function(k){ return BBI[k] === e; }) ? e : null); }
function bbi(e, cls){
  var n = bbiName(e);
  return n ? '<img decoding="async" class="bbi' + (cls ? ' ' + cls : '') + '" alt="" src="img/icons/' + n + '.webp">' : escapeHtml(String(e == null ? '' : e).slice(0, 8));
}

/* ---------- state ---------- */

function defaultState(){
  return {
    profile: { name:'Cook', avatar:null },
    prefs: { weekStartsMonday:true, confirmDelete:true, theme:'system', showAlcohol:false, alcoholPin:'', ai:{ preset:'ollama', baseUrl:'http://192.168.1.10:11434/v1', apiKey:'', model:'' }},
    recipes: [],
    cookbooks: [],
    tags: [],
    mealPlan: {},
    groceries: [],
    weekAnchor: todayISO()
  };
}

/* a fresh install starts empty: everything in it is the person's own. Only a few tags to start sorting with
   (installs before 1.6.5 also got three example recipes and a cookbook, marked "starter"). */
function seedData(){
  var s = defaultState();
  s.tags = ['Dessert','Weeknight','Vegetarian'].map(function(n){ return {id:uid(), name:n, starter:true}; });
  return s;
}

var state = null;
var firstStart = false;   // a fresh install: nothing saved on this phone yet

function loadState(){
  return Store.load(defaultState()).then(function(saved){
    firstStart = !saved;
    if(saved){
      state = saved;
      state.profile = Object.assign(defaultState().profile, state.profile||{});
      state.prefs = Object.assign(defaultState().prefs, state.prefs||{});
      delete state.prefs.links;   // YouTube key from 1.1.0: no longer used
      state.weekAnchor = state.weekAnchor || todayISO();
    } else {
      state = seedData();
      saveStateNow();
    }
  });
}

/* saves only what changed (store.js) */
var saveState = debounce(function _saveState(){ saveStateNow(); Cloud.changed(); }, 120);
function saveStateNow(){
  if(!state) return;
  Store.save(state).catch(function(){ toast('Couldn\u2019t save on this phone. Is its storage full?'); });
}

/* ---------- lookups ---------- */
/* deletes a recipe and every place it was used: cookbooks and the meal plan (1.6.14: deleting from the editor
   left it in the meal plan, where the day still showed as planned and counted towards the level) */
function forgetRecipe(rid){
  state.recipes = state.recipes.filter(function(x){ return x.id!==rid; });
  state.cookbooks.forEach(function(c){ c.recipeIds = (c.recipeIds||[]).filter(function(id){ return id!==rid; }); });
  Object.keys(state.mealPlan).forEach(function(d){
    var day = state.mealPlan[d];
    ['breakfast','lunch','dinner','snack'].forEach(function(m){ if(day[m]) day[m] = day[m].filter(function(id){ return id!==rid; }); });
  });
}
function getRecipe(id){ return state.recipes.find(function(r){return r.id===id;}); }
function getCookbook(id){ return state.cookbooks.find(function(c){return c.id===id;}); }
function getTag(id){ return state.tags.find(function(t){return t.id===id;}); }
function recipeTagNames(r){ return (r.tags||[]).map(getTag).filter(Boolean).map(function(t){return t.name;}); }
function cookbooksForRecipe(rid){ return state.cookbooks.filter(function(c){ return c.recipeIds.indexOf(rid)>-1; }); }

/* ---------- navigation stack ----------
   Every open panel / sheet / dialog is a frame; back closes the top one, synchronously.
   Android sends its back gesture to BambowlBack(). In a plain browser, one guard history
   entry turns the browser back button into the same call. */
var openStack = [];

function pushHistoryFrame(id, hideFn){
  // opening something that's already open (a quick double tap) moves it to the top instead of adding a second
  // frame, which made Back seem to do nothing once (1.6.14)
  for(var i = openStack.length - 1; i >= 0; i--) if(openStack[i].id === id) openStack.splice(i, 1);
  openStack.push({id:id, hide:hideFn});
}
function goBack(){
  if(!openStack.length) return false;
  openStack.pop().hide();
  return true;
}
if(!Native.isAndroid){
  history.pushState({bambowl:true}, '');
  window.addEventListener('popstate', function(){
    if(goBack()) history.pushState({bambowl:true}, '');
    else history.back();
  });
}
/* The Android host routes the system back gesture here: true = something was closed, false = let the app go to background. */
window.BambowlBack = function(){ return goBack(); };

function closePanelEl(panelId){
  document.getElementById(panelId).classList.remove('open');
}
// the app never scrolls as a whole (only its lists do): undo it if a focused field or scrollIntoView moved it, which
// cut off the top and left a gap at the bottom (older WebViews without overflow:clip)
(function(){
  var app = document.getElementById('app');
  function still(){
    if (app.scrollTop || app.scrollLeft) { app.scrollTop = 0; app.scrollLeft = 0; }
    var d = document.documentElement;   // the page itself only when it fits the window (a zoomed page is meant to scroll)
    if ((window.scrollY || window.scrollX) && d.scrollHeight <= window.innerHeight + 2 && d.scrollWidth <= window.innerWidth + 2) window.scrollTo(0, 0);
  }
  app.addEventListener('scroll', still);
  window.addEventListener('scroll', still);
  window.addEventListener('resize', function(){ setTimeout(still, 50); });
})();

// the Recipes header: when Daily, Mail and the Bambits chip don't fit beside the word "Bambowl", the word steps aside
// (the logo stays)
function fitHeader(){
  var bar = document.querySelector('#tab-recipes .appbar'), t = bar && bar.querySelector('.appbar-title'); if (!t) return;
  bar.classList.remove('crowded');
  if (t.scrollWidth > t.clientWidth + 1) bar.classList.add('crowded');
}
window.addEventListener('resize', fitHeader);

function openPanel(panelId, onClose){
  var el = document.getElementById(panelId);
  el.style.zIndex = 20 + openStack.length;      // whatever opened last is on top (panels and sheets alike)
  el.classList.add('open');
  el.scrollTop = 0;
  var innerScroll = el.querySelector('.scroll'); if(innerScroll) innerScroll.scrollTop = 0;
  pushHistoryFrame(panelId, function(){ closePanelEl(panelId); if(onClose) onClose(); });
}
function openOverlay(overlayId, onClose){
  var el = document.getElementById(overlayId);
  el.style.zIndex = 20 + openStack.length;
  el.classList.add('open');
  pushHistoryFrame(overlayId, function(){ el.classList.remove('open'); if(onClose) onClose(); });
}

/* ---------- toast ---------- */
var toastTimer=null;
function toast(msg){
  var t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('has-action');
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ t.classList.remove('show'); }, 2200);
}

/* toast with one button, e.g. Undo; stays a little longer */
function toastAction(msg, label, fn){
  var t = document.getElementById('toast');
  t.innerHTML = '<span>' + escapeHtml(msg) + '</span><button>' + escapeHtml(label) + '</button>';
  t.classList.add('show', 'has-action');
  t.querySelector('button').onclick = function(){ clearTimeout(toastTimer); t.classList.remove('show', 'has-action'); fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ t.classList.remove('show', 'has-action'); }, 5000);
  if(Native.isWindows && (document.hidden || !document.hasFocus())) Native.notify(msg, fn);   // Bambowl is behind other windows or in the tray
}

/* ---------- confirm / prompt helpers ---------- */
/* opt: {cancelLabel, onCancel} turns the dialog into a choice between two actions */
function confirmDialog(title, body, okLabel, cb, opt){
  opt = opt || {};
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-body').textContent = body;
  var okBtn = document.getElementById('btn-confirm-ok');
  okBtn.textContent = okLabel || 'Delete';
  openOverlay('modal-confirm');
  var cancelBtn = document.getElementById('btn-confirm-cancel');
  cancelBtn.textContent = opt.cancelLabel || 'Cancel';
  function cleanup(){ okBtn.onclick=null; cancelBtn.onclick=null; }
  okBtn.onclick = function(){ cleanup(); goBack(); cb(true); };
  cancelBtn.onclick = function(){ cleanup(); goBack(); if(opt.onCancel) opt.onCancel(); };
}

/* ---------- already saved? ---------- */
/* the same link (ignoring tracking bits, www and a trailing slash) or the same title, among your own recipes */
function sameLink(u){
  try{ var x = new URL(String(u)); return (x.hostname.replace(/^www\.|^m\./,'') + x.pathname.replace(/\/+$/,'')).toLowerCase() + (/youtu/.test(x.hostname) ? '?' + (x.searchParams.get('v')||'') : ''); }
  catch(e){ return ''; }
}
function savedCopyOf(url, title){
  var link = url ? sameLink(url) : '', t = String(title||'').trim().toLowerCase();
  return state.recipes.filter(function(r){
    if(r.starter) return false;
    return (link && r.sourceUrl && sameLink(r.sourceUrl) === link) || (t && t !== 'untitled recipe' && (r.title||'').trim().toLowerCase() === t);
  })[0] || null;
}
/* asks "You already saved this" when it looks that way: Open it, or Save anyway (then go on) */
function unlessSaved(url, title, go){
  var had = savedCopyOf(url, title);
  if(!had) return go();
  confirmDialog('You already saved this', '\u201c' + (had.title || 'This recipe') + '\u201d is already in your recipes.', 'Save anyway', go,
    { cancelLabel: 'Open it', onCancel: function(){ while(goBack()){} openRecipeDetail(had.id); } });
}
/* opt: {pin} a PIN field; {optional} OK works with an empty field too; {ok} the OK button's label */
function promptDialog(title, initial, cb, opt){
  opt = opt || {};
  document.getElementById('prompt-title').textContent = title;
  document.getElementById('btn-prompt-ok').textContent = opt.ok || 'Save';
  var input = document.getElementById('prompt-input'), pin = !!opt.pin;
  input.type = pin ? 'password' : 'text';
  if(pin){ input.setAttribute('inputmode','numeric'); input.maxLength = 8; input.placeholder = '4 to 8 digits'; }
  else { input.removeAttribute('inputmode'); input.removeAttribute('maxlength'); input.placeholder = opt.placeholder || ''; }
  input.value = initial || '';
  openOverlay('modal-prompt');
  setTimeout(function(){ input.focus(); },220);
  var okBtn = document.getElementById('btn-prompt-ok');
  function submit(){
    var v = input.value.trim();
    goBack();
    okBtn.onclick=null;
    if(v || opt.optional) cb(v);
  }
  okBtn.onclick = submit;
}

/* ---------- context menu ---------- */
function openContextMenu(anchorEl, items){
  var menu = document.getElementById('ctx-menu');
  var backdrop = document.getElementById('menu-backdrop');
  menu.innerHTML = items.map(function(it,i){
    if(it.sep) return '<div style="height:1px;background:var(--line);margin:4px 2px;"></div>';
    return '<button data-mi="'+i+'" class="'+(it.danger?'danger':'')+'">'+ic(it.icon||'')+'<span>'+escapeHtml(it.label)+'</span></button>';
  }).join('');
  var rect = anchorEl.getBoundingClientRect();
  var appRect = document.getElementById('app').getBoundingClientRect();
  var top = rect.bottom - appRect.top + 6;
  var left = rect.right - appRect.left - 190;
  left = clamp(left, 10, appRect.width-200);
  var h = menu.offsetHeight || items.length * 46;            // no room below (a button near the bottom): open above it
  if(top + h > appRect.height - 10) top = Math.max(10, rect.top - appRect.top - 6 - h);
  menu.style.top = top+'px';
  menu.style.left = left+'px';
  backdrop.style.display='block';
  requestAnimationFrame(function(){ if(openStack.indexOf(frame) > -1) menu.classList.add('open'); });   // not if it was closed already
  // the menu is a frame too (1.6.14): Back closes the menu, not the screen under it, and a menu never stays
  // floating over another screen
  for(var k = openStack.length - 1; k >= 0; k--) if(openStack[k].id === 'ctx-menu') openStack.splice(k, 1);
  var frame = {id:'ctx-menu', hide:function(){ closeMenu(); }};
  openStack.push(frame);
  function closeMenu(){
    var at = openStack.indexOf(frame); if(at > -1) openStack.splice(at, 1);
    menu.classList.remove('open');
    backdrop.style.display='none';
    backdrop.removeEventListener('click', closeMenu);
    menu.querySelectorAll('button').forEach(function(b){ b.onclick=null; });
  }
  backdrop.addEventListener('click', closeMenu);
  menu.querySelectorAll('button[data-mi]').forEach(function(b){
    b.onclick = function(){ var i=+b.getAttribute('data-mi'); closeMenu(); items[i].onClick && items[i].onClick(); };
  });
}

/* ---------- generic close wiring ---------- */
document.addEventListener('click', function(e){
  var back = e.target.closest('[data-back],[data-cancel-edit]');
  if(back){ goBack(); return; }
  var closer = e.target.closest('[data-close]');
  if(closer){ goBack(); return; }
});
/* tapping the dim backdrop of a sheet/dialog closes it */
document.querySelectorAll('.overlay').forEach(function(ov){
  ov.addEventListener('click', function(e){ if(e.target===ov){ goBack(); } });
});

/* ---------- tab switching ---------- */
var currentTab = 'recipes';
function switchTab(name){
  currentTab = name;
  document.querySelectorAll('.tab-screen').forEach(function(s){ s.classList.remove('active'); });
  document.getElementById('tab-'+name).classList.add('active');
  document.querySelectorAll('.navbtn').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-tab')===name);
  });
  if(name==='recipes') renderRecipesTab();
  if(name==='mealplan') renderMealPlanTab();
  if(name==='groceries') renderGroceriesTab();
  if(name==='discover') renderDiscoverTab();
  if(name==='friends') Friends.shown();
}
document.getElementById('bottomnav').addEventListener('click', function(e){
  var b = e.target.closest('.navbtn');
  if(b){ if(b.getAttribute('data-tab') !== currentTab) Fx.play('tap'); switchTab(b.getAttribute('data-tab')); }
});
['btn-avatar-recipes','btn-avatar-mealplan','btn-avatar-groceries','btn-avatar-friends','btn-avatar-discover'].forEach(function(id){
  var el = document.getElementById(id);
  if(el) el.addEventListener('click', function(){ renderAccountPanel(); openPanel('panel-account'); });
});

/* ---------- RECIPES TAB ---------- */
var recipesSeg = 'cookbooks'; // 'cookbooks' | 'all'
var recipeSearch = '';
var activeTagFilter = null;
var recipeSort = 'recent'; // recent | az | cooktime

document.getElementById('recipes-segmented').addEventListener('click', function(e){
  var b = e.target.closest('button[data-seg]'); if(!b) return;
  recipesSeg = b.getAttribute('data-seg');
  document.querySelectorAll('#recipes-segmented button').forEach(function(x){x.classList.toggle('active', x===b);});
  document.getElementById('recipes-panel-cookbooks').style.display = recipesSeg==='cookbooks' ? '' : 'none';
  document.getElementById('recipes-panel-all').style.display = recipesSeg==='all' ? '' : 'none';
  document.getElementById('cookbooks-info').style.visibility = recipesSeg==='cookbooks' ? '' : 'hidden';
  renderRecipesTab();
});
document.getElementById('search-recipes').addEventListener('input', debounce(function(e){
  recipeSearch = e.target.value.trim().toLowerCase();
  renderRecipesTab();
},150));
document.getElementById('btn-sort').addEventListener('click', function(e){
  openContextMenu(e.currentTarget, [
    {label:'Recently added', icon:'clock', onClick:function(){ recipeSort='recent'; renderRecipesTab(); }},
    {label:'Title A–Z', icon:'sliders', onClick:function(){ recipeSort='az'; renderRecipesTab(); }},
    {label:'Total time', icon:'flame', onClick:function(){ recipeSort='cooktime'; renderRecipesTab(); }}
  ]);
});

function sortRecipes(list){
  var arr = list.slice();
  if(recipeSort==='az') arr.sort(function(a,b){ return a.title.localeCompare(b.title); });
  else if(recipeSort==='cooktime') arr.sort(function(a,b){ return ((a.prepMin||0)+(a.cookMin||0)) - ((b.prepMin||0)+(b.cookMin||0)); });
  else arr.sort(function(a,b){ return b.createdAt-a.createdAt; });
  return pinnedFirst(arr);
}
/* pinned recipes come first, whatever the order of the rest (which stays as it was) */
function pinnedFirst(list){
  return list.filter(function(r){ return r.pinned; }).concat(list.filter(function(r){ return !r.pinned; }));
}
function filterRecipes(list){
  return list.filter(function(r){
    if(recipeSearch && r.title.toLowerCase().indexOf(recipeSearch)===-1) return false;
    if(activeTagFilter && (r.tags||[]).indexOf(activeTagFilter)===-1) return false;
    return true;
  });
}

/* no photo: a coloured tile with the recipe's first letter, the colour picked from its title (stays the same) */
var TILE_COLOURS = [['#FDE7D3','#C2611A'],['#DDF4E7','#16824F'],['#E3EEFB','#2C64B0'],['#F6E1F0','#A53D86'],['#FFF1C9','#9A6B00'],['#E6E3FA','#5B4BC4'],['#DDF1F4','#127483']];
function recipeThumbHtml(r){
  if(r.image) return '<div class="thumb" style="background-image:url(\''+r.image+'\')"></div>';
  var t = (r.title||'').trim(), h = 0;
  for(var i=0;i<t.length;i++) h = (h*31 + t.charCodeAt(i)) | 0;
  var c = TILE_COLOURS[Math.abs(h) % TILE_COLOURS.length];
  return '<div class="thumb tile" style="background:'+c[0]+';color:'+c[1]+'"><span>'+escapeHtml((t.match(/[\p{L}\p{N}]/u)||['?'])[0].toUpperCase())+'</span></div>';
}
function recipeCardHtml(r, opts){
  opts = opts||{};
  var meta = [];
  var total = (r.prepMin||0)+(r.cookMin||0);
  if(total) meta.push(fmtMin(total));
  if(r.servings) meta.push(r.servings+' srv');
  return (
    '<div class="rcard" data-rid="'+r.id+'" data-role="recipe-card">' +
      (opts.selectMode ? '<div class="check">'+(opts.selected?ic('check'):'')+'</div>' : '') +
      recipeThumbHtml(r) +
      (r.pinned && !opts.selectMode ? '<div class="pin">'+ic('pinFilled')+'</div>' : '') +
      (r.cooked && r.cooked.isCooked && !opts.selectMode ? '<div class="cooked" aria-label="Cooked">'+ic('check')+'<span>'+(r.cooked.rating ? r.cooked.rating+'\u2605' : 'Cooked')+'</span></div>' : '') +
      '<div class="body"><div class="title">'+escapeHtml(r.title)+'</div><div class="meta">'+escapeHtml(meta.join(' · '))+'</div></div>' +
    '</div>'
  );
}
function cookbookCardHtml(c){
  // the cover: up to 4 of its recipes' photos, pinned ones first; 1 fills it, 2 sit side by side, 3 are one tall and
  // two small, 4 make a grid. Recipes without a photo aren't shown; none at all: the cookbook icon.
  var imgs = pinnedFirst(c.recipeIds.map(getRecipe).filter(Boolean)).filter(function(r){ return r.image; }).slice(0,4);
  var stackHtml = imgs.length
    ? '<div class="stack n' + imgs.length + '">' + imgs.map(function(r){ return '<img decoding="async" src="'+r.image+'" alt="">'; }).join('') + '</div>'
    : '<div class="stack empty">'+ic('cookbookIco')+'</div>';
  return (
    '<div class="cbcard" data-cbid="'+c.id+'" data-role="cookbook-card">' + stackHtml +
    '<div class="body"><div class="title">'+escapeHtml(c.title)+'</div><div class="meta">'+c.recipeIds.length+' recipe'+(c.recipeIds.length===1?'':'s')+'</div></div></div>'
  );
}

function renderTagFilterRow(){
  var row = document.getElementById('tag-filter-row');
  if(!state.tags.length){ row.innerHTML=''; row.style.display='none'; return; }
  row.style.display='flex';
  row.innerHTML = state.tags.map(function(t){
    return '<button class="chip '+(activeTagFilter===t.id?'active':'')+'" data-tagid="'+t.id+'">'+escapeHtml(t.name)+'</button>';
  }).join('');
  row.querySelectorAll('.chip').forEach(function(c){
    c.addEventListener('click', function(){
      var id = c.getAttribute('data-tagid');
      activeTagFilter = (activeTagFilter===id) ? null : id;
      renderRecipesTab();
    });
  });
}

function renderRecipesTab(){
  renderTagFilterRow();
  if(recipesSeg==='cookbooks'){
    var grid = document.getElementById('cookbooks-grid');
    var cbs = state.cookbooks;
    if(recipeSearch) cbs = cbs.filter(function(c){ return c.title.toLowerCase().indexOf(recipeSearch)>-1; });
    if(!cbs.length && !state.cookbooks.length){
      grid.innerHTML = '';
      grid.parentElement.insertAdjacentHTML('beforeend',''); // no-op, empty state handled below
    }
    var html = cbs.map(cookbookCardHtml).join('');
    if(!state.cookbooks.length){
      html += '';
    }
    grid.innerHTML = html;
    var wrap = document.getElementById('recipes-panel-cookbooks');
    var existingEmpty = wrap.querySelector('.empty-state'); if(existingEmpty) existingEmpty.remove();
    if(!state.cookbooks.length){
      grid.insertAdjacentHTML('afterend',
        '<div class="empty-state"><div class="art">'+ic('cookbookIco')+'</div><h3>No cookbooks yet</h3>' +
        '<p>Group your recipes into collections like "Weeknight Dinners" or "Baking".</p>' +
        '<button class="btn btn-primary" id="btn-empty-newcookbook" style="width:auto;padding-left:22px;padding-right:22px;">New cookbook</button>' +
        (state.recipes.length ? '' : emptyDiscoverHtml()) + '</div>');
      document.getElementById('btn-empty-newcookbook').addEventListener('click', function(){ openNewCookbookModal(); });
      wireEmptyDiscover();
    }
  } else {
    var grid2 = document.getElementById('allrecipes-grid');
    var list = sortRecipes(filterRecipes(state.recipes));
    grid2.innerHTML = list.map(function(r){ return recipeCardHtml(r); }).join('');
    var wrap2 = document.getElementById('recipes-panel-all');
    var existingEmpty2 = wrap2.querySelector('.empty-state'); if(existingEmpty2) existingEmpty2.remove();
    if(!list.length){
      grid2.insertAdjacentHTML('afterend',
        '<div class="empty-state"><div class="art">'+ic('recipe')+'</div><h3>'+(state.recipes.length?'No matches':'No recipes yet')+'</h3>' +
        '<p>'+(state.recipes.length?'Try a different search or clear your filters.':'Tap the + button to add your first recipe, from a link, a photo or your own words.')+'</p>' +
        (state.recipes.length ? '' : emptyDiscoverHtml()) + '</div>');
      wireEmptyDiscover();
    }
  }
}
/* with no recipes yet: a way to Discover's fresh picks, ready to save */
function emptyDiscoverHtml(){
  return '<button class="btn btn-ghost" data-role="empty-discover" style="width:auto;margin-top:10px;padding-left:22px;padding-right:22px;">Find recipes in Discover</button>';
}
function wireEmptyDiscover(){
  document.querySelectorAll('[data-role="empty-discover"]').forEach(function(b){ b.onclick = function(){ switchTab('discover'); }; });
}
document.getElementById('cookbooks-grid').addEventListener('click', function(e){
  var card = e.target.closest('[data-role="cookbook-card"]'); if(!card) return;
  openCookbookPanel(card.getAttribute('data-cbid'));
});
document.getElementById('allrecipes-grid').addEventListener('click', function(e){
  var card = e.target.closest('[data-role="recipe-card"]'); if(!card) return;
  openRecipeDetail(card.getAttribute('data-rid'));
});

/* ---------- ADD RECIPE FLOW ---------- */
document.getElementById('fab-add-recipe').addEventListener('click', function(){ openOverlay('modal-add'); });

document.getElementById('opt-add-manual').addEventListener('click', function(){
  goBack();
  var r = blankRecipe();
  state.recipes.push(r); saveState();
  openRecipeEdit(r.id, {isNew:true});
});
document.getElementById('opt-add-link').addEventListener('click', function(){
  goBack();
  openLinkSheet('', '', false);
});
document.getElementById('opt-add-paste').addEventListener('click', function(){
  goBack();
  openPasteSheet();
});
document.getElementById('opt-add-photo').addEventListener('click', function(){
  document.getElementById('file-add-photo').click();
});
document.getElementById('file-add-photo').addEventListener('change', function(e){
  var file = e.target.files[0]; if(!file) return;
  e.target.value='';
  goBack(); // close the add sheet
  fileToDataUrl(file).then(readPhotoIntoPaste);
});
/* photo (data URL) -> text on the device -> recipe-text sheet */
function readPhotoIntoPaste(raw){
  openPasteSheet();
  var status = document.getElementById('paste-status');
  var setStatus = function(msg, kind){ status.textContent = msg; status.className = 'ai-status' + (kind ? ' '+kind : ''); };
  setStatus('Reading the photo\u2026');
  downscaleImage(raw, 1280).then(function(small){ pastePhoto = small; });
  OCR.read(raw, function(p){ setStatus('Reading the photo\u2026 ' + Math.round(p*100) + '%'); }).then(function(text){
    if(!text){ setStatus('No text found in that photo. Try a sharper, well-lit shot, or type it in.', 'bad'); return; }
    document.getElementById('paste-text').value = text;
    setStatus(AI.ready() ? 'Text read. Tap Tidy up to clean it into a recipe.' : 'Text read. Check it, then tap Continue.', 'good');
  }, function(err){ setStatus(err.message || 'Could not read that photo.', 'bad'); });
}

var pastePhoto = null;   // photo attached to the drafted recipe (from a photo or a link)
var pasteSource = '';    // link the text came from, saved as the recipe's source
var pasteTags = [], pasteNote = '';   // a post's hashtags (out of its title and text) and the importer's note, kept for the recipe
function openPasteSheet(){
  pastePhoto = null; pasteSource = ''; pasteTags = []; pasteNote = ''; dupeOk = false;
  document.getElementById('paste-title').value='';
  document.getElementById('paste-text').value='';
  var st = document.getElementById('paste-status'); st.textContent=''; st.className='ai-status';
  document.getElementById('paste-hint').hidden = false;
  openOverlay('modal-paste');
}

function blankRecipe(){
  return {
    id: uid(), title:'', image:null, servings:4, prepMin:0, cookMin:0, sourceUrl:'',
    tags:[], ingredients:[], instructions:[], notes:'',
    nutrition: Nutrition.empty(),
    cooked:{isCooked:false, rating:0, note:''},
    pinned:false, createdAt: Date.now()
  };
}

/* Continue (no AI): RecipeText (recipetext.js) reads the text into a recipe's parts */
function splitPastedText(text, title){
  var r = RecipeText.split(text, title), item = function(x){ return { id: uid(), type: x.type, text: x.text }; };
  return { ingredients: r.ingredients.map(item), instructions: r.steps.map(item), notes: r.notes.join('\n'), nutrition: r.nutrition,
           tags: r.tags, servings: r.servings, prepMin: r.prepMin, cookMin: r.cookMin };
}
/* published nutrition found in the text, as a recipe's nutrition (from: the site it came from) */
function nutritionOf(n, source){ return n ? Nutrition.read(n, source || '') : null; }
function mergeTags(){
  var seen = {}, out = [];
  [].concat.apply([], arguments).forEach(function(t){ t = String(t || '').trim(); if(t && !seen[t.toLowerCase()]){ seen[t.toLowerCase()] = 1; out.push(t); } });
  return out.slice(0, 10);
}
/* A recipe keeps tag ids. Names from hashtags reuse your tag of the same name, or become new tags; new ones made for a
   draft are removed again if the draft is cancelled or saved without them (pruneDraftTags). */
var draftTags = [];
function tagIdsFor(names){
  return (names || []).map(function(n){
    var t = state.tags.find(function(x){ return x.name.toLowerCase() === n.toLowerCase(); });
    if(!t){ t = { id: uid(), name: n }; state.tags.push(t); draftTags.push(t.id); }
    return t.id;
  });
}
function pruneDraftTags(){
  if(!draftTags.length) return;
  var used = {};
  state.recipes.forEach(function(r){ (r.tags || []).forEach(function(id){ used[id] = 1; }); });
  state.tags = state.tags.filter(function(t){ return used[t.id] || draftTags.indexOf(t.id) < 0; });
  draftTags = [];
}
var dupeOk = false;   // "Save anyway" was chosen for the recipe being added
function draftFromPaste(fields){
  if(!dupeOk) return unlessSaved(pasteSource || fields.sourceUrl, fields.title, function(){ dupeOk = true; draftFromPaste(fields); });
  dupeOk = false;
  goBack();
  var r = blankRecipe();
  draftTags = [];
  if(fields.tags) fields.tags = tagIdsFor(fields.tags);
  Object.keys(fields).forEach(function(k){ if(fields[k]!=null && fields[k]!=='') r[k] = fields[k]; });
  if(pastePhoto) r.image = pastePhoto;
  if(pasteSource && !r.sourceUrl) r.sourceUrl = pasteSource;
  state.recipes.push(r); saveState();
  toast('Recipe drafted \u2014 review before saving');
  openRecipeEdit(r.id, {isNew:true});
}
document.getElementById('btn-paste-continue').addEventListener('click', function(){
  var p = splitPastedText(document.getElementById('paste-text').value, document.getElementById('paste-title').value);
  draftFromPaste({ title: RecipeText.title(document.getElementById('paste-title').value) || 'Untitled recipe',
                   ingredients: p.ingredients, instructions: p.instructions, notes: [p.notes, pasteNote].filter(Boolean).join('\n'),
                   tags: mergeTags(pasteTags, p.tags), servings: p.servings, prepMin: p.prepMin, cookMin: p.cookMin, nutrition: nutritionOf(p.nutrition, pasteSource) });
});
/* an AI result (already checked against the text by AI.tidy) as the recipe's fields */
function tidiedFields(r, title, note){
  return { title: r.title || RecipeText.title(title) || 'Untitled recipe', servings: r.servings, prepMin: r.prepMin, cookMin: r.cookMin,
           ingredients: r.ingredients, instructions: r.instructions, notes: [r.notes, note].filter(Boolean).join('\n'),
           tags: mergeTags(r.tags, pasteTags), nutrition: nutritionOf(r.nutrition, pasteSource) };
}
document.getElementById('btn-paste-tidy').addEventListener('click', function(){
  var text = document.getElementById('paste-text').value.trim(), btn = this;
  var status = document.getElementById('paste-status');
  if(!AI.ready()){ toast('Tidy up isn\u2019t available on this account. Check the text, then tap Continue.'); return; }
  if(!text){ status.textContent = 'Paste or photograph some recipe text first.'; status.className = 'ai-status bad'; return; }
  btn.disabled = true; btn.classList.add('busy');
  status.textContent = 'Tidying with ' + AI.label() + '\u2026'; status.className = 'ai-status';
  AI.tidy(text, document.getElementById('paste-title').value.trim()).then(function(r){
    draftFromPaste(tidiedFields(r, document.getElementById('paste-title').value, pasteNote));
    if(r.unpolished) toast('Tidy up was slow, so it\u2019s sorted without it. Review before saving.');
  }, function(err){ status.textContent = err.message; status.className = 'ai-status bad'; })
  .finally(function(){ btn.disabled = false; btn.classList.remove('busy'); });
});

/* ---------- RECIPE FROM A LINK ---------- */
function linkStatus(msg, kind){ if(kind === 'bad') Fx.play('error'); var s = document.getElementById('link-status'); s.textContent = msg; s.className = 'ai-status' + (kind ? ' '+kind : ''); }
/* One Import button. "Open the post" (Bambowl's browser) only appears when Import couldn't read the post, for
   example a Facebook post or a caption the site hides from apps: there you scroll to the recipe and tap Import this page. */
var linkComment = '';   // a separate comment link, when one comes in with the post (not typed: there's no box for it)
function openLinkSheet(url, commentUrl, start){
  dupeOk = false;
  document.getElementById('link-url').value = url || '';
  linkComment = commentUrl || '';
  document.getElementById('btn-link-browser').hidden = true;
  linkStatus(!Native.isAndroid && !Cloud.info().signedIn ? 'In the web app, links are read by Bambowl\u2019s server: sign in with Google first (Account).' : '');
  openOverlay('modal-link');
  if(start) runLinkImport();
}
function runLinkImport(){
  var url = document.getElementById('link-url').value.trim(), comment = linkComment;
  var btn = document.getElementById('btn-link-import'), browserBtn = document.getElementById('btn-link-browser');
  if(!dupeOk && savedCopyOf(url)){                         // asked before any reading or AI use
    return unlessSaved(url, '', function(){ dupeOk = true; runLinkImport(); });
  }
  importBusy('Reading\u2026');
  Importer.read(url, comment, linkStatus).then(function(res){
    linkStatus('Getting the photo\u2026');
    return Importer.photo(res.imageUrl).then(function(photo){ return finishImport(res, photo); });
  }).catch(function(err){
    linkStatus(err.message || 'Could not read that link.', 'bad');
    if(err.blocked && !Native.isAndroid) linkStatus(err.message + ' This site hides it from Bambowl\u2019s server. Import it in the Android or Windows app, or copy the recipe text and use Paste recipe text.', 'bad');
    if(err.blocked && Native.isAndroid){
      browserBtn.hidden = false;
      linkStatus(err.message + ' Tap Open the post, scroll to the recipe, then tap Import this page.', 'bad');
    }
  }).finally(function(){ importBusy(''); });
}
/* while a link is read and tidied, Import is greyed out, can't be tapped and says what's happening */
function importBusy(label){
  var btn = document.getElementById('btn-link-import');
  btn.disabled = !!label; btn.classList.toggle('busy', !!label);
  btn.textContent = label || 'Import';
}
/* link result -> exact recipe (a recipe site), AI-tidied recipe, or (no AI) the text sorted into the recipe-text sheet to check */
function finishImport(res, photo){
  if(res.recipe){
    pastePhoto = photo || null; pasteSource = res.source || '';
    draftFromPaste(Object.assign({ title: res.recipe.title || 'Untitled recipe' }, res.recipe, res.note ? { notes: [res.recipe.notes, res.note].filter(Boolean).join('\n') } : {}));
    return;
  }
  var tags = RecipeText.hashtags((res.title || '') + '\n' + res.text);
  if(!AI.ready()){                // no Tidy up: the text sorted into ingredients, instructions, nutrition and notes, to check and edit first
    var s = RecipeText.sorted(res.text, res.title);
    goBack();
    textIntoPaste(s.found ? s.text : res.text, RecipeText.title(res.title), res.source, photo,
      s.found ? 'Sorted into ingredients, instructions and notes. Remove anything that isn\u2019t part of the recipe, then tap Continue.'
              : 'Read from the link. Check it, then tap Continue.', { tags: s.found ? [] : tags, note: res.note });   // sorted: the tags are in its Tags line
    return;
  }
  linkStatus('Tidying with ' + AI.label() + '\u2026'); importBusy('Tidying\u2026');
  return AI.tidy(res.text, res.title).then(function(r){
    pastePhoto = photo || null; pasteSource = res.source || ''; pasteTags = tags; pasteNote = '';
    draftFromPaste(tidiedFields(r, res.title, res.note));
    if(r.unpolished) toast('Tidy up was slow, so it\u2019s sorted without it. Review before saving.');
  }, function(err){
    goBack();
    textIntoPaste(res.text, RecipeText.title(res.title), res.source, photo, 'Tidy up failed (' + err.message + '). You can retry or tap Continue.', { tags: tags, note: res.note });
  });
}
/* open the recipe-text sheet already filled in (extra: {tags, note} kept for the recipe) */
function textIntoPaste(text, title, source, photo, msg, extra){
  openPasteSheet();
  pasteSource = source || ''; pastePhoto = photo || null;
  pasteTags = (extra && extra.tags) || []; pasteNote = (extra && extra.note) || '';
  document.getElementById('paste-title').value = title || '';
  document.getElementById('paste-text').value = text || '';
  var st = document.getElementById('paste-status'); st.textContent = msg || ''; st.className = 'ai-status';
  document.getElementById('paste-hint').hidden = !!msg;     // the message says what to do
}
document.getElementById('btn-link-import').addEventListener('click', runLinkImport);
document.getElementById('link-url').addEventListener('input', function(){ document.getElementById('btn-link-browser').hidden = true; linkComment = ''; });
document.getElementById('btn-link-browser').addEventListener('click', function(){
  var url = Importer.findUrl(linkComment) || Importer.findUrl(document.getElementById('link-url').value);
  if(!url){ linkStatus('Paste a link first.', 'bad'); return; }
  Native.openBrowser(url, 'import');
});
/* back from Bambowl's browser without importing (for example after signing in): refresh sign-in status */
window.__bambowlBrowserClosed = function(){
  if(document.getElementById('panel-links').classList.contains('open')) Importer.renderPanel();
  if(document.getElementById('panel-account').classList.contains('open')) renderAccountPanel();
};

/* Bambowl's browser hands back the page you imported: tidy it like any other text */
window.__bambowlImported = function(p){
  while(openStack.length) goBack();
  openLinkSheet(p.url, '', false);
  linkStatus('Reading the imported page\u2026');
  Importer.fromText(p.text, p.title, p.url, linkStatus, p.ld, p.image).then(function(res){
    return Importer.photo(res.imageUrl).then(function(photo){ return finishImport(res, photo); });
  }).catch(function(err){ linkStatus(err.message || 'Could not read that page.', 'bad'); });
};

/* Share to Bambowl from another app: a link, some text, or an image */
window.__bambowlShared = function(p){
  while(openStack.length) goBack();
  if(p.image){ readPhotoIntoPaste(p.image); return; }
  var text = [p.subject, p.text].filter(Boolean).join('\n');
  var url = Importer.findUrl(p.text);
  if(url && text.replace(url, '').trim().length < 300){ openLinkSheet(url, '', true); return; }
  if(AI.ready()){ textIntoPaste(text, '', url, null, 'Shared text. Tap Tidy up to make it a recipe.'); return; }
  var sorted = RecipeText.sorted(text);           // no AI: sorted into ingredients, instructions and notes to check first
  textIntoPaste(sorted.found ? sorted.text : text, '', url, null, sorted.found ? 'Sorted into ingredients, instructions and notes. Remove anything that isn\u2019t part of the recipe, then tap Continue.' : 'Shared text. Check it, then tap Continue.');
};

/* ---------- COOKBOOK PANEL ---------- */
var cookbookPanelId = null;
var cookbookSelectMode = false;
var cookbookSelectedIds = [];

function openCookbookPanel(cbId){
  cookbookPanelId = cbId;
  cookbookSelectMode = false;
  cookbookSelectedIds = [];
  document.getElementById('cookbook-selectbar').style.display='none';
  renderCookbookPanel();
  openPanel('panel-cookbook');
}
function renderCookbookPanel(){
  var cb = getCookbook(cookbookPanelId);
  if(!cb){ return; }
  document.getElementById('cookbook-panel-title').textContent = cb.title;
  var recipes = pinnedFirst(cb.recipeIds.map(getRecipe).filter(Boolean));
  var content = document.getElementById('cookbook-panel-content');
  var appbarExtra = '<div class="section-row" style="margin-top:0;"><h2>'+recipes.length+' recipe'+(recipes.length===1?'':'s')+'</h2>' +
    '<span class="cb-acts"><button class="link" id="btn-cookbook-rename">Rename</button><button class="link danger" id="btn-cookbook-delete">Delete</button></span></div>';
  if(!recipes.length){
    content.innerHTML = appbarExtra + '<div class="empty-state"><div class="art">'+ic('recipe')+'</div><h3>No recipes yet</h3><p>Add recipes to "'+escapeHtml(cb.title)+'" from any recipe\u2019s options menu.</p></div>';
  } else {
    content.innerHTML = appbarExtra + '<div class="grid2" id="cookbook-grid">' +
      recipes.map(function(r){ return recipeCardHtml(r, {selectMode:cookbookSelectMode, selected:cookbookSelectedIds.indexOf(r.id)>-1}); }).join('') +
      '</div>';
  }
  document.getElementById('btn-cookbook-rename').addEventListener('click', function(){
    promptDialog('Rename cookbook', cb.title, function(v){ cb.title=v; saveState(); renderCookbookPanel(); renderRecipesTab(); });
  });
  document.getElementById('btn-cookbook-delete').addEventListener('click', function(){
    confirmDialog('Delete “' + cb.title + '”?', 'Only the cookbook is deleted. Its ' + (recipes.length === 1 ? 'recipe stays' : recipes.length + ' recipes stay') + ' in All Recipes.', 'Delete', function(){
      state.cookbooks = state.cookbooks.filter(function(c){ return c.id !== cb.id; });
      saveState(); renderRecipesTab(); goBack(); toast('Cookbook deleted. Its recipes are kept.');
    });
  });
  var grid = document.getElementById('cookbook-grid');
  if(grid) grid.addEventListener('click', function(e){
    var card = e.target.closest('[data-role="recipe-card"]'); if(!card) return;
    var rid = card.getAttribute('data-rid');
    if(cookbookSelectMode){
      var i = cookbookSelectedIds.indexOf(rid);
      if(i>-1) cookbookSelectedIds.splice(i,1); else cookbookSelectedIds.push(rid);
      renderCookbookPanel();
      updateCookbookSelectbar();
    } else {
      openRecipeDetail(rid);
    }
  });
}
function updateCookbookSelectbar(){
  document.getElementById('cb-select-toggleall').textContent = 'Select all';
  document.getElementById('cb-select-remove').textContent = 'Remove'+(cookbookSelectedIds.length?' ('+cookbookSelectedIds.length+')':'');
  document.getElementById('cb-select-remove').disabled = cookbookSelectedIds.length===0;
}
document.getElementById('btn-cookbook-select').addEventListener('click', function(){
  cookbookSelectMode = !cookbookSelectMode;
  cookbookSelectedIds = [];
  document.getElementById('cookbook-selectbar').style.display = cookbookSelectMode ? 'flex' : 'none';
  renderCookbookPanel();
  updateCookbookSelectbar();
});
document.getElementById('cb-select-toggleall').addEventListener('click', function(){
  var cb = getCookbook(cookbookPanelId);
  if(cookbookSelectedIds.length === cb.recipeIds.length){ cookbookSelectedIds=[]; }
  else { cookbookSelectedIds = cb.recipeIds.slice(); }
  renderCookbookPanel(); updateCookbookSelectbar();
});
document.getElementById('cb-select-remove').addEventListener('click', function(){
  if(!cookbookSelectedIds.length) return;
  confirmDialog('Remove from cookbook?', cookbookSelectedIds.length+' recipe'+(cookbookSelectedIds.length===1?'':'s')+' will be removed from this cookbook (not deleted).', 'Remove', function(){
    var cb = getCookbook(cookbookPanelId);
    cb.recipeIds = cb.recipeIds.filter(function(id){ return cookbookSelectedIds.indexOf(id)===-1; });
    saveState();
    cookbookSelectMode=false; cookbookSelectedIds=[];
    document.getElementById('cookbook-selectbar').style.display='none';
    renderCookbookPanel(); renderRecipesTab();
    toast('Removed from cookbook');
  });
});

/* ---------- RECIPE DETAIL PANEL ---------- */
var detailRecipeId = null;
var detailServingsOverride = null; // temp scale factor session-only unless applied

function openRecipeDetail(rid){
  detailRecipeId = rid;
  detailServingsOverride = null;
  renderRecipeDetail();
  openPanel('panel-recipe-detail');
}
function totalTimeLabel(r){
  var parts = [];
  if(r.prepMin) parts.push(r.prepMin+'m prep');
  if(r.cookMin) parts.push(r.cookMin+'m cook');
  return parts.length ? parts.join(' · ') : '—';
}
function renderRecipeDetail(){
  var r = getRecipe(detailRecipeId);
  var host = document.getElementById('rd-scroll');
  if(!r){ host.innerHTML=''; return; }
  var factor = detailServingsOverride ? (detailServingsOverride / (r.servings||1)) : 1;
  var displayServings = detailServingsOverride || r.servings || 1;

  var fgMissing = Fridge.missingIds(r);
  var ingHtml = r.ingredients.length ? r.ingredients.map(function(ing){
    if(ing.type==='heading') return '<div class="ingheading">'+escapeHtml(ing.text)+'</div>';
    var txt = Kitchen.convertLine(factor!==1 ? scaleIngredientText(ing.text, factor) : ing.text, r.units);
    var checked = (rdChecked[ing.id]) ? 'checked' : '';
    return '<div class="ingline '+checked+(fgMissing[ing.id]?' missing':'')+'" data-ingid="'+ing.id+'"><div class="box">'+ic('check')+'</div><div class="txt">'+escapeHtml(txt)+'</div>'+(fgMissing[ing.id]?'<span class="fg-miss">Missing</span>':'')+'</div>';
  }).join('') : '<p style="color:var(--ink-soft);font-size:13.5px;">No ingredients added yet.</p>';

  var stepHtml = r.instructions.length ? r.instructions.map(function(st,idx){
    if(st.type==='heading') return '<div class="ingheading">'+escapeHtml(st.text)+'</div>';
    var n = countStepNumber(r.instructions, idx);
    return '<div class="stepline"><div class="num">'+n+'</div><div class="txt">'+escapeHtml(Kitchen.temps(st.text, r.units))+'</div></div>';
  }).join('') : '<p style="color:var(--ink-soft);font-size:13.5px;">No steps added yet.</p>';

  var tagsHtml = recipeTagNames(r).map(function(n){ return '<span class="tagpill">'+escapeHtml(n)+'</span>'; }).join('');

  var stars = '';
  for(var i=1;i<=5;i++){ stars += '<span data-star="'+i+'">'+(i<=r.cooked.rating ? ic('starFill'):ic('star'))+'</span>'; }

  host.innerHTML =
    '<div class="rd-hero" style="'+(r.image?('background-image:url(\''+r.image+'\')'):'')+'">' +
      (!r.image ? '<div class="ph">'+ic('recipe')+'</div>' : '') +
      '<div class="rd-topbar">' +
        '<button class="iconbtn" id="rd-back">'+ic('chevL')+'</button>' +
        '<div class="grp">' +
          '<button class="iconbtn" id="rd-pin">'+(r.pinned?ic('pinFilled'):ic('pin'))+'</button>' +
          '<button class="iconbtn" id="rd-menu">'+ic('more')+'</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="rd-body">' +
      '<h1 class="rd-title">'+escapeHtml(r.title||'Untitled recipe')+'</h1>' +
      (tagsHtml ? '<div class="rd-tags">'+tagsHtml+'</div>' : '') +
      '<div class="rd-stats">' +
        '<div class="stat"><div class="v">'+displayServings+'</div><div class="l">Servings</div></div>' +
        '<div class="stat"><div class="v">'+(r.prepMin ? fmtMin(r.prepMin) : '\u2013')+'</div><div class="l">Prep</div></div>' +
        '<div class="stat"><div class="v">'+(r.cookMin ? fmtMin(r.cookMin) : '\u2013')+'</div><div class="l">Cook</div></div>' +
      '</div>' +
      '<div class="rd-actions">' +
        '<button class="abtn" id="rd-act-edit">'+ic('edit')+'<span>Edit</span></button>' +
        '<button class="abtn" id="rd-act-cookbook">'+ic('cookbookIco')+'<span>Cookbooks</span></button>' +
        '<button class="abtn" id="rd-act-share">'+ic('share')+'<span>Share</span></button>' +
        '<button class="abtn cook" id="rd-act-cook">'+ic('chefHat')+'<span>Cook</span></button>' +
      '</div>' +
      Photos.stripHtml(r) +
      '<div class="rd-servings"><h2>Ingredients</h2><div class="rd-servings-btns"><button class="btn-text" id="rd-units-btn">'+Kitchen.MODE_NAMES[r.units||'']+'</button><button class="btn-text" id="rd-servings-btn">Servings: '+displayServings+'</button></div></div>' +
      Fridge.summaryHtml(r) + '<div id="rd-ing-list">'+ingHtml+'</div>' +
      '<div class="section-row"><h2>Instructions</h2></div>' +
      '<div>'+stepHtml+'</div>' +
      Nutrition.sectionHtml(r) +
      (r.sourceUrl ? '<div class="section-row"><h2>Source</h2></div><div class="rd-note-box" style="word-break:break-all;">'+escapeHtml(r.sourceUrl)+'</div>' : '') +
      '<div class="section-row"><h2>Notes</h2></div>' +
      '<div class="rd-note-box" id="rd-notes-box">'+(r.notes ? escapeHtml(r.notes) : '<span style="color:var(--ink-soft);">Tap to add a note about this recipe.</span>')+'</div>' +
      '<div class="rd-cooked">' +
        '<div><div class="lab">Mark as cooked</div><div class="stars" id="rd-stars">'+stars+'</div></div>' +
        '<button class="switch '+(r.cooked.isCooked?'on':'')+'" id="rd-cooked-switch"></button>' +
      '</div>' +
    '</div>';

  wireRecipeDetailEvents(r);
}
var rdChecked = {}; // ephemeral ingredient check state, keyed by ingredient id (resets each session, matches "shopping while cooking" use)
function countStepNumber(list, idx){
  var n=0;
  for(var i=0;i<=idx;i++){ if(list[i].type!=='heading') n++; }
  return n;
}
/* a Chinese recipe into English, in place (AI accounts; the menu on a recipe's page). Undo puts the Chinese back. */
function translateRecipe(r){
  if(!navigator.onLine){ toast('Connect to translate'); return; }
  confirmDialog('Translate to English?', 'The title, ingredients, instructions and notes of \u201c'+r.title+'\u201d will be rewritten in English. You can undo it straight after.', 'Translate', function(){
    toast('Translating with ' + AI.label() + '\u2026');
    AI.translate(r).then(function(t){
      var before = { title:r.title, ingredients:r.ingredients, instructions:r.instructions, notes:r.notes };
      r.title = t.title; r.ingredients = t.ingredients; r.instructions = t.instructions; r.notes = t.notes;
      saveState(); renderRecipesTab(); if(detailRecipeId === r.id) renderRecipeDetail();
      toastAction('Translated to English', 'Undo', function(){
        Object.assign(r, before); saveState(); renderRecipesTab(); if(detailRecipeId === r.id) renderRecipeDetail();
      });
    }).catch(function(e){ toast(e.message || 'Couldn\u2019t translate. Try again.'); });
  });
}
function wireRecipeDetailEvents(r){
  Photos.wireStrip(r);
  document.getElementById('rd-back').onclick = function(){ goBack(); };
  document.getElementById('rd-pin').onclick = function(){ r.pinned=!r.pinned; saveState(); renderRecipeDetail(); toast(r.pinned?'Pinned to top':'Unpinned'); };
  document.getElementById('rd-menu').onclick = function(e){
    openContextMenu(e.currentTarget, [
      {label:'Duplicate recipe', icon:'copy', onClick:function(){ duplicateRecipe(r.id); }},
      {label:'Export as text', icon:'download', onClick:function(){ exportRecipeText(r); }},
      {label:'Print recipe', icon:'print', onClick:function(){ printRecipe(r); }}
    ].concat(AI.ready() && AI.langOf(r) === 'zh' ? [{label:'Translate to English', icon:'sparkle', onClick:function(){ translateRecipe(r); }}] : []).concat([
      {sep:true},
      {label:'Delete recipe', icon:'trash', danger:true, onClick:function(){
        confirmDialog('Delete this recipe?', '"'+r.title+'" will be permanently deleted.', 'Delete', function(){
          forgetRecipe(r.id);
          saveState();
          goBack();
          renderRecipesTab();
          toast('Recipe deleted'); Fx.play('delete');
        });
      }}
    ]));
  };
  document.getElementById('rd-act-edit').onclick = function(){ openRecipeEdit(r.id); };
  document.getElementById('rd-act-cookbook').onclick = function(){ openAddToCookbook(r.id); };
  document.getElementById('rd-act-share').onclick = function(e){
    openContextMenu(e.currentTarget, [
      {label:'Send to a friend', icon:'send', onClick:function(){ Friends.sendFrom(r); }},
      {label:'Share as text', icon:'share', onClick:function(){ shareRecipe(r); }}
    ]);
  };
  document.getElementById('rd-act-cook').onclick = function(){ Cook.start(r.id, detailServingsOverride ? detailServingsOverride / (r.servings||1) : 1); };
  document.getElementById('rd-servings-btn').onclick = function(){ openServingsModal(r); };
  document.getElementById('rd-units-btn').onclick = function(e){      // per recipe: as written, metric or US
    openContextMenu(e.currentTarget, ['', 'metric', 'us'].map(function(m){
      return { label: Kitchen.MODE_NAMES[m] + ((r.units||'') === m ? ' \u2713' : ''), icon: 'sliders', onClick: function(){ r.units = m || undefined; if(!m) delete r.units; saveState(); renderRecipeDetail(); } };
    }));
  };
  document.getElementById('rd-notes-box').onclick = function(){
    promptNotesEdit(r);
  };
  document.getElementById('rd-cooked-switch').onclick = function(){
    r.cooked.isCooked = !r.cooked.isCooked;
    if(!r.cooked.isCooked){ r.cooked.rating=0; } else stampCooked(r);
    saveState(); renderRecipeDetail();
  };
  document.getElementById('rd-stars').querySelectorAll('[data-star]').forEach(function(s){
    s.onclick = function(){
      var v = +s.getAttribute('data-star');
      r.cooked.rating = (r.cooked.rating===v) ? 0 : v;
      if(r.cooked.rating>0 && !r.cooked.isCooked) stampCooked(r);
      r.cooked.isCooked = r.cooked.rating>0 || r.cooked.isCooked;
      saveState(); renderRecipeDetail();
    };
  });
  Fridge.wireSummary(r);
  var ingList = document.getElementById('rd-ing-list');
  ingList.querySelectorAll('.ingline').forEach(function(row){
    row.addEventListener('click', function(){
      var id = row.getAttribute('data-ingid');
      rdChecked[id] = !rdChecked[id];
      row.classList.toggle('checked', !!rdChecked[id]);
    });
  });
}
function promptNotesEdit(r){
  document.getElementById('prompt-title').textContent='Recipe notes';
  var input = document.getElementById('prompt-input');
  input.value = r.notes||'';
  openOverlay('modal-prompt');
  setTimeout(function(){input.focus();},220);
  var okBtn=document.getElementById('btn-prompt-ok');
  okBtn.onclick = function(){
    r.notes = input.value.trim(); saveState(); goBack(); okBtn.onclick=null; renderRecipeDetail();
  };
}
function duplicateRecipe(rid){
  var r = getRecipe(rid);
  var copy = JSON.parse(JSON.stringify(r));
  copy.id = uid();
  copy.title = r.title + ' (copy)';
  copy.createdAt = Date.now();
  copy.pinned = false;
  copy.gallery = [];            // the gallery stays with the original
  delete copy.starter;
  copy.ingredients.forEach(function(i){ i.id=uid(); });
  copy.instructions.forEach(function(i){ i.id=uid(); });
  state.recipes.push(copy);
  saveState();
  renderRecipesTab();
  toast('Recipe duplicated');
}
function recipeToText(r){
  var lines = [];
  lines.push(r.title || 'Untitled recipe');
  lines.push('');
  var meta = [];
  if(r.servings) meta.push(r.servings+' servings');
  if(r.prepMin) meta.push('Prep '+fmtMin(r.prepMin));
  if(r.cookMin) meta.push('Cook '+fmtMin(r.cookMin));
  if(meta.length){ lines.push(meta.join(' · ')); lines.push(''); }
  lines.push('INGREDIENTS');
  r.ingredients.forEach(function(i){ lines.push(i.type==='heading' ? '\n'+i.text.toUpperCase() : '- '+i.text); });
  lines.push('');
  lines.push('INSTRUCTIONS');
  var n=0;
  r.instructions.forEach(function(i){
    if(i.type==='heading'){ lines.push('\n'+i.text.toUpperCase()); }
    else { n++; lines.push(n+'. '+i.text); }
  });
  if(Nutrition.has(r.nutrition)){ lines.push(''); lines.push('NUTRITION'); lines.push(Nutrition.line(r.nutrition)); }
  if(r.notes){ lines.push(''); lines.push('NOTES'); lines.push(r.notes); }
  if(r.sourceUrl){ lines.push(''); lines.push('Source: '+r.sourceUrl); }
  return lines.join('\n');
}
function exportRecipeText(r){
  var name = (r.title||'recipe').replace(/[^a-z0-9\-_ ]/gi,'').trim().replace(/\s+/g,'-').toLowerCase() + '.txt';
  Native.saveFile(name, 'text/plain', recipeToText(r));
  toast('Saved to Downloads: ' + name);
}
function shareRecipe(r){
  Native.share(r.title||'Recipe', recipeToText(r)).then(function(res){
    if(res==='copied') toast('Recipe copied to clipboard');
    else if(!res) exportRecipeText(r);
  });
}
function printRecipe(r){
  var html = '<html><head><title>'+escapeHtml(r.title)+'</title><meta charset="utf-8"><style>'+
    'body{font-family:system-ui,sans-serif;max-width:640px;margin:32px auto;padding:0 20px;color:#141A19;}'+
    'h1{font-size:26px;margin-bottom:4px;}.meta{color:#64706C;font-size:13px;margin-bottom:20px;}'+
    'h2{font-size:16px;border-bottom:1px solid #ddd;padding-bottom:4px;margin-top:26px;}'+
    'li,p{font-size:14px;line-height:1.6;} ul{padding-left:20px;} ol{padding-left:20px;}'+
    '</style></head><body>' +
    '<h1>'+escapeHtml(r.title)+'</h1>' +
    '<div class="meta">'+escapeHtml([r.servings?r.servings+' servings':'', r.prepMin?'Prep '+fmtMin(r.prepMin):'', r.cookMin?'Cook '+fmtMin(r.cookMin):''].filter(Boolean).join(' · '))+'</div>' +
    '<h2>Ingredients</h2><ul>' + r.ingredients.map(function(i){ return i.type==='heading' ? '</ul><h2>'+escapeHtml(i.text)+'</h2><ul>' : '<li>'+escapeHtml(i.text)+'</li>'; }).join('') + '</ul>' +
    '<h2>Instructions</h2><ol>' + r.instructions.map(function(i){ return i.type==='heading' ? '</ol><h2>'+escapeHtml(i.text)+'</h2><ol>' : '<li>'+escapeHtml(i.text)+'</li>'; }).join('') + '</ol>' +
    (Nutrition.has(r.nutrition) ? '<h2>Nutrition</h2><p>'+escapeHtml(Nutrition.line(r.nutrition))+'</p>' : '') +
    (r.notes ? '<h2>Notes</h2><p>'+escapeHtml(r.notes)+'</p>' : '') +
    '</body></html>';
  if(!Native.print(r.title||'Recipe', html)) toast('Allow pop-ups to print');
}

/* servings scale dialog */
var servingsTempRecipe = null, servingsTempVal = 4;
function openServingsModal(r){
  servingsTempRecipe = r;
  servingsTempVal = detailServingsOverride || r.servings || 1;
  document.getElementById('servings-num').textContent = servingsTempVal;
  openOverlay('modal-servings');
}
document.getElementById('servings-minus').addEventListener('click', function(){
  servingsTempVal = Math.max(1, servingsTempVal-1);
  document.getElementById('servings-num').textContent = servingsTempVal;
});
document.getElementById('servings-plus').addEventListener('click', function(){
  servingsTempVal = Math.min(99, servingsTempVal+1);
  document.getElementById('servings-num').textContent = servingsTempVal;
});
document.getElementById('btn-servings-apply').addEventListener('click', function(){
  detailServingsOverride = servingsTempVal;
  goBack();
  renderRecipeDetail();
});

/* ---------- RECIPE EDIT PANEL ---------- */
var editRecipeId = null;
var editDraft = null; // working copy; committed to state only on Save
var editIsNew = false;

function openRecipeEdit(rid, opts){
  opts = opts||{};
  editRecipeId = rid;
  editIsNew = !!opts.isNew;
  var r = getRecipe(rid);
  editDraft = JSON.parse(JSON.stringify(r));
  editArrange = {ing:false, step:false};
  document.getElementById('edit-panel-title').textContent = editIsNew ? 'New recipe' : 'Edit recipe';
  renderRecipeEdit();
  openPanel('panel-recipe-edit', function(){
    // if user backs out of a brand-new unsaved recipe entirely, discard it
    if(editIsNew){
      state.recipes = state.recipes.filter(function(x){ return x.id!==editRecipeId; });
      pruneDraftTags();
      saveState();
    }
  });
}
/* One line per ingredient or step: text that wraps, nothing else. "Arrange" switches a list to drag handles + delete. */
var editArrange = {ing:false, step:false};
function arrangeBtnHtml(group, arr){
  if(arr.length < 2 && !editArrange[group]) return '';
  return '<button class="link" data-arrange="'+group+'">' + (editArrange[group] ? 'Done' : ic('grip') + ' Arrange') + '</button>';
}
function editListRowHtml(item, idx, group, arr){
  var isHeading = item.type==='heading', arranging = editArrange[group];
  var num = 0; for(var k=0;k<=idx;k++) if(arr[k].type!=='heading') num++;
  var mark = isHeading ? '' : '<span class="edmark">' + (group==='step' ? num : '•') + '</span>';
  return '<div class="edrow '+(isHeading?'heading':'')+'" data-group="'+group+'" data-idx="'+idx+'">' +
      (arranging ? '<span class="edgrip" aria-label="Drag to move">'+ic('grip')+'</span>' : mark) +
      (arranging
        ? '<div class="edtext">' + (escapeHtml(item.text) || '<i>Empty</i>') + '</div>' +
          '<button class="rm" data-act="remove" data-idx="'+idx+'" aria-label="Delete">'+ic('trash')+'</button>'
        : '<textarea rows="1" data-field="text" data-idx="'+idx+'" placeholder="'+(isHeading?'Section title':(group==='step'?'Describe this step':'e.g. 2 cups flour'))+'">'+escapeHtml(item.text)+'</textarea>') +
    '</div>';
}
function renderRecipeEdit(){
  var d = editDraft;
  var host = document.getElementById('edit-panel-content');
  host.innerHTML =
    '<div class="hero-upload" id="edit-hero">' +
      (d.image ? '<img decoding="async" src="'+d.image+'" alt="">' : '<div class="ph">'+ic('camera')+'<span>Add a photo</span></div>') +
      (d.image ? '<div class="badge">'+ic('edit')+'Change</div>' : '') +
    '</div>' +
    '<div class="field"><label>Title</label><input type="text" id="edit-title" placeholder="Recipe title" value="'+escapeHtml(d.title)+'"></div>' +
    '<div class="field-row">' +
      '<div class="field"><label>Servings</label><input type="number" id="edit-servings" min="1" max="99" value="'+d.servings+'"></div>' +
      '<div class="field"><label>Prep time</label><input type="text" readonly id="edit-prep" value="'+fmtMin(d.prepMin)+'"></div>' +
      '<div class="field"><label>Cook time</label><input type="text" readonly id="edit-cook" value="'+fmtMin(d.cookMin)+'"></div>' +
    '</div>' +
    '<div class="field"><label>Source (optional)</label><input type="url" id="edit-source" placeholder="Paste a link this came from" value="'+escapeHtml(d.sourceUrl||'')+'"></div>' +
    '<div class="field"><label>Tags</label><div class="chiprow hide-scrollbar" id="edit-tags-row" style="margin-bottom:0;"></div></div>' +

    '<div class="section-row" style="margin-top:26px;"><h2>Ingredients</h2>' + arrangeBtnHtml('ing', d.ingredients) + '</div>' +
    '<div id="edit-ing-rows" class="edlist' + (editArrange.ing ? ' arranging' : '') + '">' + d.ingredients.map(function(it,i){ return editListRowHtml(it,i,'ing',d.ingredients); }).join('') + '</div>' +
    (editArrange.ing ? '<p class="edhint">Hold a row, then drag it to move it. Tap Done when finished.</p>' : '') +
    '<div class="addrow-actions"' + (editArrange.ing ? ' hidden' : '') + '>' +
      '<button data-add="ing-item">'+ic('plus')+'Add ingredient</button>' +
      '<button data-add="ing-heading">'+ic('plus')+'Add section</button>' +
    '</div>' +

    '<div class="section-row"><h2>Instructions</h2>' + arrangeBtnHtml('step', d.instructions) + '</div>' +
    '<div id="edit-step-rows" class="edlist' + (editArrange.step ? ' arranging' : '') + '">' + d.instructions.map(function(it,i){ return editListRowHtml(it,i,'step',d.instructions); }).join('') + '</div>' +
    (editArrange.step ? '<p class="edhint">Hold a row, then drag it to move it. Tap Done when finished.</p>' : '') +
    '<div class="addrow-actions"' + (editArrange.step ? ' hidden' : '') + '>' +
      '<button data-add="step-item">'+ic('plus')+'Add step</button>' +
      '<button data-add="step-heading">'+ic('plus')+'Add section</button>' +
    '</div>' +

    '<div class="section-row"><h2>Nutrition <span style="font-weight:400;color:var(--ink-soft);font-size:12px;">(optional, per serving)</span></h2></div>' +
    '<div id="edit-nutrition">' + Nutrition.editHtml(d.nutrition) + '</div>' +

    '<div class="section-row"><h2>Notes</h2></div>' +
    '<div class="field"><textarea id="edit-notes" rows="4" placeholder="Anything worth remembering next time">'+escapeHtml(d.notes||'')+'</textarea></div>' +

    (!editIsNew ? '<button class="btn btn-danger" id="edit-delete" style="margin-top:8px;">Delete recipe</button>' : '');

  renderEditTagsRow();
  wireEditPanelEvents();
}
function fmtMin(min){
  min = min||0;
  var h = Math.floor(min/60), m = min%60;
  if(!h) return m+' min';
  return m ? h+'h '+m+'m' : h+'h';   // no trailing space (1.6.14)
}
function renderEditTagsRow(){
  var row = document.getElementById('edit-tags-row');
  var chips = editDraft.tags.map(getTag).filter(Boolean).map(function(t){
    return '<span class="chip active" data-tagid="'+t.id+'">'+escapeHtml(t.name)+' '+ic('x')+'</span>';
  }).join('');
  row.innerHTML = chips + '<button class="chip add" id="edit-tags-add">'+ic('plus')+'Add tag</button>';
  row.querySelectorAll('[data-tagid]').forEach(function(chip){
    chip.addEventListener('click', function(){
      var id = chip.getAttribute('data-tagid');
      editDraft.tags = editDraft.tags.filter(function(x){ return x!==id; });
      renderEditTagsRow();
    });
  });
  document.getElementById('edit-tags-add').addEventListener('click', function(){ openSelectTagsForEdit(); });
}
function wireEditPanelEvents(){
  var host = document.getElementById('edit-panel-content');
  document.getElementById('edit-hero').addEventListener('click', function(){ document.getElementById('file-hero-upload').click(); });
  document.getElementById('edit-title').addEventListener('input', function(e){ editDraft.title = e.target.value; });
  document.getElementById('edit-servings').addEventListener('input', function(e){ editDraft.servings = clamp(parseInt(e.target.value||'1',10)||1,1,99); });
  document.getElementById('edit-source').addEventListener('input', function(e){ editDraft.sourceUrl = e.target.value; });
  document.getElementById('edit-notes').addEventListener('input', function(e){ editDraft.notes = e.target.value; });
  Nutrition.wireEdit(document.getElementById('edit-nutrition'), editDraft);
  document.getElementById('edit-prep').addEventListener('click', function(){ openTimePicker('Prep time', editDraft.prepMin, function(v){ editDraft.prepMin=v; document.getElementById('edit-prep').value=fmtMin(v); }); });
  document.getElementById('edit-cook').addEventListener('click', function(){ openTimePicker('Cook time', editDraft.cookMin, function(v){ editDraft.cookMin=v; document.getElementById('edit-cook').value=fmtMin(v); }); });

  host.querySelectorAll('[data-add]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var kind = btn.getAttribute('data-add');
      if(kind==='ing-item') editDraft.ingredients.push({id:uid(),type:'item',text:''});
      if(kind==='ing-heading') editDraft.ingredients.push({id:uid(),type:'heading',text:''});
      if(kind==='step-item') editDraft.instructions.push({id:uid(),type:'item',text:''});
      if(kind==='step-heading') editDraft.instructions.push({id:uid(),type:'heading',text:''});
      renderRecipeEdit();
      var group = kind.indexOf('ing')===0 ? 'ing':'step';
      var rows = document.querySelectorAll('.edrow[data-group="'+group+'"] textarea');
      if(rows.length) rows[rows.length-1].focus();
    });
  });
  host.querySelectorAll('[data-arrange]').forEach(function(btn){
    btn.addEventListener('click', function(){ var g = btn.getAttribute('data-arrange'); editArrange[g] = !editArrange[g]; renderRecipeEdit(); });
  });
  bindEditRows('ing', editDraft.ingredients, 'edit-ing-rows');
  bindEditRows('step', editDraft.instructions, 'edit-step-rows');

  var delBtn = document.getElementById('edit-delete');
  if(delBtn) delBtn.addEventListener('click', function(){
    confirmDialog('Delete this recipe?', '"'+(editDraft.title||'This recipe')+'" will be permanently deleted.', 'Delete', function(){
      forgetRecipe(editRecipeId);
      saveState();
      editIsNew = false; // already deleted, don't let panel-close discard logic try again
      goBack(); // close edit
      if(document.getElementById('panel-recipe-detail').classList.contains('open')) goBack();
      renderRecipesTab();
      toast('Recipe deleted'); Fx.play('delete');
    });
  });
}
function autoGrow(t){ t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
function bindEditRows(group, arr, hostId){
  var host = document.getElementById(hostId);
  host.querySelectorAll('textarea[data-field="text"]').forEach(function(t){
    autoGrow(t);
    t.addEventListener('input', function(){ arr[+t.getAttribute('data-idx')].text = t.value.replace(/\n+/g, ' '); autoGrow(t); });
    t.addEventListener('keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); t.blur(); } });   // one item per row
  });
  host.querySelectorAll('button[data-act="remove"]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var idx = +btn.getAttribute('data-idx'), item = arr.splice(idx, 1)[0];
      renderRecipeEdit();
      Fx.play('delete'); toastAction((group==='ing' ? (item.type==='heading' ? 'Section' : 'Ingredient') : (item.type==='heading' ? 'Section' : 'Step')) + ' deleted', 'Undo', function(){
        arr.splice(Math.min(idx, arr.length), 0, item); renderRecipeEdit();
      });
    });
  });
  if(editArrange[group]) makeDraggable(host, arr);
}
/* press and hold a row (or drag its handle) to pick it up, move it, let go to drop it */
function makeDraggable(host, arr){
  var scroller = host.closest('.scroll') || document.scrollingElement;
  host.querySelectorAll('.edrow').forEach(function(row){
    var timer = null, dragging = false, startY = 0, lastY = 0, from = 0;
    function begin(){
      dragging = true; from = +row.getAttribute('data-idx');
      row.classList.add('lifted'); Fx.buzz(15);
    }
    function move(y){
      lastY = y;
      row.style.transform = 'translateY(' + (y - startY) + 'px)';
      var rows = [].slice.call(host.querySelectorAll('.edrow')), i = rows.indexOf(row);
      var prev = rows[i-1], next = rows[i+1], r;
      if(next && y > (r = next.getBoundingClientRect()).top + r.height/2){ host.insertBefore(next, row); startY += r.height; row.style.transform = 'translateY(' + (y - startY) + 'px)'; }
      else if(prev && y < (r = prev.getBoundingClientRect()).top + r.height/2){ host.insertBefore(row, prev); startY -= r.height; row.style.transform = 'translateY(' + (y - startY) + 'px)'; }
      var sb = scroller.getBoundingClientRect ? scroller.getBoundingClientRect() : {top:0, bottom:innerHeight};
      if(y < sb.top + 60) scroller.scrollTop -= 12; else if(y > sb.bottom - 60) scroller.scrollTop += 12;
    }
    function end(){
      clearTimeout(timer);
      if(!dragging) return;
      dragging = false;
      var to = [].slice.call(host.querySelectorAll('.edrow')).indexOf(row);
      var item = arr.splice(from, 1)[0]; arr.splice(to, 0, item);
      renderRecipeEdit();
    }
    var grip = row.querySelector('.edgrip');
    row.addEventListener('touchstart', function(e){
      if(e.target.closest('[data-act]')) return;
      startY = lastY = e.touches[0].clientY;
      if(grip && grip.contains(e.target)) begin(); else timer = setTimeout(begin, 280);
    }, {passive:true});
    row.addEventListener('touchmove', function(e){
      var y = e.touches[0].clientY;
      if(!dragging){ if(Math.abs(y - startY) > 8) clearTimeout(timer); return; }   // moved first: it's a scroll
      e.preventDefault(); move(y);
    }, {passive:false});
    row.addEventListener('touchend', end); row.addEventListener('touchcancel', end);
    row.addEventListener('mousedown', function(e){       // mouse: drag straight away
      if(e.target.closest('[data-act]')) return;
      startY = lastY = e.clientY; begin(); e.preventDefault();
      function mm(ev){ move(ev.clientY); }
      function mu(){ document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); end(); }
      document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu);
    });
  });
}
document.getElementById('file-hero-upload').addEventListener('change', function(e){
  var file = e.target.files[0]; if(!file) return;
  fileToDataUrl(file).then(function(raw){ return downscaleImage(raw,1280); }).then(function(dataUrl){
    editDraft.image = dataUrl;
    renderRecipeEdit();
  });
  e.target.value='';
});
document.getElementById('btn-save-recipe').addEventListener('click', function(){
  if(!editDraft.title.trim()){
    toast('Give your recipe a title first');
    document.getElementById('edit-title').focus();
    return;
  }
  editDraft.ingredients = editDraft.ingredients.filter(function(i){ return i.text.trim().length; });
  editDraft.instructions = editDraft.instructions.filter(function(i){ return i.text.trim().length; });
  delete editDraft.starter;   // edited: it is your recipe now
  if(!editIsNew) editDraft.edited = (editDraft.edited||0) + 1;   // saved your own version (the Recipe Remix achievement)
  var idx = state.recipes.findIndex(function(x){ return x.id===editRecipeId; });
  if(idx>-1) state.recipes[idx] = editDraft;
  pruneDraftTags();
  saveState();
  editIsNew = false;
  goBack();
  renderRecipesTab();
  if(detailRecipeId===editRecipeId) renderRecipeDetail();
  toast('Recipe saved'); Fx.play('success');
});

/* time picker (shared: prep / cook) */
var timePickerCb = null;
function openTimePicker(title, currentMin, cb){
  timePickerCb = cb;
  document.getElementById('timepicker-title').textContent = title;
  document.getElementById('timepicker-h').value = Math.floor((currentMin||0)/60);
  document.getElementById('timepicker-m').value = (currentMin||0)%60;
  openOverlay('modal-timepicker');
}
document.getElementById('btn-timepicker-ok').addEventListener('click', function(){
  var h = clamp(parseInt(document.getElementById('timepicker-h').value||'0',10)||0,0,99);
  var m = clamp(parseInt(document.getElementById('timepicker-m').value||'0',10)||0,0,59);
  goBack();
  if(timePickerCb) timePickerCb(h*60+m);
});

/* ---------- ADD TO COOKBOOK(S) modal ---------- */
var addToCookbookRecipeId = null;
function openAddToCookbook(rid){
  addToCookbookRecipeId = rid;
  renderAddToCookbookList();
  openOverlay('modal-addtocookbook');
}

/* ---------- descriptions behind an info icon (1.6.7) ----------
   Notes that explain a page live behind an outlined "!" button (drawn like the Mail icon) instead of on the page:
   tapping it opens a small popover with the text. Notes people must see straight away (warnings, what to do next)
   stay on the page. Info.btn(key) draws a button; Info.set(key, text, title) gives it its text; Info.note(panelId,
   text) does both for a panel's header and returns '' (so a render can call it where the note used to be). */
var Info = (function(){
  var texts = {}, pop = null, frame = null;
  var IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.2v6"/><path d="M12 16.6v.01"/></svg>';
  function btn(key, label){ return '<button class="iconbtn info-btn" data-info="'+key+'" aria-label="'+escapeHtml(label||'What is this?')+'">'+IC+'</button>'; }
  function set(key, text, title){ texts[key] = {text:text, title:title||''}; }
  function note(panelId, text, title){
    set(panelId, text, title);
    var side = document.querySelector('#'+panelId+' .panel-header .side.right');
    if(side && !side.querySelector('[data-info="'+panelId+'"]')) side.insertAdjacentHTML('afterbegin', btn(panelId));
    return '';
  }
  function hide(){
    if(!pop) return;
    pop.remove(); pop = null;
    if(frame){ var i = openStack.indexOf(frame); if(i>-1) openStack.splice(i,1); frame = null; }
  }
  function show(b){
    hide();
    var t = texts[b.getAttribute('data-info')]; if(!t) return;
    pop = document.createElement('div'); pop.className = 'info-pop'; pop.setAttribute('role','dialog');
    pop.innerHTML = (t.title ? '<b>'+escapeHtml(t.title)+'</b>' : '') + '<p>'+t.text+'</p><i class="info-arrow"></i>';
    document.body.appendChild(pop);
    var r = b.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, w = Math.min(300, vw - 24);
    pop.style.width = w + 'px';
    var left = Math.max(12, Math.min(vw - 12 - w, r.left + r.width/2 - w + 34)), h = pop.offsetHeight, below = r.bottom + 10 + h < vh - 12;
    pop.style.left = left + 'px'; pop.style.top = (below ? r.bottom + 8 : r.top - 8 - h) + 'px';
    pop.classList.toggle('above', !below);
    pop.querySelector('.info-arrow').style.left = Math.max(14, Math.min(w - 14, r.left + r.width/2 - left)) + 'px';
    pop._for = b;
    frame = {id:'info-pop', hide:function(){ frame = null; hide(); }}; openStack.push(frame);
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-info]');
    if(b){ e.preventDefault(); e.stopPropagation(); if(pop && pop._for === b) hide(); else show(b); return; }
    if(pop && !e.target.closest('.info-pop')) hide();
  }, true);
  document.addEventListener('scroll', function(){ hide(); }, true);
  window.addEventListener('resize', hide);
  return { btn:btn, set:set, note:note, hide:hide, icon:IC, open:function(){ return !!pop; } };
})();
/* why cookbooks, in a sentence or two (the Cookbooks page and the Add to cookbooks sheet) */
var COOKBOOK_WHY = 'Cookbooks are folders for your recipes. Group them your way, like weeknight dinners, baking or food for guests, so the right recipe is quick to find. A recipe can sit in more than one cookbook, and deleting a cookbook never deletes its recipes.';
Info.set('cookbooks', COOKBOOK_WHY, 'Why cookbooks?');
document.querySelectorAll('.info-btn[data-info]').forEach(function(b){ if(!b.innerHTML) b.innerHTML = Info.icon; });
Info.set('discover', 'Discover is for when you\u2019re out of ideas: a short scroll of recommendations, not a search. Newly saved shows the last 5 recipes you saved that have a photo. Fresh picks are recipes picked for you from recipe sites; tap one to look, and save it if you like it.', 'Discover');
function renderAddToCookbookList(){
  var host = document.getElementById('addtocookbook-list');
  var why = '';
  if(!state.cookbooks.length){
    host.innerHTML = why + '<p style="color:var(--ink-soft);font-size:13.5px;text-align:center;padding:20px 0;">No cookbooks yet. Create your first one below.</p>';
    return;
  }
  host.innerHTML = why + state.cookbooks.map(function(c){
    var has = c.recipeIds.indexOf(addToCookbookRecipeId)>-1;
    return '<div class="list-row" data-cbid="'+c.id+'"><div class="ic">'+ic('cookbookIco')+'</div>' +
      '<div class="txt"><div class="t1">'+escapeHtml(c.title)+'</div><div class="t2">'+c.recipeIds.length+' recipe'+(c.recipeIds.length===1?'':'s')+'</div></div>' +
      '<div class="ic" style="background:'+(has?'var(--bamboo)':'var(--mist)')+';color:'+(has?'#fff':'var(--line-strong)')+';">'+ic('check')+'</div></div>';
  }).join('');
  host.querySelectorAll('[data-cbid]').forEach(function(row){
    row.addEventListener('click', function(){
      var c = getCookbook(row.getAttribute('data-cbid'));
      var i = c.recipeIds.indexOf(addToCookbookRecipeId);
      if(i>-1) c.recipeIds.splice(i,1); else c.recipeIds.push(addToCookbookRecipeId);
      saveState();
      renderAddToCookbookList();
      renderRecipesTab();
    });
  });
}
document.getElementById('btn-newcookbook-inline').addEventListener('click', function(){ openNewCookbookModal(true); });

/* ---------- NEW COOKBOOK modal ---------- */
var newCookbookThenAddRecipe = false;
function openNewCookbookModal(thenAdd){
  newCookbookThenAddRecipe = !!thenAdd;
  document.getElementById('newcookbook-title').value='';
  openOverlay('modal-newcookbook');
  setTimeout(function(){ document.getElementById('newcookbook-title').focus(); },220);
}
document.getElementById('btn-create-cookbook').addEventListener('click', function(){
  var title = document.getElementById('newcookbook-title').value.trim();
  if(!title){ toast('Give your cookbook a name'); return; }
  var cb = {id:uid(), title:title, recipeIds: addToCookbookRecipeId && newCookbookThenAddRecipe ? [addToCookbookRecipeId] : []};
  state.cookbooks.push(cb);
  saveState();
  goBack();
  renderRecipesTab();
  if(document.getElementById('modal-addtocookbook').classList.contains('open')) renderAddToCookbookList();
  toast('Cookbook created');
});
document.getElementById('btn-add-cookbook-manage').addEventListener('click', function(){ addToCookbookRecipeId=null; newCookbookThenAddRecipe=false; openNewCookbookModal(false); });

/* ---------- SELECT TAGS modal (from recipe edit) ---------- */
var selectTagsTargetIsEdit = false;
function openSelectTagsForEdit(){
  selectTagsTargetIsEdit = true;
  document.getElementById('tag-search-create').value='';
  renderSelectTagsList('');
  openOverlay('modal-selecttags');
}
function renderSelectTagsList(query){
  var host = document.getElementById('selecttags-list');
  var list = state.tags.filter(function(t){ return !query || t.name.toLowerCase().indexOf(query.toLowerCase())>-1; });
  var html = list.map(function(t){
    var on = editDraft.tags.indexOf(t.id)>-1;
    return '<button class="chip '+(on?'active':'')+'" data-tagid="'+t.id+'">'+escapeHtml(t.name)+'</button>';
  }).join('');
  if(query && !state.tags.some(function(t){ return t.name.toLowerCase()===query.toLowerCase(); })){
    html += '<button class="chip add" id="chip-create-tag">'+ic('plus')+'Create "'+escapeHtml(query)+'"</button>';
  }
  if(!list.length && !query){
    host.innerHTML = '<p style="color:var(--ink-soft);font-size:13.5px;padding:10px 2px;">No tags yet — type a name above to create one, like "weeknight" or "vegetarian".</p>';
  } else {
    host.innerHTML = html;
  }
  host.querySelectorAll('[data-tagid]').forEach(function(chip){
    chip.addEventListener('click', function(){
      var id = chip.getAttribute('data-tagid');
      var i = editDraft.tags.indexOf(id);
      if(i>-1) editDraft.tags.splice(i,1); else editDraft.tags.push(id);
      renderSelectTagsList(document.getElementById('tag-search-create').value.trim());
      renderEditTagsRow();
    });
  });
  var createBtn = document.getElementById('chip-create-tag');
  if(createBtn) createBtn.addEventListener('click', function(){
    var t = {id:uid(), name:query.trim()};
    state.tags.push(t);
    editDraft.tags.push(t.id);
    saveState();
    document.getElementById('tag-search-create').value='';
    renderSelectTagsList('');
    renderEditTagsRow();
  });
}
document.getElementById('tag-search-create').addEventListener('input', debounce(function(e){ renderSelectTagsList(e.target.value.trim()); },120));

/* ---------- MEAL PLAN TAB ---------- */
var mealPlanSelectedDate = todayISO();
var MEAL_TYPES = [['breakfast','Breakfast'],['lunch','Lunch'],['dinner','Dinner'],['snack','Snack']];

function ensureMealDay(iso){
  if(!state.mealPlan[iso]) state.mealPlan[iso] = {breakfast:[],lunch:[],dinner:[],snack:[]};
  return state.mealPlan[iso];
}
function renderMealPlanTab(){
  var wk = startOfWeek(state.weekAnchor, state.prefs.weekStartsMonday);
  var wkEnd = addDays(wk,6);
  document.getElementById('mealplan-range').textContent = fmtDateLong(wk)+' – '+fmtDateLong(wkEnd);
  var strip = document.getElementById('week-strip');
  var html = '';
  for(var i=0;i<7;i++){
    var iso = addDays(wk,i);
    var day = state.mealPlan[iso];
    var has = day && MEAL_TYPES.some(function(mt){ return day[mt[0]] && day[mt[0]].length; });
    var d = new Date(iso+'T00:00:00');
    html += '<div class="daychip '+(iso===todayISO()?'today':'')+' '+(iso===mealPlanSelectedDate?'selected':'')+' '+(has?'has':'')+'" data-iso="'+iso+'">' +
      '<div class="dow">'+fmtDateShort(iso)+'</div><div class="dom">'+d.getDate()+'</div><div class="mark"></div></div>';
  }
  strip.innerHTML = html;
  strip.querySelectorAll('.daychip').forEach(function(chip){
    chip.addEventListener('click', function(){ mealPlanSelectedDate = chip.getAttribute('data-iso'); renderMealPlanTab(); });
  });
  var content = document.getElementById('mealplan-day-content');
  var day = ensureMealDay(mealPlanSelectedDate);
  var d2 = new Date(mealPlanSelectedDate+'T00:00:00');
  var heading = d2.toLocaleDateString(undefined,{weekday:'long', day:'numeric', month:'long'});
  content.innerHTML = '<div class="section-row" style="margin-top:4px;"><h2>'+heading+'</h2></div>' +
    MEAL_TYPES.map(function(mt){
      var items = day[mt[0]].map(getRecipe).filter(Boolean);
      return '<div class="mealblock" data-meal="'+mt[0]+'">' +
        '<div class="mh"><h3>'+mt[1]+'</h3><button data-addmeal="'+mt[0]+'">'+ic('plus')+'</button></div>' +
        (items.length ? items.map(function(r){
          return '<div class="mealcard" data-rid="'+r.id+'">' +
            '<div class="th">'+(r.image?'<img decoding="async" src="'+r.image+'" style="width:100%;height:100%;object-fit:cover;border-radius:10px;">':ic('recipe'))+'</div>' +
            '<div class="t">'+escapeHtml(r.title)+'</div>' +
            '<button class="x" data-rmmeal="'+mt[0]+'" data-rid="'+r.id+'">'+ic('x')+'</button></div>';
        }).join('') : '<div class="mealempty" data-addmeal="'+mt[0]+'">Tap + to add a recipe</div>') +
      '</div>';
    }).join('') +
    (Object.keys(day).some(function(m){return day[m].length;}) ?
      '<button class="btn btn-outline" id="btn-day-to-groceries" style="margin-top:6px;">Add this day\u2019s ingredients to groceries</button>' : '');

  content.querySelectorAll('[data-addmeal]').forEach(function(el){
    el.addEventListener('click', function(){ openAddMealPlanModal(mealPlanSelectedDate, el.getAttribute('data-addmeal')); });
  });
  content.querySelectorAll('.mealcard').forEach(function(card){
    card.addEventListener('click', function(e){
      if(e.target.closest('[data-rmmeal]')) return;
      openRecipeDetail(card.getAttribute('data-rid'));
    });
  });
  content.querySelectorAll('[data-rmmeal]').forEach(function(btn){
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var mt = btn.getAttribute('data-rmmeal'), rid = btn.getAttribute('data-rid');
      day[mt] = day[mt].filter(function(id){ return id!==rid; });
      saveState(); renderMealPlanTab();
    });
  });
  var toGroceriesBtn = document.getElementById('btn-day-to-groceries');
  if(toGroceriesBtn) toGroceriesBtn.addEventListener('click', function(){ sendDayToGroceries(mealPlanSelectedDate); });
}

var mealPlanModalDate = null, mealPlanModalType = null, mealPlanModalPickedId = null;
function openAddMealPlanModal(iso, type){
  mealPlanModalDate = iso;
  mealPlanModalType = type;
  mealPlanModalPickedId = null;
  document.getElementById('mealplan-date-input').value = iso;
  document.querySelectorAll('#mealplan-type-grid button').forEach(function(b){
    b.classList.toggle('btn-primary', b.getAttribute('data-meal')===type);
    b.classList.toggle('btn-outline', b.getAttribute('data-meal')!==type);
  });
  renderMealPlanRecipePicker();
  document.getElementById('btn-mealplan-continue').disabled = true;
  openOverlay('modal-addmealplan');
}
document.getElementById('mealplan-date-input').addEventListener('change', function(e){ mealPlanModalDate = e.target.value; });
document.getElementById('mealplan-type-grid').addEventListener('click', function(e){
  var b = e.target.closest('button[data-meal]'); if(!b) return;
  mealPlanModalType = b.getAttribute('data-meal');
  document.querySelectorAll('#mealplan-type-grid button').forEach(function(x){
    x.classList.toggle('btn-primary', x===b);
    x.classList.toggle('btn-outline', x!==b);
  });
});
function renderMealPlanRecipePicker(){
  var host = document.getElementById('mealplan-recipe-picker');
  if(!state.recipes.length){
    host.innerHTML = '<p style="color:var(--ink-soft);font-size:13.5px;padding:10px 0;">Add a recipe first from the Recipes tab.</p>';
    return;
  }
  host.innerHTML = '<div class="field"><label>Recipe</label></div><div class="grid2">' +
    state.recipes.map(function(r){ return recipeCardHtml(r, {selectMode:true, selected:mealPlanModalPickedId===r.id}); }).join('') + '</div>';
  host.querySelectorAll('[data-role="recipe-card"]').forEach(function(card){
    card.addEventListener('click', function(){
      mealPlanModalPickedId = card.getAttribute('data-rid');
      renderMealPlanRecipePicker();
      document.getElementById('btn-mealplan-continue').disabled = !mealPlanModalPickedId;
    });
  });
}
document.getElementById('btn-mealplan-continue').addEventListener('click', function(){
  if(!mealPlanModalPickedId) return;
  var day = ensureMealDay(mealPlanModalDate);
  if(day[mealPlanModalType].indexOf(mealPlanModalPickedId)===-1) day[mealPlanModalType].push(mealPlanModalPickedId);
  saveState();
  goBack();
  mealPlanSelectedDate = mealPlanModalDate;
  renderMealPlanTab();
  toast('Added to meal plan');
});

function combineIngredientLines(lines){
  // merge exact-duplicate lines and sum simple leading quantities of otherwise-identical text
  var map = {};
  var order = [];
  lines.forEach(function(line){
    var p = parseLeadingQty(line);
    var key = p ? p.rest.trim().toLowerCase() : line.trim().toLowerCase();
    if(!(key in map)){ map[key] = {qty:p?p.qty:null, rest:p?p.rest:line, count:0}; order.push(key); }
    if(p && map[key].qty!==null) map[key].qty += p.qty;
    else map[key].qty = null;
    map[key].count++;
  });
  return order.map(function(key){
    var e = map[key];
    if(e.qty!==null) return formatQty(e.qty)+' '+e.rest;
    return e.count>1 ? e.rest+' (x'+e.count+')' : e.rest;
  });
}
function sendDayToGroceries(iso){
  var day = state.mealPlan[iso]; if(!day) return;
  var lines = [];
  MEAL_TYPES.forEach(function(mt){
    (day[mt[0]]||[]).forEach(function(rid){
      var r = getRecipe(rid); if(!r) return;
      r.ingredients.forEach(function(i){ if(i.type==='item') lines.push(i.text); });
    });
  });
  groceryToast(addGroceryLines(lines), 'Added ingredients to your grocery list');
}
document.getElementById('btn-mealplan-more').addEventListener('click', function(e){
  var wk = startOfWeek(state.weekAnchor, state.prefs.weekStartsMonday), day = mealPlanSelectedDate;
  var fmt = function(iso){ return new Date(iso+'T00:00:00').toLocaleDateString(undefined,{weekday:'short', day:'numeric', month:'short'}); };
  openContextMenu(e.currentTarget, [
    {label:'Copy last week here', icon:'copy', onClick:function(){
      var n = Kitchen.copyLastWeek(wk); saveState(); renderMealPlanTab();
      toast(n ? n + ' meal' + (n===1?'':'s') + ' copied from last week' : 'Nothing planned last week');
    }},
    {label:'Repeat ' + fmt(day) + '\u2026', icon:'calendar', onClick:function(){
      if(!Object.keys(state.mealPlan[day]||{}).some(function(m){ return (state.mealPlan[day][m]||[]).length; })){ toast('Plan something on ' + fmt(day) + ' first'); return; }
      var others = []; for(var i=0;i<7;i++){ var iso = addDays(wk,i); if(iso!==day) others.push(iso); }
      openContextMenu(document.getElementById('btn-mealplan-more'), [{label:'Every other day this week', icon:'calendar', onClick:function(){
        others.forEach(function(iso){ Kitchen.addDayInto(day, iso); }); saveState(); renderMealPlanTab(); toast('Repeated on every day this week');
      }}].concat(others.map(function(iso){ return {label:'On ' + fmt(iso), icon:'calendar', onClick:function(){
        Kitchen.addDayInto(day, iso); saveState(); mealPlanSelectedDate = iso; renderMealPlanTab(); toast('Repeated on ' + fmt(iso));
      }}; })));
    }},
    {sep:true},
    {label:'Clear this week', icon:'trash', danger:true, onClick:function(){
      confirmDialog('Clear this week?', 'Every meal planned from ' + fmt(wk) + ' to ' + fmt(addDays(wk,6)) + ' is removed. Your recipes stay.', 'Clear', function(){
        Kitchen.clearWeek(wk); saveState(); renderMealPlanTab(); toast('Week cleared');
      });
    }}
  ]);
});
document.getElementById('btn-mealplan-groceries').addEventListener('click', function(){
  var wk = startOfWeek(state.weekAnchor, state.prefs.weekStartsMonday);
  var lines = [];
  for(var i=0;i<7;i++){
    var iso = addDays(wk,i);
    var day = state.mealPlan[iso]; if(!day) continue;
    MEAL_TYPES.forEach(function(mt){
      (day[mt[0]]||[]).forEach(function(rid){
        var r = getRecipe(rid); if(!r) return;
        r.ingredients.forEach(function(ing){ if(ing.type==='item') lines.push(ing.text); });
      });
    });
  }
  if(!lines.length){ toast('Add some recipes to this week\u2019s plan first'); return; }
  var res = addGroceryLines(lines);
  switchTab('groceries');
  groceryToast(res, 'Added this week\u2019s ingredients');
});

/* ---------- GROCERIES TAB ---------- */
/* adds to the list, merging duplicates (see Kitchen.addLines); returns {added, merged} */
function addGroceryLines(lines){
  Kitchen.upgrade();
  var res = Kitchen.addLines(lines);
  saveState();
  renderGroceriesTab();
  return res;
}
function groceryToast(res, what){
  toast(what + (res.merged ? ' (' + res.merged + ' merged with items already on the list)' : ''));
}
function renderGroceriesTab(){
  document.getElementById('groceries-count').textContent = state.groceries.length + ' item' + (state.groceries.length===1?'':'s');
  var host = document.getElementById('groceries-content'), fridge = Fridge.view() === 'fridge';
  document.getElementById('btn-groceries-share').hidden = fridge; document.getElementById('btn-groceries-clear').hidden = fridge;
  if(fridge){
    document.getElementById('groceries-count').textContent = Fridge.count() + ' in My fridge';
    Fridge.render(host); return;
  }
  if(!state.groceries.length){
    host.innerHTML = Fridge.tabsHtml() + '<div class="empty-state"><div class="art">'+ic('cart')+'</div><h3>No groceries yet</h3><p>Tap + to add ingredients or a recipe\u2019s missing ones, or send a day\u2019s ingredients here from Meal Plan.</p></div>';
    Fridge.wireTabs(host);
    return;
  }
  Kitchen.upgrade();
  var unchecked = state.groceries.filter(function(g){ return !g.checked; });
  var checked = state.groceries.filter(function(g){ return g.checked; });
  function rowHtml(g){
    return '<div class="grocery-row '+(g.checked?'checked':'')+'" data-gid="'+g.id+'">' +
      '<div class="box">'+ic('check')+'</div>' +
      '<div class="txt">'+escapeHtml(g.text)+'</div>' +
      '<button class="del" data-del="'+g.id+'">'+ic('x')+'</button></div>';
  }
  var html = Fridge.tabsHtml() + '<div class="section-row" style="margin-top:0;"><h2>Needed ('+unchecked.length+')</h2></div>' +
    (unchecked.length ? Kitchen.grouped(unchecked).map(function(sec){                    // by shop section
      return '<div class="gsec">'+escapeHtml(sec[0])+'</div>' + sec[1].map(rowHtml).join('');
    }).join('') : '<p style="color:var(--ink-soft);font-size:13px;padding:6px 2px;">Nothing left to buy.</p>');
  if(checked.length){
    html += '<div class="section-row"><h2>Got it ('+checked.length+')</h2><span class="fg-links"><button class="link" id="btn-checked-fridge">Move to My fridge</button><button class="link" id="btn-clear-checked">Clear</button></span></div>' +
      checked.map(rowHtml).join('');
  }
  host.innerHTML = html;
  Fridge.wireTabs(host);
  if(document.getElementById('btn-checked-fridge')) document.getElementById('btn-checked-fridge').onclick = Fridge.moveChecked;
  host.querySelectorAll('.grocery-row').forEach(function(row){
    row.addEventListener('click', function(e){
      if(e.target.closest('[data-del]')) return;
      var g = state.groceries.find(function(x){return x.id===row.getAttribute('data-gid');});
      g.checked = !g.checked; saveState(); renderGroceriesTab();
    });
  });
  host.querySelectorAll('[data-del]').forEach(function(btn){
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      state.groceries = state.groceries.filter(function(x){return x.id!==btn.getAttribute('data-del');});
      saveState(); renderGroceriesTab();
    });
  });
  var clearBtn = document.getElementById('btn-clear-checked');
  if(clearBtn) clearBtn.addEventListener('click', function(){
    state.groceries = state.groceries.filter(function(g){ return !g.checked; });
    saveState(); renderGroceriesTab();
  });
}
document.getElementById('fab-add-grocery').addEventListener('click', function(){ Fridge.openAdd(); });
document.getElementById('btn-groceries-add').addEventListener('click', function(){ Fridge.submitAdd(); });
document.getElementById('btn-groceries-share').addEventListener('click', function(e){ Kitchen.share(e.currentTarget); });
document.getElementById('btn-groceries-clear').addEventListener('click', function(){
  if(!state.groceries.some(function(g){return g.checked;})){ toast('Nothing checked off yet'); return; }
  confirmDialog('Clear checked items?', 'Items marked as "Got it" will be removed from your list.', 'Clear', function(){
    state.groceries = state.groceries.filter(function(g){ return !g.checked; });
    saveState(); renderGroceriesTab();
  });
});

/* ---------- DISCOVER TAB ---------- */
/* "Fresh picks": four rows of real recipes from free recipe sites (see Cloud.discover). "few": dishes made from
   2 to 5 ingredients, not counting salt, pepper, oil or water. Alcoholic drinks are hidden unless "Show alcoholic
   drinks" is on in Preferences. */
var FRESH_ROWS = [['mains','Fresh picks'],['few','5 ingredients or less'],['sweets','Sweet treats'],['drinks','Drinks']];
function renderFreshPicks(feed){
  var box = document.getElementById('fresh-picks');
  if(!box || !feed.rows) return;
  var shown = {};
  FRESH_ROWS.forEach(function(r){
    shown[r[0]] = (feed.rows[r[0]] || []).filter(function(it){ return !it.alcoholic || state.prefs.showAlcohol; });
  });
  var hours = Math.max(0, Math.round((Date.now() - Date.parse(feed.batch)) / 3600000)), first = true;
  box.innerHTML = FRESH_ROWS.map(function(r){
    var items = shown[r[0]]; if(!items.length) return '';
    var head = '<div class="section-row" style="margin-top:0;"><h2>' + r[1] + '</h2>' +
      (first ? '<span class="fresh-when">' + (hours < 1 ? 'Updated just now' : 'Updated ' + hours + ' h ago') + '</span>' : '') + '</div>';
    first = false;
    return head + '<div class="hscroll hide-scrollbar fresh-row">' + items.map(function(it, i){
      return '<button class="fresh-card" data-fresh="' + r[0] + ':' + i + '">' +
        '<span class="ph"><img decoding="async" loading="lazy" alt="" src="' + escapeHtml(it.image) + '" onerror="this.remove()"></span>' +
        '<span class="body"><span class="t">' + escapeHtml(it.title) + '</span>' +
        '<span class="m">' + (it.minutes ? fmtMin(it.minutes) + ' · ' : '') + escapeHtml(it.site) + '</span>' +
        (it.blurb ? '<span class="b">' + escapeHtml(it.blurb) + '</span>' : '') + '</span></button>';
    }).join('') + '</div>';
  }).join('');
  box.querySelectorAll('[data-fresh]').forEach(function(card){
    card.addEventListener('click', function(){
      var at = card.getAttribute('data-fresh').split(':'), it = shown[at[0]][+at[1]];
      unlessSaved(it.sourceUrl, it.title, function(){ addFreshPick(it); });
    });
  });
}
function addFreshPick(it){
  var rows = function(list){ return (list || []).map(function(t){ t = String(t); var h = /^##\s*/.test(t); return { id: uid(), type: h ? 'heading' : 'item', text: t.replace(/^##\s*/, '') }; }); };
  toast('Getting the recipe…');
  Importer.photo(it.image).then(function(photo){
    var r = blankRecipe();
    r.title = it.title; r.servings = it.servings || r.servings; r.cookMin = it.minutes || null;
    r.ingredients = rows(it.ingredients); r.instructions = rows(it.instructions);
    r.sourceUrl = it.sourceUrl; if(photo) r.image = photo;
    if('nutrition' in it){ r.nutrition = Nutrition.read(it.nutrition, it.sourceUrl) || r.nutrition; r.nutritionChecked = it.sourceUrl; }   // as the site publishes it (older picks: Nutrition.backfill)
    state.recipes.push(r); saveState();
    toast('From ' + it.site + '. Review it, then Save to keep it');
    openRecipeEdit(r.id, {isNew:true});
  });
}
function renderDiscoverTab(){
  var host = document.getElementById('discover-content');
  var recentlyCooked = state.recipes.filter(function(r){return r.cooked.isCooked;}).sort(function(a,b){return b.createdAt-a.createdAt;});
  var html = '';
  // the top box: the 5 recipes you saved most recently that have a photo (whichever cookbook they're in), one per swipe,
  // no arrows. It goes round: past the last comes the first again (and back). Three dots: the middle one is where you
  // are, and with every swipe the row slides on, one dot leaving and a new one coming in, as if it never ends.
  var newest = state.recipes.filter(function(r){ return r.image; }).sort(function(a,b){ return b.createdAt-a.createdAt; }).slice(0,5);
  var slide = function(r, clone){
    return '<button class="disc-slide'+(clone?' clone':'')+'" data-rid="'+r.id+'"'+(clone?' aria-hidden="true" tabindex="-1"':'')+'><img decoding="async" src="'+r.image+'" alt=""><span class="fade"></span>' +
      '<span class="txt"><span class="eyebrow">NEWLY SAVED</span><span class="h">'+escapeHtml(r.title||'Recipe')+'</span></span></button>';
  };
  if(newest.length){
    var loop = newest.length > 1;
    html += '<div class="disc-hero disc-gal"><div class="disc-track hide-scrollbar" id="disc-track">' +
      (loop ? slide(newest[newest.length-1], true) : '') + newest.map(function(r){ return slide(r); }).join('') + (loop ? slide(newest[0], true) : '') + '</div>' +
      (loop ? '<div class="disc-dots" id="disc-dots" aria-hidden="true"><div class="dd-strip">' + '<i></i>'.repeat(5) + '</div></div>' : '') + '</div>';
  } else {
    html += '<div class="disc-hero"><div class="fade"></div><div class="txt"><div class="eyebrow">NEWLY SAVED</div>' +
      '<h2>'+(state.recipes.length ? 'Your newest recipes with a photo show here' : 'Save a recipe and it shows here')+'</h2></div></div>';
  }
  html += '<div id="fresh-picks"></div>';
  if(recentlyCooked.length){
    html += '<div class="section-row" style="margin-top:0;"><h2>Cooked recently</h2></div>' +
      '<div class="hscroll hide-scrollbar">' + recentlyCooked.slice(0,8).map(function(r){ return recipeCardHtml(r); }).join('') + '</div>';
  }
  host.innerHTML = html;
  var track = document.getElementById('disc-track');
  if(track){
    track.querySelectorAll('.disc-slide').forEach(function(b){ b.addEventListener('click', function(){ openRecipeDetail(b.getAttribute('data-rid')); }); });
    if(newest.length > 1) discLoop(track, document.querySelector('#disc-dots .dd-strip'), newest.length);
  }
  Cloud.discover().then(renderFreshPicks);
  host.querySelectorAll('.hscroll [data-role="recipe-card"]').forEach(function(card){
    card.addEventListener('click', function(){ openRecipeDetail(card.getAttribute('data-rid')); });
  });
}

/* Discover's gallery that goes round: slides [last copy, 1..n, first copy]; landing on a copy jumps (unseen) to the
   real slide it copies. The dots are a strip of 5 in a window of 3: on each step the strip slides by one dot, so the
   middle (current) dot is always the one in the middle, one leaves at one side and a new one comes in at the other. */
function discLoop(track, strip, n){
  var w = function(){ return track.clientWidth || 1; }, pos = 1, settle = null, sliding = null;
  track.scrollTo({left: w(), behavior: 'instant'});
  var dots = function(){ strip.querySelectorAll('i').forEach(function(d,k){ d.className = k === 2 ? 'on' : (k === 1 || k === 3 ? 'near' : ''); }); };
  // after a slide the strip snaps back to its start with the lit dot moved back with it: both at once and without any
  // animation (otherwise the light ran back to the old dot and over again)
  var reset = function(){ strip.classList.add('snap'); strip.classList.remove('go'); strip.style.transform = ''; dots(); strip.offsetWidth; strip.classList.remove('snap'); };
  dots();
  function step(d){
    if(sliding){ clearTimeout(sliding); reset(); }
    strip.classList.add('go'); strip.style.transform = 'translateX(' + (-d * 13) + 'px)';
    strip.querySelectorAll('i').forEach(function(x,k){ var j = k - d; x.className = j === 2 ? 'on' : (j === 1 || j === 3 ? 'near' : ''); });
    sliding = setTimeout(function(){ sliding = null; reset(); }, 280);
  }
  function edge(){                                        // on a copy: jump to the slide it copies
    var p = Math.round(track.scrollLeft / w());
    if(p === 0){ pos = n; track.scrollTo({left: n * w(), behavior: 'instant'}); }
    else if(p === n + 1){ pos = 1; track.scrollTo({left: w(), behavior: 'instant'}); }
  }
  track.addEventListener('scroll', function(){
    var p = Math.round(track.scrollLeft / w());
    if(p !== pos){ var d = p > pos ? 1 : -1; pos = p; step(d); }
    clearTimeout(settle); settle = setTimeout(edge, 140);
  }, {passive:true});
  if('onscrollend' in window) track.addEventListener('scrollend', function(){ clearTimeout(settle); edge(); });
}

/* ---------- ACCOUNT PANEL ---------- */
function initials(name){
  name = (name||'').trim();
  if(!name) return '';
  var parts = name.split(/\s+/);
  return (parts[0][0] + (parts[1]?parts[1][0]:'')).toUpperCase();
}
/* someone's initials in their round picture: the span lets app.css centre the letters' own height (.ini) */
function initialsHtml(name){
  var t = initials(name);
  if(!t) return '<span class="ini emoji">' + bbi('🐼') + '</span>';          // no name yet: Bambowl's panda
  return '<span class="ini' + (/[\p{L}\p{N}]/u.test(t) ? '' : ' emoji') + '">' + escapeHtml(t) + '</span>';
}
function renderAllAvatarButtons(){
  ['btn-avatar-recipes','btn-avatar-mealplan','btn-avatar-groceries','btn-avatar-friends','btn-avatar-discover'].forEach(function(id){
    var el = document.getElementById(id); if(!el) return;
    el.innerHTML = state.profile.avatar ? '<img decoding="async" src="'+state.profile.avatar+'" alt="">' : initialsHtml(state.profile.name);
    el.classList.toggle('has-dot', !!(window.Friends && Friends.attention()));   // new messages or friend requests
  });
}
function renderAccountPanel(){
  var host = document.getElementById('account-content');
  var cooked = state.recipes.filter(function(r){return r.cooked.isCooked;}).length;
  host.innerHTML =
    '<div style="display:flex;flex-direction:column;align-items:center;padding:8px 0 20px;">' +
      // your picture in the frame you wear, with its animation, as friends see it (tap to change the picture)
      '<button class="acct-av" id="acct-avatar" aria-label="Change your picture">' + (window.Friends ? Friends.avatarHtml(Friends.mine(), 'big')
        : '<div class="avatar-btn" style="width:84px;height:84px;font-size:28px;">' + (state.profile.avatar ? '<img decoding="async" src="'+state.profile.avatar+'" alt="">' : initialsHtml(state.profile.name)) + '</div>') + '</button>' +
      '<div style="font-size:19px;font-weight:700;">'+escapeHtml(state.profile.name||'Cook')+'</div>' +
      levelChipHtml() +
      '<button class="btn-text" id="acct-me" style="margin-top:8px;">View my profile \u203a</button>' +
    '</div>' +
    '<div class="rd-stats" style="margin-bottom:22px;">' +
      '<div class="stat"><div class="v">'+state.recipes.length+'</div><div class="l">'+(state.recipes.length===1?'Recipe':'Recipes')+'</div></div>' +
      '<div class="stat"><div class="v">'+cooked+'</div><div class="l">Cooked</div></div>' +
      '<div class="stat"><div class="v">'+state.cookbooks.length+'</div><div class="l">'+(state.cookbooks.length===1?'Cookbook':'Cookbooks')+'</div></div>' +
    '</div>' +
    '<div class="section-row" style="margin-top:0;"><h2>Account</h2></div>' +
    rowHtml('acct-google','cloud','Google account', googleSummary()) +
    (Cloud.info().signedIn && window.Events ? rowHtml('acct-code','gift','Redeem a code','Got a code from Bambowl? Type it in') : '') +

    rowHtml('acct-editprofile','user','Edit profile') +
    rowHtml('acct-cookbooks','cookbookIco','Manage cookbooks') +
    rowHtml('acct-tags','tag','Manage tags') +
    '<div class="section-row"><h2>App</h2></div>' +
    rowHtml('acct-preferences','sliders','Preferences') +
    (AI.ready() || AI.owner() ? rowHtml('acct-ai','sparkle','AI tidy-up', AI.ready() ? AI.label() : 'Not set up') : '') +
    rowHtml('acct-links','link','Social sign-ins', Native.isAndroid ? (function(){ var n = Importer.signedInNames(); return n.length ? n.join(', ') : 'Facebook, Instagram, TikTok'; })() : '', Native.isAndroid ? '' : ANDROID_TAG) +
    rowHtml('acct-data','download','Backup & data') +
    rowHtml('acct-help','help','Help & about') +
    (window.Admin && Admin.owner() ? rowHtml('acct-admin','chart','Owner tools','Numbers, gifts, codes and events') : '');
  document.getElementById('acct-avatar').addEventListener('click', function(){ document.getElementById('file-avatar-upload').click(); });
  document.getElementById('acct-level').addEventListener('click', function(){ renderLevelPanel(); openPanel('panel-level'); });
  document.getElementById('acct-google').addEventListener('click', function(){ renderGooglePanel(); openPanel('panel-google'); });
  document.getElementById('acct-me').addEventListener('click', Friends.showMe);
  document.getElementById('acct-editprofile').addEventListener('click', openEditProfile);
  document.getElementById('acct-cookbooks').addEventListener('click', function(){ renderCookbooksManage(); openPanel('panel-cookbooks-manage'); });
  document.getElementById('acct-tags').addEventListener('click', function(){ renderTagsManage(); openPanel('panel-tags'); });
  document.getElementById('acct-preferences').addEventListener('click', function(){ renderPreferences(); openPanel('panel-preferences'); });
  var aiRow = document.getElementById('acct-ai');
  if(aiRow) aiRow.addEventListener('click', function(){ AI.renderPanel(); openPanel('panel-ai', renderAccountPanel); });
  document.getElementById('acct-links').addEventListener('click', function(){ Importer.renderPanel(); openPanel('panel-links'); });
  document.getElementById('acct-data').addEventListener('click', function(){ renderDataPanel(); openPanel('panel-data'); });
  document.getElementById('acct-help').addEventListener('click', function(){ renderHelp(); openPanel('panel-help'); });
  if(document.getElementById('acct-admin')) document.getElementById('acct-admin').addEventListener('click', function(){ Admin.open(); });
  if(document.getElementById('acct-code')) document.getElementById('acct-code').addEventListener('click', function(){ Events.redeem(); });
}
function rowHtml(id, icon, label, sub, subHtml){        // subHtml: markup of ours (a tag), never user text
  return '<div class="list-row" id="'+id+'"><div class="ic">'+ic(icon)+'</div><div class="txt"><div class="t1">'+escapeHtml(label)+'</div>'+(subHtml?'<div class="t2">'+subHtml+'</div>':sub?'<div class="t2">'+escapeHtml(sub)+'</div>':'')+'</div><div class="chev">'+ic('chevR')+'</div></div>';
}
document.getElementById('file-avatar-upload').addEventListener('change', function(e){
  var file = e.target.files[0]; if(!file) return;
  fileToDataUrl(file).then(function(raw){ return downscaleImage(raw,300); }).then(function(dataUrl){
    state.profile.avatar = dataUrl; saveState(); renderAccountPanel(); renderAllAvatarButtons();
    if(document.getElementById('panel-editprofile').classList.contains('open')) openEditProfileAgain();
  });
  e.target.value='';
});

/* ---------- PROFILE LEVEL ---------- */
function levelChipHtml(){
  var lv = Levels.current();
  return '<button class="level-chip" id="acct-level">Level ' + (lv.index+1) + ' \u00b7 ' + escapeHtml(lv.level.name) + ' \u203a</button>';
}
function renderLevelPanel(){
  var lv = Levels.current();
  var showAi = AI.ready();   // tidy-up amounts only for people who have it
  var html = Info.note('panel-level', 'Level up by saving recipes, cooking them, planning your week and making cookbooks. Starter recipes don\u2019t count.', 'Levels');
  if(lv.next) html += '<div class="level-card"><h3>Next: ' + escapeHtml(lv.next.name) + '<small>' + Math.round(lv.progress*100) + '%</small></h3><div class="level-bar"><i style="width:' + Math.round(lv.progress*100) + '%"></i></div></div>';
  html += Levels.all.map(function(l, i){
    var reqs = Object.keys(l.need).map(function(k){
      var have = lv.stats[k] || 0, done = have >= l.need[k];
      return '<span class="' + (done ? 'done' : '') + '">' + (done ? '\u2713 ' : '') + Math.min(have, l.need[k]) + '/' + l.need[k] + ' ' + Levels.labels[k] + '</span>';
    });
    return '<div class="level-card' + (i === lv.index ? ' now' : i > lv.index ? ' locked' : '') + '">' +
      '<h3>' + (i+1) + '. ' + escapeHtml(l.name) + (i === lv.index ? '<small>You\u2019re here</small>' : i < lv.index ? '<small>\u2713</small>' : '') + '</h3>' +
      '<div class="level-req">' + (reqs.length ? reqs.join('<br>') : 'Where everyone starts') + (showAi ? '<br>' + l.ai + ' tidy-ups a day' : '') + '</div></div>';
  }).join('');
  document.getElementById('level-content').innerHTML = html;
}

/* ---------- GOOGLE ACCOUNT (sign-in, sync) ---------- */
function googleSummary(){
  var i = Cloud.info();
  if(i.signingIn) return 'Signing in\u2026';
  if(!i.signedIn) return 'Sign in to back up and sync';
  return i.email + (i.error ? ' \u00b7 sync problem' : ' \u00b7 synced');
}
function timeAgo(t){
  var s = Math.round((Date.now()-t)/1000);
  if(s < 60) return 'just now';
  if(s < 3600) return Math.round(s/60) + ' min ago';
  if(s < 86400) return Math.round(s/3600) + ' h ago';
  return new Date(t).toLocaleDateString();
}
function renderGooglePanel(){
  var i = Cloud.info(), host = document.getElementById('google-content'), html;
  if(i.signingIn){
    html = '<div class="ai-status" style="margin:6px 0;">Signing you in\u2026</div>';
  } else if(!i.signedIn){
    html = '<p class="panel-intro">Sign in with Google to back up your recipes, cookbooks, tags, meal plan and groceries, and keep them in sync on every phone you use Bambowl on.</p>' +
      '<p class="panel-intro">Your Facebook, Instagram and TikTok sign-ins stay on this phone.</p>' +
      '<button class="btn btn-primary" id="g-signin">Sign in with Google</button>';
  } else {
    var line = i.syncing ? 'Syncing\u2026' : i.error ? 'Sync problem: ' + i.error : 'Synced ' + (i.lastSync ? timeAgo(i.lastSync) : 'soon');
    html = '<div class="formrow"><div><div class="lab">' + escapeHtml(i.name || i.email) + '</div><div class="site-state">' + escapeHtml(i.name ? i.email : '') + '</div></div></div>' +
      '<div class="ai-status' + (i.error ? ' bad' : ' good') + '" style="margin:6px 0 16px;">' + escapeHtml(line) + '</div>' +
      '<button class="btn btn-primary" id="g-sync" style="margin-bottom:10px;"' + (i.syncing ? ' disabled' : '') + '>Sync now</button>' +
      '<button class="btn btn-outline" id="g-signout">Sign out</button>' +
      '<div class="section-row"><h2>Delete account</h2></div>' +
      '<p class="fr-note" style="margin:-4px 2px 12px;">Deletes everything Bambowl keeps for this Google account, for good: synced recipes and photos, your profile, friends and chats. Recipes on this phone stay until you erase them in Backup &amp; data.</p>' +
      '<button class="btn btn-danger" id="g-delete">Delete my account</button>';
  }
  host.innerHTML = html;
  var $ = function(id){ return document.getElementById(id); };
  if($('g-signin')) $('g-signin').addEventListener('click', function(){ Cloud.signIn(); });
  // hidden fallback (Studio Standards §12): a long press signs in the older way, through Supabase's own Google page
  if($('g-signin')) $('g-signin').addEventListener('contextmenu', function(e){ e.preventDefault(); Cloud.signInOld(); });
  if($('g-sync')) $('g-sync').addEventListener('click', function(){ Cloud.sync(); });
  if($('g-delete')) $('g-delete').addEventListener('click', function(){
    promptDialog('Type DELETE to delete your account', '', function(v){
      if(v.trim().toUpperCase() !== 'DELETE'){ toast('Not deleted. Type DELETE to confirm.'); return; }
      toast('Deleting your account\u2026');
      Cloud.deleteAccount().then(function(){
        while(goBack()){}
        toast('Your Bambowl account is deleted. Recipes on this phone stay.');
      }, function(e){ toast(e.message); });
    }, { ok: 'Delete', placeholder: 'DELETE' });
  });
  if($('g-signout')) $('g-signout').addEventListener('click', function(){
    confirmDialog('Sign out of Google?', 'Your recipes stay on this phone. Syncing stops until you sign in again.', 'Sign out', function(){ Cloud.signOut(); toast('Signed out'); });
  });
}
var aiAccess = '';   // redraw the AI screen only when what it shows changes, not on every sync (keeps Test results)
Cloud.onChange(function(){
  if(document.getElementById('panel-google').classList.contains('open')) renderGooglePanel();
  if(document.getElementById('panel-account').classList.contains('open')) renderAccountPanel();
  var access = AI.ready() + '|' + AI.owner();
  if(access !== aiAccess && document.getElementById('panel-ai').classList.contains('open')) AI.renderPanel();
  aiAccess = access;
  AI.applyVisibility();
});
/* another phone's changes arrived */
function refreshAfterSync(){
  if(document.getElementById('panel-recipe-detail').classList.contains('open')) renderRecipeDetail();
  renderAllAvatarButtons();
  renderRecipesTab();
  renderMealPlanTab();
  renderGroceriesTab();
  setTimeout(function(){ Nutrition.backfill(); }, 3000);   // recipes that just arrived from another phone
}

/* ---------- EDIT PROFILE ---------- */
/* name, picture and about line: what friends see on your profile (they are published when saved) */
function openEditProfile(){
  var about = state.profile.about || '';
  document.getElementById('editprofile-content').innerHTML =
    '<div class="ep-photo">' +
      '<div class="avatar-btn" id="ep-avatar" style="width:92px;height:92px;font-size:30px;">' +
      (state.profile.avatar ? '<img decoding="async" src="'+state.profile.avatar+'" alt="">' : initialsHtml(state.profile.name)) + '</div>' +
      '<div class="ep-photo-btns"><button class="btn btn-sm btn-outline" id="ep-photo">'+(state.profile.avatar?'Change photo':'Add photo')+'</button>' +
      (state.profile.avatar ? '<button class="btn btn-sm btn-outline" id="ep-photo-remove">Remove</button>' : '') + '</div></div>' +
    '<div class="field"><label>Your name</label><input type="text" id="ep-name" maxlength="60" value="'+escapeHtml(state.profile.name||'')+'" placeholder="e.g. Jon"></div>' +
    '<div class="field"><label>About me</label><textarea id="ep-about" maxlength="150" rows="3" placeholder="e.g. Weekend baker, loves anything with pandan">'+escapeHtml(about)+'</textarea>' +
      '<div class="ep-count" id="ep-about-count">'+about.length+' / 150</div></div>' +
    '<p class="fr-note" style="margin-top:0;">Friends see your picture, name and about line.</p>';
  var pick = function(){ document.getElementById('file-avatar-upload').click(); };
  document.getElementById('ep-avatar').addEventListener('click', pick);
  document.getElementById('ep-photo').addEventListener('click', pick);
  var rm = document.getElementById('ep-photo-remove');
  if(rm) rm.addEventListener('click', function(){ state.profile.avatar = null; saveState(); renderAllAvatarButtons(); openEditProfileAgain(); });
  document.getElementById('ep-about').addEventListener('input', function(e){ document.getElementById('ep-about-count').textContent = e.target.value.length + ' / 150'; });
  if(!document.getElementById('panel-editprofile').classList.contains('open')) openPanel('panel-editprofile', keepProfileEdits);
}
/* redraws the editor (new photo) without losing what was typed */
function openEditProfileAgain(){
  var n = document.getElementById('ep-name').value, a = document.getElementById('ep-about').value;
  openEditProfile();
  document.getElementById('ep-name').value = n; document.getElementById('ep-about').value = a;
  document.getElementById('ep-about-count').textContent = a.length + ' / 150';
}
/* leaving Edit profile, by Save or by going back, keeps what was typed */
function keepProfileEdits(){
  var name = document.getElementById('ep-name').value.trim();
  var about = document.getElementById('ep-about').value.replace(/\s+/g, ' ').trim().slice(0, 150);
  if(name === (state.profile.name||'') && about === (state.profile.about||'')) return;
  state.profile.name = name; state.profile.about = about;
  saveState();
  renderAccountPanel(); renderAllAvatarButtons();
  Friends.redraw(); Friends.publish();
  toast('Profile updated');
}
document.getElementById('btn-save-profile').addEventListener('click', function(){ goBack(); });
document.getElementById('btn-me-edit').addEventListener('click', openEditProfile);

/* ---------- THEME ---------- */
function applyTheme(){
  var t = state.prefs.theme || 'system';
  var dark = t==='dark' || (t==='system' && Native.systemDark());
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  var bg = dark ? '#0F1312' : '#F5F7F6';
  document.querySelector('meta[name=theme-color]').setAttribute('content', bg);
  Native.setBars(dark, bg);
}
if(window.matchMedia){
  var _mq = window.matchMedia('(prefers-color-scheme: dark)');
  var _onMq = function(){ if(state.prefs.theme==='system') applyTheme(); };
  if(_mq.addEventListener) _mq.addEventListener('change', _onMq); else if(_mq.addListener) _mq.addListener(_onMq);
}

/* ---------- PREFERENCES ---------- */
function renderPreferences(){
  var host = document.getElementById('preferences-content');
  host.innerHTML =
    '<div class="section-row" style="margin-top:0;"><h2>Appearance</h2></div>' +
    '<div class="formrow"><div class="lab">Theme</div><div class="theme-pick">' +
      [['system','System'],['light','Light'],['dark','Dark']].map(function(o){
        return '<button class="btn btn-sm '+((state.prefs.theme||'system')===o[0]?'btn-primary':'btn-outline')+'" data-theme-opt="'+o[0]+'">'+o[1]+'</button>';
      }).join('') +
    '</div></div>' +
    '<div class="section-row"><h2>Meal plan</h2></div>' +
    '<div class="formrow"><div class="lab">Week starts on</div><div style="display:flex;gap:8px;">' +
      '<button class="btn btn-sm '+(state.prefs.weekStartsMonday?'btn-primary':'btn-outline')+'" id="pref-monday">Monday</button>' +
      '<button class="btn btn-sm '+(!state.prefs.weekStartsMonday?'btn-primary':'btn-outline')+'" id="pref-sunday">Sunday</button>' +
    '</div></div>' +
    (Native.voice.canSpeak() ? '<div class="section-row"><h2>Cooking</h2></div>' +
      '<div class="formrow" id="pref-voice"><div class="lab">Cooking voice<div class="sub" id="pref-voice-sub">' + escapeHtml(voiceSummary()) + '</div></div><span class="chev">' + ic('chevR') + '</span></div>' : '') +
    '<div class="section-row"><h2>Chats</h2></div>' +
    '<div class="formrow"><div class="lab">Show others’ chat styles<div class="sub">Friends’ bubble colours and decorations. Off: everyone else’s messages look plain.</div></div><button class="switch '+(!state.prefs.plainBubbles?'on':'')+'" id="pref-bubbles"></button></div>' +
    '<div class="section-row"><h2>Safety</h2></div>' +
    '<div class="formrow"><div class="lab">Confirm before deleting</div><button class="switch '+(state.prefs.confirmDelete?'on':'')+'" id="pref-confirmdelete"></button></div>' +
    '<div class="formrow"><div class="lab">Sounds<div class="sub">Soft sounds for claims, messages and cooking steps. Timers still ring.</div></div><button class="switch '+(Fx.prefs().sound?'on':'')+'" id="pref-sound" aria-label="Sounds"></button></div>' +
    (navigator.vibrate ? '<div class="formrow"><div class="lab">Vibration<div class="sub">A short buzz for claims, unlocks and timers.</div></div><button class="switch '+(Fx.prefs().vibrate?'on':'')+'" id="pref-vibrate" aria-label="Vibration"></button></div>' : '') +
    '<div class="section-row"><h2>Parent filter</h2></div>' +
    '<div class="formrow"><div class="lab">Show alcoholic drinks<div class="sub">In Discover › Drinks. Off: only drinks without alcohol.</div></div><button class="switch '+(state.prefs.showAlcohol?'on':'')+'" id="pref-alcohol"></button></div>' +
    '<div class="formrow"><div class="lab">PIN for this setting<div class="sub">'+(state.prefs.alcoholPin?'On: the PIN is needed to change the filter.':'Optional: stops others changing the filter.')+'</div></div>' +
      (state.prefs.alcoholPin ? '<button class="btn btn-sm btn-outline" style="white-space:nowrap;flex-shrink:0;" id="pref-pin-off">Remove PIN</button>' : '<button class="btn btn-sm btn-outline" style="white-space:nowrap;flex-shrink:0;" id="pref-pin-on">Set PIN</button>') + '</div>';
  if(document.getElementById('pref-voice')) document.getElementById('pref-voice').addEventListener('click', function(){ renderVoicePanel(); openPanel('panel-voice', renderPreferences); });
  host.querySelectorAll('[data-theme-opt]').forEach(function(b){
    b.addEventListener('click', function(){ state.prefs.theme = b.getAttribute('data-theme-opt'); saveState(); applyTheme(); renderPreferences(); });
  });
  document.getElementById('pref-sound').addEventListener('click', function(e){ var on = !Fx.prefs().sound; Fx.prefs({ sound: on }); e.currentTarget.classList.toggle('on', on); if(on) setTimeout(function(){ Fx.play('success'); }, 120); });
  if(document.getElementById('pref-vibrate')) document.getElementById('pref-vibrate').addEventListener('click', function(e){ var on = !Fx.prefs().vibrate; Fx.prefs({ vibrate: on }); e.currentTarget.classList.toggle('on', on); if(on) Fx.buzz(20); });
  document.getElementById('pref-monday').addEventListener('click', function(){ state.prefs.weekStartsMonday=true; saveState(); renderPreferences(); renderMealPlanTab(); });
  document.getElementById('pref-sunday').addEventListener('click', function(){ state.prefs.weekStartsMonday=false; saveState(); renderPreferences(); renderMealPlanTab(); });
  document.getElementById('pref-bubbles').addEventListener('click', function(e){
    state.prefs.plainBubbles = !state.prefs.plainBubbles; saveState();
    e.currentTarget.classList.toggle('on', !state.prefs.plainBubbles);
  });
  document.getElementById('pref-confirmdelete').addEventListener('click', function(e){
    state.prefs.confirmDelete = !state.prefs.confirmDelete; saveState();
    e.currentTarget.classList.toggle('on', state.prefs.confirmDelete);
  });
  document.getElementById('pref-alcohol').addEventListener('click', function(){
    withParentPin(function(){ state.prefs.showAlcohol = !state.prefs.showAlcohol; saveState(); renderPreferences(); });
  });
  var pinOn = document.getElementById('pref-pin-on'), pinOff = document.getElementById('pref-pin-off');
  if(pinOn) pinOn.addEventListener('click', function(){
    promptDialog('Choose a PIN', '', function(v){
      if(!/^\d{4,8}$/.test(v)){ toast('Use 4 to 8 digits'); return; }
      promptDialog('Type the PIN again', '', function(again){
        if(again !== v){ toast('The PINs didn’t match'); return; }
        pinHash(v).then(function(h){ state.prefs.alcoholPin = h; saveState(); renderPreferences(); toast('PIN set'); });
      }, {pin:true});
    }, {pin:true});
  });
  if(pinOff) pinOff.addEventListener('click', function(){
    withParentPin(function(){ state.prefs.alcoholPin = ''; saveState(); renderPreferences(); toast('PIN removed'); });
  });
}
/* ---------- Cooking voice (Preferences › Cooking voice): hands-free listening and the reading voice ----------
   Voices are the phone's own offline English voices; the choice, speed and "further away" switch stay on this phone. */
var VOICE_SAMPLE = 'Step 1. Combine the cabbage, ginger and garlic in a bowl, and mix well.';
/* Google's voices don't say male or female. Their codes do, with Google's own numbering (as in Chrome OS and the
   Readium Speech voice list): en-us-x-iob is "Female 2 (US)". */
var GOOGLE_VOICES = {
  tpc:'Female 1', iob:'Female 2', iog:'Female 3', tpf:'Female 4', sfg:'Female 5', iom:'Male 1', iol:'Male 2', tpd:'Male 3',
  gba:'Female 1', gbc:'Female 2', gbg:'Female 3', rjs:'Male 1', gbb:'Male 2', gbd:'Male 3',
  aua:'Female 1', auc:'Female 2', aub:'Male 1', aud:'Male 2',
  ena:'Female 1', enc:'Female 2', end:'Male 1', ene:'Male 2' };
var ACCENTS = [[/united states|\bus\b/i, 'American English'], [/united kingdom|\bgb\b|\buk\b/i, 'British English'],
  [/australia/i, 'Australian English'], [/india/i, 'Indian English']];
var voiceFilter = 'all';

/* a voice from the phone -> {accent, label, gender, order} for showing it */
function describeVoice(v){
  var accent = 'English', order = 9;
  ACCENTS.forEach(function(a, i){ if(order === 9 && a[0].test(v.locale + ' ' + v.name)){ accent = a[1]; order = i; } });
  if(order === 9){ var m = /\(([^)]+)\)/.exec(v.locale); if(m) accent = 'English (' + m[1] + ')'; }
  var code = (/-x-([a-z]{3})/.exec(v.name) || [])[1], label = code && GOOGLE_VOICES[code];
  var gender = label ? label.split(' ')[0].toLowerCase() : /#?female/i.test(v.name) || v.gender === 'female' ? 'female' : /#?male/i.test(v.name) || v.gender === 'male' ? 'male' : '';
  var engine = /google/i.test(v.engine + v.engineName) ? '' : (v.engineName || '').replace(/\s*text-to-speech.*$/i, '');
  return { accent: accent, accentOrder: order, label: label || (gender ? gender.charAt(0).toUpperCase() + gender.slice(1) : 'Voice'), gender: gender, numbered: !!label, engine: engine };
}
function voiceSummary(){
  var v = Native.voice.settings();
  var speed = v.rate < 1 ? 'Slower' : v.rate > 1 ? 'Faster' : 'Normal speed';
  return (v.label || 'Phone’s choice') + ' · ' + speed + (v.online ? ' · Hears from further away' : '');
}
function renderVoicePanel(){
  var host = document.getElementById('voice-content'), cur = Native.voice.settings();
  host.innerHTML =
    '<p class="panel-intro">In cooking mode, tap the microphone to cook hands-free. Bambowl reads each step aloud; say “next”, “back”, “repeat”, “ingredients”, “start timer”, “stop timer” or “stop listening”.</p>' +
    (Native.voice.available() ? '<div class="section-row" style="margin-top:0;"><h2>Listening</h2></div>' +
      '<div class="formrow"><div class="lab">Hear me from further away<div class="sub">Uses Google’s online speech recognition while hands-free is on, which hears better across a kitchen. Your voice is then sent to Google to be turned into text. Off: it stays on the phone where the phone can do that.</div></div><button class="switch ' + (cur.online ? 'on' : '') + '" id="voice-online"></button></div>' : '') +
    '<div class="section-row"><h2>Reading voice</h2></div>' +
    '<div class="formrow"><div class="lab">Speed</div><div style="display:flex;gap:8px;">' +
      [[0.85,'Slower'],[1,'Normal'],[1.2,'Faster']].map(function(o){
        return '<button class="btn btn-sm ' + (cur.rate === o[0] ? 'btn-primary' : 'btn-outline') + '" data-rate="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div></div>' +
    '<div class="voice-filter">' + [['all','All'],['female','Female'],['male','Male']].map(function(f){
      return '<button class="chip' + (voiceFilter === f[0] ? ' active' : '') + '" data-vf="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div>' +
    '<div class="voice-list" id="voice-list"><div class="ai-status">Finding the voices on this phone…</div></div>';
  host.querySelectorAll('[data-rate]').forEach(function(b){
    b.onclick = function(){ Native.voice.settings({rate: +b.getAttribute('data-rate')}); renderVoicePanel(); Native.voice.speak(VOICE_SAMPLE); };
  });
  host.querySelectorAll('[data-vf]').forEach(function(b){ b.onclick = function(){ voiceFilter = b.getAttribute('data-vf'); renderVoicePanel(); }; });
  var online = document.getElementById('voice-online');
  if(online) online.onclick = function(){
    var on = !Native.voice.settings().online; Native.voice.settings({online: on}); online.classList.toggle('on', on);
    if(HandsFree.isOn()){ HandsFree.toggle(); HandsFree.toggle(); }      // restart listening the new way
  };
  Native.voice.voices().then(function(list){
    var box = document.getElementById('voice-list'); if(!box) return;
    var seen = {}, count = {}, rows = [];
    list.forEach(function(v){
      var d = describeVoice(v); d.voice = v;
      if(!d.engine && !/-x-[a-z]{3}/.test(v.name)) return;        // Google's unnamed shortcuts to its default voice ("Phone's choice")
      if(voiceFilter !== 'all' && d.gender !== voiceFilter) return;
      var key = d.accent + d.label + d.engine;
      if(d.numbered){ if(seen[key]) return; seen[key] = 1; }                 // the same Google voice listed twice
      else { count[key] = (count[key] || 0) + 1; d.label += ' ' + count[key]; }
      rows.push(d);
    });
    var g = function(d){ return d.gender === 'female' ? 0 : d.gender === 'male' ? 1 : 2; };
    rows.sort(function(a, b){ return a.accentOrder - b.accentOrder || a.accent.localeCompare(b.accent) || (a.engine ? 1 : 0) - (b.engine ? 1 : 0) || g(a) - g(b) || a.label.localeCompare(b.label, undefined, {numeric: true}); });
    var all = [{voice: {engine: '', name: ''}, label: 'Phone’s choice', sub: 'Google’s voice if the phone has it, otherwise the phone’s default'}].concat(rows);
    var html = '', group = '';
    all.forEach(function(d, i){
      if(i && d.accent !== group){ group = d.accent; html += '<div class="voice-group">' + escapeHtml(group) + '</div>'; }
      var picked = (d.voice.name || '') === cur.name && (d.voice.name || !cur.engine);
      html += '<div class="voice-row' + (picked ? ' on' : '') + '" data-v="' + i + '"><span class="radio"></span><span class="t"><b>' + escapeHtml(d.label) + '</b>' +
        ((d.sub || d.engine) ? '<small>' + escapeHtml(d.sub || d.engine) + '</small>' : '') + '</span><button class="btn btn-sm btn-outline" data-play="' + i + '">Play</button></div>';
    });
    box.innerHTML = html + (rows.length || voiceFilter !== 'all' ? '' : '<p class="fr-note">Only the phone’s default voice is available. For more natural voices, install “Speech Recognition & Synthesis from Google” from the Play Store, then come back here.</p>') +
      (!rows.length && voiceFilter !== 'all' ? '<p class="fr-note">No ' + voiceFilter + ' voices on this phone.</p>' : '');
    box.querySelectorAll('[data-play]').forEach(function(b){
      b.onclick = function(e){ e.stopPropagation(); var d = all[+b.getAttribute('data-play')]; Native.voice.speak(VOICE_SAMPLE, {engine: d.voice.engine, name: d.voice.name}); };
    });
    box.querySelectorAll('.voice-row').forEach(function(row){
      row.onclick = function(){
        var d = all[+row.getAttribute('data-v')];
        Native.voice.settings({engine: d.voice.engine, name: d.voice.name, label: d.voice.name ? d.label + ' · ' + d.accent.replace(' English', '') : ''});
        cur = Native.voice.settings();
        box.querySelectorAll('.voice-row').forEach(function(x){ x.classList.toggle('on', x === row); });
        Native.voice.speak(VOICE_SAMPLE);
      };
    });
  });
}
/* the parent-filter PIN is kept only as a hash; it syncs with the other preferences */
function pinHash(pin){
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode('bambowl-parent-pin:' + pin)).then(function(buf){
    return Array.from(new Uint8Array(buf)).map(function(b){ return ('0' + b.toString(16)).slice(-2); }).join('');
  });
}
function withParentPin(fn){
  if(!state.prefs.alcoholPin) return fn();
  promptDialog('Enter the PIN', '', function(v){
    pinHash(v).then(function(h){ if(h === state.prefs.alcoholPin) fn(); else toast('Wrong PIN'); });
  }, {pin:true});
}

/* ---------- TAGS MANAGE ---------- */
function renderTagsManage(){
  var host = document.getElementById('tags-content');
  if(!state.tags.length){
    host.innerHTML = '<div class="empty-state"><div class="art">'+ic('tag')+'</div><h3>No tags yet</h3><p>Tags help you filter recipes — add one from any recipe\u2019s edit screen.</p></div>';
    return;
  }
  host.innerHTML = state.tags.map(function(t){
    var count = state.recipes.filter(function(r){ return (r.tags||[]).indexOf(t.id)>-1; }).length;
    return '<div class="tag-manage-row" data-tagid="'+t.id+'">' +
      '<div class="ic" style="width:34px;height:34px;background:var(--mist);border-radius:9px;display:flex;align-items:center;justify-content:center;color:var(--bamboo-dark);flex-shrink:0;">'+ic('tag')+'</div>' +
      '<div class="txt">'+escapeHtml(t.name)+' <span style="color:var(--ink-soft);font-weight:400;">· '+count+'</span></div>' +
      '<button data-rename="'+t.id+'">'+ic('edit')+'</button>' +
      '<button data-deltag="'+t.id+'">'+ic('trash')+'</button></div>';
  }).join('');
  host.querySelectorAll('[data-rename]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var t = getTag(btn.getAttribute('data-rename'));
      promptDialog('Rename tag', t.name, function(v){ t.name=v; saveState(); renderTagsManage(); renderRecipesTab(); });
    });
  });
  host.querySelectorAll('[data-deltag]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var id = btn.getAttribute('data-deltag');
      confirmDialog('Delete tag?', 'This removes the tag from every recipe that uses it.', 'Delete', function(){
        state.tags = state.tags.filter(function(t){return t.id!==id;});
        state.recipes.forEach(function(r){ r.tags = (r.tags||[]).filter(function(x){return x!==id;}); });
        if(activeTagFilter===id) activeTagFilter=null;
        saveState(); renderTagsManage(); renderRecipesTab();
      });
    });
  });
}

/* ---------- COOKBOOKS MANAGE ---------- */
function renderCookbooksManage(){
  var host = document.getElementById('cookbooks-manage-content');
  if(!state.cookbooks.length){
    host.innerHTML = '<div class="empty-state"><div class="art">'+ic('cookbookIco')+'</div><h3>No cookbooks yet</h3><p>Tap + above to create your first cookbook.</p></div>';
    return;
  }
  host.innerHTML = state.cookbooks.map(function(c){
    return '<div class="list-row" data-cbid="'+c.id+'"><div class="ic">'+ic('cookbookIco')+'</div>' +
      '<div class="txt"><div class="t1">'+escapeHtml(c.title)+'</div><div class="t2">'+c.recipeIds.length+' recipe'+(c.recipeIds.length===1?'':'s')+'</div></div>' +
      '<button data-rename="'+c.id+'" style="background:none;border:none;color:var(--ink-soft);padding:6px;cursor:pointer;">'+ic('edit')+'</button>' +
      '<button data-delcb="'+c.id+'" style="background:none;border:none;color:var(--ink-soft);padding:6px;cursor:pointer;">'+ic('trash')+'</button></div>';
  }).join('');
  host.querySelectorAll('[data-rename]').forEach(function(btn){
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var c = getCookbook(btn.getAttribute('data-rename'));
      promptDialog('Rename cookbook', c.title, function(v){ c.title=v; saveState(); renderCookbooksManage(); renderRecipesTab(); });
    });
  });
  host.querySelectorAll('[data-delcb]').forEach(function(btn){
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var id = btn.getAttribute('data-delcb');
      confirmDialog('Delete cookbook?', 'Recipes inside stay in your library — only the cookbook itself is deleted.', 'Delete', function(){
        state.cookbooks = state.cookbooks.filter(function(c){return c.id!==id;});
        saveState(); renderCookbooksManage(); renderRecipesTab();
      });
    });
  });
  host.querySelectorAll('.list-row').forEach(function(row){
    row.addEventListener('click', function(){ openCookbookPanel(row.getAttribute('data-cbid')); });
  });
}

/* ---------- DATA / BACKUP ---------- */
function renderDataPanel(){
  var host = document.getElementById('data-content');
  host.innerHTML =
    '<div class="section-row" style="margin-top:0;"><h2>Backup</h2></div>' +
    '<p style="font-size:13px;color:var(--ink-soft);line-height:1.5;margin:0 0 14px;">' + (Cloud.info().signedIn ? 'Your recipes are backed up to your Google account and synced. A backup file is an extra copy you keep yourself.' : 'Everything is stored only on this device. Sign in with Google (Account) to back it up, or export a backup file before switching phones or reinstalling.') + '</p>' +
    '<button class="btn btn-primary" id="btn-export-backup" style="margin-bottom:10px;">Export backup (.json)</button>' +
    '<button class="btn btn-outline" id="btn-import-backup">Import backup</button>' +
    '<div class="section-row"><h2>Storage used</h2></div>' +
    '<p style="font-size:13px;color:var(--ink-soft);" id="data-usage">Checking\u2026</p>' +
    '<div class="section-row"><h2>Reset</h2></div>' +
    '<button class="btn btn-danger" id="btn-erase-all">Erase all data</button>';
  Store.usage().then(function(b){
    var el = document.getElementById('data-usage'); if(!el) return;
    el.textContent = b == null ? 'Your phone doesn\u2019t say.' : (b < 1048576 ? (b/1024).toFixed(0) + ' KB' : (b/1048576).toFixed(1) + ' MB') + ' on this phone, photos included';
  });
  document.getElementById('btn-export-backup').addEventListener('click', exportBackup);
  document.getElementById('btn-import-backup').addEventListener('click', function(){ document.getElementById('file-import-backup').click(); });
  document.getElementById('btn-erase-all').addEventListener('click', function(){
    confirmDialog('Erase everything?', 'All recipes, cookbooks, meal plans and groceries on this device will be permanently deleted.', 'Erase', function(){
      state = defaultState();
      saveStateNow();
      goBack(); // close data panel
      goBack(); // close account panel
      switchTab('recipes');
      renderAllAvatarButtons();
      toast('All data erased');
    });
  });
}
/* the whole app's data, main photos inline, plus every gallery photo under "photos" */
function exportBackup(){
  var name = 'bambowl-backup-'+todayISO()+'.json', ids = [];
  state.recipes.forEach(function(r){ (r.gallery||[]).forEach(function(id){ ids.push(id); }); });
  toast('Preparing backup\u2026');
  Promise.all(ids.map(function(id){ return Store.gallery(id); })).then(function(list){
    var photos = {};
    ids.forEach(function(id, i){ if(list[i]) photos[id] = list[i]; });
    Native.saveFile(name, 'application/json', JSON.stringify(Object.assign({}, state, {photos: photos})));
    toast('Saved to Downloads: ' + name);
  });
}
document.getElementById('file-import-backup').addEventListener('change', function(e){
  var file = e.target.files[0]; if(!file) return;
  var reader = new FileReader();
  reader.onload = function(){
    try{
      var data = JSON.parse(reader.result);
      if(!data || !Array.isArray(data.recipes)) throw new Error('bad file');
      confirmDialog('Replace current data?', 'Importing will replace everything currently on this device with the backup file.', 'Import', function(){
        var photos = data.photos || {}; delete data.photos;
        Promise.all(Object.keys(photos).map(function(id){ return Store.putGallery(id, photos[id]); })).then(function(){
          var base = defaultState();
          state = Object.assign(base, data);
          state.profile = Object.assign(base.profile, data.profile||{});
          state.prefs = Object.assign(defaultState().prefs, data.prefs||{});
          state.recipes.forEach(function(r){ r.gallery = (r.gallery||[]).filter(function(id){ return photos[id]; }); });
          saveStateNow(); Cloud.changed();
          renderAccountPanel(); renderAllAvatarButtons();
          switchTab('recipes');
          toast('Backup imported');
        });
      });
    }catch(err){
      toast('That file doesn\u2019t look like a Bambowl backup');
    }
  };
  reader.readAsText(file);
  e.target.value='';
});

/* the small "In the app" tag beside things the web app can't do */
var ANDROID_TAG = '<span class="android-tag">In the app</span>';

/* ---------- HELP ---------- */
function renderHelp(){
  var sec = function(title, body, open){ return '<details class="help-sec"' + (open ? ' open' : '') + '><summary>' + title + '</summary><div class="help-body">' + body + '</div></details>'; };
  var li = function(items){ return '<ul>' + items.map(function(t){ return '<li>' + t + '</li>'; }).join('') + '</ul>'; };
  document.getElementById('help-content').innerHTML =
    '<div style="text-align:center;padding:10px 0 18px;"><img decoding="async" class="about-logo" src="img/logo.png" alt="Bambowl logo">' +
    '<div style="font-size:19px;font-weight:700;"><span class="about-name">Bambowl</span></div>' +
    '<div style="font-size:12.5px;color:var(--ink-soft);margin-top:2px;">Version ' + escapeHtml(Native.appVersion().name) + (Native.isAndroid ? '' : ' \u00b7 web app') + '</div>' +
    '<div class="about-by"><img decoding="async" src="img/pandalume-mark.png" alt="">by Pandalume Studio</div>' +
    '<div class="about-btns"><button class="btn-text" id="help-update">Check for updates</button><button class="btn-text" id="help-whatsnew">What\u2019s new</button></div></div>' +
    (Native.isAndroid ? '' : '<div class="about-what web-note"><h3>The web app</h3><p>Everything you make here syncs with your phone when you sign in with Google. A few things work only in the Android and Windows apps, marked ' + ANDROID_TAG + ':</p>' + li([
      'Signing in to Facebook, Instagram and TikTok to import their posts (in the web app, recipe sites and YouTube links import once you sign in)',
      'Alerts while Bambowl is closed',
      'Sharing a link or photo to Bambowl from another app',
      'Finding the nutrition a recipe\u2019s website publishes, in the background',
      'Hands-free cooking needs a browser that can listen (Chrome or Edge); Safari often can\u2019t. The apps always can'
    ]) + '<p>Recipes, photos and settings are kept in this browser; clearing its data for this site removes them here (they stay on the server while you\u2019re signed in).</p></div>') +
    '<div class="about-what"><h3>What Bambowl is</h3>' +
      '<p>Bambowl is your own cookbook: one place to keep the recipes you actually cook, plan the week with them and shop for them. It isn’t a food search engine or a restaurant guide. Everything in it is a recipe you saved, wrote or were sent by a friend.</p>' +
      '<h3>What it does</h3>' + li([
        '<b>Keeps recipes from anywhere, in one clean shape.</b> A link, a video’s caption, pasted text or a photo of a cookbook page all end up as the same clean ingredients and steps.',
        '<b>Plans your week.</b> Put recipes on the days you’ll cook them.',
        '<b>Writes your shopping list.</b> A day’s or week’s ingredients go to Groceries, merged and sorted by shop section. My fridge shows what each recipe is still missing.',
        '<b>Helps while you cook.</b> Scale the servings, switch between metric and US, tick off ingredients, and follow one step at a time with timers, hands-free if your hands are busy.',
        '<b>Shares with people you know.</b> Send a recipe to a friend or a group; they save their own copy.'
      ]) +
      '<h3>Why not just a notes app?</h3>' + li([
        'A note is only text. Here a recipe knows its ingredients, steps, times and servings, so it can be scaled, converted, planned, shopped for and cooked step by step.',
        'No retyping: Bambowl reads the recipe out of a web page, a caption or a photo for you.',
        'Your recipes stay yours: they live on your phone and work offline. Signing in is only for syncing between phones and for friends.',
        'The gifts, quests and Cosmetics are there for fun. They’re free and earned by cooking, never bought.'
      ]) + '</div>' +
    sec('Add a recipe', li([
      'Tap <b>+</b> on Recipes, then choose how:',
      '<b>Write it</b> yourself.',
      '<b>Recipe from a link</b>: paste a recipe website, YouTube, TikTok, Instagram, Facebook or Xiaohongshu link.',
      '<b>Paste recipe text</b> copied from anywhere.',
      '<b>Photo of a recipe</b>: a cookbook page or screenshot. The text is read on your phone.',
      'Or share a link, text or photo to Bambowl from any app.'
    ]), true) +
    sec('Recipes from links and videos', li([
      'Recipe websites come in exactly, with photo, times and servings. Variations and brand tips go to Notes.',
      '<b>Videos and posts (YouTube, TikTok, Instagram, Facebook, Xiaohongshu): only the written description or caption is read</b>, plus the creator’s own comments on YouTube. A recipe that’s only said or shown in the video can’t be imported. No sign-in needed for YouTube.',
      AI.ready() ? 'Captions are tidied for you; hashtags become tags.'
                 : 'Captions are sorted into ingredients, instructions, nutrition and notes for you to check first: delete anything that isn’t part of the recipe (a tag on the Tags line too), then tap <b>Continue</b>.',
      'For a YouTube comment with the recipe, paste the comment’s link.',
      'If a site hides a post from apps (often Facebook, sometimes Instagram or TikTok), Bambowl offers <b>Open the post</b>: scroll to the caption or comment with the recipe, then tap <b>Import this page</b>. Select text first to import only that part.',
      Native.isAndroid ? 'Sign in to those sites once in Account › Social sign-ins. Those sign-ins stay on this phone.'
        : 'In the web app, links are read by Bambowl’s server, so sign in with Google first. Recipe sites and YouTube work; Facebook, Instagram and TikTok often hide posts from it, so import those in the Android or Windows app.'
    ])) +
    (AI.ready() ? sec('AI tidy-up', li([
      'Tidy up turns messy text (pasted, photographed or imported) into clean ingredients and steps.',
      'How many tidy-ups you get a day grows with your profile level (Account \u203a AI tidy-up shows yours).',
      'Recipes keep their language: English stays English and Chinese stays Chinese. A recipe in another language is tidied into English.',
      'A Chinese recipe\u2019s page has <b>\u22ef \u203a Translate to English</b> if you\u2019d rather have it in English (Undo puts it back).',
      'Only recipe text is sent: when you tap Tidy up, Import a caption, or Translate.'
    ])) : '') +
    sec('Photos', li([
      'Tap a recipe’s photo to see it full screen. Pinch or double-tap to zoom, drag to look around, swipe for the next photo.',
      '<b>Your photos</b> on a recipe page holds up to 5 of your own photos, such as how yours turned out. Open one to <b>Use as main photo</b> or <b>Remove</b> it.',
      'Gallery photos stay on this phone at full quality. The main photo also syncs to your other phones as a smaller copy.'
    ])) +
    sec('Cook, plan and shop', li([
      'Tap <b>Cook</b> on a recipe for cooking mode: one big step at a time, the screen stays on, swipe or tap Next. Times in a step (\u201csimmer 10 minutes\u201d) are buttons that start a timer; it beeps and buzzes when done and keeps running if you leave cooking mode.',
      '<b>Hands-free:</b> tap the microphone at the top of cooking mode. Bambowl reads each step aloud, and you can say \u201cnext\u201d, \u201cback\u201d, \u201crepeat\u201d, \u201cingredients\u201d, \u201cstart timer\u201d, \u201cstop timer\u201d or \u201cstop listening\u201d. It only listens while cooking mode is open, using your phone\u2019s own speech service, and nothing is recorded. Your phone remembers the choice for next time.',
      'A Chinese recipe is read aloud in Chinese, and you can say \u201c\u4e0b\u4e00\u6b65\u201d, \u201c\u4e0a\u4e00\u6b65\u201d, \u201c\u91cd\u590d\u201d, \u201c\u6750\u6599\u201d or \u201c\u5f00\u59cb\u8ba1\u65f6\u201d (your phone needs a Chinese voice installed).',
      'Tap <b>Servings</b> on a recipe to scale every ingredient. The button next to it shows the recipe <b>as written</b>, in <b>Metric</b> or in <b>US cups</b>, oven temperatures included.',
      'Groceries merges the same item (2 onions + 1 onion = 3 onions), sorts the list by shop section and shares it on WhatsApp (the share button at the top).',
      'Meal Plan \u22ef: copy last week, repeat a day on other days, or clear the week.',
      'Groceries \u203a <b>My fridge</b>: list what you have at home. <b>What can I cook?</b> there shows your saved recipes that use it, or type any ingredient to search them.',
      'A recipe\u2019s page marks the ingredients missing from My fridge; <b>Add missing to groceries</b> puts them on your list. In Groceries, + \u203a <b>From a recipe</b> does the same.',
      'Adding a recipe you already saved (same link or title) asks first: open the saved one, or save another copy.',
      'Mark a recipe as cooked to rate it and keep notes for next time.',
      'Meal Plan: add recipes to breakfast, lunch, dinner or snacks for each day.',
      'Send a day’s or the whole week’s ingredients to Groceries from the cart icon on Meal Plan.',
      'Group recipes into cookbooks and tags; pin favourites to the top.'
    ])) +
    sec('Discover', li([
      '<b>Fresh picks</b>, <b>Sweet treats</b> and <b>Drinks</b>: real recipes from free recipe sites, with their photos, refreshed every few hours. Tap one to save it; the site it came from is kept as the source.',
      'Drinks with alcohol are hidden unless <b>Show alcoholic drinks</b> is on in Preferences › Parent filter. A PIN there can lock that setting.',
      'Cooked recently: what you’ve been making.'
    ])) +
    sec('Friends', li([
      'The <b>Friends</b> tab: add family and friends by their exact email or their Bambowl ID (shown at the top there). They accept the request in their Bambowl.',
      'Chat with short messages, and send a recipe from a chat (the recipe button) or from a recipe page (<b>Share › Send to a friend</b>). They tap it to view it and <b>Save</b> their own copy, photo included.',
      'Friends see your name, picture, level, badges, the frame and chat style you wear, and how many recipes you have. Never your recipes, unless you send one.',
      'A shared photo is kept on the server only until your friend saves the recipe, or 30 days at most.',
      'Open a friend’s profile to remove or block them. A blocked person can’t message or find you and isn’t told.',
      Native.isAndroid ? 'Alerts for new messages and requests arrive even when Bambowl is closed (allow notifications when asked).'
        : 'In the web app there are no alerts while it\u2019s closed: open it to see new messages and requests.'
    ])) +
    sec('Groups', li([
      'In the Friends tab, <b>New group</b> makes a group of up to 5 people: give it a name, an icon and a colour, and invite friends. They join from <b>Group invites</b> in their Friends tab.',
      'Anyone in a group can invite their own friends. An invite keeps a place until it\u2019s answered.',
      'Chat together, and share a recipe with the recipe button. <b>Recipes</b> at the top of the group lists everything shared there, ready to view and save.',
      'Long-press a message to remove it (your own, or anything if you made the group) or to report who sent it.',
      'Tap the group\u2019s name for its people: invite friends, <b>Mute</b> its alerts, or leave. The owner can also rename it, remove people or end it. If the owner leaves, whoever has been in it longest takes over.',
      'People in a group see each other\u2019s name, picture, level, badges, frame and chat style, and what\u2019s said and shared in the group. Never anyone\u2019s other recipes.'
    ])) +
    sec('Bambits, quests, achievements and Cosmetics', li([
      'Signed in, open Bambowl each day for a <b>daily gift</b> of Bambits: it grows over 7 days in a row, and Day 7 adds a surprise collectible. Miss a day and it starts again at Day 1. The popup comes once a day; the Shop also shows it while it waits.',
      '<b>Achievements</b> unlock as you cook, plan, collect and share; each pays Bambits, and some give a frame or chat bubble. Your profile shows them; pin up to 3 badges for friends to see. A few are secret.',
      '<b>Cosmetics</b> (on your profile) keeps your avatar frames, chat bubble styles and collectibles. Tap one to try it on, then <b>Wear</b>. Collectibles are also your <b>chat stickers</b>: the sticker button beside the message box sends one. Friends and groups see what you wear.',
      '<b>Quests</b> (on your profile): 3 goals a day and 3 a week, like cooking a recipe or planning meals. Claim each one\u2019s Bambits; claim all of today\u2019s for a bonus chest.',
      'When Bambowl runs an <b>event</b>, a banner at the top of Recipes shows your progress; finish it in time and claim its reward. Got a <b>code</b>? Redeem it in the Shop or on the Bambits page.',
      'The <b>season pass</b> (on your profile) is free: for a few weeks, the daily gift, quests, cooking, new recipes, achievements and events earn pass points, and each tier has Bambits or an item to claim. The top tier is a frame only that season gives. Claim before the season ends; what you claim is yours to keep.',
      'Tap your Bambits at the top for the <b>Shop</b>: spend them on frames, chat bubbles, collectibles and <b>Streak Savers</b> (miss one day and a Saver keeps your gift streak going).',
      'Rather see everyone else\u2019s messages plain? Preferences \u203a <b>Show others\u2019 chat styles</b>.',
      'Bambits are earned only: they can\u2019t be bought, and they\u2019re worked out on Bambowl\u2019s server, so changing the phone\u2019s clock doesn\u2019t help.'
    ])) +
    sec('Your profile', li([
      'Tap your profile at the top of the Friends tab (or <b>View my profile</b> in Account) to see what friends see: picture, name, about line, level, Bambowl ID and every badge, with how to earn the ones still locked.',
      '<b>Edit</b> there changes your picture, name and about line.'
    ])) +
    sec('Profile level', li([
      'Level up by saving recipes, cooking them, planning days and making cookbooks. Tap the level under your name to see what’s next.',
      (AI.ready() ? 'Higher levels give more tidy-ups a day. ' : '') + 'Starter recipes don’t count.'
    ])) +
    sec('Your data and Google account', li([
      'Everything is saved on this phone first, in Bambowl’s own storage, so photos won’t fill it up. It works offline.',
      'Sign in with Google (Account › Google account) to back up and sync recipes, main photos, cookbooks, tags, meal plan and groceries across your phones.',
      'Social sign-ins and gallery photos stay on this phone.',
      'Signing out keeps everything on this phone. Backup &amp; data saves a backup file with all your photos, including the gallery.'
    ])) +
    sec('Privacy, terms and your account', '<p>No ads, no tracking, nothing sold.</p><ul class="help-links">' +
      '<li><a href="https://pandalume.github.io/apps/bambowl/privacy/" target="_blank" rel="noopener">Privacy policy</a></li>' +
      '<li><a href="https://pandalume.github.io/apps/bambowl/terms/" target="_blank" rel="noopener">Terms of use</a></li></ul>' +
      '<p>To delete your account and everything synced, go to Account \u203a Google account \u203a <b>Delete my account</b>. To report someone, open their profile and tap <b>Report</b>.</p>', false) +
    sec('Contact', '<p>Questions, ideas or a problem? Email <a href="mailto:tinyaiprojects@gmail.com">tinyaiprojects@gmail.com</a>.</p>' +
      '<p>More apps on Zenith Gen Orbit: <a href="https://pandalume.github.io/" target="_blank" rel="noopener">pandalume.github.io</a></p>') +
    '<p class="help-copy">\u00a9 2026 Pandalume Studio</p>';
  document.getElementById('help-whatsnew').onclick = function(){ WhatsNew.show(); };
  if(Native.isDev()) document.getElementById('help-update').hidden = true;   // Bambowl Dev is updated from the PC
  document.getElementById('help-update').onclick = function(e){
    var b = e.currentTarget; b.textContent = 'Checking\u2026';
    Updates.check(true).then(function(l){
      if(l){ b.textContent = (Native.isAndroid ? 'Get version ' : 'Reload for version ') + l.name; b.onclick = function(){ while(goBack()){} Updates.download(l); }; }
      else b.textContent = 'You have the latest version';
    });
  };
}

/* ---------- INIT ---------- */
function init(){
  loadState().catch(function(e){
    console.error('load failed, starting fresh', e);
    state = seedData();
    toast('Couldn\u2019t open your saved recipes');
  }).then(start);
}
function start(){
  applyTheme();
  AI.applyVisibility();
  renderAllAvatarButtons();
  renderRecipesTab();
  renderMealPlanTab();
  renderGroceriesTab();
  if(window.BambowlAndroid){ var shared = BambowlAndroid.takeShared(); if(shared) window.__bambowlShared(JSON.parse(shared)); }
  // your own recipes are on screen now; the server work (sync, friends, Bambits, quests, mail, the update check) starts
  // once that first frame is painted, so the launch animation and first taps never wait on the network
  afterFirstPaint(function(){
    Cloud.start();
    Friends.start();
    Bambits.start();
    Achievements.start();
    Cosmetics.start();
    Quests.start();
    Events.start();
    Season.start();
    Mail.start();
    Updates.opened();
    WhatsNew.afterStart(firstStart);
    setTimeout(function(){ Nutrition.backfill(); }, 8000);   // published nutrition for saved recipes, a few at a time
    setTimeout(function(){ Fx.load(); }, 1500);               // sounds: after the launch screen, off the first paint
    if(Cloud.info().moved) toast('Bambowl has moved to its own server. Sign in with Google again to keep syncing.');
  });
  endSplash();
}
/* two frames: the next paint has happened, then run (setTimeout lets the browser present it first) */
function afterFirstPaint(fn){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(fn, 0); }); }); }
/* the launch screen (index.html #splash, css "the launch screen") fades by itself in about a second; take it out of the
   page when it has, so it holds no memory or layer afterwards */
function endSplash(){
  var s = document.getElementById('splash'); if(!s) return;
  var done = function(){ if(s.parentNode) s.parentNode.removeChild(s); s.removeEventListener('animationend', end); clearTimeout(t); };
  var end = function(e){ if(e.target === s) done(); };
  s.addEventListener('animationend', end);
  var t = setTimeout(done, 1500);                          // reduced motion (no animation) or a missed event
}
/* A WebView-wrapped app can be killed the instant it's backgrounded, with no
   warning — flush any pending debounced save immediately whenever that might
   be happening, so nothing typed in the last moment is ever lost. */
document.addEventListener('visibilitychange', function(){ if(document.hidden) saveStateNow(); });
window.addEventListener('pagehide', saveStateNow);
window.addEventListener('beforeunload', saveStateNow);
if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
window.addEventListener('error', function(e){
  console.error('Bambowl error:', e.error||e.message);
});
