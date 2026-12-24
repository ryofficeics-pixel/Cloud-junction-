"""Architecture: city towers, cottages, stations, bridges and street furniture."""
import math
from builder import B, TAU


def gable_roof(b, w, d, y, h, over=.9, mat='roof', gable='plaster', timber=True):
    """Ridge along x. Slightly flared eaves and a sagging ridge give a hand-built outline."""
    n = 6
    hd, L = d / 2 + over, w / 2 + over
    th = .42
    def prof(t):  # 0 eave .. 1 ridge
        return hd * (1 - t), y - over * h / hd * .82 + (h + over * h / hd * .82) * (t ** 1.18)
    for s in (-1, 1):
        for i in range(8):
            xa, xb = -L + 2 * L * i / 8, -L + 2 * L * (i + 1) / 8
            sag = lambda x: -.3 * (1 - (x / L) ** 2)
            dist = 0
            for k in range(n):
                (za, ya), (zb, yb) = prof(k / n), prof((k + 1) / n)
                step = math.hypot(za - zb, ya - yb)
                q = [(xa, ya + th + sag(xa) * k / n, s * za), (xb, ya + th + sag(xb) * k / n, s * za), (xb, yb + th + sag(xb) * (k + 1) / n, s * zb), (xa, yb + th + sag(xa) * (k + 1) / n, s * zb)]
                uv = [(xa / 3.2, dist / 3.2), (xb / 3.2, dist / 3.2), (xb / 3.2, (dist + step) / 3.2), (xa / 3.2, (dist + step) / 3.2)]
                b.face(mat, q if s > 0 else q[::-1], uv if s > 0 else uv[::-1])
                u = [(x, yy - th, z) for x, yy, z in q]
                b.face('timber', u[::-1] if s > 0 else u)
                dist += step
            (z0, y0) = prof(0)
            q = [(xa, y0, s * z0), (xb, y0, s * z0), (xb, y0 + th, s * z0), (xa, y0 + th, s * z0)]
            b.face('timber', q if s > 0 else q[::-1])
    for e in (-1, 1):
        for s in (-1, 1):  # barge boards
            pts = [prof(k / n) for k in range(n + 1)]
            b.tube('timber', [(e * L, yy + th * .5, s * z) for z, yy in pts], .24, 4)
        b.face(gable, ([(e * w / 2, y, d / 2), (e * w / 2, y, -d / 2), (e * w / 2, y + h * .93, 0)] if e > 0 else [(e * w / 2, y, -d / 2), (e * w / 2, y, d / 2), (e * w / 2, y + h * .93, 0)]))
        if timber:
            b.beam('timber', (e * (w / 2 + .06), y, 0), (e * (w / 2 + .06), y + h * .86, 0), .3, .16)
            for s in (-1, 1): b.beam('timber', (e * (w / 2 + .06), y + .1, s * d * .3), (e * (w / 2 + .06), y + h * .5, s * .1), .26, .16)
        b.cyl('timber', .16, y + h, y + h + 1.1, 6, (e * L * .97, 0, 0)); b.ball('brass', .24, (e * L * .97, y + h + 1.2, 0), 8, 5)
    for i in range(int(L * 2 / .8)):  # ridge tiles
        x = -L + .4 + i * .8
        b.lathe(mat, [(.36, -.42), (.3, .42)], 6, (x, y + h + .22 - .3 * (1 - (x / L) ** 2), 0), 'x', -math.pi / 2, math.pi / 2)


def dormer(b, w=2.6, h=2.2, mat='roof'):
    b.box('plaster', (0, h / 2, -1.2), (w, h, 2.6))
    with b.at(0, .45, .12): b.window(w * .5, h * .72, 'timber', False, True, t=.16, depth=.2)
    for s in (-1, 1):
        q = [(0, h + 1.15, .5), (0, h + 1.15, -2.9), (s * (w / 2 + .4), h - .1, -2.9), (s * (w / 2 + .4), h - .1, .5)]
        b.face(mat, q if s < 0 else q[::-1]); b.face('timber', [(x, y - .16, z) for x, y, z in (q[::-1] if s < 0 else q)])
        b.beam('timber', (0, h + 1.07, .5), (s * (w / 2 + .4), h - .18, .5), .16)
    b.face('plaster', [(-w / 2, h, .1), (w / 2, h, .1), (0, h + 1.05, .1)])


def chimney(b, x, z, y0, y1, s=1.1):
    b.box('stone', (x, (y0 + y1) / 2, z), (s, y1 - y0, s), .08); b.box('stone', (x, y1, z), (s * 1.3, .35, s * 1.3), .08)
    for q in (-.25, .25): b.lathe('terracotta', [(.24, y1 + .15), (.19, y1 + .9), (.26, y1 + 1.0), (.2, y1 + 1.0)], 8, (x + q * s, 0, z))


def timbering(b, w, h, y, z, bays, braces=True):
    """Half-timber frame on a +z facing wall."""
    for i in range(bays + 1): b.box('timber', (-w / 2 + w * i / bays, y + h / 2, z), (.32, h, .2), .03)
    for yy in (y, y + h): b.box('timber', (0, yy, z + .02), (w + .3, .34, .24), .03)
    if braces:
        for i in (0, bays - 1):
            x0, x1 = -w / 2 + w * i / bays, -w / 2 + w * (i + 1) / bays
            a, c = ((x0, y), (x1, y + h)) if i else ((x1, y), (x0, y + h))
            b.beam('timber', (*a, z), (*c, z), .24, .14)


def cottage(name, seed, w=14, d=11, h1=5.2, h2=4.4, wing=False, tall=False):
    b = B(name, seed)
    R = b.rng
    b.box('stone', (0, .4, 0), (w + 1, 1.8, d + 1), .2)
    b.box('plaster', (0, h1 / 2 + 1, 0), (w, h1, d))
    yy, jw, jd = h1 + 1, w + .9, d + .9  # jettied upper floor
    floors = 2 if tall else 1
    for f in range(floors):
        b.box('plaster', (0, yy + h2 / 2, 0), (jw, h2, jd))
        for ry, ww, dd, bays in ((0, jw, jd, 5), (math.pi, jw, jd, 5), (math.pi / 2, jd, jw, 4), (-math.pi / 2, jd, jw, 4)):
            with b.at(0, 0, 0, ry=ry):
                timbering(b, ww, h2, yy, dd / 2 + .04, bays)
                for i in range(1, bays - 1):
                    if bays == 4 and i == 2 and wing: continue
                    x = -ww / 2 + ww * (i + .5) / bays
                    with b.at(x, yy + 1.15, dd / 2 + .02): b.window(1.35, 2.0, 'timber', False, True, box=(i % 2 == 1 and abs(ry) < 1), t=.18, depth=.24)
        if f == 0:
            for s in (-1, 1):
                for i in range(6): b.box('timber', (-jw / 2 + jw * (i + .5) / 6, yy - .2, s * (d / 2 + .25)), (.34, .4, .7), .05)
        yy += h2
    gable_roof(b, jw, jd, yy, 5.4 if not tall else 6.2)
    for x in (-3.2, 3.2):
        with b.at(x, yy + .7, jd / 2 - 1.0): dormer(b)
        with b.at(-x * .5, yy + .7, -jd / 2 + 1.0, ry=math.pi): dormer(b)
    chimney(b, -w * .3, -1.5, yy, yy + 7.4, 1.4)
    # ground floor
    with b.at(w * .16, 1.05, d / 2):
        b.box('door', (0, 1.75, .06), (1.9, 3.5, .2), .05); b.box('stone', (0, 3.75, .15), (2.9, .5, .5), .08)
        for s in (-1, 1): b.box('stone', (s * 1.2, 1.75, .12), (.45, 3.5, .4), .06)
        b.box('stone', (0, -.35, 1.1), (3.2, .5, 1.8), .1); b.box('stone', (0, -.75, 1.8), (3.8, .5, 2.4), .1)
        for s in (-1, 1): b.beam('timber', (s * 1.6, 3.0, .1), (s * 1.6, 4.1, 1.5), .16)
        b.face('roof', [(-2.0, 4.0, 1.9), (2.0, 4.0, 1.9), (2.0, 4.9, 0), (-2.0, 4.9, 0)]); b.face('timber', [(-2.0, 3.9, 1.9), (-2.0, 4.8, 0), (2.0, 4.8, 0), (2.0, 3.9, 1.9)])
        b.ball('brass', .1, (.65, 1.7, .22), 6, 4)
        with b.at(2.1, 2.7, .45): b.lantern(0, .9)
    for x in (-w * .33, -w * .1, w * .4):
        with b.at(x, 2.3, d / 2 + .01): b.window(1.7, 2.4, 'stone', True, True, box=True, shutters='shutter' if x < 0 else None)
    for x in (-w * .28, w * .02, w * .3):
        with b.at(x, 2.3, -d / 2 - .01, ry=math.pi): b.window(1.7, 2.4, 'stone', True)
    for s in (-1, 1):
        for z in (-d * .24, d * .24):
            with b.at(s * (w / 2 + .01), 2.3, z, ry=s * math.pi / 2): b.window(1.6, 2.3, 'stone', True)
    for k in range(5):  # climbing ivy
        x = w / 2 - .4 - .5 * R.random()
        for j in range(5): b.ball('foliage', .45 + .3 * R.random(), (x + .5 * R.random(), .8 + j * 1.15 + R.random(), d / 2 + .1), 6, 4)
    if wing:
        with b.at(-w * .28, 0, -d / 2 - 3.2, ry=math.pi / 2):
            b.box('stone', (0, .4, 0), (8, 1.8, 7), .2); b.box('plaster', (0, 3.8, 0), (7.4, 5.8, 6.4))
            gable_roof(b, 7.4, 6.4, 6.6, 3.8, .7)
            with b.at(3.72, 2.3, 0, ry=math.pi / 2): b.window(1.7, 2.4, 'stone', True)
            for z in (-1, 1):
                with b.at(0, 2.3, z * 3.22, ry=0 if z > 0 else math.pi): b.window(1.5, 2.2, 'stone', True)
    return b


def balustrade(b, r, y, h=1.3, posts=20, mat='stone'):
    b.ring(mat, r, .2, (0, y + h, 0), max(16, posts), 5); b.ring(mat, r, .16, (0, y + .12, 0), max(16, posts), 4)
    for k in range(posts):
        a = TAU * k / posts
        b.lathe(mat, [(.16, y), (.24, y + h * .3), (.12, y + h * .62), (.18, y + h)], 5, (r * math.cos(a), 0, r * math.sin(a)))


def conical_roof(b, r, y, h, seg=24, mat='roof', bell=.18, over=1.18, finial=True, dormers=0):
    prof = []
    for k in range(9):
        t = k / 8
        prof.append((r * over * ((1 - t) ** (1 + bell * 2)) + .02 * (k < 8), y + h * t))
    prof[-1] = (0.12, y + h)
    b.lathe(mat, prof, seg)
    b.lathe('timber', [(r * .8, y - .02), (r * over, y - .01)], seg)
    b.ring('copper', r * over, .16, (0, y, 0), seg, 5)
    if finial:
        b.lathe('brass', [(.5, y + h - .8), (.24, y + h + .4), (.5, y + h + .9), (.24, y + h + 1.4), (.1, y + h + 2.2), (.07, y + h + 5), (0, y + h + 5.4)], 8)
    for k in range(dormers):
        a = TAU * k / dormers + .3
        with b.at(math.cos(a) * r * .86, y + h * .09, math.sin(a) * r * .86, ry=-a + math.pi / 2, s=max(.8, r / 11)): dormer(b)


def ring_windows(b, r, y, w, h, count, offset=0, trim='stone', box=False, skip=()):
    for k in range(count):
        if k in skip: continue
        a = TAU * k / count + offset
        with b.at(r * math.cos(a), y, r * math.sin(a), ry=-a + math.pi / 2): b.window(w, h, trim, True, True, box=box, t=.34, depth=.5)


def corbels(b, r, y, out, count, mat='stone'):
    for k in range(count):
        a = TAU * k / count
        with b.at(r * math.cos(a), y, r * math.sin(a), ry=-a + math.pi / 2):
            b.prism(mat, [(-.3, -1.6), (.3, -1.6), (.3, 0), (-.3, 0)], -.2, out * .45); b.box(mat, (0, -.45, out * .5), (.6, .9, out), .06)


def bartizan(b, r, y, a, rr=3.0, h=12, mat='roof'):
    """Small turret hanging off a tower wall."""
    with b.at(r * math.cos(a), y, r * math.sin(a)):
        b.lathe('stone', [(0, -6), (rr * .3, -5), (rr * .55, -3), (rr * .95, -.8), (rr * 1.08, -.2), (rr * 1.08, .3), (rr, .4)], 12)
        b.lathe('plaster', [(rr, .4), (rr, h)], 12)
        b.lathe('stone', [(rr, h - .5), (rr * 1.15, h), (rr * 1.15, h + .4)], 12)
        ring_windows(b, rr, h * .5, 1.1, 2.6, 5, a)
        conical_roof(b, rr, h + .4, rr * 3.3, 14, mat, finial=True)


def tower(name, seed, style):
    """City tower inside a 16 m base radius and roughly 100 m to the main eave."""
    b = B(name, seed)
    R = b.rng
    seg = style.get('seg', 24)
    W = 16
    # battered ashlar base with buttresses and an arched entrance
    b.lathe('stone', [(W, -2), (W * .98, 3), (W * .86, 14), (W * .84, 16), (W * .9, 16.6), (W * .9, 17.8), (W * .8, 18.2)], seg)
    for k in range(8):
        a = TAU * k / 8 + .2
        with b.at(math.cos(a) * W * .86, 0, math.sin(a) * W * .86, ry=-a + math.pi / 2):
            b.prism('stone', [(-.9, -2), (.9, -2), (.9, 13), (-.9, 13)], -1, 1.5); b.box('stone', (0, 5, 1.9), (2.2, 14, 1.5), .2)
    for k in range(4):
        a = TAU * k / 4 + .2 + TAU / 16
        with b.at(math.cos(a) * W * .945, 0, math.sin(a) * W * .945, ry=-a + math.pi / 2, rx=-.06):
            b.box('door', (0, 2.7, .2), (3.4, 5.6, .5), .1); b.window(3.6, 6.8, 'stone', True, False, t=.7, depth=.9); b.box('stone', (0, -.3, 1.6), (7, .8, 3.4), .12)
            for s in (-1, 1):
                with b.at(s * 3.2, 3.6, .8): b.lantern(0, 1.5)
    ring_windows(b, W * .83, 9.2, 1.7, 3.6, 8, .2 + TAU / 16)
    # main shaft
    r0, r1, mid = W * .78, W * .66, style.get('mid', 56)
    b.lathe('plaster', [(r0, 18), (r0 * .97, 30), (r1 * 1.04, 45), (r1, mid)], seg)
    for y, r in ((31, r0 * .965), (44, r1 * 1.05)): b.lathe('stone', [(r - .1, y - .5), (r + .45, y - .3), (r + .45, y + .3), (r - .1, y + .6)], seg)
    n = style.get('bays', 9)
    for i, y in enumerate((21, 34.5, 47)):
        r = [r0 * .985, r0 * .94, r1 * 1.02][i]
        ring_windows(b, r, y, 1.9, 5.0 if i != 1 else 4.4, n, i * .0, box=(i == 1))
    for k in range(3):  # half-timbered oriels break the silhouette
        a = TAU * k / 3 + R.random()
        with b.at(math.cos(a) * r0 * .9, 24 + 9 * R.random(), math.sin(a) * r0 * .9, ry=-a + math.pi / 2):
            b.box('plaster', (0, 3.2, .8), (6, 6.4, 4)); timbering(b, 6, 6.4, 0, 2.82, 3); 
            for x in (-2, 0, 2):
                with b.at(x, 2.2, 2.82): b.window(1.2, 2.6, 'timber', False, True, t=.15, depth=.2)
            for s in (-1, 1):
                b.beam('timber', (s * 2.4, -2.6, -.4), (s * 2.4, -.1, 2.4), .4)
                with b.at(s * 3.02, 0, .8, ry=s * math.pi / 2):
                    with b.at(0, 2.2, .02): b.window(1.4, 2.6, 'timber', False, True, t=.15, depth=.2)
            with b.at(0, 6.4, .8, ry=math.pi / 2): gable_roof(b, 4, 6, 0, 3.2, .5)
    # gallery
    g = r1 * 1.24
    corbels(b, r1 * .98, mid, g - r1 * .98, 24)
    b.lathe('stone', [(r1 * .9, mid), (g + .3, mid), (g + .3, mid + .7), (r1 * .7, mid + .8)], seg)
    balustrade(b, g - .1, mid + .7, 1.5, 28)
    # upper drum
    r2, r3, top = W * .55, W * .5, style.get('top', 90)
    b.lathe('plaster', [(r2, mid + .7), (r2, mid + 16), (r3, top)], seg)
    ring_windows(b, r2 - .02, mid + 3, 2.1, 7.2, 8, .1); ring_windows(b, r3 * 1.03, top - 11, 1.7, 5.4, 8, .1 + TAU / 16)
    b.lathe('stone', [(r2 - .1, mid + 15), (r2 + .5, mid + 15.4), (r2 + .5, mid + 16.2), (r2 - .3, mid + 16.6)], seg)
    for k in range(8):  # pilasters
        a = TAU * k / 8 + .1 + TAU / 16
        b.beam('stone', (math.cos(a) * (r2 + .05), mid + .8, math.sin(a) * (r2 + .05)), (math.cos(a) * (r2 + .05), mid + 15.4, math.sin(a) * (r2 + .05)), 1.0, .5)
    corbels(b, r3, top + .4, 1.4, 20)
    b.lathe('stone', [(r3, top - .4), (r3 + 1.5, top + .2), (r3 + 1.5, top + 1.2), (r3, top + 1.4)], seg)
    if style.get('roof') == 'dome':
        rd = r3 + .8
        b.lathe('roof', [(rd * math.cos(t), top + 1.2 + rd * 1.12 * math.sin(t)) for t in [math.pi / 2 * k / 10 * .88 for k in range(11)]], seg)
        for k in range(12):
            a = TAU * k / 12
            b.tube('brass', [(rd * 1.01 * math.cos(t) * math.cos(a), top + 1.2 + rd * 1.13 * math.sin(t), rd * 1.01 * math.cos(t) * math.sin(a)) for t in [math.pi / 2 * j / 8 * .88 for j in range(9)]], .16, 4)
        ly = top + 1.2 + rd * 1.09
        b.lathe('stone', [(2.4, ly - .3), (2.6, ly + .3), (2.1, ly + .5)], 12); b.cyl('window', 1.7, ly + .4, ly + 4, 8, caps=False)
        for k in range(8): a = TAU * k / 8; b.box('stone', (1.9 * math.cos(a), ly + 2.2, 1.9 * math.sin(a)), (.4, 3.8, .4))
        with b.at(0, 0, 0): conical_roof(b, 2.3, ly + 4, 5, 12)
    else: conical_roof(b, r3 + .6, top + 1.2, style.get('h', 24), seg, dormers=5)
    for k in range(style.get('bart', 2)): bartizan(b, r1 * 1.06, mid - 9 + 3 * k, TAU * k / max(1, style.get('bart', 2)) + 1.1, 2.9, 14 + 5 * k)
    if style.get('annex'):  # tall slim companion turret joined to the shaft
        a = .5
        with b.at(math.cos(a) * W * .72, 0, math.sin(a) * W * .72):
            b.lathe('stone', [(4.6, -2), (4.2, 14), (4.5, 14.4), (4.5, 15.2), (4, 15.4)], 14); b.lathe('plaster', [(4, 15), (3.7, 76)], 14)
            for y in (22, 36, 50, 64): ring_windows(b, 3.85, y, 1.2, 3.2, 4, a + y); b.ring('stone', 3.95, .3, (0, y - 2, 0), 14, 5)
            corbels(b, 3.6, 77, 1.1, 12); b.lathe('stone', [(3.6, 76), (5, 77), (5, 78), (3.4, 78.2)], 14); balustrade(b, 4.7, 78, 1.2, 14)
            b.lathe('plaster', [(3.1, 78), (3.1, 85)], 12); ring_windows(b, 3.1, 79.4, 1.1, 3.4, 5); conical_roof(b, 3.4, 85, 13, 14)
    if style.get('pipes'):  # Ghibli-style copper flues climbing the wall
        for k in range(3):
            a = 3.6 + k * .23; r = r0 + .7
            pts = [(math.cos(a) * (W * .95), 15, math.sin(a) * W * .95), (math.cos(a) * r, 20, math.sin(a) * r), (math.cos(a) * (r1 + .9), mid - 3, math.sin(a) * (r1 + .9)), (math.cos(a) * (g + 1), mid + 2, math.sin(a) * (g + 1)), (math.cos(a) * (g + 1), mid + 20 + k * 4, math.sin(a) * (g + 1))]
            b.tube('copper', pts, .75, 8); p = pts[-1]
            b.lathe('copper', [(.75, p[1]), (1.25, p[1] + .5), (1.25, p[1] + 1), (.9, p[1] + 1.2)], 10, (p[0], 0, p[2])); b.lathe('copper', [(1.5, p[1] + 1.8), (0, p[1] + 2.9)], 10, (p[0], 0, p[2]))
    for k in range(9):  # gardens at the foot
        a = R.random() * TAU
        b.ball('foliage', 1.2 + R.random(), (math.cos(a) * W * 1.02, .3, math.sin(a) * W * 1.02), 8, 5)
    return b


def station_house():
    b = B('station_house', 31)
    w, d = 20, 10
    b.box('stone', (0, .3, 0), (w + 1, 1.6, d + 1), .2); b.box('plaster', (0, 4.2, 0), (w, 6.4, d))
    for ry, ww, dd in ((0, w, d), (math.pi, w, d)):
        with b.at(ry=ry):
            for x in (-7.8, -4.6, 4.6, 7.8):
                with b.at(x, 2.2, dd / 2 + .01): b.window(1.9, 3.6, 'stone', True, True, box=ry == 0)
            b.box('stone', (0, 7.2, dd / 2 + .1), (ww + .6, .5, .5), .1)
            b.box('door', (0, 2.9, dd / 2 + .1), (3.2, 4.2, .2), .06)
            with b.at(0, .9, dd / 2 + .12): b.window(3.4, 5.6, 'stone', True, False, t=.5, depth=.5)
    gable_roof(b, w, d, 7.4, 4.6, 1.2)
    with b.at(0, 0, 1.2, ry=math.pi / 2):  # cross gable with the clock
        b.box('plaster', (-1.6, 6, 0), (6.4, 10, 6)); gable_roof(b, 6.4, 6, 11, 3.2, .7)
        with b.at(-4.84, 9.4, 0, ry=-math.pi / 2): clock(b, 1.35)
    for s in (-1, 1):
        with b.at(s * (w / 2 + .01), 2.4, 0, ry=s * math.pi / 2): b.window(2.2, 3.4, 'stone', True)
    chimney(b, 6.5, -1.6, 9, 14.6); chimney(b, -6.5, -1.6, 9, 14.6)
    # platform awning on iron brackets
    b.face('glassroof', [(-11.5, 6.0, d / 2 + 4.8), (11.5, 6.0, d / 2 + 4.8), (11.5, 6.8, d / 2), (-11.5, 6.8, d / 2)])
    for k in range(10):
        x = -11.4 + k * 22.8 / 9; b.beam('iron', (x, 6.82, d / 2), (x, 6.02, d / 2 + 4.8), .14)
    for k in range(40): b.prism('cream', [(-11.5 + k * .575, 5.95), (-11.5 + k * .575 + .28, 5.35), (-11.5 + k * .575 + .56, 5.95)], d / 2 + 4.76, d / 2 + 4.86)
    b.box('brass', (0, 6.05, d / 2 + 4.85), (23.2, .22, .22), .05)
    for x in (-10.5, -3.5, 3.5, 10.5):
        b.lathe('iron', [(.4, .8), (.28, 1.6), (.17, 2), (.15, 5), (.32, 5.4), (.32, 6)], 8, (x, 0, d / 2 + 4.2))
        for s in (-1, 1): b.tube('iron', [(x, 4.4, d / 2 + 4.2), (x + s * .6, 5.4, d / 2 + 4.2), (x + s * 1.5, 5.9, d / 2 + 4.2)], .08, 5)
    for x in (-7, 0, 7):
        with b.at(x, 4.4, d / 2 + 2.4): b.beam('iron', (0, 1.1, 0), (0, 2.0, 0), .05); b.lantern(0, 1.0)
    return b


def clock(b, r):
    b.lathe('clock', [(r, .2), (0, .22)], 24, axis='z')
    b.ring('brass', r * 1.05, r * .11, (0, 0, .2), 24, 6, 'z'); b.lathe('stone', [(r * 1.35, -.1), (r * 1.35, .15), (r * 1.1, .28)], 24, axis='z')
    for k in range(12): a = TAU * k / 12; b.beam('iron', (r * .74 * math.cos(a), r * .74 * math.sin(a), .25), (r * .9 * math.cos(a), r * .9 * math.sin(a), .25), r * .07, .03)
    b.beam('iron', (0, 0, .28), (r * .32, r * .38, .28), r * .1, .04); b.beam('iron', (0, 0, .3), (-r * .2, r * .74, .3), r * .07, .04); b.ball('brass', r * .1, (0, 0, .3), 8, 5)


def clock_tower():
    b = B('clock_tower', 41)
    def sq(r, y0, y1, mat, bev=.2): b.box(mat, (0, (y0 + y1) / 2, 0), (r * 2, y1 - y0, r * 2), bev)
    sq(9.4, -1.5, 3, 'stone'); sq(8.6, 3, 11, 'stone'); sq(9, 11, 12, 'stone'); sq(7.4, 12, 38, 'plaster', .05); sq(8.1, 38, 39.4, 'stone'); sq(7.7, 39.4, 55, 'plaster', .05); sq(9, 55, 56.4, 'stone')
    for q in range(4):
        with b.at(ry=q * math.pi / 2):
            for s in (-1, 1):
                for k in range(13): b.box('stone', (s * 7.05, 12.9 + k * 1.95, 7.05), (1.7 if k % 2 else 1.2, 1.7, 1.2), .08)
                b.box('stone', (s * 7.2, 47, 7.2), (1.3, 15.4, 1.3), .1)
                with b.at(s * 2.9, 14, 7.42): b.window(1.7, 5, 'stone', True)
                with b.at(s * 2.9, 23, 7.42): b.window(1.7, 5, 'stone', True)
            for x in (-3.6, 0, 3.6):
                with b.at(x, 31.6, 7.42): b.window(1.6, 4.4, 'stone', True)
            with b.at(0, 47.6, 7.75): clock(b, 5.0)
            with b.at(0, 3, 8.62): b.window(3.4, 6, 'stone', True, False, t=.6, depth=.7)
            for k in range(7): b.box('stone', (-7.4 + k * 2.47, 54.2, 8.3), (.8, 1.8, 1.2), .1)
            with b.at(0, 58.6, 7.2, s=1.5): dormer(b)
            with b.at(8.1, 56.4, 8.1): b.lathe('stone', [(1.1, 0), (1.1, 2.6), (1.3, 2.8), (1.3, 3.2)], 8); b.lathe('roof', [(1.5, 3.2), (.6, 5), (0, 8)], 8); b.ball('brass', .3, (0, 8.1, 0), 6, 4)
    prof = [(9.2 * 1.35 * (1 - t) ** 1.5 + .4, 56.4 + 20 * t) for t in [k / 8 for k in range(9)]]
    loops = [[(r * .74 * x, y, r * .74 * z) for x, z in ((1, 1), (1, -1), (-1, -1), (-1, 1))] for r, y in prof]
    L = 0; al = [0]
    for (r0, y0), (r1, y1) in zip(prof, prof[1:]): L += math.hypot(r1 - r0, y1 - y0); al.append(L)
    for (A, C, u0, u1) in zip(loops, loops[1:], al, al[1:]):
        for j in range(4):
            q = (j + 1) % 4; ha = math.dist(A[j], A[q]) / 2; hc = math.dist(C[j], C[q]) / 2
            b.face('roof', [A[j], A[q], C[q], C[j]], [(-ha / 3.2, u0 / 3.2), (ha / 3.2, u0 / 3.2), (hc / 3.2, u1 / 3.2), (-hc / 3.2, u1 / 3.2)])
    b.lathe('brass', [(.8, 76), (.4, 77.4), (.9, 78.2), (.4, 79), (.1, 80), (.08, 84), (0, 84.4)], 8)
    return b


def shed():
    """Iron-and-glass train shed, 108 m long, 62 m span, springing 15 m above the platform."""
    b = B('train_shed', 51)
    H, R, L = 15, 31, 108
    def arc(r, k, n, rise=.46): a = math.pi * k / n; return (r * math.cos(a), H + r * rise * math.sin(a))
    n = 24
    for i in range(9):
        z = -L / 2 + 2 + i * 13
        outer = [(*arc(R, k, n), z) for k in range(n + 1)]; inner = [(*arc(R - 1.9, k, n), z) for k in range(n + 1)]
        b.tube('ironwork', outer, .34, 5); b.tube('ironwork', inner, .24, 5)
        for k in range(n): b.beam('ironwork', outer[k], inner[k + 1] if k % 2 else inner[k], .13); b.beam('ironwork', inner[k + 1], outer[k + 1] if k % 2 else outer[k], .11)
        for s in (-1, 1):
            x = s * R * .985
            b.lathe('ironwork', [(1.1, 0), (1.1, 1), (.75, 1.4), (.55, 2), (.46, 11), (.8, 12), (.95, 12.4), (.95, 13), (.6, 13.2), (.5, 15.4)], 10, (x, 0, z)); b.ring('brass', .62, .12, (x, 2.2, z), 10, 5); b.ring('brass', .82, .12, (x, 12.1, z), 10, 5)
            if i < 8:
                for sg in (0, 1):
                    zz = z if sg == 0 else z + 13; d = 1 if sg == 0 else -1
                    b.tube('ironwork', [(x, 10, zz + d * .4), (x, 12.6, zz + d * 1.6), (x, 14.2, zz + d * 4)], .16, 5); b.ring('ironwork', .8, .1, (x, 13.4, zz + d * 1.4), 10, 4, 'x')
        if i % 2 == 0:
            for x in (-10, 10):
                y = H + (R - 1.9) * .46 * math.sin(math.acos(x / (R - 1.9))); b.beam('iron', (x, y, z), (x, y - 3.4, z), .07)
                with b.at(x, y - 5.4, z): b.lantern(0, 1.9)
    for k in range(0, n + 1, 2): x, y = arc(R + .15, k, n); b.beam('ironwork', (x, y, -L / 2 + 1), (x, y, L / 2 - 1), .26)
    for s in (-1, 1): b.box('ironwork', (s * R * .985, 14.7, 0), (.7, .8, L - 3), .08); b.box('brass', (s * R * 1.0, 15.2, 0), (.9, .16, L - 3))
    for k in range(n):
        if k in (0, n - 1): continue
        for i in range(8):
            z = -L / 2 + 2 + i * 13; (x0, y0), (x1, y1) = arc(R + .1, k, n), arc(R + .1, k + 1, n)
            b.face('glassroof', [(x0, y0, z), (x1, y1, z), (x1, y1, z + 13), (x0, y0, z + 13)][::-1], [(k / 2, i * 3), ((k + 1) / 2, i * 3), ((k + 1) / 2, i * 3 + 3), (k / 2, i * 3 + 3)][::-1])
    y = H + R * .46  # ridge lantern
    for s in (-1, 1):
        b.box('ironwork', (s * 3, y + .9, 0), (.2, 2.2, L - 6)); b.face('roof', [(s * 3.7, y + 1.8, -L / 2 + 2), (s * 3.7, y + 1.8, L / 2 - 2), (0, y + 3.6, L / 2 - 2), (0, y + 3.6, -L / 2 + 2)][::-s])
        with b.at(s * 3.12, y + .1, 0, ry=s * math.pi / 2):
            for k in range(17):
                with b.at(-L / 2 + 6 + k * 6, 0, 0): b.pane(5.2, 1.5)
    b.tube('brass', [(0, y + 3.7, -L / 2 + 2), (0, y + 3.7, L / 2 - 2)], .2, 5)
    for e in (-1, 1):  # sunburst end screens above the tracks
        z = e * (L / 2 - 1.6)
        ribs = 15; r0 = 12
        for k in range(ribs + 1):
            a = math.pi * k / ribs; b.beam('ironwork', (r0 * math.cos(a), H + r0 * .42 * math.sin(a), z), (R * math.cos(a), H + R * .46 * math.sin(a), z), .2)
        for r in (12, 18, 24): b.tube('ironwork', [(r * math.cos(math.pi * k / 24), H + r * .44 * math.sin(math.pi * k / 24), z) for k in range(25)], .2, 5)
        b.beam('ironwork', (-R, H, z), (R, H, z), .4, .5)
        for k in range(ribs):
            a0, a1 = math.pi * k / ribs, math.pi * (k + 1) / ribs
            q = [(r0 * math.cos(a0), H + r0 * .42 * math.sin(a0), z), (R * math.cos(a0), H + R * .46 * math.sin(a0), z), (R * math.cos(a1), H + R * .46 * math.sin(a1), z), (r0 * math.cos(a1), H + r0 * .42 * math.sin(a1), z)]
            b.face('glassroof', q)
        for k in range(24): b.prism('brass', [(R * math.cos(math.pi * k / 24) - .01, H + R * .46 * math.sin(math.pi * k / 24)), (R * math.cos(math.pi * (k + .5) / 24) * 1.04, H + R * .46 * math.sin(math.pi * (k + .5) / 24) + 1.2), (R * math.cos(math.pi * (k + 1) / 24), H + R * .46 * math.sin(math.pi * (k + 1) / 24))], z - .06, z + .06)
        with b.at(0, H + 7.3, z + e * .3, ry=0 if e > 0 else math.pi): clock(b, 3.2)
    return b


def platform(name, w, L, lamps):
    """Deck top at y=0, long axis z, track on +x."""
    b = B(name, 61)
    b.box('paving', (0, -.5, 0), (w - .8, 1.0, L - .8)); b.box('stone', (0, -.95, 0), (w - .2, .7, L - .2), .05)
    for s in (-1, 1):
        n = int(L / 2)
        for k in range(n): b.box('stone', (s * (w / 2 - .4), -.12, -L / 2 + (k + .5) * L / n), (.9, .36, L / n - .04), .05)
        b.box('cream', (s * (w / 2 - 1.15), .015, 0), (.22, .03, L - 2))
    for e in (-1, 1): b.box('stone', (0, -.12, e * (L / 2 - .4)), (w, .36, .9), .05)
    for k in range(lamps):
        z = -L / 2 + (k + .5) * L / lamps
        for x in ((-w * .28,) if w < 20 else (-w * .32, w * .26)):
            with b.at(x, 0, z): lamp_post(b)
    return b


def lamp_post(b):
    b.lathe('iron', [(.42, 0), (.42, .3), (.26, .5), (.2, 1.1), (.1, 1.4), (.085, 4.2), (.16, 4.35), (.06, 4.6)], 8)
    b.tube('iron', [(-.95, 4.25, 0), (-.5, 4.5, 0), (0, 4.35, 0), (.5, 4.5, 0), (.95, 4.25, 0)], .05, 5)
    for s in (-1, 1):
        with b.at(s * .95, 3.35, 0): b.lantern(0, .88)
    with b.at(0, 4.55, 0): b.lantern(0, 1.0)


def props():
    out = []
    b = B('bench', 1)
    for k in range(4): b.box('wood', (0, .75, -.3 + k * .2), (3.6, .08, .16), .02); 
    for k in range(3): b.box('wood', (0, 1.05 + k * .24, -.46 - k * .05), (3.6, .17, .07), .02)
    for x in (-1.6, 0, 1.6):
        b.tube('iron', [(x, 0, .42), (x, .72, .35), (x, .7, -.38), (x, 1.75, -.62)], .06, 5); b.tube('iron', [(x, 0, -.6), (x, .7, -.36)], .06, 5)
    out.append(b)
    b = B('planter', 2); b.box('stone', (0, .4, 0), (2.4, .8, 1.2), .1); b.box('stone', (0, .8, 0), (2.7, .16, 1.5), .05)
    for k in range(22): b.ball(['foliage', 'foliage', 'flowerA', 'flowerB'][k % 4], .2 + .16 * b.rng.random(), (b.rng.uniform(-1.05, 1.05), 1.0 + .35 * b.rng.random(), b.rng.uniform(-.45, .45)), 5, 4)
    out.append(b)
    b = B('luggage', 3); b.box('wood', (0, .6, 0), (2.6, .14, 1.4), .03)
    for x in (-.9, .9):
        for z in (-.7, .7): b.ring('iron', .32, .07, (x, .34, z), 12, 5, 'z'); b.cyl('iron', .08, z - .05, z + .05, 6, (x, .34, 0), 'z')
    b.tube('iron', [(1.3, .6, -.6), (1.6, 1.7, -.6), (1.6, 1.7, .6), (1.3, .6, .6)], .05, 5)
    for c, s, m in (((-.6, 1.05, 0), (1.1, .75, 1.2), 'leather'), ((.5, .95, .1), (.9, .55, 1.0), 'shutter'), ((.45, 1.45, 0), (1.0, .4, .8), 'leather'), ((-.6, 1.6, 0), (.8, .3, .9), 'red')):
        b.box(m, c, s, .07); b.box('brass', (c[0] - .22, c[1], c[2]), (.08, s[1] + .03, s[2] + .03)); b.box('brass', (c[0] + .22, c[1], c[2]), (.08, s[1] + .03, s[2] + .03))
    out.append(b)
    b = B('lamp_post', 4); lamp_post(b); out.append(b)
    b = B('signal', 5)
    b.lathe('iron', [(.6, -.6), (.6, .1), (.3, .4), (.17, .8), (.14, 8.2), (.24, 8.4), (0, 9.2)], 8); b.ball('brass', .2, (0, 9.2, 0), 8, 5)
    b.box('iron', (0, 6.6, 0), (1.3, 3.4, .7), .22)
    for k in range(3): b.lathe('iron', [(.44, 0), (.46, .55)], 10, (0, 7.55 - k * .95, -.9), 'z', math.pi, TAU)
    for k in range(9): b.box('iron', (0, .8 + k * .55, .3), (.6, .05, .05))
    for s in (-1, 1): b.beam('iron', (s * .3, .4, .3), (s * .3, 5.6, .3), .05)
    out.append(b)
    b = B('fence', 6)
    for k in range(5): b.box('fencewood', (-4 + k * 2, .8, 0), (.24, 1.7, .24), .05)
    for y in (.6, 1.25): b.box('fencewood', (0, y, .14), (8.2, .2, .1), .03)
    out.append(b)
    b = B('crates', 7)
    for c, s in (((0, .7, 0), 1.4), ((1.5, .6, .3), 1.2), ((.5, 1.95, .1), 1.1)):
        b.box('wood', c, (s, s, s), .02)
        for q in range(4):
            with b.at(*c, ry=q * math.pi / 2):
                for y in (-1, 1): b.box('timber', (0, y * s * .42, s / 2), (s, s * .14, .08))
                b.beam('timber', (-s * .4, -s * .36, s / 2 + .02), (s * .4, s * .36, s / 2 + .02), .14, .05)
    b.lathe('wood', [(0, 0), (.5, 0), (.62, .7), (.5, 1.4), (0, 1.4)], 12, (-1.4, 0, .3)); 
    for y in (.3, 1.1): b.ring('iron', .575, .04, (-1.4, y, .3), 12, 4)
    out.append(b)
    return out


def windmill():
    b = B('windmill', 71)
    b.lathe('stone', [(8.2, -1), (7.8, 4), (8, 4.3), (8, 5)], 20)
    b.lathe('stone', [(7, 5), (9.4, 5.1), (9.4, 5.7), (6.8, 5.8)], 20); balustrade(b, 9.1, 5.7, 1.2, 22, 'timber')
    b.lathe('plaster', [(6.8, 5.6), (5.6, 16), (4.9, 25)], 20)
    ring_windows(b, 6.35, 8.5, 1.4, 2.6, 5, .5); ring_windows(b, 5.45, 17, 1.2, 2.2, 5, .9)
    b.lathe('timber', [(4.8, 24.6), (5.6, 25), (5.6, 25.8), (4.6, 26)], 20)
    conical_roof(b, 5.1, 25.8, 8, 20, bell=.02)
    b.cyl('timber', .5, 2, 6.4, 10, (0, 24, 0), 'z')
    with b.at(0, 0, 7.6): b.box('door', (0, 2.2, .2), (2.2, 3.6, .3), .05); b.window(2.3, 4.6, 'stone', True, False, t=.4, depth=.6)
    blades = B('windmill_blades', 72)
    blades.lathe('brass', [(0, -.6), (.9, -.5), (.9, .3), (.4, .9), (0, 1)], 12, axis='z')
    for k in range(4):
        with blades.at(rz=k * math.pi / 2 + .3):
            blades.beam('timber', (0, 0, 0), (0, 16.5, 0), .34)
            for j in range(11): blades.beam('timber', (-.1, 3 + j * 1.3, .05), (3.0, 3 + j * 1.3, .3), .13)
            blades.beam('timber', (3.0, 3, .3), (3.0, 16, .3), .13)
            blades.face('canvas', [(0, 3, .1), (3, 3, .35), (3, 16, .35), (0, 16, .1)]); blades.face('canvas', [(0, 3, .08), (0, 16, .08), (3, 16, .33), (3, 3, .33)])
    return b, blades


def observatory():
    b = B('observatory', 73)
    b.lathe('stone', [(17, -1), (16.4, 3), (15, 3.4), (14.6, 4)], 28); b.lathe('plaster', [(14, 3.6), (13.2, 18)], 28)
    ring_windows(b, 13.6, 7, 2.2, 6.4, 10, .1)
    for k in range(10): a = TAU * (k + .5) / 10 + .1; b.lathe('stone', [(1.1, 3.4), (.8, 4.4), (.7, 16), (1.1, 17.2)], 8, (14.1 * math.cos(a), 0, 14.1 * math.sin(a)))
    b.lathe('stone', [(13, 17.6), (15.4, 18), (15.4, 19.4), (13.4, 19.6)], 28); balustrade(b, 15, 19.4, 1.2, 28)
    R = 12.6
    b.lathe('roof', [(R, 19.4), (R, 20.6)] + [(R * math.cos(t), 20.6 + R * math.sin(t)) for t in [math.pi / 2 * k / 10 for k in range(1, 11)]], 28)
    for k in range(14): a = TAU * k / 14; b.tube('brass', [(R * 1.01 * math.cos(t) * math.cos(a), 20.6 + R * 1.01 * math.sin(t), R * 1.01 * math.cos(t) * math.sin(a)) for t in [math.pi / 2 * j / 8 for j in range(9)]], .16, 4)
    b.ring('brass', R * 1.02, .3, (0, 20.6, 0), 28, 6)
    with b.at(0, 24, 0, rz=-.75):
        b.lathe('iron', [(3.2, 9), (3.2, 13), (2.8, 13.2)], 16); b.lathe('brass', [(2.0, 8), (2.0, 19), (2.4, 19.2), (2.4, 20.4), (2.0, 20.5), (1.9, 19.8)], 16); b.lathe('headlight', [(1.9, 19.9), (0, 20.1)], 16)
        for y in (13.4, 16.5): b.ring('copper', 2.05, .2, (0, y, 0), 16, 6)
    return b


def viaduct():
    """One 42 m stone arch bay, deck underside at y=0, running along z, pier centred on z=0."""
    b = B('viaduct_bay', 81)
    L, w = 42, 7.2
    pw = 7
    b.box('stone', (0, -20, 0), (w, 24, pw), .15); b.box('stone', (0, -8.6, 0), (w + 1, 1.1, pw + 1), .15); b.box('stone', (0, -33.5, 0), (w + 1.4, 3.4, pw + 1.4), .2)
    for s in (-1, 1): b.box('stone', (s * (w / 2 + .5), -20, 0), (1.4, 24, 2.6), .2); b.lathe('stone', [(1.6, -9), (1.6, 1.2)], 8, (s * (w / 2 + .4), 0, 0))
    half = (L - pw) / 2
    n = 9
    for e in (-1, 1):  # half arches on both sides of the pier
        pts = []
        for k in range(n + 1): a = math.pi / 2 * k / n; pts.append((e * (L / 2 - half * math.cos(a)), -8.5 + 7.2 * math.sin(a)))
        for (z0, y0), (z1, y1) in zip(pts, pts[1:]):
            for s in (-1, 1):
                q = [(s * w / 2, y0, z0), (s * w / 2, 0, z0), (s * w / 2, 0, z1), (s * w / 2, y1, z1)]
                b.face('stone', q if s * e > 0 else q[::-1])
            q = [(-w / 2, y0, z0), (w / 2, y0, z0), (w / 2, y1, z1), (-w / 2, y1, z1)]
            b.face('stone', q if e > 0 else q[::-1])
        for k in range(n):  # voussoirs
            a0, a1 = math.pi / 2 * (k + .06) / n, math.pi / 2 * (k + .94) / n
            for s in (-1, 1):
                def V(a, o): return (s * (w / 2 + .18), -8.5 + (7.2 + o) * math.sin(a), e * (L / 2 - (half + o) * math.cos(a)))
                q = [V(a0, 0), V(a0, 1.1), V(a1, 1.1), V(a1, 0)]
                b.face('stone', q if s * e > 0 else q[::-1])
    for s in (-1, 1):
        b.box('stone', (s * (w / 2 + .35), .25, 0), (1.1, .6, L + .1), .08); b.box('stone', (s * (w / 2 + .55), 2.1, 0), (.7, .34, L + .1), .06)
        for k in range(21): b.box('stone', (s * (w / 2 + .55), 1.2, -L / 2 + (k + .5) * 2), (.42, 1.6, .5), .06)
    # the pier stands on its own drifting rock
    seg = 14
    prof = [(0, -78), (2, -72), (4.6, -60), (7.6, -48), (10.4, -40), (11, -36.5), (9.4, -35), (0, -34.4)]
    loops = []
    for i, (r, y) in enumerate(prof): loops.append([(r * math.cos(-TAU * k / seg) * (1 + .18 * math.sin(k * 2.3 + i * 1.7)), y + (1.6 * math.sin(k * 1.7 + i) if 0 < i < 5 else 0), r * math.sin(-TAU * k / seg) * (1 + .18 * math.sin(k * 1.9 + i))) for k in range(seg)])
    b.loft('rock', loops[:7], along=[0, 6, 18, 30, 38, 42, 45]); b.loft('grass', loops[6:], along=[0, 8])
    for k in range(7): a = k * .9; b.ball('foliage', 1.6, (8.6 * math.cos(a), -34.6, 8.6 * math.sin(a)), 7, 5)
    return b


def trestle(legs=True):
    """Steel viaduct bent, 42 m bay, deck underside at y=0. Without legs it is the span that crosses another line."""
    b = B('steel_bay' if legs else 'steel_span', 82)
    L, D = 42, 64
    for z in (-3, 3) if legs else ():
        for s in (-1, 1):
            b.beam('ironwork', (s * 3.4, 0, z), (s * 8.4, -D, z * 1.5), .7)
        for k in range(1, 7):
            y0, y1 = -D * (k - 1) / 6, -D * k / 6; w0, w1 = 3.4 + 5 * (k - 1) / 6, 3.4 + 5 * k / 6
            b.beam('ironwork', (-w1, y1, z * (1 + k / 12)), (w1, y1, z * (1 + k / 12)), .4)
            b.beam('ironwork', (-w0, y0, z), (w1, y1, z * (1 + k / 12)), .26); b.beam('ironwork', (w0, y0, z), (-w1, y1, z * (1 + k / 12)), .26)
    for s in (-1, 1):
        for k in range(1, 7) if legs else ():
            w = 3.4 + 5 * k / 6; y = -D * k / 6; q = 3 * (1 + k / 12); b.beam('ironwork', (s * w, y, -q), (s * w, y, q), .36)
        x = s * 3.3  # deck truss
        b.beam('ironwork', (x, -.2, -L / 2), (x, -.2, L / 2), .5); b.beam('ironwork', (x, -4.4, -L / 2), (x, -4.4, L / 2), .42)
        for k in range(12):
            z0, z1 = -L / 2 + k * 3.5, -L / 2 + (k + 1) * 3.5
            b.beam('ironwork', (x, -.2 if k % 2 else -4.4, z0), (x, -4.4 if k % 2 else -.2, z1), .26); b.beam('ironwork', (x, -4.4, z1), (x, -.2, z1), .2)
        b.tube('ironwork', [(s * 4.6, 1.6, -L / 2), (s * 4.6, 1.6, L / 2)], .07, 5)
        for k in range(11): b.beam('ironwork', (s * 4.6, -.4, -L / 2 + 2 + k * 3.8), (s * 4.6, 1.6, -L / 2 + 2 + k * 3.8), .1)
    for k in range(7): b.beam('ironwork', (-3.3, -4.4, -L / 2 + 3.5 + k * 5.8), (3.3, -4.4, -L / 2 + 3.5 + k * 5.8), .26)
    if not legs: return b
    b.box('stone', (0, -D - 2, 0), (22, 4.4, 15), .4)
    loops = []
    for i, (r, y) in enumerate([(0.3, -D - 46), (3, -D - 36), (7, -D - 22), (11, -D - 10), (14, -D - 4), (12.6, -D - 1.5)]): loops.append([(r * math.cos(-TAU * k / 14) * (1 + .16 * math.sin(k * 2.3 + i)), y, r * math.sin(-TAU * k / 14) * (1 + .16 * math.sin(k * 1.9 + i * 2))) for k in range(14)])
    b.loft('rock', loops, along=[0, 10, 24, 36, 43, 46]); b.face('grass', loops[-1])
    return b


def suspension():
    """Brass suspension tower with catenary cables spanning a 126 m bay along z."""
    b = B('suspension_bay', 83)
    L = 126
    for s in (-1, 1):
        x = s * 6
        b.beam('ironwork', (x * 1.25, -30, 0), (x, 0, 0), 1.6, 2.2, .1); b.beam('ironwork', (x, 0, 0), (x * .82, 30, 0), 1.3, 1.9, .1)
        b.lathe('brass', [(1.2, 29.5), (1.5, 30.2), (1, 31), (.5, 32.5), (.7, 33.3), (0, 34.5)], 10, (x * .82, 0, 0))
        def cab(z): t = abs(z) / (L / 2); return 2.4 + 27 * (1 - t) ** 2
        for e in (-1, 1):
            b.tube('brass', [(x * (.82 + .1 * k / 14), cab(e * L / 2 * k / 14), e * L / 2 * k / 14) for k in range(15)], .28, 6)
            for k in range(1, 14): z = e * L / 2 * k / 14; b.beam('steel', (x * (.82 + .1 * k / 14), cab(z), z), (x * .92, -.6, z), .09)
        b.beam('ironwork', (x * .92, -.7, -L / 2), (x * .92, -.7, L / 2), .5, .8)
        b.tube('ironwork', [(x * .92, 1.5, -L / 2), (x * .92, 1.5, L / 2)], .07, 5)
    for y in (13.2, 21, 28): w = 6 * (1 - .18 * y / 30); b.beam('ironwork', (-w, y, 0), (w, y, 0), .8, 1.1)
    for y0, y1 in ((13.2, 21), (21, 28)):
        w0, w1 = 6 * (1 - .18 * y0 / 30), 6 * (1 - .18 * y1 / 30); b.beam('ironwork', (-w0, y0, 0), (w1, y1, 0), .4); b.beam('ironwork', (w0, y0, 0), (-w1, y1, 0), .4)
    for y in (-8, -18): b.beam('ironwork', (-6 * (1 - y / 120), y, 0), (6 * (1 - y / 120), y, 0), .8, 1)
    for k in range(22): b.beam('ironwork', (-5.6, -.9, -L / 2 + 3 + k * 5.8), (5.6, -.9, -L / 2 + 3 + k * 5.8), .4)
    loops = []
    for i, (r, y) in enumerate([(0.3, -82), (3, -70), (7, -54), (12, -40), (14.5, -33), (13, -30.5)]): loops.append([(r * math.cos(-TAU * k / 14) * (1 + .16 * math.sin(k * 2.3 + i)), y, r * math.sin(-TAU * k / 14) * (1 + .16 * math.sin(k * 1.9 + i * 2))) for k in range(14)])
    b.loft('rock', loops, along=[0, 12, 28, 42, 50, 53]); b.face('grass', loops[-1])
    for k in range(6): a = k * 1.05; b.ball('foliage', 1.9, (10 * math.cos(a), -30.2, 10 * math.sin(a)), 7, 5)
    return b


def airship():
    """36 m hull along x, nose towards -x."""
    b = B('airship', 91)
    prof = [(0, -18), (1.4, -17.6), (3.4, -16), (5.2, -13), (6.3, -8.5), (6.7, -3), (6.5, 3), (5.6, 8.5), (4, 13), (2, 16.6), (.6, 18.2), (0, 18.5)]
    loops = []
    seg = 24
    for r, x in prof: loops.append([(x, r * math.cos(TAU * k / seg) * (1 + .045 * abs(math.cos(k * math.pi / 3))), r * math.sin(TAU * k / seg) * (1 + .045 * abs(math.cos(k * math.pi / 3)))) for k in range(seg)])
    b.loft('paint', loops, along=[p[1] for p in prof], mats=['paint' if (k // 3) % 2 else 'canvas' for k in range(seg)])
    for x, r in ((-13, 5.2), (-8.5, 6.3), (-3, 6.7), (3, 6.5), (8.5, 5.6), (13, 4)): b.ring('brass', r * 1.03, .15, (x, 0, 0), 28, 5, 'x')
    b.lathe('brass', [(0, -18.8), (1.2, -18.2), (2.2, -17)], 14, axis='x')
    for k in range(4):
        with b.at(rx=k * math.pi / 2 + math.pi / 4):
            b.prism('canvas', [(10.5, 3.4), (17.5, 1.2), (18.8, 7.2), (14.8, 8.4)], -.14, .14); b.tube('brass', [(10.5, 3.4, 0), (14.8, 8.4, 0), (18.8, 7.2, 0), (17.5, 1.2, 0)], .16, 5)
    # galleon-like gondola
    hull = []
    for x, w, y0, y1 in ((-7.2, .2, -8.9, -7.4), (-6, 1.3, -10.2, -7.6), (-3, 2.0, -10.8, -7.9), (2, 2.1, -10.8, -7.9), (5, 1.8, -10.4, -7.5), (6.6, 1.3, -9.6, -7.0)):
        hull.append([(x, y1, w), (x, (y0 + y1) / 2, w * .96), (x, y0 + .3, w * .5), (x, y0 + .3, -w * .5), (x, (y0 + y1) / 2, -w * .96), (x, y1, -w)])
    b.loft('wood', hull, along=[0, 1.6, 4.6, 9.6, 12.6, 14.2], caps=True)
    for s in (-1, 1):
        b.tube('brass', [(-7.2, -7.3, s * .2), (-6, -7.5, s * 1.35), (-3, -7.8, s * 2.05), (2, -7.8, s * 2.15), (5, -7.4, s * 1.85), (6.6, -6.9, s * 1.3)], .13, 5)
        for x in (-5, -1.5, 2, 5): b.tube('iron', [(x, -7.7, s * 1.8), (x * 1.15, -5.0, s * 3.6)], .06, 4)
        for x in (-3, -1.2, .6, 2.4):
            with b.at(x, -9.2, s * 2.05, ry=0 if s > 0 else math.pi): b.window(.9, .9, 'brass', False, False, t=.1, depth=.14)
        with b.at(4.5, -8.8, s * 4):  # engine pods and propellers
            b.lathe('copper', [(0, -1.8), (.6, -1.4), (.8, 0), (.6, 1.4), (.2, 1.9)], 12, axis='x'); b.beam('iron', (0, 0, 0), (-.4, 1, -s * 2.2), .16)
            for k in range(3):
                with b.at(2.0, 0, 0, rx=TAU * k / 3): b.beam('wood', (0, 0, 0), (.1, 2.2, 0), .34, .08)
    b.box('cream', (1, -7.0, 0), (6, 1.4, 2.6), .2); b.lathe('roofpaint', [(1.7, -3.4), (1.7, 3.4)], 10, (1, -6.4, 0), 'x', -math.pi, 0) 
    return b


def cabin():
    b = B('gondola_cabin', 92)
    b.beam('iron', (0, 0, 0), (0, -7, 0), .3); b.ring('brass', .9, .16, (0, .5, 0), 12, 5, 'x'); b.box('iron', (0, 0, 0), (.5, .7, 3.4), .1)
    b.lathe('paint', [(0, -14.6), (2.2, -14.5), (3.2, -13.8), (3.5, -12.6), (3.5, -11.9)], 16, squash=1.25); b.lathe('cream', [(3.42, -11.9), (3.3, -9.2)], 16, squash=1.25)
    b.lathe('roofpaint', [(3.9, -9.25), (3.7, -8.8), (2.6, -7.7), (1, -7.0), (0, -6.8)], 16, squash=1.25); b.ring('brass', 3.56, .15, (0, -11.9, 0), 20, 5, squash=1.25); b.ring('brass', 3.8, .13, (0, -9.2, 0), 20, 5, squash=1.25)
    for k in range(10):
        a = TAU * k / 10
        with b.at(3.42 * math.cos(a), -11.5, 3.42 * 1.25 * math.sin(a), ry=-a + math.pi / 2): b.window(1.35, 1.8, 'brass', False, False, t=.1, depth=.12)
    b.lathe('brass', [(0, -15.8), (.5, -15.2), (.9, -14.5)], 10)
    return b


def pylon():
    b = B('cable_pylon', 93)
    for sx in (-1, 1):
        for sz in (-1, 1): b.beam('ironwork', (sx * 4.6, -62, sz * 4.6), (sx * .9, 0, sz * .9), .6)
    for k in range(8):
        y0, y1 = -62 + k * 7.75, -62 + (k + 1) * 7.75; w0, w1 = 4.6 - 3.7 * k / 8, 4.6 - 3.7 * (k + 1) / 8
        for q in range(4):
            with b.at(ry=q * math.pi / 2): b.beam('ironwork', (-w0, y0, w0), (w1, y1, w1), .24); b.beam('ironwork', (w0, y0, w0), (-w1, y1, w1), .24); b.beam('ironwork', (-w1, y1, w1), (w1, y1, w1), .26)
    b.box('stone', (0, -63, 0), (13, 3, 13), .3); b.ring('brass', 2, .3, (0, .4, 0), 16, 6, 'x'); b.box('iron', (0, -.4, 0), (3, .8, 3), .1)
    return b


def aqueduct_bridge():
    """Decorative 24 m footbridge span between the city towers, along z."""
    b = B('sky_bridge', 94)
    L = 24
    b.box('stone', (0, 0, 0), (4.6, .9, L + .2), .05)
    pts = [(-L / 2 + L * k / 12, -5.2 * (2 * abs(k / 12 - .5)) ** 2 - .4) for k in range(13)]
    for s in (-1, 1):
        for (z0, y0), (z1, y1) in zip(pts, pts[1:]):
            q = [(s * 2.1, y0, z0), (s * 2.1, 0, z0), (s * 2.1, 0, z1), (s * 2.1, y1, z1)]; b.face('stone', q if s > 0 else q[::-1])
        b.box('stone', (s * 2.1, 1.7, 0), (.5, .3, L + .1), .05)
        for k in range(12): b.lathe('stone', [(.2, .4), (.28, .8), (.13, 1.2), (.2, 1.6)], 5, (s * 2.1, 0, -L / 2 + 1 + k * 2))
    for (z0, y0), (z1, y1) in zip(pts, pts[1:]): b.face('stone', [(-2.1, y0, z0), (2.1, y0, z0), (2.1, y1, z1), (-2.1, y1, z1)])
    for e in (-1, 1):
        with b.at(2.1, 1.85, e * 6): b.lantern(0, 1.3)
    return b
