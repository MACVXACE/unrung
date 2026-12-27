"""scripts/build_site.py: modes, manifest, and the public-safe guarantee (no names' data in docs/
or in any file git would track, apart from the 1868 classics)."""
import importlib.util
import json
import re
import shutil
import subprocess

import pytest

from conftest import ROOT, page_test

spec = importlib.util.spec_from_file_location('build_site', ROOT / 'scripts' / 'build_site.py')
build_site = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build_site)

PAGE_SOURCE = {'index.html', 'style.css', 'app.js', 'audio.js', 'charts.js', 'sky.js', 'challenge.js', 'proof.js',
               'engine.js', 'worker.js'}


def test_strip_mode():
    html = ('<p>a</p><div data-mode="full"><div>x</div><span>y</span></div><p data-mode="public-safe">b</p>'
            '<img data-mode="full" src="z"><section data-mode=\'full\'><section>q</section></section><p>c</p>')
    assert build_site.strip_mode(html, 'full') == '<p>a</p><p data-mode="public-safe">b</p><p>c</p>'
    assert 'data-mode="public-safe"' not in build_site.strip_mode(html, 'public-safe')
    with pytest.raises(SystemExit):
        build_site.strip_mode('<div data-mode="full"><div></div>', 'full')


def test_build_modes_and_manifest(tmp_path, named):
    ps, full = tmp_path / 'ps', tmp_path / 'full'
    ps.mkdir()
    (ps / 'keep.txt').write_text('not ours')
    build_site.build('public-safe', ps)
    assert json.loads((ps / 'data' / 'site.json').read_text()) == {'mode': 'public-safe'}
    assert not (ps / 'data' / 'named.json').exists()
    for f in ('results.json', 'sky.json', 'challenge.json'):
        assert (ps / 'data' / f).read_bytes() == (ROOT / 'data' / ('results.json' if f == 'results.json' else 'public/' + f)).read_bytes()
    html = (ps / 'index.html').read_text()
    assert 'data-mode="full"' not in html
    build_site.build('full', full)
    assert json.loads((full / 'data' / 'site.json').read_text()) == {'mode': 'full'}
    assert len(json.loads((full / 'data' / 'named.json').read_text())['methods']) == len(named['methods']) == 7941
    assert 'data-mode="public-safe"' not in (full / 'index.html').read_text()
    # a rebuild removes only what the previous build wrote
    man = json.loads((ps / build_site.MANIFEST).read_text())
    man['files'].append('stale.js')
    (ps / 'stale.js').write_text('old')
    (ps / build_site.MANIFEST).write_text(json.dumps(man))
    build_site.build('public-safe', ps)
    assert not (ps / 'stale.js').exists() and (ps / 'keep.txt').read_text() == 'not ours'


def test_full_mode_refuses_docs():
    with pytest.raises(SystemExit):
        build_site.build('full', ROOT / 'docs')


def test_docs_is_the_current_public_safe_build(tmp_path):
    docs = ROOT / 'docs'
    assert json.loads((docs / 'data' / 'site.json').read_text()) == {'mode': 'public-safe'}
    assert not (docs / 'data' / 'named.json').exists()
    out, files = build_site.build('public-safe', tmp_path / 'fresh')
    listed = json.loads((docs / build_site.MANIFEST).read_text())['files']
    assert sorted(files) == listed
    for rel, body in files.items():
        assert (docs / rel).read_bytes() == body, rel
    assert {p.relative_to(docs).as_posix() for p in docs.rglob('*') if p.is_file()} == set(listed) | {build_site.MANIFEST}


def test_page_weight():
    total = sum(p.stat().st_size for p in (ROOT / 'docs').rglob('*') if p.is_file())
    assert total < 400_000, total


@pytest.fixture(scope='module')
def forbidden(S8, named, challenge):
    """Titles, notations (as in the library and as normalised), ranks, 1-based numbers and first
    dates of the named methods, except the classics, which come from an 1868 book."""
    classic = {c['rank'] for c in challenge['classics']}
    out = {'titles': set(), 'notations': set(), 'ranks': set(), 'numbers': set(), 'dates': set()}
    for rank, title, notation, date in named['methods']:
        if rank in classic:
            continue
        out['titles'].add(title)
        out['notations'].update({notation, S8.notation(*S8.parse(notation))})
        out['ranks'].add(rank)
        out['numbers'].update({rank, rank + 1})
        if date:
            out['dates'].add(date)
    return out


def leaks(path, F):
    """Named-method data found in one file. Ranks below 10,000 are not searched: such numbers occur
    everywhere as ordinary numbers. JSON files store 0-based ranks; other files may show rank + 1."""
    t = path.read_text(errors='ignore')
    nums = {int(x.replace(',', '')) for x in re.findall(r'(?<![\d,.])\d{1,3}(?:,\d{3})+(?![\d,])|\d{5,}', t)}
    found = [x for x in F['titles'] if x in t] + [x for x in F['notations'] if x in t]
    found += sorted(nums & (F['ranks'] if path.suffix == '.json' else F['numbers']))
    found += sorted(set(re.findall(r'\d{4}-\d\d-\d\d', t)) & F['dates'])
    return found


def tracked():
    out = subprocess.run(['git', 'ls-files', '-co', '--exclude-standard'], cwd=ROOT, capture_output=True,
                         text=True, check=True).stdout.split('\n')
    return [ROOT / p for p in out if p and (ROOT / p).is_file()]


def test_no_named_data_in_data_or_tracked_files(forbidden):
    """Every file git would track, except the page source in site/ and docs/ (tested below)."""
    files = [p for p in tracked() if p.parts[len(ROOT.parts)] not in ('site', 'docs')]
    files += sorted((ROOT / 'docs' / 'data').glob('*'))
    assert len(files) > 20
    bad = {str(p.relative_to(ROOT)): leaks(p, forbidden)[:5] for p in files}
    assert not {k: v for k, v in bad.items() if v}


@page_test
def test_no_named_data_in_the_page(forbidden):
    files = sorted((ROOT / 'site').glob('*')) + [p for p in (ROOT / 'docs').glob('*') if p.is_file()]
    bad = {str(p.relative_to(ROOT)): leaks(p, forbidden)[:5] for p in files}
    assert not {k: v for k, v in bad.items() if v}


AUDIO = r"""
const A = require(process.argv[1]);
const sr = 44100, dt = A.MIN_BLOW_SECONDS, gain = A.MASTER_GAIN;
if (typeof A.renderBell !== 'function' || !(dt > 0) || !(gain > 0)) {
  console.log(JSON.stringify({error: 'audio.js must export renderBell, MIN_BLOW_SECONDS and MASTER_GAIN'})); process.exit(0);
}
const bufs = [1, 2, 3, 4, 5, 6, 7, 8].map(b => { const x = A.renderBell(b, sr); return Array.isArray(x) ? x : [x]; });
const order = [1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 5, 6, 7, 8, 8, 7, 6, 5, 4, 3, 2, 1];
const len = Math.ceil(order.length * dt * sr) + Math.max(...bufs.map(b => b[0].length));
let peak = 0, nan = false, minLen = Infinity;
for (let c = 0; c < 2; c++) {
  const mix = new Float64Array(len);
  order.forEach((b, i) => {
    const ch = bufs[b - 1][Math.min(c, bufs[b - 1].length - 1)], off = Math.round(i * dt * sr);
    minLen = Math.min(minLen, ch.length);
    for (let k = 0; k < ch.length; k++) { if (Number.isNaN(ch[k])) nan = true; mix[off + k] += ch[k]; }
  });
  for (let k = 0; k < len; k++) peak = Math.max(peak, Math.abs(mix[k] * gain));
}
console.log(JSON.stringify({peak, nan, minLen}));
"""


@page_test
@pytest.mark.skipif(shutil.which('node') is None, reason='node not installed')
def test_audio_mix_stays_below_full_scale():
    """site/audio.js, loaded in node, must export renderBell(bell 1..8, sampleRate) -> Float32Array
    (mono) or [left, right], MIN_BLOW_SECONDS (the fastest tempo's gap between blows) and MASTER_GAIN.
    Three rows rung at the fastest tempo, summed and scaled by the master gain, stay below 1.0."""
    out = json.loads(subprocess.run(['node', '-e', AUDIO, str(ROOT / 'site' / 'audio.js')], capture_output=True,
                                    text=True, check=True).stdout)
    assert 'error' not in out, out['error'] if 'error' in out else ''
    assert not out['nan'] and out['minLen'] > 0 and out['peak'] < 1.0, out


# ---------- pass 2: the page itself ----------
def node_json(script, *args):
    return json.loads(subprocess.run(['node', '-e', script, *map(str, args)], capture_output=True, text=True, check=True).stdout)


@page_test
@pytest.mark.skipif(shutil.which('node') is None, reason='node not installed')
def test_challenge_percentile_matches_exact_classic_percentiles(results, challenge):
    """site/challenge.js computes the twins' percentiles in the browser; on the classics it must give
    exactly the percentiles src/ computed (share of the whole space below, ties half)."""
    out = node_json(r"""
const C = require(process.argv[1]), R = require(process.argv[2]), K = require(process.argv[3]);
console.log(JSON.stringify(K.classics.map(c => Object.fromEntries(['runs', 'crus', 'turns'].map(k =>
  [k, C.percentile(R.metrics[k].values, R.metrics[k].space_counts, c[k])])))));
""", ROOT / 'site' / 'challenge.js', ROOT / 'data' / 'results.json', ROOT / 'data' / 'public' / 'challenge.json')
    assert len(out) == len(challenge['classics']) == 5
    for got, c in zip(out, challenge['classics']):
        for k in ('runs', 'crus', 'turns'):
            assert abs(got[k] - c['percentile'][k]) < 0.006, (c['key'], k, got[k], c['percentile'][k])


BELL = r"""
const A = require(process.argv[1]), sr = 44100;
const out = {};
for (const bell of [1, 8]) {
  const x = A.renderBell(bell, sr), y = A.renderBell(bell, sr), prime = A.nominal(bell) / 2;
  // amplitude of frequency f in samples [a, b) (Hann window)
  const amp = (f, a, b) => { let re = 0, im = 0; for (let k = a; k < b; k++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * (k - a) / (b - a)); re += x[k] * w * Math.cos(2 * Math.PI * f * k / sr); im += x[k] * w * Math.sin(2 * Math.PI * f * k / sr); } return Math.hypot(re, im) / (b - a); };
  const ratios = [0.5, 1, 1.2, 1.5, 2, 3, 4];
  const peak = ratios.map(r => amp(prime * r, 0, sr / 2) / Math.max(amp(prime * r * 1.06, 0, sr / 2), amp(prime * r * 0.94, 0, sr / 2)));
  // energy-weighted mean time of each partial over 0.1 s frames up to 2.4 s: later for slower decay
  const centroid = ratios.map(r => { let e = 0, et = 0; for (let j = 0; j < 24; j++) { const a = amp(prime * r, j * sr / 10, (j + 1) * sr / 10) ** 2; e += a; et += a * (j + 0.5) / 10; } return et / e; });
  let mx = 0, sum = 0, nan = false, same = x.length === y.length;
  for (let k = 0; k < x.length; k++) { mx = Math.max(mx, Math.abs(x[k])); sum += x[k]; if (Number.isNaN(x[k])) nan = true; if (x[k] !== y[k]) same = false; }
  out[bell] = { peak, centroid, max: mx, mean: sum / x.length, nan, same, last: x[x.length - 1] };
}
console.log(JSON.stringify(out));
"""


@page_test
@pytest.mark.skipif(shutil.which('node') is None, reason='node not installed')
def test_bell_is_a_bell_not_a_beep():
    """The synthesized bell (nobody has listened to it; these are the numeric checks): a clear spectral peak
    at each of the seven partials (hum 0.5, prime 1, tierce 1.2, quint 1.5, nominal 2, upper 3 and 4 times
    the prime), slower partials last longer (hum longest, the two upper partials shortest), it fits below
    full scale with no DC offset, ends in silence and renders identically every time."""
    out = node_json(BELL, ROOT / 'site' / 'audio.js')
    for bell, o in out.items():
        assert not o['nan'] and o['same'], bell
        assert all(p > 4 for p in o['peak']), (bell, o['peak'])
        hum, prime, tierce, quint, nominal, up3, up4 = o['centroid']
        assert hum > max(prime, tierce, quint, nominal, up3, up4), (bell, o['centroid'])
        assert prime > nominal > up3 > up4 and tierce > quint > up3, (bell, o['centroid'])
        assert 0.3 < o['max'] < 1.0 and abs(o['mean']) < 1e-3 and abs(o['last']) < 1e-6, (bell, o['max'], o['mean'])


def test_page_sky_values_resolve(sky):
    html = (ROOT / 'docs' / 'index.html').read_text()
    paths = re.findall(r'data-sky="([^"]+)"', html)
    assert {'bright_runs_at_least', 'bright_share_of_space_exact', 'bright_from_draws'} <= set(paths)
    for p in paths:
        assert isinstance(sky[p], (int, float)) and not isinstance(sky[p], bool), p
    assert sky['bright_runs_at_least'] == 27 and 0.004 < sky['bright_share_of_space_exact'] < 0.006


def test_only_method_generation_entries_mark_the_timeline(results):
    """app.js marks history entries whose text mentions generating methods (/generat/i) on the chart;
    that must pick 1973 and 1988 and not the 1952 peal-composition search."""
    marked = [h['year'] for h in results['history'] if re.search('generat', h['text'], re.I)]
    assert marked == [1973, 1988]
    assert 'generat' in (ROOT / 'site' / 'app.js').read_text()


def test_public_page_wording():
    """No '1%' for the white stars, no claim that ringers still ring the classics, one link to the real repository,
    the only date claim in the challenge is 'in print by 1868', and the public-safe footer line is there."""
    html = (ROOT / 'docs' / 'index.html').read_text()
    page = ' '.join((ROOT / 'site' / f).read_text() for f in ('index.html', 'app.js', 'challenge.js', 'sky.js'))
    assert not re.search(r'(?<![\d.])1%', page)
    assert not re.search(r'still (ring|use)', page, re.I)
    link = '<a href="https://github.com/MACVXACE/unrung">github.com/MACVXACE/unrung</a>'
    assert page.count(link) == html.count(link) == 1
    assert not re.search(r'github|gitlab|repositor', page.replace(link, ''), re.I)
    card = html[html.index('id="challenge"'):html.index('id="inspector"')]
    assert re.findall(r'\b1[6-9]\d\d\b|\b20\d\d\b', re.sub(r'<[^>]+>', ' ', card)) == ['1868']
    assert ('Aggregate corpus statistics derived from the CCCBR Methods Library; individual modern method names '
            'and dates are omitted pending library reuse permission.') in html
    assert 'Full build for private use' not in html


@page_test
@pytest.mark.skipif(shutil.which('node') is None, reason='node not installed')
def test_challenge_tempo_and_buffers():
    """The challenge's default tempo is brisk but not below the fastest tempo the mix test covers, and the
    bell buffers are short enough to prepare before any gesture (eight bells under 6 MB of samples)."""
    out = node_json(r"""
const A = require(process.argv[1]);
console.log(JSON.stringify({ min: A.MIN_BLOW_SECONDS, len: [1,2,3,4,5,6,7,8].map(b => A.renderBell(b, A.RATE).length) }));
""", ROOT / 'site' / 'audio.js')
    src = (ROOT / 'site' / 'audio.js').read_text()
    tempo = float(re.search(r'tempo:\s*([\d.]+)', src).group(1))
    assert out['min'] <= tempo <= 0.12
    assert sum(out['len']) * 4 < 6_000_000
