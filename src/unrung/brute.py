"""Literal brute force on 6 bells, written separately from core.py and sharing no code with it.

Generates every palindromic treble-dodging half-lead (24-change lead) change by change,
rings each lead and, where the lead head is a Plain Bob lead head, the whole plain course,
and counts by direct inspection of the rows."""
from collections import Counter

N = 6
ROUNDS = tuple(range(1, N + 1))
TREBLE = [1, 2, 1, 2, 3, 4, 3, 4, 5, 6, 5, 6]          # treble's place in rows 1..12 of the half-lead


def place_sets():
    found = set()

    def walk(p, kept):
        if p > N:
            found.add(tuple(kept))
            return
        walk(p + 1, kept + [p])
        if p < N:
            walk(p + 2, kept)

    walk(1, [])
    return [x for x in found if len(x) < N]


def ring(row, places):
    row, i = list(row), 0
    while i < N:
        if i + 1 in places:
            i += 1
        else:
            row[i], row[i + 1] = row[i + 1], row[i]
            i += 2
    return tuple(row)


def plain_bob_lead_heads():
    heads, r = set(), ROUNDS
    for _ in range(N - 1):
        for j in range(N):
            r = ring(r, ())
            r = ring(r, (1, N) if j < N - 1 else (1, 2))
        heads.add(r)
    return heads - {ROUNDS}


def run(collect=False):
    """Counts; with collect=True also the course-true methods as (lead place lists, course rows)."""
    C = place_sets()
    PB = plain_bob_lead_heads()
    out, found = Counter(), []

    def halves(row, seq):
        if len(seq) == 11:
            yield seq
            return
        for c in C:
            if seq and set(seq[-1]) & set(c):
                continue
            nxt = ring(row, c)
            if nxt.index(1) + 1 == TREBLE[len(seq) + 1]:
                yield from halves(nxt, seq + [c])

    for half in halves(ROUNDS, []):
        for h in C:
            if N not in h or set(h) & set(half[-1]):
                continue
            for le in C:
                if 1 not in le or set(le) & set(half[0]):
                    continue
                lead = half + [h] + half[::-1] + [le]
                rows, r = [], ROUNDS
                for c in lead:
                    rows.append(r)
                    r = ring(r, c)
                if r not in PB:
                    continue
                out['regular'] += 1
                lead_true = len(set(rows)) == len(rows)
                out['lead_true'] += lead_true
                out['smith_rule'] += lead_true and r not in rows
                course, s = [], ROUNDS
                while True:
                    for c in lead:
                        course.append(s)
                        s = ring(s, c)
                    if s == ROUNDS:
                        break
                true = len(set(course)) == len(course)
                out['course_true'] += true
                if collect and true:
                    found.append((lead, course))
    return (dict(out), found) if collect else dict(out)


if __name__ == '__main__':
    print(run())
