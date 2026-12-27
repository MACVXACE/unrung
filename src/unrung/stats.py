"""Small statistics used by build_results.py (unit-tested in tests/test_stats.py)."""
from collections import Counter, defaultdict

import numpy as np

LEVEL = 0.99
BOOT_B = 5000
# The 1983 peal is one cluster with 6% of the methods, so the ends of the headline intervals depend on how
# often it is drawn; more draws keep them from moving with the seed.
HEADLINE_B = 50_000


def u_scores(rand_sorted, x):
    """P(random < x) + P(random == x) / 2 for each x, against a sorted reference sample."""
    lo = np.searchsorted(rand_sorted, x, 'left')
    hi = np.searchsorted(rand_sorted, x, 'right')
    return (lo + 0.5 * (hi - lo)) / len(rand_sorted)


def u_exact(values, counts, x):
    """P(space < x) + P(space == x) / 2 for each x, against exact counts per sorted value."""
    values = np.asarray(values)
    cnt = np.asarray(counts, dtype=float)
    cum = np.concatenate([[0.0], np.cumsum(cnt)])
    lo = np.searchsorted(values, x, 'left')
    hi = np.searchsorted(values, x, 'right')
    return (cum[lo] + 0.5 * (cum[hi] - cum[lo])) / cum[-1]


def _boot_means(u, labels, rng, B):
    """B cluster-bootstrap means of u, or of each column of u (all columns share the same draws)."""
    ids = {}
    cid = np.array([ids.setdefault(l, len(ids)) for l in labels])
    C = len(ids)
    sums = np.stack([np.bincount(cid, weights=c, minlength=C) for c in np.atleast_2d(u.T)], axis=1)
    sizes = np.bincount(cid, minlength=C).astype(float)
    stats = np.empty((B, sums.shape[1]))
    for b in range(B):
        w = np.bincount(rng.integers(0, C, C), minlength=C)
        stats[b] = (w @ sums) / (w @ sizes)
    return stats[:, 0] if u.ndim == 1 else stats


def _interval(stats, level):
    lo, hi = np.percentile(stats, [50 * (1 - level), 50 * (1 + level)])
    return [round(float(lo), 4), round(float(hi), 4)]


def cluster_ci(u, labels, seed, B=BOOT_B, level=LEVEL):
    """Percentile interval of mean(u) when whole clusters are resampled with replacement."""
    return _interval(_boot_means(np.asarray(u, dtype=float), labels, np.random.default_rng(seed), B), level)


def cluster_cis(U, labels, seed, B=HEADLINE_B, level=LEVEL):
    """cluster_ci for each column of U, from one shared set of B draws."""
    return [_interval(s, level) for s in _boot_means(np.asarray(U, dtype=float), labels, np.random.default_rng(seed), B).T]


def cluster_diff_ci(u1, labels1, u2, labels2, seed, B=BOOT_B, level=LEVEL):
    """Interval of mean(u2) - mean(u1), resampling whole clusters within each group independently."""
    rng = np.random.default_rng(seed)
    a = _boot_means(np.asarray(u1, dtype=float), labels1, rng, B)
    b = _boot_means(np.asarray(u2, dtype=float), labels2, rng, B)
    return _interval(b - a, level)


def equal_weight(u, labels):
    """Mean of the per-cluster means: every cluster counts once."""
    groups = defaultdict(list)
    for x, l in zip(u, labels):
        groups[l].append(x)
    return float(np.mean([np.mean(g) for g in groups.values()]))


def hist(values, bins):
    c = Counter(np.asarray(values).tolist())
    return [round(c.get(b, 0) / len(values), 6) for b in bins]
