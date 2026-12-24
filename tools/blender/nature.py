"""Islands, trees, ground cover and creatures. Islands are unit-sized (radius 1, depth 1); the game scales them."""
import math
import random

import bpy
import numpy as np
from mathutils import noise, Vector
from builder import B, TAU, to_object


def fbm(p, octaves=4, seed=0.0):
    v, a, f = 0, .5, 1
    for _ in range(octaves):
        v += a * noise.noise(Vector((p[0] * f + seed, p[1] * f - seed, p[2] * f + seed * .3))); a *= .5; f *= 2.03
    return v


def island(name, seed, seg, rings, peaks=5, rough=1.0):
    """Sculpted island: living crown, undercut cliff band with strata, and several hanging rock spires."""
    rng = random.Random(seed)
    s = seed * 13.7
    spires = [(rng.uniform(0, TAU), rng.uniform(.18, .62), rng.uniform(.45, .95)) for _ in range(peaks)]
    def outline(a): return 1 + .10 * fbm((math.cos(a) * 1.3, math.sin(a) * 1.3, 0), 3, s) * 2 + .035 * math.sin(a * 3 + seed) + .05 * fbm((math.cos(a) * 5, math.sin(a) * 5, 2), 3, s)
    outs = [outline(TAU * k / seg) for k in range(seg)]
    lo = max(outs) / 1.06; outs = [o / lo for o in outs]
    verts, faces, kinds = [], [], []
    top = 9
    levels = [('t', k / top) for k in range(1, top + 1)] + [('r', (k + 1) / rings) for k in range(rings)]
    for kind, t in levels:
        for k in range(seg):
            a = TAU * k / seg; o = outs[k]
            if kind == 't':
                r = o * t; x, z = math.cos(a) * r, math.sin(a) * r
                y = -.028 * max(0, (t - .86) / .14) ** 2
            else:
                strata = .02 * math.sin(t * 34 + 3 * fbm((math.cos(a), math.sin(a), 0), 2, s)) * (1 - t)
                taper = (1 - t ** 1.75) ** .85
                r = o * (.985 * taper + .015) + strata * rough
                lump = fbm((math.cos(a) * 2.6, t * 2.4, math.sin(a) * 2.6), 4, s)
                r *= 1 + .55 * lump * min(1, t * 5) * rough
                ridge = 1 - abs(fbm((math.cos(a) * 4.5, t * 1.2, math.sin(a) * 4.5), 3, s + 9)) * 3.2
                r *= 1 + .16 * ridge * min(1, t * 6) * rough
                r = max(.004, r)
                x, z = math.cos(a) * r, math.sin(a) * r
                y = -.028 - t * .62
                for sa, sr, sd in spires:  # pull rock down into hanging spires
                    d = math.hypot(x - math.cos(sa) * sr, z - math.sin(sa) * sr)
                    y -= sd * .5 * math.exp(-(d / .17) ** 2) * min(1, t * 2.2)
                y -= .38 * max(0, t - .55) / .45
                y += .05 * lump
            verts.append((x, y, z))
    centre = len(verts); verts.append((0, 0, 0))
    for k in range(seg): faces.append((centre, (k + 1) % seg, k)); kinds.append('ground')
    for i in range(len(levels) - 1):
        for k in range(seg):
            q = (k + 1) % seg
            faces.append((i * seg + k, i * seg + q, (i + 1) * seg + q, (i + 1) * seg + k)); kinds.append('ground')
    last = (len(levels) - 1) * seg
    tip = len(verts); verts.append((0, min(v[1] for v in verts[last:last + seg]) - .02, 0))
    for k in range(seg): faces.append((last + k, last + (k + 1) % seg, tip)); kinds.append('ground')
    b = B(name, seed)
    V = np.array(verts)
    for f in faces: b.face('ground', V[list(f)], [(0, 0)] * len(f))
    return b


def ground_attributes(ob, top_y=-.03):
    """Vertex colour: r = grass amount, b = moss/shade variation. Occlusion is baked into g by Cycles."""
    me = ob.data
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    normals = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('normal', normals); normals = normals.reshape(-1, 3)
    for i, v in enumerate(me.vertices):
        n = normals[i]; x, y, z = v.co.x, v.co.z, -v.co.y
        grass = min(1, max(0, (y + .055) / .03)) if n[2] > -.2 else 0
        ledge = max(0, n[2] - .7) * 1.6 * (1 if y < -.05 else 0)
        col.data[i].color = (max(grass, min(1, ledge)), 1, .5 + .9 * fbm((x * 3, y * 3, z * 3), 3, 4), 1)


# --- vegetation ---------------------------------------------------------------------------------
def foliage_cloud(b, blobs, count, size, rng, mat='leaves', flatten=1.0):
    """Leaf-spray cards over soft blobs. Normals are bent outwards later so crowns shade as volumes."""
    centres = []
    weights = [r * r for _, r in blobs]
    for _ in range(count):
        (c, r) = rng.choices(blobs, weights)[0]
        u, a = rng.uniform(-.75, 1), rng.uniform(0, TAU); s = math.sqrt(1 - u * u)
        n = np.array([s * math.cos(a), u, s * math.sin(a)])
        p = np.array(c) + n * r * rng.uniform(.72, 1.02) * np.array([1, flatten, 1])
        if any(np.linalg.norm((p - np.array(c2)) / np.array([1, flatten, 1])) < r2 * .7 for c2, r2 in blobs): continue
        t = np.cross(n, [rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)]); t /= np.linalg.norm(t) + 1e-6
        k = n * .55 + np.array([rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)]) * .75; k /= np.linalg.norm(k)
        t = np.cross(k, t); t /= np.linalg.norm(t) + 1e-6; q = np.cross(k, t)
        h = size * rng.uniform(.75, 1.25) / 2
        i, j = rng.randrange(2), rng.randrange(2)
        b.face(mat, [p - t * h - q * h, p + t * h - q * h, p + t * h + q * h, p - t * h + q * h], [(i / 2, j / 2), (i / 2 + .5, j / 2), (i / 2 + .5, j / 2 + .5), (i / 2, j / 2 + .5)])
        centres.append(p)
    return centres


def core(b, blobs, mat='leafcore', flatten=1.0, scale=.84, seg=9, rings=6):
    for c, r in blobs:
        prof = [(r * scale * math.sin(math.pi * i / rings), -r * scale * flatten * math.cos(math.pi * i / rings)) for i in range(rings + 1)]
        prof[0], prof[-1] = (0, prof[0][1]), (0, prof[-1][1]); b.lathe(mat, prof, seg, c)


def trunk(b, h, r, rng, branches):
    pts = [(0, -1, 0), (.15, h * .25, .1), (-.2, h * .6, .15), (.1, h, -.1)]
    b.tube('bark', pts, [r * 1.7, r, r * .8, r * .5], 7)
    for (c, br) in branches: b.tube('bark', [(-.1, h * .55, .1), (c[0] * .5, h * .55 + (c[1] - h * .55) * .55, c[2] * .5), c], [r * .5, r * .34, r * .14], 5)
    for k in range(5): a = TAU * k / 5; b.tube('bark', [(math.cos(a) * r * 2.6, -.5, math.sin(a) * r * 2.6), (math.cos(a) * r * 1.2, .35, math.sin(a) * r * 1.2), (0, 1.6, 0)], [r * .2, r * .42, r * .3], 4)


def tree(name, seed, cards, size, low=False):
    rng = random.Random(seed); b = B(name, seed)
    n = rng.randint(6, 7)
    blobs = [((0, 11.4, 0), 3.7)]
    for k in range(n): a = TAU * k / n + rng.uniform(-.3, .3); d = rng.uniform(2.6, 3.7); blobs.append(((d * math.cos(a), rng.uniform(7.6, 10.2), d * math.sin(a)), rng.uniform(2.1, 2.9)))
    blobs.append(((rng.uniform(-1.4, 1.4), 14.2, rng.uniform(-1.4, 1.4)), 2.3))
    trunk(b, 9.5, .62, rng, blobs[1:5] if not low else [])
    core(b, blobs, flatten=.85, seg=7 if not low else 6, rings=5 if not low else 4); foliage_cloud(b, blobs, cards, size, rng, flatten=.85)
    return b, (0, 9.4, 0)


def pine(name, seed, cards, size, tiers=8, seg=9):
    rng = random.Random(seed); b = B(name, seed)
    b.tube('bark', [(0, -1, 0), (.1, 8, 0), (0, 19, 0)], [.85, .5, .08], 7)
    for k in range(tiers):
        t = k / tiers; y = 3.6 + 15.4 * t; r = 5.0 * (1 - t) ** .85 + .55
        b.lathe('leafcore', [(r * .74, y - .5), (r * .4, y + 1.1), (.1, y + 2.6 * 8 / tiers)], seg); b.lathe('leafcore', [(.1, y + .3), (r * .74, y - .5)], seg)
        for q in range(max(4, int(cards * (1 - t * .75) / tiers * 1.6))):
            a = rng.uniform(0, TAU); d = r * rng.uniform(.45, .95); p = np.array([d * math.cos(a), y + (r - d) * .42 + rng.uniform(-.25, .3), d * math.sin(a)])
            o = np.array([math.cos(a), -.42, math.sin(a)]); o /= np.linalg.norm(o); s = np.array([-math.sin(a), rng.uniform(-.25, .25), math.cos(a)]); h = size * rng.uniform(.8, 1.2) / 2; i = rng.randrange(2)
            b.face('needles', [p - s * h - o * h, p + s * h - o * h, p + s * h + o * h, p - s * h + o * h], [(i / 2, 1), (i / 2 + .5, 1), (i / 2 + .5, .0), (i / 2, .0)])
    return b, (0, 7, 0)


def bush(name, seed, flower=None):
    rng = random.Random(seed); b = B(name, seed)
    blobs = [((rng.uniform(-1, 1), .7 + rng.uniform(0, .4), rng.uniform(-1, 1)), rng.uniform(.9, 1.3)) for _ in range(4)]
    core(b, blobs, seg=6, rings=4); foliage_cloud(b, blobs, 46, 1.35, rng)
    if flower:
        for _ in range(16): (c, r) = rng.choice(blobs); a, u = rng.uniform(0, TAU), rng.uniform(.1, 1); s = math.sqrt(1 - u * u); b.ball(flower, .16, (c[0] + r * s * math.cos(a) * 1.05, c[1] + r * u * 1.05, c[2] + r * s * math.sin(a) * 1.05), 5, 3)
    return b, (0, -.3, 0)


def tuft(name, seed, blades=16, flower=None):
    rng = random.Random(seed); b = B(name, seed)
    for _ in range(blades):
        a, d = rng.uniform(0, TAU), rng.uniform(0, .75); x, z = d * math.cos(a), d * math.sin(a); f = rng.uniform(0, TAU); h = rng.uniform(.55, 1.15); w = .07; l = rng.uniform(.15, .5)
        s = np.array([math.cos(f), 0, math.sin(f)]); o = np.array([-math.sin(f), 0, math.cos(f)]); p = np.array([x, -.05, z])
        m = p + np.array([0, h * .6, 0]) + o * l * .35; t = p + np.array([0, h, 0]) + o * l
        b.face('blade', [p - s * w, p + s * w, m + s * w * .7, m - s * w * .7], [(0, 0), (1, 0), (1, .6), (0, .6)]); b.face('blade', [m - s * w * .7, m + s * w * .7, t], [(0, .6), (1, .6), (.5, 1)])
    if flower:
        for _ in range(5):
            a, d = rng.uniform(0, TAU), rng.uniform(0, .7); x, z = d * math.cos(a), d * math.sin(a); h = rng.uniform(.6, 1.05); b.tube('blade', [(x, 0, z), (x + .05, h, z)], .02, 3)
            c = np.array([x + .05, h, z])
            for k in range(5): q = TAU * k / 5; e = np.array([math.cos(q), .25, math.sin(q)]) * .17; g = np.array([math.cos(q + .6), .25, math.sin(q + .6)]) * .15; i = np.array([math.cos(q - .6), .25, math.sin(q - .6)]) * .15; b.face(flower, [c, c + i, c + e * 1.2, c + g][::-1])
            b.ball('flowerB', .05, tuple(c + np.array([0, .05, 0])), 5, 3)
    return b


def rock(name, seed):
    rng = random.Random(seed); b = B(name, seed)
    for _ in range(3):
        c = (rng.uniform(-1.1, 1.1), .25, rng.uniform(-1.1, 1.1)); r = rng.uniform(.6, 1.25); loops = []
        for i in range(6):
            t = math.pi * (i + .15) / 5.3; loops.append([(c[0] + r * 1.2 * math.sin(t) * math.cos(-TAU * k / 9) * (1 + .5 * noise.noise(Vector((k * .9, i * .8, seed)))), c[1] - r * .75 * math.cos(t), c[2] + r * math.sin(t) * math.sin(-TAU * k / 9) * (1 + .5 * noise.noise(Vector((k * .9, i * .8, seed))))) for k in range(9)])
        b.loft('rock', loops, along=[0, .6, 1.2, 1.8, 2.4, 3]); b.face('rock', loops[-1])
    return b


def bend_normals(ob, centre, mats=('leaves', 'needles', 'leafcore')):
    """Point foliage normals away from the crown centre: the classic trick for soft, volumetric trees."""
    me = ob.data; ids = {i for i, m in enumerate(me.materials) if m.name in mats}
    c = Vector((centre[0], -centre[2], centre[1])); normals = [Vector(n.vector) for n in me.corner_normals]
    for p in me.polygons:
        if p.material_index in ids:
            for l in p.loop_indices: v = me.vertices[me.loops[l].vertex_index].co - c; normals[l] = (v.normalized() * .85 + Vector((0, 0, .35))).normalized()
    me.normals_split_custom_set(normals)


# --- creatures ----------------------------------------------------------------------------------
def aurelion():
    """Celestial whale-ray, about 120 m long, nose towards -x."""
    b = B('aurelion_body', 101)
    prof = [(-60, .3, .3, 0), (-57, 4, 3.4, -.4), (-50, 8.6, 7.4, -.8), (-38, 12.4, 10.6, -.6), (-22, 14.4, 12.2, 0), (-4, 14.2, 11.6, .6), (14, 11.8, 9.2, 1.2), (32, 8.4, 6.4, 1.6), (48, 5.2, 4.2, 1.4), (58, 3.6, 3.2, 1)]
    seg = 32; loops = []
    fine = []
    for (x0, *p0), (x1, *p1) in zip(prof, prof[1:]):
        for k in range(4): t = k / 4; fine.append((x0 + (x1 - x0) * t, *[u + (v - u) * (t * t * (3 - 2 * t) * .4 + t * .6) for u, v in zip(p0, p1)]))
    fine.append(prof[-1])
    for x, w, h, cy in fine:
        loop = []
        for k in range(seg):
            a = TAU * k / seg; y, z = math.cos(a), math.sin(a)
            yy = y * h * (1 if y > 0 else 1.12); zz = z * w
            if y < -.2 and x < 5: yy += .28 * math.cos(k * math.pi) * min(1, (-y - .2) * 3)  # throat pleats
            if y > .93: yy += 1.1 * math.exp(-((x + 5) / 26) ** 2)
            loop.append((x, cy + yy, zz))
        loops.append(loop)
    mats = ['belly' if 11 <= k < 21 else 'hide' for k in range(seg)]
    b.loft('hide', loops, along=[p[0] for p in fine], mats=mats)
    for s in (-1, 1):
        b.ball('glow', .85, (-44, -.6, s * 11.0), 12, 7); b.ball('iron', .5, (-44.6, -.6, s * 11.45), 10, 6)
        for k in range(26):  # constellation markings
            x = -40 + k * 3.6; w = np.interp(x, [p[0] for p in fine], [p[1] for p in fine]); h = np.interp(x, [p[0] for p in fine], [p[2] for p in fine]); c = np.interp(x, [p[0] for p in fine], [p[3] for p in fine]); a = .95 + .32 * math.sin(k * .8)
            b.ball('glow', .34 + .3 * (k % 3 == 0), (x, c + h * math.cos(a), s * w * math.sin(a)), 7, 4)
    parts = [(b, (0, 0, 0))]
    for i, (x, span, chord) in enumerate(((-16, 52, 26), (18, 28, 15))):
        w = B(f'aurelion_wing{i}', 102 + i)  # +z side; mirrored in the game
        n = 12; top, bot = [], []
        for k in range(n + 1):
            t = k / n; c = chord * (1 - t ** 1.7) + .5; sweep = 20 * t ** 1.6 * (span / 52); y = 5 * math.sin(t * 2.4) * (span / 52); th = 1.5 * (1 - t) + .12
            row = []
            for j in range(9): u = j / 8; row.append((x * 0 + (u - .4) * c + sweep + (.9 * math.sin(k * 2.1) if j == 8 else 0), y, t * span, th * 4 * u * (1 - u) ** .6))
            top.append([(a, yy + q, z) for a, yy, z, q in row]); bot.append([(a, yy - q * .5, z) for a, yy, z, q in row])
        for k in range(n):
            for j in range(8):
                w.face('hide' if j < 5 and k < 7 else 'fin', [top[k][j], top[k + 1][j], top[k + 1][j + 1], top[k][j + 1]]); w.face('belly', [bot[k][j], bot[k][j + 1], bot[k + 1][j + 1], bot[k + 1][j]])
            w.ball('glow', .4, tuple(np.array(top[k][2]) + np.array([0, .1, 0])), 6, 4)
        parts.append((w, (x, -2, 9 if i == 0 else 7)))
    f = B('aurelion_fluke', 105)
    for s in (-1, 1):
        n = 8
        for k in range(n):
            def P(kk, u, side):
                t = kk / n; c = 13 * (1 - t ** 1.5) + .4; return (u * c + 12 * t ** 1.4, 1.6 * math.sin(t * 2) + side * .7 * (1 - t) * 4 * u * (1 - u), s * t * 20)
            for j in range(5):
                q = [P(k, j / 5, 1), P(k + 1, j / 5, 1), P(k + 1, (j + 1) / 5, 1), P(k, (j + 1) / 5, 1)]; r = [P(k, j / 5, -1), P(k, (j + 1) / 5, -1), P(k + 1, (j + 1) / 5, -1), P(k + 1, j / 5, -1)]
                f.face('hide' if k < 3 else 'fin', q if s > 0 else q[::-1]); f.face('belly', r if s > 0 else r[::-1])
    parts.append((f, (58, 1, 0)))
    return parts
