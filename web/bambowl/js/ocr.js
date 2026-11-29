/* Offline photo-to-text (Tesseract.js 5, English). Everything runs on the device; the engine loads on first use. */
var OCR = (function () {
  var worker = null, loading = null, progressCb = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = src; s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load the text reader.')); };
      document.head.appendChild(s);
    });
  }
  function abs(p) { return new URL(p, location.href).href; }

  function getWorker() {
    if (worker) return Promise.resolve(worker);
    if (loading) return loading;
    loading = (window.Tesseract ? Promise.resolve() : loadScript('vendor/tesseract/tesseract.min.js')).then(function () {
      return Tesseract.createWorker('eng', 1, {
        workerPath: abs('vendor/tesseract/worker.min.js'),
        corePath: abs('vendor/tesseract/tesseract-core-simd-lstm.wasm.js'),
        langPath: abs('vendor/tesseract/lang'),
        gzip: false,
        workerBlobURL: false,
        logger: function (m) { if (progressCb && m.status === 'recognizing text') progressCb(m.progress); },
      });
    }).then(function (w) { worker = w; loading = null; return w; }, function (e) { loading = null; throw e; });
    return loading;
  }

  /* scale to a size OCR handles well and boost contrast (phone photos of cookbook pages are often dim) */
  function prepare(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        var x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
        var im = x.getImageData(0, 0, c.width, c.height), d = im.data, lo = 255, hi = 0, i, l;
        for (i = 0; i < d.length; i += 16) { l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; if (l < lo) lo = l; if (l > hi) hi = l; }
        var span = Math.max(40, hi - lo);
        for (i = 0; i < d.length; i += 4) { l = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] - lo) / span * 255; d[i] = d[i + 1] = d[i + 2] = l < 0 ? 0 : l > 255 ? 255 : l; }
        x.putImageData(im, 0, 0);
        resolve(c);
      };
      img.onerror = function () { reject(new Error('That image could not be opened.')); };
      img.src = dataUrl;
    });
  }

  /* dataUrl -> recognised text. onProgress(0..1) while reading. */
  function read(dataUrl, onProgress) {
    progressCb = onProgress || null;
    return Promise.all([getWorker(), prepare(dataUrl)]).then(function (r) {
      return r[0].recognize(r[1]);
    }).then(function (res) {
      progressCb = null;
      return (res.data.text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }, function (e) { progressCb = null; throw e; });
  }

  return { read: read };
})();
