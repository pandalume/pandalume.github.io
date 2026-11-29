/* Hands-free cooking mode: switch it on with the microphone button in cooking mode, then say "next", "back",
   "repeat", "ingredients", "start timer", "stop timer" or "stop listening". Each step is read aloud when it appears,
   and finished timers are announced. It listens only while cooking mode is open and Bambowl is on screen; the phone's
   own speech service does the listening and talking (Native.voice), nothing is recorded or sent to Bambowl.
   The choice is remembered on this phone, so cooking mode starts hands-free next time. */
var HandsFree = (function () {
  var KEY = 'bambowl_handsfree';
  var on = false, acted = false, $ = function (id) { return document.getElementById(id); };
  var HINT = 'Say “next”, “back”, “repeat”, “ingredients” or “start timer”';
  /* a Chinese recipe is read aloud and listened for in Chinese (the app's own words stay English on screen) */
  var zh = false;
  var ZH = { hint: '说“下一步”、“上一步”、“重复”、“材料”或“开始计时”',
             step: function (n, of) { return '第' + n + '步，共' + of + '步。'; }, last: '这是最后一步。', wasLast: '已经是最后一步了。做好后请点“完成”。',
             first: '这是第一步。', need: '需要：', noIng: '没有列出材料。', timer: function (t) { return '计时开始：' + t + '。'; }, noTime: '这一步没有时间。',
             off: '已关闭免提。', done: function (l, s) { return '计时结束：' + l + '，' + s + '。'; } };
  var COMMANDS_ZH = [
    ['off', /(关闭|关掉|停止)(免提|语音|聆听)|别听了/],
    ['stopTimer', /(停止|取消|关掉|关闭).*(计时|闹钟|铃)|^(好的?|停|停止)$/],
    ['timer', /(开始|启动|设置?).*(计时|定时|倒计时)|^计时$/],
    ['ingredients', /材料|食材|配料|需要什么/],
    ['back', /上一步|返回|后退|回去|前一步/],
    ['next', /下一步|下一个|继续|好了|完成了|做好了/],
    ['repeat', /重复|再说一遍|再读一遍|再来一遍|什么/]
  ];

  /* what was said -> a command (the first match across the phone's guesses wins) */
  var COMMANDS = [
    ['off', /\b(stop listening|hands[- ]?free off|turn (it )?off|stop hands[- ]?free)\b/],
    ['stopTimer', /\b(stop|cancel|dismiss|silence)\b.*\b(timer|alarm|beeping)s?\b|^(ok(ay)?|stop)$/],
    ['timer', /\b(start|set|begin)\b.*\b(timer|time her|timor|time)\b|^(timer|time her)$|\bstart (the )?(clock|countdown)\b/],
    ['ingredients', /\bingredients?\b|\bin ?greedy|\bwhat do i need\b/],
    ['back', /\b(back|bag|beck|previous|go back|last step|before)\b/],
    ['next', /\b(next|nest|necks|nex|text|forward|continue|done|finished|ready)\b/],
    ['repeat', /\b(repeat|repeats|again|say that|read (it|that|again)|what was that|pardon)\b/]
  ];
  function command(texts) {
    for (var t = 0; t < texts.length; t++) {
      var said = String(texts[t] || '').toLowerCase().replace(/[.,!?]/g, '').trim();
      for (var c = 0; c < COMMANDS.length; c++) if (COMMANDS[c][1].test(said)) return { cmd: COMMANDS[c][0], said: said };
      var z = said.replace(/[。，！？\s]/g, '');
      for (var k = 0; k < COMMANDS_ZH.length; k++) if (COMMANDS_ZH[k][1].test(z)) return { cmd: COMMANDS_ZH[k][0], said: said };
    }
    return null;
  }

  function status(text, live) {
    var bar = $('cook-voice-bar'); if (!bar) return;
    bar.hidden = !on;
    bar.innerHTML = '<span class="dot' + (live ? ' live' : '') + '"></span><span>' + escapeHtml(text || (zh ? ZH.hint : HINT)) + '</span>';
  }
  function button() {
    var b = $('cook-voice'); if (!b) return;
    b.hidden = !Native.isWebApp && !Native.voice.available();              // the web app shows it, and says why it can't listen
    b.classList.toggle('na', !Native.voice.available());
    b.classList.toggle('on', on);
    b.setAttribute('aria-label', on ? 'Turn hands-free off' : 'Hands-free: control by voice');
  }
  function remember(v) { try { localStorage.setItem(KEY, v ? '1' : ''); } catch (e) { /* private mode */ } }
  function wanted() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }

  function start(quiet) {
    if (!Native.voice.available()) { if (!quiet) toast('This browser can\u2019t listen. Hands-free works in Chrome, Edge or the Bambowl app.'); return; }
    zh = Cook.lang && Cook.lang() === 'zh'; Native.voice.lang(zh ? 'zh-CN' : '');
    on = true; button(); status('Starting…');
    Native.voice.start();
    if (!quiet) { remember(true); readStep(); }
  }
  function stop(forget) {
    if (!on) return;
    on = false; button(); status();
    Native.voice.stop();
    if (forget) remember(false);
  }
  function say(text) { if (on && text) Native.voice.speak(text); }
  function readStep() {
    var s = Cook.now(); if (!s) return;
    say(zh ? ZH.step(s.n, s.of) + s.text + (s.last ? '。' + ZH.last : '') : 'Step ' + s.n + ' of ' + s.of + '. ' + s.text + (s.last ? '. That’s the last step.' : ''));
  }

  function act(c) {
    status('Heard: “' + c.said + '”', true);
    if (c.cmd === 'off') { Native.voice.speak(zh ? ZH.off : 'Hands-free off.'); setTimeout(function () { stop(true); }, 50); toast('Hands-free is off'); return; }
    if (c.cmd === 'next') { if (Cook.now() && Cook.now().last) say(zh ? ZH.wasLast : 'That was the last step. Tap Done when you’re finished.'); else Cook.go(1); return; }
    if (c.cmd === 'back') { if (Cook.now() && Cook.now().n === 1) say(zh ? ZH.first : 'This is the first step.'); else Cook.go(-1); return; }
    if (c.cmd === 'repeat') { readStep(); return; }
    if (c.cmd === 'ingredients') { var list = Cook.showIngredients(); say(list.length ? (zh ? ZH.need + list.join('。') : 'You need: ' + list.join('. ')) : zh ? ZH.noIng : 'No ingredients are listed.'); return; }
    if (c.cmd === 'timer') { var t = Cook.startStepTimer(); say(t ? (zh ? ZH.timer(t) : 'Timer started: ' + t + '.') : zh ? ZH.noTime : 'There’s no time in this step.'); return; }
    if (c.cmd === 'stopTimer') { var n = Cook.stopRinging(); Native.voice.stopSpeaking(); if (!n) status(); return; }
  }

  window.__bambowlVoice = function (e) {
    if (e && e.type === 'voices') { var w = Native._voicesWait; Native._voicesWait = null; if (w) w(e.list || []); return; }
    if (!e || !on && e.type !== 'denied') return;
    if (e.type === 'listening') { acted = false; status(null, true); }
    else if (e.type === 'partial' || e.type === 'heard') {      // act as soon as a command is clear, once per phrase
      if (acted) return;
      var c = command(e.texts || []);
      if (c && e.type === 'partial' && !/^(next|back|repeat|ingredients)$/.test(c.cmd)) return;   // "stop…" may become "stop listening"
      if (c) { acted = true; act(c); }
    }
    else if (e.type === 'denied') { stop(true); toast(Native.isWindows ? 'Hands-free needs a microphone. Plug one in, or allow it in Windows Settings › Privacy & security › Microphone.' : 'Hands-free needs the microphone. Allow it in Android Settings › Apps › Bambowl › Permissions to use it.'); }
    else if (e.type === 'error') { stop(false); toast(Native.isWindows ? 'Windows speech recognition isn’t answering. Hands-free is off for now.' : 'Your phone’s speech service isn’t answering. Hands-free is off for now.'); }
    else if (e.type === 'noLang') toast(Native.isWindows ? 'This PC has no Chinese speech installed, so steps are read and heard in English. Add Chinese in Windows Settings › Time & language › Speech.' : 'Your phone has no Chinese voice installed, so steps are read with its usual voice. Add one in Android Settings › Text-to-speech.');
    else if (e.type === 'noSpeech') toast(Native.isWindows ? 'This PC can’t read text aloud. Voice commands still work.' : 'Your phone can’t read text aloud. Voice commands still work.');
  };

  return {
    /* cooking mode calls these */
    opened: function () { button(); status(); if (wanted()) { start(true); setTimeout(readStep, 300); } },
    closed: function () { stop(false); Native.voice.lang(''); },
    stepShown: function () { if (on) readStep(); },
    timerDone: function (label, step) { say(zh ? ZH.done(label, step) : 'Timer done: ' + label + ', ' + step + '.'); },
    toggle: function () { if (on) stop(true); else start(false); },
    isOn: function () { return on; },
    _command: command
  };
})();
