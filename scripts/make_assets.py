"""Draw the repository's pictures from code and data/results.json:

assets/banner.svg, assets/findings-summary.svg   for README.md
site/favicon.svg, site/og-image.png              for the page (link preview, 1200 x 630)

Text becomes outlines, so the SVGs look the same everywhere. The belfry comes from site/belfry.js (Node).
Needs: pip install fonttools brotli uharfbuzz pillow; Node; Google Chrome for the PNG (set CHROME to its path)."""
import base64
import io
import json
import os
import subprocess
import tempfile
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
R = json.loads((ROOT / 'data' / 'results.json').read_text())
PAPER, CARD, INK, SLATE, VERM, VERM_INK = '#F5F1E8', '#EFEAE0', '#141413', '#57534E', '#E84E1B', '#B8360D'
CHROME = os.environ.get('CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')


class Font:
    def __init__(self, file, wght=None):
        t = TTFont(ROOT / 'site' / 'fonts' / file)
        if wght:
            t = instancer.instantiateVariableFont(t, {a.axisTag: wght if a.axisTag == 'wght' else a.defaultValue for a in t['fvar'].axes})
        t.flavor = None
        buf = io.BytesIO()
        t.save(buf)
        self.glyphs, self.order, self.upm = t.getGlyphSet(), t.getGlyphOrder(), t['head'].unitsPerEm
        self.hb = hb.Font(hb.Face(buf.getvalue()))

    def text(self, x, y, s, size, fill=INK, track=0.0, anchor='start'):
        """An SVG path for one line of text; track is in ems."""
        b = hb.Buffer()
        b.add_str(s)
        b.guess_segment_properties()
        hb.shape(self.hb, b)
        k = size / self.upm
        width = sum(p.x_advance * k for p in b.glyph_positions) + track * size * (len(b.glyph_infos) - 1)
        x -= {'start': 0, 'middle': width / 2, 'end': width}[anchor]
        pen = SVGPathPen(self.glyphs, ntos=lambda v: ('%.1f' % v).removesuffix('.0'))
        for g, p in zip(b.glyph_infos, b.glyph_positions):
            self.glyphs[self.order[g.codepoint]].draw(TransformPen(pen, (k, 0, 0, -k, x + p.x_offset * k, y - p.y_offset * k)))
            x += p.x_advance * k + track * size
        return '<path fill="%s" d="%s"/>' % (fill, pen.getCommands())


DISPLAY, SANS, BOLD = Font('inter-tight.woff2', 800), Font('plex-sans.woff2', 400), Font('plex-sans.woff2', 600)
MONO, MONO_B = Font('plex-mono-400.woff2'), Font('plex-mono-600.woff2')


def belfry(w, h, scale, struck=()):
    """The page's belfry as a base64 PNG, w x h art pixels enlarged scale times. struck: bells drawn mid-swing."""
    js = ('const B=require(process.argv[1]),[w,h,s]=JSON.parse(process.argv[2]),c=B.scene(w,h),a=Array(8).fill(0),l=Array(8).fill(0);'
          's.forEach(([b,t,on])=>{a[b-1]=t;l[b-1]=on});process.stdout.write(Buffer.from(B.frame(c,a,l)))')
    raw = subprocess.run(['node', '-e', js, str(ROOT / 'site' / 'belfry.js'), json.dumps([w, h, struck])], capture_output=True, check=True).stdout
    im = Image.frombytes('P', (w, h), raw)
    im.putpalette([int(c[i:i + 2], 16) for c in (PAPER, INK, VERM) for i in (1, 3, 5)])
    out = io.BytesIO()
    im.resize((w * scale, h * scale), Image.NEAREST).save(out, 'PNG', optimize=True, bits=2)
    return 'data:image/png;base64,' + base64.b64encode(out.getvalue()).decode()


def svg(w, h, label, *body):
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img" aria-label="%s">\n%s\n</svg>\n'
            % (w, h, w, h, label, '\n'.join(body)))


def rect(x, y, w, h, fill, **kw):
    return '<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" fill="%s"%s/>' % (x, y, w, h, fill, ''.join(' %s="%s"' % (k.replace('_', '-'), v) for k, v in kw.items()))


def line(x1, y1, x2, y2, stroke=INK, w=1, **kw):
    return '<line x1="%.2f" y1="%.2f" x2="%.2f" y2="%.2f" stroke="%s" stroke-width="%s"%s/>' % (x1, y1, x2, y2, stroke, w, ''.join(' %s="%s"' % (k.replace('_', '-'), v) for k, v in kw.items()))


TOTAL, NAMED = '{:,}'.format(R['space']['total']), '{:,}'.format(R['named']['in_scope'])
SINCE = R['timeline']['bins'][0]['from']
pct = lambda v: '%d%%' % round(100 * v)
f2 = lambda v: '%.2f' % v
SWING = [(2, 0.30, 0), (3, -0.26, 1), (4, 0.12, 0)]


def poster(w, h, art_h, title, sub, scale):
    """Eyebrow, wordmark, one line, and the belfry along the bottom: used for the banner and the link preview."""
    m = 48
    return [rect(0, 0, w, h, PAPER),
            '<image x="0" y="%d" width="%d" height="%d" href="%s" style="image-rendering:pixelated"/>' % (h - art_h, w, art_h, belfry(w // scale, art_h // scale, scale, SWING)),
            MONO_B.text(m, 58, '%s VALID PATTERNS  ·  %s NAMED SINCE %d  ·  8 BELLS' % (TOTAL, NAMED, SINCE), 15.5, VERM_INK, 0.09),
            DISPLAY.text(m - title * 0.04, 58 + title * 0.94, 'Unrung', title, INK, -0.03),
            BOLD.text(m, 58 + title * 1.2 + sub * 1.15, '%s patterns on eight bells, counted exactly.' % TOTAL, sub, INK, -0.01)]


def banner():
    w, h = 1280, 540
    return svg(w, h, 'Unrung: %s patterns on eight bells' % TOTAL, *poster(w, h, 290, 124, 27, 2), rect(0.75, 0.75, w - 1.5, h - 1.5, 'none', stroke=INK, stroke_width=1.5))


def findings():
    w, h = 1280, 660
    T, C = R['tradeoff'], R['metrics']['crus']['parts']
    out = [rect(0, 0, w, h, PAPER), rect(0.75, 0.75, w - 1.5, h - 1.5, 'none', stroke=INK, stroke_width=1.5), line(660.5, 40, 660.5, h - 40, INK, 1)]
    # ---- left: the trade-off
    G, x0, x1, y0, y1 = T['grid'], 78, 624, 200, 556
    cells = [c for c in G['cells'] if c[2] >= G['min_possible']]
    dr, dt = G['runs_step'], G['turns_step']
    r0, r1 = min(c[0] for c in cells), max(c[0] for c in cells) + dr
    t0, t1 = min(c[1] for c in cells), max(c[1] for c in cells) + dt
    X, Y = lambda t: x0 + (x1 - x0) * (t1 - t) / (t1 - t0), lambda r: y1 - (y1 - y0) * (r - r0) / (r1 - r0)
    cw, ch = (x1 - x0) * dt / (t1 - t0), (y1 - y0) * dr / (r1 - r0)
    mp, mn = max(c[2] for c in cells), max(c[3] for c in cells)
    sp, nm = T['space']['quadrants']['more_runs_fewer_turns'], T['named']['all']['quadrants']['more_runs_fewer_turns']
    out += [MONO_B.text(48, 62, 'THE TRADE-OFF', 14, VERM_INK, 0.1),
            DISPLAY.text(47, 100, 'Named methods beat it.', 33, INK, -0.03),
            SANS.text(48, 132, 'More runs and a smoother line than the middle method:', 17, SLATE),
            BOLD.text(48, 160, pct(sp) + ' of all possible methods,', 19, INK), BOLD.text(308, 160, pct(nm) + ' of named ones.', 19, VERM_INK)]
    out += [rect(X(c[1] + dt) + 0.5, Y(c[0] + dr) + 0.5, cw - 1, ch - 1, INK, opacity='%.3f' % (0.05 + 0.5 * (c[2] / mp) ** 0.5)) for c in cells]
    out += ['<circle cx="%.1f" cy="%.1f" r="%.2f" fill="%s" stroke="%s" stroke-width="0.75"/>' % (X(c[1] + dt / 2), Y(c[0] + dr / 2), max(1.4, min(cw, ch) * 0.62 * (c[3] / mn) ** 0.5), VERM, PAPER) for c in cells if c[3]]
    edge = [c for c in cells if c[1] == t1 - dt]
    if sum(c[3] - c[4] for c in edge) < 0.9 * R['named']['batch']['n']:
        raise SystemExit('the left column is no longer the 1983 peal: change its label')
    mx, my = X(T['median_turns']), Y(T['median_runs'] + 1)
    out += [rect(mx, y0 - 6, x1 - mx + 6, my - y0 + 6, 'none', stroke=INK, stroke_width=1.5, stroke_dasharray='6 4'),
            BOLD.text(x1 - 4, y0 + 14, 'more runs, smoother line', 15, INK, anchor='end'), line(x0, y1, x1, y1)]
    out += [MONO.text(x0 - 10, Y(r + 0.5) + 5, str(r), 13, SLATE, anchor='end') for r in range(-(-r0 // 10) * 10, r1, 10)]
    out += [MONO.text(X(t + 2), y1 + 20, str(t), 13, SLATE, anchor='middle') for t in range(-(-t0 // 20) * 20, t1, 20)]
    out += [SANS.text(x0 - 30, y0 - 14, 'four-bell runs', 14, SLATE), SANS.text(x1, y1 + 42, 'turns in the blue line: fewer is smoother', 14, SLATE, anchor='end'),
            rect(48, 612, 14, 14, INK, opacity='0.4'), SANS.text(70, 624, 'possible methods (exact count)', 14, SLATE),
            '<circle cx="306" cy="619" r="6.5" fill="%s"/>' % VERM, SANS.text(320, 624, 'named methods (by area)', 14, SLATE),
            SANS.text(x0, y1 + 42, 'left column: nearly all one %d peal' % R['named']['batch']['year'], 14, SLATE)]
    # ---- right: roll-ups by ending
    a, b = C['crus_5678'], C['crus_no5678']
    px0, px1 = 716, 1216
    PX = lambda v: px0 + (px1 - px0) * v
    out += [MONO_B.text(700, 62, 'THE MUSIC', 14, VERM_INK, 0.1),
            DISPLAY.text(699, 100, 'One ending does most of the work.', 33, INK, -0.03),
            SANS.text(700, 132, 'Chance that a named method has more of these rows than', 17, SLATE),
            SANS.text(700, 156, 'a possible one. 0.5 means no difference; bars are 99% intervals.', 17, SLATE)]
    top, bot = 214, 556
    for v in (0, 0.25, 0.5, 0.75, 1):
        out += [line(PX(v), top if v == 0.5 else bot - 6, PX(v), bot, INK, 1.25 if v == 0.5 else 1, **({'stroke_dasharray': '5 4'} if v == 0.5 else {})),
                MONO.text(PX(v), bot + 20, ('%g' % v), 13, SLATE, anchor='middle')]
    out += [line(px0, bot, px1, bot), SANS.text(PX(0.5), top - 8, 'no difference', 14, SLATE, anchor='middle')]
    for i, (p, name) in enumerate([(a, 'Rows ending 5678'), (b, 'The other five roll-ups')]):
        y = top + 26 + i * 162
        out.append(DISPLAY.text(px0, y, name, 21, INK, -0.02))
        for k, (lab, val, ci, fill) in enumerate([('all possible methods', p['score'], p['ci99'], VERM), ('same design only', p['matched']['score'], p['matched']['ci99'], PAPER)]):
            yy = y + 36 + k * 42
            col = VERM if k == 0 else INK
            out += [line(PX(ci[0]), yy, PX(ci[1]), yy, col, 3), '<circle cx="%.1f" cy="%.1f" r="8" fill="%s" stroke="%s" stroke-width="2.5"/>' % (PX(val), yy, fill, col)]
            out += [MONO_B.text(PX(ci[1]) + 18, yy + 6, f2(val), 18, INK), SANS.text(px0, yy + 5, 'against ' + lab, 15, SLATE)]
    out += [SANS.text(700, 624, 'All %s methods, %s of them named. Data: data/results.json' % (TOTAL, NAMED), 14, SLATE)]
    return svg(w, h, '%s of possible methods and %s of named methods have more runs and fewer turns than the middle method. Named methods score %s on rows ending 5678 and %s on the other five roll-ups; 0.5 means no difference.'
               % (pct(sp), pct(nm), f2(a['score']), f2(b['score'])), *out)


FAVICON = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<path fill="#E84E1B" d="M14 1h4v3.2c4.6.9 7 4.5 7 9.3 0 5.8 1.2 8.3 4 10.5v2H3v-2c2.8-2.2 4-4.7 4-10.5 0-4.8 2.4-8.4 7-9.3z"/>
<circle cx="16" cy="28.5" r="2.8" fill="#E84E1B"/>
<path fill="none" stroke="#F5F1E8" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" d="M12 9.5l4 3.2-4 3.2 8 5.6"/>
</svg>
"""


def main():
    (ROOT / 'assets').mkdir(exist_ok=True)
    (ROOT / 'assets' / 'banner.svg').write_text(banner())
    (ROOT / 'assets' / 'findings-summary.svg').write_text(findings())
    (ROOT / 'site' / 'favicon.svg').write_text(FAVICON)
    with tempfile.TemporaryDirectory() as d:
        page = Path(d) / 'og.html'
        page.write_text('<!doctype html><style>*{margin:0}body{width:1200px;height:630px;overflow:hidden}svg{display:block}</style>'
                        + svg(1200, 630, 'Unrung', *poster(1200, 630, 330, 156, 33, 2)))
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--user-data-dir=' + d + '/p',
                        '--window-size=1200,630', '--screenshot=' + d + '/og.png', page.as_uri()], check=True, capture_output=True, timeout=60)
        Image.open(d + '/og.png').convert('RGB').quantize(32, dither=Image.Dither.NONE).save(ROOT / 'site' / 'og-image.png', optimize=True)
    for p in ('assets/banner.svg', 'assets/findings-summary.svg', 'site/favicon.svg', 'site/og-image.png'):
        print(p, (ROOT / p).stat().st_size)


if __name__ == '__main__':
    main()
