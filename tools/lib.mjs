// Shared by build.mjs (site generator) and zgs.mjs (publisher): reading data/, validating it,
// and deciding what each app's "latest" is. One copy of the rules, so the site, the feeds and
// the publisher can never disagree.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLATFORMS = { android: 'Android', windows: 'Windows', web: 'Web app' };
// web = a web app hosted on Zenith itself (web/<id>/ in this repo, served at <baseUrl>/web/<id>/)
export const KINDS = { apk: 'android', setup: 'windows', portable: 'windows', web: 'web' };
export const NOTES_MAX = 200;                       // Bambowl shows at most 200 characters

export function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
export function writeJson(file, obj) { fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n'); }

export function loadData(dataDir = path.join(ROOT, 'data')) {
  const site = readJson(path.join(dataDir, 'site.json'));
  const dir = path.join(dataDir, 'apps');
  const apps = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()
    .map(f => ({ ...readJson(path.join(dir, f)), _file: path.join(dir, f) }));
  const errors = validate(site, apps);
  if (errors.length) throw new Error('data/ is not valid:\n  - ' + errors.join('\n  - '));
  apps.sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));
  return { site, apps };
}

/** Compares "1.10.0" > "1.9.2". A label after the number ("1.6.7-beta") is ignored here: same number, 0. */
const versionNums = v => String(v).split('-')[0].split('.').map(Number);
export function cmpVersion(a, b) {
  const pa = versionNums(a), pb = versionNums(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}
/** Two releases: by version number, then by versionCode (so "1.6.7-beta", code 15, comes after "1.6.7", code 14). */
export function cmpRelease(a, b) { return cmpVersion(a.version, b.version) || ((a.code ?? 0) - (b.code ?? 0)); }

export function validate(site, apps) {
  const e = [], ids = new Set();
  const https = u => typeof u === 'string' && /^https:\/\/\S+$/.test(u);
  if (!https(site.baseUrl)) e.push('site.baseUrl must be an https URL');
  if (!site.name || !site.developer) e.push('site.name (the storefront) and site.developer (the studio) are required');
  if (!site.repo || !/^[\w.-]+\/[\w.-]+$/.test(site.repo)) e.push('site.repo must be "owner/name"');
  for (const a of apps) {
    const w = m => e.push(`${a.id || a._file}: ${m}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id || '')) { w('id must be lowercase-with-dashes'); continue; }
    if (ids.has(a.id)) w('duplicate id'); ids.add(a.id);
    if (path.basename(a._file) !== a.id + '.json') w('file name must be <id>.json');
    if (!['public', 'unlisted', 'family', 'owner', 'private'].includes(a.visibility)) w('visibility must be public, unlisted, family, owner or private');
    if (a.kind && !['app', 'game'].includes(a.kind)) w('kind must be app or game');
    for (const ev of a.events || []) {
      if (!ev.title) w('each event needs a "title"');
      for (const k of ['starts', 'ends']) if (ev[k] && !/^\d{4}-\d{2}-\d{2}$/.test(ev[k])) w(`event "${ev.title}": ${k} must be YYYY-MM-DD`);
      if (ev.url && !https(ev.url) && !String(ev.url).startsWith('/')) w(`event "${ev.title}": url must be https or a site path`);
    }
    if (!a.name || !a.tagline) w('name and tagline are required');
    for (const p of Object.keys(a.platforms || {})) if (!PLATFORMS[p]) w(`unknown platform ${p}`);
    if (a.shotStyle && !['clean', 'phone'].includes(a.shotStyle)) w('shotStyle must be clean or phone');
    for (const s of a.screenshots || []) if (!(typeof s === 'string' ? s : s?.file)) w('each screenshot is a file name or { "file": … }');
    const ds = a.dataSafety;
    if (ds) {
      if (!Array.isArray(ds.collected) || !Array.isArray(ds.sent)) w('dataSafety needs "collected" and "sent" lists (use [] for none)');
      for (const x of ds.collected || []) if (!x.data || !x.why) w('each dataSafety.collected item needs "data" and "why"');
      for (const x of ds.sent || []) if (!x.data || !x.to || !x.why) w('each dataSafety.sent item needs "data", "to" and "why"');
    }
    const and = a.platforms?.android;
    if (and && !/^[0-9a-f]{64}$/.test(and.certSha256 || '')) w('platforms.android.certSha256 must be the 64-hex signing certificate digest');
    const seen = new Set();
    let prev = null;
    for (const r of a.releases || []) {
      const rv = m => w(`release ${r.version}: ${m}`);
      if (!/^\d+(\.\d+){1,3}(-beta)?$/.test(r.version || '')) rv('version must look like 1.2.3 (or 1.2.3-beta)');
      if (seen.has(r.version)) rv('duplicate version'); seen.add(r.version);
      if (!['live', 'pulled'].includes(r.status)) rv('status must be live or pulled');
      if (r.status === 'pulled' && !r.pulledReason) rv('pulled releases need pulledReason');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) rv('date must be YYYY-MM-DD');
      if (!r.notes || r.notes.length > NOTES_MAX) rv(`notes are required, at most ${NOTES_MAX} characters`);
      if (r.changes != null && (!Array.isArray(r.changes) || r.changes.some(c => typeof c !== 'string' || !c.trim() || c.length > 300))) rv('changes must be a list of short lines (max 300 characters each)');
      if (!r.files?.length) rv('needs at least one file');
      for (const f of r.files || []) {
        if (!KINDS[f.kind]) rv(`file ${f.name}: kind must be apk, setup, portable or web`);
        if (!a.platforms?.[KINDS[f.kind]]) rv(`file ${f.name}: app has no ${KINDS[f.kind]} platform`);
        if (!https(f.url)) rv(`file ${f.name}: url must be https`);
        // public web apps are on this site; family ones are a private file opened via /family/web/<id>/; just-me apps have none
        if (f.kind === 'web' && ['public', 'unlisted', undefined].includes(a.visibility) && f.url !== `${site.baseUrl}/web/${a.id}/`) rv(`file ${f.name}: a web app lives at ${site.baseUrl}/web/${a.id}/`);
        if (f.kind === 'web' && a.visibility === 'family' && f.url.startsWith(`${site.baseUrl}/`)) rv(`file ${f.name}: a family web app must stay in the private repository, not on the public site`);
        if (f.kind === 'web' && ['owner', 'private'].includes(a.visibility)) rv(`file ${f.name}: just-me and private apps don't have a web version`);
        if (!/^[0-9a-f]{64}$/.test(f.sha256 || '')) rv(`file ${f.name}: sha256 missing`);
        if (!(f.size > 0)) rv(`file ${f.name}: size missing`);
        if (r.permissions != null && !(Array.isArray(r.permissions) && r.permissions.every(x => typeof x === 'string'))) rv('permissions must be a list of permission names');
        if (f.selfDownloads != null && !(Number.isInteger(f.selfDownloads) && f.selfDownloads >= 0)) rv(`file ${f.name}: selfDownloads must be a whole number`);
      }
      const apk = r.files?.find(f => f.kind === 'apk');
      if (apk && !Number.isInteger(r.code)) rv('a release with an APK needs its versionCode as "code"');
      // newest first: every older entry must have a lower version and (for Android) a lower code
      if (prev) {
        if (cmpRelease(prev, r) <= 0) w(`releases must be newest first (${prev.version} before ${r.version})`);
        if (prev.code != null && r.code != null && prev.code <= r.code) w(`versionCode must rise with each version (${prev.version}=${prev.code}, ${r.version}=${r.code})`);
      }
      prev = r;
    }
  }
  return e;
}

/** The newest live release that has a file for this platform. */
export function latestFor(app, platform) {
  return (app.releases || []).find(r => r.status === 'live' && r.files.some(f => KINDS[f.kind] === platform)) || null;
}

export function appUrl(site, app) { return `${site.baseUrl}/apps/${app.id}/`; }

/** Bambowl's format ({name, code, apk, notes}) plus fields older apps ignore. */
export function androidFeed(site, app) {
  const r = latestFor(app, 'android');
  if (!r) return null;
  const f = r.files.find(x => x.kind === 'apk');
  return { name: r.version, code: r.code, apk: f.url, notes: r.notes, sha256: f.sha256, size: f.size, published: r.date, page: appUrl(site, app) };
}

export function windowsFeed(site, app) {
  const r = latestFor(app, 'windows');
  if (!r) return null;
  const files = {};
  for (const f of r.files) if (KINDS[f.kind] === 'windows') files[f.kind] = { url: f.url, size: f.size, sha256: f.sha256 };
  return { name: r.version, notes: r.notes, published: r.date, page: appUrl(site, app), files };
}

/** The platforms an app's page shows: only those with a live version (a platform that isn't made yet never appears).
 *  An app with nothing out yet shows what's planned, as "Coming soon". Android first, then Windows, then web. */
const PORDER = { android: 0, windows: 1, web: 2 };
export function shownPlatforms(app) {
  const all = Object.keys(app.platforms || {}).sort((x, y) => (PORDER[x] ?? 9) - (PORDER[y] ?? 9));
  const live = all.filter(p => latestFor(app, p));
  return live.length ? live : all;
}

/** Web app: where it lives and which version is there. The web app reads this to offer "New version, reload". */
export function webFeed(site, app) {
  const r = latestFor(app, 'web');
  if (!r) return null;
  const f = r.files.find(x => x.kind === 'web');
  return { name: r.version, notes: r.notes, published: r.date, url: f.url, page: appUrl(site, app) };
}
export const webUrl = (site, app) => `${site.baseUrl}/web/${app.id}/`;

export function releaseTag(app, version) { return `${app.id}-${version}`; }
export function assetUrl(site, app, version, name) {
  return `https://github.com/${site.repo}/releases/download/${releaseTag(app, version)}/${encodeURIComponent(name)}`;
}

/** Reads the "## Pending policy changes" section of a Studio Standards sheet. Returns the
 *  pending lines, or [] when the section says "(none)" or is empty. */
export function pendingPolicyChanges(markdown) {
  const m = /^##\s+Pending policy changes\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(markdown);
  if (!m) return [];
  return m[1].split(/\r?\n/).map(l => l.replace(/^[-*]\s*/, '').trim()).filter(l => l && !/^\(none\)$/i.test(l));
}

/** Every live release across apps, newest first (for the What's new page and feed). */
export function timeline(apps) {
  return apps.flatMap(app => (app.releases || []).filter(r => r.status === 'live').map(r => ({ app, r })))
    .sort((a, b) => b.r.date.localeCompare(a.r.date) || cmpRelease(b.r, a.r));
}

/** Events and offers showing today: started (or no start) and not yet ended (or no end). */
export function currentEvents(app, today = new Date().toISOString().slice(0, 10)) {
  return (app.events || []).filter(e => (!e.starts || e.starts <= today) && (!e.ends || e.ends >= today));
}

