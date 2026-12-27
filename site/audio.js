// Synthesized tower bells: true-harmonic (Simpson) tuning ratios, synthesized; not a recording.
// Each bell is rendered once into a plain Float32Array (no AudioContext needed, so it can happen before
// any gesture and in node), then played as AudioBuffers scheduled on the AudioContext clock.
'use strict';
(function (root) {
  const RATE = 44100;                 // render rate; AudioBufferSourceNode resamples to the device rate
  const SECONDS = 3.2, FADE = 0.7;    // buffer length and the raised-cosine fade at its end
  const MIN_BLOW_SECONDS = 0.08;      // fastest tempo the page offers
  const MASTER_GAIN = 0.22;           // before the compressor; tests/test_site.py mixes rows with it
  const TENOR_NOMINAL = 523.25;       // bell 8; the others form a major scale above it
  const SEMITONES = [12, 11, 9, 7, 5, 4, 2, 0];
  // [ratio to the prime, amplitude, decay time constant in seconds for the tenor, doublet split in Hz]
  // Hum, prime, tierce, quint and nominal follow the true-harmonic ratios. The two upper partials,
  // near 3 and 4 times the prime (superquint and octave nominal), are approximate.
  // Hum and tierce are split into two slightly detuned components, which beat slowly as real bells do.
  const PARTIALS = [
    [0.5, 0.19, 2.6, 0.7], // hum (longest)
    [1.0, 0.16, 1.9, 0],   // prime
    [1.2, 0.17, 1.5, 1.1], // tierce
    [1.5, 0.06, 0.9, 0],   // quint
    [2.0, 0.29, 1.1, 0],   // nominal (strike note)
    [3.0, 0.07, 0.45, 0],  // superquint, approximate
    [4.0, 0.035, 0.28, 0]  // octave nominal, approximate (shortest)
  ];

  function nominal(bell) { return TENOR_NOMINAL * Math.pow(2, SEMITONES[bell - 1] / 12); }

  // Pure function: bell 1 (treble, highest) .. 8 (tenor) -> mono Float32Array at sampleRate.
  function renderBell(bell, sampleRate) {
    const sr = sampleRate || RATE, n = Math.round(SECONDS * sr), out = new Float32Array(n);
    const prime = nominal(bell) / 2, size = Math.sqrt(TENOR_NOMINAL / nominal(bell)); // small bells ring shorter
    const comps = [];
    PARTIALS.forEach(([ratio, amp, tau, split], i) => {
      const f = prime * ratio, t = tau * size;
      const beat = split ? split * (0.85 + 0.05 * bell) : 0;     // 0.6 Hz to 1.8 Hz, a little different per bell
      const parts = beat ? [[f - beat / 2, amp * 0.55], [f + beat / 2, amp * 0.45]] : [[f, amp]];
      for (const [hz, a] of parts) comps.push({ hz, a, t, attack: i === 0 ? 0.012 : 0.002, ph: 0.37 * (i + 1) * bell });
    });
    for (const c of comps) {
      // rotating phasor instead of Math.sin per sample: cheap enough to render all eight bells in a few frames
      const w = 2 * Math.PI * c.hz / sr, cw = Math.cos(w), sw = Math.sin(w), d = Math.exp(-1 / (c.t * sr));
      let x = Math.cos(c.ph), y = Math.sin(c.ph), env = c.a;
      const na = Math.max(1, Math.round(c.attack * sr));
      for (let k = 0; k < n; k++) {
        out[k] += y * env * (k < na ? k / na : 1);
        const x2 = x * cw - y * sw; y = x * sw + y * cw; x = x2;
        env *= d;
      }
    }
    // clapper: about 15 ms of soft, band-limited noise from a fixed-seed generator (same every time)
    let s = 2463534242 ^ (bell * 2654435761), lp = 0, hp = 0, prev = 0;
    const nn = Math.round(0.015 * sr), cut = Math.exp(-2 * Math.PI * 3000 / sr);
    for (let k = 0; k < nn; k++) {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      const white = ((s >>> 0) / 4294967296) * 2 - 1;
      lp = lp * cut + white * (1 - cut);                 // low-pass near 3 kHz
      hp = 0.97 * (hp + lp - prev); prev = lp;           // remove the lowest frequencies and any offset
      out[k] += hp * 0.5 * Math.exp(-k / (0.004 * sr));
    }
    const fade = Math.round(FADE * sr);
    for (let k = n - fade; k < n; k++) out[k] *= 0.5 + 0.5 * Math.cos(Math.PI * (k - (n - fade)) / fade);
    return out;
  }

  const api = { renderBell, MIN_BLOW_SECONDS, MASTER_GAIN, RATE, nominal };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- browser player ----------
  const LOOKAHEAD = 0.3;
  const pcm = new Array(8).fill(null);          // Float32Arrays, prepared before any gesture
  let ctx = null, master = null, bufs = new Array(8).fill(null), timer = 0, raf = 0, run = null;
  const subs = [];                              // onStrike subscribers
  const BURST = 3;                              // after a stall, report only the newest few blows
  const settings = { tempo: 0.10, volume: 0.8, muted: false };
  let scheduled = 0;

  // Render one bell per task so the page never freezes; starts as soon as the script loads.
  (function prepare(b) {
    if (b > 8) return;
    if (!pcm[b - 1]) pcm[b - 1] = renderBell(b, RATE);
    setTimeout(() => prepare(b + 1), 0);
  })(1);

  function gainValue() { return settings.muted ? 0 : MASTER_GAIN * settings.volume; }

  // Must run synchronously inside a click, tap or key handler, before any await or timer:
  // Safari and Chrome on Android only start audio from inside the gesture itself.
  function unlock() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    if (!ctx) {
      ctx = new AC({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = gainValue();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.ratio.value = 4;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state !== 'running') ctx.resume();     // 'suspended' or Safari's 'interrupted'
    // a silent one-sample buffer started inside the gesture finishes unlocking older iOS versions
    const s = ctx.createBufferSource();
    s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    s.connect(ctx.destination);
    s.start(0);
    return true;
  }

  function buffer(bell) {
    if (!bufs[bell - 1]) {
      if (!pcm[bell - 1]) pcm[bell - 1] = renderBell(bell, RATE);
      const b = ctx.createBuffer(1, pcm[bell - 1].length, RATE);
      b.copyToChannel(pcm[bell - 1], 0);
      bufs[bell - 1] = b;
    }
    return bufs[bell - 1];
  }

  function strike(r, bell, t) {
    const src = ctx.createBufferSource();
    src.buffer = buffer(bell);
    let out = src;
    if (ctx.createStereoPanner) {                  // missing in some older Safari versions
      const p = ctx.createStereoPanner();
      p.pan.value = -0.6 + 1.2 * (bell - 1) / 7;   // an arc from treble to tenor
      out = src.connect(p);
    }
    out.connect(r.gain);
    src.start(t);
    r.sources.push(src);
    if (r.sources.length > 64) r.sources.shift();
    scheduled++;
  }

  function tick() {
    const r = run;
    if (!r) return;
    // after a stall (background tab) carry on from now instead of striking every missed bell at once
    if (r.time < ctx.currentTime) r.time = ctx.currentTime + 0.05;
    while (r.row < r.rows.length && r.time < ctx.currentTime + LOOKAHEAD) {
      r.blows.push([r.time, r.row, r.pos]);
      strike(r, r.rows[r.row][r.pos], r.time);
      r.time += settings.tempo;
      if (++r.pos === 8) {
        r.pos = 0;
        r.row++;
        if (r.row % 2 === 0) r.time += settings.tempo;  // open handstroke lead: one blow's gap every two rows
      }
    }
    if (r.row >= r.rows.length && r.end === null) r.end = r.time;
  }

  // Where the bells are now, by the audio clock: row, place and fraction of the current row.
  function position() {
    const r = run;
    if (!r || !ctx) return null;
    const now = ctx.currentTime - (ctx.outputLatency || 0);   // what is being heard, not what is being computed
    while (r.seen + 1 < r.blows.length && r.blows[r.seen + 1][0] <= now) r.seen++;
    const b = r.blows[r.seen];
    if (!b || b[0] > now) return { row: r.from, pos: -1, frac: 0, now, started: false };
    return { row: b[1], pos: b[2], frac: (b[2] + 1) / 8, now, started: true, blow: r.seen };
  }

  function notify(ev) { for (const f of subs) { try { f(ev); } catch (e) { console.error(e); } } }
  // Each blow once, when it is heard (same clock as position()).
  function heard(r, p) {
    if (!p || !p.started) return;
    if (p.blow - r.fired > BURST) r.fired = p.blow - BURST;
    while (r.fired < p.blow) { const b = r.blows[++r.fired]; notify({ bell: r.rows[b[1]][b[2]], row: b[1], pos: b[2], tag: r.tag }); }
  }

  function frame() {
    const r = run;
    if (!r) return;
    const p = position();
    heard(r, p);
    if (r.onFrame) r.onFrame(p);
    if (r.end !== null && ctx.currentTime > r.end + 0.15 + (ctx.outputLatency || 0)) { finish(false); return; }
    raf = requestAnimationFrame(frame);
  }

  function finish(cut) {
    const r = run;
    run = null;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    if (r && cut) {
      const t = ctx.currentTime;
      r.gain.gain.setValueAtTime(r.gain.gain.value, t);
      r.gain.gain.linearRampToValueAtTime(0, t + 0.04);
      for (const s of r.sources) { try { s.stop(t + 0.05); } catch (e) { /* not started */ } }
    }
    if (r && r.onEnd) r.onEnd(cut);
  }

  // rows: arrays of bell numbers 1..8. Only one thing plays at a time. opts.from: first row to ring; row
  // numbers stay absolute (position(), onStrike) and the handstroke gap follows the absolute row.
  function play(rows, opts) {
    if (run) finish(true);
    if (!unlock()) return false;
    const gain = ctx.createGain();
    gain.connect(master);
    const from = Math.max(0, Math.min(rows.length - 1, Math.floor((opts && opts.from) || 0)));
    run = Object.assign({ tag: null }, opts || {}, { rows, gain, sources: [], blows: [], seen: 0, fired: -1, from, row: from, pos: 0, end: null,
      time: ctx.currentTime + 0.06 });
    tick();
    timer = setInterval(tick, 25);
    raf = requestAnimationFrame(frame);
    return true;
  }

  function stop() { if (run) finish(true); }

  // One bell now, alongside anything that is playing.
  function ring(bell) {
    if (!unlock()) return false;
    strike({ gain: master, sources: [] }, bell, ctx.currentTime + 0.01);
    notify({ bell, row: -1, pos: -1, tag: 'ring' });
    return true;
  }
  function onStrike(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; }

  function set(k, v) {
    settings[k] = v;
    if (master) master.gain.setTargetAtTime(gainValue(), ctx.currentTime, 0.02);
  }

  root.Bells = Object.assign(api, {
    unlock, play, stop, ring, onStrike, set, position, settings,
    playing: () => run !== null,
    info: () => ({ state: ctx ? ctx.state : 'none', time: ctx ? ctx.currentTime : 0, scheduled, ready: pcm.filter(Boolean).length })
  });
})(typeof window !== 'undefined' ? window : globalThis);
