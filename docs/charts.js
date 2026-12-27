// Small SVG charts drawn at the container's width, in print style: grey for all possible methods, vermilion for named
// methods, ink dashed with square markers for a second series, thin axes and direct labels. No library.
'use strict';
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const C = { axis: '#141413', text: '#57534E', ink: '#141413', space: '#141413', named: '#E84E1B', ref: '#57534E', grid: 'rgba(20,20,19,.08)', paper: '#F5F1E8' };
  const FONT = 'IBM Plex Sans, system-ui, sans-serif', MONO = 'IBM Plex Mono, ui-monospace, monospace';

  function el(name, attrs, parent, txt) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
    if (txt !== undefined) e.textContent = txt;
    if (parent) parent.appendChild(e);
    return e;
  }
  function svg(container, w, h, label) {
    const s = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label, 'font-family': FONT });
    container.replaceChildren(s);
    return s;
  }
  const f2 = v => v.toFixed(2);

  // Distribution of one metric: all possible methods as grey bars, named methods as a vermilion stepped line.
  function dist(container, o) {
    const W = Math.max(240, container.clientWidth), H = 150, L = 4, R = 4, T = 8, B = 30;
    const s = svg(container, W, H, o.label);
    const n = o.values.length, bw = (W - L - R) / n;
    const max = Math.max(...o.a, ...o.b) * 1.08, y = v => T + (H - T - B) * (1 - v / max);
    o.a.forEach((v, i) => el('rect', { x: L + i * bw + 0.5, y: y(v), width: Math.max(1, bw - 1), height: H - B - y(v), fill: C.space, 'fill-opacity': 0.22 }, s));
    let d = '';
    o.b.forEach((v, i) => { d += (i ? 'L' : 'M') + (L + i * bw) + ',' + y(v) + 'H' + (L + (i + 1) * bw); });
    el('path', { d, fill: 'none', stroke: C.named, 'stroke-width': 2, 'stroke-linejoin': 'round' }, s);
    el('line', { x1: L, x2: W - R, y1: H - B + 0.5, y2: H - B + 0.5, stroke: C.axis }, s);
    const step = Math.ceil(n / Math.max(2, Math.floor((W - L - R) / 34)));
    o.values.forEach((v, i) => {
      if (i % step) return;
      el('text', { x: L + (i + 0.5) * bw, y: H - B + 15, 'text-anchor': 'middle', fill: C.text, 'font-size': 12, 'font-family': MONO }, s, String(v));
    });
    el('text', { x: W - R, y: H - 2, 'text-anchor': 'end', fill: C.text, 'font-size': 12 }, s, o.xTitle);
  }

  // Dot and interval rows on a shared 0..1 axis with the 0.5 line, labelled where it is drawn.
  function forest(container, rows, o) {
    o = o || {};
    const W = Math.max(260, container.clientWidth), lab = Math.min(200, W * 0.42), rh = 40, T = 20, B = 26;
    const H = T + rows.length * rh + B, x0 = lab + 10, x1 = W - 14, x = v => x0 + (x1 - x0) * v;
    const s = svg(container, W, H, o.label || rows.map(r => `${r.label}: ${f2(r.value)} (${f2(r.ci[0])} to ${f2(r.ci[1])})`).join('; '));
    el('line', { x1: x0, x2: x1, y1: H - B + 0.5, y2: H - B + 0.5, stroke: C.axis }, s);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      if (t === 0.5) el('line', { x1: x(t), x2: x(t), y1: T - 4, y2: H - B, stroke: C.ref, 'stroke-dasharray': '3 3' }, s);
      el('line', { x1: x(t), x2: x(t), y1: H - B, y2: H - B + 4, stroke: C.axis }, s);
      el('text', { x: x(t), y: H - 6, 'text-anchor': 'middle', fill: C.text, 'font-size': 12, 'font-family': MONO }, s, String(t));
    }
    el('text', { x: x(0.5) + 5, y: T - 8, fill: C.text, 'font-size': 12 }, s, 'no difference');
    rows.forEach((r, i) => {
      const cy = T + i * rh + rh / 2, color = r.color || C.named;
      const words = r.label.split(' '), lines = [''];
      for (const w of words) { if ((lines[lines.length - 1] + ' ' + w).length > lab / 6.8 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim(); }
      lines.forEach((ln, k) => el('text', { x: lab, y: cy + 4 + (k - (lines.length - 1) / 2) * 14, 'text-anchor': 'end', fill: C.ink, 'font-size': 12.5 }, s, ln));
      el('line', { x1: x(r.ci[0]), x2: x(r.ci[1]), y1: cy, y2: cy, stroke: color, 'stroke-width': 2 }, s);
      for (const e of r.ci) el('line', { x1: x(e), x2: x(e), y1: cy - 5, y2: cy + 5, stroke: color, 'stroke-width': 1 }, s);
      if (r.color) el('rect', { x: x(r.value) - 5, y: cy - 5, width: 10, height: 10, fill: color }, s);
      else el('circle', { cx: x(r.value), cy, r: 5.5, fill: color }, s);
      const away = r.value >= 0.5; // label on the side away from the no-difference line
      el('text', { x: x(away ? r.ci[1] : r.ci[0]) + (away ? 8 : -8), y: cy + 4, 'text-anchor': away ? 'start' : 'end', fill: C.ink, 'font-size': 12.5, 'font-weight': 600, 'font-family': MONO }, s, f2(r.value));
    });
  }

  // Runs against smoothness. Grey squares: how many possible methods; vermilion dots: how many named ones (area).
  // Turns are drawn falling to the right, so up and right means more runs and a smoother line.
  function scatter(container, o) {
    const W = Math.max(260, container.clientWidth), H = Math.min(430, Math.round(W * 0.76)), L = 34, R = 4, T = 8, B = 40;
    const G = o.grid, dr = G.runs_step, dt = G.turns_step, col = o.withoutBatch ? 4 : 3;
    const cells = G.cells.filter(c => c[2] >= G.min_possible);
    const r0 = Math.min(...cells.map(c => c[0])), r1 = Math.max(...cells.map(c => c[0])) + dr;
    const t0 = Math.min(...cells.map(c => c[1])), t1 = Math.max(...cells.map(c => c[1])) + dt;
    const x = t => L + (W - L - R) * (t1 - t) / (t1 - t0), y = r => H - B - (H - T - B) * (r - r0) / (r1 - r0);
    const cw = (W - L - R) * dt / (t1 - t0), chh = (H - T - B) * dr / (r1 - r0);
    const maxP = Math.max(...cells.map(c => c[2])), maxN = Math.max(...cells.map(c => c[col]));
    const s = svg(container, W, H, o.label);
    for (const c of cells) el('rect', { x: x(c[1] + dt) + 0.5, y: y(c[0] + dr) + 0.5, width: cw - 1, height: chh - 1, fill: C.space, 'fill-opacity': (0.04 + 0.34 * Math.sqrt(c[2] / maxP)).toFixed(3) }, s);
    const rad = Math.min(cw, chh) * 0.62;
    for (const c of cells) if (c[col]) el('circle', { cx: x(c[1] + dt / 2), cy: y(c[0] + dr / 2), r: Math.max(1.2, rad * Math.sqrt(c[col] / maxN)).toFixed(2), fill: C.named, stroke: C.paper, 'stroke-width': 0.75 }, s);
    const mx = x(o.medianTurns), my = y(o.medianRuns + 1);
    el('rect', { x: mx, y: T + 1, width: W - R - mx - 1, height: my - T - 1, fill: 'none', stroke: C.ink, 'stroke-width': 1, 'stroke-dasharray': '4 3' }, s);
    el('text', { x: W - R - 6, y: T + 16, 'text-anchor': 'end', fill: C.ink, 'font-size': 12, 'font-weight': 600 }, s, 'more runs, smoother line');
    el('line', { x1: L, x2: W - R, y1: H - B + 0.5, y2: H - B + 0.5, stroke: C.axis }, s);
    el('line', { x1: L - 0.5, x2: L - 0.5, y1: T, y2: H - B, stroke: C.axis }, s);
    for (let r = Math.ceil(r0 / 10) * 10; r < r1; r += 10) el('text', { x: L - 6, y: y(r + 0.5) + 4, 'text-anchor': 'end', fill: C.text, 'font-size': 12, 'font-family': MONO }, s, String(r));
    for (let t = Math.ceil(t0 / 20) * 20; t < t1; t += 20) el('text', { x: x(t + 2), y: H - B + 15, 'text-anchor': 'middle', fill: C.text, 'font-size': 12, 'font-family': MONO }, s, String(t));
    el('text', { x: 10, y: (T + H - B) / 2, 'text-anchor': 'middle', transform: `rotate(-90 10 ${(T + H - B) / 2})`, fill: C.text, 'font-size': 12 }, s, 'runs');
    el('text', { x: L, y: H - 4, fill: C.text, 'font-size': 12 }, s, 'jagged: more turns');
    el('text', { x: W - R, y: H - 4, 'text-anchor': 'end', fill: C.text, 'font-size': 12 }, s, 'fewer turns: smooth \u2192');
    if (o.edgeNote) {                                 // the column of named methods at the left edge
      const edge = Math.max(...cells.map(c => c[1])), ex = x(edge + dt / 2), top = Math.max(26, Math.min(...cells.filter(c => c[1] === edge && c[col]).map(c => y(c[0] + dr))));
      el('line', { x1: ex, x2: ex + 14, y1: top - 2, y2: top - 14, stroke: C.ink, 'stroke-width': 1 }, s);
      el('text', { x: ex + 16, y: top - 14, fill: C.ink, 'font-size': 12, 'font-weight': 600 }, s, o.edgeNote);
    }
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

  // Small multiples over time bins on one shared 0..1 axis. panels: [{title, lines:[{name, color, dash, marker, ring, note, pts:[{v, lo, hi}]}]}]
  // Lines are labelled at their right end; note: {i, text} annotates one point.
  function timeline(container, o) {
    const W = Math.max(280, container.clientWidth), cols = W >= 900 ? 3 : 1, gap = 28;
    const pw = (W - gap * (cols - 1)) / cols, ph = o.height || 236, L = 30, R = 78, T = o.height ? 22 : 46, B = 30, n = o.bins.length;
    const rowsN = Math.ceil(o.panels.length / cols), H = rowsN * (ph + (o.height ? 0 : 14));
    const s = svg(container, W, H, o.label);
    o.panels.forEach((p, k) => {
      const ox = (k % cols) * (pw + gap), oy = Math.floor(k / cols) * (ph + 14);
      const g = el('g', { transform: `translate(${ox},${oy})` }, s);
      const x0 = L, x1 = pw - R, bw = (x1 - x0) / n, x = i => x0 + (i + 0.5) * bw, y = v => T + (ph - T - B) * (1 - v);
      if (p.title) el('text', { x: 0, y: 14, fill: C.ink, 'font-size': 14, 'font-weight': 600 }, g, p.title);
      el('rect', { x: x0, y: T, width: bw, height: ph - T - B, fill: C.ink, 'fill-opacity': 0.05 }, g);       // pooled first bin
      el('line', { x1: x0, x2: x1, y1: y(0) + 0.5, y2: y(0) + 0.5, stroke: C.axis }, g);
      for (const t of [0, 0.5, 1]) el('text', { x: x0 - 6, y: y(t) + 4, 'text-anchor': 'end', fill: C.text, 'font-size': 12, 'font-family': MONO }, g, String(t));
      el('line', { x1: x0, x2: x1, y1: y(0.5), y2: y(0.5), stroke: C.ref, 'stroke-dasharray': '3 3' }, g);
      el('text', { x: x1 + 6, y: y(0.5) + 4, fill: C.text, 'font-size': 12 }, g, 'no difference');
      for (const m of o.markers) {
        const i = o.bins.findIndex(b => m.year >= b.from && m.year <= b.to);
        if (i < 0) continue;
        const b = o.bins[i], mx = x0 + (i + (m.year - b.from + 0.5) / (b.to - b.from + 1)) * bw;
        el('line', { x1: mx, x2: mx, y1: T - 4, y2: ph - B, stroke: C.ink, 'stroke-width': 1, 'stroke-dasharray': '1 3' }, g);
        el('text', { x: mx, y: T - 8, 'text-anchor': 'middle', fill: C.text, 'font-size': 12, 'font-family': MONO }, g, String(m.year));
      }
      const ends = [];
      for (const ln of p.lines) {
        const top = [], bot = [];
        ln.pts.forEach((q, i) => { top.push(x(i) + ',' + y(q.hi)); bot.unshift(x(i) + ',' + y(q.lo)); });
        el('path', { d: 'M' + top.join('L') + 'L' + bot.join('L') + 'Z', fill: ln.color, 'fill-opacity': ln.dash ? 0.07 : 0.13 }, g);
        el('polyline', { points: ln.pts.map((q, i) => x(i) + ',' + y(q.v)).join(' '), fill: 'none', stroke: ln.color, 'stroke-width': ln.dash ? 1.5 : 2.2, 'stroke-dasharray': ln.dash || null, 'stroke-linejoin': 'round' }, g);
        ln.pts.forEach((q, i) => el(ln.marker === 'square' ? 'rect' : 'circle', ln.marker === 'square'
          ? { x: x(i) - 3, y: y(q.v) - 3, width: 6, height: 6, fill: ln.color }
          : { cx: x(i), cy: y(q.v), r: 3, fill: ln.color }, g));
        for (const i of ln.ring || []) {               // points the text talks about
          el('circle', { cx: x(i), cy: y(ln.pts[i].v), r: 7, fill: 'none', stroke: C.ink, 'stroke-width': 1.25 }, g);
          el('text', { x: x(i), y: y(ln.pts[i].v) - 12, 'text-anchor': 'middle', fill: C.ink, 'font-size': 12.5, 'font-weight': 600, 'font-family': MONO }, g, f2(ln.pts[i].v));
        }
        if (ln.note) {
          const q = ln.pts[ln.note.i], nx = x(ln.note.i), ny = y(q.v), up = q.v < 0.75;
          el('line', { x1: nx, x2: nx, y1: ny + (up ? -6 : 6), y2: ny + (up ? -22 : 22), stroke: C.ink, 'stroke-width': 1 }, g);
          el('text', { x: nx, y: ny + (up ? -26 : 34), 'text-anchor': 'middle', fill: C.ink, 'font-size': 12, 'font-weight': 600, 'data-note': '1' }, g, ln.note.text);
        }
        if (ln.name) ends.push({ y: y(ln.pts[n - 1].v), name: ln.name, color: ln.color === C.named ? '#B8360D' : C.ink });
      }
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
      for (const e of ends) el('text', { x: x(n - 1) + 8, y: e.y + 4, fill: e.color, 'font-size': 12, 'font-weight': 600 }, g, e.name);
      o.bins.forEach((b, i) => {                       // a tick for every period, a label for every other one
        el('line', { x1: x(i), x2: x(i), y1: ph - B, y2: ph - B + 4, stroke: C.axis }, g);
        if (i % (pw < 480 ? 3 : 2)) return;
        el('text', { x: x(i), y: ph - B + 17, 'text-anchor': i ? 'middle' : 'start', dx: i ? 0 : -bw / 2, fill: C.text, 'font-size': 12, 'font-family': MONO }, g, b.pooled ? 'to ' + b.to : b.label);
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
