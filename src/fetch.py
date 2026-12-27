"""Download the CCCBR methods collection once and record its provenance.

The collection is copyright the Central Council of Church Bell Ringers. The zip stays in
data/raw/ (git-ignored); only name, notation, class and first date of in-scope methods ship.
"""
import datetime
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

import requests

URL = 'https://methods.cccbr.org.uk/xml/CCCBR_methods.xml.zip'
RAW = Path(__file__).resolve().parent.parent / 'data' / 'raw'
ZIP = RAW / 'CCCBR_methods.xml.zip'
PROV = RAW / 'PROVENANCE.json'


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def collection_date(path):
    with zipfile.ZipFile(path) as z:
        head = z.read(z.namelist()[0])[:2000].decode('utf-8-sig')
    return re.search(r'<collection[^>]*\sdate="([0-9-]+)"', head).group(1)


def fetch():
    """Return the provenance record, downloading only if the zip is not cached.

    If a previous record exists and the new download differs, warn loudly and keep the
    previous hash, date and collection date under "previous"."""
    prev = json.loads(PROV.read_text()) if PROV.exists() else None
    if ZIP.exists() and prev:
        if prev['sha256'] != sha256(ZIP):
            raise SystemExit('cached zip does not match PROVENANCE.json sha256')
        return prev
    RAW.mkdir(parents=True, exist_ok=True)
    r = requests.get(URL, timeout=120, headers={'User-Agent': 'unrung-research-script'})
    r.raise_for_status()
    ZIP.write_bytes(r.content)
    prov = {
        'url': URL,
        'retrieved_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'collection_date': collection_date(ZIP),
        'sha256': sha256(ZIP),
        'bytes': ZIP.stat().st_size,
        'rights': 'Copyright Central Council of Church Bell Ringers; raw file not redistributed.',
    }
    if prev and prev['sha256'] != prov['sha256']:
        print('WARNING: the CCCBR methods library has changed since %s (collection %s -> %s, sha256 %s -> %s).\n'
              'Named-method numbers and the tests pinned to the old collection may differ.'
              % (prev['retrieved_utc'], prev['collection_date'], prov['collection_date'],
                 prev['sha256'][:12], prov['sha256'][:12]), file=sys.stderr)
        prov['previous'] = {k: prev[k] for k in ('retrieved_utc', 'collection_date', 'sha256')}
    PROV.write_text(json.dumps(prov, indent=2) + '\n')
    return prov


if __name__ == '__main__':
    print(json.dumps(fetch(), indent=2))


PAGES = RAW.parent / 'sources' / 'pages.json'
PAGE_CACHE = RAW.parent / 'private' / 'sources'


def page_text(name):
    """Text of a cited web page from the git-ignored cache, downloaded if missing and checked
    against the SHA-256 recorded in data/sources/pages.json. Tags removed, whitespace collapsed."""
    import html
    rec = json.loads(PAGES.read_text())['pages'][name]
    path = PAGE_CACHE / name
    if not path.exists():
        PAGE_CACHE.mkdir(parents=True, exist_ok=True)
        r = requests.get(rec['url'], timeout=120, headers={'User-Agent': 'unrung-research-script'})
        r.raise_for_status()
        path.write_bytes(r.content)
    if sha256(path) != rec['sha256']:
        raise SystemExit('%s differs from the copy recorded in %s; check the source before rebuilding' % (rec['url'], PAGES))
    text = path.read_text(encoding='utf-8', errors='replace')
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', text)))
