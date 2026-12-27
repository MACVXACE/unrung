"""Data invariants: results.json, the public JSON files, the classics, the JS engine, README and PROOF."""
import json
import random
import re
import shutil
import subprocess
from collections import Counter
from html.parser import HTMLParser

import numpy as np
import pytest

import classics
from conftest import PINNED_SHA, ROOT, page_test
from fetch import PAGE_CACHE, page_text
from test_proof import analyse, random_regular
from unrung.stats import u_exact

M3 = ('runs', 'crus', 'turns')


def test_named_count_for_pinned_collection(named, results):
    if results['meta']['sha256'] != PINNED_SHA:
        pytest.skip('methods collection differs from the pinned one (sha256 %s...); named counts may change'
                    % results['meta']['sha256'][:12])
    nb = results['named']
    assert len(named['methods']) == nb['in_scope'] == 7941
    assert nb['batch']['year'] == 1983 and nb['batch']['n'] == 496


def test_every_named_method_round_trips(S8, named, results):
    ms = named['methods']
    assert len(ms) == results['named']['in_scope']
    assert [m[0] for m in ms] == sorted({m[0] for m in ms})                 # sorted, distinct ranks
    for rank, title, notation, date in ms:
        half, le = S8.parse(notation)
        assert S8.rank(half, le) == rank
        assert S8.unrank(rank) == (half, le)
        assert S8.notation(half, le) == notation
        assert date is None or re.fullmatch(r'\d{4}-\d\d-\d\d', date)


def test_funnel_batch_and_map(results, named):
    nb = results['named']
    assert nb['td_major'] - sum(e['n'] for e in nb['excluded']) == nb['in_scope']
    assert nb['leadheads_agree'] == nb['leadheads_checked'] == nb['in_scope']
    b, bp = nb['batch'], named['batch']
    assert 'date' not in b and b['year'] == int(bp['date'][:4])               # no exact date in public data
    assert b['n'] == bp['n'] == sum(m[3] == bp['date'] for m in named['methods'])
    assert all(b[k + '_distinct'] == 1 for k in ('building', 'town', 'society'))
    assert nb['one_in'] == round(results['space']['total'] / nb['in_scope'])
    total, bins = results['space']['total'], results['map']['bins']
    assert results['map']['occupied'] == len({m[0] * bins // total for m in named['methods']})
    assert abs(results['map']['uniform_expected_fraction'] - (1 - (1 - 1 / bins) ** nb['in_scope'])) < 1e-4
    sb = results['space']['six_bell']
    assert sb['dp'] == sb['brute']
    assert results['space']['smith_rule_total'] == results['space']['smith_published']
    assert results['space']['smith_minus_course_true'] == results['space']['smith_rule_total'] - total


def inside(ci, x):
    return 0 <= ci[0] <= x <= ci[1] <= 1


def test_metric_tables_are_consistent(results):
    total = results['space']['total']
    assert results['meta']['ci_level'] == 0.99 and results['meta']['bootstrap_b'] >= 5000
    for m in M3:
        x = results['metrics'][m]
        assert x['exact'] is True and sum(x['space_counts']) == total and x['values'] == sorted(x['values'])
        assert abs(sum(v * c for v, c in zip(x['values'], x['space_counts'])) / total - x['space_mean']) < 1e-4
        for side in ('named', 'named_without_batch'):
            assert abs(sum(x[side]) - 1) < 1e-4
        assert abs(sum(v * p for v, p in zip(x['values'], x['named'])) - x['named_mean']) < 1e-3
        assert x['score_strict'] <= x['score'] <= x['score_at_least']
        assert abs(x['score'] - (x['score_strict'] + x['score_at_least']) / 2) < 1e-3
        for s, ci in (('score', 'ci99'), ('score_without_batch', 'ci99_without_batch'), ('score', 'ci99_society')):
            assert inside(x[ci], x[s]), (m, ci)
        assert [l['key'] for l in x['matched']] == ['none', 'places', 'places_78_le', 'places_78_le_rp']
        assert x['matched'][0]['score'] == x['score'] and x['matched'][0]['n_cells'] == 1
        assert x['matched'][0]['ci99'] == x['ci99']
        for l in x['matched']:
            assert l['exact'] and inside(l['ci99'], l['score']) and inside(l['ci99_without_batch'], l['score_without_batch'])
    for x in results['metrics']['crus']['parts'].values():
        assert inside(x['ci99'], x['score']) and inside(x['ci99_without_batch'], x['score_without_batch'])
    for f in results['metrics_tried'].values():
        assert f['sampled'] is True and f['n'] == 300_000 and inside(f['ci99'], f['score'])


def test_sanity_feature_tables(results):
    for key, f in results['features'].items():
        for side in ('random', 'named'):
            assert abs(sum(f[side]) - 1) < 1e-4
            mean = sum(b * p for b, p in zip(f['bins'], f[side]))
            assert abs(mean - f[side + '_mean']) < 1e-3, (key, side)
        for ci in ('ci_date', 'ci_society'):
            assert inside(f[ci], f['p'])
        assert f['p_strict'] <= f['p'] <= f['p_at_least']
    assert results['cells']['total'] == results['space']['total']
    assert abs(results['space']['smith_course_false_share'] + results['space']['course_true_share_of_smith'] - 1) < 1e-4


def test_timeline_and_era_shape(results):
    t, nb = results['timeline'], results['named']
    bins = t['bins']
    assert bins[0]['from'] == nb['first_year'] and bins[0]['to'] == 1929 and bins[0]['pooled']
    assert all(b['to'] + 1 == c['from'] and c['to'] - c['from'] == 9 and not c['pooled'] for b, c in zip(bins, bins[1:]))
    assert bins[-1]['from'] <= nb['last_year'] <= bins[-1]['to']
    assert sum(b['n'] for b in bins) == nb['with_date']
    assert sum(b['n'] - b['n_without_batch'] for b in bins) == nb['batch']['n']
    for key, pts in t['series'].items():
        assert len(pts) == len(bins)
        for p in pts:
            assert inside(p['ci99'], p['score']) and inside(p['ci99_without_batch'], p['score_without_batch'])
    for m in M3:
        e = results['era_change'][m]
        assert e['before1970']['n'] + e['from1970']['n'] == nb['with_date']
        assert e['from1970']['n'] - e['from1970_without_batch']['n'] == nb['batch']['n']
        for suffix in ('', '_without_batch'):
            lo, hi = e['ci99_difference' + suffix]
            assert lo <= e['difference' + suffix] <= hi
            assert e['direction' + suffix] == ('rose' if lo > 0 else 'fell' if hi < 0 else 'no clear change')


def test_scores_timeline_era_and_tradeoff_recomputed(S8, named, results):
    """Every named-method figure recomputed from the private list and the exact distributions."""
    ms = named['methods']
    parts = results['metrics']['crus']['parts']
    vals = {m: [] for m in M3 + tuple(parts)}
    for rank, title, notation, date in ms:
        h, le = S8.parse(notation)
        f = S8.features(h, le)
        for m in M3:
            vals[m].append(f[m])
        for m in parts:
            vals[m].append(S8.metric(h, le, m))
    V = {m: np.array(v) for m, v in vals.items()}
    bd = named['batch']['date']
    nb = np.array([m[3] != bd for m in ms])
    yrs = np.array([int(m[3][:4]) if m[3] else -1 for m in ms])
    U = {}
    for m in M3:
        x = results['metrics'][m]
        U[m] = u_exact(x['values'], x['space_counts'], V[m])
        assert round(float(U[m].mean()), 4) == x['score'] and round(float(U[m][nb].mean()), 4) == x['score_without_batch']
        assert round(float(V[m].mean()), 4) == x['named_mean']
        for i, b in enumerate(results['timeline']['bins']):
            mk = (yrs >= b['from']) & (yrs <= b['to'])
            p = results['timeline']['series'][m][i]
            assert (int(mk.sum()), int((mk & nb).sum())) == (b['n'], b['n_without_batch'])
            assert round(float(U[m][mk].mean()), 4) == p['score'] and round(float(V[m][mk].mean()), 4) == p['mean']
            assert round(float(U[m][mk & nb].mean()), 4) == p['score_without_batch']
        e = results['era_change'][m]
        before, after = (yrs >= 0) & (yrs < 1970), yrs >= 1970
        assert round(float(U[m][before].mean()), 4) == e['before1970']['score']
        assert round(float(U[m][after].mean()), 4) == e['from1970']['score']
        assert round(float(U[m][after & nb].mean()), 4) == e['from1970_without_batch']['score']
        assert abs(e['difference'] - (e['from1970']['score'] - e['before1970']['score'])) < 2e-4
    for m, x in parts.items():                          # scores of the parts are recomputed in test_space.py
        assert round(float(V[m].mean()), 4) == x['named_mean']
    t = results['tradeoff']
    q = t['named']['all']['quadrants']
    more, fewer = V['runs'] > t['median_runs'], V['turns'] < t['median_turns']
    assert round(float(np.mean(more & fewer)), 4) == q['more_runs_fewer_turns']
    assert round(float(np.corrcoef(V['runs'], V['turns'])[0, 1]), 4) == t['named']['all']['corr_runs_turns']
    for m in ('runs', 'turns'):                                         # medians from the exact counts
        x = results['metrics'][m]
        cum = np.cumsum(x['space_counts'])
        assert x['values'][int(np.searchsorted(cum, cum[-1] / 2))] == t['median_' + m]


def test_hubbard_rows_as_read_match_the_ocr():
    doc = json.loads(classics.SOURCE.read_text())
    ocr = PAGE_CACHE / 'elementsofcampan00hubbiala_djvu.txt'
    if not ocr.exists():
        pytest.skip('cached OCR text not present in data/private/sources (git-ignored)')
    import hashlib
    assert hashlib.sha256(ocr.read_bytes()).hexdigest() == doc['ocr_sha256']
    lines = ocr.read_text(errors='ignore').split('\n')
    for m in doc['methods']:
        rl, a, b = m['ocr_lines']
        col = {'oxford_tb': 0, 'kent_tb': 1, 'imperial': 2, 'cambridge_s': 0, 'superlative_s': 1, 'london_s': 0}[m['key']]
        assert m['rows_as_read'] == [lines[rl - 1].split()[col]] + [x.strip() for x in lines[a - 1:b] if x.strip()]


def lcs(a, b):
    """Length of the longest common subsequence."""
    prev = [0] * (len(b) + 1)
    for x in a:
        cur = [0]
        for j, y in enumerate(b):
            cur.append(prev[j] + 1 if x == y else max(prev[j + 1], cur[j]))
        prev = cur
    return prev[-1]


def test_classics_derive_from_printed_rows(S8, challenge):
    doc = json.loads(classics.SOURCE.read_text())
    for m in doc['methods']:
        rows = m['rows']
        assert len(rows) == 33 and rows[0] == '12345678' and all(sorted(r) == list('12345678') for r in rows)
        fixed = {c['row'] for c in m['corrections']}
        assert fixed == {i for i, (a, r) in enumerate(zip(m['rows_as_read'], rows)) if a != r}
        for c in m['corrections']:                                  # small corrections: most digits kept, in order
            assert lcs(c['as_read'], c['corrected']) >= 5, c
    kept, dropped, _ = classics.derive(S8)
    assert [k['key'] for k in kept] == ['oxford_tb', 'kent_tb', 'cambridge_s', 'superlative_s', 'london_s']
    assert dropped == [{'key': 'imperial', 'name': 'Imperial',
                        'reason': 'not in the counted space (lead-end change 12, lead head 15763284, '
                                  'not a Plain Bob lead head)'}]
    by_key = {m['key']: m for m in doc['methods']}
    for k in kept:                                                  # ringing the derived lead gives the printed rows
        lead = S8.lead(k['half'], k['le'])
        r, rung = S8.I, [S8.I]
        for c in lead:
            r = S8.ap(r, c)
            rung.append(r)
        assert [''.join(str(b + 1) for b in x) for x in rung] == by_key[k['key']]['rows']
    got = [{x: c[x] for x in ('key', 'name', 'page', 'rank', 'notation')} for c in challenge['classics']]
    assert got == [{x: k[x] for x in ('key', 'name', 'page', 'rank', 'notation')} for k in kept]
    assert challenge['dropped'] == dropped and challenge['in_print_by'] == 1868


def test_classics_are_in_the_library(S8, named):
    lib = {tuple(S8.parse(n)): t for r, t, n, d in named['methods']}
    for k in classics.derive(S8)[0]:
        assert lib.get((k['half'], k['le'])) == k['name'] + ' Major'


def test_challenge_twins_and_percentiles(S8, challenge, results):
    for c in challenge['classics']:
        half, le = S8.unrank(c['rank'])
        f = S8.features(half, le)
        cl = c['class']
        rp = all(not S8.changes[half[s]] and not S8.changes[half[s + 2]] for s in range(0, 16, 4))
        assert (cl['places'], cl['p78'], cl['le'], cl['rightplace']) == (f['places'], f['p78'], S8.names[le], rp)
        assert cl['size'] == S8.class_size(le, f['places'], f['p78'], rp)
        assert (c['runs'], c['crus'], c['turns']) == (f['runs'], f['crus'], f['turns'])
        for m in M3:
            x = results['metrics'][m]
            assert c['percentile'][m] == round(100 * float(u_exact(x['values'], x['space_counts'], [f[m]])[0]), 2)
        tw = c['twins']
        assert len(tw) == len(set(tw)) == challenge['twins_per_classic'] == 40 and c['rank'] not in tw
        for k in tw:
            h2, le2 = S8.unrank(k)
            g = S8.features(h2, le2)
            rp2 = all(not S8.changes[h2[s]] and not S8.changes[h2[s + 2]] for s in range(0, 16, 4))
            assert (le2, g['places'], g['p78'], rp2) == (le, f['places'], f['p78'], rp)


def test_twins_and_bright_stars_are_unnamed(named, challenge, sky):
    ranks = {m[0] for m in named['methods']}
    assert not ranks & {k for c in challenge['classics'] for k in c['twins']}
    assert not ranks & {b[0] for b in sky['bright']}
    counts = [0] * (sky['grid'] ** 2)
    for r in ranks:
        counts[r * len(counts) // sky['total']] += 1
    assert counts == sky['counts']


def test_sky(S8, sky, results):
    assert sky['grid'] == 64 and len(sky['counts']) == 4096 and sum(sky['counts']) == results['named']['in_scope']
    x = results['metrics']['runs']
    at_least = lambda t: sum(c for v, c in zip(x['values'], x['space_counts']) if v >= t) / sky['total']
    thr = sky['bright_runs_at_least']
    assert at_least(thr) <= 0.01 < at_least(thr - 1)
    assert round(at_least(thr), 6) == sky['bright_share_of_space_exact']
    rng = random.Random(sky['seed'])
    draws = {rng.randrange(sky['total']) for _ in range(sky['bright_from_draws'])}
    assert all(b[0] in draws for b in sky['bright'])
    assert [b[0] for b in sky['bright']] == sorted({b[0] for b in sky['bright']})
    t, q = sky['tradeoff'], results['tradeoff']['sample']['quadrants']
    assert t['from_draws'] == results['meta']['sample_n'] == sum(t['drawn']) and len(t['drawn']) == len(t['both']) == t['grid'] ** 2
    assert min(t['drawn']) > 200 and all(0 <= k <= n for k, n in zip(t['both'], t['drawn']))
    assert round(sum(t['both']) / t['from_draws'], 4) == q['more_runs_fewer_turns']
    for k, runs in sky['bright']:
        assert S8.features(*S8.unrank(k))['runs'] == runs >= thr


def test_history_quotes_are_in_the_cached_sources(results):
    ev = json.loads((ROOT / 'data' / 'sources' / 'history.json').read_text())['events']
    assert [h['year'] for h in results['history']] == [e['year'] for e in ev] == [1952, 1973, 1988, 2015]
    missing = [e['page'] for e in ev if not (PAGE_CACHE / e['page']).exists()]
    if missing:
        pytest.skip('cached source pages not present (git-ignored): %s' % missing)
    for e in ev:
        assert e['quote'] in page_text(e['page'])


NODE = r"""
const U = require(process.argv[1]);
const q = JSON.parse(process.argv[2]);
const out = {init: U.init(), items: [], checks: []};
for (const r of q.ranks) {
  const m = U.unrank(r);
  const p = U.parse(U.notation(m));
  out.items.push({r, half: m.half, le: m.le, back: U.rank(m.half, m.le), f: U.features(m), notation: U.notation(m),
                  parsed: p && p.half.join('|') === m.half.join('|') && p.le === m.le,
                  course: U.course(m), pairs: U.pairs(m)});
}
for (const m of q.methods) {
  const c = U.checks(m);
  c.course = U.courseOf(m.half, m.le);
  out.checks.push(c);
}
let ok = true;
for (const size of [64, 4096]) for (let i = 0; i < 2000; i++) {
  const d = Math.floor(Math.random() * size * size), xy = U.hilbert(size, d);
  if (U.hilbertInv(size, xy[0], xy[1]) !== d) ok = false;
}
out.hilbert = ok;
console.log(JSON.stringify(out));
"""


@pytest.mark.skipif(shutil.which('node') is None, reason='node not installed')
def test_js_engine_agrees_with_python(S8, results):
    rng = random.Random(3)
    ranks = [0, S8.total - 1] + [rng.randrange(S8.total) for _ in range(198)]
    regular = [random_regular(rng) for _ in range(300)]
    methods = [{'half': [''.join(map(str, c)) for c in h], 'le': ''.join(map(str, le))} for h, le in regular]
    q = json.dumps({'ranks': ranks, 'methods': methods})
    out = json.loads(subprocess.run(['node', '-e', NODE, str(ROOT / 'site' / 'engine.js'), q],
                                    capture_output=True, text=True, check=True).stdout)
    assert out['init']['total'] == S8.total == results['space']['total']
    assert out['hilbert']
    for it in out['items']:
        half, le = S8.unrank(it['r'])
        assert it['half'] == [S8.names[k] for k in half] and it['le'] == S8.names[le]
        assert it['back'] == it['r'] and it['parsed']
        assert it['f'] == S8.features(half, le)
        assert it['notation'] == S8.notation(half, le)
        assert it['course'] == [[b + 1 for b in row] for row in S8.course(half, le)]
        rows = S8.half_rows(half)
        assert [(p['i'], p['j'], p['place']) for p in it['pairs']] == \
            [(s + d, s + d + 2, S8.T[s + d] + 1) for s in range(0, 16, 4) for d in (0, 1)]
        for p in it['pairs']:
            assert p['a'] == [b + 1 for b in S8.canon(rows[p['i']])] and p['b'] == [b + 1 for b in S8.canon(rows[p['j']])]
            assert p['same'] is False
    kinds = Counter()
    for (h, le), c in zip(regular, out['checks']):
        a = analyse(h, le)
        assert [p['clash'] for p in c['pairs']] == a['fails'] == [p['same'] for p in c['pairs']]
        assert [p['loose_clash'] for p in c['pairs']] == a['loose']
        assert (c['true_course'], c['true_loose'], c['repeats'], c['regular'], c['rows']) == \
            (a['true'], a['smith'], a['repeats'], True, 224)
        assert [tuple(r) for r in c['course']] == a['rows'] + [a['end']]
        kinds[a['true'], a['smith']] += 1
    assert kinds[True, True] and kinds[False, True] and kinds[False, False], kinds


# ---------- every number shown must resolve to results.json ----------
def resolve(data, path):
    for part in path.split('.'):
        if isinstance(data, list):
            data = data[int(part)]
        else:
            data = data[part]
    return data


class StatParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths, self.text, self.skip = [], [], 0

    def handle_starttag(self, tag, attrs):
        self.skip += tag in ('script', 'style')
        for k, v in attrs:
            if k == 'data-stat':
                self.paths.append(v)

    def handle_endtag(self, tag):
        self.skip -= tag in ('script', 'style')

    def handle_data(self, d):
        if not self.skip:
            self.text.append(d)


@page_test
def test_page_data_stats_resolve(results):
    page = ROOT / 'docs' / 'index.html'
    assert page.exists(), 'docs/index.html not built (run scripts/build_site.py)'
    p = StatParser()
    p.feed(page.read_text())
    assert p.paths, 'the page has no data-stat attributes'
    for path in p.paths:
        v = resolve(results, path)
        assert isinstance(v, (int, float, str, list)) and not isinstance(v, bool), path
    typed = re.findall(r'\d{1,3}(?:,\d{3})+|\d{5,}', ' '.join(p.text))
    assert not typed, 'numbers typed into the page text: %s' % typed


def flat_numbers(x, out):
    if isinstance(x, dict):
        for v in x.values():
            flat_numbers(v, out)
    elif isinstance(x, list):
        for v in x:
            flat_numbers(v, out)
    elif isinstance(x, bool):
        pass
    elif isinstance(x, (int, float)):
        out.add(x)
    elif isinstance(x, str):
        out.update(int(t) for t in re.findall(r'\d+', x))
    return out


def number_matches(token, values):
    x = float(token.replace(',', ''))
    dec = len(token.split('.')[1]) if '.' in token else 0
    return any(abs(v - x) < 1e-9 or round(v, dec) == x or round(100 * v, dec) == x for v in values)


@pytest.mark.parametrize('name', ['README.md', 'PROOF.md'])
def test_doc_numbers_resolve(results, challenge, name):
    text = (ROOT / name).read_text().replace('{,}', ',')                # LaTeX thousands separator
    text = re.sub(r'```.*?```', ' ', text, flags=re.S)
    text = re.sub(r'`[^`]*`|https?://\S+|\]\([^)]*\)', ' ', text)
    values = flat_numbers(challenge['in_print_by'], flat_numbers(results, set()))
    tokens = re.findall(r'(?<![\w.])\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.])\d{3,}(?:\.\d+)?|(?<![\w.])\d+\.\d+', text)
    missing = [t for t in tokens if not number_matches(t, values)]
    assert not missing, '%s numbers not in results.json: %s' % (name, missing)


def t_corr(results):
    """Runs and roll-ups correlate no more among recent named methods than among possible ones."""
    t = results['tradeoff']
    return t['named']['from1970']['corr_runs_crus'] < t['sample']['corr_runs_crus']


def test_statements_in_the_text_follow_from_the_data(results):
    """The plain-English claims made in README.md and on the page, as inequalities."""
    M, series, era = results['metrics'], results['timeline']['series'], results['era_change']
    parts = M['crus']['parts']
    assert parts['crus_5678']['ci99'][0] > 0.5 > parts['crus_no5678']['ci99'][1]
    assert all(p['score_without_batch'] < 0.5 for p in series['crus_no5678'])
    assert all(p['score_without_batch'] > 0.5 for p in series['crus_5678'])
    assert parts['crus_no5678']['matched']['ci99'][0] > 0.5                # the reversal among methods of the same design
    assert t_corr(results)
    lo, hi = M['turns']['matched'][-1]['ci99']
    assert lo < 0.5 < hi                                                 # little is left once design is matched ...
    assert 0.46 < M['turns']['matched'][-1]['ci99_without_batch'][0] < M['turns']['matched'][-1]['ci99_without_batch'][1] < 0.5   # ... but not nothing
    assert M['turns']['ci99'][1] < 0.5
    t = results['tradeoff']
    assert t['space']['corr_runs_turns'] > 0
    assert round(100 * t['space']['quadrants']['more_runs_fewer_turns']) == 13
    assert round(100 * t['named']['all']['quadrants']['more_runs_fewer_turns']) == 66
    for m in ('runs', 'crus', 'turns'):
        assert era[m]['direction'] == era[m]['direction_without_batch'] == 'rose'
    first = series['runs'][0]
    assert results['timeline']['bins'][0]['n'] == 43
    bins = [b['label'] for b in results['timeline']['bins']]
    lo, hi = first['ci99']
    assert lo <= series['runs'][bins.index('2000s')]['score'] <= hi      # oldest group is level with the 2000s
    g = t['grid']
    assert sum(c[2] for c in g['cells']) == results['space']['total']
    assert sum(c[3] or 0 for c in g['cells']) + g['named_not_shown'] == results['named']['in_scope']
    assert all((c[3] is None) == (c[2] < g['min_possible']) for c in g['cells'])          # nothing points at one method
    box = [c for c in g['cells'] if c[0] > t['median_runs'] and c[1] < t['median_turns']]
    assert sum(c[2] for c in box) == t['space']['more_runs_fewer_turns_count'] == 63_645_656
    edge = max(c[1] for c in g['cells'])
    col = [sum(c[k] or 0 for c in g['cells'] if c[1] == edge) for k in (3, 4)]
    assert col[0] - col[1] >= 0.9 * results['named']['batch']['n']                          # the 1983 peal is that column
    s, e = t['sample'], t['space']                                                         # exact against the draw
    for q, p in e['quadrants'].items():
        assert abs(s['quadrants'][q] - p) < 4 * (p * (1 - p) / s['n']) ** 0.5 + 1e-4
    assert abs(s['corr_runs_turns'] - e['corr_runs_turns']) < 0.01
