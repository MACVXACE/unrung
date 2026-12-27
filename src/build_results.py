"""Build data/results.json (aggregates), data/public/sky.json, data/public/challenge.json and
data/private/named.json (git-ignored: names, notations and dates of the named methods).

Deterministic apart from build time and the measured timings: fixed seeds, cached inputs
(checked against their SHA-256). Independent counts run in up to 3 worker processes."""
import datetime
import json
import math
import platform
import random
import sys
import time
import zlib
from collections import Counter, defaultdict
from multiprocessing import get_context
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from classics import derive as derive_classics                 # noqa: E402
from fetch import ZIP, fetch, page_text                         # noqa: E402
from unrung import brute, library                               # noqa: E402
from unrung.stats import (BOOT_B, HEADLINE_B, LEVEL, cluster_ci, cluster_cis, cluster_diff_ci, equal_weight,  # noqa: E402
                          hist, u_exact, u_scores)
from unrung.core import Bells, Space, count                     # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SEED = 20150430
SAMPLE_N = 300_000
WORKERS = 3
MAP_BINS = 4096
SKY_GRID = 64
LAYER_GRID = 32          # squares per side for the trade-off layer of the map (about 290 draws each)
BRIGHT_SHARE = 0.01
TWINS = 40
GRID_MIN = 1000
SMITH_PUBLISHED = 541_822_598
SMITH_URL = 'https://lists.ringingworld.co.uk/pipermail/ringing-theory/2015-April/025421.html'
BAILEY_URL = 'https://www.ringing.info/all-surprise-major/'
GLOSSARY_URL = 'https://jaharrison.me.uk/Ringing/Glossary/C.html'

METRICS = {
    'runs': {'label': '4-bell runs', 'short': 'runs',
             'definition': 'Rows of the 224-row plain course with four consecutive bells in order, up or down '
                           '(1234 to 5678 or 4321 to 8765), in positions 1-4 or 5-8; a row with both counts twice.',
             'source': None},
    'crus': {'label': 'Combination roll-ups', 'short': 'roll-ups',
             'definition': 'Rows of the 224-row plain course ending in any two of 4, 5 and 6 (either order) and then '
                           '78, such as 4678 or 6578. 144 of the 40,320 rows on eight bells are of this kind.',
             'source': GLOSSARY_URL},
    'turns': {'label': 'Turns in the blue line', 'short': 'turns',
              'definition': 'How often one working bell changes its motion (up, down or staying in place) between '
                            'consecutive blows over the whole plain course, taken as a cycle. It is the same for every '
                            'working bell. Fewer turns means a smoother line to learn.',
              'source': None},
}
# The roll-ups split in two, scored in the same way (reported under metrics.crus.parts).
PARTS = {
    'crus_5678': {'label': 'Rows ending 5678', 'short': 'rows ending 5678',
                  'definition': 'Roll-ups that end 5678, which are also 4-bell runs: 24 of the 144 rows.'},
    'crus_no5678': {'label': 'The other five roll-ups', 'short': 'other roll-ups',
                    'definition': 'Roll-ups ending 4578, 5478, 4678, 6478 or 6578: 120 of the 144 rows.'},
}
DP_METRICS = list(METRICS) + list(PARTS)
# Rows with names in ringing (0-based bells); rounds is in every course and is left out.
NAMED_ROWS = {'Queens': '13572468', 'Kings': '75312468', 'Tittums': '15263748',
              'Whittingtons': '12753468', 'Backrounds': '87654321'}

FEATURES = {
    'places': ('Places per half-lead', True,
               'Total number of places made in the 16 changes of the half-lead.'),
    'crosses': ('Cross changes per half-lead', True,
                'Number of the 16 changes of the half-lead in which every bell swaps (no places).'),
    'p78': ('78-place changes per half-lead', True,
            'Number of the first 15 changes of the half-lead (the half-lead change excluded) '
            'that make places in 7th and 8th.'),
    'rightplace': ('Right-place', True,
                   '1 if every odd-numbered change of the half-lead (1st, 3rd, ..., 15th) is a cross change, else 0.'),
}
# Matching levels: a cell is a function of (lead end, places, p78, u); right-place is u == 4.
MATCHES = [
    ('none', 'No matching', lambda le, pl, p78, u: ()),
    ('places', 'Same places per half-lead', lambda le, pl, p78, u: (pl,)),
    ('places_78_le', 'Same places, 78-place changes and lead-end change', lambda le, pl, p78, u: (pl, p78, le)),
    ('places_78_le_rp', 'Same places, 78-place changes, lead-end change and right-place',
     lambda le, pl, p78, u: (pl, p78, le, u == 4)),
]
MATCHED_METHOD = ('Each named method is compared with every method in its cell, using exact counts of how many '
                  'methods in the cell have each value (a dynamic programme over the whole space), '
                  'so the matched figures involve no random draws and cover every named method.')


def job(task):
    name, fn, args = task
    t = time.perf_counter()
    res = {'count': count, 'brute': brute.run, 'space': lambda n: {'total': Space(n).total},
           'cells': cells, 'joint': joint}[fn](*args)
    return name, res, time.perf_counter() - t


def cells(n, i, metric):
    S = Space(n)
    return S.cell_distribution(S.les[i], metric)


def joint(n, i):
    S = Space(n)
    return S.joint_runs_turns(S.les[i])


def scope_reason(S, m):
    """First reason an 8-bell treble-dodging method is outside the space, or None."""
    if m['little']:
        return 'little method (treble does not go to 8th place)'
    if m['length'] != 32:
        return 'treble dodges more than once in each position (lead longer than 32)'
    if m['hunts'] != 1:
        return 'more than one hunt bell'
    p = S.parse(m['notation'])
    if p is None:
        return 'not palindromic about the half-lead'
    half, le = p
    if le not in S.les:
        return 'lead-end change not 12 or 18'
    rows = S.course(half, le)
    if rows[len(S.lead(half, le))] not in S.Gset:
        return 'lead head not a Plain Bob lead head'
    lead = S.lead(half, le)
    if any(set(S.changes[a]) & set(S.changes[b]) for a, b in zip(lead, lead[1:] + lead[:1])):
        return 'a bell makes more than two blows in one place'
    if len(set(rows[:-1])) != len(rows) - 1:
        return 'plain course false (a row repeats)'
    return None


def seed(*tags):
    return [SEED] + [zlib.crc32(str(t).encode()) for t in tags]


def r4(x):
    return round(float(x), 4)


def direction(ci):
    return 'rose' if ci[0] > 0 else 'fell' if ci[1] < 0 else 'no clear change'


def median(values, counts):
    cum, half = 0, sum(counts) / 2
    for v, c in zip(values, counts):
        cum += c
        if cum >= half:
            return v


def quadrants(runs, turns, med_r, med_t):
    more, fewer = runs > med_r, turns < med_t
    return {'more_runs_fewer_turns': r4(np.mean(more & fewer)), 'more_runs_not_fewer_turns': r4(np.mean(more & ~fewer)),
            'not_more_runs_fewer_turns': r4(np.mean(~more & fewer)), 'neither': r4(np.mean(~more & ~fewer))}


def corr(a, b):
    return r4(np.corrcoef(a, b)[0, 1])


def proof_block(S, library_methods):
    """Counts behind PROOF.md, computed from rows, and two unnamed false examples found by a
    seeded search over random regular half-leads (treble path, no three blows, Plain Bob lead head)."""
    m = S.unrank(0)
    course = S.course(*m)[:-1]
    tp = [r.index(0) for r in course]
    half_tp = tp[:16]
    D, e = S.Gset, S.I
    out = {'rows': len(course), 'distinct_rows_true_course': len(set(course)), 'group_order': len(S.G),
           'half_lead_rows': len(half_tp), 'changes': len(S.changes),
           'pairs_all': sum(1 for i in range(len(course)) for j in range(i + 1, len(course))),
           'half_lead_pairs': sum(1 for i in range(16) for j in range(i + 1, 16)),
           'pairs_same_treble': sum(tp[i] == tp[j] for i in range(len(course)) for j in range(i + 1, len(course))),
           'rows_per_place': Counter(tp)[0],
           'checks': sum(half_tp[i] == half_tp[j] for i in range(16) for j in range(i + 1, 16))}
    pairs = [(4 * s + x, 4 * s + x + 2) for s in range(4) for x in (0, 1)]
    rng = random.Random(SEED)

    def regular():
        while True:
            le = rng.choice(S.les)
            r, prev, half, rows = e, le, [], [e]
            for k in range(S.H):
                c = [x for x in S.by[S.T[k], S.T[k + 1]] if S.ok[prev][x]]
                if not c:
                    break
                x = rng.choice(c)
                half.append(x)
                prev = x
                if k < S.H - 1:
                    r = S.ap(r, x)
                    rows.append(r)
            else:
                g = S.reflection(rows[-1], half[-1])
                if g in D and g != S.perm[le]:
                    return tuple(half), le, rows, g

    def describe(half, le, rows, g):
        l = S.perm[le]
        q = [tuple(rows[j][rows[i].index(b)] for b in range(S.n)) for i, j in pairs]   # r_j r_i^-1: d(r_i) = r_j
        clash = [x in D for x in q]
        gl = S.relabel(g, l)
        loose = [x in ({e, g, l, gl} if k == 0 else {e, g}) for k, x in enumerate(q)]
        c = S.course(half, le)[:-1]
        seen, rep = {}, []
        for i, r in enumerate(c):
            if r in seen:
                rep.append([seen[r], i])
            else:
                seen[r] = i
        lead = c[:32]
        return {'half': [S.names[k] for k in half], 'le': S.names[le], 'notation': S.notation(half, le),
                'clash_pairs': [list(p) for p, x in zip(pairs, clash) if x],
                'loose_clash_pairs': [list(p) for p, x in zip(pairs, loose) if x],
                'course_rows': len(c), 'repeats': len(c) - len(seen), 'repeated': rep,
                'repeated_in_different_leads': all(a // 32 != b // 32 for a, b in rep),
                'one_lead_true': len(set(lead)) == 32, 'next_lead_head_new': c[32] not in lead}

    found, tried = {}, 0
    while len(found) < 2:
        tried += 1
        half, le, rows, g = regular()
        if (half, le) in library_methods:
            continue
        d = describe(half, le, rows, g)
        if len(d['clash_pairs']) != 1:
            continue
        passes_loose = d['one_lead_true'] and d['next_lead_head_new']
        key = 'loose_only' if passes_loose else 'false'
        if key not in found and (passes_loose or d['loose_clash_pairs']):
            d['rule'] = ('first method in a seeded search over random regular half-leads that is not in the library and has '
                         'exactly one failed check, %s' % ('passing Smith\'s rule' if passes_loose else 'failing Smith\'s rule too'))
            found[key] = d
    out['examples'] = found
    out['examples_searched'] = tried
    return out


def main():
    t_all = time.perf_counter()
    prov = fetch()
    if not ZIP.exists():
        raise SystemExit('missing ' + str(ZIP))
    history_doc = json.loads((ROOT / 'data' / 'sources' / 'history.json').read_text())
    history = []
    for ev in history_doc['events']:
        if ev['quote'] not in page_text(ev['page']):
            raise SystemExit('history quote for %d not found in %s' % (ev['year'], ev['page']))
        url = json.loads((ROOT / 'data' / 'sources' / 'pages.json').read_text())['pages'][ev['page']]['url']
        history.append({'year': ev['year'], 'text': ev['text'], 'quote': ev['quote'], 'citation': ev['citation'],
                        'source': url})
    if 'a row ending with any two of 4,5,6 followed by 78' not in page_text('glossary_C.html'):
        raise SystemExit('combination roll-up definition not found in the cited glossary')

    B8, B6 = Bells(8), Bells(6)
    tasks = ([('cells8_%s_%d' % (m, i), 'cells', (8, i, m)) for m in DP_METRICS for i in range(len(B8.les))]
             + [('joint8_%d' % i, 'joint', (8, i)) for i in range(len(B8.les))]
             + [('smith8_%d' % i, 'count', (8, 'lead', g, True)) for i, g in enumerate(B8.reflections)]
             + [('none8', 'count', (8, None)), ('course8', 'count', (8, 'course')), ('brute6', 'brute', ()),
                ('none6', 'count', (6, None)), ('course6', 'count', (6, 'course')), ('space6', 'space', (6,))]
             + [('smith6_%d' % i, 'count', (6, 'lead', g, True)) for i, g in enumerate(B6.reflections)])
    pool = get_context('spawn').Pool(WORKERS)
    pending = pool.map_async(job, tasks, chunksize=1)

    # --- ranked space, library, uniform sample (main process, while counts run) ---
    t = time.perf_counter()
    S = Space(8)
    t_tables = time.perf_counter() - t
    coll_date, lib_total, td = library.load(ZIP)
    if coll_date != prov['collection_date']:
        raise SystemExit('collection date mismatch')

    reasons, named = Counter(), []
    agree = 0
    library_methods = set()
    for m in td:
        p = S.parse(m['notation'])
        if p:
            library_methods.add(p)
        why = scope_reason(S, m)
        p = p if m['length'] == 32 and not m['little'] else None
        k = S.rank(*p) if p else None
        if (why is None) != (k is not None):
            raise SystemExit('scope test and rank disagree for ' + m['title'])
        if why:
            reasons[why] += 1
            continue
        half, le = p
        lh = ''.join(str(b + 1) for b in S.lead_head(half, le))
        agree += lh == m['lead_head']
        f = S.features(half, le)
        for part in PARTS:
            f[part] = S.metric(half, le, part)
        named.append({'rank': k, 'title': m['title'], 'notation': m['notation'], 'half': half, 'le': le,
                      'first': m['first'], 'rw_refs': m['rw_refs'], 'f': f})
    named.sort(key=lambda x: x['rank'])
    ranks = [x['rank'] for x in named]
    if len(set(ranks)) != len(ranks):
        raise SystemExit('two library methods share a rank')
    rank_set = set(ranks)

    nr_rows = {tuple(int(c) - 1 for c in s) for s in NAMED_ROWS.values()}
    nr_cache = {}

    def named_rows(half):
        t = 0
        for r in S.half_rows(half):
            c = S.canon(r)
            v = nr_cache.get(c)
            if v is None:
                v = nr_cache[c] = sum(S.relabel(g, c) in nr_rows for g in S.G)
            t += v
        return t

    def entropy(half, le):
        n = len(half) + 1
        return -sum(v / n * math.log2(v / n) for v in Counter(list(half) + [le]).values())

    t = time.perf_counter()
    rng = random.Random(SEED)
    draw_ranks = [rng.randrange(S.total) for _ in range(SAMPLE_N)]
    sample = []
    for k in draw_ranks:
        h, le = S.unrank(k)
        f = S.features(h, le)
        f['entropy'] = entropy(h, le)
        f['named_rows'] = named_rows(h)
        sample.append(f)
    t_sample = time.perf_counter() - t
    for x in named:
        x['f']['entropy'] = entropy(x['half'], x['le'])
        x['f']['named_rows'] = named_rows(x['half'])
    keys = list(FEATURES) + list(METRICS) + ['entropy', 'named_rows']
    R = {f: np.array([s[f] for s in sample]) for f in keys}
    NM = {f: np.array([x['f'][f] for x in named]) for f in keys + list(PARTS)}

    classics, dropped_classics, hub = derive_classics(S)
    proof = proof_block(S, library_methods)

    results = pending.get()
    pool.close()
    pool.join()
    res = {name: r for name, r, _ in results}
    secs = {name: s for name, _, s in results}

    # --- space ---
    smith8 = sum(sum(res['smith8_%d' % i].values()) for i in range(len(B8.reflections)))
    if sum(res['course8'].values()) != S.total:
        raise SystemExit('forward and backward course-true counts differ')
    six_dp = {'regular': sum(res['none6'].values()),
              'smith_rule': sum(sum(res['smith6_%d' % i].values()) for i in range(len(B6.reflections))),
              'course_true': sum(res['course6'].values())}
    if res['space6']['total'] != six_dp['course_true']:
        raise SystemExit('6-bell ranked and forward counts differ')
    space = {
        'total': S.total,
        'by_lead_end': {S.names[le]: S.by_le[le] for le in S.les},
        'smith_rule_total': smith8,
        'smith_published': SMITH_PUBLISHED,
        'smith_match': smith8 == SMITH_PUBLISHED,
        'smith_source': SMITH_URL,
        'smith_note': 'Richard Smith listed the methods under the lead-true rule (a 13-day run, 18 GB of output); '
                      'this project counts them, it does not list them.',
        'smith_minus_course_true': smith8 - S.total,
        'regular_no_truth': sum(res['none8'].values()),
        'course_true_share_of_smith': round(S.total / smith8, 4),
        'smith_course_false_share': round(1 - S.total / smith8, 4),
        'six_bell': {'dp': six_dp, 'brute': {k: res['brute6'][k] for k in ('regular', 'smith_rule', 'course_true')},
                     'brute_lead_true': res['brute6']['lead_true']},
        'count_seconds': {
            'course_true_forward': round(secs['course8'], 1),
            'course_true_rank_tables': round(t_tables, 1),
            'smith_rule_single_process_sum': round(sum(secs['smith8_%d' % i] for i in range(len(B8.reflections))), 1),
            'regular_no_truth': round(secs['none8'], 1),
            'exact_metric_distributions': {m: round(sum(secs['cells8_%s_%d' % (m, i)] for i in range(len(S.les))), 1)
                                           for m in DP_METRICS},
            'note': 'Python, one process per count, measured on the build machine (%s, %s)'
                    % (platform.machine(), platform.system()),
        },
        'bailey_well_formed_surprise_major': {'n': 131_788, 'source': BAILEY_URL,
                                              'note': 'Roger Bailey, 2010; tighter rules than this space.'},
    }

    # --- named / funnel / batch ---
    date_of = [x['first']['date'] if x['first'] else None for x in named]
    batch_date, batch_n = Counter(d for d in date_of if d).most_common(1)[0]
    in_batch = np.array([d == batch_date for d in date_of])
    nb = ~in_batch
    bm = [x for x in named if x['first'] and x['first']['date'] == batch_date]

    def one(key, vals):
        c = Counter(vals)
        return {key: c.most_common(1)[0][0], key + '_distinct': len(c)}
    batch_private = {'date': batch_date, 'n': batch_n}
    for key in ('building', 'town', 'society', 'kind'):
        batch_private.update(one(key, [x['first'][key] for x in bm]))
    shared = set.intersection(*[{r for ref in x['rw_refs'] for r in ref.split()} for x in bm])
    batch_private['rw_ref'] = ', '.join(sorted(shared))
    batch = {k: v for k, v in batch_private.items() if k not in ('date', 'rw_ref')}   # no exact date in public files
    batch['year'] = int(batch_date[:4])
    td_class = Counter(m['cls'] for m in td)
    years = [int(d[:4]) for d in date_of if d]
    named_block = {
        'library_total': lib_total, 'td_major': len(td), 'td_major_by_class': dict(sorted(td_class.items())),
        'in_scope': len(named), 'one_in': round(S.total / len(named)), 'percent': round(100 * len(named) / S.total, 5),
        'excluded': [{'reason': r, 'n': n} for r, n in reasons.most_common()],
        'leadheads_checked': len(named), 'leadheads_agree': agree,
        'first_year': min(years), 'last_year': max(years), 'with_date': len(years),
        'without_date': len(named) - len(years), 'batch': batch,
    }

    date_lab = [d if d else 'nodate:%d' % i for i, d in enumerate(date_of)]
    soc_lab = [x['first']['society'] if x['first'] and x['first']['society'] else 'nosoc:%d' % i
               for i, x in enumerate(named)]
    lab = lambda mask: [l for l, b in zip(date_lab, mask) if b]

    # --- textbook sanity features (sampled, as V1) ---
    feats = {}
    for j, (f, (label, sanity, definition)) in enumerate(FEATURES.items()):
        rs = np.sort(R[f])
        u = u_scores(rs, NM[f])
        lo, hi = int(min(rs[0], NM[f].min())), int(max(rs[-1], NM[f].max()))
        bins = list(range(lo, hi + 1))
        feats[f] = {
            'label': label, 'definition': definition, 'sanity_check': sanity, 'bins': bins, 'sampled': True,
            'random': hist(R[f], bins), 'named': hist(NM[f], bins),
            'random_mean': r4(R[f].mean()), 'named_mean': r4(NM[f].mean()),
            'named_mean_without_batch': r4(NM[f][nb].mean()),
            'p': r4(u.mean()),
            'p_strict': r4(np.mean(np.searchsorted(rs, NM[f], 'left')) / len(rs)),
            'p_at_least': r4(np.mean(np.searchsorted(rs, NM[f], 'right')) / len(rs)),
            'ci_date': cluster_ci(u, date_lab, seed('feat', f, 'date')),
            'ci_society': cluster_ci(u, soc_lab, seed('feat', f, 'society')),
            'p_equal_society': r4(equal_weight(u, soc_lab)),
            'p_without_batch': r4(u[nb].mean()),
            'ci_date_without_batch': cluster_ci(u[nb], lab(nb), seed('feat', f, 'date_nb')),
        }

    # --- the three metrics: exact distributions, scores, matched scores ---
    named_u4 = [sum(not S.changes[x['half'][s]] and not S.changes[x['half'][s + 2]] for s in range(0, 16, 4))
                for x in named]
    if [uu == 4 for uu in named_u4] != [bool(x['f']['rightplace']) for x in named]:
        raise SystemExit('u == 4 is not the right-place flag')
    named_fine = [(x['le'], x['f']['places'], x['f']['p78'], uu) for x, uu in zip(named, named_u4)]
    fine, U, U_strict = {}, {}, {}
    metrics = {}
    for m in DP_METRICS:
        fm = {}
        for i, le in enumerate(S.les):
            for (pl, p78, u, v), w in res['cells8_%s_%d' % (m, i)].items():
                fm.setdefault((le, pl, p78, u), Counter())[v] += w
        if sum(sum(c.values()) for c in fm.values()) != S.total:
            raise SystemExit('cell counts for %s do not add up to the total' % m)
        fine[m] = fm
        whole = Counter()
        for c in fm.values():
            whole.update(c)
        values = sorted(whole)
        counts = [whole[v] for v in values]
        xs = NM[m]
        u = u_exact(values, counts, xs)
        U[m] = u
        matched, columns = [], []
        for key, label, cell_of in MATCHES:
            dist = defaultdict(Counter)
            for k, c in fm.items():
                dist[cell_of(*k)].update(c)
            mu = np.empty(len(named))
            uu = np.empty(len(named))
            table = {}
            for c in {cell_of(*k) for k in named_fine}:
                vals = sorted(dist[c])
                cnt = [dist[c][v] for v in vals]
                table[c] = (vals, cnt, sum(v * w for v, w in zip(vals, cnt)) / sum(cnt))
            for i, k in enumerate(named_fine):
                vals, cnt, mean = table[cell_of(*k)]
                uu[i] = u_exact(vals, cnt, [xs[i]])[0]
                mu[i] = mean
            matched.append({'key': key, 'label': label, 'n_cells': len(table), 'exact': True,
                            'score': r4(uu.mean()), 'ci99': None,
                            'score_without_batch': r4(uu[nb].mean()),
                            'ci99_without_batch': cluster_ci(uu[nb], lab(nb), seed(m, key, 'date_nb')),
                            'class_mean': r4(mu.mean()), 'class_mean_without_batch': r4(mu[nb].mean())})
            columns.append(uu)
            if key == MATCHES[-1][0]:
                U_strict[m] = uu
        for level, ci in zip(matched, cluster_cis(np.column_stack(columns), date_lab, seed(m, 'date'))):
            level['ci99'] = ci
        ci_all = matched[0]['ci99']                      # the unmatched score is the first level
        if m in PARTS:
            metrics['crus'].setdefault('parts', {})[m] = dict(PARTS[m], **{
                'exact': True, 'score': r4(u.mean()), 'ci99': ci_all,
                'score_without_batch': r4(u[nb].mean()),
                'ci99_without_batch': cluster_ci(u[nb], lab(nb), seed(m, 'date_nb')),
                'space_mean': r4(sum(v * c for v, c in zip(values, counts)) / S.total),
                'named_mean': r4(xs.mean()), 'named_mean_without_batch': r4(xs[nb].mean()),
                'matched': matched[-1]})
            continue
        sc = Counter(R[m].tolist())
        metrics[m] = dict(METRICS[m], **{
            'exact': True, 'values': values, 'space_counts': counts,
            'named': hist(xs, values), 'named_without_batch': hist(xs[nb], values),
            'space_mean': r4(sum(v * c for v, c in zip(values, counts)) / S.total),
            'named_mean': r4(xs.mean()), 'named_mean_without_batch': r4(xs[nb].mean()),
            'score': r4(u.mean()), 'ci99': ci_all,
            'score_without_batch': r4(u[nb].mean()),
            'ci99_without_batch': cluster_ci(u[nb], lab(nb), seed(m, 'date_nb')),
            'ci99_society': cluster_ci(u, soc_lab, seed(m, 'society')),
            'score_equal_society': r4(equal_weight(u, soc_lab)),
            'score_strict': r4(np.mean(u_exact(values, counts, xs - 0.5))),
            'score_at_least': r4(np.mean(u_exact(values, counts, xs + 0.5))),
            'sample': {'n': SAMPLE_N, 'seed': SEED, 'mean': r4(R[m].mean()), 'counts': [sc.get(v, 0) for v in values]},
            'matched': matched})

    # --- timeline and era change ---
    yrs = np.array([int(d[:4]) if d else -1 for d in date_of])
    first_year = named_block['first_year']
    edges = [(first_year, 1929)] + [(d, d + 9) for d in range(1930, max(years) // 10 * 10 + 1, 10)]
    bins = []
    masks = []
    for a, b in edges:
        mk = (yrs >= a) & (yrs <= b)
        masks.append(mk)
        bins.append({'label': '%d-%d' % (a, b) if a == first_year else '%ds' % a, 'from': a, 'to': b,
                     'pooled': a == first_year, 'n': int(mk.sum()), 'n_without_batch': int((mk & nb).sum())})
    if sum(b['n'] for b in bins) != len(years):
        raise SystemExit('timeline bins miss dated methods')
    series = {}
    for m in DP_METRICS:
        for suffix, uu in (('', U[m]), ('_matched', U_strict[m])):
            pts = []
            for (a, b), mk in zip(edges, masks):
                mb = mk & nb
                pts.append({'score': r4(uu[mk].mean()), 'ci99': cluster_ci(uu[mk], lab(mk), seed(m + suffix, a, 'date')),
                            'mean': r4(NM[m][mk].mean()),
                            'score_without_batch': r4(uu[mb].mean()),
                            'ci99_without_batch': cluster_ci(uu[mb], lab(mb), seed(m + suffix, a, 'date_nb')),
                            'mean_without_batch': r4(NM[m][mb].mean())})
            series[m + suffix] = pts
    timeline = {'bins': bins, 'series': series,
                'note': 'Methods are placed by the date of their earliest recorded performance; undated methods are left '
                        'out. "_matched" series compare each method only with possible methods of its design class '
                        '(places, 78-place changes, lead-end change, right-place).'}

    before, after = (yrs >= 0) & (yrs < 1970), yrs >= 1970
    era_change = {}
    for m in DP_METRICS:
        def side(mask, tag):
            return {'score': r4(U[m][mask].mean()), 'ci99': cluster_ci(U[m][mask], lab(mask), seed('era', m, tag)),
                    'n': int(mask.sum()), 'mean': r4(NM[m][mask].mean())}
        e = {'before1970': side(before, 'before'), 'from1970': side(after, 'after'),
             'from1970_without_batch': side(after & nb, 'after_nb')}
        for suffix, mk in (('', after), ('_without_batch', after & nb)):
            e['difference' + suffix] = r4(U[m][mk].mean() - U[m][before].mean())
            e['ci99_difference' + suffix] = cluster_diff_ci(U[m][before], lab(before), U[m][mk], lab(mk),
                                                            seed('era_diff', m, suffix))
            e['direction' + suffix] = direction(e['ci99_difference' + suffix])
        era_change[m] = e
    era_change['note'] = ('difference = score from 1970 minus score before 1970; direction is "rose" or "fell" only when '
                          'the whole 99% interval of the difference is above or below 0.')

    # --- trade-off ---
    med = {m: median(metrics[m]['values'], metrics[m]['space_counts']) for m in ('runs', 'turns')}

    def trade(runs, crus, turns):
        return {'n': int(len(runs)), 'corr_runs_turns': corr(runs, turns), 'corr_runs_crus': corr(runs, crus),
                'corr_crus_turns': corr(crus, turns), 'mean_runs': r4(runs.mean()), 'mean_turns': r4(turns.mean()),
                'quadrants': quadrants(runs, turns, med['runs'], med['turns'])}
    named_t = {}
    for key, mk in (('all', np.ones(len(named), bool)), ('without_batch', nb), ('from1970', after),
                    ('from1970_without_batch', after & nb), ('before1970', before)):
        named_t[key] = trade(NM['runs'][mk], NM['crus'][mk], NM['turns'][mk])
    jt = Counter()
    for i in range(len(S.les)):
        jt.update(res['joint8_%d' % i])
    if sum(jt.values()) != S.total:
        raise SystemExit('joint counts of runs and turns do not add up to the total')
    w = np.array(list(jt.values()), dtype=float)
    jr, ju = (np.array(v, dtype=float) for v in zip(*jt))
    mean = lambda v: float((v * w).sum() / S.total)
    cov = lambda a, b: mean((a - mean(a)) * (b - mean(b)))

    def share(more, fewer):
        return sum(c for (r, u), c in jt.items() if (r > med['runs']) == more and (u < med['turns']) == fewer)
    both = share(True, True)
    space_t = {'n': S.total, 'exact': True, 'corr_runs_turns': r4(cov(jr, ju) / math.sqrt(cov(jr, jr) * cov(ju, ju))),
               'mean_runs': r4(mean(jr)), 'mean_turns': r4(mean(ju)), 'more_runs_fewer_turns_count': both,
               'quadrants': {'more_runs_fewer_turns': r4(both / S.total),
                             'more_runs_not_fewer_turns': r4(share(True, False) / S.total),
                             'not_more_runs_fewer_turns': r4(share(False, True) / S.total),
                             'neither': r4(share(False, False) / S.total)}}
    # Grid for the chart: squares of 2 runs by 8 turns whose edges fall on the two medians.
    sq = lambda r, u: ((int(r) - med['runs'] - 1) // 2, (int(u) - med['turns']) // 8)
    grid_space, grid_named, grid_nb = Counter(), Counter(), Counter()
    for (r, u), c in jt.items():
        grid_space[sq(r, u)] += c
    for r, u, keep in zip(NM['runs'], NM['turns'], nb):
        grid_named[sq(r, u)] += 1
        grid_nb[sq(r, u)] += bool(keep)
    grid, hidden, hidden_nb = [], 0, 0
    for k in sorted(grid_space):
        rare = grid_space[k] < GRID_MIN                  # too few possible methods: a count could point at one of them
        hidden += rare * grid_named[k]
        hidden_nb += rare * grid_nb[k]
        grid.append([med['runs'] + 1 + 2 * k[0], med['turns'] + 8 * k[1], grid_space[k],
                     None if rare else grid_named[k], None if rare else grid_nb[k]])
    tradeoff = {'space': space_t,
                'sample': dict(trade(R['runs'], R['crus'], R['turns']), exact=False, seed=SEED,
                               note='A uniform draw of %d methods, kept as a check on the exact figures and for the '
                                    'correlations with roll-ups.' % SAMPLE_N),
                'named': named_t, 'median_runs': med['runs'], 'median_turns': med['turns'],
                'grid': {'columns': ['runs_from', 'turns_from', 'possible', 'named', 'named_without_batch'],
                         'runs_step': 2, 'turns_step': 8, 'cells': grid, 'min_possible': GRID_MIN,
                         'named_not_shown': hidden, 'named_not_shown_without_batch': hidden_nb},
                'quadrant_definition': 'more_runs: more runs than the median of all possible methods; fewer_turns: fewer '
                                       'turns than the median of all possible methods.'}

    # --- metrics tried and not used ---
    tried = {}
    for f, label, definition in (
            ('entropy', 'Place-notation entropy',
             'Shannon entropy (bits) of the 17 changes of the half-lead plus the lead-end change. Not used: it moves with '
             'the number of places and has no exact route through the counting.'),
            ('named_rows', 'Named rows in the plain course',
             'Rows of the plain course that are ' + ', '.join('%s (%s)' % kv for kv in NAMED_ROWS.items()) +
             '. Not used: too rare in a plain course.')):
        rs = np.sort(np.round(R[f], 9))
        u = u_scores(rs, np.round(NM[f], 9))
        tried[f] = {'label': label, 'definition': definition, 'sampled': True, 'n': SAMPLE_N, 'seed': SEED,
                    'score': r4(u.mean()), 'ci99': cluster_ci(u, date_lab, seed('tried', f)),
                    'score_without_batch': r4(u[nb].mean()),
                    'named_mean': r4(NM[f].mean()), 'sample_mean': r4(R[f].mean()),
                    'sample_share_zero': r4(np.mean(R[f] == 0)), 'named_share_zero': r4(np.mean(NM[f] == 0))}

    # --- cells, map ---
    fr = fine['runs']
    rp_exact = sum(sum(c.values()) for k, c in fr.items() if k[3] == 4) / S.total
    cells_block = {'total': sum(sum(c.values()) for c in fr.values()), 'fine_cells': len(fr),
                   'rightplace_share_exact': round(rp_exact, 6),
                   'rightplace_share_sample': round(float(R['rightplace'].mean()), 6),
                   'runs_mean_exact': metrics['runs']['space_mean'], 'runs_mean_sample': r4(R['runs'].mean())}
    occ = len({r * MAP_BINS // S.total for r in ranks})
    expected = 1 - (1 - 1 / MAP_BINS) ** len(ranks)
    map_block = {'bins': MAP_BINS, 'occupied': occ, 'occupied_fraction': round(occ / MAP_BINS, 4),
                 'uniform_expected_fraction': round(expected, 4),
                 'uniform_expected_occupied': round(expected * MAP_BINS, 1)}

    # --- sky ---
    vals, cnts = metrics['runs']['values'], metrics['runs']['space_counts']
    above, thr = 0, None
    for v, c in zip(reversed(vals), reversed(cnts)):
        if (above + c) / S.total > BRIGHT_SHARE:
            break
        above += c
        thr = v
    cell_counts = [0] * (SKY_GRID * SKY_GRID)
    for r in ranks:
        cell_counts[r * len(cell_counts) // S.total] += 1
    bright = sorted({(k, int(f['runs'])) for k, f in zip(draw_ranks, sample) if f['runs'] >= thr and k not in rank_set})
    # share of methods with more runs and fewer turns than the medians, estimated per square from the random draw
    lay_n, lay_k = [0] * (LAYER_GRID ** 2), [0] * (LAYER_GRID ** 2)
    for k, f in zip(draw_ranks, sample):
        c = k * len(lay_n) // S.total
        lay_n[c] += 1
        lay_k[c] += f['runs'] > tradeoff['median_runs'] and f['turns'] < tradeoff['median_turns']
    sky = {'grid': SKY_GRID, 'curve': 'hilbert', 'cell_of_rank': 'floor(rank * grid^2 / total)', 'total': S.total,
           'counts': cell_counts, 'named_total': len(named),
           'bright_runs_at_least': thr, 'bright_share_of_space_exact': round(above / S.total, 6),
           'bright_from_draws': SAMPLE_N, 'seed': SEED, 'bright': [list(b) for b in bright],
           'tradeoff': {'grid': LAYER_GRID, 'from_draws': SAMPLE_N, 'drawn': lay_n, 'both': lay_k}}

    # --- challenge: classics and their twins ---
    def pct(values, counts, x):
        return round(100 * float(u_exact(values, counts, [x])[0]), 2)
    challenge = {'book': hub['book'], 'url': hub['url'], 'in_print_by': 1868, 'classics': [],
                 'dropped': dropped_classics, 'twins_per_classic': TWINS,
                 'note': 'percentile: share of the whole space (or of the design class) below the classic, ties counted '
                         'half, times 100; exact. twins: unnamed methods drawn uniformly from the same design class.'}
    for c in classics:
        half, le = c['half'], c['le']
        f = S.features(half, le)
        u4 = sum(not S.changes[half[s]] and not S.changes[half[s + 2]] for s in range(0, 16, 4))
        rp = u4 == 4
        size = S.class_size(le, f['places'], f['p78'], rp)
        cls_pct = {}
        for m in METRICS:
            d = Counter()
            for (l2, pl, p78, uu), cn in fine[m].items():
                if (l2, pl, p78, uu == 4) == (le, f['places'], f['p78'], rp):
                    d.update(cn)
            vv = sorted(d)
            if sum(d.values()) != size:
                raise SystemExit('class size mismatch for ' + c['key'])
            cls_pct[m] = pct(vv, [d[v] for v in vv], f[m])
        rng_t = random.Random('%d-twins-%s' % (SEED, c['key']))
        twins = []
        while len(twins) < TWINS:
            k = S.rank(*S.sample_class(le, f['places'], f['p78'], rp, rng_t))
            if k not in rank_set and k != c['rank'] and k not in twins:
                twins.append(k)
        label = '%d places in the half-lead, %s 78-place change%s, lead-end change %s, %s' % (
            f['places'], f['p78'] or 'no', '' if f['p78'] == 1 else 's', S.names[le],
            'right-place' if rp else 'not right-place')
        challenge['classics'].append({
            'key': c['key'], 'name': c['name'], 'page': c['page'], 'rank': c['rank'], 'notation': c['notation'],
            'runs': f['runs'], 'crus': f['crus'], 'turns': f['turns'],
            'percentile': {m: pct(metrics[m]['values'], metrics[m]['space_counts'], f[m]) for m in METRICS},
            'class': {'size': size, 'label': label, 'places': f['places'], 'p78': f['p78'], 'le': S.names[le],
                      'rightplace': rp, 'percentile': cls_pct},
            'twins': twins})

    out = {
        'meta': {'built': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
                 'seed': SEED, 'sample_n': SAMPLE_N, 'bootstrap_b': BOOT_B, 'bootstrap_b_headline': HEADLINE_B, 'ci_level': LEVEL,
                 'source_url': prov['url'], 'retrieved_utc': prov['retrieved_utc'],
                 'collection_date': prov['collection_date'], 'sha256': prov['sha256'],
                 'attribution': 'Method names, notation and performance dates: Central Council of Church '
                                'Bell Ringers methods collection (methods.cccbr.org.uk).',
                 'sample_seconds': round(t_sample, 1), 'build_seconds': None},
        'space': space, 'named': named_block, 'metrics': metrics, 'metrics_tried': tried,
        'matched_method': MATCHED_METHOD, 'timeline': timeline, 'era_change': era_change, 'tradeoff': tradeoff,
        'history': history, 'proof': proof, 'features': feats, 'cells': cells_block, 'map': map_block,
    }
    out['meta']['build_seconds'] = round(time.perf_counter() - t_all, 1)

    def write(path, obj, **kw):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(obj, ensure_ascii=False, **kw) + '\n')
    write(ROOT / 'data' / 'results.json', out, indent=1)
    write(ROOT / 'data' / 'public' / 'sky.json', sky, separators=(',', ':'))
    write(ROOT / 'data' / 'public' / 'challenge.json', challenge, indent=1)
    write(ROOT / 'data' / 'private' / 'named.json',
          {'attribution': out['meta']['attribution'], 'collection_date': prov['collection_date'], 'batch': batch_private,
           'methods': [[x['rank'], x['title'], x['notation'], x['first']['date'] if x['first'] else None] for x in named]},
          separators=(',', ':'))
    print(json.dumps({'space': {k: v for k, v in space.items() if k != 'smith_note'},
                      'named': named_block, 'build_seconds': out['meta']['build_seconds']}, indent=1))


if __name__ == '__main__':
    main()
