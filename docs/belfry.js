// The belfry: a 1-bit picture drawn in code. Tones become ink or paper through an 8 x 8 Bayer matrix, so the
// same scene serves the page (where the bells swing), the README banner and the link preview.
// Pixels: 0 paper, 1 ink, 2 vermilion.
'use strict';
(function (root) {
  const BAYER = (function b(n) {
    if (n === 1) return [[0]];
    const p = b(n / 2), m = n / 2;
    return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => 4 * p[y % m][x % m] + [[0, 2], [3, 1]][+(y >= m)][+(x >= m)]));
  })(8).map(r => r.map(v => (v + 0.5) / 64));
  const DIGIT = { 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111' };
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const clamp = v => Math.max(0, Math.min(1, v));

  // Everything that does not move. w, h in art pixels.
  function scene(w, h) {
    const ink = new Float32Array(w * h), red = new Float32Array(w * h);
    const wide = w >= 420, ground = h - 9;
    const px = (x, y, t) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < w && y < h) { ink[y * w + x] = t; red[y * w + x] = 0; } };
    const box = (x0, y0, x1, y1, f) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) px(x, y, typeof f === 'function' ? f(x, y) : f); };
    const beamY = 10, tw = wide ? 78 : 54, tx = Math.round(wide ? w * 0.8 : w * 0.62), ttop = wide ? 34 : Math.round(h * 0.44);
    const sun = { x: tx - (wide ? 66 : 46), y: Math.round(h * (wide ? 0.5 : 0.66)), r: wide ? 38 : 26 };

    // sun and rings of sound
    for (let y = beamY; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - sun.x, y - sun.y);
      if (d < sun.r) red[y * w + x] = clamp(1.05 - 0.55 * clamp((y - sun.y + sun.r) / (2 * sun.r)));
      else { const q = (d - sun.r) / 13; if (q % 1 > 0.55) { const v = 0.62 * Math.exp(-(d - sun.r) / (wide ? 95 : 48)); red[y * w + x] = v > 0.05 ? v : 0; } }
    }
    // hills
    const hill = (base, a, b, c) => x => base - a * Math.sin(x / b + c) - a * 0.5 * Math.sin(x / (b * 0.43) + 2 * c);
    const far = hill(ground - (wide ? 34 : 22), 7, 74, 0.6), mid = hill(ground - (wide ? 17 : 11), 4, 47, 2.1);
    for (let x = 0; x < w; x++) for (let y = Math.floor(far(x)); y < h; y++) px(x, y, y - far(x) < 1 ? 0.9 : 0.1 + 0.1 * clamp((y - far(x)) / 24));
    // far spires
    const spire = (x, s) => { const y0 = far(x) + 3; for (let y = 0; y < s * 2.2; y++) { const hw = y < s * 1.3 ? (y / (s * 1.3)) * s * 0.28 : s * 0.3; for (let i = -Math.floor(hw); i <= hw; i++) px(x + i, y0 - s * 2.2 + y, i > hw * 0.1 ? 0.85 : 0.45); } };
    for (const [f, s] of wide ? [[0.09, 13], [0.36, 10], [0.52, 15], [0.955, 11]] : [[0.12, 9], [0.93, 8]]) spire(Math.round(f * w), s);
    for (let x = 0; x < w; x++) for (let y = Math.floor(mid(x)); y < h; y++) px(x, y, y - mid(x) < 1 ? 1 : 0.26 + 0.2 * clamp((y - mid(x)) / 14));
    // trees: round crowns, lit from the sun's side
    const tree = (x, r) => {
      const cy = mid(x) - r * 0.9;
      box(x - 1, cy, x + 1, mid(x) + 4, 1);
      for (let j = -r - 1; j <= r + 1; j++) for (let i = -r - 1; i <= r + 1; i++) {
        const e = Math.hypot(i, j * 1.08) + 1.6 * (hash((x + i) >> 1, (j + 40) >> 1) - 0.5);
        if (e <= r) px(x + i, cy + j, clamp(0.55 + 0.32 * ((x < sun.x ? -i : i) + j * 0.9) / r + 0.35 * (hash(x + i, j + 90) - 0.5)));
      }
    };
    const house = (x, s, flip) => {
      const b = mid(x) + 7, wd = s * 2, ht = s, rf = s * 0.9;
      box(x, b - ht, x + wd, b, (i, j) => (i === x || i === x + wd - 1 ? 1 : 0.08));
      for (let j = 0; j < rf; j++) box(x - 2 + j * 0.45, b - ht - j, x + wd + 2 - j * 0.45, b - ht - j + 1, (i, y) => (y % 3 === 0 ? 1 : 0.72));
      const cx = flip ? x + 3 : x + wd - 6;
      box(cx, b - ht - rf - 3, cx + 3, b - ht - rf * 0.4, 1);
      for (let k = 0; k < 2; k++) { box(x + 3 + k * (wd / 2 - 1), b - ht + 3, x + 6 + k * (wd / 2 - 1), b - ht + 7, 1); }
    };
    if (wide) for (let k = 0; k * 47 < w; k++) { const x = 16 + k * 47 + Math.floor(20 * hash(k, 3)); if (Math.abs(x - tx + 20) < 118) continue; if (hash(k, 7) < 0.56) tree(x, 7 + Math.floor(6 * hash(k, 9))); else house(x, 9 + Math.floor(4 * hash(k, 5)), k % 2); }
    else for (const [f, r] of [[0.05, 7], [0.2, 6], [0.95, 8]]) tree(Math.round(f * w), r);

    // the church: nave to the left of a square tower
    const stone = (x0, x1, lo, hi) => (x, y) => { const row = Math.floor(y / 5), u = (x - x0) / (x1 - x0); if (y % 5 === 0) return clamp(lo + (hi - lo) * u + 0.32); if ((x + (row % 2) * 5) % 10 === 0) return clamp(lo + (hi - lo) * u + 0.26); return clamp(lo + (hi - lo) * u + 0.24 * (hash(Math.floor((x + (row % 2) * 5) / 10), row) - 0.5)); };
    const x0 = tx - tw / 2, x1 = tx + tw / 2, nl = wide ? 104 : 52, nh = wide ? 34 : 22, nr = wide ? 24 : 16;
    const arch = (cx, y, hw, ht, f) => { for (let j = 0; j < ht; j++) { const k = j < hw * 1.5 ? hw * Math.sqrt(clamp(1 - Math.pow(1 - j / (hw * 1.5), 1.7))) : hw; for (let i = -Math.round(k); i <= Math.round(k); i++) px(cx + i, y + j, Math.abs(i) >= Math.round(k) - 0.5 || j === 0 ? 1 : f(i, j)); } };
    box(x0 - nl, ground - nh, x0, ground, stone(x0 - nl, x0, 0.05, 0.22));
    box(x0 - nl, ground - nh, x0 - nl + 1, ground, 1);
    for (let j = 0; j < nr; j++) box(x0 - nl - 3 + j * 0.5, ground - nh - j, x0, ground - nh - j + 1, (x, y) => (y % 4 === 0 ? 1 : 0.62 + 0.2 * (hash(x >> 1, y) - 0.5)));
    box(x0 - nl - 3, ground - nh, x0, ground - nh + 1, 1);
    for (let k = 0, n = wide ? 5 : 3; k < n; k++) arch(Math.round(x0 - nl + (k + 0.5) * nl / n), ground - nh + 7, wide ? 5 : 4, nh - 13, (i, j) => (i === 0 || j % 7 === 0 ? 0 : 1));
    // tower body, buttresses, string courses
    const body = stone(x0, x1, 0.1, 0.62);
    box(x0, ttop, x1, ground, body);
    const steps = [[0.26, 3], [0.52, 6], [0.76, 9]];
    for (const [f, bw] of steps) { const y = ttop + (ground - ttop) * f, k = wide ? 1 : 0.7; box(x0 - bw * k, y, x0, ground, (x, yy) => (yy - y < 2 ? 1 : 0.12)); box(x1, y, x1 + bw * k, ground, (x, yy) => (yy - y < 2 ? 1 : 0.86)); }
    for (const f of [0, 0.5, 0.74]) { const y = ttop + (ground - ttop) * f; box(x0 - 2, y, x1 + 2, y + 1, 1); box(x0 - 2, y + 1, x1 + 2, y + 3, (x, yy) => ((x + yy) % 2 ? 0 : 0.5)); box(x0 - 2, y + 3, x1 + 2, y + 4, 1); }
    // battlements and pinnacles
    const mer = wide ? 7 : 5;
    for (let x = x0 - 2, k = 0; x < x1 + 2; x += mer, k++) if (k % 2 === 0) box(x, ttop - 7, Math.min(x + mer, x1 + 2), ttop, (i, y) => (y === ttop - 7 || i === Math.round(x) ? 1 : 0.2 + 0.5 * (i - x0) / tw));
    for (const cx of [x0, x1 - 1]) for (let j = 0; j < 17; j++) { const hw = j < 11 ? j * 0.27 : 3; for (let i = -Math.round(hw); i <= hw; i++) px(cx + i, ttop - 21 + j, i > -hw * 0.4 ? 1 : 0.35); }
    // paired louvred belfry windows
    const wy = ttop + (ground - ttop) * 0.09, wh = (ground - ttop) * 0.36, hw = wide ? 11 : 7;
    for (const cx of [tx - tw * 0.23, tx + tw * 0.23]) { arch(Math.round(cx), Math.round(wy) - 1, hw + 2, wh + 3, () => 0.02); arch(Math.round(cx), Math.round(wy) + 1, hw, wh - 1, (i, j) => (i === 0 ? 0 : [1, 1, 0.55, 0][j % 4])); }
    // clock
    const cy = Math.round(ttop + (ground - ttop) * 0.625), cr = wide ? 11 : 7;
    for (let j = -cr; j <= cr; j++) for (let i = -cr; i <= cr; i++) { const d = Math.hypot(i, j); if (d <= cr + 0.3) px(tx + i, cy + j, d > cr - 1.2 ? 1 : 0); }
    for (let k = 0; k < 12; k++) px(Math.round(tx + (cr - 2.6) * Math.sin(k * Math.PI / 6)), Math.round(cy - (cr - 2.6) * Math.cos(k * Math.PI / 6)), 1);
    for (let k = 0; k < cr - 4; k++) { px(tx, cy - k, 1); if (k < cr - 5) px(tx + k, cy + Math.round(k * 0.4), 1); }
    // west door
    arch(tx, Math.round(ttop + (ground - ttop) * 0.83), wide ? 9 : 6, ground - Math.round(ttop + (ground - ttop) * 0.83), (i) => (i === 0 ? 0.2 : i % 3 === 0 ? 0.7 : 1));
    // churchyard: gravestones, grass, solid ground
    for (let k = 0; k < w / 23; k++) { const x = Math.floor(k * 23 + 14 * hash(k, 21)); if (hash(k, 23) < 0.5 || Math.abs(x - tx) < tw * 0.75) continue; const gh = 5 + Math.floor(4 * hash(k, 25)); for (let j = 0; j < gh; j++) { const g = j === 0 ? 1 : 2; box(x - g, ground - gh + j, x + g + 1, ground - gh + j + 1, i => (i > x ? 1 : 0.15)); } }
    for (let x = 0; x < w; x++) { const g = Math.floor(3 * hash(x, 31)); box(x, ground - g, x + 1, h, 1); }
    // the frame the bells hang from
    box(0, beamY - 5, w, beamY, (x, y) => (y === beamY - 5 || y === beamY - 1 ? 1 : 0.78 + 0.2 * Math.sin(x / 9 + 3 * hash(0, y))));

    const px8 = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, b = BAYER[y & 7][x & 7]; px8[i] = ink[i] > b ? 1 : red[i] > b ? 2 : 0; }
    // bells 1 (treble, small) to 8 (tenor, large)
    const span = wide ? tx - tw / 2 - (wide ? 34 : 0) : w, bells = [];
    for (let b = 0; b < 8; b++) bells.push({ x: wide ? w * 0.045 + (b + 0.5) * (span - w * 0.045) / 8 : (b + 0.5) * w / 8, y: beamY, s: wide ? 25 + 2.1 * b : Math.min(w / 8 * 0.92, 15 + 1.15 * b) });
    return { w, h, px: px8, bells, sun, beamY };
  }

  const profile = v => (v < 0.13 ? 0.29 * Math.sqrt(clamp(1 - Math.pow(1 - v / 0.13, 2))) : 0.29 + 0.05 * (v - 0.13) + 0.15 * Math.pow((v - 0.13) / 0.87, 3.2));

  // The scene with each bell at its angle (radians); lit[b] > 0 draws bell b in vermilion.
  function frame(sc, angle, lit) {
    const out = sc.px.slice(), { w, h } = sc;
    const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < w && y < h) out[y * w + x] = v; };
    sc.bells.forEach((q, b) => {
      const a = angle ? angle[b] : 0, on = lit && lit[b] > 0, c = Math.cos(a), s = Math.sin(a), H = q.s, y0 = q.y + 4, R = Math.ceil(H * 1.35);
      for (let j = -5; j <= R; j++) for (let i = -R; i <= R; i++) {
        const u = i * c + j * s, v = -i * s + j * c;             // into the bell's own frame, hung from the beam
        const X = Math.round(q.x + i), Y = Math.round(y0 + j);
        if (Math.abs(u) <= 3.2 && v >= -4 && v < 1) { put(X, Y, 1); continue; }
        const t = v / H, p = t >= 0 && t <= 1 ? profile(t) * H : -1;
        if (p < 0) { const cu = u + (angle ? a * 5 : 0); if (t > 1 && cu * cu + (v - H - 1) * (v - H - 1) < (H * 0.085) ** 2 + 1.5) put(X, Y, 1); continue; }
        const d = p - Math.abs(u);
        if (d < -0.4) { if (d > -1.5) put(X, Y, 0); continue; }   // a thin paper outline keeps the bell off the picture behind
        const lip = Math.abs(t - 0.86) * H < 0.6, shine = clamp(0.62 - Math.abs(u / p + 0.55) * 1.9);
        put(X, Y, d > 1 && (lip || shine > BAYER[Y & 7][X & 7]) ? 0 : on ? 2 : 1);
      }
      const k = H >= 24 ? 2 : 1, nx = Math.round(q.x - s * H * 0.5 - 1.5 * k), ny = Math.round(y0 + c * H * 0.5 - 2.5 * k), g = DIGIT[b + 1];
      for (let j = -1; j < 5 * k + 1; j++) for (let i = -1; i < 3 * k + 1; i++) put(nx + i, ny + j, on ? 2 : 1);
      for (let j = 0; j < 5 * k; j++) for (let i = 0; i < 3 * k; i++) if (g[Math.floor(j / k) * 3 + Math.floor(i / k)] === '1') put(nx + i, ny + j, 0);
    });
    return out;
  }

  // ---------- on the page ----------
  // mount(canvas) -> { strike(bell), layout() }. Draws only while something moves.
  function mount(canvas, o) {
    const PAPER = null, INK = [20, 20, 19], RED = [232, 78, 27], scale = o.scale || 2, reduced = o.reduced;
    let sc = null, g = null, img = null, raf = 0;
    const at = new Array(8).fill(-1e9), dir = new Array(8).fill(1);
    function layout() {
      const w = Math.max(160, Math.round(canvas.clientWidth / scale)), h = Math.round(canvas.clientHeight / scale);
      if (!h || (sc && sc.w === w && sc.h === h)) return;
      canvas.width = w; canvas.height = h;
      sc = scene(w, h); g = canvas.getContext('2d'); img = g.createImageData(w, h);
      paint(performance.now());
    }
    function paint(now) {
      raf = 0;
      let moving = false;
      const angle = [], lit = [];
      for (let b = 0; b < 8; b++) {
        const t = (now - at[b]) / 1000;
        if (t < 3.2) moving = true;
        angle.push(t < 3.2 && !reduced() ? dir[b] * 0.42 * Math.exp(-t / 0.95) * Math.cos(t * 6.2) * clamp(t / 0.05) : 0);
        lit.push(t < 0.16 ? 1 : 0);
      }
      const p = frame(sc, angle, lit), d = img.data;
      for (let i = 0; i < p.length; i++) { const c = p[i] === 1 ? INK : p[i] === 2 ? RED : PAPER, k = 4 * i; if (c) { d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255; } else d[k + 3] = 0; }
      g.putImageData(img, 0, 0);
      if (moving) raf = requestAnimationFrame(paint);
    }
    function strike(bell) { const b = bell - 1; at[b] = performance.now(); dir[b] = -dir[b]; if (sc && !raf) raf = requestAnimationFrame(paint); }
    layout();
    return { strike, layout };
  }

  const api = { scene, frame, mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Belfry = api;
})(typeof window !== 'undefined' ? window : globalThis);
