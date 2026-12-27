// The sky: every possible method placed along a Hilbert curve in number order, drawn on a canvas that
// can be zoomed (buttons, pinch, ctrl/trackpad wheel, keys) and panned when zoomed. At zoom 1 a finger on
// the map scrolls the page as usual. Redrawn from vectors at every zoom, so it stays sharp.
'use strict';
(function () {
  const FINE = 4096;          // Hilbert grid used to place points
  const PICK = 16384;         // grid used to find the exact method under a tap (one or two methods per cell)
  const MAXZ = 512, NEAR = 22;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let S = null;

  function place(r) {                                  // rank -> world point in [0,1]^2
    const d = Math.floor(r * FINE * FINE / S.total), [x, y] = Unrung.hilbert(FINE, d);
    return [(x + 0.5) / FINE, (y + 0.5) / FINE];
  }
  function points(list) {                              // list of ranks -> Float32Array of x,y
    const a = new Float32Array(list.length * 2);
    list.forEach((r, i) => { const p = place(r); a[2 * i] = p[0]; a[2 * i + 1] = p[1]; });
    return a;
  }
  function cellRange(c) {
    const G2 = S.grid * S.grid;
    return [Math.ceil(c * S.total / G2), Math.ceil((c + 1) * S.total / G2) - 1];
  }

  function init(o) {
    S = Object.assign({ k: 1, cx: 0.5, cy: 0.5, cur: null, batch: false, hover: null, ptr: new Map(), pinch: null, raf: 0 }, o);
    S.cells = [];
    let max = 1;
    S.counts.forEach((n, c) => { if (n > max) max = n; });
    S.counts.forEach((n, c) => {
      if (!n) return;
      const [x, y] = Unrung.hilbert(S.grid, c);
      S.cells.push({ x: (x + 0.5) / S.grid, y: (y + 0.5) / S.grid, t: Math.log(1 + n) / Math.log(1 + max) });
    });
    S.brightPts = points(S.bright.map(b => b[0]));
    S.classicPts = points(S.classics.map(c => c.rank));
    if (S.named) {
      S.namedPts = points(S.named.map(m => m[0]));
      S.batchIdx = S.named.map((m, i) => (m[3] === S.batchDate ? i : -1)).filter(i => i >= 0);
    }
    S.zeroCells = [];
    S.counts.forEach((n, c) => { if (!n) S.zeroCells.push(c); });
    S.path = {};
    wire();
    layout();
  }

  function layout() {
    const c = S.canvas, css = c.clientWidth;
    S.css = css; S.dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(css * S.dpr); c.height = Math.round(css * S.dpr);
    draw();
  }

  // world <-> CSS pixels inside the canvas
  function toScreen(x, y) { return [(x - S.cx) * S.k * S.css + S.css / 2, (y - S.cy) * S.k * S.css + S.css / 2]; }
  function toWorld(X, Y) { return [(X - S.css / 2) / (S.k * S.css) + S.cx, (Y - S.css / 2) / (S.k * S.css) + S.cy]; }
  function clampView() {
    S.k = Math.min(MAXZ, Math.max(1, S.k));
    const h = 0.5 / S.k;
    S.cx = Math.min(1 - h, Math.max(h, S.cx)); S.cy = Math.min(1 - h, Math.max(h, S.cy));
    S.canvas.style.touchAction = S.k > 1.001 ? 'none' : 'pan-x pan-y';
    S.canvas.dataset.zoom = S.k.toFixed(3);
  }
  function zoomAt(f, X, Y) {                           // zoom by factor f keeping the point under (X, Y) fixed
    const [wx, wy] = toWorld(X, Y);
    S.k *= f;
    clampView();
    S.cx = wx - (X - S.css / 2) / (S.k * S.css); S.cy = wy - (Y - S.css / 2) / (S.k * S.css);
    clampView();
    schedule();
  }
  function schedule() { if (!S.raf) S.raf = requestAnimationFrame(() => { S.raf = 0; draw(); }); }

  function hilbertPath(order) {
    if (!S.path[order]) {
      const n = 1 << order, a = new Float32Array(n * n * 2);
      for (let d = 0; d < n * n; d++) { const [x, y] = Unrung.hilbert(n, d); a[2 * d] = (x + 0.5) / n; a[2 * d + 1] = (y + 0.5) / n; }
      S.path[order] = a;
    }
    return S.path[order];
  }

  function draw() {
    const c = S.canvas, g = c.getContext('2d'), css = S.css, k = S.k;
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#0b0d1a';
    g.fillRect(0, 0, css, css);
    const vis = (X, Y, m) => X > -m && Y > -m && X < css + m && Y < css + m;
    // the curve itself, faint: it shows how the number line folds
    const order = k < 3 ? 5 : k < 12 ? 6 : 7, path = hilbertPath(order);
    g.beginPath();
    for (let i = 0; i < path.length; i += 2) { const [X, Y] = toScreen(path[i], path[i + 1]); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }
    g.strokeStyle = 'rgba(150,160,215,0.07)'; g.lineWidth = 1; g.stroke();
    // gold glow, one soft spot per square that holds named methods
    const cellPx = css * k / S.grid, rad = cellPx * 1.25;
    g.globalCompositeOperation = 'lighter';
    for (const q of S.cells) {
      const [X, Y] = toScreen(q.x, q.y);
      if (!vis(X, Y, rad)) continue;
      const gr = g.createRadialGradient(X, Y, 0, X, Y, rad);
      gr.addColorStop(0, `rgba(230,160,40,${0.18 + 0.62 * q.t})`);
      gr.addColorStop(0.45, `rgba(201,133,0,${0.08 + 0.3 * q.t})`);
      gr.addColorStop(1, 'rgba(201,133,0,0)');
      g.fillStyle = gr;
      g.fillRect(X - rad, Y - rad, 2 * rad, 2 * rad);
    }
    g.globalCompositeOperation = 'source-over';
    if (cellPx > 40) {                                 // squares become visible once they are large
      g.strokeStyle = 'rgba(150,160,215,0.12)';
      g.beginPath();
      for (let i = 0; i <= S.grid; i++) {
        const [X] = toScreen(i / S.grid, 0), [, Y] = toScreen(0, i / S.grid);
        if (X >= 0 && X <= css) { g.moveTo(X, 0); g.lineTo(X, css); }
        if (Y >= 0 && Y <= css) { g.moveTo(0, Y); g.lineTo(css, Y); }
      }
      g.stroke();
    }
    const dot = (pts, r, color) => {
      g.fillStyle = color;
      g.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const [X, Y] = toScreen(pts[i], pts[i + 1]);
        if (!vis(X, Y, 4)) continue;
        g.moveTo(X + r, Y); g.arc(X, Y, r, 0, 2 * Math.PI);
      }
      g.fill();
    };
    const grow = Math.min(2.2, 1 + Math.log2(k) * 0.12);
    if (S.namedPts) dot(S.namedPts, 1.25 * grow, '#ffcf6e');
    dot(S.brightPts, 1.15 * grow, 'rgba(255,255,255,0.9)');
    if (S.namedPts && S.batch) {
      g.strokeStyle = '#ecebe6'; g.lineWidth = 1;
      for (const i of S.batchIdx) { const [X, Y] = toScreen(S.namedPts[2 * i], S.namedPts[2 * i + 1]); if (vis(X, Y, 5)) g.strokeRect(X - 3.5, Y - 3.5, 7, 7); }
    }
    // the 1868 methods: four-pointed gold stars
    for (let i = 0; i < S.classicPts.length; i += 2) {
      const [X, Y] = toScreen(S.classicPts[i], S.classicPts[i + 1]), r = 6;
      if (!vis(X, Y, 8)) continue;
      g.beginPath();
      for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4 - Math.PI / 2, rr = j % 2 ? r * 0.32 : r; g.lineTo(X + rr * Math.cos(a), Y + rr * Math.sin(a)); }
      g.closePath(); g.fillStyle = '#ffcf6e'; g.strokeStyle = '#0b0d1a'; g.lineWidth = 1.5; g.stroke(); g.fill();
    }
    const ring = (X, Y, color, rr) => {
      g.lineWidth = 4; g.strokeStyle = '#0b0d1a'; g.beginPath(); g.arc(X, Y, rr, 0, 2 * Math.PI); g.stroke();
      g.lineWidth = 2; g.strokeStyle = color; g.beginPath(); g.arc(X, Y, rr, 0, 2 * Math.PI); g.stroke();
    };
    if (S.hover) { const [X, Y] = toScreen(S.hover.x, S.hover.y); ring(X, Y, 'rgba(236,235,230,0.6)', 6); }
    if (S.cur !== null) {
      const [x, y] = place(S.cur), [X, Y] = toScreen(x, y);
      ring(X, Y, '#ecebe6', 9);
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(X + dx * 12, Y + dy * 12); g.lineTo(X + dx * 17, Y + dy * 17); }
      g.stroke();
    }
  }

  // nearest drawn star within NEAR CSS pixels of (X, Y), or null
  function nearest(X, Y) {
    let best = null, bd = NEAR * NEAR;
    const test = (pts, kind) => {
      for (let i = 0; i < pts.length; i += 2) {
        const [sx, sy] = toScreen(pts[i], pts[i + 1]), d = (sx - X) ** 2 + (sy - Y) ** 2;
        if (d < bd || (d === bd && kind === 'classic')) { bd = d; best = { kind, i: i / 2, x: pts[i], y: pts[i + 1] }; }
      }
    };
    test(S.brightPts, 'bright');
    if (S.namedPts) test(S.namedPts, 'named');
    test(S.classicPts, 'classic');
    if (best) best.rank = best.kind === 'bright' ? S.bright[best.i][0] : best.kind === 'named' ? S.named[best.i][0] : S.classics[best.i].rank;
    return best;
  }
  function exactAt(X, Y) {                              // the method whose number falls at this point
    const [wx, wy] = toWorld(X, Y);
    const px = Math.min(PICK - 1, Math.max(0, Math.floor(wx * PICK))), py = Math.min(PICK - 1, Math.max(0, Math.floor(wy * PICK)));
    const d = BigInt(Unrung.hilbertInv(PICK, px, py)), T = BigInt(S.total), M = BigInt(PICK) * BigInt(PICK);
    return Math.min(S.total - 1, Number((d * T + M - 1n) / M));
  }

  function point(e) { const b = S.canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }

  function tip(h) {
    const el = S.tip;
    if (!h) { el.hidden = true; return; }
    el.textContent = S.describe(h);
    el.hidden = false;
    const [X, Y] = toScreen(h.x, h.y), w = el.offsetWidth, ht = el.offsetHeight;
    let x = X + 12, y = Y - ht - 8;
    if (x + w > S.css) x = X - w - 12;
    if (y < 0) y = Y + 12;
    el.style.left = Math.max(0, x) + 'px'; el.style.top = y + 'px';
  }

  function wire() {
    const c = S.canvas;
    clampView();
    c.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      S.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false });
      if (e.pointerType === 'mouse' || S.k > 1.001) c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      const p = S.ptr.get(e.pointerId);
      if (p && !S.pinch) {
        if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 6) p.moved = true;
        if (S.k > 1.001 && S.ptr.size === 1 && p.moved) {
          S.cx -= (e.clientX - p.x) / (S.k * S.css); S.cy -= (e.clientY - p.y) / (S.k * S.css);
          clampView(); schedule();
        }
        p.x = e.clientX; p.y = e.clientY;
      }
      if (e.pointerType === 'mouse' && !p) {
        const [X, Y] = point(e), h = nearest(X, Y);
        if ((h && h.rank) !== (S.hover && S.hover.rank)) { S.hover = h; schedule(); tip(h); }
      }
    });
    const end = e => {
      const p = S.ptr.get(e.pointerId);
      S.ptr.delete(e.pointerId);
      if (!p || e.type === 'pointercancel' || p.moved || S.pinch || S.pinched) { if (!S.ptr.size) S.pinched = false; return; }
      const [X, Y] = point(e), h = nearest(X, Y);
      S.onPick(h ? h.rank : exactAt(X, Y), h ? h.kind : 'point', e);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { S.hover = null; schedule(); tip(null); } });
    // two-finger pinch: touch events so the page scroll is only blocked while two fingers are down
    const two = e => { const [a, b] = e.touches, r = c.getBoundingClientRect(); return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), X: (a.clientX + b.clientX) / 2 - r.left, Y: (a.clientY + b.clientY) / 2 - r.top }; };
    c.addEventListener('touchstart', e => { if (e.touches.length === 2) { e.preventDefault(); S.pinch = two(e); S.pinched = true; } }, { passive: false });
    c.addEventListener('touchmove', e => {
      if (e.touches.length !== 2 || !S.pinch) return;
      e.preventDefault();
      const q = two(e), [wx, wy] = toWorld(S.pinch.X, S.pinch.Y);
      S.k *= q.d / S.pinch.d; clampView();
      S.cx = wx - (q.X - S.css / 2) / (S.k * S.css); S.cy = wy - (q.Y - S.css / 2) / (S.k * S.css);
      clampView(); schedule();
      S.pinch = q;
    }, { passive: false });
    c.addEventListener('touchend', e => { if (e.touches.length < 2) S.pinch = null; });
    c.addEventListener('wheel', e => {
      if (!e.ctrlKey) return;                            // a plain wheel scrolls the page
      e.preventDefault();
      const [X, Y] = point(e);
      zoomAt(Math.exp(-e.deltaY * 0.01), X, Y);
    }, { passive: false });
    c.addEventListener('keydown', e => {
      const m = S.css / 2, step = 0.15 / S.k;
      const acts = { '+': () => zoomAt(2, m, m), '=': () => zoomAt(2, m, m), '-': () => zoomAt(0.5, m, m), '0': reset,
        ArrowLeft: () => { S.cx -= step; }, ArrowRight: () => { S.cx += step; }, ArrowUp: () => { S.cy -= step; }, ArrowDown: () => { S.cy += step; },
        Enter: () => S.onEnter(e) };
      const f = acts[e.key];
      if (!f || (e.key.startsWith('Arrow') && S.k <= 1.001)) return;
      e.preventDefault(); f(); clampView(); schedule();
    });
    S.zin.addEventListener('click', () => zoomAt(2, S.css / 2, S.css / 2));
    S.zout.addEventListener('click', () => zoomAt(0.5, S.css / 2, S.css / 2));
    S.zreset.addEventListener('click', reset);
  }

  function reset() { S.k = 1; S.cx = S.cy = 0.5; clampView(); schedule(); }

  // centre a method, zoomed in, with a short animation unless the reader prefers reduced motion
  function focus(r, k) {
    const [x, y] = place(r), from = { k: S.k, cx: S.cx, cy: S.cy }, to = { k: k || 8, cx: x, cy: y };
    S.cur = r;
    if (reduced()) { Object.assign(S, to); clampView(); schedule(); return; }
    const t0 = performance.now(), dur = 450;
    const stepf = now => {
      const u = Math.min(1, (now - t0) / dur), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      S.k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e);
      S.cx = from.cx + (to.cx - from.cx) * e; S.cy = from.cy + (to.cy - from.cy) * e;
      clampView(); draw();
      if (u < 1) requestAnimationFrame(stepf);
    };
    requestAnimationFrame(stepf);
  }

  function setCurrent(r) { S.cur = r; schedule(); }
  function setBatch(on) { S.batch = on; schedule(); }
  function cellInfo(r) {
    const c = Math.floor(r * S.grid * S.grid / S.total), [lo, hi] = cellRange(c);
    return { cell: c, count: S.counts[c], size: hi - lo + 1 };
  }
  function randomUnnamed() {                            // uniform over the methods of the squares with no named method
    const sizes = S.zeroCells.map(c => { const [lo, hi] = cellRange(c); return hi - lo + 1; });
    let u = Math.floor(Math.random() * sizes.reduce((a, b) => a + b, 0));
    for (let i = 0; i < sizes.length; i++) { if (u < sizes[i]) return cellRange(S.zeroCells[i])[0] + u; u -= sizes[i]; }
    return cellRange(S.zeroCells[0])[0];
  }
  function info() {
    return { k: S.k, cx: S.cx, cy: S.cy, css: S.css, bright: S.bright.length, named: S.named ? S.named.length : 0,
      classics: S.classics.length, cur: S.cur, touchAction: S.canvas.style.touchAction, screenOf: r => toScreen(...place(r)) };
  }

  window.Sky = { init, layout, focus, setCurrent, setBatch, cellInfo, randomUnnamed, info, reset };
})();
