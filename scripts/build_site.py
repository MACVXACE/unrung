"""Assemble the static page from site/ and the generated data files.

--mode public-safe (default) writes docs/: aggregate data only, no names, notations, ranks or
dates of named methods apart from the 1868 classics. --mode full writes build/full/ (git-ignored)
unless --out is given, adds data/named.json, and refuses to write into docs/.
HTML elements marked data-mode="full" or data-mode="public-safe" are removed in the other mode.
Only files listed in the output's previous manifest are removed before writing."""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODES = ('public-safe', 'full')
DEFAULT_OUT = {'public-safe': ROOT / 'docs', 'full': ROOT / 'build' / 'full'}
MANIFEST = '.build-manifest.json'
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
DATA = {'data/results.json': ROOT / 'data' / 'results.json',
        'data/sky.json': ROOT / 'data' / 'public' / 'sky.json',
        'data/challenge.json': ROOT / 'data' / 'public' / 'challenge.json'}
NAMED = ROOT / 'data' / 'private' / 'named.json'


def strip_mode(html, drop):
    """Remove every element whose data-mode attribute equals drop, with all its content."""
    start = re.compile(r'<([a-zA-Z][\w-]*)\b[^>]*\bdata-mode\s*=\s*["\']%s["\'][^>]*>' % re.escape(drop))
    while True:
        m = start.search(html)
        if not m:
            return html
        tag = m.group(1).lower()
        if tag in VOID or m.group(0).endswith('/>'):
            html = html[:m.start()] + html[m.end():]
            continue
        tok = re.compile(r'<(/?)%s\b[^>]*>' % re.escape(tag), re.I)
        depth, pos = 1, m.end()
        while depth:
            t = tok.search(html, pos)
            if not t:
                raise SystemExit('unclosed <%s data-mode="%s">' % (tag, drop))
            depth += -1 if t.group(1) else 1
            pos = t.end()
        html = html[:m.start()] + html[pos:]


def build(mode, out):
    out = Path(out).resolve()
    if mode == 'full' and out.is_relative_to(DEFAULT_OUT['public-safe'].resolve()):
        raise SystemExit('full mode may not write docs/')
    files = {}
    for p in sorted((ROOT / 'site').rglob('*')):
        if p.is_file() and not p.name.startswith('.'):
            rel = p.relative_to(ROOT / 'site').as_posix()
            if p.suffix == '.html':
                files[rel] = strip_mode(p.read_text(), MODES[1 - MODES.index(mode)]).encode()
            else:
                files[rel] = p.read_bytes()
    data = dict(DATA, **({'data/named.json': NAMED} if mode == 'full' else {}))
    for rel, src in data.items():
        if not src.exists():
            raise SystemExit('missing %s (run src/build_results.py)' % src)
        files[rel] = src.read_bytes()
    files['data/site.json'] = (json.dumps({'mode': mode}) + '\n').encode()

    old = out / MANIFEST
    if old.exists():
        for rel in json.loads(old.read_text())['files']:
            (out / rel).unlink(missing_ok=True)
    for rel, body in files.items():
        p = out / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(body)
    old.write_text(json.dumps({'mode': mode, 'files': sorted(files)}, indent=1) + '\n')
    return out, files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--mode', choices=MODES, default='public-safe')
    ap.add_argument('--out')
    a = ap.parse_args(argv)
    out, files = build(a.mode, a.out or DEFAULT_OUT[a.mode])
    print('%s: %d files, %d bytes -> %s' % (a.mode, len(files), sum(map(len, files.values())), out))


if __name__ == '__main__':
    main(sys.argv[1:])
