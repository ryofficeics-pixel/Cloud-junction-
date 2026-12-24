"""Biome-specific scenery: tunnel portals, coast, desert and snow country."""
import math
import random

import numpy as np
from mathutils import noise, Vector
from builder import B, TAU
from buildings import balustrade, conical_roof, gable_roof, ring_windows
import nature as nt


def portal():
    """Tunnel mouth facing -z. Rail top y=0; clear arch 16 m wide, 14 m high (springing at y=6)."""
    b = B('tunnel_portal', 301); R, Y, W, H = 8.0, 6.0, 19, 21.5
    n = 16
    arch = [(R * math.cos(math.pi * k / n), Y + R * math.sin(math.pi * k / n)) for k in range(n + 1)]
    pts = [(R, -3)] + arch + [(-R, -3)]
    # spandrel wall, as quads fanning from the arch to the outer frame
    def frame(x, y):
        if y < Y: return (math.copysign(W, x), y)
        a = math.atan2(y - Y, x); t = min(W / max(1e-6, abs(math.cos(a))), (H - Y) / max(1e-6, math.sin(a))); return (math.cos(a) * t, Y + math.sin(a) * t)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        o0, o1 = frame(x0, y0), frame(x1, y1); q = [(x0, y0, 0), (x1, y1, 0), (*o1, 0), (*o0, 0)]
        if abs(o0[0] - W) < 1e-6 and o1[1] >= H - 1e-6 and abs(o1[0]) < W: b.face('stone', [(*o0, 0), (*o1, 0), (W, H, 0)])
        if abs(o1[0] + W) < 1e-6 and o0[1] >= H - 1e-6 and abs(o0[0]) < W: b.face('stone', [(*o0, 0), (*o1, 0), (-W, H, 0)])
        b.face('stone', q); b.face('stone', [(x0, y0, 0), (x0, y0, 34), (x1, y1, 34), (x1, y1, 0)])
    b.box('stone', (0, H - .5, 17.2), (W * 2, 1, 34)); 
    for s in (-1, 1): b.box('stone', (s * (W - .5), H / 2 - 4, 17.2), (1, H + 5, 34))
    # voussoir ring, keystone, imposts
    for k in range(n + 1):
        a0, a1 = math.pi * (k - .5 + .04) / n, math.pi * (k + .5 - .04) / n; r0, r1 = R - .1, R + (2.0 if k % 2 else 1.6); a0, a1 = max(0, a0), min(math.pi, a1)
        b.prism('paving', [(r0 * math.cos(a0), Y + r0 * math.sin(a0)), (r1 * math.cos(a0), Y + r1 * math.sin(a0)), (r1 * math.cos(a1), Y + r1 * math.sin(a1)), (r0 * math.cos(a1), Y + r0 * math.sin(a1))], -.55, .2)
    b.prism('stone', [(-1.0, Y + R - .5), (1.0, Y + R - .5), (1.5, Y + R + 3), (-1.5, Y + R + 3)], -1.3, .2)
    for s in (-1, 1):
        b.box('stone', (s * (R + .9), 1.4, -.25), (2.2, 9, 1.4), .12); b.box('stone', (s * (R + .9), Y, -.35), (2.7, .8, 1.8), .1)
        # flanking pilaster towers with caps
        b.box('stone', (s * 15.4, 9, -.8), (5, 25, 3.6), .25)
        for y in (2, 8, 14): b.box('paving', (s * 15.4, y, -.8), (5.5, .7, 4.1), .1)
        b.box('stone', (s * 15.4, 22, -.8), (6.4, 1.1, 5), .15); b.prism('stone', [(s * 15.4 - 2.9, 22.5), (s * 15.4 + 2.9, 22.5), (s * 15.4, 25.6)], -3, 1.4); b.ball('brass', .6, (s * 15.4, 26, -.8), 10, 7)
        with b.at(s * 12.2, 8.2, -1.0): b.beam('iron', (0, .9, .9), (0, .9, 0), .16); b.lantern(0, 1.5)
        with b.at(s * 27, 0, 3.2, ry=s * .42):  # wing walls stepping down into the cutting
            for k in range(5): b.box('stone', (s * (k * 3.4 - 6), 5 - k * 2.4, 0), (3.6, 17 - k * 2.6, 1.8), .15); b.box('paving', (s * (k * 3.4 - 6), 13.7 - k * 3.7, 0), (3.8, .5, 2.3), .08)
    for k in range(13): b.box('stone', ((k - 6) * 2.1, H + .8, -.3), (1.25, 1.7, 1.2), .12)
    b.box('paving', (0, H - .2, -.4), (26, .8, 1.8), .1); b.box('paving', (0, Y + R + 4, -.25), (9, 1.9, .7), .12); b.box('brass', (0, Y + R + 4, -.62), (7.6, 1.1, .1), .04)
    return b


def lighthouse():
    b = B('lighthouse', 302)
    b.lathe('stone', [(9, -5), (8.4, 0), (8.6, 1), (7.2, 1.4)], 20)
    prof = lambda y: 5.4 - 2.0 * min(1, y / 34) ** .8
    for k in range(6):
        y0, y1 = 1.4 + k * 5.6, 1.4 + (k + 1) * 5.6; b.lathe('red' if k % 2 else 'cream', [(prof(y0 + (y1 - y0) * j / 4), y0 + (y1 - y0) * j / 4) for j in range(5)], 24)
    for k in range(5):
        a = -.9 + k * 1.1; r = prof(5 + k * 5.6)
        with b.at(r * math.cos(a), 5 + k * 5.6, r * math.sin(a), ry=-a + math.pi / 2): b.window(1.1, 2.2, 'stone', True, True, t=.3, depth=.5)
    b.lathe('stone', [(3.4, 34.4), (5.2, 35.6), (5.4, 36.4), (0, 36.4)], 24); balustrade(b, 5.1, 36.4, 1.2, 20, 'iron')
    b.lathe('iron', [(2.8, 36.4), (2.8, 37.6), (2.6, 37.7)], 16); b.lathe('glassroof', [(2.6, 37.7), (2.6, 41.4)], 16); b.lathe('headlight', [(0, 37.8), (.9, 38.4), (1.3, 39.5), (.9, 40.6), (0, 41.2)], 12)
    for k in range(8): a = TAU * k / 8; b.cyl('iron', .09, 37.6, 41.5, 5, (2.62 * math.cos(a), 0, 2.62 * math.sin(a)))
    b.lathe('red', [(3.3, 41.3), (3.2, 41.7), (2.2, 43.1), (.5, 44), (0, 44.2)], 16); b.ball('brass', .45, (0, 44.4, 0), 8, 6); b.cyl('iron', .07, 44.4, 48, 5)
    with b.at(12, 0, 0):  # keeper's cottage
        b.box('plaster', (0, 2.2, 0), (9, 5.4, 7), .06); gable_roof(b, 9, 7, 4.9, 3.4)
        with b.at(-1.6, .1, 3.5): b.box('door', (0, 1.5, .1), (1.5, 3, .25), .05)
        with b.at(2, 1.6, 3.5): b.window(1.4, 1.8, shutters='shutter', box=True)
    return b


def beach_hut():
    """Stilted palm-thatch hut with a veranda."""
    b = B('beach_hut', 303)
    for x in (-4.4, 0, 4.4):
        for z in (-3.6, 3.6): b.cyl('timber', .26, -4, 2.4, 7, (x, 0, z))
    for k in range(18): b.box('wood', (0, 2.5, -5 + k * .62), (10.4, .18, .57), .03)
    b.box('wood', (0, 4.4, -1.4), (8.6, 3.7, 5.6), .05)
    for s in (-1, 1):
        for z in (-4.2, 1.4): b.box('timber', (s * 4.3, 4.4, z), (.35, 3.8, .35), .05)
    with b.at(-1.7, 2.6, 1.42): b.box('door', (0, 1.35, .06), (1.5, 2.7, .16), .04)
    with b.at(2, 3.6, 1.42): b.window(1.9, 1.5, 'timber', shutters='shutter', box=True, t=.2)
    for s in (-1, 1):
        with b.at(s * 4.32, 3.7, -1.5, ry=s * math.pi / 2): b.window(1.6, 1.4, 'timber', t=.2)
    for x in (-4.9, -1.6, 1.6, 4.9): b.cyl('timber', .14, 2.5, 6.1, 6, (x, 0, 5.4))
    b.tube('timber', [(-4.9, 3.7, 5.4), (-1.6, 3.7, 5.4)], .09, 5); b.tube('timber', [(1.6, 3.7, 5.4), (4.9, 3.7, 5.4)], .09, 5)
    # layered thatch: hipped courses
    for k in range(6):
        t = k / 6; w, d, y = 7.0 * (1 - t) + .8, 7.6 * (1 - t) + .15, 5.6 + 4.9 * t; w2, d2, y2 = 7.0 * (1 - t - 1 / 6) + .8 + .5, 7.6 * (1 - t - 1 / 6) + .15 + .5, y + 1.15
        o, i = [(-w, y, -d), (w, y, -d), (w, y, d), (-w, y, d)], [(-w2 + .5, y2, -d2 + .5), (w2 - .5, y2, -d2 + .5), (w2 - .5, y2, d2 - .5), (-w2 + .5, y2, d2 - .5)]
        for j in range(4): q = (j + 1) % 4; b.face('thatch', [o[j], i[j], i[q], o[q]]); b.face('thatch', [o[q], (o[q][0] * .93, y - .28, o[q][2] * .93), (o[j][0] * .93, y - .28, o[j][2] * .93), o[j]])
    for k in range(5): b.box('wood', (-.0, 2.1 - k * .52, 6.4 + k * .55), (2.4, .14, .5), .03)
    with b.at(0, 5.0, 5.0): b.lantern(0, .7)
    return b


def pier():
    """Timber jetty, 48 m, deck at y=0, running out along +z."""
    b = B('pier', 304)
    for k in range(60): b.box('wood', (b.rng.uniform(-.05, .05), 0, .4 + k * .8), (5, .2, .74), .03)
    for k in range(9):
        for s in (-1, 1): b.cyl('timber', .32, -9, .9 if k % 2 else .2, 7, (s * 2.3, 0, 1 + k * 5.8))
        b.beam('timber', (-2.3, -.5, 1 + k * 5.8), (2.3, -.5, 1 + k * 5.8), .34); b.beam('timber', (-2.3, -3.4, 1 + k * 5.8), (2.3, -.7, 1 + k * 5.8), .2)
    for k in range(17): b.box('wood', (0, 0.01, 48 + k * .8), (13, .2, .74), .03)
    for x in (-6, 6):
        for z in (49, 60): b.cyl('timber', .36, -9, 1, 7, (x, 0, z))
    b.box('plaster', (-2.4, 1.9, 55), (5, 3.6, 5.4), .05); 
    with b.at(-2.4, 0, 55): gable_roof(b, 5, 5.4, 3.7, 2.4)
    with b.at(.12, 1.2, 55, ry=math.pi / 2): b.window(1.4, 1.5, shutters='shutter')
    for z in (12, 32): 
        with b.at(2.3, .1, z): b.cyl('timber', .12, 0, 3.4, 6); b.lantern(3.4, .9)
    return b


def sailboat():
    b = B('sailboat', 305); n = 9; loops = []
    for i in range(n):
        t = i / (n - 1); z = -6 + 12 * t; w = 1.9 * math.sin(math.pi * (.12 + .8 * t)) ** .7 * (1 if i else .15); d = 1.3 * math.sin(math.pi * (.1 + .75 * t)); sheer = .9 + .7 * (1 - t) ** 2
        loops.append([(w, sheer, z), (w * .85, 0, z), (0, -d, z), (-w * .85, 0, z), (-w, sheer, z), (0, sheer - .35, z)][::-1])
    b.loft('cream', loops, along=[k * 1.5 for k in range(n)], mats=['wood', 'cream', 'red', 'red', 'cream', 'wood']); b.face('cream', loops[-1])
    b.cyl('wood', .13, 0, 13, 7, (0, 0, -1), r2=.07); b.tube('wood', [(0, 1.9, -1), (0, 2.0, 5.6)], .09, 6)
    def sail(tack, clew, head, belly, mat):
        T, C, H = map(np.array, (tack, clew, head)); m = 6
        g = [[T * (1 - v) + H * v + (C - T) * u * (1 - v) + np.array([belly * math.sin(math.pi * u) * (1 - v) ** .6, 0, 0]) for u in np.linspace(0, 1, m)] for v in np.linspace(0, 1, m)]
        for i in range(m - 1):
            for j in range(m - 1): b.face(mat, [g[i][j], g[i][j + 1], g[i + 1][j + 1], g[i + 1][j]] if i < m - 2 else [g[i][j], g[i][j + 1], g[i + 1][j]], None)
    sail((0, 2.3, -.8), (0, 2.4, 5.4), (0, 12.6, -.95), 1.0, 'canvas'); sail((0, 1.8, -5.9), (.5, 2.2, -1.5), (0, 11.6, -1.1), .8, 'sail')
    return b


def parasol():
    b = B('parasol', 306)
    for k in range(8):
        a, c = TAU * k / 8, TAU * (k + 1) / 8; P = lambda q, r, y: (r * math.cos(q), y, r * math.sin(q)); m = 'canvas' if k % 2 else 'red'
        b.face(m, [P(a, 2.3, 2.7), P(a, 1.3, 3.25), P(c, 1.3, 3.25), P(c, 2.3, 2.7)]); b.face(m, [P(a, 1.3, 3.25), (0, 3.5, 0), P(c, 1.3, 3.25)])
    b.cyl('fencewood', .05, -.4, 3.6, 6)
    for s in (-1, 1):
        with b.at(s * 1.5, 0, .5, ry=s * .12):
            b.box('fencewood', (0, .45, .5), (.9, .1, 2.0), .03); 
            with b.at(0, .45, -.5, rx=.75): b.box('canvas', (0, 0, -.55), (.9, .1, 1.3), .03)
            for x in (-.38, .38):
                for z in (-.3, 1.3): b.box('fencewood', (x, .2, z), (.08, .45, .08))
    return b


def adobe():
    b = B('adobe', 307)
    def block(x, z, w, h, d, m='plaster'):
        b.box(m, (x, h / 2 - .5, z), (w, h + 1, d), .55); b.box(m, (x, h + .35, z), (w + .1, .9, d + .1), .35); b.box('terracotta', (x, h + .3, z), (w - 1.1, .95, d - 1.1))
        for k in range(int(w / 1.5)): b.cyl('timber', .17, d / 2 - .4, d / 2 + .8, 7, (x - w / 2 + 1 + k * 1.5, h - .9, z), 'z')
    block(0, 0, 11, 4.8, 8); block(-2.2, -.6, 6, 9, 6); block(6.6, .8, 5, 3.6, 6)
    with b.at(1.2, 0, 4.02): b.box('door', (0, 1.5, .1), (1.6, 3, .2), .05); b.window(1.7, 3.2, 'timber', True, False, t=.3)
    for x, y, z in ((-3, 1.6, 4.02), (4, 1.7, 4.02), (-3.3, 6, 2.42), (-1, 6, 2.42), (6.6, 1.3, 3.82)):
        with b.at(x, y, z): b.window(1.1, 1.5, 'timber', shutters='shutter' if y > 5 else None, t=.22)
    b.beam('timber', (4.6, 4.6, 3.4), (3.2, 0, 5.6), .12); b.beam('timber', (5.3, 4.6, 3.4), (3.9, 0, 5.6), .12)
    for k in range(9): t = k / 9; b.beam('timber', (4.55 - 1.35 * t, 4.4 * (1 - t) + .1, 3.5 + 2.1 * t), (5.25 - 1.35 * t, 4.4 * (1 - t) + .1, 3.5 + 2.1 * t), .09)
    for x, r in ((-4.6, .6), (-5.6, .45), (2.9, .5)): b.lathe('terracotta', [(r * .6, 0), (r, r * .9), (r * .8, r * 1.8), (r * .55, r * 2), (r * .7, r * 2.2)], 10, (x, 0, 4.8)); b.ball('foliage', r * .8, (x, r * 2.5, 4.8), 6, 4)
    return b


# --- plants and rock ------------------------------------------------------------------------------
def palm(name, seed, low=False):
    rng = random.Random(seed); b = B(name, seed); H = rng.uniform(11, 14); lean = rng.uniform(1.5, 3.2); q = rng.uniform(0, TAU)
    axis = lambda t: np.array([math.cos(q) * lean * t ** 1.8, -1 + (H + 1) * t, math.sin(q) * lean * t ** 1.8])
    b.tube('bark', [axis(k / 7) for k in range(8)], [.62, .42, .36, .33, .31, .29, .28, .34], 5 if low else 8); top = axis(1)
    if not low:
        for k in range(1, 14): p = axis(k / 14); b.ring('bark', .37, .06, tuple(p), 7, 4)
        for k in range(4): a = TAU * k / 4; b.ball('coconut', .28, tuple(top + np.array([math.cos(a) * .42, -.25, math.sin(a) * .42])), 7, 5)
    fronds = 9 if low else 15
    for f in range(fronds):
        a = TAU * f / fronds * 1.0 + rng.uniform(-.2, .2); rise = rng.uniform(.0, 1.7); L = rng.uniform(4.6, 5.8); d = np.array([math.cos(a), 0, math.sin(a)]); s = np.array([-math.sin(a), 0, math.cos(a)])
        spine = lambda t: top + d * L * t * (1 - .18 * t) + np.array([0, L * (rise * t * .62 - (.62 + rise * .35) * t * t), 0])
        if low:
            for i in range(3):
                p, r = spine(i / 3), spine((i + 1) / 3); w0, w1 = (.5, 1.1, .9)[i], (1.1, .9, .1)[i]
                for e in (-1, 1): q_ = [p, r, r + s * e * w1 - np.array([0, w1 * .45, 0]), p + s * e * w0 - np.array([0, w0 * .45, 0])]; b.face('frond', q_ if e < 0 else q_[::-1])
            continue
        b.tube('frond', [spine(t / 5) for t in range(6)], [.09, .07, .055, .04, .03, .01], 3)
        n = 13
        for i in range(1, n + 1):
            t = i / n; p = spine(t); fwd = spine(min(1, t + .05)) - spine(t - .05); fwd /= np.linalg.norm(fwd); ln = 1.75 * math.sin(math.pi * (.16 + .8 * t)) ** .8 + .15
            for e in (-1, 1):
                o = s * e * .8 + fwd * .62 + np.array([0, -.28 - .25 * rng.random(), 0]); o /= np.linalg.norm(o); m = p + o * ln * .5 + np.array([0, .1, 0]); w = fwd * .15; tip = p + o * ln + np.array([0, -.28, 0]); q_ = [p - w * .6, m - w, m + w, p + w * .6]
                b.face('frond', q_ if e > 0 else q_[::-1]); q2 = [m - w, tip, m + w]; b.face('frond', q2 if e > 0 else q2[::-1])
    return b


def snowy(name, seed, cards, size, tiers=8, n=13):
    """The pine again, with snow lying on every tier."""
    b, c = nt.pine(name, seed, cards, size, tiers, 9 if tiers > 5 else 6); rng = random.Random(seed + 1)
    for k in range(tiers):
        t = k / tiers; y = 3.6 + 15.4 * t; r = 5.0 * (1 - t) ** .85 + .55; w = [rng.uniform(.82, 1.12) for _ in range(n)]
        lo = [(r * .92 * w[i] * math.cos(-TAU * i / n), y - .12 + .3 * w[i], r * .92 * w[i] * math.sin(-TAU * i / n)) for i in range(n)]; mid = [(r * .55 * math.cos(-TAU * i / n), y + 1.35 * 8 / tiers, r * .55 * math.sin(-TAU * i / n)) for i in range(n)]; hi = [(.12 * math.cos(-TAU * i / n), y + 2.9 * 8 / tiers, .12 * math.sin(-TAU * i / n)) for i in range(n)]
        b.loft('snow', [lo, mid, hi], along=[0, 2, 4])
    return b, c


def cactus(name, seed):
    rng = random.Random(seed); b = B(name, seed)
    def limb(path, r):
        n = 12; ribs = []
        p = [np.array(q, float) for q in path]; rad = [r] * (len(p) - 1) + [r * .3]
        b.tube('cactus', p, rad, n); 
        for i in range(6):
            a = TAU * i / 6; o = np.array([math.cos(a), 0, math.sin(a)]) * r * .97; b.tube('cactus', [q + o * (rad[j] / r) for j, q in enumerate(p)], [r * .16] * len(p), 4)
    H = rng.uniform(6, 8); limb([(0, -.5, 0), (0, H * .5, 0), (.05, H * .92, 0), (.05, H, 0)], .55)
    for k in range(2 + seed % 2):
        a = TAU * k / 3 + rng.uniform(-.4, .4); y = H * rng.uniform(.3, .55); d = np.array([math.cos(a), 0, math.sin(a)]); u = rng.uniform(1.6, 2.8); p = np.array([0, y, 0])
        limb([p, p + d * 1.0 + np.array([0, .1, 0]), p + d * 1.5 + np.array([0, .6, 0]), p + d * 1.55 + np.array([0, u, 0]), p + d * 1.55 + np.array([0, u + .4, 0])], .36)
    b.ball('flowerA', .22, (.05, H + .1, 0), 6, 4)
    return b


def deadtree():
    rng = random.Random(9); b = B('deadtree', 9)
    def grow(p, d, L, r, depth):
        e = p + d * L; m = (p + e) / 2 + np.array([rng.uniform(-.2, .2) * L, 0, rng.uniform(-.2, .2) * L]); b.tube('driftwood', [p, m, e], [r, r * .8, r * .55], 6)
        if depth: 
            for _ in range(3 if depth > 1 else 2): v = d + np.array([rng.uniform(-1, 1), rng.uniform(-.1, .7), rng.uniform(-1, 1)]) * .85; grow(e, v / np.linalg.norm(v), L * rng.uniform(.55, .8), r * .55, depth - 1)
    grow(np.array([0, -.5, 0]), np.array([.12, 1, .05]), 3.4, .5, 3)
    return b


def crag(name, seed, tall=1.0):
    """Weathered outcrop for cliffs, sea stacks and mesas."""
    b = B(name, seed); rng = random.Random(seed); s = seed * 3.1
    for c, r, h in [((0, 0), 5.2, 11 * tall)] + [((math.cos(a) * 4.6, math.sin(a) * 4.6), rng.uniform(2, 3.2), rng.uniform(3, 7) * tall) for a in (rng.uniform(0, 2), rng.uniform(2, 4), rng.uniform(4, 6.2))]:
        seg, rings = 18, 11; loops = []
        for i in range(rings):
            t = i / (rings - 1); loop = []
            for k in range(seg):
                a = -TAU * k / seg; n = nt.fbm((math.cos(a) * 1.3 + c[0], t * h * .16, math.sin(a) * 1.3 + c[1]), 4, s); ledge = .1 * math.sin(t * h * 1.9 + n * 5)
                q = r * (1 - .5 * t ** 1.6) * (1 + .85 * n + ledge) * (1 if i < rings - 1 else .45); loop.append((c[0] + q * math.cos(a), -1.5 + (h + 1.5) * t * (1 + .25 * n) , c[1] + q * math.sin(a)))
            loops.append(loop)
        b.loft('rock', loops, along=[h * i / (rings - 1) for i in range(rings)]); b.face('rock', loops[-1])
    return b


def rock_arch():
    b = B('rock_arch', 311); n, seg, loops = 22, 14, []
    for i in range(n):
        t = i / (n - 1); a = math.pi * t; c = np.array([-15 * math.cos(a), -3 + 19 * math.sin(a) ** .75, 0]); d = np.array([15 * math.sin(a), 19 * math.cos(a) * .8, 0]); d /= np.linalg.norm(d) + 1e-9; u = np.array([-d[1], d[0], 0]); r = 3.0 + 3.4 * abs(2 * t - 1) ** 2.2; loop = []
        for k in range(seg): q = TAU * k / seg; m = r * (1 + .7 * nt.fbm((c[0] * .16 + math.cos(q), c[1] * .16, math.sin(q)), 4, 5)); loop.append(tuple(c + u * m * math.cos(q) + np.array([0, 0, 1]) * m * 1.15 * math.sin(q)))
        loops.append(loop)
    b.loft('rock', loops, along=[i * 2.4 for i in range(n)])
    return b


def ice(name='ice_shard', seed=12):
    b = B(name, seed); rng = random.Random(seed)
    for k in range(6):
        a, d, h, r = rng.uniform(0, TAU), rng.uniform(0, 2.2), rng.uniform(2.5, 6.5), rng.uniform(.5, 1.0); tilt = rng.uniform(0, .35)
        with b.at(math.cos(a) * d, -.4, math.sin(a) * d, rx=tilt * math.sin(a), rz=-tilt * math.cos(a)): b.lathe('ice', [(r, 0), (r * .92, h * .72), (0, h)], 6)
    return b


# asset -> (factory, bake distance, stands on ground)
ASSETS = {
    'tunnel_portal': (portal, 5, False), 'lighthouse': (lighthouse, 5, True), 'beach_hut': (beach_hut, 4, False), 'pier': (pier, 3, False), 'sailboat': (sailboat, 0, False), 'parasol': (parasol, 0, False), 'adobe': (adobe, 4, True),
    'palm_0': (lambda: palm('palm_0', 3), 0, False), 'palm_1': (lambda: palm('palm_1', 8), 0, False), 'palm_far': (lambda: palm('palm_far', 3, True), 0, False), 'cactus_0': (lambda: cactus('cactus_0', 4), 0, False), 'cactus_1': (lambda: cactus('cactus_1', 7), 0, False), 'deadtree': (deadtree, 0, False),
    'crag_0': (lambda: crag('crag_0', 21), 0, False), 'crag_1': (lambda: crag('crag_1', 25, 1.7), 0, False), 'rock_arch': (rock_arch, 0, False), 'ice_shard': (ice, 0, False),
}
FOLIAGE = {'snowpine_0': lambda: snowy('snowpine_0', 5, 200, 2.9), 'snowpine_far': lambda: snowy('snowpine_far', 5, 30, 5.6, 5, 7)}
