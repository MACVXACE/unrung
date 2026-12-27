// Small SVG charts drawn at the container's width. No library.
'use strict';
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const C = { grid: '#2a2e4f', axis: '#9195b3', text: '#b3b6cc', ink: '#ecebe6', space: '#3987e5', named: '#c98500', ref: '#6d7196' };

  function el(name, attrs, parent, txt) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (txt !== undefined) e.textContent = txt;
    if (parent) parent.appendChild(e);
    return e;
  }
  function svg(container, w, h, label) {
    const s = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label });
    container.replaceChildren(s);
    return s;
  }
  const f2 = v => v.toFixed(2);

  // Distribution of one metric: all possible methods as filled bars, named methods as a stepped line.
  function dist(container, o) {
    const W = Math.max(240, container.clientWidth), H = 150, L = 8, R = 8, T = 8, B = 30;
    const s = svg(container, W, H, o.label);
    const n = o.values.length, bw = (W - L - R) / n;
    const max = Math.max(...o.a, ...o.b) * 1.08, y = v => T + (H - T - B) * (1 - v / max);
    o.a.forEach((v, i) => el('rect', { x: L + i * bw + 0.5, y: y(v), width: Math.max(1, bw - 1), height: H - B - y(v), fill: C.space, opacity: 0.75 }, s));
    let d = '';
    o.b.forEach((v, i) => { d += (i ? 'L' : 'M') + (L + i * bw) + ',' + y(v) + 'H' + (L + (i + 1) * bw); });
    el('path', { d, fill: 'none', stroke: C.named, 'stroke-width': 2, 'stroke-linejoin': 'round' }, s);
    el('line', { x1: L, x2: W - R, y1: H - B + 0.5, y2: H - B + 0.5, stroke: C.axis }, s);
    const step = Math.ceil(n / Math.max(2, Math.floor((W - L - R) / 34)));
    o.values.forEach((v, i) => {
      if (i % step) return;
      el('text', { x: L + (i + 0.5) * bw, y: H - B + 15, 'text-anchor': 'middle', fill: C.text, 'font-size': 11 }, s, String(v));
    });
    el('text', { x: W - R, y: H - 4, 'text-anchor': 'end', fill: C.axis, 'font-size': 11 }, s, o.xTitle);
  }

  // Dot and interval rows on a shared 0..1 axis with the 0.5 line.
  function forest(container, rows, o) {
    o = o || {};
    const W = Math.max(260, container.clientWidth), lab = Math.min(200, W * 0.42), rh = 40, T = 6, B = 26;
    const H = T + rows.length * rh + B, x0 = lab + 10, x1 = W - 14, x = v => x0 + (x1 - x0) * v;
    const s = svg(container, W, H, o.label || rows.map(r => `${r.label}: ${f2(r.value)} (${f2(r.ci[0])} to ${f2(r.ci[1])})`).join('; '));
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      el('line', { x1: x(t), x2: x(t), y1: T, y2: H - B, stroke: t === 0.5 ? C.ref : C.grid, 'stroke-dasharray': t === 0.5 ? '4 3' : '' }, s);
      el('text', { x: x(t), y: H - 8, 'text-anchor': 'middle', fill: C.text, 'font-size': 11 }, s, t === 0.5 ? '0.5' : String(t));
    }
    rows.forEach((r, i) => {
      const cy = T + i * rh + rh / 2;
      const words = r.label.split(' '), lines = [''];
      for (const w of words) { if ((lines[lines.length - 1] + ' ' + w).length > lab / 6.6 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim(); }
      lines.forEach((ln, k) => el('text', { x: lab, y: cy + 4 + (k - (lines.length - 1) / 2) * 14, 'text-anchor': 'end', fill: C.ink, 'font-size': 12.5 }, s, ln));
      el('line', { x1: x(r.ci[0]), x2: x(r.ci[1]), y1: cy, y2: cy, stroke: r.color || C.named, 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.55 }, s);
      el('circle', { cx: x(r.value), cy, r: 5.5, fill: r.color || C.named, stroke: '#0e1020', 'stroke-width': 1.5 }, s);
      const right = x(r.value) > (x0 + x1) / 2;
      el('text', { x: x(right ? r.ci[0] : r.ci[1]) + (right ? -8 : 8), y: cy + 4, 'text-anchor': right ? 'end' : 'start', fill: C.ink, 'font-size': 12.5, 'font-weight': 600 }, s, f2(r.value));
    });
  }

  // Runs against smoothness. Blue squares: how many possible methods; gold dots: how many named ones (area).
  // Turns are drawn falling to the right, so up and right means more runs and a smoother line.
  function scatter(container, o) {
    const W = Math.max(260, container.clientWidth), H = Math.min(430, Math.round(W * 0.76)), L = 42, R = 6, T = 8, B = 42;
    const G = o.grid, dr = G.runs_step, dt = G.turns_step, col = o.withoutBatch ? 4 : 3;
    const cells = G.cells.filter(c => c[2] >= G.min_possible);
    const r0 = Math.min(...cells.map(c => c[0])), r1 = Math.max(...cells.map(c => c[0])) + dr;
    const t0 = Math.min(...cells.map(c => c[1])), t1 = Math.max(...cells.map(c => c[1])) + dt;
    const x = t => L + (W - L - R) * (t1 - t) / (t1 - t0), y = r => H - B - (H - T - B) * (r - r0) / (r1 - r0);
    const cw = (W - L - R) * dt / (t1 - t0), chh = (H - T - B) * dr / (r1 - r0);
    const maxP = Math.max(...cells.map(c => c[2])), maxN = Math.max(...cells.map(c => c[col]));
    const s = svg(container, W, H, o.label);
    el('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: '#0b0d1a' }, s);
    for (const c of cells) el('rect', { x: x(c[1] + dt) + 0.5, y: y(c[0] + dr) + 0.5, width: cw - 1, height: chh - 1, fill: C.space, opacity: (0.05 + 0.8 * Math.sqrt(c[2] / maxP)).toFixed(3) }, s);
    const rad = Math.min(cw, chh) * 0.62;
    for (const c of cells) if (c[col]) el('circle', { cx: x(c[1] + dt / 2), cy: y(c[0] + dr / 2), r: Math.max(1.2, rad * Math.sqrt(c[col] / maxN)).toFixed(2), fill: '#ffb52e', stroke: '#0b0d1a', 'stroke-width': 0.75 }, s);
    const mx = x(o.medianTurns), my = y(o.medianRuns + 1);
    el('rect', { x: mx, y: T + 1, width: W - R - mx - 1, height: my - T - 1, fill: 'none', stroke: C.text, 'stroke-width': 1.25, 'stroke-dasharray': '5 4' }, s);
    el('text', { x: W - R - 8, y: T + 18, 'text-anchor': 'end', fill: C.ink, 'font-size': 12, 'font-weight': 600 }, s, 'more runs, smoother line');
    for (let r = Math.ceil(r0 / 10) * 10; r < r1; r += 10) el('text', { x: L - 6, y: y(r + 0.5) + 4, 'text-anchor': 'end', fill: C.text, 'font-size': 11 }, s, String(r));
    for (let t = Math.ceil(t0 / 20) * 20; t < t1; t += 20) el('text', { x: x(t + 2), y: H - B + 15, 'text-anchor': 'middle', fill: C.text, 'font-size': 11 }, s, String(t));
    el('text', { x: 11, y: (T + H - B) / 2, 'text-anchor': 'middle', transform: `rotate(-90 11 ${(T + H - B) / 2})`, fill: C.text, 'font-size': 11.5 }, s, 'runs');
    el('text', { x: L, y: H - 6, fill: C.text, 'font-size': 11.5 }, s, 'jagged: more turns');
    el('text', { x: W - R, y: H - 6, 'text-anchor': 'end', fill: C.text, 'font-size': 11.5 }, s, 'fewer turns: smooth \u2192');
    const tip = document.querySelector('#chart-tip'), int = v => v.toLocaleString('en-US');
    s.addEventListener('pointermove', e => {
      const b = s.getBoundingClientRect(), t = t1 - (e.clientX - b.left - L) / (W - L - R) * (t1 - t0), r = r0 + (H - B - (e.clientY - b.top)) / (H - T - B) * (r1 - r0);
      const c = cells.find(c => r >= c[0] && r < c[0] + dr && t >= c[1] && t < c[1] + dt);
      tip.hidden = !c;
      if (!c) return;
      tip.textContent = `${c[0]} or ${c[0] + 1} runs, ${c[1]} or ${c[1] + 4} turns: ${int(c[2])} possible, ${int(c[col])} named`;
      tip.style.left = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 12)) + 'px';
      tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + 'px';
    });
    for (const ev of ['pointerleave', 'pointercancel']) s.addEventListener(ev, () => { tip.hidden = true; });
  }

  // Small multiples over time bins on one shared 0..1 axis. panels: [{title, lines:[{name, color, dash, pts:[{v, lo, hi}]}]}]
  function timeline(container, o) {
    const W = Math.max(280, container.clientWidth), cols = W >= 900 ? 3 : 1, gap = 28;
    const pw = (W - gap * (cols - 1)) / cols, ph = o.height || 236, L = 34, R = 10, T = o.height ? 16 : 44, B = 30, n = o.bins.length;
    const rowsN = Math.ceil(o.panels.length / cols), H = rowsN * (ph + (o.height ? 0 : 14));
    const s = svg(container, W, H, o.label);
    o.panels.forEach((p, k) => {
      const ox = (k % cols) * (pw + gap), oy = Math.floor(k / cols) * (ph + 14);
      const g = el('g', { transform: `translate(${ox},${oy})` }, s);
      const x0 = L, x1 = pw - R, bw = (x1 - x0) / n, x = i => x0 + (i + 0.5) * bw, y = v => T + (ph - T - B) * (1 - v);
      el('text', { x: 0, y: 14, fill: C.ink, 'font-size': 14, 'font-weight': 600 }, g, p.title);
      el('rect', { x: x0, y: T, width: bw, height: ph - T - B, fill: '#1b1f3a', opacity: 0.6 }, g);       // pooled first bin
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        el('line', { x1: x0, x2: x1, y1: y(t), y2: y(t), stroke: t === 0.5 ? C.ref : C.grid, 'stroke-dasharray': t === 0.5 ? '4 3' : '' }, g);
        el('text', { x: x0 - 6, y: y(t) + 4, 'text-anchor': 'end', fill: C.text, 'font-size': 11 }, g, String(t));
      }
      for (const m of o.markers) {
        const i = o.bins.findIndex(b => m.year >= b.from && m.year <= b.to);
        if (i < 0) continue;
        const b = o.bins[i], mx = x0 + (i + (m.year - b.from + 0.5) / (b.to - b.from + 1)) * bw;
        el('line', { x1: mx, x2: mx, y1: T - 4, y2: ph - B, stroke: C.axis, 'stroke-width': 1, 'stroke-dasharray': '2 3' }, g);
        el('text', { x: mx, y: T - 8, 'text-anchor': 'middle', fill: C.text, 'font-size': 11 }, g, String(m.year));
      }
      for (const ln of p.lines) {
        let band = '', top = [], bot = [];
        ln.pts.forEach((q, i) => { top.push(x(i) + ',' + y(q.hi)); bot.unshift(x(i) + ',' + y(q.lo)); });
        band = 'M' + top.join('L') + 'L' + bot.join('L') + 'Z';
        el('path', { d: band, fill: ln.color, opacity: 0.16 }, g);
        el('polyline', { points: ln.pts.map((q, i) => x(i) + ',' + y(q.v)).join(' '), fill: 'none', stroke: ln.color, 'stroke-width': 2.2, 'stroke-dasharray': ln.dash || '', 'stroke-linejoin': 'round' }, g);
        ln.pts.forEach((q, i) => el(ln.marker === 'square' ? 'rect' : 'circle', ln.marker === 'square'
          ? { x: x(i) - 3.2, y: y(q.v) - 3.2, width: 6.4, height: 6.4, fill: ln.color }
          : { cx: x(i), cy: y(q.v), r: 3.2, fill: ln.color }, g));
        for (const i of ln.ring || []) {               // points the text talks about
          el('circle', { cx: x(i), cy: y(ln.pts[i].v), r: 7, fill: 'none', stroke: C.ink, 'stroke-width': 1.75 }, g);
          el('text', { x: x(i), y: y(ln.pts[i].v) - 13, 'text-anchor': 'middle', fill: C.ink, 'font-size': 12.5, 'font-weight': 600 }, g, f2(ln.pts[i].v));
        }
      }
      o.bins.forEach((b, i) => {                       // a tick for every period, a label for every other one
        el('line', { x1: x(i), x2: x(i), y1: ph - B, y2: ph - B + 4, stroke: C.axis }, g);
        if (i % 2) return;
        el('text', { x: x(i), y: ph - B + 17, 'text-anchor': i ? 'middle' : 'start', dx: i ? 0 : -bw / 2, fill: b.pooled ? C.axis : C.text, 'font-size': 11 }, g, b.pooled ? 'to ' + b.to : b.label);
      });
    });
  }

  function table(container, head, rows) {
    const t = document.createElement('table');
    const tr = t.createTHead().insertRow();
    for (const x of head) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = x; tr.appendChild(th); }
    const tb = t.createTBody();
    for (const r of rows) { const row = tb.insertRow(); r.forEach((c, i) => { const cell = i ? row.insertCell() : document.createElement('th'); if (!i) { cell.scope = 'row'; row.appendChild(cell); } cell.append(c); }); }
    container.replaceChildren(t);
  }

  window.Charts = { dist, forest, scatter, timeline, table, C };
})();
