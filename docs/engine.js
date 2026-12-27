/* Unrung engine: counts, numbers and measures 8-bell single-hunt treble-dodging methods.
   Same space and same numbering as src/unrung/core.py. Runs in node and in a Web Worker.
   Rows are indexed by their position in lexicographic order (0 = rounds), so the smallest
   index in a group orbit is also the lexicographically smallest row. */
(function (root) {
  'use strict';
  var n = 8, H = 16, NR = 40320;
  var T = [0, 1, 0, 1, 2, 3, 2, 3, 4, 5, 4, 5, 6, 7, 6, 7, 7];   // treble position in rows 0..16
  var CH = [], NAME, INDEX = {}, PERM, K, OK, BY = {};
  var PERMS, APPLY, CANON, ORBRUNS, ORBCRUS, TP, GSET, G = [], LES = [], LEROW = {}, BYLE = {};
  var BT = new Map(), WM = new Map(), ready = null;

  (function rec(p, pl) {
    if (p > n) { if (pl.length < n) CH.push(pl.slice()); return; }
    pl.push(p); rec(p + 1, pl); pl.pop();
    if (p < n) rec(p + 2, pl);
  })(1, []);
  CH.sort(function (x, y) {
    var a = x.join(''), b = y.join('');
    return x.length - y.length || (a < b ? -1 : a > b ? 1 : 0);
  });
  K = CH.length;
  NAME = CH.map(function (c) { return c.join(''); });
  NAME.forEach(function (s, k) { INDEX[s] = k; });
  PERM = CH.map(function (c) {
    var p = [], i = 0;
    for (var j = 0; j < n; j++) p.push(j);
    while (i < n) {
      if (c.indexOf(i + 1) >= 0) i += 1; else { p[i] = i + 1; p[i + 1] = i; i += 2; }
    }
    return p;
  });
  OK = new Uint8Array(K * K);
  for (var a = 0; a < K; a++) for (var b = 0; b < K; b++)
    OK[a * K + b] = CH[a].some(function (x) { return CH[b].indexOf(x) >= 0; }) ? 0 : 1;
  for (var k = 0; k < K; k++) for (var q = 0; q < n; q++) {
    var key = PERM[k][q] * 8 + q;                     // treble moves from PERM[k][q] to q
    (BY[key] = BY[key] || []).push(k);
  }

  function rowIndex(arr) {
    var idx = 0, f = 5040;
    for (var i = 0; i < n - 1; i++) {
      var c = 0;
      for (var j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
      idx += c * f;
      f /= (n - 1 - i) || 1;
    }
    return idx;
  }
  function rowArray(r) { return Array.from(PERMS.subarray(r * n, r * n + n)); }
  // Four-bell runs: positions 1-4 or 5-8 hold four consecutive bells in order, up or down.
  // Returns the 0-based start positions (0 and/or 4); works on 0- or 1-based bell numbers.
  function runSpans(arr) {
    var out = [];
    for (var j = 0; j < n; j += 4) {
      var d0 = arr[j + 1] - arr[j], d1 = arr[j + 2] - arr[j + 1], d2 = arr[j + 3] - arr[j + 2];
      if ((d0 === 1 && d1 === 1 && d2 === 1) || (d0 === -1 && d1 === -1 && d2 === -1)) out.push(j);
    }
    return out;
  }
  function rowRuns(arr) { return runSpans(arr).length; }
  // Combination roll-up: the row ends in two of bells 4, 5, 6 (either order) and then 78.
  function rowCrus(arr) {
    return arr[6] === 6 && arr[7] === 7 && arr[4] !== arr[5] && arr[4] >= 3 && arr[4] <= 5 && arr[5] >= 3 && arr[5] <= 5 ? 1 : 0;
  }
  var GBUF = new Array(n);
  function reflection(r, d) {                         // g with g(row r) = row r.d
    var y = APPLY[r * K + d];
    for (var i = 0; i < n; i++) GBUF[PERMS[r * n + i]] = PERMS[y * n + i];
    return rowIndex(GBUF);
  }

  function build() {
    var i, j, r, k;
    PERMS = new Uint8Array(NR * n);
    var cur = [0, 1, 2, 3, 4, 5, 6, 7];
    for (r = 0; r < NR; r++) {
      PERMS.set(cur, r * n);
      i = n - 2; while (i >= 0 && cur[i] > cur[i + 1]) i--;
      if (i < 0) break;
      j = n - 1; while (cur[j] < cur[i]) j--;
      var t = cur[i]; cur[i] = cur[j]; cur[j] = t;
      cur = cur.slice(0, i + 1).concat(cur.slice(i + 1).reverse());
    }
    APPLY = new Int32Array(NR * K);
    var x = new Array(n);
    for (r = 0; r < NR; r++) for (k = 0; k < K; k++) {
      for (i = 0; i < n; i++) x[i] = PERMS[r * n + PERM[k][i]];
      APPLY[r * K + k] = rowIndex(x);
    }
    r = 0; G = [0];
    for (j = 0; j < 2 * (n - 1) - 1; j++) { r = APPLY[r * K + INDEX[j % 2 === 0 ? '12' : '18']]; G.push(r); }
    GSET = new Uint8Array(NR); G.forEach(function (g) { GSET[g] = 1; });
    var GA = G.map(rowArray);
    CANON = new Int32Array(NR).fill(-1); ORBRUNS = new Int32Array(NR); ORBCRUS = new Int32Array(NR);
    for (r = 0; r < NR; r++) {
      if (CANON[r] >= 0) continue;
      var a = rowArray(r), orb = [], runs = 0, crus = 0, m = NR;
      GA.forEach(function (g) {
        var y = a.map(function (b) { return g[b]; }), o = rowIndex(y);
        orb.push(o); runs += rowRuns(y); crus += rowCrus(y); if (o < m) m = o;
      });
      orb.forEach(function (o) { CANON[o] = m; });
      ORBRUNS[m] = runs; ORBCRUS[m] = crus;
    }
    // TP[(a*K+b)*n+t]: working bells (treble at t) whose motion changes between change a and the next change b
    TP = new Int8Array(K * K * n);
    for (var a2 = 0; a2 < K; a2++) for (var b2 = 0; b2 < K; b2++) for (var t2 = 0; t2 < n; t2++) {
      var c2 = 0;
      for (var q2 = 0; q2 < n; q2++) if (q2 !== t2 && q2 - PERM[a2][q2] !== PERM[b2][q2] - q2) c2++;
      TP[(a2 * K + b2) * n + t2] = c2;
    }
    for (k = 0; k < K; k++) if (CH[k].indexOf(1) >= 0 && GSET[APPLY[k]]) { LES.push(k); LEROW[k] = APPLY[k]; }
    var total = 0;
    LES.forEach(function (le) { BYLE[le] = W(0, 0, le, le); total += BYLE[le]; });
    return total;
  }

  function firsts(s) { return BY[T[s] * 8 + T[s + 1]]; }

  // Candidates (a,b,c,d,next) for changes h_s..h_{s+3} with first change a, in rank order.
  function eachCand(s, r0, a, cb) {
    var last = s + 4 === H, r1 = APPLY[r0 * K + a];
    var Bs = BY[T[s + 1] * 8 + T[s + 2]], Cs = BY[T[s + 2] * 8 + T[s + 3]], Ds = BY[T[s + 3] * 8 + T[s + 4]];
    for (var i = 0; i < Bs.length; i++) {
      var b = Bs[i]; if (!OK[a * K + b]) continue;
      var r2 = APPLY[r1 * K + b]; if (CANON[r2] === CANON[r0]) continue;
      for (var j = 0; j < Cs.length; j++) {
        var c = Cs[j]; if (!OK[b * K + c]) continue;
        var r3 = APPLY[r2 * K + c]; if (CANON[r3] === CANON[r1]) continue;
        for (var h = 0; h < Ds.length; h++) {
          var d = Ds[h]; if (!OK[c * K + d]) continue;
          var nx = last ? reflection(r3, d) : APPLY[r3 * K + d];
          if (last && !GSET[nx]) continue;
          if (cb(a, b, c, d, nx)) return true;
        }
      }
    }
    return false;
  }
  function weight(s, d, nx, le) { return s + 4 === H ? (nx !== LEROW[le] ? 1 : 0) : W(s + 4, nx, d, le); }
  function blockTotals(s, r, le) {
    var key = ((s >> 2) * K + le) * NR + r, bt = BT.get(key);
    if (bt) return bt;
    bt = new Float64Array(K);
    firsts(s).forEach(function (a) {
      var t = 0;
      eachCand(s, r, a, function (a, b, c, d, nx) { t += weight(s, d, nx, le); return false; });
      bt[a] = t;
    });
    BT.set(key, bt);
    return bt;
  }
  function W(s, r, l, le) {
    var key = (((s >> 2) * K + le) * NR + r) * K + l, w = WM.get(key);
    if (w !== undefined) return w;
    var bt = blockTotals(s, r, le), F = firsts(s);
    w = 0;
    for (var i = 0; i < F.length; i++) if (OK[l * K + F[i]]) w += bt[F[i]];
    WM.set(key, w);
    return w;
  }

  function init() {
    if (!ready) { var t0 = Date.now(), total = build(); ready = { total: total, ms: Date.now() - t0 }; }
    return ready;
  }
  function idx(m) {
    var half = m.half.map(function (s) { return INDEX[s]; }), le = INDEX[m.le];
    if (half.length !== H || le === undefined || half.some(function (k) { return k === undefined; })) return null;
    return { half: half, le: le };
  }
  function unrank(rk) {
    init();
    if (!(rk >= 0 && rk < ready.total) || Math.floor(rk) !== rk) throw new Error('rank out of range');
    var k = rk, le, i;
    for (i = 0; i < LES.length; i++) { le = LES[i]; if (k < BYLE[le]) break; k -= BYLE[le]; }
    var r = 0, l = le, half = [];
    for (var s = 0; s < H; s += 4) {
      var bt = blockTotals(s, r, le), F = firsts(s), A = -1, got = null;
      for (i = 0; i < F.length; i++) {
        if (!OK[l * K + F[i]]) continue;
        if (k < bt[F[i]]) { A = F[i]; break; }
        k -= bt[F[i]];
      }
      eachCand(s, r, A, function (a, b, c, d, nx) {
        var w = weight(s, d, nx, le);
        if (k < w) { got = [a, b, c, d, nx]; return true; }
        k -= w; return false;
      });
      half.push(got[0], got[1], got[2], got[3]); r = got[4]; l = got[3];
    }
    return { rank: rk, half: half.map(function (x) { return NAME[x]; }), le: NAME[le] };
  }
  function rank(half, le) {
    init();
    var m = idx({ half: half, le: le });
    if (!m || LES.indexOf(m.le) < 0) return null;
    var k = 0, r = 0, l = m.le, i;
    for (i = 0; i < LES.length && LES[i] !== m.le; i++) k += BYLE[LES[i]];
    for (var s = 0; s < H; s += 4) {
      var want = m.half.slice(s, s + 4), bt = blockTotals(s, r, m.le), F = firsts(s);
      if (F.indexOf(want[0]) < 0 || !OK[l * K + want[0]]) return null;
      for (i = 0; F[i] !== want[0]; i++) if (OK[l * K + F[i]]) k += bt[F[i]];
      var nxt = -1;
      eachCand(s, r, want[0], function (a, b, c, d, nx) {
        if (b === want[1] && c === want[2] && d === want[3]) { nxt = weight(s, d, nx, m.le) > 0 ? nx : -2; return true; }
        k += weight(s, d, nx, m.le); return false;
      });
      if (nxt < 0) return null;
      r = nxt; l = want[3];
    }
    return k;
  }
  function halfRows(half) {
    var rows = [0], r = 0;
    for (var i = 0; i < H - 1; i++) { r = APPLY[r * K + half[i]]; rows.push(r); }
    return rows;
  }
  // Turns in the blue line over one lead (all working bells) = one working bell over the plain course.
  function turns(half, le) {
    var t = TP[(le * K + half[0]) * n + T[0]];
    for (var j = 0; j < H - 1; j++) t += TP[(half[j] * K + half[j + 1]) * n + T[j + 1]];
    return 2 * t;
  }
  function features(mm) {
    init();
    var m = idx(mm), runs = 0, crus = 0;
    halfRows(m.half).forEach(function (r) { runs += ORBRUNS[CANON[r]]; crus += ORBCRUS[CANON[r]]; });
    var pl = m.half.map(function (k) { return CH[k]; });
    return {
      runs: runs,
      crus: crus,
      turns: turns(m.half, m.le),
      places: pl.reduce(function (t, c) { return t + c.length; }, 0),
      crosses: pl.filter(function (c) { return c.length === 0; }).length,
      p78: pl.slice(0, H - 1).filter(function (c) { return c.indexOf(7) >= 0 && c.indexOf(8) >= 0; }).length,
      rightplace: pl.every(function (c, i) { return i % 2 === 1 || c.length === 0; }) ? 1 : 0
    };
  }
  function notation(m) {
    var out = '';
    m.half.forEach(function (s) {
      if (s === '') out += '-';
      else out += (out && out[out.length - 1] !== '-' ? '.' : '') + s;
    });
    return out + ',' + m.le;
  }
  function tokens(s) {
    var toks = [], re = /[xX\-]|[0-9ETABCD]+/g, t;
    while ((t = re.exec(s))) {
      t = t[0];
      if (/^[xX\-]$/.test(t)) { toks.push(''); continue; }
      if (!/^[1-8]+$/.test(t)) return null;
      var p = Array.from(new Set(t.split('').map(Number))).sort();
      if (p.length !== t.length) return null;
      if (p[0] % 2 === 0) p.unshift(1);
      if ((n - p[p.length - 1]) % 2 === 1) p.push(n);
      toks.push(p.join(''));
    }
    return toks;
  }
  function parse(str) {
    var parts = String(str).split(','), seq = [];
    if (parts.length > 2) return null;
    for (var i = 0; i < parts.length; i++) {
      var t = tokens(parts[i]);
      if (!t || !t.length) return null;
      seq = seq.concat(parts.length === 2 ? t.concat(t.slice(0, -1).reverse()) : t);
    }
    if (seq.length !== 2 * H || seq.some(function (x) { return !(x in INDEX); })) return null;
    for (i = 0; i < H - 1; i++) if (seq[H + i] !== seq[H - 2 - i]) return null;
    return { half: seq.slice(0, H), le: seq[2 * H - 1] };
  }
  function course(m) {
    init();
    var mi = idx(m), lead = mi.half.concat(mi.half.slice(0, H - 1).reverse(), [mi.le]);
    var rows = [], r = 0;
    for (var j = 0; j < n; j++) {
      lead.forEach(function (k) { rows.push(r); r = APPLY[r * K + k]; });
      if (r === 0) break;
    }
    rows.push(r);
    return rows.map(function (x) { return rowArray(x).map(function (b) { return b + 1; }); });
  }
  function pairs(m) {
    init();
    var rows = halfRows(idx(m).half), out = [];
    for (var s = 0; s < H; s += 4) [[s, s + 2], [s + 1, s + 3]].forEach(function (p) {
      var a = CANON[rows[p[0]]], b = CANON[rows[p[1]]];
      out.push({ i: p[0], j: p[1], place: T[p[0]] + 1, a: rowArray(a).map(function (x) { return x + 1; }),
        b: rowArray(b).map(function (x) { return x + 1; }), same: a === b });
    });
    return out;
  }
  function relabel(g, r) {                           // row index of the row r with every bell b renamed g(b)
    var out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = PERMS[g * n + PERMS[r * n + i]];
    return rowIndex(out);
  }
  // The eight checks for any half-lead (in the space or not). clash: rows i and j are relabellings of
  // each other by the Plain Bob group (the plain course repeats rows); loose_clash: the same test with
  // the smaller sets of Smith's rule ({e, g, l, gl} for rows 0 and 2, {e, g} otherwise). same = clash,
  // as in pairs(). true_course, true_loose and repeats are found by ringing the rows out.
  function checks(mm) {
    init();
    var m = idx(mm);
    if (!m) return null;
    var rows = halfRows(m.half), g = reflection(rows[H - 1], m.half[H - 1]);
    var l = APPLY[m.le], L = APPLY[g * K + m.le], gL = relabel(g, L), out = [];
    for (var s = 0; s < H; s += 4) [[s, s + 2], [s + 1, s + 3]].forEach(function (p) {
      var a = rows[p[0]], b = rows[p[1]], clash = CANON[a] === CANON[b];
      var loose = b === a || b === relabel(g, a) || (p[0] === 0 && (b === L || b === gL));
      out.push({ i: p[0], j: p[1], place: T[p[0]] + 1, same: clash, clash: clash, loose_clash: loose });
    });
    var lead = m.half.concat(m.half.slice(0, H - 1).reverse(), [m.le]), course = [], r = 0, seen = new Set();
    for (var j = 0; j < 16; j++) {                    // no lead head on 8 bells has order above 15
      lead.forEach(function (k) { course.push(r); r = APPLY[r * K + k]; });
      if (r === 0) break;
    }
    course.forEach(function (x) { seen.add(x); });
    var first = new Set(course.slice(0, 2 * H)), path = true;
    for (j = 0; j <= H; j++) if (PERMS[(j < H ? rows[j] : APPLY[rows[H - 1] * K + m.half[H - 1]]) * n + T[j]] !== 0) path = false;
    return {
      pairs: out, rows: course.length, repeats: course.length - seen.size,
      true_course: r === 0 && seen.size === course.length,
      true_loose: first.size === 2 * H && !first.has(L),
      regular: path && GSET[g] === 1 && g !== l, lead_head: rowArray(L).map(function (x) { return x + 1; })
    };
  }
  // Check k (0..7) as a coset: row j of the half-lead against the 14 relabellings d.r_i, d in D.
  // loose: d is in the smaller set of Smith's rule ({e, g, l, gl} for check 1, {e, g} otherwise),
  // with l the lead-end change and g the half-lead reflection, as in PROOF.md section 7.
  // match: d.r_i is row j. Loose elements come first, then the rest of D in the engine's order.
  function coset(mm, k) {
    init();
    var m = idx(mm);
    if (!m || !(k >= 0 && k < 8)) return null;
    var rows = halfRows(m.half), g = reflection(rows[H - 1], m.half[H - 1]);
    var i = 4 * (k >> 1) + (k & 1), j = i + 2, l = APPLY[m.le], L = APPLY[g * K + m.le];
    var loose = k === 0 ? [0, g, l, L] : [0, g], els = loose.slice();
    G.forEach(function (d) { if (els.indexOf(d) < 0) els.push(d); });
    var bells = function (x) { return rowArray(x).map(function (b) { return b + 1; }); };
    return { i: i, j: j, place: T[i] + 1, target: bells(rows[j]), rows: els.map(function (d) {
      var x = relabel(d, rows[i]);
      return { row: bells(x), loose: loose.indexOf(d) >= 0, match: x === rows[j] };
    }) };
  }
  function courseOf(half, le) { return course({ half: half, le: le }); }
  function hilbert(size, d) {
    var x = 0, y = 0, t = d;
    for (var s = 1; s < size; s *= 2) {
      var rx = 1 & Math.floor(t / 2), ry = 1 & (t ^ rx);
      if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } var z = x; x = y; y = z; }
      x += s * rx; y += s * ry; t = Math.floor(t / 4);
    }
    return [x, y];
  }
  function hilbertInv(size, x, y) {
    var d = 0;
    for (var s = size / 2; s >= 1; s /= 2) {
      var rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
      d += s * s * ((3 * rx) ^ ry);
      if (ry === 0) { if (rx === 1) { x = size - 1 - x; y = size - 1 - y; } var z = x; x = y; y = z; }
    }
    return d;
  }

  var api = { init: init, unrank: unrank, rank: rank, notation: notation, parse: parse, course: course,
    pairs: pairs, features: features, checks: checks, coset: coset, courseOf: courseOf, hilbert: hilbert, hilbertInv: hilbertInv,
    runSpans: runSpans };
  root.Unrung = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
