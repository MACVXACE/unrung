"""Counting, numbering and measuring single-hunt treble-dodging methods.

Bells and positions are 0-based internally; place strings are 1-based ("" is the cross).
A row is a tuple: row[i] is the bell in position i. A change k sends row r to
tuple(r[j] for j in perm[k]).

The space (for n = 8): palindromic 32-change lead h0..h15, h14..h0, le with the treble
dodging 1-2, 3-4, 5-6, 7-8; le is 12 or 18; the lead head is a Plain Bob lead head; no two
consecutive changes share a place (at most 2 blows in one place); the plain course is true.

Why 8 local checks decide truth: the 14 relabellings that fix the treble and form the
Plain Bob group D7 carry the 16 half-lead rows onto the whole plain course, so the course
is true iff those 16 rows lie in distinct D7 orbits. D7 fixes the treble, so only rows
with the treble in the same place can collide, and the treble is in each place exactly
twice per half-lead (rows s, s+2 and s+1, s+3 of each 4-change section).
"""
import re
from bisect import bisect_left, bisect_right
from array import array
from collections import defaultdict
from operator import itemgetter


def all_changes(n):
    """Every change on n bells except 'all places', in rank order: (number of places, place string)."""
    out = []

    def rec(p, places):
        if p > n:
            out.append(tuple(places))
            return
        rec(p + 1, places + [p])
        if p < n:
            rec(p + 2, places)

    rec(1, [])
    out = [c for c in out if len(c) < n]
    return sorted(out, key=lambda c: (len(c), ''.join(map(str, c))))


class Bells:
    """Tables shared by the ranked space and the forward counter."""

    def __init__(self, n):
        self.n = n
        self.H = 2 * n                                   # changes in a half-lead incl. the half-lead change
        self.changes = all_changes(n)
        self.names = [''.join(map(str, c)) for c in self.changes]
        self.index = {s: k for k, s in enumerate(self.names)}
        self.perm = []
        for c in self.changes:
            p, i = list(range(n)), 0
            while i < n:
                if i + 1 in c:
                    i += 1
                else:
                    p[i], p[i + 1] = i + 1, i
                    i += 2
            self.perm.append(tuple(p))
        self.get = [itemgetter(*p) for p in self.perm]
        K = len(self.changes)
        self.ok = [[not (set(self.changes[a]) & set(self.changes[b])) for b in range(K)] for a in range(K)]
        self.I = tuple(range(n))
        # Plain Bob group: rows reached from rounds by alternating 12 and 1n; as relabellings it is D_{n-1}
        G, r = [self.I], self.I
        for j in range(2 * (n - 1) - 1):
            r = self.ap(r, self.index['12' if j % 2 == 0 else '1' + str(n)])
            G.append(r)
        self.G, self.Gset = G, set(G)
        self.reflections = [g for g in G if g != self.I and self.relabel(g, g) == self.I]
        self.les = [k for k, c in enumerate(self.changes) if 1 in c and self.perm[k] in self.Gset]
        self.T = [d + x for d in range(0, n, 2) for x in (0, 1, 0, 1)] + [n - 1]   # treble position in rows 0..H
        self.by = defaultdict(list)
        for k, p in enumerate(self.perm):
            for q in range(n):
                self.by[p[q], q].append(k)                # treble moves from position p[q] to q
        # tp[a][b][t]: working bells (treble at position t) whose motion changes between change a and
        # the next change b. The bell arriving at q moved q - a(q); it leaves q by b(q) - q.
        self.tp = [[[sum(q != t and q - pa[q] != pb[q] - q for q in range(n)) for t in range(n)]
                    for pb in self.perm] for pa in self.perm]
        self._canon = {}

    def ap(self, r, k):
        return self.get[k](r)

    @staticmethod
    def relabel(g, r):
        return itemgetter(*r)(g)

    def canon(self, r):
        """Lexicographically smallest row in the D_{n-1} orbit of r."""
        c = self._canon.get(r)
        if c is None:
            orb = [self.relabel(g, r) for g in self.G]
            c = min(orb)
            for o in orb:
                self._canon[o] = c
        return c

    def reflection(self, r, k):
        """The relabelling g with g(row r) = row r.k (maps row j to row 2H-1-j of the lead)."""
        s = self.ap(r, k)
        g = [0] * self.n
        for i in range(self.n):
            g[r[i]] = s[i]
        return tuple(g)

    def lead(self, half, le):
        return list(half) + list(half[-2::-1]) + [le]

    def course(self, half, le):
        """Rows of the plain course, rung literally, starting and ending with rounds."""
        lead, rows, r = self.lead(half, le), [], self.I
        for _ in range(self.n):
            for k in lead:
                rows.append(r)
                r = self.ap(r, k)
            if r == self.I:
                break
        return rows + [r]

    def notation(self, half, le):
        out = ''
        for k in half:
            s = self.names[k]
            if s == '':
                out += '-'
            else:
                out += ('.' if out and out[-1] != '-' else '') + s
        return out + ',' + self.names[le]

    def _tokens(self, s):
        toks = []
        for t in re.findall(r'[xX\-]|[0-9ETABCD]+', s):
            if t in 'xX-':
                toks.append(())
            else:
                p = sorted({int(ch) for ch in t if ch.isdigit()})
                if any(not 1 <= x <= self.n for x in p) or len(p) != len(t):
                    return None
                if p[0] % 2 == 0:
                    p = [1] + p                              # implied external place at lead
                if (self.n - p[-1]) % 2 == 1:
                    p = p + [self.n]                         # implied external place at back
                toks.append(tuple(p))
        return toks

    def parse(self, s):
        """Library place notation -> (half, le) as change indices, or None if not of this form."""
        parts = s.split(',')
        seq = []
        for part in parts:
            t = self._tokens(part)
            if t is None:
                return None
            seq += t + t[-2::-1] if len(parts) == 2 else t
        names = [''.join(map(str, c)) for c in seq]
        if any(x not in self.index for x in names) or len(names) != 2 * self.H:
            return None
        lead = [self.index[x] for x in names]
        if lead[self.H:2 * self.H - 1] != lead[self.H - 2::-1]:
            return None
        return tuple(lead[:self.H]), lead[-1]


class Space(Bells):
    """Course-true methods: exact count, rank and unrank by backward dynamic programming."""

    def __init__(self, n=8):
        super().__init__(n)
        self._sec, self._cum, self._W, self._orbit, self._cellvec = {}, {}, {}, {}, {}
        self.le_row = {le: self.perm[le] for le in self.les}
        self.by_le = {le: self.W(0, self.I, le, le) for le in self.les}
        self.total = sum(self.by_le.values())

    def section(self, s, r0):
        """All (a, b, c, d, next) for changes h_s..h_{s+3} from row r0 that pass the treble,
        three-blow and two truth checks of this section. In the last section d is the
        half-lead change and next is the reflection g (must lie in the group)."""
        key = (s, r0)
        L = self._sec.get(key)
        if L is not None:
            return L
        T, by, ok, ap, canon = self.T, self.by, self.ok, self.ap, self.canon
        last = s + 4 == self.H
        L = []
        for a in by[T[s], T[s + 1]]:
            r1 = ap(r0, a)
            for b in by[T[s + 1], T[s + 2]]:
                if not ok[a][b]:
                    continue
                r2 = ap(r1, b)
                if canon(r2) == canon(r0):
                    continue
                for c in by[T[s + 2], T[s + 3]]:
                    if not ok[b][c]:
                        continue
                    r3 = ap(r2, c)
                    if canon(r3) == canon(r1):
                        continue
                    for d in by[T[s + 3], T[s + 4]]:
                        if not ok[c][d]:
                            continue
                        if last:
                            g = self.reflection(r3, d)
                            if g in self.Gset:
                                L.append((a, b, c, d, g))
                        else:
                            L.append((a, b, c, d, ap(r3, d)))
        self._sec[key] = L
        return L

    def blocks(self, s, r0, le):
        """Section candidates, cumulative weights (cum[i] = completions of candidates < i),
        and blocks [(a, start, end)] grouped by first change."""
        key = (s, r0, le)
        got = self._cum.get(key)
        if got is not None:
            return got
        L = self.section(s, r0)
        cum, tot, blk = array('q', [0]), 0, []
        last = s + 4 == self.H
        for i, x in enumerate(L):
            if not blk or blk[-1][0] != x[0]:
                if blk:
                    blk[-1][2] = i
                blk.append([x[0], i, None])
            tot += (x[4] != self.le_row[le]) if last else self.W(s + 4, x[4], x[3], le)
            cum.append(tot)
        if blk:
            blk[-1][2] = len(L)
        got = (L, cum, [tuple(b) for b in blk])
        self._cum[key] = got
        return got

    def W(self, s, r, l, le):
        """Number of ways to complete the half-lead from section s, row r, previous change l."""
        key = (s, r, l, le)
        w = self._W.get(key)
        if w is None:
            L, cum, blk = self.blocks(s, r, le)
            w = sum(cum[e] - cum[b] for a, b, e in blk if self.ok[l][a])
            self._W[key] = w
        return w

    def unrank(self, k):
        if not 0 <= k < self.total:
            raise ValueError('rank out of range')
        for le in self.les:
            if k < self.by_le[le]:
                break
            k -= self.by_le[le]
        r, l, half = self.I, le, []
        for s in range(0, self.H, 4):
            L, cum, blk = self.blocks(s, r, le)
            for a, b, e in blk:
                if self.ok[l][a]:
                    t = cum[e] - cum[b]
                    if k < t:
                        break
                    k -= t
            i = bisect_right(cum, cum[b] + k, b + 1, e + 1) - 1
            k -= cum[i] - cum[b]
            x = L[i]
            half += x[:4]
            r, l = x[4], x[3]
        assert k == 0
        return tuple(half), le

    def rank(self, half, le):
        """Inverse of unrank; None if (half, le) is not in the space."""
        if le not in self.by_le or len(half) != self.H:
            return None
        k = sum(self.by_le[x] for x in self.les if x < le)
        r, l = self.I, le
        for s in range(0, self.H, 4):
            L, cum, blk = self.blocks(s, r, le)
            want = tuple(half[s:s + 4])
            i = bisect_left(L, want, key=lambda x: x[:4])
            if i == len(L) or L[i][:4] != want or not self.ok[l][want[0]] or cum[i + 1] == cum[i]:
                return None
            for a, b, e in blk:
                if a == want[0]:
                    k += cum[i] - cum[b]
                    break
                if self.ok[l][a]:
                    k += cum[e] - cum[b]
            r, l = L[i][4], want[3]
        return k

    def half_rows(self, half):
        rows, r = [], self.I
        for k in half[:-1]:
            rows.append(r)
            r = self.ap(r, k)
        return rows + [r]

    def lead_head(self, half, le):
        return self.ap(self.reflection(self.half_rows(half)[-1], half[-1]), le)

    def row_runs(self, r):
        """4-bell runs (consecutive bells up or down) in the first and last four positions
        of one row (positions 1-4 and 5-8 on eight bells)."""
        n = 0
        for j in (0, self.n - 4):
            d = [r[j + i + 1] - r[j + i] for i in range(3)]
            n += d in ([1, 1, 1], [-1, -1, -1])
        return n

    def row_crus(self, r):
        """1 if the row ends in two of the bells n-4, n-3, n-2 (4, 5, 6 on eight) in either
        order and then n-1, n (78): a combination roll-up. 144 of the 40,320 rows on eight."""
        n = self.n
        back = {n - 5, n - 4, n - 3}                     # 0-based bells 4, 5, 6 on eight
        return int(r[n - 2] == n - 2 and r[n - 1] == n - 1 and r[n - 4] != r[n - 3]
                   and r[n - 4] in back and r[n - 3] in back)

    def row_crus_no5678(self, r):
        """A combination roll-up other than the run 5678 (n-3 ... n in order)."""
        return int(self.row_crus(r) and tuple(r[self.n - 4:]) != tuple(range(self.n - 4, self.n)))

    def row_crus_5678(self, r):
        """1 if the row ends n-3 ... n in order (5678 on eight): a roll-up that is also a run."""
        return self.row_crus(r) - self.row_crus_no5678(r)

    def orbit_sum(self, metric, r):
        """A row metric summed over the 2(n-1) rows of the plain course that are relabellings of r."""
        c = self.canon(r)
        v = self._orbit.get((metric, c))
        if v is None:
            f = getattr(self, 'row_' + metric)
            v = self._orbit[metric, c] = sum(f(self.relabel(g, c)) for g in self.G)
        return v

    def turns(self, half, le):
        """Turns in the blue line: changes of motion (up, down, still) of all working bells over
        one lead, taken as a cycle. A 7-cycle lead head makes this equal to one working bell's
        turns over the whole plain course. The lead is a palindrome, so each pair of neighbouring
        changes in the half-lead occurs twice, and the lead-end pair (le, h0) twice."""
        T = self.T
        t = self.tp[le][half[0]][T[0]] + sum(self.tp[half[j]][half[j + 1]][T[j + 1]] for j in range(self.H - 1))
        return 2 * t

    def metric(self, half, le, name):
        if name == 'turns':
            return self.turns(half, le)
        return sum(self.orbit_sum(name, r) for r in self.half_rows(half))

    def features(self, half, le):
        pl = [self.changes[k] for k in half]
        return {
            'runs': self.metric(half, le, 'runs'),
            'crus': self.metric(half, le, 'crus'),
            'turns': self.turns(half, le),
            'places': sum(len(c) for c in pl),
            'crosses': sum(len(c) == 0 for c in pl),
            'p78': sum(self.n - 1 in c and self.n in c for c in pl[:-1]),
            'rightplace': int(all(len(c) == 0 for c in pl[0::2])),
        }

    R = 1024                                             # every metric value stays below 2 * 224 < R

    def _cell_vec(self, le, metric):
        """Backward DP over the same sections as W, with a count vector in place of a single count:
        vec(s, r, l) = {code: number of completions}, code = value + R * (u + 8 * (p78 + 16 * places))
        for the part of the half-lead from section s on. metric None carries value 0; metric
        'runs_turns' carries turns + R * runs in place of the design features."""
        key = (le, metric)
        if key in self._cellvec:
            return self._cellvec[key]
        R, ch, top, H, T = self.R, self.changes, self.n, self.H, self.T
        memo, deltas = {}, {}

        def delta(s, r0, x):
            a, b, c, d = x[:4]
            rows = [r0, self.ap(r0, a)]
            rows += [self.ap(rows[1], b)]
            rows += [self.ap(rows[2], c)]
            p78 = sum(top - 1 in ch[k] and top in ch[k] for k in ((a, b, c) if s + 4 == H else (a, b, c, d)))
            if metric is None:
                v = 0
            elif metric in ('turns', 'runs_turns'):          # pairs inside the section; the pair before it is added in vec
                v = 2 * (self.tp[a][b][T[s + 1]] + self.tp[b][c][T[s + 2]] + self.tp[c][d][T[s + 3]])
            else:
                v = sum(self.orbit_sum(metric, r) for r in rows)
            if metric == 'runs_turns':
                return v + R * sum(self.orbit_sum('runs', r) for r in rows)
            return v + R * (int(not ch[a] and not ch[c]) + 8 * (p78 + 16 * sum(len(ch[k]) for k in (a, b, c, d))))

        def vec(s, r, l):
            key = (s, r, l)
            got = memo.get(key)
            if got is not None:
                return got
            L = self.section(s, r)
            if (s, r) not in deltas:
                deltas[s, r] = [delta(s, r, x) for x in L]
            out = defaultdict(int)
            for x, dk in zip(L, deltas[s, r]):
                if not self.ok[l][x[0]]:
                    continue
                if metric in ('turns', 'runs_turns'):
                    dk += 2 * self.tp[l][x[0]][T[s]]
                if s + 4 == H:
                    if x[4] != self.le_row[le]:
                        out[dk] += 1
                else:
                    for k, w in vec(s + 4, x[4], x[3]).items():
                        out[dk + k] += w
            memo[key] = got = dict(out)
            return got

        self._cellvec[key] = got = (vec, deltas)
        return got

    def cell_distribution(self, le, metric='runs'):
        """Exact number of methods with lead-end change le for every (places, p78, u, value),
        where value is the metric (runs, crus, crus_5678, crus_no5678 or turns) and u counts the 4-change
        sections whose 1st and 3rd changes are crosses (right-place means u == H/4)."""
        vec, _ = self._cell_vec(le, metric)
        res = {}
        for k, w in vec(0, self.I, le).items():
            v, rest = k % self.R, k // self.R
            res[rest // 8 // 16, rest // 8 % 16, rest % 8, v] = w
        self._cellvec.pop((le, metric))                  # the memo is large; keep only the result
        return res                                       # {(places, p78, u, value): count}

    def joint_runs_turns(self, le):
        """Exact number of methods with lead-end change le for every (runs, turns)."""
        vec, _ = self._cell_vec(le, 'runs_turns')
        res = {(k // self.R, k % self.R): w for k, w in vec(0, self.I, le).items()}
        self._cellvec.pop((le, 'runs_turns'))
        return res

    def sample_class(self, le, places, p78, rightplace, rng):
        """One method drawn uniformly from the design class (lead-end change, places, 78-place
        changes, right-place): each section is chosen with probability proportional to its exact
        number of completions inside the class."""
        vec, deltas = self._cell_vec(le, None)
        R, H, Q = self.R, self.H, self.H // 4

        def fits(code):                                  # code: totals so far plus the rest
            rest = code // R
            u, q, pl = rest % 8, rest // 8 % 16, rest // 128
            return pl == places and q == p78 and (u == Q) == rightplace

        r, l, acc, half = self.I, le, 0, []
        for s in range(0, H, 4):
            L = self.section(s, r)
            vec(s, r, l)                                 # fills deltas[s, r]
            weights = []
            for x, dk in zip(L, deltas[s, r]):
                if not self.ok[l][x[0]]:
                    w = 0
                elif s + 4 == H:
                    w = int(x[4] != self.le_row[le] and fits(acc + dk))
                else:
                    w = sum(c for k, c in vec(s + 4, x[4], x[3]).items() if fits(acc + dk + k))
                weights.append(w)
            k = rng.randrange(sum(weights))
            for i, w in enumerate(weights):
                if k < w:
                    break
                k -= w
            x = L[i]
            half += x[:4]
            acc += deltas[s, r][i]
            r, l = x[4], x[3]
        return tuple(half), le

    def class_size(self, le, places, p78, rightplace):
        vec, _ = self._cell_vec(le, None)
        Q = self.H // 4
        return sum(w for k, w in vec(0, self.I, le).items()
                   if k // self.R // 128 == places and k // self.R // 8 % 16 == p78 and (k // self.R % 8 == Q) == rightplace)


def count(n, truth='course', refl=None, lh_rule=False):
    """Forward dynamic programme (independent of Space) returning {lead-end name: count}.

    truth: 'course' (plain course true), 'lead' (one lead true; refl fixes which reflection
    g the method must have, so the lead is {rows} + g{rows}), or None (no truth check).
    lh_rule: also forbid the next lead head anywhere in the lead (methsearch's default)."""
    B = Bells(n)
    if truth == 'course':
        key = B.canon
    elif truth == 'lead':
        key = lambda r: min(r, B.relabel(refl, r))
    else:
        key = None
    T, by, ok, ap, H = B.T, B.by, B.ok, B.ap, B.H
    out = {}
    for le in B.les:
        bad = set()                                     # rows equal to the next lead head, in either half
        if lh_rule:
            lh = ap(refl, le)
            bad = {lh, B.relabel(refl, lh)}
        states = {(B.I, le): 1}
        for s in range(0, H, 4):
            last = s + 4 == H
            nxt, memo = defaultdict(int), {}
            for (r0, l), v in states.items():
                trans = memo.get(r0)
                if trans is None:
                    agg = defaultdict(int)
                    for a in by[T[s], T[s + 1]]:
                        r1 = ap(r0, a)
                        if r1 in bad:
                            continue
                        for b in by[T[s + 1], T[s + 2]]:
                            if not ok[a][b]:
                                continue
                            r2 = ap(r1, b)
                            if r2 in bad or (key and key(r2) == key(r0)):
                                continue
                            for c in by[T[s + 2], T[s + 3]]:
                                if not ok[b][c]:
                                    continue
                                r3 = ap(r2, c)
                                if r3 in bad or (key and key(r3) == key(r1)):
                                    continue
                                if last:
                                    agg[a, r3, c] += 1
                                    continue
                                for d in by[T[s + 3], T[s + 4]]:
                                    if ok[c][d]:
                                        r4 = ap(r3, d)
                                        if r4 not in bad:
                                            agg[a, r4, d] += 1
                    trans = memo[r0] = list(agg.items())
                for (a, r, d), w in trans:
                    if ok[l][a]:
                        nxt[r, d] += v * w
            states = nxt
        total = 0
        for (r, l), v in states.items():
            for h in by[n - 1, n - 1]:
                if not ok[l][h]:
                    continue
                g = B.reflection(r, h)
                if g == B.perm[le] or (g != refl if truth == 'lead' else g not in B.Gset):
                    continue
                total += v
        out[B.names[le]] = total
    return out
