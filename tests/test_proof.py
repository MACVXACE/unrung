"""PROOF.md checked by ringing, with code independent of src/unrung/core.py.

Rows are tuples of bells 1..8 by place. A relabelling d is a tuple with d[b-1] = new name of
bell b, so d applied to row r is tuple(d[b - 1] for b in r)."""
import random
from collections import Counter
from itertools import combinations

import pytest

N = 8
E = tuple(range(1, N + 1))
TREBLE = [1, 2, 1, 2, 3, 4, 3, 4, 5, 6, 5, 6, 7, 8, 7, 8, 8]          # treble's place in rows 0..16


def place_sets():
    out = []

    def walk(p, kept):
        if p > N:
            out.append(tuple(kept))
            return
        walk(p + 1, kept + [p])
        if p < N:
            walk(p + 2, kept)
    walk(1, [])
    return sorted(c for c in out if len(c) < N)


CHANGES = place_sets()


def ring(row, places):
    row, i = list(row), 0
    while i < N:
        if i + 1 in places:
            i += 1
        else:
            row[i], row[i + 1] = row[i + 1], row[i]
            i += 2
    return tuple(row)


def apply(d, r):
    return tuple(d[b - 1] for b in r)


def ratio(rj, ri):
    """The relabelling d with d(r_i) = r_j, i.e. r_j r_i^-1."""
    d = [0] * N
    for a, b in zip(ri, rj):
        d[a - 1] = b
    return tuple(d)


def closure(gens):
    G, frontier = {E}, [E]
    while frontier:
        x = frontier.pop()
        for g in gens:
            y = apply(g, x)
            if y not in G:
                G.add(y)
                frontier.append(y)
    return G


A = ring(E, (1, 2))          # lead-end changes 12 and 18 as relabellings of rounds
B_ = ring(E, (1, 8))
D = closure([A, B_])
PAIRS = [(4 * s + x, 4 * s + x + 2) for s in range(4) for x in (0, 1)]
NAME = lambda c: ''.join(map(str, c))


def random_regular(rng):
    """A random half-lead with the treble path (T), no three blows in a place (P) and a Plain Bob
    lead head (R); truth is not imposed."""
    while True:
        le = rng.choice([(1, 2), (1, 8)])
        r, prev, half, rows = E, le, [], [E]
        for k in range(16):
            c = [x for x in CHANGES if not set(x) & set(prev) and ring(r, x).index(1) + 1 == TREBLE[k + 1]]
            if not c:
                break
            x = rng.choice(c)
            half.append(x)
            prev = x
            r = ring(r, x)
            rows.append(r)
        else:
            g = ratio(rows[16], rows[15])
            if g in D and g != ring(E, le):
                return half, le


def ring_course(half, le):
    lead = half + half[-2::-1] + [le]
    rows, r = [], E
    for _ in range(N - 1):
        for c in lead:
            rows.append(r)
            r = ring(r, c)
    return rows, r, lead


def analyse(half, le):
    rows, end, lead = ring_course(half, le)
    r = rows[:16]
    g = ratio(rows[16], rows[15])
    l = ring(E, le)
    L = rows[32]
    q = [ratio(r[j], r[i]) for i, j in PAIRS]
    fails = [x in D for x in q]
    loose = [x in ({E, g, l, apply(g, l)} if k == 0 else {E, g}) for k, x in enumerate(q)]
    first = rows[:32]
    return {'rows': rows, 'end': end, 'r': r, 'g': g, 'l': l, 'L': L, 'fails': fails, 'loose': loose,
            'true': len(set(rows)) == 224, 'repeats': 224 - len(set(rows)),
            'smith': len(set(first)) == 32 and L not in first}


def test_group_is_dihedral_of_order_14():
    assert len(CHANGES) == 33 and len(D) == 14
    assert all(d[0] == 1 for d in D)                                     # fixes the treble
    inv = [d for d in D if d != E and apply(d, d) == E]
    assert len(inv) == 7                                                 # the 7 reflections
    rot = [d for d in D if d not in inv]
    assert all(apply(x, x) != E for x in rot if x != E)


def test_proof_counts_by_brute_force(results):
    """224 rows, 24,976 pairs, 3,024 with the treble in the same place, 120 half-lead pairs, 8 checks."""
    half = [(), (3, 8), (), (1, 4), (), (1, 2, 5, 8), (), (3, 6), (), (1, 4), (), (5, 8), (), (1, 6), (), (7, 8)]
    a = analyse(half, (1, 2))                                            # Cambridge, printed in 1868
    rows = a['rows']
    tp = [x.index(1) for x in rows]
    p = results['proof']
    assert a['true'] and a['end'] == E
    assert p['rows'] == len(rows) == 224 and p['distinct_rows_true_course'] == 224
    assert p['pairs_all'] == sum(1 for _ in combinations(range(224), 2)) == 24_976
    assert p['pairs_same_treble'] == sum(tp[i] == tp[j] for i, j in combinations(range(224), 2)) == 3_024
    assert p['half_lead_pairs'] == sum(1 for _ in combinations(range(16), 2)) == 120
    assert p['checks'] == sum(tp[i] == tp[j] for i, j in combinations(range(16), 2)) == 8
    assert [(i, j) for i, j in combinations(range(16), 2) if tp[i] == tp[j]] == PAIRS
    assert p['rows_per_place'] == Counter(tp)[0] == 28
    assert p['group_order'] == len(D) == 14 and p['changes'] == len(CHANGES) == 33
    assert p['half_lead_rows'] == 16


def test_theorems_on_random_regular_methods():
    """Lemmas 1-2, Theorem 1, Theorem 2, the 14-repeat remark and the proposition on Smith's
    rule, on random regular methods, true and false."""
    rng = random.Random(1973)
    seen = Counter()
    for _ in range(1500):
        half, le = random_regular(rng)
        a = analyse(half, le)
        rows, r, g, l, L = a['rows'], a['r'], a['g'], a['l'], a['L']
        # Lemma 1: the second half of the lead is g applied to the first; L = g l
        assert all(rows[31 - k] == apply(g, r[k]) for k in range(16)) and L == apply(g, l)
        # Lemma 2: g is a reflection, L a rotation of order 7, and together they generate D
        assert g in D and apply(g, g) == E and L != E
        x, k = L, 1
        while x != E:
            x, k = apply(L, x), k + 1
        assert k == 7 and closure([L, g]) == D
        # Theorem 1: the course is {d r_k : d in D, k < 16}, each pair once, and comes round
        assert a['end'] == E
        assert Counter(rows) == Counter(apply(d, x) for d in D for x in r)
        # Theorem 2 and its proof: only the eight pairs can clash
        assert a['true'] == (not any(a['fails']))
        assert not any(ratio(r[j], r[i]) in D for i, j in combinations(range(16), 2) if (i, j) not in PAIRS)
        # Remark: each failed check costs exactly 14 repeated rows
        assert a['repeats'] == 14 * sum(a['fails'])
        # Proposition (section 7): Smith's rule <=> the eight looser checks; ours implies Smith's
        assert a['smith'] == (not any(a['loose']))
        assert all(f or not lo for f, lo in zip(a['fails'], a['loose']))
        seen['true' if a['true'] else 'false'] += 1
        seen['loose_only'] += a['smith'] and not a['true']
        seen['multi'] += sum(a['fails']) > 1
    assert seen['true'] >= 100 and seen['false'] >= 100 and seen['loose_only'] >= 10 and seen['multi'] >= 10, seen


def parse_half(names):
    return [tuple(int(ch) for ch in s) for s in names]


@pytest.mark.parametrize('key', ['loose_only', 'false'])
def test_proof_examples(results, key):
    ex = results['proof']['examples'][key]
    half, le = parse_half(ex['half']), tuple(int(ch) for ch in ex['le'])
    a = analyse(half, le)
    assert [list(p) for p, f in zip(PAIRS, a['fails']) if f] == ex['clash_pairs'] and len(ex['clash_pairs']) == 1
    assert [list(p) for p, f in zip(PAIRS, a['loose']) if f] == ex['loose_clash_pairs']
    assert a['repeats'] == ex['repeats'] == 14 == len(ex['repeated'])
    for i, j in ex['repeated']:
        assert a['rows'][i] == a['rows'][j] and i < j
    assert not a['true']
    if key == 'loose_only':
        assert a['smith'] and ex['repeated_in_different_leads']
    else:
        assert not a['smith'] and ex['loose_clash_pairs']


def test_proof_examples_are_unnamed(results, named, S8):
    lib = {tuple(S8.parse(m[2])) for m in named['methods']}
    for ex in results['proof']['examples'].values():
        assert S8.parse(ex['notation']) not in lib
        assert tuple(S8.index[s] for s in ex['half']) == S8.parse(ex['notation'])[0]
