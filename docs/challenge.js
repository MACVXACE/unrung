// The blind test: five rounds, each 1868 classic once against a random unnamed twin of the same design. Nothing that
// tells the two patterns apart (name, number, score, colour, loudness, tempo) reaches the DOM, the accessibility tree
// or the URL until the reader has picked one.
'use strict';
(function (root) {
  // Share of all possible methods with a lower value, ties counted half, in percent (exact counts).
  function percentile(values, counts, v) {
    let below = 0, tie = 0, total = 0;
    values.forEach((x, i) => { total += counts[i]; if (x < v) below += counts[i]; else if (x === v) tie += counts[i]; });
    return 100 * (below + tie / 2) / total;
  }
  // P(X >= k) for X ~ Binomial(n, 1/2): how often guessing alone does at least this well
  function atLeast(k, n) {
    let s = 0, c = 1;
    for (let i = 0; i <= n; i++) { if (i >= k) s += c; c = c * (n - i) / (i + 1); }
    return s / 2 ** n;
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { percentile, atLeast }; return; }

  const ROWS = 16, BELL = 2, L = 'AB';
  const $ = s => document.querySelector(s);
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let D, R, call, onFind, fmtInt, rounds = [], ri = 0, pair = null, queued = null, token = 0, ringing = null, redraw = 0;
  const panels = [0, 1].map(() => ({ el: null, canvas: null, progress: -1, marks: [] }));

  function init(o) {
    D = o.challenge; R = o.results; call = o.call; onFind = o.onFind; fmtInt = o.fmtInt;
    panels.forEach((p, i) => { p.el = $('#panel-' + i); p.canvas = p.el.querySelector('canvas'); });
    $('#ch-play').addEventListener('click', () => play('ab'));
    $('#ch-stop').addEventListener('click', () => { if (ringing !== null) Bells.stop(); });
    for (const b of document.querySelectorAll('[data-play]')) b.addEventListener('click', () => play(+b.dataset.play));
    for (const b of document.querySelectorAll('[data-pick]')) b.addEventListener('click', () => pick(+b.dataset.pick));
    $('#ch-another').addEventListener('click', () => { Bells.stop(); if (ri + 1 < rounds.length) { ri++; newRound(); $('#ch-play').focus(); } else verdict(); });
    $('#ch-find').addEventListener('click', () => onFind(pair));
    document.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if ((k !== 'a' && k !== 'b') || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const b = $('#challenge').getBoundingClientRect();
      if (b.bottom < 0 || b.top > window.innerHeight || $('#ch-game').hidden || !pair || pair.picked !== null) return;
      e.preventDefault();
      play(k === 'a' ? 0 : 1);
    });
    Bells.onStrike(strike);
    window.addEventListener('resize', () => panels.forEach((p, i) => drawPanel(p, pair && pair.rows ? pair.rows[i] : null)));
    start5();
  }

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function start5() {
    rounds = shuffle(D.classics.slice()).map(classic => ({ classic, twinRank: classic.twins[Math.floor(Math.random() * classic.twins.length)],
      side: Math.random() < 0.5 ? 0 : 1, rows: null, twin: null, picked: null, right: null }));
    ri = 0;
    $('#ch-verdict').hidden = true; playing(true);
    newRound();
  }

  function playing(on) { for (const s of ['#ch-game', '.ch-transport', '#ch-sound']) $(s).hidden = !on; }

  function segments() {
    const segs = [...$('#ch-segs').children], said = [];
    segs.forEach((li, i) => {
      const r = rounds[i], done = r && r.picked !== null;
      li.className = done ? (r.right ? 'right' : 'wrong') : i === ri ? 'now' : '';
      li.textContent = done ? (r.right ? '\u2713' : '\u2715') : '';
      if (done) said.push(`round ${i + 1} ${r.right ? 'right' : 'wrong'}`);
    });
    $('#ch-round-text').textContent = `Round ${ri + 1} of ${rounds.length}`;
    $('#ch-segs-text').textContent = said.length ? 'So far: ' + said.join(', ') + '.' : '';
  }

  function newRound() {
    const tok = ++token;
    pair = rounds[ri];
    queued = null; ringing = null;
    panels.forEach(p => { p.progress = -1; p.marks = []; p.el.classList.remove('active'); drawPanel(p, null); p.el.querySelector('.ab-name').textContent = ''; });
    $('#ch-reveal').replaceChildren();
    $('#ch-next').hidden = true;
    for (const b of document.querySelectorAll('[data-pick]')) b.hidden = false;
    labels(); segments();
    const { classic, twinRank, side } = pair;
    Promise.all([
      call('parse', classic.notation).then(m => call('course', m)),
      call('unrank', twinRank).then(m => Promise.all([call('course', m), call('features', m)]))
    ]).then(([cc, [tc, tf]]) => {
      if (tok !== token) return;
      const rows = [null, null];
      rows[side] = cc.slice(0, ROWS); rows[1 - side] = tc.slice(0, ROWS);
      pair.rows = rows; pair.twin = tf;
      panels.forEach((p, i) => drawPanel(p, rows[i]));
      if (queued !== null) { const q = queued; queued = null; start(q.which, q.from); }
      if (pair.early !== undefined) pick(pair.early);
    });
  }

  function labels() {
    for (const b of document.querySelectorAll('[data-play]')) {
      const i = +b.dataset.play;
      b.textContent = ringing !== null && ringing !== i ? `Switch to ${L[i]}` : `Ring ${L[i]}`;
    }
    $('#ch-stop').disabled = ringing === null;
    panels.forEach((p, i) => p.el.classList.toggle('active', ringing === i));
  }

  // Called inside the click or key press: unlock first, synchronously, then play now or as soon as the rows exist.
  // While the other pattern rings, carry on from the row being heard.
  function play(which) {
    Bells.unlock();
    let from = 0;
    if (which !== 'ab' && ringing !== null && ringing !== which) { const p = Bells.position(); from = p ? p.row : 0; }
    if (!pair.rows) { queued = { which, from }; return; }
    start(which, from);
  }
  function start(which, from) {
    const i = which === 'ab' ? 0 : which, tok = token, rows = pair.rows[i];
    ringing = i; labels();
    panels[i].progress = Math.max(0, from);
    drawPanel(panels[i], rows);
    Bells.play(rows, {
      from, tag: 'ch' + i,
      onFrame: p => { if (p && p.started) { panels[i].progress = p.row + p.frac; drawPanel(panels[i], rows); } },
      onEnd: cut => {
        if (tok !== token) return;
        if (!cut) panels[i].progress = ROWS;
        if (ringing === i) { ringing = null; labels(); }
        panels.forEach((p, k) => drawPanel(p, pair.rows[k]));
        if (!cut && which === 'ab') setTimeout(() => { if (tok === token && !Bells.playing()) start(1, 0); }, 600);
      }
    });
  }

  // A run is marked when its fourth bell is heard.
  function strike(e) {
    if (!pair || !pair.rows || !/^ch[01]$/.test(e.tag || '')) return;
    const i = +e.tag[2], rows = pair.rows[i], j = e.pos - 3;
    if ((e.pos !== 3 && e.pos !== 7) || !rows || !rows[e.row]) return;
    if (!Unrung.runSpans(rows[e.row]).includes(j) || panels[i].marks.some(m => m.row === e.row && m.j === j)) return;
    panels[i].marks.push({ row: e.row, j, t: performance.now() });
    clearTimeout(redraw);
    redraw = setTimeout(() => panels.forEach((p, k) => drawPanel(p, pair.rows && pair.rows[k])), 650);
  }

  function drawPanel(p, rows) {
    const c = p.canvas, W = c.clientWidth, H = c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 3);
    p.el.dataset.progress = p.progress.toFixed(3);
    p.el.dataset.marks = p.marks.length;
    if (!W) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const gut = W < 200 ? 18 : 24, padX = 6, padY = 12, cw = (W - gut - 2 * padX) / 8, rh = (H - 2 * padY) / (ROWS - 1);
    const X = q => gut + padX + (q + 0.5) * cw, Y = k => padY + k * rh;
    g.fillStyle = 'rgba(20,20,19,0.22)';
    for (let k = 0; k < ROWS; k++) for (let q = 0; q < 8; q++) g.fillRect(X(q) - 1, Y(k) - 1, 2, 2);
    g.font = `400 ${W < 200 ? 9 : 10.5}px "IBM Plex Mono", ui-monospace, monospace`; g.fillStyle = '#57534E'; g.textAlign = 'right';
    for (let k = 0; k < ROWS; k += 4) g.fillText(String(k + 1), gut - 2, Y(k) + 3.5);
    if (!rows) return;
    // faint until it rings; after the pick, both patterns in full with every run
    const done = pair.picked !== null && ringing === null;
    const lines = (upto, alpha) => {
      g.globalAlpha = alpha; g.lineJoin = 'round'; g.lineCap = 'round';
      for (const [b, color, w] of [[1, '#E84E1B', 2], [BELL, '#1D4ED8', 2.6]]) {
        g.strokeStyle = color; g.lineWidth = w;
        g.beginPath();
        const whole = Math.floor(upto);
        for (let k = 0; k <= whole; k++) { const x = X(rows[k].indexOf(b)); if (k) g.lineTo(x, Y(k)); else g.moveTo(x, Y(k)); }
        if (whole < ROWS - 1 && upto > whole) {
          const f = upto - whole, x0 = X(rows[whole].indexOf(b)), x1 = X(rows[whole + 1].indexOf(b));
          g.lineTo(x0 + (x1 - x0) * f, Y(whole) + rh * f);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
    };
    if (!done) lines(ROWS - 1, 0.2);
    if (!done && p.progress < 0) return;
    // runs: a vermilion flash with the digits as the fourth bell strikes, then a pale band
    const now = performance.now(), fs = Math.min(15, cw * 0.62, rh * 0.8);
    g.font = `600 ${fs}px "IBM Plex Mono", ui-monospace, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const marks = done ? rows.flatMap((r, row) => Unrung.runSpans(r).map(j => ({ row, j, t: -1e9 }))) : p.marks;
    for (const m of marks) {
      const age = reduced() ? 1e9 : now - m.t, hot = age < 260 ? 1 : age < 560 ? 1 - (age - 260) / 300 : 0;
      const x0 = X(m.j) - cw / 2 + 1, y0 = Y(m.row) - Math.min(rh, 22) / 2, hh = Math.min(rh, 22) - 1;
      g.fillStyle = `rgba(232,78,27,${0.18 + 0.82 * hot})`; g.fillRect(x0, y0, 4 * cw - 2, hh);
      g.fillStyle = hot > 0.5 ? '#141413' : '#B8360D';
      for (let q = 0; q < 4; q++) { const b = rows[m.row][m.j + q]; if (b !== 1 && b !== BELL) g.fillText(String(b), X(m.j + q), Y(m.row) + 0.5); }   // bells 1 and 2 are the lines
    }
    g.textBaseline = 'alphabetic'; g.textAlign = 'start';
    lines(done ? ROWS - 1 : Math.min(ROWS - 1, p.progress), 1);
  }

  function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }

  function pick(i) {
    if (!pair || pair.picked !== null) return;
    if (!pair.twin) { pair.early = i; return; }       // picked before the round finished loading: reveal when it has
    pair.picked = i;
    pair.right = i === pair.side;
    for (const b of document.querySelectorAll('[data-pick]')) b.hidden = true;
    reveal(pair.right);
    segments();
    panels.forEach((p, k) => drawPanel(p, pair.rows[k]));
  }

  function reveal(right) {
    const c = pair.classic, t = pair.twin, cs = L[pair.side], ts = L[1 - pair.side];
    const M = R.metrics, pc = k => percentile(M[k].values, M[k].space_counts, t[k]);
    panels[pair.side].el.querySelector('.ab-name').textContent = c.name;
    panels[1 - pair.side].el.querySelector('.ab-name').textContent = `Unnamed, No. ${fmtInt(pair.twinRank + 1)}`;
    const verdict = el('p', 'verdict', right ? 'Yes. ' : 'Not this time. ', `${cs} is the one in print by 1868.`);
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
    $('#ch-next').hidden = false;
    $('#ch-another').textContent = ri + 1 < rounds.length ? 'Next round' : 'See your verdict';
    verdict.focus({ preventScroll: true });
  }

  function verdict() {
    const n = rounds.length, k = rounds.filter(r => r.right).length, p = Math.round(100 * (k ? atLeast(k, n) : 1 / 2 ** n));
    const line = k === n ? 'You picked what ringers kept, every time.' : k >= 3 ? 'You mostly picked what ringers kept.' : k === 2 ? 'About what a coin would do.' : 'This time the random twins won.';
    const odds = k ? `Guessing alone gets at least ${k} right ${p}% of the time.` : `Guessing alone gets all ${n} wrong ${p}% of the time.`;
    const list = el('ol', 'rounds', ...rounds.map((r, i) => el('li', null, el('span', 'mk', r.right ? '\u2713' : '\u2715'),
      el('span', null, el('strong', null, r.classic.name), `: you picked ${L[r.picked]}, ${r.right ? 'right' : 'wrong'}`),
      el('span', 'rn', `runs ${r.classic.runs} against ${r.twin.runs}`))));
    const again = el('button', 'pill', 'Play again'), last = el('button', 'btn', 'Inspect the last pair in the atlas');
    again.type = last.type = 'button'; again.id = 'ch-again'; last.id = 'ch-last';
    again.addEventListener('click', () => { start5(); $('#ch-play').focus(); });
    const lastPair = rounds[n - 1];
    last.addEventListener('click', () => onFind(lastPair));
    const v = $('#ch-verdict');
    v.replaceChildren(el('p', 'eyebrow', 'Your verdict'), el('p', 'score-big', `${k} of ${n}`), el('p', 'score-line', line), el('p', 'odds', odds), list,
      el('p', 'small', 'Runs: four-bell runs in the plain course, the 1868 method first. Five pairs cannot measure taste, and there may be nothing to hear.'),
      el('div', 'ch-next', again, last));
    v.dataset.score = k;
    playing(false);
    v.hidden = false;
    segments();
    v.focus({ preventScroll: true });
    v.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  }

  root.Challenge = { init, percentile, atLeast, current: () => pair && pair.picked !== null ? pair.classic.key : null,
    info: () => ({ round: ri + 1, of: rounds.length, ringing, done: rounds.filter(r => r.picked !== null).map(r => ({ key: r.classic.key, right: r.right, picked: r.picked })) }) };
})(typeof window !== 'undefined' ? window : globalThis);
