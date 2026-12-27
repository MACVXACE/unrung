// "Eight checks": the 224 rows of a plain course as a grid (7 leads by 32 rows), and the three steps that
// reduce 24,976 possible clashes to 8 checks. Counts come from results.json (proof.*), rows from the engine.
'use strict';
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const $ = s => document.querySelector(s);
  let P, call, stat, getCurrent, step = 0, sel = 0, ex = 'current', shown = null, tok = 0;

  function init(o) {
    P = o.proof; call = o.call; stat = o.stat; getCurrent = o.getCurrent;
    [0, 1, 2].forEach(i => $('#step-' + i).addEventListener('click', () => { step = i; render(); }));
    const pp = $('#pair-pick');
    for (let i = 0; i < 8; i++) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.dataset.pair = i;
      b.addEventListener('click', () => { sel = i; render(); });
      pp.append(b);
    }
    for (const r of document.querySelectorAll('input[name=ex]')) r.addEventListener('change', () => { ex = r.value; load(); });
    window.addEventListener('resize', () => { if (shown) render(); });
  }

  // (re)load the method shown: the current one or one of the two fixed examples in results.json
  function load() {
    const t = ++tok;
    let m;
    if (ex === 'current') { const c = getCurrent(); if (!c) return; m = c.m; } else m = { half: P.examples[ex].half, le: P.examples[ex].le };
    Promise.all([call('courseOf', m.half, m.le), call('checks', m), call('pairs', m)]).then(([course, checks, pairs]) => {
      if (t !== tok) return;
      const rows = course.slice(0, 224), seen = new Map();
      rows.forEach((r, i) => { const k = r.join(''); seen.set(k, (seen.get(k) || []).concat(i)); });
      const rep = new Set();
      for (const v of seen.values()) if (v.length > 1) v.forEach(i => rep.add(i));
      shown = { rows, checks, pairs, rep };
      const bad = checks.pairs.findIndex(p => p.clash);
      if (ex !== 'current' && bad >= 0) { sel = bad; if (step === 0) step = 2; }
      render();
    });
  }

  function render() {
    if (!shown) return;
    [0, 1, 2].forEach(i => $('#step-' + i).setAttribute('aria-pressed', String(i === step)));
    const pp = $('#pair-pick');
    pp.hidden = step === 0;
    for (const b of pp.children) {
      const i = +b.dataset.pair, p = shown.checks.pairs[i];
      b.textContent = step === 1 ? `Treble in ${p.place}` : `Check ${i + 1}` + (p.clash ? ' \u2715' : '');
      b.setAttribute('aria-pressed', String(i === sel));
      b.setAttribute('aria-label', step === 1 ? `Rows with the treble in place ${p.place}` : `Check ${i + 1}, treble in place ${p.place}` + (p.clash ? ', fails' : ''));
    }
    text();
    grid();
  }

  function frag(...parts) { const f = document.createDocumentFragment(); f.append(...parts); return f; }

  function text() {
    const p = shown.checks.pairs[sel], pr = shown.pairs[sel], box = $('#check-text');
    if (step === 0) box.replaceChildren(frag(stat('proof.rows', 'int'), ' rows. Any two of them could be the same row, so a direct test compares ', stat('proof.pairs_all', 'int'), ' pairs.'));
    if (step === 1) box.replaceChildren(frag('The course is made by relabelling the bells of the first half-lead, and no relabelling moves the treble. So two rows can only be the same if the treble is in the same place in both. The treble is in each place in ', stat('proof.rows_per_place', 'int'), ' rows: ', stat('proof.pairs_same_treble', 'int'), ' pairs are left.'));
    if (step === 2) {
      const res = p.clash ? `They are the same after relabelling (${pr.a.join('')}): the check fails, and ${shown.checks.repeats} rows are rung twice.`
        : `After relabelling they become ${pr.a.join('')} and ${pr.b.join('')}: different, so none of these ${P.rows_per_place} rows repeats.`;
      box.replaceChildren(frag('Each lit group is two rows of the first half-lead and their ', stat('proof.group_order', 'int'), ' relabellings. One comparison settles the group, so ', stat('proof.checks', 'int'), ` checks settle the course. Check ${sel + 1}: rows ${p.i + 1} and ${p.j + 1} of the half-lead, treble in place ${p.place}. ${res}`));
    }
    const c = shown.checks, e = $('#ex-text');
    if (ex === 'current') e.textContent = c.true_course ? 'This is the current method. All eight checks pass, so its 224 rows are all different.' : '';
    else if (ex === 'false') e.textContent = `This method fails check ${c.pairs.findIndex(q => q.clash) + 1}, so ${c.repeats} rows of its plain course are rung twice (marked). It fails the looser rule as well.`;
    else e.textContent = `Smith's looser rule accepts this method: no row repeats within one lead, and the next lead head is new. Check ${c.pairs.findIndex(q => q.clash) + 1} fails, though: ${c.repeats} rows repeat in other leads (marked).`;
  }

  function mk(parent, name, attrs) { const e = document.createElementNS(NS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; }

  function grid() {
    const svg = $('#course-grid'), W = Math.max(280, svg.parentElement.clientWidth), gap = W < 500 ? 5 : 10;
    const top = 22, cw = (W - gap * 6) / 7, rh = W < 500 ? 11 : 13, H = top + 32 * rh + 4;
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const place = shown.checks.pairs[sel].place, pair = shown.checks.pairs[sel];
    let lit = 0, reps = 0;
    for (let L = 0; L < 7; L++) {
      const x0 = L * (cw + gap);
      const t = mk(svg, 'text', { x: x0 + cw / 2, y: 14, 'text-anchor': 'middle', fill: '#9195b3', 'font-size': 11 });
      t.textContent = (W < 500 ? '' : 'lead ') + (L + 1);
      for (let k = 0; k < 32; k++) {
        const i = L * 32 + k, row = shown.rows[i], tp = row.indexOf(1);
        const on = step === 0 || tp + 1 === place;
        const anchor = step === 2 && L === 0 && (k === pair.i || k === pair.j);
        if (on) lit++;
        const y = top + k * rh;
        mk(svg, 'rect', { x: x0, y: y + 1, width: cw, height: rh - 2, rx: 2, fill: on ? '#2b3163' : '#161a31' });
        mk(svg, 'rect', { x: x0 + tp * cw / 8 + 1, y: y + 2, width: cw / 8 - 2, height: rh - 4, fill: on ? '#e0625c' : '#5a3440' });
        if (anchor) mk(svg, 'rect', { x: x0 - 1.5, y: y - 0.5, width: cw + 3, height: rh + 1, rx: 3, fill: 'none', stroke: '#ffcf6e', 'stroke-width': 2 });
        if (shown.rep.has(i)) {
          reps++;
          mk(svg, 'rect', { x: x0 + 0.75, y: y + 1.75, width: cw - 1.5, height: rh - 3.5, rx: 2, fill: 'none', stroke: '#ffffff', 'stroke-width': 1.5 });
          mk(svg, 'path', { d: `M${x0 + cw - 9},${y + 3} l5,${rh - 6} M${x0 + cw - 4},${y + 3} l-5,${rh - 6}`, stroke: '#ffffff', 'stroke-width': 1.4 });
        }
      }
    }
    svg.setAttribute('aria-label', `The 224 rows of the plain course, one column per lead; ${lit} rows lit` + (reps ? `; ${reps} rows marked as rung twice` : ''));
    svg.dataset.lit = lit; svg.dataset.repeats = reps;
  }

  window.Proof = { init, load, info: () => shown && { step, sel, ex, true_course: shown.checks.true_course, true_loose: shown.checks.true_loose, repeats: shown.checks.repeats, marked: shown.rep.size, lit: +$('#course-grid').dataset.lit } };
})();
