"""Mathematical invariants of the counted and numbered space."""
import random
from concurrent.futures import ProcessPoolExecutor
from collections import Counter, defaultdict
from itertools import product

import numpy as np
import pytest

from conftest import WORKERS
from unrung import brute
from unrung.core import Bells, Space, count
from unrung.stats import u_exact

METRICS = ('runs', 'crus', 'crus_5678', 'crus_no5678', 'turns')


def compose(g, h):                      # relabel by h, then by g
    return tuple(g[b] for b in h)


def test_group_order_and_closure():
    for n in (6, 8):
        B = Bells(n)
        assert len(B.Gset) == 2 * (n - 1) == len(B.G)
        assert all(compose(g, h) in B.Gset for g, h in product(B.G, B.G))
        assert all(g[0] == 0 for g in B.G)                       # the group fixes the treble
        assert len(B.reflections) == n - 1
    assert [Bells(8).names[k] for k in Bells(8).les] == ['12', '18']


def test_count_matches_targets_and_forward_dp(S8, results):
    assert S8.total == 501_783_677
    assert {S8.names[k]: v for k, v in S8.by_le.items()} == {'12': 327_806_079, '18': 173_977_598}
    assert count(8, 'course') == {'12': 327_806_079, '18': 173_977_598}
    assert results['space']['total'] == S8.total


def _smith(g):
    return sum(count(8, 'lead', g, True).values())


def _cells(i, metric):
    S = Space(8)
    return S.cell_distribution(S.les[i], metric)


@pytest.fixture(scope='module')
def heavy():
    """The slow 8-bell computations, run side by side in at most 3 processes."""
    with ProcessPoolExecutor(WORKERS) as ex:
        cells = {m: [ex.submit(_cells, i, m) for i in range(2)] for m in METRICS}
        smith = list(ex.map(_smith, Bells(8).reflections))
        return {'smith': sum(smith), 'cells': {m: [c.result() for c in v] for m, v in cells.items()}}


def test_smith_rule_count_matches_published(heavy):
    assert heavy['smith'] == 541_822_598


def design(d):
    """Counts per (places, p78, u), summed over the metric value."""
    out = Counter()
    for k, w in d.items():
        out[k[:3]] += w
    return out


def test_cell_counts_sum_to_total_and_match_the_sample(heavy, S8, results):
    for m in METRICS:
        assert [sum(d.values()) for d in heavy['cells'][m]] == [327_806_079, 173_977_598], m
        assert [design(d) for d in heavy['cells'][m]] == [design(d) for d in heavy['cells']['runs']], m
    cells = heavy['cells']['runs']
    rp = sum(w for d in cells for (pl, p78, u, runs), w in d.items() if u == 4) / S8.total
    n = results['meta']['sample_n']
    sample_rp = results['features']['rightplace']['random_mean']
    assert abs(rp - sample_rp) < 4 * (rp * (1 - rp) / n) ** 0.5
    assert round(rp, 6) == results['cells']['rightplace_share_exact']


def test_metric_dp_equals_results_and_the_300000_draws(heavy, S8, results):
    """The exact distributions in results.json are the DP's, and the uniform draw agrees with them."""
    for m in ('runs', 'crus', 'turns'):
        whole = Counter()
        for d in heavy['cells'][m]:
            for k, w in d.items():
                whole[k[3]] += w
        x = results['metrics'][m]
        assert x['values'] == sorted(whole) and x['space_counts'] == [whole[v] for v in x['values']]
        mean = sum(v * w for v, w in whole.items()) / S8.total
        sd = (sum((v - mean) ** 2 * w for v, w in whole.items()) / S8.total) ** 0.5
        n = x['sample']['n']
        assert n == 300_000 == sum(x['sample']['counts'])
        assert abs(x['sample']['mean'] - mean) < 4 * sd / n ** 0.5, m
        # chi-square of the draw against the exact distribution (bins with expected count >= 5, rest pooled)
        stat, pooled_o, pooled_e, df = 0.0, 0, 0.0, -1
        for v, o in zip(x['values'], x['sample']['counts']):
            e = n * whole[v] / S8.total
            if e >= 5:
                stat += (o - e) ** 2 / e
                df += 1
            else:
                pooled_o, pooled_e = pooled_o + o, pooled_e + e
        if pooled_e >= 5:
            stat += (pooled_o - pooled_e) ** 2 / pooled_e
            df += 1
        assert stat < df + 6 * (2 * df) ** 0.5, (m, stat, df)
    parts = results['metrics']['crus']['parts']
    for m, x in parts.items():
        total = sum(k[3] * w for d in heavy['cells'][m] for k, w in d.items())
        assert round(total / S8.total, 4) == x['space_mean'], m
    assert abs(sum(x['space_mean'] for x in parts.values()) - results['metrics']['crus']['space_mean']) < 2e-4


def test_matched_scores_and_class_percentiles_recomputed(heavy, S8, named, results, challenge):
    """Strictest design-class scores, their timeline series and the classics' class percentiles,
    recomputed from the DP cells and the private list of named methods."""
    ms = named['methods']
    nb = np.array([m[3] != named['batch']['date'] for m in ms])
    yrs = np.array([int(m[3][:4]) if m[3] else -1 for m in ms])
    keys, vals = [], defaultdict(list)
    for rank, title, notation, date in ms:
        h, le = S8.parse(notation)
        f = S8.features(h, le)
        keys.append((le, f['places'], f['p78'], all(not S8.changes[h[s]] and not S8.changes[h[s + 2]] for s in range(0, 16, 4))))
        for m in METRICS:
            vals[m].append(S8.metric(h, le, m))
    parts = results['metrics']['crus']['parts']
    for m in METRICS:
        cls = defaultdict(Counter)
        for i, le in enumerate(S8.les):
            for (pl, p78, u, v), w in heavy['cells'][m][i].items():
                cls[le, pl, p78, u == 4][v] += w
        dist = {k: (sorted(c), [c[v] for v in sorted(c)]) for k, c in cls.items()}
        u = np.array([u_exact(*dist[k], [x])[0] for k, x in zip(keys, vals[m])])
        strict = parts[m]['matched'] if m in parts else results['metrics'][m]['matched'][-1]
        assert strict['key'] == 'places_78_le_rp'
        assert (round(float(u.mean()), 4), round(float(u[nb].mean()), 4)) == (strict['score'], strict['score_without_batch'])
        for b, p in zip(results['timeline']['bins'], results['timeline']['series'][m + '_matched']):
            mk = (yrs >= b['from']) & (yrs <= b['to'])
            assert round(float(u[mk].mean()), 4) == p['score']
        if m in parts:                                   # unmatched score, timeline and era change of the parts
            whole = Counter()
            for c in cls.values():
                whole.update(c)
            v = u_exact(sorted(whole), [whole[x] for x in sorted(whole)], vals[m])
            assert (round(float(v.mean()), 4), round(float(v[nb].mean()), 4)) == \
                (parts[m]['score'], parts[m]['score_without_batch'])
            for b, p in zip(results['timeline']['bins'], results['timeline']['series'][m]):
                mk = (yrs >= b['from']) & (yrs <= b['to']) & nb
                assert round(float(v[mk].mean()), 4) == p['score_without_batch']
            e = results['era_change'][m]
            assert round(float(v[(yrs >= 0) & (yrs < 1970)].mean()), 4) == e['before1970']['score']
            assert round(float(v[(yrs >= 1970) & nb].mean()), 4) == e['from1970_without_batch']['score']
            continue
        for c in challenge['classics']:
            k = (S8.index[c['class']['le']], c['class']['places'], c['class']['p78'], c['class']['rightplace'])
            assert sum(dist[k][1]) == c['class']['size']
            assert c['class']['percentile'][m] == round(100 * float(u_exact(*dist[k], [c[m]])[0]), 2)


def lit_metrics(course, n):
    """Runs, combination roll-ups (with and without the run n-3..n) and turns of bell 2, by ringing."""
    runs = crus = no5 = 0
    for r in course:
        for j in (0, n - 4):
            d = [r[j + i + 1] - r[j + i] for i in range(3)]
            runs += d in ([1, 1, 1], [-1, -1, -1])
        cru = r[n - 2:] == (n - 1, n) and r[n - 4] != r[n - 3] and {r[n - 4], r[n - 3]} <= {n - 4, n - 3, n - 2}
        crus += cru
        no5 += cru and r[n - 4:] != tuple(range(n - 3, n + 1))
    pos = [r.index(2) for r in course] + [course[0].index(2)]
    d = [pos[i + 1] - pos[i] for i in range(len(course))]
    turns = sum(d[i] != d[(i + 1) % len(d)] for i in range(len(d)))
    return {'runs': runs, 'crus': crus, 'crus_5678': crus - no5, 'crus_no5678': no5, 'turns': turns}


def test_cell_distribution_equals_full_enumeration_on_six_bells(S6):
    counts, found = brute.run(collect=True)
    lit = {m: {'12': Counter(), '16': Counter()} for m in METRICS}
    for lead, course in found:
        half = lead[:12]
        places = sum(len(c) for c in half)
        p56 = sum(5 in c and 6 in c for c in half[:11])
        u = sum(half[s] == () and half[s + 2] == () for s in (0, 4, 8))
        v = lit_metrics(course, 6)
        for m in METRICS:
            lit[m][''.join(map(str, lead[-1]))][places, p56, u, v[m]] += 1
    for m in METRICS:
        for le in S6.les:
            assert S6.cell_distribution(le, m) == dict(lit[m][S6.names[le]]), m
    assert len({k[3] for c in lit['turns'].values() for k in c}) > 5


def test_joint_runs_and_turns(S6, S8):
    """The joint DP equals full enumeration on 6 bells and literal ringing's marginals on 8."""
    lit = {le: Counter() for le in S6.les}
    for k in range(S6.total):
        h, le = S6.unrank(k)
        f = S6.features(h, le)
        lit[le][f['runs'], f['turns']] += 1
    for le in S6.les:
        assert S6.joint_runs_turns(le) == dict(lit[le])
    le = S8.les[1]
    joint, cells = S8.joint_runs_turns(le), S8.cell_distribution(le, 'turns')
    a, b = Counter(), Counter()
    for (r, u), w in joint.items():
        a[u] += w
    for k, w in cells.items():
        b[k[3]] += w
    assert a == b


def test_class_sampler_is_uniform_on_six_bells(S6):
    """Draws from a small design class hit exactly its members, equally often."""
    members = {}
    for k in range(S6.total):
        h, le = S6.unrank(k)
        f = S6.features(h, le)
        members.setdefault((le, f['places'], f['p78'], f['rightplace'] == 1), []).append(k)
    key = max((k for k, v in members.items() if 8 <= len(v) <= 30), key=lambda k: (len(members[k]), k))
    assert S6.class_size(*key) == len(members[key])
    rng = random.Random(9)
    n = 20_000
    got = Counter(S6.rank(*S6.sample_class(*key, rng)) for _ in range(n))
    assert set(got) == set(members[key])
    e = n / len(members[key])
    df = len(members[key]) - 1
    assert sum((o - e) ** 2 / e for o in got.values()) < df + 6 * (2 * df) ** 0.5
    for key in list(members)[:12]:                       # every class: sizes agree with the enumeration
        assert S6.class_size(*key) == len(members[key])


def test_six_bell_dp_equals_literal_brute_force(S6):
    b = brute.run()
    B6 = Bells(6)
    smith = sum(sum(count(6, 'lead', g, True).values()) for g in B6.reflections)
    assert (sum(count(6, None).values()), smith, sum(count(6, 'course').values()), S6.total) == \
        (b['regular'], b['smith_rule'], b['course_true'], b['course_true'])
    assert (b['regular'], b['smith_rule'], b['course_true']) == (15_091, 2_338, 1_567)


def test_six_bell_count_equals_distinct_ranks(S6):
    methods = [S6.unrank(k) for k in range(S6.total)]
    assert len(set(methods)) == S6.total
    for k, m in enumerate(methods):
        rows = S6.course(*m)
        assert len(set(rows[:-1])) == len(rows) - 1 == 5 * 24 and S6.rank(*m) == k


def order_key(S, m):
    half, le = m
    return (S.les.index(le),) + tuple(half)      # change indices are already in (places, string) order


def test_rank_unrank_inverse_and_order(S8):
    rng = random.Random(7)
    ks = sorted({0, 1, S8.total - 2, S8.total - 1} | {rng.randrange(S8.total) for _ in range(2000)})
    ms = [S8.unrank(k) for k in ks]
    assert [S8.rank(*m) for m in ms] == ks
    keys = [order_key(S8, m) for m in ms]
    assert keys == sorted(keys) and len(set(keys)) == len(keys)
    first18 = S8.unrank(S8.by_le[S8.les[0]])
    assert S8.names[first18[1]] == '18' and S8.names[S8.unrank(S8.by_le[S8.les[0]] - 1)[1]] == '12'


# ---------- literal ringing, independent of core.py ----------
def ring(row, places):
    row, i = list(row), 0
    while i < 8:
        if i + 1 in places:
            i += 1
        else:
            row[i], row[i + 1] = row[i + 1], row[i]
            i += 2
    return tuple(row)


def literal(place_strings):
    lead = [tuple(int(c) for c in s) for s in place_strings]
    rows, r = [], tuple(range(1, 9))
    for _ in range(7):
        for c in lead:
            rows.append(r)
            r = ring(r, c)
    return rows, r


def runs_in(row):
    return sum(row[j:j + 4] in {tuple(range(a, a + 4)) for a in range(1, 6)} | {tuple(range(a + 3, a - 1, -1)) for a in range(1, 6)}
               for j in (0, 4))


def test_300_unranked_methods_ring_true(S8):
    rng = random.Random(11)
    for _ in range(300):
        half, le = S8.unrank(rng.randrange(S8.total))
        ps = [S8.names[k] for k in half]
        lead = ps + ps[-2::-1] + [S8.names[le]]
        rows, end = literal(lead)
        assert end == tuple(range(1, 9))                                   # comes round after 7 leads
        assert len(set(rows)) == 224                                       # true plain course
        assert rows[32] != rows[0] and len({rows[32 * j] for j in range(7)}) == 7
        for j in range(224):                                               # no bell 3 blows in one place
            a, b, c = rows[j], rows[(j + 1) % 224], rows[(j + 2) % 224]
            assert not any(a[i] == b[i] == c[i] for i in range(8))
        assert [r.index(1) for r in rows[:16]] == [0, 1, 0, 1, 2, 3, 2, 3, 4, 5, 4, 5, 6, 7, 6, 7]
        f = S8.features(half, le)
        lm = lit_metrics(rows, 8)
        assert {m: S8.metric(half, le, m) for m in METRICS} == lm
        assert all(f[m] == lm[m] for m in ('runs', 'crus', 'turns'))
        assert f['runs'] == sum(runs_in(r) for r in rows)
        assert f['places'] == sum(len(p) for p in ps) and f['crosses'] == ps.count('')
        assert f['p78'] == sum('7' in p and '8' in p for p in ps[:15])
        assert f['rightplace'] == int(all(p == '' for p in ps[0::2]))
        assert S8.course(half, le) == [tuple(b - 1 for b in r) for r in rows] + [S8.I]


def plain_bob_heads():
    heads, r = set(), tuple(range(1, 9))
    for _ in range(7):
        for j in range(16):
            r = ring(r, () if j % 2 == 0 else ((1, 8) if j < 15 else (1, 2)))
        heads.add(r)
    return heads - {tuple(range(1, 9))}


def literal_status(ps, le):
    """Membership decided only by ringing: 'in', 'false' (only truth fails) or 'other'."""
    lead = ps + ps[-2::-1] + [le]
    rows, end = literal(lead)
    cyc = [set(c) for c in lead]
    if not (le in ('12', '18')
            and [r.index(1) for r in rows[:17]] == [0, 1, 0, 1, 2, 3, 2, 3, 4, 5, 4, 5, 6, 7, 6, 7, 7]
            and not any(cyc[i] & cyc[(i + 1) % 32] for i in range(32))
            and rows[32] in plain_bob_heads() and end == tuple(range(1, 9))):
        return 'other'
    return 'in' if len(set(rows)) == 224 else 'false'


def test_rank_accepts_exactly_the_literal_space(S8):
    """Mutate one change of random methods, keeping the treble's path, and compare."""
    rng = random.Random(5)
    seen = {'in': 0, 'false': 0, 'other': 0}
    for _ in range(3000):
        half, le = S8.unrank(rng.randrange(S8.total))
        ps = [S8.names[k] for k in half]
        j = rng.randrange(17)
        if j == 16:
            le = rng.choice([S8.index['12'], S8.index['18'], rng.randrange(len(S8.names))])
        else:
            r = tuple(range(1, 9))
            for p in ps[:j]:
                r = ring(r, tuple(int(c) for c in p))
            goal = ring(r, tuple(int(c) for c in ps[j])).index(1)
            options = [k for k, name in enumerate(S8.names) if ring(r, tuple(int(c) for c in name)).index(1) == goal]
            ps[j] = S8.names[rng.choice(options)]
        status = literal_status(ps, S8.names[le])
        seen[status] += 1
        assert (S8.rank(tuple(S8.index[p] for p in ps), le) is not None) == (status == 'in')
    assert seen['in'] >= 100 and seen['other'] >= 100 and seen['false'] >= 10, seen   # 'false': only truth fails
