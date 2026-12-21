/* NX Awaaz — Nirav AI ke andar ki awaaz.
   Yeh wahi awaaz hai jo NX Auction game me hai: Piper neural TTS,
   voice "hi_IN-priyamvada-medium". Sab kuch phone par hi chalta hai,
   koi server, koi key nahi. Pehli baar model download hota hai, phir
   phone me save rehta hai. */
(function () {
  'use strict';
  var SELF = (document.currentScript && document.currentScript.src) || location.href;
  var BASE = SELF.replace(/[^/]*$/, '');
  var CACHE = 'nx-tts-v3';
  var FILES = {
    ort: BASE + 'nx-ort.min.mjs',
    phonJs: BASE + 'nx-phonemize.js',
    phonWasm: BASE + 'nx-phonemize.wasm',
    phonData: BASE + 'nx-phonemize.data',
    model: BASE + 'nx-voice-v1.onnx',
    modelJson: BASE + 'nx-voice.onnx.json'
  };
  var WEIGHTS = { model: 19329007, phonData: 18077249, ortWasm: 11246032, rest: 2000000 };
  var TOTAL = WEIGHTS.model + WEIGHTS.phonData + WEIGHTS.ortWasm + WEIGHTS.rest;

  var S = { ready: false, loading: null, done: 0, err: null, cfg: null, ort: null, session: null, phon: null, _cb: null };

  function haveCache() { try { return typeof caches !== 'undefined' && !!caches.open; } catch (e) { return false; } }

  function grab(url, weight, onTick) {
    return (async function () {
      var hit = null;
      if (haveCache()) { try { var c = await caches.open(CACHE); hit = await c.match(url); } catch (e) { hit = null; } }
      if (hit && hit.ok) { S.done += weight; onTick && onTick(); return hit; }
      var resp = await fetch(url, { cache: 'force-cache' });
      if (!resp.ok) throw new Error('load fail ' + resp.status + ' ' + url);
      var body = resp.body, buf = null, got = 0;
      if (body && body.getReader) {
        var rd = body.getReader(), parts = [];
        for (; ;) {
          var st = await rd.read();
          if (st.done) break;
          parts.push(st.value);
          got += st.value.length;
          if (onTick) { S.done = Math.min(S.done + st.value.length, TOTAL); onTick(); }
        }
        var all = new Uint8Array(got), off = 0;
        for (var i = 0; i < parts.length; i++) { all.set(parts[i], off); off += parts[i].length; }
        buf = all;
      } else {
        buf = new Uint8Array(await resp.arrayBuffer());
        if (onTick) { S.done += weight; onTick(); }
      }
      if (haveCache()) {
        try {
          var c2 = await caches.open(CACHE);
          await c2.put(url, new Response(buf, { headers: { 'Content-Type': resp.headers.get('Content-Type') || 'application/octet-stream' } }));
        } catch (e) { }
      }
      if (got && got !== weight) S.done += Math.max(0, weight - got);
      return new Response(buf, { headers: { 'Content-Type': resp.headers.get('Content-Type') || 'application/octet-stream' } });
    })();
  }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (window.createPiperPhonemize) return res();
      var s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('script fail ' + src)); };
      document.head.appendChild(s);
    });
  }

  // ---- Hinglish (roman) -> Devanagari ----
  // Piper ki Hindi awaaz Devanagari text ko sahi bolti hai; roman Hinglish ko nahi.
  // Isliye bolne se pehle text ko Devanagari me badalte hain.
  var TCACHE = {};
  try { TCACHE = JSON.parse(localStorage.getItem('nx_dev_cache') || '{}') || {}; } catch (e) { TCACHE = {}; }
  var tcN = 0;
  function tcSave() { try { localStorage.setItem('nx_dev_cache', JSON.stringify(TCACHE)); } catch (e) { } }

  function ruleDev(w) {
    var C = [['chh', '\u091B'], ['shh', '\u0937'], ['kh', '\u0916'], ['gh', '\u0918'], ['ch', '\u091A'], ['jh', '\u091D'],
      ['th', '\u0925'], ['dh', '\u0927'], ['ph', '\u092B'], ['bh', '\u092D'], ['sh', '\u0936'], ['zh', '\u091D'],
      ['tt', '\u091F'], ['dd', '\u0921'], ['nn', '\u0928'], ['mm', '\u092E'], ['ll', '\u0932'], ['rr', '\u0930'],
      ['pp', '\u092A'], ['bb', '\u092C'], ['kk', '\u0915'], ['gg', '\u0917'], ['jj', '\u091C'], ['ck', '\u0915'],
      ['ng', '\u0902\u0917'], ['qu', '\u0915\u094D\u0935'], ['x', '\u0915\u094D\u0938'], ['z', '\u091C\u093C'],
      ['f', '\u092B\u093C'], ['v', '\u0935'], ['w', '\u0935'], ['y', '\u092F'], ['c', '\u0915'], ['k', '\u0915'],
      ['g', '\u0917'], ['j', '\u091C'], ['t', '\u0924'], ['d', '\u0926'], ['n', '\u0928'], ['p', '\u092A'],
      ['b', '\u092C'], ['m', '\u092E'], ['r', '\u0930'], ['l', '\u0932'], ['s', '\u0938'], ['h', '\u0939'], ['q', '\u0915']];
    var V = { 'aa': '\u093E', 'ai': '\u0948', 'au': '\u094C', 'ee': '\u0940', 'ii': '\u0940', 'oo': '\u0942', 'uu': '\u0942', 'ou': '\u094C', 'oa': '\u094B', 'ea': '\u0940', 'a': '', 'i': '\u093F', 'u': '\u0941', 'e': '\u0947', 'o': '\u094B' };
    var IND = { 'aa': '\u0906', 'ai': '\u0910', 'au': '\u0914', 'ee': '\u0908', 'ii': '\u0908', 'oo': '\u090A', 'uu': '\u090A', 'ou': '\u0914', 'oa': '\u0913', 'ea': '\u0908', 'a': '\u0905', 'i': '\u0907', 'u': '\u0909', 'e': '\u090F', 'o': '\u0913' };
    var out = '', i = 0, lastWasCons = false, lower = w.toLowerCase();
    while (i < lower.length) {
      var hit = null, hitLen = 0;
      for (var k = 0; k < C.length; k++) { if (lower.substr(i, C[k][0].length) === C[k][0]) { hit = C[k][1]; hitLen = C[k][0].length; break; } }
      if (hit) { out += hit; i += hitLen; lastWasCons = true; continue; }
      var vh = null, vLen = 0;
      for (var vk in V) { if (vh === null && lower.substr(i, vk.length) === vk) { vh = vk; vLen = vk.length; } }
      if (vh) {
        if (lastWasCons) out += V[vh]; else out += IND[vh];
        i += vLen; lastWasCons = false; continue;
      }
      out += w[i]; i++;
      lastWasCons = false;
    }
    return out;
  }

  var PRE = [
    [/\bNirav\s+AI\b/gi, '\u0928\u0940\u0930\u0935 \u090F\u0906\u0908'],
    [/\bNirav\b/gi, '\u0928\u0940\u0930\u0935'],
    [/\bNX\b/gi, '\u090F\u0928\u090F\u0915\u094D\u0938'],
    [/\bAI\b/gi, '\u090F\u0906\u0908'],
    [/\bAPK\b/gi, '\u090F\u092A\u0940\u0915\u0947'],
    [/\bYouTube\b/gi, '\u092F\u0942\u091F\u094D\u092F\u0942\u092C'],
    [/\bWhatsApp\b/gi, '\u0935\u094D\u0939\u093E\u091F\u094D\u0938\u090F\u092A'],
    [/\bInstagram\b/gi, '\u0907\u0902\u0938\u094D\u091F\u093E\u0917\u094D\u0930\u093E\u092E']
  ];

  function devOf(word) {
    if (TCACHE[word]) return Promise.resolve(TCACHE[word]);
    var url = 'https://inputtools.google.com/request?itc=hi-t-i0-und&num=1&cp=0&cs=1&ie=utf-8&oe=utf-8&text=' + encodeURIComponent(word);
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { try { ctl && ctl.abort(); } catch (e) { } }, 3500);
    return fetch(url, ctl ? { signal: ctl.signal } : {})
      .then(function (r) { return r.json(); })
      .then(function (j) {
        clearTimeout(tm);
        if (j && j[0] === 'SUCCESS' && j[1] && j[1][0] && j[1][0][1] && j[1][0][1][0]) {
          var out = j[1][0][1][0];
          if (!/\s/.test(out)) {
            TCACHE[word] = out;
            if (++tcN % 5 === 0) tcSave();
            return out;
          }
        }
        return ruleDev(word);
      })
      .catch(function () { clearTimeout(tm); return ruleDev(word); });
  }

  function toDev(text) {
    for (var i = 0; i < PRE.length; i++) text = text.replace(PRE[i][0], PRE[i][1]);
    var re = /[A-Za-z][A-Za-z0-9'\u2019\-]*/g, m, words = [], seen = {};
    while ((m = re.exec(text))) { if (!seen[m[0]] && !TCACHE[m[0]]) { seen[m[0]] = 1; words.push(m[0]); } }
    if (!words.length) return Promise.resolve(text);
    var idx = 0;
    var worker = function () {
      if (idx >= words.length) return Promise.resolve();
      var w = words[idx++];
      return devOf(w).then(worker);
    };
    var lanes = [];
    for (var k = 0; k < 4 && k < words.length; k++) lanes.push(worker());
    return Promise.all(lanes).then(function () {
      tcSave();
      var out = '', pos = 0;
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        out += text.slice(pos, m.index) + (TCACHE[m[0]] || ruleDev(m[0]));
        pos = m.index + m[0].length;
      }
      return out + text.slice(pos);
    });
  }

  function wav(pcm, sr) {
    var n = pcm.length, ab = new ArrayBuffer(44 + n * 2), v = new DataView(ab);
    var w = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    var o = 44;
    for (var i = 0; i < n; i++) {
      var x = pcm[i];
      if (x > 1) x = 1; else if (x < -1) x = -1;
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      o += 2;
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  function ensure(onTick) {
    if (S.ready) { onTick && onTick(1); return Promise.resolve(true); }
    if (S.loading) { if (onTick) S.loading.tick = onTick; return S.loading.p; }
    S.done = 0; S.err = null;
    var tick = function () {
      var p = Math.min(0.99, S.done / TOTAL);
      if (S.loading && S.loading.tick) S.loading.tick(p);
    };
    S.loading = { tick: onTick, p: null };
    S.loading.p = (async function () {
      var jsonResp = await grab(FILES.modelJson, 4000, null);
      S.cfg = await jsonResp.json();
      var ortMod = await import(FILES.ort);
      var ort = (ortMod && ortMod.env) ? ortMod : (ortMod.default || ortMod);
      ort.env.wasm.numThreads = 1;
      try { ort.env.wasm.simd = true; } catch (e) { }
      ort.env.wasm.wasmPaths = BASE;
      S.ort = ort;

      await loadScript(FILES.phonJs);
      var pw = await grab(FILES.phonWasm, 640000, tick);
      var pd = await grab(FILES.phonData, WEIGHTS.phonData, tick);
      var pwUrl = URL.createObjectURL(await pw.blob());
      var pdUrl = URL.createObjectURL(await pd.blob());
      var mod = await new Promise(function (res, rej) {
        try {
          window.createPiperPhonemize({
            print: function (t) { if (S._cb) { var cb = S._cb; S._cb = null; try { cb(JSON.parse(t)); } catch (e) { rej(e); } } },
            printErr: function (t) { if (S._cb) { S._cb = null; rej(new Error('phonemize: ' + t)); } },
            locateFile: function (u) {
              if (/\.wasm$/.test(u)) return pwUrl;
              if (/\.data$/.test(u)) return pdUrl;
              return u;
            }
          }).then(res, rej);
        } catch (e) { rej(e); }
      });
      S.phon = mod;

      var mResp = await grab(FILES.model, WEIGHTS.model, tick);
      var mBuf = await mResp.arrayBuffer();
      S.session = await ort.InferenceSession.create(mBuf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      S.ready = true;
      S.done = TOTAL;
      if (S.loading.tick) S.loading.tick(1);
      return true;
    })().catch(function (e) {
      S.err = e; S.loading = null; throw e;
    });
    return S.loading.p;
  }

  function phonemize(text) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { S._cb = null; rej(new Error('phonemize timeout')); }, 20000);
      S._cb = function (data) { clearTimeout(t); res(data); };
      try {
        S.phon.callMain(['-l', (S.cfg.espeak && S.cfg.espeak.voice) || 'hi', '--input', JSON.stringify([{ text: text }]), '--espeak_data', '/espeak-ng-data']);
      } catch (e) { clearTimeout(t); S._cb = null; rej(e); }
    });
  }

  async function synth(text) {
    await ensure();
    var spoken = text;
    try { spoken = await toDev(text); } catch (e) { spoken = text; }
    var data = await phonemize(spoken);
    var ids = data.phoneme_ids || [];
    if (!ids.length) throw new Error('no phonemes');
    var ort = S.ort;
    var n = ids.length;
    var big = new BigInt64Array(n);
    for (var i = 0; i < n; i++) big[i] = BigInt(ids[i]);
    var inf = S.cfg.inference || {};
    var feeds = {
      input: new ort.Tensor('int64', big, [1, n]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(n)])),
      scales: new ort.Tensor('float32', Float32Array.from([
        inf.noise_scale == null ? 0.667 : inf.noise_scale,
        inf.length_scale == null ? 1 : inf.length_scale,
        inf.noise_w == null ? 0.8 : inf.noise_w
      ]))
    };
    if (S.cfg.num_speakers > 1 && S.cfg.speaker_id_map) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(0)]));
    }
    var out = await S.session.run(feeds);
    var key = Object.keys(out)[0];
    var pcm = out[key].data;
    var sr = (S.cfg.audio && S.cfg.audio.sample_rate) || 22050;
    return { blob: wav(pcm, sr), ms: Math.round(pcm.length / sr * 1000), dev: spoken };
  }

  window.NXAwaaz = {
    get ready() { return S.ready; },
    get error() { return S.err ? String(S.err.message || S.err) : ''; },
    totalMB: Math.round(TOTAL / 1048576),
    ensure: ensure,
    synth: synth,
    toDev: toDev
  };
})();
