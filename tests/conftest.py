import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'src'))

from unrung.core import Space  # noqa: E402

# Collection the named-method figures were checked against (data/raw/PROVENANCE.json).
PINNED_SHA = 'afb43ea6b3c72b7a91d238d5fabca50532c064b641afdca592f3e08e725fc932'
WORKERS = 3                                   # machine limit: never more than 3 worker processes
NAMED = ROOT / 'data' / 'private' / 'named.json'

# Until pass 2 replaces it, site/ holds the V1 page, which asks for data V2 removed. Tests of the
# page run against whatever site/ contains and are reported as expected failures while it is V1.
V1_PAGE = not (ROOT / 'site' / 'sky.js').exists()
page_test = pytest.mark.xfail(V1_PAGE, strict=False,
                              reason='site/ still holds the V1 page; pass 2 replaces it (test runs against it anyway)')


@pytest.fixture(scope='session')
def S8():
    return Space(8)


@pytest.fixture(scope='session')
def S6():
    return Space(6)


def load(path):
    return json.loads(path.read_text())


@pytest.fixture(scope='session')
def results():
    return load(ROOT / 'data' / 'results.json')


@pytest.fixture(scope='session')
def sky():
    return load(ROOT / 'data' / 'public' / 'sky.json')


@pytest.fixture(scope='session')
def challenge():
    return load(ROOT / 'data' / 'public' / 'challenge.json')


@pytest.fixture(scope='session')
def named():
    if not NAMED.exists():
        pytest.skip('data/private/named.json is not present (git-ignored; run src/build_results.py)')
    return load(NAMED)
