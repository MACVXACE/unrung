"""The classics: methods whose first lead Henry Hubbard printed in Elements of Campanalogia (1868).

Changes and place notation are derived from the printed rows in data/sources/hubbard_1868.json
alone (no CCCBR input). A method is kept only if its lead is in the counted space."""
import json
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent / 'data' / 'sources' / 'hubbard_1868.json'


def change_between(B, a, b):
    """Index of the change taking row a to row b (rows as strings of bell numbers), or None."""
    i, places = 0, []
    while i < B.n:
        if a[i] == b[i]:
            places.append(i + 1)
            i += 1
        elif i + 1 < B.n and a[i] == b[i + 1] and a[i + 1] == b[i]:
            i += 2
        else:
            return None
    return B.index.get(''.join(map(str, places)))


def derive(S):
    """[{key, name, page, half, le, notation, rank}] for printed leads in the space, and
    [{key, name, reason}] for those dropped."""
    doc = json.loads(SOURCE.read_text())
    kept, dropped = [], []
    for m in doc['methods']:
        rows = m['rows']
        lead = [change_between(S, a, b) for a, b in zip(rows, rows[1:])]
        name = m['title_as_printed']
        why = None
        if rows[0] != '12345678' or len(lead) != 2 * S.H or None in lead:
            why = 'printed rows do not form a lead of changes from rounds'
        elif lead[S.H:2 * S.H - 1] != lead[S.H - 2::-1]:
            why = 'lead is not a palindrome about the half-lead'
        else:
            half, le = tuple(lead[:S.H]), lead[-1]
            k = S.rank(half, le)
            if k is None:
                lh = ''.join(str(b + 1) for b in S.course(half, le)[2 * S.H])
                why = 'not in the counted space (lead-end change %s, lead head %s%s)' % (
                    S.names[le], lh, '' if lh in {''.join(str(b + 1) for b in g) for g in S.G} else ', not a Plain Bob lead head')
        if why:
            dropped.append({'key': m['key'], 'name': name, 'reason': why})
            continue
        kept.append({'key': m['key'], 'name': name, 'page': m['page'], 'half': half, 'le': le,
                     'notation': S.notation(half, le), 'rank': k})
    return kept, dropped, doc
