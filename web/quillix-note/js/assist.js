/* Quillix Note assist tools: AI (Anthropic API with your own key), transcripts, handwriting straighten,
   import audio. Globals: AI, Assist (note covers live in covers.js) */

const AI = {
  MODELS: [['claude-sonnet-5-5', 'Claude Sonnet 5.5 (balanced)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (fastest, cheapest)'], ['claude-opus-5-5', 'Claude Opus 5.5 (most capable)']],
  _c: null,
  DEF: { provider: 'anthropic', key: '', model: 'claude-sonnet-5-5', baseUrl: 'http://localhost:11434/v1', oKey: '', oModel: 'llama3.2', lang: 'English', consent: false, inkAI: true, liveSpeech: false, sttUrl: '', sttKey: '', sttModel: 'whisper-1' },
  async cfg() { if (!this._c) this._c = Object.assign({}, this.DEF, await DB.kvGet('ai', {})); return this._c; },
  async save() { await DB.kvSet('ai', this._c); },
  ready(c) { return c.provider === 'anthropic' ? !!c.key.trim() : !!(c.baseUrl.trim() && c.oModel.trim()); },
  isLocal(c) { return c.provider !== 'anthropic' && /^https?:\/\/(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(c.baseUrl.trim()); },
  where(c) { return c.provider === 'anthropic' ? 'Anthropic' : (this.isLocal(c) ? 'your local model server' : c.baseUrl.replace(/^https?:\/\//, '').split('/')[0]); },

  async settings() {
    const c = await this.cfg(), inp = (type, o) => h('input', Object.assign({ type, autocomplete: 'off', spellcheck: 'false' }, o));
    const fld = (l, el, hint) => h('label.fld', h('span', l), el, hint ? h('small', hint) : null);
    const prov = h('select', { onchange: () => sync() }, h('option', { value: 'anthropic', text: 'Anthropic (Claude API)' }), h('option', { value: 'openai', text: 'OpenAI-compatible (Ollama, LM Studio, OpenAI…)' })); prov.value = c.provider;
    const key = inp('password', { value: c.key, placeholder: 'sk-ant-…' });
    const model = h('select', this.MODELS.map(([v, l]) => h('option', { value: v, text: l, selected: v === c.model })));
    const base = inp('url', { value: c.baseUrl }), okey = inp('password', { value: c.oKey, placeholder: 'Optional for local servers' }), omodel = inp('text', { value: c.oModel });
    const lang = inp('text', { value: c.lang, placeholder: 'Default translation language' });
    const ink = inp('checkbox', { id: 'aiInk' }); ink.checked = c.inkAI !== false;
    const live = inp('checkbox', { id: 'aiLive' }); live.checked = c.liveSpeech === true;
    const sturl = inp('url', { value: c.sttUrl, placeholder: 'e.g. http://localhost:8000/v1 (optional)' }), stkey = inp('password', { value: c.sttKey }), stmodel = inp('text', { value: c.sttModel });
    const secA = h('div', fld('API key', key, 'Create one at console.anthropic.com. Usage is billed to your key.'), fld('Model', model));
    const secO = h('div', fld('Server address', base, 'Ollama: http://localhost:11434/v1, started with OLLAMA_ORIGINS=* so this app may call it. LM Studio: http://localhost:1234/v1.'),
      fld('Model name', omodel, 'Handwriting and image reading need a vision model (for example llava or qwen2.5-vl).'), fld('API key', okey));
    const sync = () => { secA.style.display = prov.value === 'anthropic' ? '' : 'none'; secO.style.display = prov.value === 'anthropic' ? 'none' : ''; }; sync();
    const status = h('p.muted.small', '');
    const gather = () => Object.assign(c, { provider: prov.value, key: key.value.trim(), model: model.value, baseUrl: base.value.trim(), oKey: okey.value.trim(), oModel: omodel.value.trim(), lang: lang.value.trim() || 'English', inkAI: ink.checked, liveSpeech: live.checked, sttUrl: sturl.value.trim(), sttKey: stkey.value.trim(), sttModel: stmodel.value.trim() || 'whisper-1' });
    const r = await UI.modal('AI assist', [
      h('p.muted', 'Optional. Use your own Anthropic key, or any OpenAI-compatible server including local models. When you tap an AI action, the text or handwriting image involved is sent to that service. Nothing is sent otherwise. Keys are stored unencrypted on this device.'),
      h('div.fld', h('span', 'Provider'), prov), secA, secO, fld('Translate into by default', lang),
      h('label.chkrow', { for: 'aiInk' }, ink, h('span', 'Use AI for handwriting to text', h('small', 'More accurate than reading it on your device'))),
      h('div.lbl', 'Recordings'), h('label.chkrow', { for: 'aiLive' }, live, h('span', 'Live transcript while recording', h('small', 'Off until you turn it on. On Android it uses your phone\'s speech service (usually Google\'s), which may process the audio online. Not available in the Windows app.'))),
      fld('Transcription service (optional)', sturl, 'An OpenAI-compatible /audio/transcriptions server such as a local Whisper server. Used by Transcript on a recording that has none.'), fld('Transcription key', stkey), fld('Transcription model', stmodel), status],
      [{ label: 'Cancel', value: false }, { label: 'Remove keys', value: 'rm', danger: true },
       { label: 'Test', onClick: async () => { gather(); await this.save(); status.textContent = 'Testing…'; try { const o = await this.call('Reply with the single word OK.', 'ping', 10); status.textContent = 'Connected. Reply: ' + o.slice(0, 40); } catch (e) { status.textContent = e.message; } } },
       { label: 'Save', primary: true, value: true }]);
    if (r === 'rm') { c.key = ''; c.oKey = ''; c.sttKey = ''; c.consent = false; await this.save(); UI.toast('Keys removed'); return; }
    if (!r) return;
    gather(); await this.save(); UI.toast(this.ready(c) ? 'AI assist ready' : 'Saved. AI still needs a key or server address.');
  },
  async ensure(locked) {
    const c = await this.cfg();
    if (!this.ready(c)) { UI.toast('Set up AI assist first'); await this.settings(); return false; }
    if (!c.consent && !this.isLocal(c)) { if (!await UI.confirm(`AI tools send the text or handwriting image of the note you choose to ${this.where(c)}. Nothing is sent until you tap an AI action. Continue?`, 'Allow', false, 'Use AI tools')) return false; c.consent = true; await this.save(); }
    if (locked && !await UI.confirm(`This note is locked. Using AI sends its unlocked content to ${this.where(c)}. Continue?`, 'Send anyway', true, 'Locked note')) return false;
    return true;
  },
  /* content: string or array of Anthropic-style content blocks (text / image). Works with either provider. */
  async call(system, content, max = 2000) {
    const c = await this.cfg(); if (!this.ready(c)) throw new Error('AI assist is not set up');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 120000);
    const bad = (r, j) => { const m = (j && ((j.error && (j.error.message || j.error)) || j.message)) || ''; return new Error(r.status === 401 || r.status === 403 ? 'The AI service rejected the key (' + r.status + '). Check AI settings.' : r.status === 404 ? 'The AI service answered 404. Check the address and model name' + (m ? ': ' + m : '.') : r.status === 429 ? 'The AI service is rate limiting requests. Try again shortly.' : 'AI request failed (' + r.status + ')' + (m ? ': ' + String(m).slice(0, 160) : '')); };
    try {
      if (c.provider === 'anthropic') {
        const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': c.key.trim(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({ model: c.model, max_tokens: max, system, messages: [{ role: 'user', content }] }) });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw bad(r, j);
        return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
      }
      const parts = typeof content === 'string' ? content : content.map(b => b.type === 'image' ? { type: 'image_url', image_url: { url: 'data:' + b.source.media_type + ';base64,' + b.source.data } } : { type: 'text', text: b.text });
      const r = await fetch(c.baseUrl.trim().replace(/\/+$/, '') + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: Object.assign({ 'content-type': 'application/json' }, c.oKey.trim() ? { authorization: 'Bearer ' + c.oKey.trim() } : {}),
        body: JSON.stringify({ model: c.oModel.trim(), max_tokens: max, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: parts }] }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw bad(r, j);
      return String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    } catch (e) { throw e.name === 'AbortError' ? new Error('The AI request timed out.') : (e instanceof TypeError ? new Error('Could not reach the AI service. Check your connection, the address, and that the server allows requests from this app (CORS).') : e); }
    finally { clearTimeout(timer); }
  },
  /* speech to text through an OpenAI-compatible /audio/transcriptions endpoint -> [{t, text}] */
  async transcribe(blob) {
    const c = await this.cfg(); if (!c.sttUrl.trim()) throw new Error('No transcription service is set in AI settings');
    const fd = new FormData(); fd.append('file', blob, 'recording.' + (blob.type.includes('mp4') ? 'm4a' : 'webm')); fd.append('model', c.sttModel || 'whisper-1'); fd.append('response_format', 'verbose_json');
    let r; try { r = await fetch(c.sttUrl.trim().replace(/\/+$/, '') + '/audio/transcriptions', { method: 'POST', headers: c.sttKey.trim() ? { authorization: 'Bearer ' + c.sttKey.trim() } : {}, body: fd }); } catch (e) { throw new Error('Could not reach the transcription service.'); }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Transcription failed (' + r.status + ')' + (j.error && j.error.message ? ': ' + j.error.message : ''));
    const segs = (j.segments || []).map(x => Object.assign({ t: Math.round((x.start || 0) * 1000), text: String(x.text || '').trim() }, x.speaker != null && x.speaker !== '' ? { sp: String(x.speaker) } : {})).filter(x => x.text);   // diarising servers add a speaker field
    return segs.length ? segs : [{ t: 0, text: String(j.text || '').trim() }].filter(x => x.text);
  },
  imageBlock(canvas) { return { type: 'image', source: { type: 'base64', media_type: 'image/png', data: canvas.toDataURL('image/png').split(',')[1] } }; },
};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const choose = (title, items) => new Promise(res => UI.sheet(title, items.map(([v, l, sub]) => ({ label: l, sub, onClick: () => res(v) }))));

const Assist = {
  noteText(md = true) { Editor.flushText(); return Editor.doc.pages.map(p => htmlToText(p.html, md)).filter(Boolean).join('\n\n'); },
  curPage() { return Editor.doc.pages[Editor.curIndex()]; },
  pageHTML() { const p = this.curPage(); return Editor.txtHTML(Editor.els.get(p.id).txt); },
  async applyHTML(pageId, html, mode) {
    const e = Editor.els.get(pageId); const clean = SAN.clean(html);
    if (mode === 'replace') e.txt.innerHTML = clean; else e.txt.insertAdjacentHTML(mode === 'prepend' ? 'afterbegin' : 'beforeend', clean);
    await Editor.resolveBlobs(e.txt); Editor.fitPage(e.page); Editor.touch();
  },
  async run(label, fn) {
    UI.toast(label + '…', 90000);
    try { const out = await fn(); document.getElementById('toast').classList.remove('show'); return out; }
    catch (e) { console.error(e); UI.toast(e.message || String(e), 6000); return null; }
  },
  /* result dialog; html=true renders sanitised HTML, otherwise plain text */
  async result(title, body, actions, html) {
    const box = html ? h('div.txt.preview', { html: SAN.clean(body) }) : h('pre.aires', body);
    return UI.modal(title, box, [{ label: 'Close', value: null }].concat(actions.map(a => ({ label: a.label, primary: !!a.primary, onClick: async c => { c(true); await a.run(); } }))));
  },

  /* ---------- AI: note level ---------- */
  menu() {
    const n = Editor.note; if (!n) return;
    const hasPdf = Editor.doc.pages.some(p => p.srcText);
    UI.sheet('AI assist', [
      { label: 'Summarize note', icon: 'sparkle', onClick: () => this.summarize() }, { label: 'Auto format this page', icon: 'sparkle', sub: 'Headings and bullets, or meeting notes', onClick: () => this.autoFormat() },
      { label: 'Correct spelling and grammar', icon: 'sparkle', onClick: () => this.correct() }, { label: 'Translate this page', icon: 'sparkle', onClick: () => this.translate() },
      hasPdf ? { label: 'Translate imported PDF text', icon: 'sparkle', onClick: () => this.translatePdf() } : null,
      { label: 'Solve handwritten math', icon: 'sparkle', onClick: () => this.solveMath() }, { label: 'Suggest a title', icon: 'tag', onClick: () => this.suggestTitle() }, { label: 'Calculate selected equation', icon: 'plus', sub: 'Works offline', onClick: () => this.solveText() }, { divider: true }, { label: 'AI settings', icon: 'settings', onClick: () => AI.settings() }]);
  },
  async summarize() {
    if (!await AI.ensure(Editor.note.locked)) return;
    const text = this.noteText(); if (text.trim().length < 30) return UI.toast('Not enough text to summarize');
    const style = await choose('Summary style', [['standard', 'Standard', 'A few key points'], ['detailed', 'Detailed', 'Structured, keeps important specifics']]);
    const out = await this.run('Summarizing', () => AI.call('You summarize personal notes. Reply with the summary only, no preamble. Use the same language as the note. Never invent facts.', (style === 'detailed' ? 'Write a detailed, well structured summary (short paragraphs or bullet points) of this note:\n\n' : 'Summarize this note in 3 to 6 short bullet points:\n\n') + text.slice(0, 60000), 1500));
    if (!out) return;
    await this.result('Summary', out, [{ label: 'Insert at top', primary: true, run: () => this.applyHTML(Editor.doc.pages[0].id, '<blockquote><b>Summary</b><br>' + esc(out).replace(/\n/g, '<br>') + '</blockquote><p><br></p>', 'prepend') }, { label: 'Copy', run: () => navigator.clipboard && navigator.clipboard.writeText(out) }]);
  },
  async autoFormat() {
    if (!await AI.ensure(Editor.note.locked)) return;
    const html = this.pageHTML(); if (html.replace(/<[^>]+>/g, '').trim().length < 20) return UI.toast('Not enough text on this page');
    const mode = await choose('Auto format', [['headings', 'Headings and bullets'], ['meeting', 'Meeting notes', 'Attendees, discussion, decisions, action items']]);
    const out = await this.run('Formatting', () => AI.call('You reformat notes into clean HTML. Return ONLY an HTML fragment using just h1, h2, h3, p, ul, ol, li, b, i, u, br, table, tr, td. Keep any <img data-blob=...> and <span class="audio-chip" ...> elements exactly as they are. Keep the original wording and language, never add facts.', (mode === 'meeting' ? 'Restructure this into meeting notes with sections such as Summary, Discussion, Decisions and Action items (only sections that have content):\n\n' : 'Add a clear heading structure and turn lists of items into bullet points:\n\n') + html.slice(0, 60000), 4000));
    if (!out) return; const id = this.curPage().id;
    await this.result('Auto format preview', out.replace(/^```html?\s*|```$/g, ''), [{ label: 'Replace page', primary: true, run: () => this.applyHTML(id, out.replace(/^```html?\s*|```$/g, ''), 'replace') }, { label: 'Insert below', run: () => this.applyHTML(id, out.replace(/^```html?\s*|```$/g, ''), 'append') }], true);
  },
  async correct() {
    if (!await AI.ensure(Editor.note.locked)) return;
    const html = this.pageHTML(); if (html.replace(/<[^>]+>/g, '').trim().length < 3) return UI.toast('Nothing to correct');
    const out = await this.run('Checking', () => AI.call('You are a proofreader. Fix spelling, grammar and punctuation only. Do not rephrase or change meaning or language. Return the same HTML with identical tags and attributes (including <img data-blob=...> and audio chips); change only the text. Return ONLY the HTML.', html.slice(0, 60000), 4000));
    if (!out) return; const clean = out.replace(/^```html?\s*|```$/g, ''), id = this.curPage().id;
    await this.result('Corrected text', clean, [{ label: 'Apply to page', primary: true, run: () => this.applyHTML(id, clean, 'replace') }], true);
  },
  async translate() {
    if (!await AI.ensure(Editor.note.locked)) return;
    const html = this.pageHTML(); if (html.replace(/<[^>]+>/g, '').trim().length < 2) return UI.toast('Nothing to translate');
    const c = await AI.cfg(); const lang = await UI.prompt('Translate this page into', c.lang, { ok: 'Translate', placeholder: 'e.g. Malay, Chinese, Spanish' }); if (!lang) return;
    c.lang = lang.trim(); await AI.save();
    const out = await this.run('Translating', () => AI.call('You are a translator. Translate the text content into ' + c.lang + ' and return the same HTML with identical tags and attributes (keep <img data-blob=...> and audio chips). Return ONLY the HTML.', html.slice(0, 60000), 4000));
    if (!out) return; const clean = out.replace(/^```html?\s*|```$/g, ''), id = this.curPage().id;
    await this.result('Translation (' + c.lang + ')', clean, [{ label: 'Replace page', run: () => this.applyHTML(id, clean, 'replace') }, { label: 'Add below', primary: true, run: () => this.applyHTML(id, '<hr>' + clean, 'append') }], true);
  },
  async translatePdf() {
    if (!await AI.ensure(Editor.note.locked)) return;
    const pages = Editor.doc.pages.filter(p => p.srcText && p.srcText.trim());
    const c = await AI.cfg(); const lang = await UI.prompt('Translate PDF text into', c.lang, { ok: 'Translate' }); if (!lang) return; c.lang = lang.trim(); await AI.save();
    if (pages.length > 10 && !await UI.confirm(`This sends ${pages.length} pages to the AI one at a time and may cost noticeably on your API key. Continue?`, 'Translate all')) return;
    let done = 0;
    for (const p of pages) {
      const out = await this.run(`Translating page ${++done} of ${pages.length}`, () => AI.call('You are a translator. Translate the text into ' + c.lang + '. Keep paragraph breaks. Return only the translation.', p.srcText.slice(0, 20000), 4000));
      if (out == null) break;
      await this.applyHTML(p.id, '<blockquote><b>Translation (' + esc(c.lang) + ')</b><br>' + esc(out).replace(/\n/g, '<br>') + '</blockquote>', 'append');
    }
    UI.toast('PDF translation added below each page');
  },
  async solveMath() {
    const l = Editor.layers.find(x => x.hasSelection()) || Editor.layers[Editor.curIndex()];
    const strokes = l && (l.hasSelection() ? l.selected() : l.page.strokes);
    if (!strokes || !strokes.length) return UI.toast('Write a math problem with the pen first (or lasso it)');
    if (!await AI.ensure(Editor.note.locked)) return;
    const out = await this.run('Solving', () => AI.call('You solve handwritten math from an image. Read the problem carefully, show brief clear steps, and end with a line starting "Answer:". Plain text, no markdown. If the writing is unclear, say what you read first.', [AI.imageBlock(HW.canvas(strokes)), { type: 'text', text: 'Solve the math problem in this image.' }], 1500));
    if (!out) return;
    await this.result('Math solution', out, [{ label: 'Insert below as text', primary: true, run: () => this.applyHTML(l.page.id, '<p>' + esc(out).replace(/\n/g, '<br>') + '</p>', 'append') }, { label: 'Copy', run: () => navigator.clipboard && navigator.clipboard.writeText(out) }]);
  },

  /* ---------- AI: rewrite selected text (toolbar sparkle in text mode) ---------- */
  async textMenu() {
    const sel = window.getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const t = Editor.activeEl();
    if (!range || range.collapsed || !t || !t.contains(range.commonAncestorContainer)) {
      return UI.sheet('AI assist', [{ label: 'Select some text to rewrite it', disabled: true }, { divider: true }, { label: 'Summarize note', icon: 'sparkle', onClick: () => this.summarize() }, { label: 'Correct page spelling', icon: 'sparkle', onClick: () => this.correct() }, { label: 'Translate page', icon: 'sparkle', onClick: () => this.translate() }, { label: 'More AI tools…', icon: 'sparkle', onClick: () => this.menu() }]);
    }
    const frag = document.createElement('div'); frag.appendChild(range.cloneContents()); const html = frag.innerHTML;
    const modes = [['fix', 'Fix spelling and grammar', 'Correct the spelling and grammar without changing wording or meaning.'], ['pro', 'Make it professional', 'Rewrite in a clear, professional tone.'], ['casual', 'Make it casual', 'Rewrite in a relaxed, friendly tone.'], ['short', 'Make it shorter', 'Rewrite more concisely, keeping the key points.'], ['long', 'Expand it', 'Expand with a little more detail and clarity, without inventing facts.'], ['tr', 'Translate…', null], ['calc', 'Calculate selected maths (offline)', null]];
    const m = await choose('Rewrite selection', modes.map(([v, l]) => [v, l])); if (!m) return;
    if (m === 'calc') return this.solveText(range, t);
    if (!await AI.ensure(Editor.note.locked)) return;
    let instr = modes.find(x => x[0] === m)[2];
    if (m === 'tr') { const c = await AI.cfg(); const lang = await UI.prompt('Translate selection into', c.lang, { ok: 'Translate' }); if (!lang) return; instr = 'Translate into ' + lang.trim() + '.'; }
    const out = await this.run('Working', () => AI.call('You edit snippets of a note. ' + instr + ' Keep the same language unless told to translate. Return ONLY the edited snippet as inline HTML (b, i, u, a, br allowed), no preamble and no code fences.', html.slice(0, 20000), 2500));
    if (!out) return;
    t.focus(); const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(range);
    document.execCommand('insertHTML', false, SAN.clean(out.replace(/^```html?\s*|```$/g, ''))); Editor.touch();
  },

  /* ---------- transcripts ---------- */
  async transcript(rec) {
    let lines = rec.transcript || [];
    if (!lines.length && window.QuillixNative && QuillixNative.transcribe) {
      const b = await DB.getBlob(rec.blob, Editor.key);
      if (b) { const txt = await this.run('Transcribing', async () => String(await Promise.resolve(QuillixNative.transcribe(await Platform.blobToB64(b), b.type)) || '')); if (txt) { lines = txt.split(/\n+/).filter(Boolean).map(t => ({ t: 0, text: t })); rec.transcript = lines; Editor.touch(); } }
    }
    if (!lines.length) {
      const c = await AI.cfg();
      if (c.sttUrl.trim()) {
        if (!await UI.confirm('Send this recording\'s audio to your transcription service (' + c.sttUrl.replace(/^https?:\/\//, '').split('/')[0] + ')?', 'Transcribe', false, 'Transcribe recording')) return;
        const b = await DB.getBlob(rec.blob, Editor.key);
        if (b) { const segs = await this.run('Transcribing', () => AI.transcribe(b)); if (segs && segs.length) { rec.transcript = lines = segs; Editor.touch(); } }
      }
    }
    if (!lines.length) return UI.modal('No transcript', h('p', 'Nothing was transcribed for this recording. Live transcript is off until you turn it on in Settings › AI assist (Android only; it uses your phone\'s speech service). To transcribe recordings afterwards, set a transcription service in AI assist.'), [{ label: 'OK', primary: true, value: true }]);
    rec.speakers = rec.speakers || {};
    const nameOf = id => id == null ? '' : (rec.speakers[id] || (/^\d+$/.test(id) ? 'Speaker ' + (+id + 1) : /^SPEAKER_(\d+)$/i.test(id) ? 'Speaker ' + (+/(\d+)/.exec(id)[1] + 1) : id));
    const fmt = l => (l.t ? '[' + Editor.fmt(l.t) + '] ' : '') + (l.sp != null ? nameOf(l.sp) + ': ' : '') + l.text, full = () => lines.map(fmt).join('\n');
    const COL = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2'], colOf = id => COL[Math.abs([...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0)) % COL.length];
    const list = h('div.tlines');
    const used = () => [...new Set(lines.map(l => l.sp).filter(x => x != null))];
    const assign = l => {
      const ids = used(), opts = ids.map(id => ({ label: nameOf(id), icon: 'tag', checked: l.sp === id, onClick: () => { l.sp = id; changed(); } }));
      UI.sheet('Who said this?', [...opts, { label: 'New speaker…', icon: 'plus', onClick: async () => { const nm = await UI.prompt('Speaker name', '', { ok: 'Add', placeholder: 'e.g. Sam' }); if (!nm) return; const id = 'u' + Date.now().toString(36); rec.speakers[id] = nm.trim().slice(0, 30); l.sp = id; changed(); } },
        ids.length ? { label: 'Rename a speaker…', icon: 'type', onClick: () => UI.sheet('Rename which speaker?', ids.map(id => ({ label: nameOf(id), onClick: async () => { const nm = await UI.prompt('Rename speaker', nameOf(id), { ok: 'Rename' }); if (nm) { rec.speakers[id] = nm.trim().slice(0, 30); changed(); } } }))) } : null,
        { label: 'Same speaker for all lines below', icon: 'copy', disabled: l.sp == null, onClick: () => { const i = lines.indexOf(l); for (let k = i; k < lines.length; k++) lines[k].sp = l.sp; changed(); } },
        l.sp != null ? { label: 'Remove label', icon: 'x', onClick: () => { delete l.sp; changed(); } } : null].filter(Boolean));
    };
    const draw = () => { list.textContent = ''; for (const l of lines) list.append(h('div.tl', h('button.tline', { onclick: () => { if (l.t) { Editor.playRec(rec.id).then(() => { Editor.audio.currentTime = l.t / 1000; }); } } }, l.t ? h('b', Editor.fmt(l.t)) : null, ' ' + l.text),
      h('button.spk', { title: 'Set speaker', 'aria-label': 'Set speaker', style: l.sp != null ? { background: colOf(l.sp), color: '#fff', borderColor: colOf(l.sp) } : null, onclick: () => assign(l) }, l.sp != null ? nameOf(l.sp) : '+ speaker'))); };
    const changed = () => { Editor.touch(); draw(); }; draw();
    UI.modal('Transcript: ' + rec.name, list, [{ label: 'Close', value: null },
      { label: 'Insert into note', onClick: async c => { c(true); await this.applyHTML(Editor.doc.pages[Editor.curIndex()].id, '<p><b>Transcript: ' + esc(rec.name) + '</b></p><p>' + esc(full()).replace(/\n/g, '<br>') + '</p>', 'append'); } },
      { label: 'Summarize (AI)', primary: true, onClick: async c => { c(true); if (!await AI.ensure(Editor.note.locked)) return; const o = await this.run('Summarizing', () => AI.call('Summarize this spoken transcript into short bullet points and list any action items. Use the same language. Reply with the summary only.', full().slice(0, 60000), 1500)); if (o) this.result('Transcript summary', o, [{ label: 'Insert into note', primary: true, run: () => this.applyHTML(Editor.doc.pages[Editor.curIndex()].id, '<blockquote><b>Summary of ' + esc(rec.name) + '</b><br>' + esc(o).replace(/\n/g, '<br>') + '</blockquote>', 'append') }]); } }]);
  },

  /* ---------- offline equation solving + small helpers ---------- */
  solveText(range0, t0) {
    const s = window.getSelection(), t = t0 || Editor.activeEl();
    const src = (range0 ? range0.toString() : (s.rangeCount && !s.isCollapsed && t && t.contains(s.anchorNode) ? s.toString() : '')).replace(/=\s*$/, '').trim();
    if (!src) return UI.toast('Select an equation in the text first, such as 12*(3+4)');
    const r = MathSolver.evaluate(src); if (!r) return UI.toast('That is not a calculation I can solve offline. Use Solve handwritten math or AI for word problems.', 5000);
    const range = range0 ? range0.cloneRange() : s.getRangeAt(0).cloneRange();
    UI.modal('Result', h('p', { style: { fontSize: '20px' } }, src + ' = ' + r.text), [{ label: 'Close', value: false }, { label: 'Copy', onClick: () => navigator.clipboard && navigator.clipboard.writeText(r.text) },
      { label: 'Insert after', primary: true, onClick: c => { c(true); t.focus(); const g = window.getSelection(); range.collapse(false); g.removeAllRanges(); g.addRange(range); document.execCommand('insertText', false, ' = ' + r.text); Editor.touch(); } }]);
  },
  async suggestTitle() {
    if (!await AI.ensure(Editor.note.locked)) return;
    const text = this.noteText(false); if (text.trim().length < 10) return UI.toast('Write a little more first');
    const out = await this.run('Thinking of a title', () => AI.call('You write short note titles. Reply with the title only: at most 8 words, no quotes, same language as the note.', text.slice(0, 8000), 40));
    if (!out) return; const t = out.replace(/^["'“”]+|["'“”.]+$/g, '').slice(0, 120);
    await this.result('Suggested title', t, [{ label: 'Use as title', primary: true, run: () => { Editor.$title.value = t; Editor.touch(); UI.toast('Title set'); } }]);
  },
  /* text from an image inside the note (AI vision when set up and allowed, otherwise offline OCR) */
  async imageText(img) {
    try {
      const b = img.dataset.blob && await DB.getBlob(img.dataset.blob, Editor.key); if (!b) return UI.toast('Image data is missing');
      const text = await this.run('Reading text from image', () => HW.recognizeBlob(b)); if (text == null) return;
      if (!text.trim()) return UI.toast('No text found in that image');
      await this.result('Text from image', text.trim(), [{ label: 'Insert below', primary: true, run: () => this.applyHTML(Editor.doc.pages[Editor.curIndex()].id, '<p>' + esc(text.trim()).replace(/\n/g, '<br>') + '</p>', 'append') }, { label: 'Copy', run: () => navigator.clipboard && navigator.clipboard.writeText(text.trim()) }]);
    } catch (e) { UI.toast(e.message || String(e), 6000); }
  },

  /* ---------- straighten handwriting (local, no AI) ---------- */
  alignInk() {
    const l = Editor.layers.find(x => x.hasSelection()) || Editor.layers[Editor.curIndex()]; if (!l) return;
    const list = (l.hasSelection() ? l.selected() : l.page.strokes).filter(s => InkTools.isPen(s.tool) && s.tool !== 'highlighter' && !s.shape);
    if (list.length < 3) return UI.toast('Write a line or two first');
    const info = list.map(s => { const b = Geo.bbox(s.pts); return { s, cx: (b[0] + b[2]) / 2, top: b[1], bot: b[3], h: Math.max(1, b[3] - b[1]) }; }).sort((a, b) => a.cx - b.cx);
    const hs = info.map(i => i.h).sort((a, b) => a - b), medH = Math.max(6, hs[Math.floor(hs.length / 2)]), tol = Math.max(14, 0.9 * medH);
    const fit = items => {                                   // least-squares line through the baselines (bottom of each stroke)
      const n = items.length, mx = items.reduce((a, i) => a + i.cx, 0) / n, my = items.reduce((a, i) => a + i.bot, 0) / n;
      let num = 0, den = 0; for (const i of items) { num += (i.cx - mx) * (i.bot - my); den += (i.cx - mx) ** 2; }
      return { mx, my, slope: den > 1 ? num / den : 0 };
    };
    // Walk left to right; each stroke joins the line whose baseline (extended along its own tilt) passes closest to it.
    const lines = [];
    for (const it of info) {
      let best = null, bd = 1e9;
      for (const L of lines) {
        const last = L.items[L.items.length - 1]; let pred = last.bot;
        if (L.items.length >= 3) { const f = fit(L.items); pred = f.my + f.slope * (it.cx - f.mx); }
        const d = Math.abs(it.bot - pred); if (d < tol && d < bd) { best = L; bd = d; }
      }
      if (best) best.items.push(it); else lines.push({ items: [it] });
    }
    const items = [];
    for (const L of lines) {
      if (L.items.length < 3) continue;
      const f = fit(L.items); if (Math.abs(Math.atan(f.slope)) * 57.3 > 25) continue;
      const adj = L.items.map(it => ({ it, dy: -f.slope * (it.cx - f.mx) }));            // remove the tilt of the whole line
      const lvl = adj.map(a => a.it.bot + a.dy).sort((a, b) => a - b), med = lvl[Math.floor(lvl.length / 2)];
      for (const a of adj) {
        const dev = med - (a.it.bot + a.dy);
        if (Math.abs(dev) < 0.5 * medH) a.dy += dev * 0.7;                               // pull wobbly letters toward the baseline (descenders are left alone)
        if (Math.abs(a.dy) > 0.6) items.push({ id: a.it.s.id, before: { pts: a.it.s.pts.map(p => p.slice()) }, after: { pts: a.it.s.pts.map(p => [p[0], Math.round((p[1] + a.dy) * 10) / 10, p[2]]) } });
      }
    }
    if (!items.length) return UI.toast('Your handwriting is already straight');
    const cmd = { page: l.page.id, kind: 'xform', items }; l.applyCmd(cmd, false); Editor.pushCmd(cmd); UI.toast('Straightened ' + items.length + ' strokes');
  },
  inkMenu() {
    UI.sheet('Handwriting tools', [{ label: 'Convert to text', icon: 'scan', sub: 'Select with the lasso to convert part of a page', onClick: () => Editor.convertInk() },
      { label: 'Straighten handwriting', icon: 'alignL', sub: 'Levels lines and baselines', onClick: () => this.alignInk() },
      { label: 'Solve math (AI)', icon: 'sparkle', onClick: () => this.solveMath() }, { label: 'AI settings', icon: 'settings', onClick: () => AI.settings() }]);
  },
};

/* ---------------- note covers ---------------- */
/* ---------------- Editor extras: live speech transcript while recording, audio import ---------------- */
Object.assign(Editor, {
  startSpeech(r) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return;
    try {
      const sr = new SR(); sr.continuous = true; sr.interimResults = false; sr.lang = navigator.language || 'en-US';
      sr.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { const t = e.results[i][0].transcript.trim(); if (t) r.transcript.push({ t: Math.max(0, Math.round(this.recTime() || 0)), text: t }); } };
      sr.onend = () => { if (this.rec === r && r.pAt == null) { try { sr.start(); } catch (e) { /* ignore */ } } };
      sr.onerror = () => { };
      sr.start(); r.sr = sr;
    } catch (e) { /* speech recognition unavailable */ }
  },
  stopSpeech(r) { if (r.sr) { try { r.sr.stop(); } catch (e) { /* ignore */ } r.sr = null; } },
  async importAudio(file) {
    if (!file || !file.type.startsWith('audio/')) return UI.toast('Choose an audio file');
    const fname = file.name || 'Audio'; file = await DB.mem(file); const id = await this.putBlob(file, 'rec'); const url = URL.createObjectURL(file);
    const dur = await new Promise(res => { const a = new Audio(); a.onloadedmetadata = () => res(isFinite(a.duration) ? a.duration * 1000 : 0); a.onerror = () => res(0); a.src = url; setTimeout(() => res(0), 4000); }); URL.revokeObjectURL(url);
    const rec = { id, blob: id, dur: Math.round(dur), name: fname.replace(/\.\w+$/, '').slice(0, 40) || 'Audio', created: Date.now(), imported: true };
    this.doc.recordings.push(rec);
    const t = this.activeEl(); if (t) { const d = document.createElement('div'); d.innerHTML = `<span class="audio-chip" contenteditable="false" data-rec="${id}">▶ ${this.fmt(rec.dur)} ${esc(rec.name)}</span>`; t.appendChild(d); }
    this.touch(); UI.toast('Audio added to the note');
  },
});
