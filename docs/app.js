// Unrung page logic. Every number shown comes from data/*.json or from the method engine (a Web Worker).
'use strict';
(function () {
  const $ = s => document.querySelector(s);
  const NAMED = '#c98500', OTHER = '#ecebe6';
  let R, SKY, CH, MODE, LIB = null, N, worker, cur = null, selTok = 0, lead = 0;
  const pend = new Map();
  let reqId = 0;
  const narrow = () => window.matchMedia('(max-width: 899px)').matches;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- formatting and data-stat ----------
  const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function readableDate(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : iso; }
  function fmt(v, f) {
    if (v === null || v === undefined) return 'n/a';
    if (f === 'date') return readableDate(String(v));
    if (f === 'lower') return String(v).charAt(0).toLowerCase() + String(v).slice(1);
    if (typeof v !== 'number') return String(v);
    if (f === 'int') return Math.round(v).toLocaleString('en-US');
    if (f === 'pct0') return Math.round(v * 100) + '%';
    if (f === 'pct2') return (v * 100).toFixed(2) + '%';
    if (f === 'signed2') return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(2);
    const fx = /^fixed(\d)$/.exec(f || '');
    if (fx) return v.toFixed(+fx[1]);
    return String(v);
  }
  const fmtInt = v => fmt(v, 'int');
  const WB = () => $('#wb-toggle').checked;
  function fillStats(root) {
    for (const el of root.querySelectorAll('[data-stat]')) {
      const path = WB() && el.dataset.statWb ? el.dataset.statWb : el.dataset.stat, v = get(R, path);
      if (v === undefined) console.error('results.json has no value at', path);
      el.textContent = fmt(v, el.dataset.format);
    }
    for (const el of root.querySelectorAll('[data-sky]')) el.textContent = fmt(get(SKY, el.dataset.sky), el.dataset.format);
  }
  // A number from results.json, with the path it came from. wbPath: used instead when the 1983 peal is left out.
  function stat(path, format, wbPath) {
    const s = document.createElement('span');
    s.dataset.stat = path;
    if (wbPath) s.dataset.statWb = wbPath;
    if (format) s.dataset.format = format;
    const p = WB() && wbPath ? wbPath : path, v = get(R, p);
    if (v === undefined) console.error('results.json has no value at', p);
    s.textContent = fmt(v, format);
    return s;
  }
  // the same statistic, switched by the 1983 toggle: base path + suffix rule
  const sw = (path, format, wbPath) => stat(path, format, wbPath || path.replace(/(score|ci99|named_mean|difference|ci99_difference|direction)(?=$|\.)/, '$1_without_batch'));
  function node(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
  function frag(...parts) { const f = document.createDocumentFragment(); f.append(...parts); return f; }

  // ---------- worker ----------
  function call(fn, ...args) {
    return new Promise((resolve, reject) => { const id = ++reqId; pend.set(id, { resolve, reject }); worker.postMessage({ id, fn, args }); });
  }

  // ---------- sound controls (several copies, one shared state) ----------
  function soundControls() {
    for (const box of document.querySelectorAll('[data-sound]')) {
      const tempo = node('input'); Object.assign(tempo, { type: 'range', min: Bells.MIN_BLOW_SECONDS, max: 0.3, step: 0.01, value: Bells.settings.tempo });
      const out = node('output', 'small');
      const vol = node('input'); Object.assign(vol, { type: 'range', min: 0, max: 1, step: 0.05, value: Bells.settings.volume });
      const mute = node('button', 'btn btn-quiet btn-small', 'Mute'); mute.type = 'button';
      tempo.dataset.k = 'tempo'; vol.dataset.k = 'volume'; mute.dataset.k = 'muted';
      box.append(node('label', 'snd', node('span', 'label', 'Speed'), tempo, out), node('span', 'snd', node('label', 'snd', node('span', 'label', 'Volume'), vol), mute));
      tempo.addEventListener('input', () => { Bells.set('tempo', +tempo.value); syncSound(); });
      vol.addEventListener('input', () => { Bells.set('volume', +vol.value); syncSound(); });
      mute.addEventListener('click', () => { Bells.set('muted', !Bells.settings.muted); syncSound(); });
    }
    syncSound();
  }
  function syncSound() {
    const s = Bells.settings;
    for (const i of document.querySelectorAll('[data-sound] input[data-k=tempo]')) { i.value = s.tempo; i.nextElementSibling.textContent = s.tempo.toFixed(2) + ' s'; i.setAttribute('aria-valuetext', s.tempo.toFixed(2) + ' seconds a blow'); }
    for (const i of document.querySelectorAll('[data-sound] input[data-k=volume]')) i.value = s.volume;
    for (const b of document.querySelectorAll('[data-sound] button[data-k=muted]')) { b.setAttribute('aria-pressed', String(s.muted)); b.textContent = s.muted ? 'Sound off' : 'Mute'; }
  }

  // ---------- named lookup (full build only) ----------
  function namedIndex(r) {
    if (!LIB) return -1;
    let lo = 0, hi = LIB.methods.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, x = LIB.methods[m][0]; if (x === r) return m; if (x < r) lo = m + 1; else hi = m - 1; }
    return -1;
  }
  const classicOf = r => CH.classics.find(c => c.rank === r);
  const knownUnnamed = r => SKY.bright.some(b => b[0] === r) || CH.classics.some(c => c.twins.includes(r));

  function status(r) {
    const c = classicOf(r), ni = namedIndex(r);
    if (ni >= 0) { const m = LIB.methods[ni]; return { named: true, text: m[1], sub: m[3] ? 'First rung ' + readableDate(m[3]) : 'First performance date not recorded' }; }
    if (c) return { named: true, text: c.name, sub: `In print by ${CH.in_print_by} (Hubbard, page ${c.page})` };
    const ci = Sky.cellInfo(r);
    if (LIB || ci.count === 0 || knownUnnamed(r)) return { named: false, text: 'Nobody has named this one' };
    return { named: null, text: `${fmtInt(ci.count)} of the ${fmtInt(ci.size)} methods in this square have names; this build does not say which` };
  }

  // ---------- current method ----------
  async function select(r, via) {
    const tok = ++selTok;
    stopPlay();
    const m = await call('unrank', r);
    const [course, feat, pn] = await Promise.all([call('course', m), call('features', m), call('notation', m)]);
    if (tok !== selTok) return false;
    cur = { r, m, course, feat, pn };
    lead = 0;
    if (via !== 'load') history.replaceState(null, '', '#m=' + (r + 1));
    renderMethod();
    renderRows(-1);
    Sky.setCurrent(r);
    if ($('input[name=ex]:checked').value === 'current') Proof.load();
    if (via !== 'load') openInspector();
    return true;
  }

  function renderMethod() {
    const st = status(cur.r);
    $('#m-number').textContent = fmtInt(cur.r + 1);
    $('#m-badge').className = 'badge ' + (st.named ? 'named' : st.named === false ? 'unnamed' : 'maybe');
    const t = $('#m-status-text');
    t.replaceChildren(st.named ? node('strong', null, st.text) : st.text);
    if (st.sub) t.append(node('span', 'sub', st.sub));
    const f = cur.feat;
    $('#m-feat').replaceChildren(`${f.runs} four-bell runs \u00b7 ${f.crus} roll-ups \u00b7 ${f.turns} turns`, node('br'), node('code', null, cur.pn));
    for (const b of ['#play', '#play2', '#ring-unnamed']) $(b).disabled = false;
    drawMini();
  }

  function workingBell() { return +$('#bell-select').value; }
  function drawMini() {
    if (!cur) return;
    const c = $('#mini'), W = c.clientWidth, H = c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!W) return;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const gap = Math.max(5, W * 0.022), cw = (W - gap * 6) / 7, rh = (H - 6) / 32, bell = workingBell();
    for (let L = 0; L < 7; L++) {
      const x0 = L * (cw + gap);
      g.fillStyle = '#181c36'; g.fillRect(x0, 0, cw, H);
      for (const [b, color, w] of [[1, 'rgba(224,98,92,0.8)', 1], [bell, '#7fb4ff', 1.6]]) {
        g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'round';
        g.beginPath();
        for (let k = 0; k <= 32; k++) { const p = cur.course[L * 32 + k].indexOf(b), X = x0 + (p + 0.5) * cw / 8, Y = 3 + k * rh; if (k) g.lineTo(X, Y); else g.moveTo(X, Y); }
        g.stroke();
      }
    }
  }

  // ---------- mobile inspector: a bottom sheet while the sky is on screen ----------
  let inspOpen = false;
  function openInspector() { inspOpen = true; placeInspector(); }
  // Bring the whole sky on screen; on narrow screens above the bottom sheet, so the sheet never covers it.
  function revealSky(force) {
    const b = $('#sky-wrap').getBoundingClientRect(), vh = window.innerHeight;
    const limit = narrow() ? vh - $('#inspector').offsetHeight - 8 : vh;
    if (!force && b.top >= 0 && b.bottom <= limit) return;
    const want = narrow() ? Math.max(8, limit - b.height) : 16;
    window.scrollTo({ top: Math.max(0, window.scrollY + b.top - want), behavior: reduced() ? 'auto' : 'smooth' });
  }
  function placeInspector() {
    const el = $('#inspector');
    if (!narrow()) { el.classList.remove('open', 'away'); return; }
    const b = $('#sky-wrap').getBoundingClientRect(), vh = window.innerHeight;
    const skyOn = b.top < vh * 0.55 && b.bottom > vh * 0.25;      // the challenge sits above the sky: never covered
    el.classList.toggle('open', inspOpen && skyOn);
  }

  // ---------- rows diagram ----------
  function leadChanges() { const h = cur.m.half; return h.concat(h.slice(0, 15).reverse(), [cur.m.le]); }
  function renderRows(hiRow) {
    if (!cur) return;
    const svg = $('#rows'), NS = 'http://www.w3.org/2000/svg';
    const big = svg.parentElement.clientWidth >= 420;
    const rowH = big ? 20 : 17, colW = big ? 27 : 21, fs = big ? 15 : 13, left = 34, top = 12, pnX = left + 8 * colW + 18;
    const W = pnX + (big ? 120 : 80), Hh = top + 33 * rowH + 8;
    svg.setAttribute('width', W); svg.setAttribute('height', Hh); svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`);
    svg.setAttribute('aria-label', `Rows ${lead * 32 + 1} to ${lead * 32 + 33} of the plain course, lead ${lead + 1} of 7`);
    svg.replaceChildren();
    const mk = (name, attrs, txt) => { const e = document.createElementNS(NS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); if (txt !== undefined) e.textContent = txt; svg.appendChild(e); return e; };
    const yOf = k => top + k * rowH + rowH / 2, xOf = p => left + p * colW + colW / 2;
    if (hiRow >= 0) mk('rect', { x: left - 30, y: top + hiRow * rowH, width: 8 * colW + 30, height: rowH, fill: '#262b52', rx: 3 });
    const ch = leadChanges(), bell = workingBell();
    for (const [k, label] of [[15, 'half-lead'], [31, 'lead end']]) {
      const y = top + (k + 1) * rowH;
      mk('line', { x1: left, x2: W - 4, y1: y, y2: y, stroke: '#2a2e4f', 'stroke-width': 1 });
      if (big) mk('text', { x: pnX + 44, y: y + 4, fill: '#9195b3', 'font-size': 11 }, label);
    }
    for (let k = 0; k <= 32; k++) {
      const row = cur.course[lead * 32 + k];
      if (k % 4 === 0) mk('text', { x: left - 8, y: yOf(k) + 4, fill: '#9195b3', 'font-size': 10, 'text-anchor': 'end' }, String(lead * 32 + k + 1));
      row.forEach((b, p) => { if (b !== 1 && b !== bell) mk('text', { x: xOf(p), y: yOf(k) + 5, fill: k === hiRow ? '#ecebe6' : '#b3b6cc', 'font-size': fs, 'text-anchor': 'middle' }, String(b)); });
      if (k < 32) mk('text', { x: pnX, y: yOf(k) + rowH / 2 + 4, fill: '#9195b3', 'font-size': 11 }, ch[k] === '' ? '-' : ch[k]);
    }
    for (const [b, color, w] of [[1, '#e0625c', 1.75], [bell, '#7fb4ff', 2.25]]) {
      const pts = [];
      for (let k = 0; k <= 32; k++) pts.push(xOf(cur.course[lead * 32 + k].indexOf(b)) + ',' + yOf(k));
      mk('polyline', { points: pts.join(' '), fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    }
    $('#lead-num').textContent = `${lead + 1} of 7`;
    $('#bell-name').textContent = String(bell);
  }

  // ---------- playback of the current method ----------
  function setPlaying(on) {
    for (const b of ['#play', '#play2']) $(b).disabled = on || !cur;
    for (const b of ['#stop', '#stop2']) $(b).disabled = !on;
    $('#play').textContent = on ? 'Playing' : 'Play';
  }
  function playCurrent() {
    Bells.unlock();                                     // first, synchronously, inside the gesture
    if (!cur) return;
    const course = cur.course;
    let shown = -1;
    setPlaying(true);
    Bells.play(course, {
      onFrame: p => {
        if (!p || !p.started || p.row === shown) return;
        shown = p.row;
        const L = Math.min(6, Math.floor(shown / 32));
        if (L !== lead) lead = L;
        renderRows(shown - 32 * lead);
        $('#m-row').textContent = (shown === 0 ? 'Rounds' : `Row ${shown + 1}`) + ' ' + course[shown].join('');
      },
      onEnd: () => { setPlaying(false); renderRows(-1); $('#m-row').textContent = ''; }
    });
  }
  function stopPlay() { Bells.stop(); setPlaying(false); }

  // ---------- "What people chose" ----------
  const sfx = () => (WB() ? '_without_batch' : '');
  const word = ci => (ci[0] > 0.5 ? 'more' : ci[1] < 0.5 ? 'fewer' : 'about as many');
  function ciText(path) { return frag(sw(path + '.0', 'fixed2', path.replace('ci99', 'ci99_without_batch') + '.0'), ' to ', sw(path + '.1', 'fixed2', path.replace('ci99', 'ci99_without_batch') + '.1')); }

  function scatter(box, withoutBatch) {
    const T = R.tradeoff, pct = v => Math.round(v * 100) + '%';
    Charts.scatter(box, { grid: T.grid, withoutBatch, medianRuns: T.median_runs, medianTurns: T.median_turns,
      label: `Runs against turns. ${pct(T.space.quadrants.more_runs_fewer_turns)} of possible methods and ${pct(T.named[withoutBatch ? 'without_batch' : 'all'].quadrants.more_runs_fewer_turns)} of named methods have more runs and fewer turns than the middle possible method.` });
  }

  // ---------- "Three surprises": fixed figures for all named methods, not switched by the 1983 toggle ----------
  function renderSurprises() {
    const S = R.timeline.series, bins = R.timeline.bins, i2000 = bins.findIndex(b => b.from === 2000), grid = $('#sur-grid');
    const pts = (key, sfx) => S[key].map(q => ({ v: q['score' + sfx], lo: q['ci99' + sfx][0], hi: q['ci99' + sfx][1] }));
    const pair = (a, la, ka, b, lb, kb) => node('div', 'pair', node('div', null, node('span', 'big', a), node('span', 'small', node('span', 'lk ' + ka), la)), node('div', null, node('span', 'big', b), node('span', 'small', node('span', 'lk ' + kb), lb)));
    const card = (title, nums, chart, text, href) => { const a = node('a', 'more', 'See the data'); a.href = href; a.setAttribute('aria-label', 'See the data: ' + title); return node('article', 'chart-card sur', node('h3', null, title), nums, chart, node('p', null, text), a); };
    const c1 = node('div', 'sur-chart'), c2 = node('div', 'sur-chart'), c3 = node('div', 'sur-chart');
    const always = S.crus_no5678.every(q => q.score_without_batch < 0.5);
    grid.replaceChildren(
      card('One row ending does most of the work',
        pair(stat('metrics.crus.parts.crus_5678.score', 'fixed2'), 'rows ending 5678', 'lk-line', stat('metrics.crus.parts.crus_no5678.score', 'fixed2'), 'other five roll-ups', 'lk-dash'), c1,
        frag(node('dfn', null, 'Roll-ups'), ' are six row endings, such as 5678 and 4678, that ringers count as music. Named methods are rich in the first but score below chance on the other five', always ? ', in every period once one 1983 peal is left out (as drawn here).' : '.',
          ' Among methods of the same design, those five reach ', stat('metrics.crus.parts.crus_no5678.matched.score', 'fixed2'), '.'), '#claim-b'),
      card('Named methods beat a trade-off',
        pair(stat('tradeoff.space.quadrants.more_runs_fewer_turns', 'pct0'), 'of possible methods', 'lk-bar', stat('tradeoff.named.all.quadrants.more_runs_fewer_turns', 'pct0'), 'of named methods', 'lk-dot'), c2,
        frag('More runs tend to come with a more jagged line. Only ', stat('tradeoff.space.quadrants.more_runs_fewer_turns', 'pct0'), ' of all ', stat('space.total', 'int'),
          ' methods beat the middle one on both. Much of the smoothness comes with standard design rules.'), '#claim-c'),
      card('It is not simply computers',
        pair(stat('timeline.series.runs.0.score', 'fixed2'), frag('the ', stat('timeline.bins.0.n', 'int'), ' oldest'), 'lk-line', stat(`timeline.series.runs.${i2000}.score`, 'fixed2'), `the ${bins[i2000].label}`, 'lk-line'), c3,
        frag(`The runs score ${R.era_change.runs.direction} from 1970 on, and by 1973 a ringer had reported a program that generated methods. Yet the methods first rung up to ${bins[0].to} already matched those of the ${bins[i2000].label}. They are few, so their range is wide: `,
          stat('timeline.series.runs.0.ci99.0', 'fixed2'), ' to ', stat('timeline.series.runs.0.ci99.1', 'fixed2'), '.'), '#claim-d'));
    const h = Math.min(430, Math.round(Math.max(260, c2.clientWidth) * 0.76));
    Charts.timeline(c1, { bins, markers: [], height: h, label: 'Score by period, without the 1983 peal: rows ending 5678 stay above 0.5, the other five roll-ups stay below',
      panels: [{ title: '', lines: [{ color: NAMED, pts: pts('crus_5678', '_without_batch') }, { color: OTHER, dash: '5 4', marker: 'square', pts: pts('crus_no5678', '_without_batch') }] }] });
    scatter(c2, false);
    Charts.timeline(c3, { bins, markers: [], height: h, label: 'Runs score by period of first performance, all named methods',
      panels: [{ title: '', lines: [{ color: NAMED, ring: [0, i2000], pts: pts('runs', '') }] }] });
  }

  function renderChose() {
    const M = R.metrics, s = sfx(), keys = ['runs', 'crus', 'turns'];
    const strict = k => M[k].matched.length - 1;
    // (a) three metrics
    $('#claim-a').textContent = `Named methods have ${word(M.runs['ci99' + s])} runs and ${word(M.crus['ci99' + s])} roll-ups than possible ones`;
    const cards = $('#metric-cards');
    cards.replaceChildren();
    for (const k of keys) {
      const m = M[k], p = `metrics.${k}`, total = m.space_counts.reduce((a, b) => a + b, 0), mi = strict(k);
      const chart = node('div', 'dist');
      const card = node('div', 'chart-card metric',
        node('h4', null, m.label),
        node('p', 'small def', m.definition),
        node('div', 'legend small', node('span', 'lk lk-bar'), 'all possible (exact)', node('span', 'lk lk-line'), 'named'),
        chart,
        node('p', 'score', node('span', 'big', sw(p + '.score', 'fixed2')), node('span', 'small', ' score, 99% interval ', ciText(p + '.ci99'))),
        node('p', 'small', 'Same design only: ', sw(`${p}.matched.${mi}.score`, 'fixed2'), ' (', ciText(`${p}.matched.${mi}.ci99`), ')'),
        node('p', 'small', 'Mean: named ', sw(p + '.named_mean', 'fixed1'), ', possible ', stat(p + '.space_mean', 'fixed1'),
          k === 'turns' ? '. Below 0.5 means fewer turns: smoother lines.' : '.'));
      cards.append(card);
      Charts.dist(chart, { values: m.values, a: m.space_counts.map(c => c / total), b: m['named' + s], xTitle: m.short,
        label: `${m.label}: share of all possible methods (bars) and of named methods (line) at each value` });
    }
    // (b) roll-ups by ending
    const P5 = M.crus.parts.crus_5678, P0 = M.crus.parts.crus_no5678, tl = R.timeline.series.crus_no5678;
    const below = tl.filter(q => q['score' + s] < 0.5).length;
    $('#claim-b').textContent = P5['ci99' + s][0] > 0.5 && P0['ci99' + s][1] < 0.5 ? 'Most of the roll-up score comes from one ending' : 'Roll-ups by ending';
    $('#text-b').replaceChildren(frag('Rows ending 5678 are roll-ups and four-bell runs at once. On those, named methods score ',
      sw('metrics.crus.parts.crus_5678.score', 'fixed2'), `. On the other five, ending ${(/ending (.*?):/.exec(P0.definition) || [, 'in other pairs'])[1]}, they score `,
      sw('metrics.crus.parts.crus_no5678.score', 'fixed2'), ` (99% interval `, ciText('metrics.crus.parts.crus_no5678.ci99'), `), ${P0['score' + s] < 0.5 ? 'below 0.5: named methods have fewer of them than possible methods do' : 'not below 0.5'}. ` +
      (below === tl.length ? `It is below 0.5 in every one of the ${tl.length} periods of the timeline below.`
        : `It is below 0.5 in ${below} of the ${tl.length} periods of the timeline below; the exception${tl.length - below > 1 ? 's are' : ' is'} ${R.timeline.bins.filter((b, i) => tl[i]['score' + s] >= 0.5).map(b => 'the ' + b.label).join(' and ')}` +
          (R.timeline.bins.some((b, i) => tl[i]['score' + s] >= 0.5 && b.from <= R.named.batch.year && R.named.batch.year <= b.to) ? `, which holds the ${R.named.batch.year} peal.` : '.')),
      ' Part of this is design: against possible methods of the same design, the other five score ', sw('metrics.crus.parts.crus_no5678.matched.score', 'fixed2'),
      ' and rows ending 5678 score ', sw('metrics.crus.parts.crus_5678.matched.score', 'fixed2'), '.'));
    $('#parts-chart').before(document.querySelector('#parts-title') || Object.assign(node('h4', 'chart-title', 'Roll-up score by ending, 99% intervals'), { id: 'parts-title' }));
    Charts.forest($('#parts-chart'), [
      { label: 'All roll-ups', value: M.crus['score' + s], ci: M.crus['ci99' + s] },
      { label: P5.label, value: P5['score' + s], ci: P5['ci99' + s] },
      { label: P0.label, value: P0['score' + s], ci: P0['ci99' + s], color: OTHER }]);
    // (c) the trade-off
    const T = R.tradeoff, G = T.grid, sq = T.space.quadrants.more_runs_fewer_turns, nq = T.named[WB() ? 'without_batch' : 'all'].quadrants.more_runs_fewer_turns;
    const tm = M.turns.matched[strict('turns')];
    $('#claim-c').textContent = T.space.corr_runs_turns > 0 && nq > sq ? 'Named methods break a trade-off' : 'Runs and turns';
    $('#text-c').replaceChildren(frag(`Among possible methods, more runs tend to come with more turns: the correlation is `, stat('tradeoff.space.corr_runs_turns', 'fixed2'),
      ' over all of them. Only ', stat('tradeoff.space.quadrants.more_runs_fewer_turns', 'pct0'),
      ' of possible methods have both more runs and fewer turns than the middle possible method (', stat('tradeoff.median_runs', 'int'), ' runs, ', stat('tradeoff.median_turns', 'int'),
      ' turns). Among named methods, ', stat('tradeoff.named.all.quadrants.more_runs_fewer_turns', 'pct0', 'tradeoff.named.without_batch.quadrants.more_runs_fewer_turns'), ' do.'));
    const near = Math.abs(tm['score' + s] - 0.5) < 0.05, clear = tm['ci99' + s][1] < 0.5;
    $('#text-c2').replaceChildren(frag(near ? 'Most of that smoothness goes with design. ' : 'Design explains only part of the smoothness. ',
      `Compared only with possible methods of the same number of places, 78-place changes, lead-end change and right-place, named methods score `,
      sw(`metrics.turns.matched.${strict('turns')}.score`, 'fixed2'), ' on turns (', ciText(`metrics.turns.matched.${strict('turns')}.ci99`), ')' +
      (near ? clear ? ', only a little below 0.5.' : ', close to 0.5.' : '.') + ' Fewer places and right-place construction are textbook design rules.'));
    $('#quad-chart').before(document.querySelector('#quad-title') || Object.assign(node('h4', 'chart-title', 'All possible methods (blue) and named methods (gold)'), { id: 'quad-title' }));
    const edge = Math.max(...G.cells.map(c => c[1])), column = k => G.cells.reduce((a, c) => a + (c[1] === edge ? c[k] || 0 : 0), 0);
    scatter($('#quad-chart'), WB());
    $('#quad-note').replaceChildren(frag('Counts are exact. Dashed box: more runs and fewer turns than the middle possible method. ',
      stat('tradeoff.grid.named_not_shown', 'int', 'tradeoff.grid.named_not_shown_without_batch'), ' named methods in squares with fewer than ', stat('tradeoff.grid.min_possible', 'int'), ' possible methods are not drawn.',
      !WB() && column(3) - column(4) >= 0.9 * R.named.batch.n ? ` The gold column at the left edge is almost all the ${R.named.batch.year} peal; the switch removes it.` : ''));
    $('#ladder-chart').before(document.querySelector('#ladder-title') || Object.assign(node('h4', 'chart-title', 'Turns score, compared with methods of more and more similar design'), { id: 'ladder-title' }));
    Charts.forest($('#ladder-chart'), M.turns.matched.map(q => ({ label: q.key === 'none' ? 'Turns, all possible methods' : q.label.replace('Same places, 78-place changes, lead-end change and right-place', '+ right-place').replace('Same places, 78-place changes and lead-end change', '+ 78s and lead-end change').replace('Same places per half-lead', 'Same places'),
      value: q['score' + s], ci: q['ci99' + s] })));
    // (d) over time
    const E = R.era_change, bins = R.timeline.bins, S = R.timeline.series, i2000 = bins.findIndex(b => b.from === 2000);
    const dir = (k, name) => {
      const d = E[k]['direction' + s], v = E[k]['difference' + s];
      return d === 'rose' || d === 'fell' ? frag(`the ${name} ${d} by `, sw(`era_change.${k}.difference`, 'fixed2')) : frag(`the ${name} shows no clear change (`, sw(`era_change.${k}.difference`, 'signed2'), ')');
    };
    $('#claim-d').textContent = 'Over time';
    const turnsDir = E.turns['direction' + s];
    $('#text-d').replaceChildren(frag('From before 1970 to 1970 on, ', dir('runs', 'runs score'), ' and ', dir('crus', 'roll-up score'), '. ',
      'For turns, ', dir('turns', 'score'), turnsDir === 'rose' ? ': compared with all possible methods, the lines became less smooth' : '',
      WB() ? '.' : frag(' (', stat('era_change.turns.difference_without_batch', 'fixed2'), ' without the 1983 peal).')));
    const v0 = S.runs[0]['score' + s], v2 = S.runs[i2000]['score' + s];
    const rel = Math.abs(v0 - v2) <= 0.05 ? 'about as high as' : v0 < v2 ? 'below' : 'above';
    $('#text-d2').replaceChildren(frag('Yet the ', stat('timeline.bins.0.n', 'int'), ` methods from ${bins[0].from} to ${bins[0].to} already score `,
      sw('timeline.series.runs.0.score', 'fixed2'), ` on runs, ${rel} the `, sw(`timeline.series.runs.${i2000}.score`, 'fixed2'), ` of the ${bins[i2000].label}.`,
      rel === 'about as high as' ? ' So this is not a simple story about computers.' : '',
      ' Computers were generating methods by the 1970s, but the library does not record how any method was found, so these figures cannot show what software did.'));
    const pts = key => S[key].map(q => ({ v: q['score' + s], lo: q['ci99' + s][0], hi: q['ci99' + s][1] }));
    const markers = R.history.filter(h => /generat/i.test(h.text) && h.year >= bins[0].from).map(h => ({ year: h.year }));
    Charts.timeline($('#timeline'), { bins, markers, label: 'Scores by period of first performance, on one 0 to 1 scale; the table view lists every value',
      panels: [
        { title: M.runs.label, lines: [{ name: 'runs', color: NAMED, pts: pts('runs') }] },
        { title: M.crus.label + ', by ending', lines: [{ name: P5.label, color: NAMED, pts: pts('crus_5678') }, { name: P0.label, color: OTHER, dash: '5 4', marker: 'square', pts: pts('crus_no5678') }] },
        { title: M.turns.label, lines: [{ name: 'turns', color: NAMED, pts: pts('turns') }] }] });
    $('#tl-legend').replaceChildren(
      node('span', null, node('span', 'lk lk-line'), 'score, with its 99% interval'),
      node('span', null, node('span', 'lk lk-dash'), P0.label.toLowerCase() + ' (roll-ups panel)'),
      node('span', null, node('span', 'lk lk-ref'), '0.5: no difference'),
      node('span', null, node('span', 'lk lk-pool'), `${bins[0].from} to ${bins[0].to} pooled: few methods`),
      node('span', null, node('span', 'lk lk-mark'), markers.map(m => m.year).join(' and ') + ': computer method generation reported (list below)'));
    const ci = (key, i) => frag(sw(`timeline.series.${key}.${i}.score`, 'fixed2'), node('span', 'ci', ' (', sw(`timeline.series.${key}.${i}.ci99.0`, 'fixed2'), '\u2013', sw(`timeline.series.${key}.${i}.ci99.1`, 'fixed2'), ')'));
    Charts.table($('#timeline-table'), ['Period', 'Named methods', 'Runs', 'Rows ending 5678', 'Other roll-ups', 'Turns'],
      bins.map((b, i) => [b.pooled ? `${b.label} (pooled)` : b.label, stat(`timeline.bins.${i}.n`, 'int', `timeline.bins.${i}.n_without_batch`), ci('runs', i), ci('crus_5678', i), ci('crus_no5678', i), ci('turns', i)]));
    const era = [['runs', M.runs.label], ['crus', M.crus.label], ['crus_5678', P5.label], ['crus_no5678', P0.label], ['turns', M.turns.label]];
    Charts.table($('#era-table'), ['', 'Before 1970', 'From 1970', 'Change (99% interval)'], era.map(([k, label]) => [label,
      stat(`era_change.${k}.before1970.score`, 'fixed2'), stat(`era_change.${k}.from1970.score`, 'fixed2', `era_change.${k}.from1970_without_batch.score`),
      frag(sw(`era_change.${k}.difference`, 'signed2'), ' (', sw(`era_change.${k}.ci99_difference.0`, 'signed2'), ' to ', sw(`era_change.${k}.ci99_difference.1`, 'signed2'), '): ', sw(`era_change.${k}.direction`))]));
    const fs = ['places', 'p78', 'rightplace'];
    Charts.table($('#sanity-table'), ['Design rule', 'Mean, random draw', 'Mean, named', 'Score'], fs.map(k => [R.features[k].label,
      stat(`features.${k}.random_mean`, 'fixed2'), stat(`features.${k}.named_mean`, 'fixed2', `features.${k}.named_mean_without_batch`), stat(`features.${k}.p`, 'fixed2', `features.${k}.p_without_batch`)]));
  }

  function renderHistory() {
    $('#history').replaceChildren(...R.history.map(h => {
      const tag = /generat/i.test(h.text) ? null : /peal/i.test(h.text) ? node('span', 'tag', 'peal composition, not method generation') : null;
      const a = node('a', null, new URL(h.source).hostname); a.href = h.source;
      return node('li', null, node('strong', null, String(h.year)), ' ', tag || '', node('span', null, ' ' + h.text), node('q', null, h.quote), node('span', 'small', h.citation + '. ', a));
    }));
  }

  // ---------- recount ----------
  function showRecount(res) {
    $('#recount').replaceChildren(`Your browser counted them again on this visit: ${fmtInt(res.total)} in ${fmt(res.ms / 1000, 'fixed1')} s` +
      (res.total === R.space.total ? ', the same number.' : ', which does not match the results file.'));
  }

  // ---------- wiring ----------
  function fromHash() {
    const m = /^#m=([\d,]+)$/.exec(location.hash);
    if (!m) return null;
    const n = +m[1].replace(/,/g, '');
    return Number.isInteger(n) && n >= 1 && n <= N ? n - 1 : null;
  }
  function goSky(r) {
    revealSky(true);
    Sky.focus(r, 8);
    select(r, 'find');
  }

  function wire() {
    $('#play').addEventListener('click', playCurrent);
    $('#play2').addEventListener('click', playCurrent);
    $('#stop').addEventListener('click', stopPlay);
    $('#stop2').addEventListener('click', stopPlay);
    $('#ring-unnamed').addEventListener('click', () => { Bells.unlock(); select(Sky.randomUnnamed(), 'ring').then(ok => { if (ok) playCurrent(); }); });
    $('#in-close').addEventListener('click', () => { inspOpen = false; placeInspector(); $('#sky').focus({ preventScroll: true }); });
    window.addEventListener('scroll', placeInspector, { passive: true });
    $('#goto').addEventListener('submit', e => {
      e.preventDefault();
      const inp = $('#goto-input'), s = inp.value.replace(/[\s,]/g, ''), n = /^\d+$/.test(s) ? +s : NaN;
      if (!(n >= 1 && n <= N)) { inp.setAttribute('aria-invalid', 'true'); $('#goto-error').textContent = `"${inp.value}" is not a whole number from 1 to ${fmtInt(N)}.`; return; }
      inp.removeAttribute('aria-invalid'); $('#goto-error').textContent = '';
      revealSky(true); Sky.focus(n - 1, 8); select(n - 1, 'goto');
    });
    for (const c of CH.classics) {
      const b = node('button', 'chip', c.name); b.type = 'button';
      b.addEventListener('click', () => { revealSky(true); Sky.focus(c.rank, 8); select(c.rank, 'pick'); });
      $('#picks').append(b);
    }
    $('#lead-prev').addEventListener('click', () => { if (cur) { lead = (lead + 6) % 7; renderRows(-1); } });
    $('#lead-next').addEventListener('click', () => { if (cur) { lead = (lead + 1) % 7; renderRows(-1); } });
    $('#bell-select').addEventListener('change', () => { renderRows(-1); drawMini(); });
    $('#wb-toggle').addEventListener('change', () => { renderChose(); fillStats($('#chose')); });
    const bt = $('#batch-toggle');
    if (bt) bt.addEventListener('change', () => { Sky.setBatch(bt.checked); $('#key-batch').hidden = !bt.checked; });
    window.addEventListener('hashchange', () => { const r = fromHash(); if (r !== null && (!cur || r !== cur.r)) { Sky.focus(r, 8); select(r, 'hash'); } });
    let t = 0;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { Sky.layout(); drawMini(); renderRows(-1); renderSurprises(); renderChose(); placeInspector(); }, 150); });
  }

  function fail(msg) {
    $('#load-error').hidden = false;
    $('#load-error-detail').textContent = msg;
    for (const s of ['.hero', 'main', '.foot']) $(s).hidden = true;
  }

  async function main() {
    worker = new Worker('worker.js');
    worker.onmessage = e => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); if ('error' in e.data) p.reject(new Error(e.data.error)); else p.resolve(e.data.result); };
    worker.onerror = e => { $('#m-status-text').textContent = 'The method engine failed to start: ' + e.message; };
    const counted = call('init');
    try {
      const load = async f => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); };
      [R, SKY, CH, MODE] = await Promise.all(['results.json', 'sky.json', 'challenge.json', 'site.json'].map(load));
      if (MODE.mode === 'full') LIB = await load('named.json');
    } catch (e) { fail('Details: ' + e.message); return; }
    N = R.space.total;
    fillStats(document);
    soundControls();
    Sky.init({ canvas: $('#sky'), tip: $('#sky-tip'), zin: $('#z-in'), zout: $('#z-out'), zreset: $('#z-reset'),
      grid: SKY.grid, counts: SKY.counts, total: SKY.total, bright: SKY.bright, classics: CH.classics,
      named: LIB ? LIB.methods : null, batchDate: LIB ? LIB.batch.date : null,
      onPick: r => { revealSky(false); select(r, 'sky'); }, onEnter: () => playCurrent(),
      describe: h => h.kind === 'classic' ? CH.classics[h.i].name : h.kind === 'named' ? LIB.methods[h.i][1] : `Unnamed, ${SKY.bright[h.i][1]} four-bell runs` });
    Challenge.init({ challenge: CH, results: R, call, onFind: goSky, fmtInt });
    Proof.init({ proof: R.proof, call, stat, getCurrent: () => cur });
    renderSurprises();
    renderChose();
    renderHistory();
    wire();
    $('#m-status-text').textContent = 'Your browser is counting every method before it can draw one\u2026';
    showRecount(await counted);
    const h = fromHash();
    await select(h !== null ? h : Sky.randomUnnamed(), 'load');
    document.body.dataset.ready = '1';
  }

  main().catch(e => { console.error(e); $('#m-status-text').textContent = 'Something went wrong: ' + e.message; });
})();
