/* Quillix Note web version: its offline copy (Studio Standards §13). scripts/build-web.cjs fills in VERSION and CORE.
   - Everything stays under /web/quillix-note/ and every cache name starts with the app's id (the address is shared
     with the studio's other web apps; caches it didn't make are never touched).
   - index.html and version.json always come from the network when there is one, so a new version is seen at once;
     the other files are served from this copy (the page asks for them with ?v=<version>, so a new page gets new files).
   - A new copy downloads in the background and waits: it only takes over when Reload is tapped (message "skip"). */
const ID = 'quillix-note', VERSION = '1.5.12', CACHE = ID + ':v' + VERSION, SHARE = ID + ':quillix-share', CORE = ["./","index.html","version.json","manifest.json","icon.svg","css/app.css?v=1.5.12","vendor/gsap.min.js?v=1.5.12","js/boot.js?v=1.5.12","js/native.js?v=1.5.12","vendor/jszip.min.js?v=1.5.12","vendor/auto-animate.min.js?v=1.5.12","vendor/wavesurfer.min.js?v=1.5.12","js/ui.js?v=1.5.12","js/templates.js?v=1.5.12","js/colors.js?v=1.5.12","js/panels.js?v=1.5.12","js/ribbon.js?v=1.5.12","js/scan.js?v=1.5.12","js/crypto.js?v=1.5.12","js/db.js?v=1.5.12","js/sync.js?v=1.5.12","js/ink.js?v=1.5.12","js/math.js?v=1.5.12","js/export.js?v=1.5.12","js/compare.js?v=1.5.12","js/quick.js?v=1.5.12","vendor/marked.min.js?v=1.5.12","js/paste.js?v=1.5.12","js/editor.js?v=1.5.12","js/find.js?v=1.5.12","js/tools.js?v=1.5.12","js/assist.js?v=1.5.12","js/covers.js?v=1.5.12","js/extras.js?v=1.5.12","js/more.js?v=1.5.12","js/share.js?v=1.5.12","js/about.js?v=1.5.12","js/nav.js?v=1.5.12","js/motion.js?v=1.5.12","js/app.js?v=1.5.12","img/boot-glow.webp","img/boot-nib.webp","img/boot-quill.webp","img/boot-swoosh.webp","img/boot-veins.webp","img/icon-180.png","img/icon-192.png","img/icon-512.png","img/pandalume-mark.png"];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(f => c.add(new Request(f, { cache: 'reload' })).catch(() => { })))));
});
self.addEventListener('message', e => { if (e.data && e.data.type === 'skip') self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith(ID + ':v') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});

const fromNetwork = async (req, key) => {
  try { const r = await fetch(req, { cache: 'no-store' }); if (r && r.ok) { const c = await caches.open(CACHE); c.put(key, r.clone()); } return r; }
  catch (e) { const hit = await caches.match(key); if (hit) return hit; throw e; }
};

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url), scope = self.registration.scope;
  if (req.method === 'POST' && u.href.startsWith(scope) && u.searchParams.has('share-target')) {   // the phone's share sheet: keep the files, then open the app
    e.respondWith((async () => {
      const fd = await req.formData(), c = await caches.open(SHARE); for (const k of await c.keys()) await c.delete(k);
      const files = fd.getAll('media').filter(f => f && f.name); let i = 0;
      for (const f of files) await c.put(new URL('__share/' + (i++) + '/' + encodeURIComponent(f.name), scope).href, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } }));
      const q = new URLSearchParams({ shared: String(files.length) }); for (const [k, p] of [['title', 'share-title'], ['text', 'share-text'], ['url', 'share-url']]) { const v = fd.get(k); if (v) q.set(p, String(v)); }
      return Response.redirect(new URL('index.html?' + q, scope).href, 303);
    })()); return;
  }
  if (req.method !== 'GET' || !u.href.startsWith(scope)) return;   // anything outside /web/quillix-note/ (sign-in, sync, the update feed) is left alone
  const rel = u.href.slice(scope.length).split(/[?#]/)[0];
  if (rel === 'version.json') { e.respondWith(fromNetwork(req, new URL('version.json', scope).href)); return; }
  if (req.mode === 'navigate' || rel === '' || rel === 'index.html') { e.respondWith(fromNetwork(req, new URL('index.html', scope).href)); return; }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r && r.ok) { const c = r.clone(); caches.open(CACHE).then(ch => ch.put(req, c)); } return r; })));
});

self.addEventListener('notificationclick', e => {
  e.notification.close(); const id = e.notification.data && e.notification.data.id;
  e.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (!c.url.startsWith(self.registration.scope)) continue; await c.focus(); c.postMessage({ type: 'open', id }); return; }
    await clients.openWindow(new URL('index.html?open=' + encodeURIComponent(id || ''), self.registration.scope).href);
  })());
});
