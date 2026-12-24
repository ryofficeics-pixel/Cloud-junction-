"""Locomotive cab interiors, in the coordinates of the locomotive they sit in (vehicles face -z, 1.9 m per real metre).

Each cab is a set of meshes: `cab` (baked), `front` (what the driver sees of the engine ahead, baked), `glass`,
and small moving parts modelled about their own pivots. MANIFEST records where the moving parts go.
"""
import math
from builder import B, TAU
import numpy as np
import trains as tr

MANIFEST = {}
LABELS = ['REGULATOR', 'BRAKE', 'REVERSER', 'SAND', 'WIPER', 'HORN', 'HEAD LAMPS', 'BLOWER', 'INJECTOR', 'DAMPER', 'HEATING', 'DOORS', 'PANTOGRAPH', 'COMPRESSOR', 'CAB LAMP', 'POWER']


class Cab(B):
    def __init__(self, kind, seed=3):
        super().__init__('cab', seed)
        self.glass = B('glass', seed)
        self.bulbs = []  # lit only while baking, where the real lamp is a moving part
        self.info = MANIFEST[kind] = {'parts': []}

    # Seen from arm's length, so round things need more sides than the trackside models get.
    def tube(self, mat, path, r, sides=6, closed=False, flat=1.0): super().tube(mat, path, r, max(sides, 12 if np.max(r) > .018 else 8), closed, flat)

    def cyl(self, mat, r, y0, y1, seg=12, c=(0, 0, 0), axis='y', r2=None, caps=True): super().cyl(mat, r, y0, y1, seg if seg == 6 else max(seg, 14), c, axis, r2, caps)

    def ball(self, mat, r, c=(0, 0, 0), seg=12, rings=7, axis='y', stretch=1.0):
        fine = mat not in ('coal', 'ember'); super().ball(mat, r, c, max(seg, 12) if fine else seg, max(rings, 6) if fine else rings, axis, stretch)

    def matrix(self, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
        with self.at(x, y, z, rx, ry, rz, s): return [round(float(v), 5) for v in self.stack[-1].T.ravel()]

    def part(self, node, drive=None, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1, **data):
        self.info['parts'].append({'node': node, **({'drive': drive} if drive else {}), 'matrix': self.matrix(x, y, z, rx, ry, rz, s), **data})

    # --- instruments ---------------------------------------------------------------------------
    def art(self, cell, w, h, box=(0, 0, 1, 1), z=0.0):
        """A flat piece of the dial atlas; `box` is a sub-rectangle of the cell measured from its top left."""
        cx, cy = cell % 4, cell // 4
        u0, v0, u1, v1 = (cx + box[0]) / 4, 1 - (cy + box[1]) / 4, (cx + box[2]) / 4, 1 - (cy + box[3]) / 4
        self.face('dial', [(-w / 2, -h / 2, z), (w / 2, -h / 2, z), (w / 2, h / 2, z), (-w / 2, h / 2, z)], [(u0, v1), (u1, v1), (u1, v0), (u0, v0)])

    def label(self, name, x, y, z, w=.3):
        k = LABELS.index(name)
        with self.at(x, y, z):
            self.box('brass', (0, 0, 0), (w * 1.04, w * .29, .012))
            self.art(13, w, w * .25, (k % 2 / 2 + .004, k // 2 / 8 + .002, k % 2 / 2 + .496, k // 2 / 8 + .123), .0075)

    def gauge(self, cell, drive, x, y, z, r=.2, rx=0, rim='brass', hand='needle', ry=0):
        with self.at(x, y, z, rx=rx, ry=ry):
            self.lathe(rim, [(r * .96, .02), (r * 1.0, .07), (r * 1.08, .075), (r * 1.14, .045), (r * 1.16, 0), (r * 1.16, -.09), (0, -.09)][::-1], 28, (0, 0, 0), 'z')
            self.ring(rim, r * 1.0, .012, (0, 0, .07), 28, 5, 'z')
            n = 28
            cx, cy = cell % 4, cell // 4
            ring = [(math.cos(TAU * k / n), math.sin(TAU * k / n)) for k in range(n)]
            self.face('dial', [(r * a, r * c, .022) for a, c in ring], [((cx + .5 + .47 * a) / 4, 1 - (cy + .5 - .47 * c) / 4) for a, c in ring])
            for k in range(3):
                a = TAU * k / 3 + .5; self.ball('steel', r * .055, (r * 1.09 * math.cos(a), r * 1.09 * math.sin(a), .058), 6, 4)
            if drive == 'clock':
                self.part('needle', 'hour', z=.032, s=(r * .62, r * .62, r)); self.part('needle', 'minute', z=.038, s=(r * .7, r * .95, r))
            elif drive: self.part(hand + ('_light' if cell in (5, 6, 7) else ''), 'gauge', z=.034, s=r, value=drive)

    # --- plumbing and fittings ------------------------------------------------------------------
    def bolt(self, x, y, z, r=.03, mat='steel'):
        with self.at(x, y, z): self.cyl(mat, r, 0, r * .8, 6, axis='z')

    def bolts(self, pts, r=.03, mat='steel'):
        for p in pts: self.bolt(*p, r=r, mat=mat)

    def handwheel(self, x, y, z, r=.13, mat='redknob', rx=0, ry=0, stem=.18):
        with self.at(x, y, z, rx=rx, ry=ry):
            self.cyl('brass', r * .22, -stem, .02, 10, axis='z'); self.cyl('brass', r * .42, -stem, -stem * .62, 6, axis='z')
            self.ring(mat, r, r * .16, (0, 0, 0), 20, 6, 'z')
            for k in range(5):
                a = TAU * k / 5; self.beam(mat, (0, 0, 0), (r * math.cos(a), r * math.sin(a), 0), r * .17, r * .1)
            self.ball('steel', r * .24, (0, 0, .01), 8, 5)

    def pipe(self, path, r=.05, mat='copper', unions=()):
        self.tube(mat, smooth(path), r, 8)
        for k in unions:
            p = np.array(path[k], float); q = np.array(path[k + 1 if k + 1 < len(path) else k - 1], float); d = (q - p) / np.linalg.norm(q - p)
            self.beam('brass', p - d * r * .2 if k else p, p + d * r * 1.5, r * 3.1, r * 3.1, r * .7)

    def clip(self, x, y, z, r=.06):
        self.box('steel', (x, y, z), (r * 3.4, r * .8, r * 1.2), .008)

    def toggle(self, x, y, z, up=True):
        with self.at(x, y, z):
            self.cyl('steel', .034, 0, .022, 12, axis='z'); self.cyl('brass', .022, .02, .04, 8, axis='z')
            self.beam('steel', (0, 0, .03), (0, .035 if up else -.035, .105), .02, .02, .004); self.ball('steel', .017, (0, .037 if up else -.037, .108), 8, 5)

    def lamp(self, x, y, z, mat='glow', r=.035):
        self.lathe('brass', [(r * 1.5, 0), (r * 1.45, .02), (r * 1.05, .035)], 14, (x, y, z), 'z')
        self.lathe(mat, [(r * 1.05, .025), (r * .85, .05), (r * .4, .066), (0, .07)], 12, (x, y, z), 'z')

    def seat(self, x, y, z, base=2.1, arms=True):
        """Buttoned leather seat facing -z; y is the cushion top."""
        self.cyl('iron', .4, base, base + .06, 20, (x, 0, z)); self.cyl('steel', .09, base, y - .3, 14, (x, 0, z)); self.lathe('iron', [(.2, base + .06), (.12, base + .2), (.1, base + .4)], 14, (x, 0, z))
        self.ring('iron', .24, .02, (x, y - .62, z), 16, 5)
        self.box('iron', (x, y - .27, z), (.86, .07, .8), .02)
        self.box('leather', (x, y - .12, z), (1.0, .24, .96), .09)
        for i in range(3):
            for j in range(3): self.ball('leather', .035, (x + (i - 1) * .27, y + .005, z + (j - 1) * .26), 6, 4)
        self.tube('leather', [(x - .47, y - .01, z - .4), (x - .47, y - .01, z + .42)], .035, 6); self.tube('leather', [(x + .47, y - .01, z - .4), (x + .47, y - .01, z + .42)], .035, 6)
        with self.at(x, y + .5, z + .52, rx=.16):
            self.box('leather', (0, 0, 0), (.94, .9, .2), .08); self.box('mahogany', (0, 0, .12), (.98, .94, .05), .02)
            for i in range(3):
                for j in range(3): self.ball('leather', .032, ((i - 1) * .27, (j - 1) * .24, -.1), 6, 4)
        for s in (-1, 1):
            self.beam('steel', (x + s * .36, y - .3, z + .4), (x + s * .36, y + .3, z + .62), .06)
            if arms: self.box('leather', (x + s * .56, y + .34, z + .08), (.14, .1, .72), .04); self.beam('steel', (x + s * .56, y - .22, z + .3), (x + s * .56, y + .3, z + .34), .05)

    def extinguisher(self, x, y, z, s=1):
        self.cyl('red', .12, y, y + .62, 16, (x, 0, z)); self.lathe('red', [(.12, y + .62), (.09, y + .7), (.04, y + .74)], 16, (x, 0, z))
        self.cyl('brass', .035, y + .72, y + .82, 8, (x, 0, z)); self.beam('iron', (x, y + .82, z), (x + .13 * s, y + .86, z), .035); self.tube('rubber', smooth([(x, y + .78, z), (x - .14 * s, y + .72, z), (x - .16 * s, y + .4, z), (x - .13 * s, y + .22, z)]), .02, 6)
        for q in (.16, .5): self.ring('steel', .125, .012, (x, y + q, z), 16, 5)
        self.box('cream', (x, y + .34, z + .121), (.13, .16, .006))

    def planks(self, mat, x0, x1, z0, z1, y, n, t=.08):
        w = (x1 - x0) / n
        for k in range(n): self.box(mat, (x0 + w * (k + .5), y - t / 2, (z0 + z1) / 2), (w - .018, t, z1 - z0), .008)
        self.box('coal', ((x0 + x1) / 2, y - t, (z0 + z1) / 2), (x1 - x0, .02, z1 - z0))

    def grid(self, mat, us, vs, P, holes=(), flip=False, uv=None):
        """Quads over a (u, v) lattice, leaving out rectangular holes (u0, u1, v0, v1)."""
        for u0, u1 in zip(us, us[1:]):
            for v0, v1 in zip(vs, vs[1:]):
                m = ((u0 + u1) / 2, (v0 + v1) / 2)
                if any(h[0] < m[0] < h[1] and h[2] < m[1] < h[3] for h in holes): continue
                q = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)]
                self.face(mat(m) if callable(mat) else mat, q[::-1] if flip else q)

    def side_glazing(self, s, x, z0, z1, y0, y1, glazed=True, mat='brass'):
        """Framed side light in the wall x = s * x, with a leather arm rest."""
        for z in (z0, z1): self.box(mat, (s * x, (y0 + y1) / 2, z), (.12, y1 - y0 + .16, .08), .015)
        for y in (y0, y1): self.box(mat, (s * x, y, (z0 + z1) / 2), (.12, .08, z1 - z0 + .08), .015)
        self.box('leather', (s * (x - .07), y0 + .04, (z0 + z1) / 2), (.26, .1, z1 - z0 - .06), .04)
        self.box('mahogany', (s * (x - .05), y0 - .06, (z0 + z1) / 2), (.24, .07, z1 - z0 + .2), .02)
        self.box('leather', (s * (x - .06), y0 - .28, (z0 + z1) / 2), (.03, .34, .1), .01)  # window strap
        for k in range(3): self.box('brass', (s * (x - .078), y0 - .2 - k * .08, (z0 + z1) / 2), (.008, .025, .035))
        if glazed: self.glass.face('cabglass', [(s * (x + .04), y0, z0), (s * (x + .04), y0, z1), (s * (x + .04), y1, z1), (s * (x + .04), y1, z0)])


def smooth(path, n=5):
    """Catmull-Rom through the points, so pipes bend instead of folding."""
    p = [np.array(q, float) for q in path]
    if len(p) < 3: return p
    out = []
    ext = [2 * p[0] - p[1]] + p + [2 * p[-1] - p[-2]]
    for i in range(1, len(ext) - 2):
        a, b_, c, d = ext[i - 1:i + 3]
        for k in range(n):
            t = k / n; out.append(.5 * (2 * b_ + (c - a) * t + (2 * a - 5 * b_ + 4 * c - d) * t * t + (3 * b_ - a - 3 * c + d) * t ** 3))
    return out + [p[-1]]


# --- moving parts, modelled at their pivots ------------------------------------------------------
def moving():
    out = {}
    def new(name): out[name] = b = Cab.__new__(Cab); B.__init__(b, name, 1); return b
    for name, mat in (('needle', 'bakelite'), ('needle_light', 'red')):
        b = new(name)  # unit radius, pointing up
        b.prism(mat, [(-.045, -.24), (.045, -.24), (.05, 0), (.012, .84), (-.012, .84), (-.05, 0)], -.02, .02); b.cyl('brass', .085, -.02, .06, 14, axis='z'); b.ball(mat, .07, (0, -.24, 0), 10, 5, 'z', .3)
    b = new('regulator')  # double-armed steam regulator, turns about z
    b.cyl('brass', .16, -.12, .1, 18, axis='z'); b.cyl('steel', .09, .1, .16, 6, axis='z')
    for s, l in ((-1, 1.02), (1, .52)):
        b.beam('steel', (0, 0, 0), (s * l * .55, 0, .06), .1, .13, .02); b.beam('steel', (s * l * .5, 0, .055), (s * l, 0, .2), .075, .1, .02)
        b.lathe('steel', [(.03, 0), (.05, .02), (.062, .12), (.056, .26), (.03, .32), (0, .33)], 14, (s * l, 0, .2), 'z')
    b = new('brake_steam')  # driver's brake valve handle, turns about y
    b.cyl('brass', .1, -.05, .08, 16); b.beam('brass', (0, .04, 0), (0, .1, .42), .07, .06, .015); b.lathe('mahogany', [(.03, 0), (.055, .05), (.05, .2), (.06, .28), (0, .32)], 14, (0, .1, .4)); b.ball('brass', .055, (0, .12, 0), 10, 6)
    b = new('reverser_wheel')  # screw reverser, turns about z
    b.ring('steel', .36, .035, (0, 0, 0), 32, 8, 'z'); b.cyl('brass', .09, -.16, .06, 14, axis='z')
    for k in range(4): a = TAU * k / 4 + .4; b.beam('steel', (0, 0, 0), (.35 * math.cos(a), .35 * math.sin(a), 0), .05, .035, .01)
    b.cyl('mahogany', .04, .03, .24, 12, (.36 * math.cos(.4), .36 * math.sin(.4), 0), 'z')
    b = new('pointer'); b.prism('red', [(-.03, 0), (0, -.09), (.03, 0), (.03, .05), (-.03, .05)], -.01, .015)
    b = new('cord')  # whistle pull, hangs from its origin
    for k in range(16):
        with b.at(0, -.03 - k * .055, 0, ry=(k % 2) * math.pi / 2): b.ring('brass', .024, .007, (0, 0, 0), 10, 4, 'z')
    b.lathe('mahogany', [(0, -1.16), (.045, -1.14), (.065, -1.06), (.045, -.96), (.02, -.9)], 14)
    b = new('level'); b.cyl('water', .026, 0, 1, 10)  # water in the gauge glass, scaled in y
    b = new('lantern')  # swings from its origin
    b.ring('iron', .1, .012, (0, -.1, 0), 16, 5, 'z'); b.lathe('brass', [(.2, -.34), (.17, -.28), (.07, -.2), (0, -.18)], 18)
    b.cyl('lamp', .075, -.66, -.4, 12); b.lathe('brass', [(0, -.86), (.19, -.86), (.2, -.8), (.15, -.72), (.1, -.7)], 18)
    for k in range(6): a = TAU * k / 6; b.beam('brass', (.15 * math.cos(a), -.72, .15 * math.sin(a)), (.17 * math.cos(a), -.32, .17 * math.sin(a)), .016)
    for y in (-.44, -.6): b.ring('brass', .16, .009, (0, y, 0), 18, 4)
    b = new('throttle_lever')  # desk lever, turns about x
    b.beam('steel', (0, 0, 0), (0, .5, 0), .05, .09, .012); b.lathe('bakelite', [(.03, .46), (.075, .52), (.085, .6), (.06, .68), (0, .7)], 18); b.beam('steel', (.05, .1, .03), (.05, .44, .03), .015); b.box('brass', (.05, .45, .05), (.03, .07, .06), .01)
    b = new('brake_lever')
    b.beam('steel', (0, 0, 0), (0, .48, 0), .05, .09, .012); b.cyl('redknob', .04, -.1, .1, 14, (0, .52, 0), 'x')
    for s in (-1, 1): b.ball('redknob', .046, (s * .1, .52, 0), 12, 6)
    b = new('reverser_key'); b.cyl('brass', .06, 0, .05, 16); b.beam('brass', (0, .05, .05), (0, .07, -.2), .05, .035, .01); b.ball('bakelite', .04, (0, .09, -.2), 10, 6)
    b = new('horn_handle'); b.beam('brass', (0, 0, 0), (0, .06, .26), .035, .03, .008); b.lathe('redknob', [(0, .02), (.05, .04), (.055, .1), (0, .14)], 14, (0, 0, .27))
    b = new('crank')  # tram controller handle, turns about y
    b.cyl('brass', .13, -.02, .1, 20); b.ball('brass', .1, (0, .1, 0), 16, 6, 'y', .5); b.beam('brass', (0, .06, 0), (0, .09, .44), .1, .06, .02); b.lathe('mahogany', [(.03, .08), (.06, .14), (.052, .3), (.065, .4), (0, .44)], 16, (0, 0, .44))
    b = new('brake_wheel'); b.ring('brass', .34, .032, (0, 0, 0), 32, 8); b.cyl('brass', .07, -.25, .06, 14)
    for k in range(5): a = TAU * k / 5; b.beam('brass', (0, 0, 0), (.34 * math.cos(a), 0, .34 * math.sin(a)), .045, .03, .008)
    b.lathe('mahogany', [(.03, .02), (.045, .08), (.04, .2), (0, .24)], 12, (.34, 0, 0))
    b = new('wiper'); b.cyl('iron', .04, -.05, .03, 10, axis='z'); b.beam('iron', (0, 0, 0), (0, .62, 0), .025, .02); b.box('rubber', (0, .55, -.02), (.02, .66, .035)); b.beam('iron', (.03, 0, 0), (.03, .5, 0), .012)
    b = new('board')  # frame of the live running board; the game paints the centre
    b.box('mahogany', (0, 0, -.05), (1, .5, .06), .02)
    for y in (-.245, .245): b.box('brass', (0, y, -.01), (1.04, .035, .06), .01)
    for x in (-.505, .505): b.box('brass', (x, 0, -.01), (.035, .52, .06), .01)
    return out


# --- steam ---------------------------------------------------------------------------------------
def steam_cab(kind):
    b = Cab(kind); F, X, ZF = 2.92, 2.48, 3.42  # floor height, half width, front wall
    b.info.update(eye=[-1.72, 6.42, 5.12], yaw=-.12, pitch=-.17, style='steam',
        tall=dict(eye=[-1.5, 6.5, 6.55], yaw=-.04, pitch=-.2), lean=dict(eye=[-3.3, 6.75, 4.6], yaw=-.05, pitch=-.1))
    b.planks('wood', -X, X, ZF, 7.0, F, 13)
    b.box('chequer', (0, F + .012, 4.45), (2.1, .024, 1.3), .008)
    for i in range(13):
        for j in range(8):
            with b.at(-.96 + i * .16, F + .026, 3.9 + j * .155, ry=.785 * (1 if (i + j) % 2 else -1)): b.box('chequer', (0, 0, 0), (.085, .012, .022))
    # side walls: matchboard dado, painted uppers, sliding lights
    zs, ys = [ZF, 3.7, 4.3, 4.42, 5.95, 6.78], [F, 4.86, 5.15, 6.62, 7.64]
    lights = [(3.7, 4.3), (4.42, 5.95)]
    for s in (-1, 1):
        b.grid(lambda m: 'mahogany' if m[1] < 4.86 else 'cabpaint', zs, ys, lambda z, y: (s * X, y, z), [(a, c, 5.15, 6.62) for a, c in lights], flip=s > 0)
        for k in range(17): b.box('mahogany', (s * (X - .012), 3.9, ZF + .1 + k * .2), (.03, 1.9, .186), .008)
        b.box('mahogany', (s * (X - .03), 4.88, 5.1), (.08, .1, 3.34), .02); b.box('mahogany', (s * (X - .03), 3.0, 5.1), (.06, .16, 3.34), .02)
        for i, (a, c) in enumerate(lights): b.side_glazing(s, X, a, c, 5.15, 6.62, glazed=not (s < 0 and i == 1))
        b.box('iron', (s * X, 7.6, 5.1), (.12, .1, 3.4), .02)
        b.tube('brass', smooth([(s * 2.4, 3.6, 6.86), (s * 2.34, 3.7, 6.9), (s * 2.34, 5.6, 6.9), (s * 2.4, 5.7, 6.86)]), .035, 8)
        b.box('blackplate', (s * X, 4.0, 6.92), (.08, 2.2, .3), .02)
    # roof boards on an arc, with carlines, a ventilator and conduit
    def roof(x, d=0): return 6.98 + (1.18 - d) * math.sqrt(max(0, 1 - (x / 2.98) ** 2))
    n = 26; xs = [-X + 2 * X * k / n for k in range(n + 1)]
    for k, (x0, x1) in enumerate(zip(xs, xs[1:])):
        g = .008; b.face('cabpaint', [(x0 + g, roof(x0 + g), ZF), (x1 - g, roof(x1 - g), ZF), (x1 - g, roof(x1 - g), 7.3), (x0 + g, roof(x0 + g), 7.3)])
        b.face('trim', [(x1 - g, roof(x1) + .012, ZF), (x1 + g, roof(x1) + .012, ZF), (x1 + g, roof(x1) + .012, 7.3), (x1 - g, roof(x1) + .012, 7.3)])
    b.face('iron', [(-3, 8.3, ZF - .1), (3, 8.3, ZF - .1), (3, 8.3, 7.4), (-3, 8.3, 7.4)])
    for z in (3.5, 4.75, 6.0, 7.24): b.tube('mahogany', [(x, roof(x) - .035, z) for x in xs], .055, 6)
    b.box('mahogany', (0, 8.1, 5.4), (1.3, .08, 1.0), .02); b.box('blackplate', (0, 8.06, 5.4), (1.1, .03, .8)); b.box('brass', (0, 8.02, 5.72), (.3, .04, .05), .01)
    for k in range(7): b.box('iron', (0, 8.04, 5.08 + k * .1), (1.04, .015, .03))
    # spectacle plate, cut round two tall windows that follow the firebox
    wins = [(-2.4, -.74, 5.24, 7.5), (.74, 2.4, 5.24, 7.5)]
    us = sorted({-X, -2.4, -1.98, -1.57, -1.15, -.74, -.37, 0, .37, .74, 1.15, 1.57, 1.98, 2.4, X})
    def spec(u, v): return (u, F + (5.24 - F) * v if v <= 1 else 5.24 + 2.26 * (v - 1) if v <= 2 else 7.5 + (roof(u) - 7.5) * (v - 2), ZF)
    b.grid('cabpaint', us, [0, 1, 2, 3], spec, [(a, c, 1, 2) for a, c, *_ in wins])
    for a, c, y0, y1 in wins:
        for x in (a, c): b.box('brass', (x, (y0 + y1) / 2, ZF + .02), (.07, y1 - y0 + .1, .1), .015)
        for y in (y0, y1): b.box('brass', (c / 2 + a / 2, y, ZF + .02), (c - a + .07, .07, .1), .015)
        b.box('mahogany', (c / 2 + a / 2, y0 - .06, ZF + .1), (c - a + .16, .06, .2), .015)
        b.bolts([(x, y0 + .12 + k * (y1 - y0 - .24) / 5, ZF + .068) for x in (a, c) for k in range(6)], .016, 'brass')
        b.glass.face('cabglass', [(a, y0, ZF), (c, y0, ZF), (c, y1, ZF), (a, y1, ZF)])
    # the boiler passes through the plate, so its curve trims the inner corner of each window
    c = 2.17 if kind == 'steam' else 2.33
    with b.at(0, 5.0, ZF - .012):
        n = 48; b.face('enamel', [(c * math.cos(TAU * k / n), c * math.sin(TAU * k / n), 0) for k in range(n)])
    b.ring('brass', c, .03, (0, 5.0, ZF - .005), 64, 8, 'z')
    # lagging plate: a riveted angle ring, a polished band and radial seams
    b.ring('iron', c - .13, .035, (0, 5.0, ZF - .004), 64, 6, 'z'); b.ring('brass', c - .3, .014, (0, 5.0, ZF), 64, 6, 'z')
    b.bolts([((c - .13) * math.cos(a), 5.0 + (c - .13) * math.sin(a), ZF + .03) for a in (math.pi * (k + .5) / 40 for k in range(40))], .02, 'brass')
    for k in range(1, 8): a = math.pi * k / 8; b.beam('iron', (1.3 * math.cos(a), 5.0 + 1.3 * math.sin(a), ZF), ((c - .32) * math.cos(a), 5.0 + (c - .32) * math.sin(a), ZF), .03)
    # backhead: riveted steel, domed top
    def outline(k): return [(k * 1.62, F), (k * 1.7, 3.6), (k * 1.78, 4.4), (k * 1.8, 5.0)] + [(k * 1.8 * math.cos(math.pi * i / 20), 5.0 + k * 1.8 * math.sin(math.pi * i / 20)) for i in range(1, 20)] + [(-k * 1.8, 5.0), (-k * 1.78, 4.4), (-k * 1.7, 3.6), (-k * 1.62, F)]
    Z = 3.9
    big, small = outline(.74), outline(.70)
    b.prism('enamel', big, ZF - .02, Z - .07, caps=False)
    loops = [[(x, y, Z - .07) for x, y in big], [(x, y, Z - .015) for x, y in outline(.725)], [(x, y, Z) for x, y in small]]
    b.loft('enamel', loops, along=[0, .05, .1])
    # face is a ring of quads around the firehole so the opening is real
    hole = [(.52 * math.cos(math.pi * (i / 18) * 2 - math.pi / 2), 3.86 + .34 * math.sin(math.pi * (i / 18) * 2 - math.pi / 2)) for i in range(18)]
    def resample(poly, n, c):
        out = []
        for i in range(n):
            a = TAU * i / n - math.pi / 2; d = np.array([math.cos(a), math.sin(a)]); best = 9
            for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
                e = np.array([x1 - x0, y1 - y0]); m = np.array([d, -e]).T
                if abs(np.linalg.det(m)) < 1e-9: continue
                t, u = np.linalg.solve(m, np.array([x0 - c[0], y0 - c[1]]))
                if t > 0 and -1e-6 <= u <= 1 + 1e-6: best = min(best, t)
            out.append((c[0] + d[0] * best, c[1] + d[1] * best))
        return out
    n = 72; outer = resample(small, n, (0, 3.86)); inner = [(.52 * math.cos(TAU * i / n - math.pi / 2), 3.86 + .34 * math.sin(TAU * i / n - math.pi / 2)) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n; mid = lambda k: ((outer[k][0] + inner[k][0]) / 2, (outer[k][1] + inner[k][1]) / 2)
        b.face('enamel', [(*inner[i], Z), (*outer[i], Z), (*outer[j], Z), (*inner[j], Z)])
        b.face('iron', [(*inner[j], Z), (*inner[j], Z - .4), (*inner[i], Z - .4), (*inner[i], Z)][::-1])
    b.face('ember', [(x * 1.2, 3.86 + (y - 3.86) * 1.2, Z - .4) for x, y in inner])
    for k in range(26): b.ball('ember' if k % 3 else 'coal', .07 + .05 * b.rng.random(), (b.rng.uniform(-.42, .42), 3.6 + .05 * b.rng.random(), Z - .32 + .2 * b.rng.random()), 6, 4)
    b.tube('iron', [(x, y, Z + .02) for x, y in inner] + [(*inner[0], Z + .02)], .05, 8)
    for i in range(0, n, 6): b.bolt(inner[i][0] * 1.16, 3.86 + (inner[i][1] - 3.86) * 1.2, Z, .026)
    edge = resample(outline(.665), 46, (0, 4.6))
    b.bolts([(x, y, Z) for x, y in edge], .034, 'iron')
    for x in (-.96, -.72, .72, .96):
        for y in (3.2, 3.5, 4.1, 4.4, 4.7): b.bolt(x, y, Z, .024, 'iron')
    # sliding firehole doors, part open, on their rail
    for y in (3.44, 4.28): b.box('steel', (0, y, Z + .09), (1.9, .05, .07), .01)
    for s in (-1, 1):
        b.box('blackplate', (s * .66, 3.86, Z + .1), (.62, .76, .06), .03); b.box('blackplate', (s * .66, 3.86, Z + .15), (.44, .5, .05), .05)
        for y in (3.6, 4.12):
            for x in (.44, .88): b.bolt(s * x, y, Z + .13, .022)
        b.beam('steel', (s * .5, 4.3, Z + .16), (s * .12, 4.42, Z + .2), .05, .04, .01)
    b.beam('steel', (0, 4.4, Z + .2), (.5, 4.62, Z + .42), .05, .05, .01); b.ball('steel', .055, (.52, 4.63, Z + .44), 10, 6)
    b.box('iron', (0, 3.36, Z + .22), (1.3, .05, .42), .015)  # deflector sill
    # warming shelf with the crew's tea
    b.box('blackplate', (0, 4.86, Z + .2), (1.5, .045, .42), .012)
    for x in (-.62, 0, .62): b.beam('iron', (x, 4.84, Z + .36), (x, 4.62, Z + .02), .04)
    b.tube('brass', [(-.74, 4.86, Z + .4), (-.74, 4.98, Z + .4), (.74, 4.98, Z + .4), (.74, 4.86, Z + .4)], .015, 6)
    b.lathe('enamelware', [(0, 4.885), (.13, 4.885), (.145, 5.0), (.12, 5.12), (.06, 5.16)], 18, (.36, 0, Z + .2)); b.lathe('enamelware', [(.075, 5.155), (.05, 5.18), (0, 5.19)], 14, (.36, 0, Z + .2)); b.ball('bakelite', .022, (.36, 5.2, Z + .2), 8, 5)
    b.tube('enamelware', smooth([(.48, 4.95, Z + .2), (.56, 5.02, Z + .22), (.6, 5.1, Z + .23)]), .02, 6); b.tube('bakelite', smooth([(.24, 5.08, Z + .2), (.16, 5.05, Z + .2), (.17, 4.94, Z + .2), (.23, 4.93, Z + .2)]), .014, 6)
    b.lathe('enamelware', [(0, 4.885), (.055, 4.885), (.06, 4.99), (.052, 4.99), (.05, 4.91), (0, 4.91)], 16, (.02, 0, Z + .24)); b.ring('red', .058, .006, (.02, 4.99, Z + .24), 16, 4); b.ring('enamelware', .035, .008, (.09, 4.94, Z + .24), 10, 5, 'z')
    b.lathe('copper', [(0, 4.885), (.11, 4.885), (.11, 4.98), (.03, 5.07), (.02, 5.1)], 16, (-.42, 0, Z + .2)); b.tube('copper', smooth([(-.42, 5.08, Z + .2), (-.5, 5.17, Z + .22), (-.62, 5.2, Z + .26)]), .01, 5)
    b.box('cloth', (-.14, 4.9, Z + .22), (.2, .035, .26), .012); b.box('red', (-.14, 4.88, Z + .42), (.19, .14, .015), .005)
    # regulator quadrant, straight above the shelf
    ry_, rz_ = 5.62, Z + .12
    b.cyl('brass', .24, Z - .01, Z + .08, 22, (0, ry_, 0), 'z'); b.bolts([(.19 * math.cos(TAU * k / 8), ry_ + .19 * math.sin(TAU * k / 8), Z + .08) for k in range(8)], .02)
    arc = [(-.98 * math.cos(a), ry_ + .98 * math.sin(a), Z + .1) for a in np.linspace(-.42, .5, 12)]
    b.tube('brass', arc, .022, 6)
    for p in arc[::1]: b.beam('brass', p, (p[0] * 1.05, ry_ + (p[1] - ry_) * 1.05, p[2]), .012)
    b.part('regulator', 'throttle', 0, ry_, Z + .2, axis='z', span=[-.36, .42], reach=1.0)
    b.label('REGULATOR', -.42, ry_ - .28, Z + .03, .34)
    # gauge glasses with protectors, cocks and drains
    for s in (-1, 1):
        x = s * .8
        for y in (5.02, 5.86): b.cyl('brass', .05, Z - .02, Z + .2, 10, (x, y, 0), 'z'); b.box('brass', (x, y, Z + .17), (.12, .14, .12), .03); b.beam('brass', (x + s * .05, y, Z + .17), (x + s * .19, y - .08, Z + .19), .03); b.ball('mahogany', .03, (x + s * .2, y - .085, Z + .19), 8, 5)
        b.cyl('enamelware', .008, 5.1, 5.8, 6, (x, 0, Z + .13))
        b.glass.cyl('cabglass', .036, 5.08, 5.8, 12, (x, 0, Z + .17), caps=False)
        b.part('level', 'water', x, 5.09, Z + .17, side=s)
        for q in (-.075, .075): b.box('brass', (x + q, 5.44, Z + .17), (.018, .76, .13), .004)
        b.pipe([(x, 4.96, Z + .17), (x, 4.7, Z + .15), (x * 1.06, 4.3, Z + .08), (x * 1.08, 3.3, Z + .08), (x * 1.08, F, Z + .08)], .02)
    # steam manifold across the top: pipes to everything, each with its valve
    b.cyl('brass', .1, -1.02, 1.02, 16, (0, 6.24, Z + .12), 'x')
    for s in (-1, 1): b.ball('brass', .12, (s * 1.02, 6.24, Z + .12), 14, 7, 'x', .7)
    b.cyl('brass', .13, Z - .02, Z + .1, 14, (0, 6.24, 0), 'z')
    b.lathe('brass', [(.09, 6.3), (.06, 6.42), (.05, 6.6)], 14, (0, 0, Z + .12))
    tops = [(-.86, -1.24, 'HEATING'), (-.52, -1.12, 'BLOWER'), (-.18, -1.0, 'SAND'), (.18, 1.0, 'COMPRESSOR'), (.52, 1.12, 'INJECTOR'), (.86, 1.24, 'INJECTOR')]
    for i, (x, xp, name) in enumerate(tops):
        b.cyl('brass', .045, 6.06, 6.24, 10, (x, 0, Z + .12)); b.box('brass', (x, 6.05, Z + .12), (.13, .13, .13), .035)
        b.handwheel(x, 6.24, Z + .42, .1, 'redknob' if i in (1, 4, 5) else 'bakelite', stem=.3); b.label(name, x, 6.41, Z + .2, .27)
        b.pipe([(x, 6.0, Z + .12), (x, 5.96 - .03 * i, Z + .1), (xp * .97, 5.72, Z + .04), (xp, 5.2, Z + .05), (xp * 1.02, 4.4, Z + .05), (xp * 1.02, F, Z + .05)] if abs(x) > .4 else [(x, 6.0, Z + .12), (x * 1.3, 5.93, Z + .07), (xp * 1.0, 5.86, Z + .02), (xp * 1.18, 5.0, Z + .02), (xp * 1.2, F, Z + .02)], .034 + .01 * (i in (4, 5)), 'copper', (0,))
        for y in (3.3, 4.2, 5.0): b.clip(xp * 1.03, y, Z + .05, .05)
    # pressure gauges stand on brackets above the manifold
    for x, c, d, r in ((-.42, 1, 'boiler', .27), (.42, 4, 'chest', .23), (0, 10, 'heating', .13)):
        b.beam('brass', (x, 6.3, Z + .1), (x, 6.62, Z + .16), .05, .05, .01); b.gauge(c, d, x, 6.84 if x else 6.74, Z + .24, r, rx=.12)
        b.pipe([(x + r * .5, 6.62, Z + .16), (x + r * 1.0, 6.5, Z + .1), (x + r * .8, 6.36, Z + .1), (x + r * .3, 6.32, Z + .12)], .012)
    # siphon coils and lubricator on the fireman's side
    b.box('brass', (1.62, 4.62, Z + .06), (.46, .4, .34), .04); b.box('enamel', (1.62, 4.85, Z + .06), (.5, .05, .38), .015)
    for k in range(4):
        x = 1.46 + k * .11; b.cyl('brass', .025, 4.87, 4.93, 8, (x, 0, Z + .06)); b.glass.cyl('cabglass', .024, 4.93, 5.08, 10, (x, 0, Z + .06)); b.cyl('water', .009, 4.93, 5.02, 6, (x, 0, Z + .06)); b.cyl('brass', .028, 5.08, 5.13, 8, (x, 0, Z + .06))
        b.pipe([(x, 5.13, Z + .06), (x, 5.26, Z + .03), (x + .1, 5.24 + k * .02, ZF + .12), (2.3, 4.96 + k * .05, ZF + .08)], .011)
    b.handwheel(1.9, 4.62, Z + .06, .08, 'bakelite', ry=math.pi / 2, stem=.1)
    # injectors low on each side
    for s in (-1, 1):
        x = s * 1.72
        b.cyl('brass', .1, 3.5, 4.0, 14, (x, 0, Z)); b.cyl('brass', .14, 3.66, 3.76, 6, (x, 0, Z)); b.cyl('brass', .13, 3.5, 3.55, 14, (x, 0, Z)); b.cyl('brass', .13, 3.95, 4.0, 14, (x, 0, Z))
        b.pipe([(x, 4.0, Z), (x, 4.15, Z), (x + s * .24, 4.24, Z - .12), (x + s * .46, 4.24, ZF + .1)], .055); b.pipe([(x, 3.5, Z), (x, F, Z)], .055)
        b.handwheel(x - s * .02, 3.84, Z + .24, .09, 'redknob', stem=.16)
    # driver's instruments, below the forward window
    b.box('mahogany', (-1.88, 4.86, ZF + .06), (1.1, .74, .08), .02); b.box('mahogany', (-1.88, 4.86, ZF + .1), (1.02, .66, .04), .015)
    b.gauge(0, 'speed', -2.12, 4.9, ZF + .19, .25); b.gauge(2, 'pipe', -1.64, 5.0, ZF + .19, .155); b.gauge(3, 'cylinder', -1.6, 4.65, ZF + .19, .105)
    b.gauge(9, 'clock', 2.16, 4.5, ZF + .1, .14)
    b.gauge(11, 'altitude', 2.16, 4.94, ZF + .1, .17)
    # brake column
    b.lathe('iron', [(.22, F), (.2, F + .06), (.09, F + .16), (.07, 4.2), (.1, 4.3)], 18, (-1.38, 0, 4.42)); b.lathe('brass', [(.09, 4.28), (.17, 4.32), (.18, 4.44), (.12, 4.5), (.05, 4.52)], 20, (-1.38, 0, 4.42))
    b.part('brake_steam', 'brake', -1.38, 4.56, 4.42, axis='y', span=[-1.1, .7], reach=.45); b.label('BRAKE', -1.38, 4.39, 4.605, .22)
    b.pipe([(-1.3, 4.36, 4.3), (-1.2, 4.3, 4.16), (-1.3, 4.0, 4.0), (-1.4, 3.4, 3.96), (-1.42, F, 3.96)], .035)
    # screw reverser with its scale
    b.box('iron', (-2.12, 4.02, 4.2), (.3, 2.1, .34), .03); b.box('brass', (-2.12, 4.24, 4.41), (.2, .5, .03), .01)
    b.part('reverser_wheel', 'reverser', -2.12, 3.95, 4.62, axis='z'); b.cyl('steel', .05, 4.3, 4.6, 10, (-2.12, 3.95, 0), 'z')
    b.box('brass', (-2.12, 5.08 - .62, 4.3), (.42, .05, .24), .01)
    for k in range(9): b.box('bakelite', (-2.28 + k * .04, 4.489, 4.36), (.006, .004, .06 if k % 4 else .1))
    b.part('pointer', 'cutoff', -2.12, 4.53, 4.4, travel=.15)
    b.label('REVERSER', -2.12, 4.36, 4.43, .19)
    # whistle cord and sanding levers
    b.beam('brass', (-1.2, 7.5, 4.27), (-1.2, 8.0, 4.27), .05); b.tube('brass', [(-1.2, 7.56, ZF), (-1.2, 7.56, 4.32)], .018, 6); b.part('cord', 'horn', -1.2, 7.54, 4.3, s=.62)
    for k, name in enumerate(('DAMPER', 'SAND')):
        x = 1.1 + k * .24; b.box('iron', (x, F + .06, 4.5), (.1, .1, .5), .01); b.beam('steel', (x, F + .08, 4.5), (x, F + .92, 4.62 - k * .2), .05, .07, .01); b.ball('redknob', .06, (x, F + .96, 4.625 - k * .205), 12, 7); b.label(name, x, F + .13, 4.76, .2)
    # seats, fire irons, coal and shovel
    for s in (-1, 1): b.seat(s * 1.84, 4.62, 6.02, F, arms=False)
    b.box('blackplate', (0, 3.85, 6.98), (4.9, 1.9, .08), .02)
    for x in (-1.6, -.8, .8, 1.6): b.box('iron', (x, 3.85, 6.93), (.07, 1.86, .05), .01)
    b.box('iron', (0, 3.24, 6.9), (1.1, .5, .05), .02); b.box('iron', (0, 3.53, 6.88), (1.2, .06, .08), .01)
    for k in range(150):
        x = b.rng.uniform(-2.2, 2.2); d = b.rng.random(); b.ball('coal', .09 + .13 * b.rng.random(), (x, 4.72 + d * .55 - .08 * abs(x), 7.05 + d * .75), 5, 4)
    b.box('coal', (0, 4.66, 7.5), (4.8, .5, .9), .1)
    for k in range(44): b.ball('coal', .025 + .06 * b.rng.random() ** 2, (b.rng.gauss(0, .5), F + .03, 6.72 - abs(b.rng.gauss(0, .22))), 5, 4)
    with b.at(.95, F, 6.5, rx=.36, rz=-.1):
        b.tube('wood', [(0, .55, 0), (0, 1.9, 0)], .032, 8); b.cyl('wood', .032, -.13, .13, 8, (0, 1.95, 0), 'x')
        b.prism('steel', [(-.2, .02), (.2, .02), (.21, .42), (.05, .58), (-.05, .58), (-.21, .42)], -.02, .01); b.beam('steel', (0, .5, .02), (0, .72, 0), .06, .04)
    b.tube('steel', [(1.2, 7.2, 4.0), (1.2, 7.2, 7.0)], .022, 6); b.tube('steel', [(1.38, 7.12, 4.0), (1.38, 7.12, 7.0)], .022, 6)
    b.ring('steel', .09, .022, (1.2, 7.2, 3.92), 12, 6); b.beam('steel', (1.38, 7.12, 4.0), (1.56, 7.06, 3.98), .04)
    for z in (4.75, 6.0): b.tube('iron', [(1.1, 7.55, z), (1.1, 7.06, z), (1.5, 7.02, z), (1.5, 7.5, z)], .018, 5)
    # lantern, paperwork, coat and odds and ends
    b.tube('iron', [(.55, 8.1, 5.0), (.55, 7.95, 5.0)], .02, 6); b.part('lantern', 'swing', .55, 7.98, 5.0)
    b.bulbs = [(.55, 7.44, 5.0)]
    with b.at(0, 4.2, 6.92, ry=math.pi): b.box('brass', (0, 0, 0), (.98, .5, .03), .01); b.art(12, .94, .46, (0, 0, 1, .5), .0165)
    b.info['board'] = {'matrix': b.matrix(-1.47, 6.0, ZF + .08), 'width': .672}; b.part('board', None, -1.47, 6.0, ZF + .06, s=.7)
    with b.at(0, 7.72, ZF + .05): b.box('brass', (0, 0, 0), (1.12, .58, .03), .01); b.art(12, 1.08, .54, (0, .5, 1, 1), .0165)
    with b.at(X - .05, 4.3, 5.1, ry=-math.pi / 2):
        b.box('mahogany', (0, 0, .01), (.66, .72, .03), .01); b.art(14, .58, .64, z=.03); b.box('brass', (0, .33, .04), (.16, .06, .03), .008)
    with b.at(-X + .05, 4.3, 5.1, ry=math.pi / 2):
        b.box('brass', (0, 0, .01), (.86, .44, .03), .01); b.art(12, .82, .4, (0, .5, 1, 1), .03)
    b.box('cloth', (2.36, 6.3, 6.62), (.16, .9, .34), .06); b.box('cloth', (2.33, 5.76, 6.62), (.2, .5, .42), .07); b.ball('brass', .03, (2.4, 6.8, 6.62), 8, 5)
    b.lathe('cloth', [(.17, 6.86), (.19, 6.92), (.16, 7.0), (0, 7.02)], 16, (-2.3, 0, 6.62)); b.box('bakelite', (-2.18, 6.87, 6.62), (.16, .02, .26), .008)
    b.cyl('red', .17, F + .02, F + .46, 18, (2.18, 0, 6.72), r2=.23, caps=False); b.ring('steel', .23, .015, (2.18, F + .46, 6.72), 18, 5); b.cyl('sand', .2, F + .3, F + .4, 18, (2.18, 0, 6.72)); b.tube('steel', smooth([(1.95, F + .46, 6.72), (2.05, F + .72, 6.72), (2.31, F + .72, 6.72), (2.41, F + .46, 6.72)]), .012, 5)
    b.extinguisher(-2.28, 3.2, 6.72)
    b.box('leather', (2.26, 3.24, 5.36), (.3, .46, .58), .06); b.box('leather', (2.1, 3.36, 5.36), (.04, .3, .54), .015); b.box('brass', (2.075, 3.25, 5.36), (.02, .06, .06), .005)
    full = tr.steam(kind); f = B('front'); f.faces = [q for i, q in enumerate(full.faces) if not full.cab[0] <= i < full.cab[1] and min(p[2] for p in q[1]) < 3.3]
    return b, f


# --- streamliner, mail motor and tram --------------------------------------------------------------
RAIL = {
    'streamline': dict(back=-.35, driver=-.47, ceiling=6.35, wall='cabpaint', dado='enamel', trim='steel', desk='enamel', floor='rubber', side=[(-2.08, -.72, 3.98, 5.5)]),
    'mail': dict(back=-3.55, driver=0, ceiling=6.5, wall='cabpaint', dado='mahogany', trim='brass', desk='mahogany', floor='wood', side=[(-5.66, -4.74, 3.86, 5.26)]),
    'tram': dict(back=-2.35, driver=0, ceiling=6.55, wall='wood', dado='mahogany', trim='brass', desk='mahogany', floor='wood', side=[(-5.66, -4.74, 3.86, 5.26), (-4.0, -2.6, 3.95, 5.55)]),
}


def rail_cab(kind):
    c = RAIL[kind]; b = Cab(kind); F, X, T, D = 2.1, 2.46, c['trim'], c['driver']
    outer = tr.railcar(kind); yl, yh, panes, back, top = outer.sill, outer.head, outer.panes, c['back'], c['ceiling']
    def skin(x, y, inset=.13):
        x = max(-X, min(X, x))
        if yl < y < yh: t = (y - yl) / (yh - yl); z = outer.surf(x, yl) * (1 - t) + outer.surf(x, yh) * t  # flat glass
        else: z = outer.surf(x, y)
        return min(back - .3, z + inset)
    zf = skin(D, yl)
    b.info.update(eye=[D, 5.14 if kind != 'streamline' else 4.95, zf + 1.78], yaw=0, pitch=-.24, style=kind)
    # front wall and windscreen
    us = sorted({-X, X, *[-X + 2 * X * k / 34 for k in range(35)], *[v for p in panes for v in p]})
    vs = sorted({F, 2.7, 3.2, 3.7, yl, *[yl + (yh - yl) * k / 6 for k in range(7)], *[yh + (top - yh) * k / 5 for k in range(6)]})
    b.grid(lambda m: c['dado'] if m[1] < yl else c['wall'], us, vs, lambda x, y: (x, y, skin(x, y)), [(a, d, yl, yh) for a, d in panes])
    for a, d in panes:
        xs = [a + (d - a) * k / 8 for k in range(9)]
        rim = [(x, yl, skin(x, yl) + .02) for x in xs] + [(d, yl + (yh - yl) * k / 6, skin(d, yl + (yh - yl) * k / 6) + .02) for k in range(1, 7)] + [(x, yh, skin(x, yh) + .02) for x in xs[::-1][1:]] + [(a, yh - (yh - yl) * k / 6, skin(a, yh - (yh - yl) * k / 6) + .02) for k in range(1, 7)]
        b.tube(T, rim, .042, 8, closed=True); b.tube('rubber', [(x, y, z - .05) for x, y, z in rim], .035, 6, closed=True)
        b.bolts([(p[0], p[1], p[2] + .036) for p in rim[::3]], .012, T)
        for x0, x1 in zip(xs, xs[1:]):
            for k in range(6):
                y0, y1 = yl + (yh - yl) * k / 6, yl + (yh - yl) * (k + 1) / 6
                b.glass.face('cabglass', [(x0, y0, skin(x0, y0, .07)), (x1, y0, skin(x1, y0, .07)), (x1, y1, skin(x1, y1, .07)), (x0, y1, skin(x0, y1, .07))])
        mx = (a + d) / 2
        lean = math.atan2(skin(mx, yh) - skin(mx, yl), yh - yl)
        b.part('wiper', 'wiper', mx, yl + .03, skin(mx, yl) - .1, rx=lean, s=min(1.1, (yh - yl) / 1.08))
    # side walls, meeting the nose row by row
    holes = c['side']
    for s in (-1, 1):
        zz = sorted({back, *[v for h in holes for v in h[:2]], *[back - k * .45 for k in range(1, 14)]}); yy = sorted({F, 3.7, *[v for h in holes for v in h[2:]], 5.0, 5.9, top})
        front = {y: skin(s * X, y) for y in yy}
        for y0, y1 in zip(yy, yy[1:]):
            row = [None] + [z for z in zz if z > max(front[y0], front[y1]) + .02]
            for z0, z1 in zip(row, row[1:]):
                a0, a1 = (front[y0], front[y1]) if z0 is None else (z0, z0)
                if z0 is not None and any(h[0] < (z0 + z1) / 2 < h[1] and h[2] < (y0 + y1) / 2 < h[3] for h in holes): continue
                q = [(s * X, y0, a0), (s * X, y0, z1), (s * X, y1, z1), (s * X, y1, a1)]
                b.face(c['dado'] if (y0 + y1) / 2 < 3.8 else c['wall'], q[::-1] if s < 0 else q)
        b.tube(c['wall'], [(s * (X - .02), y, skin(s * X, y) + .03) for y in vs if y >= 3.6], .1, 10)  # cove over the joint
        z0 = max(front.values()) + .1 if kind != 'streamline' else front[3.7] + .1
        for h in holes: b.side_glazing(s, X, *h, mat=T)
        L = back - z0; mid = (back + z0) / 2
        b.box(T, (s * (X - .02), 3.7, mid), (.06, .07, L), .015); b.box(c['dado'], (s * (X - .03), F + .1, mid), (.06, .2, L), .015)
        n = int(L / .28)
        for k in range(n):
            z = z0 + (k + .5) * L / n
            if kind == 'streamline': b.box('steel', (s * (X - .012), 3.52 - .0 * k, z), (.03, .02, L / n))
            else: b.box('mahogany', (s * (X - .018), 2.95, z), (.04, 1.4, L / n - .04), .015)
        b.tube(T, smooth([(s * 2.42, 3.9, back - .22), (s * 2.32, 4.0, back - .22), (s * 2.32, 5.4, back - .22), (s * 2.42, 5.5, back - .22)]), .03, 8)
        b.box(T, (s * (X - .03), 5.86, mid), (.08, .06, L), .015)
        b.box('cabpaint', (s * (X - .08), top - .06, mid), (.24, .2, L), .08)
    # ceiling: tongue and groove, dome light, ventilator, grab rail
    n = 18
    for k in range(n):
        x0, x1 = -X + 2 * X * k / n, -X + 2 * X * (k + 1) / n; g = .008
        b.face('cabpaint', [(x0 + g, top, skin(x0 + g, top)), (x1 - g, top, skin(x1 - g, top)), (x1 - g, top, back), (x0 + g, top, back)])
        b.face('trim', [(x1 - g, top + .012, skin(x1, top)), (x1 + g, top + .012, skin(x1, top)), (x1 + g, top + .012, back), (x1 - g, top + .012, back)])
    b.face('iron', [(-3, top + .08, zf - 1), (3, top + .08, zf - 1), (3, top + .08, back), (-3, top + .08, back)])
    zl = (skin(0, top) + back) / 2
    b.lathe(T, [(0, top), (.3, top), (.29, top - .05), (.24, top - .06)][::-1], 24, (0, 0, zl)); b.lathe('lamp', [(0, top - .16), (.12, top - .14), (.21, top - .08), (.24, top - .04)], 20, (0, 0, zl))
    for x in (-1.5, 1.5):
        b.box(T, (x, top - .02, zl), (.62, .04, .4), .01)
        for k in range(6): b.box('iron', (x, top - .045, zl - .14 + k * .056), (.54, .012, .025))
    # rear bulkhead with a glazed door, line diagram, cupboards
    b.grid(lambda m: c['dado'] if m[1] < 3.7 else c['wall'], [-X, -.62, .62, X], [F, 3.7, 5.5, top], lambda x, y: (x, y, back), [(-.62, .62, F, 5.5)], flip=True)
    with b.at(0, F, back + .02, ry=math.pi):
        b.box('door', (0, 1.7, 0), (1.32, 3.44, .08), .02); b.box('mahogany', (0, .75, .05), (.86, 1.0, .03), .02); b.box(T, (0, 2.45, .045), (.9, 1.24, .05), .02);
        with b.at(0, 1.9, .074): b.pane(.78, 1.1, z=0)
        b.cyl(T, .045, .04, .13, 12, (.46, 1.62, 0), 'z'); b.beam(T, (.46, 1.62, .12), (.3, 1.62, .13), .04, .03, .01); b.box(T, (.46, 1.5, .045), (.1, .34, .015), .005); b.box(T, (0, .2, .05), (1.1, .3, .015), .005)
        for q in (-.66, .66): b.box(T, (q, 1.75, .02), (.1, 3.5, .12), .02)
        b.box(T, (0, 3.52, .02), (1.42, .1, .12), .02)
        with b.at(0, 3.85, .03): b.box('brass', (0, 0, 0), (.98, .48, .03), .01); b.art(12, .94, .44, (0, 0, 1, .5), .0165)
        with b.at(1.52, 2.75, 0): b.box('mahogany', (0, 0, .01), (1.0, 1.0, .05), .02); b.art(15, .92, .92, z=.037)
        with b.at(1.52, 1.06, .16):  # electrical cupboard
            b.box('enamel', (0, 0, 0), (1.1, 1.5, .34), .03); b.box('enamel', (0, 0, .175), (.98, 1.38, .03), .02); b.box(T, (.4, 0, .2), (.05, .18, .04), .01); b.art(13, .3, .075, (.504, .752, .996, .873), .195)
            for y in (-.5, .5): b.box(T, (-.5, y, .19), (.06, .16, .03), .008)
            for k in range(7): b.box('iron', (0, .32 + k * .045, .192), (.5, .014, .01))
        if kind == 'mail':  # sorting frame with letters
            with b.at(-1.52, 2.5, .2):
                for k in range(6): b.box('mahogany', (0, -1.4 + k * .52, 0), (1.5, .04, .42), .008)
                for k in range(6): b.box('mahogany', (-.75 + k * .3, -.1, 0), (.03, 2.64, .42), .008)
                for i in range(5):
                    for j in range(5):
                        for q in range(b.rng.randrange(1, 5)):
                            with b.at(-.6 + i * .3 + b.rng.uniform(-.03, .03), -1.36 + j * .52, .06 + b.rng.uniform(-.04, .04), rz=b.rng.uniform(-.12, .12)): b.box(['cream', 'enamelware', 'canvas', 'cream'][q % 4], ((q - 1.5) * .04, .15, 0), (.022, .27, .3))
            b.ball('canvas', .34, (-1.0, .3, .72), 12, 8, 'y', .85); b.cyl('canvas', .12, .5, .72, 10, (-1.0, 0, .72)); b.ring('fencewood', .13, .02, (-1.0, .6, .72), 10, 5)
        else:
            with b.at(-1.52, 2.75, 0): b.box('mahogany', (0, 0, .01), (.8, .9, .04), .015); b.art(14, .72, .8, z=.032); b.box('brass', (0, .42, .05), (.18, .07, .03), .01)
            with b.at(-1.52, 1.75, .03): b.box('brass', (0, 0, 0), (.9, .44, .03), .01); b.art(12, .86, .4, (0, .5, 1, 1), .0165)
            for k in range(3): b.beam('brass', (-1.2 - k * .3, 2.05, .02), (-1.2 - k * .3, 2.05, .14), .03); b.ball('brass', .035, (-1.2 - k * .3, 2.06, .15), 8, 5)
            b.box('cloth', (-1.5, 1.5, .16), (.4, 1.0, .18), .08)
    b.extinguisher(2.2, F + .05, back - .3)
    # floor and pedals
    b.planks(c['floor'], -X, X, zf - .3, back + .12, F, 14)
    b.box('chequer', (D, F + .015, zf + 1.05), (1.5, .03, .9), .01)
    for i in range(9):
        for j in range(5):
            with b.at(D - .64 + i * .16, F + .033, zf + .74 + j * .155, ry=.785 * (1 if (i + j) % 2 else -1)): b.box('chequer', (0, 0, 0), (.085, .012, .022))
    # desk: kneehole cabinet, raked top, binnacle under the glass
    depth, yd = .98, 3.62
    ze = zf + depth
    def fz(x, y): return skin(x, y) - .02
    xs = [-2.4 + 4.8 * k / 24 for k in range(25)]
    lip = .24 if kind == 'streamline' else .12
    def edge(x): return ze + lip * (abs(x) / 2.4) ** 2.2 * 1.6
    yb = yl - .06
    def lean(x): return edge(x) - .52  # where the binnacle meets the desk top
    rows = [lambda x: (x, F, edge(x) - .42), lambda x: (x, yd - .2, edge(x) - .2), lambda x: (x, yd - .16, edge(x) - .02), lambda x: (x, yd - .1, edge(x)), lambda x: (x, yd - .04, edge(x) - .03), lambda x: (x, yd, lean(x)), lambda x: (x, yb - .03, lean(x) - .3), lambda x: (x, yb, lean(x) - .36), lambda x: (x, yb, fz(x, yl))]
    mats = [c['dado'], c['desk'], T, T, 'leather' if kind == 'streamline' else c['desk'], c['desk'], T, c['desk']]
    for i, (r0, r1) in enumerate(zip(rows, rows[1:])):
        for x0, x1 in zip(xs, xs[1:]): b.face(mats[i], [r0(x0), r0(x1), r1(x1), r1(x0)])
    # instruments sit square to the binnacle slope
    rake = -math.atan2(.3, yb - .03 - yd); slope = math.hypot(.3, yb - .03 - yd)
    def on(x, t, off=.0):  # point on the slope, t from 0 (desk) to 1 (sill)
        return x, yd + (yb - .03 - yd) * t + off * math.sin(-rake), lean(x) - .3 * t + off * math.cos(rake)
    rim = 'steel' if kind == 'streamline' else 'brass'; dark = kind == 'streamline'
    r = min(.27, slope * .42)
    dials = [(7 if dark else 0, 'speed', D, r), (2, 'pipe', D - r * 2.2, r * .8), (3, 'cylinder', D - r * 4.0, r * .7), (5, 'amps', D + r * 2.2, r * .8), (6, 'volts', D + r * 4.0, r * .7), (9, 'clock', D + r * 5.7, r * .7), (11, 'altitude', D - r * 5.7 if D > -.3 else D + r * 7.4, r * .7)]
    for cell, drive, x, rr in dials: b.gauge(cell, drive, *on(x, .56, .06), rr, rx=rake, rim=rim)
    # warning lamps and switches along the desk front of the gauges
    names = ['HEAD LAMPS', 'CAB LAMP', 'WIPER', 'SAND', 'HEATING', 'COMPRESSOR', 'DOORS', 'PANTOGRAPH']
    flat = -math.atan2(edge(0) - .03 - lean(0), .04)
    for k, name in enumerate(names):
        x = D + (k - 3.5) * .21
        y, z = yd - .008, lean(x) + .11
        with b.at(x, y, z, rx=flat): b.toggle(0, 0, .005, up=k % 3 != 1); b.label(name, 0, -.085, .008, .18); b.lamp(0, .085, 0, ['glow', 'lamp', 'glow', 'lamp', 'tail', 'glow', 'glow', 'lamp'][k], .017)
    if kind == 'tram':
        # tall controller drum and brake wheel
        x, z = D - .82, ze + .3
        b.box('iron', (x, 2.8, z), (.52, 1.4, .46), .05); b.box('brass', (x, 2.8, z + .235), (.4, 1.16, .02), .02); b.cyl('brass', .3, 3.5, 3.56, 24, (x, 0, z)); b.cyl('iron', .27, 3.56, 3.62, 24, (x, 0, z))
        for k in range(9): a = math.pi * (.15 + k * .0875 * 1.0); b.box('brass', (x + .24 * math.cos(a), 3.625, z + .24 * math.sin(a)), (.02, .012, .02))
        with b.at(x, 3.05, z + .25): b.art(12, .36, .18, (0, 0, 1, .5))
        b.part('crank', 'throttle', x, 3.66, z, axis='y', span=[-1.3, 1.0], reach=.5); b.label('POWER', x, 2.5, z + .25, .26)
        x = D + .86; b.cyl('iron', .07, F, 3.4, 14, (x, 0, z)); b.lathe('iron', [(.24, F), (.2, F + .08), (.08, F + .2)], 18, (x, 0, z)); b.part('brake_wheel', 'brake', x, 3.66, z, axis='y', span=[0, 5.2], reach=.4); b.label('BRAKE', x, 3.0, z + .08, .22)
        for k in range(12):
            with b.at(x, F + .3 + k * .07, z, ry=(k % 2) * math.pi / 2): b.ring('steel', .085, .012, (0, 0, 0), 12, 4)
        b.ball('brass', .2, (D + 1.5, top - .3, zf + 1.0), 18, 7, 'y', .7); b.cyl('iron', .03, top - .3, top, 8, (D + 1.5, 0, zf + 1.0)); b.tube('leather', [(D + 1.5, top - .34, zf + 1.06), (D + 1.5, top - 1.0, zf + 1.06)], .014, 5)
    else:
        # quadrant levers either side of the seat
        for x, node, drive, name in ((D - .74, 'throttle_lever', 'throttle', 'POWER'), (D + .74, 'brake_lever', 'brake', 'BRAKE')):
            span = [.55, -.55] if drive == 'throttle' else [-.5, .6]
            z = edge(x) - .19; y = yd - .02
            b.box('blackplate', (x, y + .02, z), (.2, .07, .36), .02); arc = [(x - .06, y + .02 + .16 * math.sin(a), z + .19 * math.cos(a)) for a in np.linspace(.1, math.pi - .1, 14)]
            for s in (-.055, .055): b.tube(rim, [(x + s, p[1], p[2]) for p in arc], .012, 5)
            for p in arc[1:-1]: b.box(rim, (x - .075, p[1], p[2]), (.03, .012, .008))
            b.part(node, drive, x, y + .03, z, axis='x', span=span, reach=.55)
            with b.at(x, yd - .105, edge(x) + .012): b.label(name, 0, 0, 0, .2)
    b.part('reverser_key', 'key', D - .43, yd - .025, edge(D) - .2, axis='y'); b.cyl(rim, .1, yd - .05, yd - .02, 20, (D - .43, 0, edge(D) - .2)); b.label('REVERSER', D - .43, yd - .105, edge(D - .43) + .012, .2)
    b.part('horn_handle', 'lever_horn', D + .4, yd - .02, edge(D) - .32); b.cyl(rim, .06, yd - .05, yd - .01, 16, (D + .4, 0, edge(D) - .32)); b.label('HORN', D + .4, yd - .105, edge(D + .4) + .012, .2)
    # working timetable clipped to the desk, telephone, mug
    with b.at(D, yd + .0, edge(D) - .22, rx=flat): b.box('mahogany', (0, 0, 0), (.42, .3, .02), .006); b.art(14, .3, .28, (0, 0, 1, 1), .0125); b.box('brass', (0, .14, .014), (.1, .03, .02), .005)
    x = D + 1.5
    with b.at(x, yd - .03, edge(x) - .28):
        b.box('bakelite', (0, .05, 0), (.34, .12, .3), .04)
        for s in (-1, 1): b.box('bakelite', (s * .1, .14, -.02), (.05, .08, .08), .015); b.ball('bakelite', .065, (s * .17, .2, -.02), 12, 6, 'y', .7)
        b.tube('bakelite', smooth([(-.17, .22, -.02), (0, .25, -.02), (.17, .22, -.02)]), .03, 8); b.lathe('brass', [(.09, .11), (.085, .125), (.03, .13)], 18, (0, 0, .05))
        b.tube('rubber', smooth([(-.17, .16, -.02), (-.28, .06, .04), (-.24, .03, .12), (-.14, .04, .12)]), .012, 5)
    x = D - 1.35 if kind != 'streamline' else D - 1.2
    b.lathe('enamelware', [(0, yd - .02), (.07, yd - .02), (.075, yd + .13), (.066, yd + .13), (.063, yd + .01), (0, yd + .01)], 18, (x, 0, edge(x) - .3)); b.ring('enamelware', .04, .009, (x + .1, yd + .055, edge(x) - .3), 12, 5, 'z'); b.cyl('leather', .062, yd + .09, yd + .1, 16, (x, 0, edge(x) - .3))
    # running board above the glass, sun visors
    yv = min(top - .3, yh + .34)
    b.info['board'] = {'matrix': b.matrix(D, yv, skin(D, yv) + .16, rx=.2), 'width': .94}; b.part('board', None, D, yv, skin(D, yv) + .14, rx=.2, s=.98)
    for a, d in panes[::max(1, len(panes) - 1)]:
        x = (a + d) / 2
        with b.at(x, yh + .04, skin(x, yh) + .12, rx=.5): b.box('leather', (0, -.0, 0), (min(.8, d - a - .1), .24, .03), .012); b.tube(T, [(-.36, .13, 0), (.36, .13, 0)], .014, 6)
    b.seat(D, 3.36, zf + 1.98, F)
    if kind == 'streamline':
        b.seat(D + 1.55, 3.36, zf + 2.1, F)
        for k in range(3): b.tube('steel', [(x, yd - .28 - k * .12, edge(x) - .19 - .1 * (k + 1) * .5) for x in xs], .018, 6)
        for s in (-1, 1): b.box('leather', (s * 2.32, 3.2, back - .75), (.24, .5, 1.0), .08)
    # heater and conduit along the skirting
    for s in (-1, 1):
        for k in range(10): b.box('iron', (s * (X - .1), F + .42, back - .55 - k * .09), (.12, .44, .05), .015)
        b.pipe([(s * (X - .06), F + .3, back - .1), (s * (X - .06), F + .3, back - .5)], .03); b.tube('steel', [(s * (X - .05), 5.72, back), (s * (X - .05), 5.72, min(back - .4, holes[0][0] - .2))], .02, 6)
    outside = lambda q: all(p[2] < outer.surf(max(-X, min(X, p[0])), max(F, p[1])) + .06 for p in q[1])
    f = B('front'); f.faces = [q for q in outer.faces if q[0] != 'window' and (q[0] != 'brass' or max(p[1] for p in q[1]) < 3.5) and max(p[1] for p in q[1]) <= yl + .12 and min(p[2] for p in q[1]) < zf + .9 and max(p[2] for p in q[1]) < zf + 2.6 and min(p[1] for p in q[1]) > 1.6 and outside(q)]
    return b, f


CABS = {'steam': lambda: steam_cab('steam'), 'freight': lambda: steam_cab('freight'), **{k: (lambda k=k: rail_cab(k)) for k in RAIL}}
