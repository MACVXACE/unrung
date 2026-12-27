// The listening test. Nothing that tells the two patterns apart (name, number, score, colour, loudness,
// tempo) reaches the DOM, the accessibility tree or the URL until the reader has picked one.
'use strict';
(function (root) {
  // Share of all possible methods with a lower value, ties counted half, in percent (exact counts).
  function percentile(values, counts, v) {
    let below = 0, tie = 0, total = 0;
    values.forEach((x, i) => { total += counts[i]; if (x < v) below += counts[i]; else if (x === v) tie += counts[i]; });
    return 100 * (below + tie / 2) / total;
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { percentile }; return; }

  const ROWS = 16, BELL = 2;
  const $ = s => document.querySelector(s);
  let D, R, call, onFind, fmtInt, pair = null, last = -1, queued = null, token = 0, tally = { right: 0, n: 0 };
  const panels = [0, 1].map(i => ({ el: null, canvas: null, progress: -1 }));

  function init(o) {
    D = o.challenge; R = o.results; call = o.call; onFind = o.onFind; fmtInt = o.fmtInt;
    panels.forEach((p, i) => { p.el = $('#panel-' + i); p.canvas = p.el.querySelector('canvas'); });
    $('#ch-play').addEventListener('click', () => play('ab'));
    for (const b of document.querySelectorAll('[data-play]')) b.addEventListener('click', () => play(+b.dataset.play));
    for (const b of document.querySelectorAll('[data-pick]')) b.addEventListener('click', () => pick(+b.dataset.pick));
    $('#ch-another').addEventListener('click', () => { Bells.stop(); newPair(); $('#ch-play').focus(); });
    $('#ch-find').addEventListener('click', () => onFind(pair.classic.rank));
    window.addEventListener('resize', () => panels.forEach((p, i) => drawPanel(p, pair && pair.rows ? pair.rows[i] : null)));
    newPair();
  }

  function newPair() {
    const tok = ++token;
    let ci;
    do ci = Math.floor(Math.random() * D.classics.length); while (D.classics.length > 1 && ci === last);
    last = ci;
    const classic = D.classics[ci], twinRank = classic.twins[Math.floor(Math.random() * classic.twins.length)];
    const side = Math.random() < 0.5 ? 0 : 1;           // where the classic goes: A or B
    pair = { classic, twinRank, side, rows: null, twin: null, picked: null };
    panels.forEach(p => { p.progress = -1; drawPanel(p, null); });
    $('#ch-reveal').replaceChildren();
    $('#ch-pick').hidden = false;
    $('#ch-next').hidden = true;
    for (const b of document.querySelectorAll('[data-pick]')) b.disabled = false;
    panels.forEach(p => { p.el.querySelector('.ab-name').textContent = ''; });
    Promise.all([
      call('parse', classic.notation).then(m => call('course', m)),
      call('unrank', twinRank).then(m => Promise.all([call('course', m), call('features', m)]))
    ]).then(([cc, [tc, tf]]) => {
      if (tok !== token) return;
      const rows = [null, null];
      rows[side] = cc.slice(0, ROWS); rows[1 - side] = tc.slice(0, ROWS);
      pair.rows = rows; pair.twin = tf;
      panels.forEach((p, i) => drawPanel(p, rows[i]));
      if (queued !== null) { const q = queued; queued = null; start(q); }
    });
  }

  // Called inside the click: unlock first, synchronously, then play now or as soon as the rows exist.
  function play(which) {
    Bells.unlock();
    if (!pair.rows) { queued = which; return; }
    start(which);
  }
  function start(which) {
    const i = which === 'ab' ? 0 : which, tok = token;
    panels[i].progress = 0;
    drawPanel(panels[i], pair.rows[i]);
    Bells.play(pair.rows[i], {
      onFrame: p => { if (p && p.started) { panels[i].progress = p.row + p.frac; drawPanel(panels[i], pair.rows[i]); } },
      onEnd: cut => {
        panels[i].progress = cut ? panels[i].progress : ROWS;
        drawPanel(panels[i], pair.rows[i]);
        if (!cut && which === 'ab' && tok === token) setTimeout(() => { if (tok === token && !Bells.playing()) start(1); }, 600);
      }
    });
  }

  function drawPanel(p, rows) {
    const c = p.canvas, W = c.clientWidth, H = c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!W) return;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const padX = 10, padY = 8, cw = (W - 2 * padX) / 8, rh = (H - 2 * padY) / (ROWS - 1);
    const X = q => padX + (q + 0.5) * cw, Y = k => padY + k * rh;
    g.fillStyle = 'rgba(150,160,215,0.10)';
    for (let k = 0; k < ROWS; k++) for (let q = 0; q < 8; q++) g.fillRect(X(q) - 1, Y(k) - 1, 2, 2);
    p.el.dataset.progress = p.progress.toFixed(3);
    if (!rows || p.progress < 0) return;
    const upto = Math.min(ROWS - 1, p.progress);
    for (const [b, color, w] of [[1, '#e0625c', 2], [BELL, '#7fb4ff', 2.6]]) {
      g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      const whole = Math.floor(upto);
      for (let k = 0; k <= whole; k++) { const x = X(rows[k].indexOf(b)); if (k) g.lineTo(x, Y(k)); else g.moveTo(x, Y(k)); }
      if (whole < ROWS - 1 && upto > whole) {
        const f = upto - whole, x0 = X(rows[whole].indexOf(b)), x1 = X(rows[whole + 1].indexOf(b));
        g.lineTo(x0 + (x1 - x0) * f, Y(whole) + rh * f);
      }
      g.stroke();
    }
  }

  function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }

  function pick(i) {
    if (!pair || pair.picked !== null) return;
    pair.picked = i;
    const right = i === pair.side;
    tally.n++; if (right) tally.right++;
    for (const b of document.querySelectorAll('[data-pick]')) b.disabled = true;
    reveal(right);
  }

  function reveal(right) {
    const c = pair.classic, t = pair.twin, L = 'AB', cs = L[pair.side], ts = L[1 - pair.side];
    const M = R.metrics, pc = k => percentile(M[k].values, M[k].space_counts, t[k]);
    panels[pair.side].el.querySelector('.ab-name').textContent = c.name;
    panels[1 - pair.side].el.querySelector('.ab-name').textContent = 'Unnamed';
    const verdict = el('p', 'verdict', el('strong', null, right ? 'Yes. ' : 'Not this time. '), `${cs} is the one in print by 1868.`);
    verdict.tabIndex = -1;
    const who = el('p', null, el('strong', null, c.name), `, printed in Henry Hubbard's `, el('cite', null, 'Elements of Campanalogia'),
      ` (1868), page ${c.page}. ${ts} is unnamed method no. ${fmtInt(pair.twinRank + 1)}, drawn at random from the ${fmtInt(c.class.size)} possible methods of the same design: ${c.class.label}.`);
    const rows = [['runs', 'Four-bell runs'], ['crus', 'Combination roll-ups'], ['turns', 'Turns (fewer is smoother)']];
    const tbl = document.createElement('table');
    tbl.className = 'reveal-table';
    const h = tbl.createTHead().insertRow();
    for (const x of ['', `${cs} \u00b7 ${c.name}`, `${ts} \u00b7 unnamed`]) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = x; h.appendChild(th); }
    const tb = tbl.createTBody();
    for (const [k, label] of rows) {
      const tr = tb.insertRow(), th = document.createElement('th');
      th.scope = 'row'; th.textContent = label; tr.appendChild(th);
      tr.insertCell().append(el('span', 'v', String(c[k])), el('span', 'pc', `percentile ${Math.round(c.percentile[k])}`));
      tr.insertCell().append(el('span', 'v', String(t[k])), el('span', 'pc', `percentile ${Math.round(pc(k))}`));
    }
    let cmp;
    if (c.runs < t.runs) cmp = `${c.name} has fewer four-bell runs than this unnamed twin (${c.runs} against ${t.runs}). Among methods of its own design it sits at percentile ${Math.round(c.class.percentile.runs)} for runs. People kept it anyway.`;
    else if (c.runs === t.runs) cmp = `The two have the same number of four-bell runs (${c.runs}).`;
    else cmp = `${c.name} has more four-bell runs than this twin (${c.runs} against ${t.runs}).`;
    $('#ch-reveal').replaceChildren(verdict, who, tbl, el('p', 'cmp', cmp),
      el('p', 'small', `Percentile: the share of all ${fmtInt(R.space.total)} possible methods with a lower value, ties counted half. One pair proves nothing about taste, and there may be nothing to hear.`));
    $('#ch-pick').hidden = true;
    $('#ch-next').hidden = false;
    $('#ch-tally').textContent = `This visit: ${tally.right} right out of ${tally.n}.`;
    verdict.focus({ preventScroll: true });
  }

  root.Challenge = { init, percentile, current: () => pair && pair.picked !== null ? pair.classic.key : null };
})(typeof window !== 'undefined' ? window : globalThis);
