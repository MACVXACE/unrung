"""Read the CCCBR methods collection (XML inside the cached zip)."""
import xml.etree.ElementTree as ET
import zipfile

NS = '{http://www.cccbr.org.uk/methods/schemas/2007/05/methods}'


def _text(e, tag):
    x = e.find(NS + tag) if e is not None else None
    return x.text if x is not None and x.text else None


def load(zip_path):
    """Return (collection date, number of methods, list of 8-bell treble-dodging methods).

    Each method dict has title, name, notation, cls, little, length, hunts, lead_head,
    rw_refs and first = the earliest recorded performance {date, kind, building, town, society}
    (earliest date over every performance type; ties keep document order)."""
    with zipfile.ZipFile(zip_path) as z:
        root = ET.fromstring(z.read(z.namelist()[0]))
    total, out = 0, []
    for ms in root.findall(NS + 'methodSet'):
        props = ms.find(NS + 'properties')
        cl = props.find(NS + 'classification')
        methods = ms.findall(NS + 'method')
        total += len(methods)
        if _text(props, 'stage') != '8' or cl.get('trebleDodging') != 'true':
            continue
        for m in methods:
            perfs = []
            pf = m.find(NS + 'performances')
            for p in (pf if pf is not None else []):
                loc = p.find(NS + 'location')
                perfs.append({'date': _text(p, 'date'), 'kind': p.tag.replace(NS, ''),
                              'building': _text(loc, 'building'), 'town': _text(loc, 'town'),
                              'society': _text(p, 'society')})
            dated = [p for p in perfs if p['date']]
            refs = m.find(NS + 'references')
            out.append({
                'title': _text(m, 'title'), 'name': _text(m, 'name'), 'notation': _text(m, 'notation'),
                'cls': cl.text, 'little': cl.get('little') == 'true',
                'length': int(_text(props, 'lengthOfLead')), 'hunts': int(_text(props, 'numberOfHunts')),
                'lead_head': _text(m, 'leadHead') or _text(props, 'leadHead'),
                'rw_refs': [e.text for e in refs.findall(NS + 'rwRef')] if refs is not None else [],
                'first': min(dated, key=lambda p: p['date']) if dated else None,
            })
    return root.get('date'), total, out
