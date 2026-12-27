"""Unit tests for the statistics helpers and the earliest-date rule."""
import zipfile

import numpy as np

from unrung import library
from unrung.stats import cluster_ci, cluster_diff_ci, equal_weight, u_exact, u_scores


def test_u_scores_counts_ties_as_half():
    ref = np.array([1, 2, 2, 3])
    assert u_scores(ref, np.array([0, 1, 2, 3, 5])).tolist() == [0.0, 0.125, 0.5, 0.875, 1.0]


def test_u_exact_counts_ties_as_half():
    # space: value 1 twice, 2 once, 3 once (same as the sample case above, as counts)
    assert u_exact([1, 2, 3], [2, 1, 1], np.array([0, 1, 2, 3, 5])).tolist() == [0.0, 0.25, 0.625, 0.875, 1.0]
    assert u_exact([1, 2, 3], [2, 1, 1], [1, 2, 3]).tolist() == u_scores(np.array([1, 1, 2, 3]), np.array([1, 2, 3])).tolist()


def test_cluster_bootstrap_resamples_whole_clusters():
    # cluster A: ten zeros, cluster B: one 1. Resampling 2 clusters gives only 0, 1/11 or 1,
    # each end with probability 1/4, so the 99% interval is [0, 1]; a per-method bootstrap
    # would give a narrow interval around 1/11.
    u = np.array([0.0] * 10 + [1.0])
    labels = ['A'] * 10 + ['B']
    assert cluster_ci(u, labels, seed=1) == [0.0, 1.0]
    same = cluster_ci(np.full(6, 0.3), list('aabbcc'), seed=2)
    assert same == [0.3, 0.3]
    assert equal_weight(u, labels) == 0.5
    # difference of two groups whose clusters are constant: the interval is the exact difference
    assert cluster_diff_ci(np.full(4, 0.2), list('aabb'), np.full(6, 0.7), list('ccddee'), seed=3) == [0.5, 0.5]
    lo, hi = cluster_diff_ci(u, labels, np.full(3, 1.0), list('xyz'), seed=4)
    assert lo == 0.0 and hi == 1.0


XML = '''<?xml version="1.0" encoding="utf-8"?>
<collection xmlns="http://www.cccbr.org.uk/methods/schemas/2007/05/methods" date="2026-01-01">
 <methodSet><properties><stage>8</stage><classification trebleDodging="true">Surprise</classification>
  <lengthOfLead>32</lengthOfLead><numberOfHunts>1</numberOfHunts></properties>
  <method id="m1"><title>Toy Surprise Major</title><name>Toy</name><notation>x1x1x1x1,12</notation>
   <leadHead>15738264</leadHead>
   <performances>
    <firstHandbellPeal><date>1990-05-01</date><location><town>B</town></location><society>Later</society></firstHandbellPeal>
    <firstTowerbellPeal><date>1980-02-03</date><location><building>St X</building><town>A</town></location><society>First</society></firstTowerbellPeal>
    <firstInclusionInTowerbellPeal><date>1980-02-03</date><location><town>C</town></location><society>Tie</society></firstInclusionInTowerbellPeal>
   </performances>
   <references><rwRef>1980/1 1981/2</rwRef></references></method>
  <method id="m2"><title>Undated Surprise Major</title><name>Undated</name><notation>x1x1x1x1,18</notation></method>
 </methodSet>
 <methodSet><properties><stage>6</stage><classification trebleDodging="true">Surprise</classification>
  <lengthOfLead>24</lengthOfLead><numberOfHunts>1</numberOfHunts></properties>
  <method id="m3"><title>Six</title><name>Six</name><notation>x1x1x1,12</notation></method>
 </methodSet>
</collection>'''


def test_earliest_date_rule(tmp_path):
    z = tmp_path / 'toy.zip'
    with zipfile.ZipFile(z, 'w') as f:
        f.writestr('toy.xml', XML)
    date, total, ms = library.load(z)
    assert (date, total, len(ms)) == ('2026-01-01', 3, 2)
    first = ms[0]['first']
    # earliest date wins over document order; of two on the same date the first listed wins
    assert (first['date'], first['kind'], first['society'], first['building'], first['town']) == \
        ('1980-02-03', 'firstTowerbellPeal', 'First', 'St X', 'A')
    assert ms[0]['rw_refs'] == ['1980/1 1981/2'] and ms[1]['first'] is None
