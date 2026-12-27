// The atlas: every possible method placed along a Hilbert curve in number order, drawn as a 1-bit plate that can be
// zoomed (buttons, pinch, ctrl/trackpad wheel, keys) and panned when zoomed. At zoom 1 a finger on the map scrolls
// the page as usual. Redrawn from vectors at every zoom, so it stays sharp.
'use strict';
(function () {
  const FINE = 4096;          // Hilbert grid used to place points
  const PICK = 16384;         // grid used to find the exact method under a tap (one or two methods per cell)
  const MAXZ = 512, NEAR = 22;
  const PLATE = '#111214', PAPER = '#F5F1E8', GOLD = '#F2B33D', VERM = '#E84E1B', GEM = '#E6E4DF';
  const STEPS = [GOLD, '#EE912F', '#EB6F25', VERM];   // stipple colour by density, gold to vermilion, flat steps
  const BAYER = (function b(n) {
    if (n === 1) return [[0]];
    const p = b(n / 2), m = n / 2;
    return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => 4 * p[y % m][x % m] + [[0, 2], [3, 1]][+(y >= m)][+(x >= m)]));
  })(8).map(r => r.map(v => (v + 0.5) / 64));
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
    S = Object.assign({ k: 1, cx: 0.5, cy: 0.5, cur: null, batch: false, hover: null, ptr: new Map(), pinch: null, raf: 0,
      layer: 'density', pair: null, readRank: null, readRaf: 0 }, o);
    S.cells = [];
    let max = 1;
    S.counts.forEach(n => { if (n > max) max = n; });
    S.counts.forEach((n, c) => {
      if (!n) return;
      const [x, y] = Unrung.hilbert(S.grid, c), t = Math.log(1 + n) / Math.log(1 + max);
      S.cells.push({ c, gx: x, gy: y, n, f: t, color: STEPS[Math.min(3, Math.floor(t * 4))] });
    });
    S.pinCells = S.cells.slice().sort((a, b) => b.n - a.n || a.c - b.c).slice(0, S.pins || 0)
      .map(q => ({ x: (q.gx + 0.5) / S.grid, y: (q.gy + 0.5) / S.grid, count: q.n, c: q.c }));
    const T = S.tradeoff;
    S.tcells = T ? T.drawn.map((d, c) => { const [x, y] = Unrung.hilbert(T.grid, c); return { gx: x, gy: y, f: d ? T.both[c] / d : 0, color: PAPER }; }).filter(q => q.f > 0) : [];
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
    S.css = css; S.dpr = Math.min(window.devicePixelRatio || 1, 3);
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

  // 1-bit stipple: each square of a gridN grid is split into sub x sub dots on a world-aligned grid; a dot is filled when
  // the 8 x 8 Bayer threshold at its world position is below the square's fraction (at least one dot per square).
  function stipple(g, cells, gridN, alpha) {
    const css = S.css, cellPx = css * S.k / gridN, snap = v => Math.round(v * S.dpr) / S.dpr;
    let sub = 1;
    while (cellPx / sub >= 5 && sub < 4096) sub *= 2;
    const pitch = cellPx / sub, dot = Math.max(2, Math.min(3, pitch * 0.72)), [wx0, wy0] = toWorld(0, 0), [wx1, wy1] = toWorld(css, css);
    const byColor = new Map();
    g.globalAlpha = alpha;
    for (const q of cells) {
      if ((q.gx + 1) / gridN < wx0 || q.gx / gridN > wx1 || (q.gy + 1) / gridN < wy0 || q.gy / gridN > wy1) continue;
      const ix0 = Math.max(0, Math.floor((wx0 * gridN - q.gx) * sub)), ix1 = Math.min(sub - 1, Math.floor((wx1 * gridN - q.gx) * sub));
      const iy0 = Math.max(0, Math.floor((wy0 * gridN - q.gy) * sub)), iy1 = Math.min(sub - 1, Math.floor((wy1 * gridN - q.gy) * sub));
      let thr = q.f;
      if (sub < 8) {                                   // too few dots for the full matrix: fill the lowest thresholds
        const th = [];
        for (let iy = 0; iy < sub; iy++) for (let ix = 0; ix < sub; ix++) th.push(BAYER[(q.gy * sub + iy) & 7][(q.gx * sub + ix) & 7]);
        th.sort((a, b) => a - b);
        thr = th[Math.max(1, Math.round(q.f * sub * sub)) - 1] + 1e-9;
      }
      let path = byColor.get(q.color);
      if (!path) { path = new Path2D(); byColor.set(q.color, path); }
      for (let iy = iy0; iy <= iy1; iy++) {
        const GY = q.gy * sub + iy, row = BAYER[GY & 7], Y = snap((q.gy + (iy + 0.5) / sub) / gridN * S.k * css - (S.cy * S.k * css - css / 2) - dot / 2);
        for (let ix = ix0; ix <= ix1; ix++) {
          const GX = q.gx * sub + ix;
          if (row[GX & 7] > thr) continue;
          path.rect(snap((q.gx + (ix + 0.5) / sub) / gridN * S.k * css - (S.cx * S.k * css - css / 2) - dot / 2), Y, dot, dot);
        }
      }
    }
    for (const [color, path] of byColor) { g.fillStyle = color; g.fill(path); }
    g.globalAlpha = 1;
  }

  function draw() {
    const c = S.canvas, g = c.getContext('2d'), css = S.css, k = S.k, L = S.layer, hair = Math.max(0.5, 1 / S.dpr);
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    g.fillStyle = PLATE;
    g.fillRect(0, 0, css, css);
    const vis = (X, Y, m) => X > -m && Y > -m && X < css + m && Y < css + m;
    // the curve itself, as thin hairlines: it shows how the number line folds
    const order = k < 3 ? 5 : k < 12 ? 6 : 7, path = hilbertPath(order);
    g.beginPath();
    for (let i = 0; i < path.length; i += 2) { const [X, Y] = toScreen(path[i], path[i + 1]); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }
    g.strokeStyle = 'rgba(245,241,232,0.09)'; g.lineWidth = hair; g.stroke();
    const cellPx = css * k / S.grid;
    if (L === 'tradeoff') {
      stipple(g, S.tcells, S.tradeoff.grid, 0.92);
      g.strokeStyle = VERM; g.lineWidth = Math.max(hair, Math.min(1.25, cellPx / 14));
      g.beginPath();
      for (const q of S.cells) {
        const [X, Y] = toScreen(q.gx / S.grid, q.gy / S.grid);
        if (vis(X, Y, cellPx + 2)) g.rect(X + 0.5, Y + 0.5, cellPx - 1, cellPx - 1);
      }
      g.stroke();
    } else stipple(g, S.cells, S.grid, L === 'gems' ? 0.25 : 1);
    if (cellPx > 40) {                                 // squares become visible once they are large
      g.strokeStyle = 'rgba(245,241,232,0.10)'; g.lineWidth = hair;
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
        g.rect(X - r, Y - r, 2 * r, 2 * r);
      }
      g.fill();
    };
    const grow = Math.min(2.2, 1 + Math.log2(k) * 0.12);
    if (S.namedPts) dot(S.namedPts, 1.1 * grow, GOLD);
    if (L === 'gems') dot(S.brightPts, 1.7 * grow, GEM);
    else dot(S.brightPts, 0.9 * grow, 'rgba(230,228,223,0.6)');
    if (S.namedPts && S.batch) {
      g.strokeStyle = PAPER; g.lineWidth = 1;
      for (const i of S.batchIdx) { const [X, Y] = toScreen(S.namedPts[2 * i], S.namedPts[2 * i + 1]); if (vis(X, Y, 5)) g.strokeRect(X - 3.5, Y - 3.5, 7, 7); }
    }
    // pins on the densest squares: a vermilion diamond on a hairline stem
    if (L === 'density') for (const p of S.pinCells) {
      const [X, Y] = toScreen(p.x, p.y);
      if (!vis(X, Y, 20)) continue;
      g.strokeStyle = 'rgba(245,241,232,0.7)'; g.lineWidth = hair;
      g.beginPath(); g.moveTo(X, Y); g.lineTo(X, Y - 11); g.stroke();
      g.beginPath(); g.moveTo(X, Y - 17); g.lineTo(X + 4, Y - 13); g.lineTo(X, Y - 9); g.lineTo(X - 4, Y - 13); g.closePath();
      g.fillStyle = p === S.hoverPin ? PAPER : VERM; g.fill();
    }
    // the 1868 methods: four-pointed gold stars, labelled from zoom 3
    g.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
    for (let i = 0; i < S.classicPts.length; i += 2) {
      const [X, Y] = toScreen(S.classicPts[i], S.classicPts[i + 1]), r = 6.5;
      if (!vis(X, Y, 120)) continue;
      g.beginPath();
      for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4 - Math.PI / 2, rr = j % 2 ? r * 0.3 : r; g.lineTo(X + rr * Math.cos(a), Y + rr * Math.sin(a)); }
      g.closePath(); g.fillStyle = GOLD; g.strokeStyle = PLATE; g.lineWidth = 1.5; g.stroke(); g.fill();
      if (k >= 3 && X >= 0 && X <= css && Y >= 0 && Y <= css) {   // no label for a star outside the plate
        const name = S.classics[i / 2].name, w = g.measureText(name).width, left = X + 10 + w > css - 56;
        g.fillStyle = 'rgba(17,18,20,0.8)'; g.fillRect(left ? X - 12 - w - 3 : X + 9, Y - 8, w + 6, 15);
        g.fillStyle = GOLD; g.fillText(name, left ? X - 12 - w : X + 12, Y + 3.5);
      }
    }
    // the last blind-test pair: two labelled pins
    if (S.pair) for (const q of S.pair) {
      const [X, Y] = toScreen(...q.p);
      if (!vis(X, Y, 30)) continue;
      g.strokeStyle = PAPER; g.lineWidth = 1;
      g.beginPath(); g.arc(X, Y, 5, 0, 2 * Math.PI); g.stroke();
      g.beginPath(); g.moveTo(X, Y - 5); g.lineTo(X, Y - 16); g.stroke();
      g.fillStyle = PAPER; g.fillRect(X - 9, Y - 34, 18, 18);
      g.fillStyle = PLATE; g.font = '700 13px "Inter Tight", system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(q.label, X, Y - 20.5); g.textAlign = 'start';
    }
    const ring = (X, Y, color, rr, w) => {
      g.lineWidth = w + 2.5; g.strokeStyle = PLATE; g.beginPath(); g.arc(X, Y, rr, 0, 2 * Math.PI); g.stroke();
      g.lineWidth = w; g.strokeStyle = color; g.beginPath(); g.arc(X, Y, rr, 0, 2 * Math.PI); g.stroke();
    };
    if (S.hover && S.hover.kind !== 'pin') { const [X, Y] = toScreen(S.hover.x, S.hover.y); ring(X, Y, 'rgba(245,241,232,0.6)', 6, 1.25); }
    if (S.cur !== null) {
      const [x, y] = place(S.cur), [X, Y] = toScreen(x, y);
      if (vis(X, Y, 0)) {
        g.strokeStyle = 'rgba(245,241,232,0.32)'; g.lineWidth = hair;
        g.beginPath(); g.moveTo(0, Y); g.lineTo(X - 14, Y); g.moveTo(X + 14, Y); g.lineTo(css, Y); g.moveTo(X, 0); g.lineTo(X, Y - 14); g.moveTo(X, Y + 14); g.lineTo(X, css); g.stroke();
      }
      ring(X, Y, PAPER, 9, 1.75);
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(X + dx * 11, Y + dy * 11); g.lineTo(X + dx * 15, Y + dy * 15); }
      g.stroke();
    }
    c.dataset.layer = L;
  }

  // nearest drawn mark within NEAR CSS pixels of (X, Y), or null
  function nearest(X, Y) {
    if (S.layer === 'density') {                      // a pin's diamond sits 13 px above its square's centre
      for (const p of S.pinCells) { const [sx, sy] = toScreen(p.x, p.y); if (Math.abs(sx - X) <= 6 && Y >= sy - 19 && Y <= sy - 7) return { kind: 'pin', x: p.x, y: p.y, count: p.count, pin: p }; }
    }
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
    if (S.pair) S.pair.forEach((q, i) => { const [sx, sy] = toScreen(...q.p), d = (sx - X) ** 2 + (sy - Y) ** 2; if (d <= bd) { bd = d; best = { kind: 'pair', i, x: q.p[0], y: q.p[1], label: q.label }; } });
    if (best) best.rank = best.kind === 'bright' ? S.bright[best.i][0] : best.kind === 'named' ? S.named[best.i][0] : best.kind === 'pair' ? S.pair[best.i].rank : S.classics[best.i].rank;
    return best;
  }
  function exactAt(X, Y) {                              // the method whose number falls at this point
    const [wx, wy] = toWorld(X, Y);
    const px = Math.min(PICK - 1, Math.max(0, Math.floor(wx * PICK))), py = Math.min(PICK - 1, Math.max(0, Math.floor(wy * PICK)));
    const d = BigInt(Unrung.hilbertInv(PICK, px, py)), T = BigInt(S.total), M = BigInt(PICK) * BigInt(PICK);
    return Math.min(S.total - 1, Number((d * T + M - 1n) / M));
  }

  function point(e) { const b = S.canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }

  // the number under the pointer, bottom left on the plate
  function readout(r) {
    S.readRank = r;
    if (S.readRaf) return;
    S.readRaf = requestAnimationFrame(() => { S.readRaf = 0; if (S.read) S.read.textContent = S.readRank === null ? '' : 'No. ' + (S.readRank + 1).toLocaleString('en-US'); });
  }

  function tip(h) {
    const el = S.tip;
    if (!h) { el.hidden = true; return; }
    el.textContent = S.describe(h);
    el.hidden = false;
    const [X, Y0] = toScreen(h.x, h.y), Y = h.kind === 'pin' ? Y0 - 13 : Y0, w = el.offsetWidth, ht = el.offsetHeight;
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
      if (e.pointerType === 'mouse') {
        const [X, Y] = point(e);
        readout(exactAt(X, Y));
        if (!p) {
          const h = nearest(X, Y), key = x => x && (x.kind === 'pin' ? 'pin' + x.pin.c : x.rank);
          if (key(h) !== key(S.hover)) { S.hover = h; S.hoverPin = h && h.kind === 'pin' ? h.pin : null; schedule(); tip(h); }
        }
      }
    });
    const end = e => {
      const p = S.ptr.get(e.pointerId);
      S.ptr.delete(e.pointerId);
      if (!p || e.type === 'pointercancel' || p.moved || S.pinch || S.pinched) { if (!S.ptr.size) S.pinched = false; return; }
      const [X, Y] = point(e), h = nearest(X, Y), r = h && h.kind !== 'pin' ? h.rank : exactAt(X, Y);
      readout(r);
      S.onPick(r, h ? h.kind : 'point', e);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { S.hover = null; S.hoverPin = null; schedule(); tip(null); } });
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

  // move the view to (k, cx, cy), with a short animation unless the reader prefers reduced motion
  let anim = 0;
  function moveTo(to) {
    const from = { k: S.k, cx: S.cx, cy: S.cy }, tok = ++anim;
    if (reduced()) { Object.assign(S, to); clampView(); schedule(); return; }
    const t0 = performance.now(), dur = 450;
    const stepf = now => {
      if (tok !== anim) return;
      const u = Math.min(1, (now - t0) / dur), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      S.k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e);
      S.cx = from.cx + (to.cx - from.cx) * e; S.cy = from.cy + (to.cy - from.cy) * e;
      if (u >= 1) Object.assign(S, to);
      clampView(); draw();
      if (u < 1) requestAnimationFrame(stepf);
    };
    requestAnimationFrame(stepf);
  }
  // centre a method, zoomed in
  function focus(r, k) { const [x, y] = place(r); S.cur = r; moveTo({ k: k || 8, cx: x, cy: y }); }
  // pan only if the method is near or past the edge of the view
  function follow(r) {
    const [x, y] = place(r), [X, Y] = toScreen(x, y), m = S.css * 0.12;
    if (X < m || Y < m || X > S.css - m || Y > S.css - m) moveTo({ k: S.k, cx: x, cy: y });
  }
  // two labelled pins, both fitted into view; null clears them
  function setPair(list) {
    S.pair = list ? list.map(q => ({ rank: q.rank, label: q.label, p: place(q.rank) })) : null;
    if (!S.pair) { schedule(); return; }
    const xs = S.pair.map(q => q.p[0]), ys = S.pair.map(q => q.p[1]);
    // fit both pins into the plate left of the zoom buttons, with room for the letter boxes
    const z = S.canvas.parentElement.querySelector('.zoom'), cw = z ? z.offsetWidth + 20 : 0, m = 36;
    const aw = S.css - cw - 2 * m, ah = S.css - 2 * m;
    const sx = Math.max(Math.max(...xs) - Math.min(...xs), 1e-6), sy = Math.max(Math.max(...ys) - Math.min(...ys), 1e-6);
    const midx = (Math.max(...xs) + Math.min(...xs)) / 2, midy = (Math.max(...ys) + Math.min(...ys)) / 2, zb = z ? z.offsetTop + z.offsetHeight + 8 : 0;
    const view = k => {
      const h = 0.5 / k, cx = Math.min(1 - h, Math.max(h, midx - (m + aw / 2 - S.css / 2) / (k * S.css))), cy = Math.min(1 - h, Math.max(h, midy));
      const clear = S.pair.every(q => { const X = (q.p[0] - cx) * k * S.css + S.css / 2, Y = (q.p[1] - cy) * k * S.css + S.css / 2;
        return X >= 8 && X <= S.css - 8 && Y >= 24 && Y <= S.css - 8 && !(X > S.css - cw - 8 && Y < zb); });
      return { v: { k, cx, cy }, clear };
    };
    // the edge clamp can push a pin back under the buttons: try zooming out, then in, and take the first clear view
    const k0 = Math.min(64, Math.max(1, Math.min(aw / (sx * S.css), ah / (sy * S.css)))), ks = [];
    for (let k = k0; ; k = Math.max(1, k / 1.2)) { ks.push(k); if (k === 1) break; }
    for (let k = k0 * 1.2; k <= 64; k *= 1.2) ks.push(k);
    const best = ks.map(view).find(t => t.clear) || view(k0);
    moveTo(best.v);
  }

  function setCurrent(r) { S.cur = r; schedule(); }
  function setBatch(on) { S.batch = on; schedule(); }
  function setLayer(v) { S.layer = v; S.hover = null; S.hoverPin = null; tip(null); schedule(); }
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
    return { k: S.k, cx: S.cx, cy: S.cy, css: S.css, dpr: S.dpr, bright: S.bright.length, named: S.named ? S.named.length : 0,
      classics: S.classics.length, cur: S.cur, touchAction: S.canvas.style.touchAction, layer: S.layer, pins: S.pinCells.length,
      pinCounts: S.pinCells.map(p => p.count), pair: S.pair ? S.pair.map(q => ({ rank: q.rank, label: q.label, xy: toScreen(...q.p) })) : [],
      read: S.readRank, screenOf: r => toScreen(...place(r)), pinScreen: i => { const p = S.pinCells[i], [X, Y] = toScreen(p.x, p.y); return [X, Y - 13]; } };
  }

  window.Sky = { init, layout, focus, follow, setPair, setCurrent, setBatch, setLayer, cellInfo, randomUnnamed, info, reset, exactAt };
})();
