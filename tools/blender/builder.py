"""Small mesh-building toolkit on top of Blender's bpy.

Everything is authored in the game's coordinates (x right, y up, z back, metres) and converted to
Blender's z-up space on the way out; the glTF exporter converts it back. UV0 is in texture-tile
units so shared tiling materials keep one scale everywhere, UV1 is the unique bake layout.
"""
import math
import random
from contextlib import contextmanager

import bpy
import numpy as np

TAU = math.pi * 2
# Metres covered by one repeat of each tiling texture.
TILE = {'plaster': 7, 'stone': 5, 'roof': 3.2, 'wood': 3, 'timber': 3, 'paving': 5, 'paint': 5, 'rock': 24, 'thatch': 3}


def tile_size(mat):
    return TILE.get(mat.split('_')[0], 4)


def rot(ax=0, ay=0, az=0):
    cx, sx, cy, sy, cz, sz = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)
    x = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return y @ x @ z


AXIS = {'y': np.eye(3), 'z': np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]]), 'x': np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]])}


class B:
    def __init__(self, name, seed=1):
        self.name = name
        self.faces = []  # (material, points, uvs)
        self.stack = [np.eye(4)]
        self.rng = random.Random(seed)

    @contextmanager
    def at(self, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
        m = np.eye(4)
        m[:3, :3] = rot(rx, ry, rz) * (np.array(s) if np.isscalar(s) else np.array(s)[None, :])
        m[:3, 3] = (x, y, z)
        self.stack.append(self.stack[-1] @ m)
        try:
            yield self
        finally:
            self.stack.pop()

    def face(self, mat, pts, uvs=None):
        pts = np.asarray(pts, float)
        if uvs is None:
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0]) if len(pts) == 3 else np.cross(pts[2] - pts[0], pts[3] - pts[1])
            a = int(np.argmax(np.abs(n)))
            t = tile_size(mat)
            if a == 0: uvs = [(p[2] / t, p[1] / t) for p in pts]
            elif a == 1: uvs = [(p[0] / t, p[2] / t) for p in pts]
            else: uvs = [(p[0] / t, p[1] / t) for p in pts]
        m = self.stack[-1]
        world = pts @ m[:3, :3].T + m[:3, 3]
        if np.linalg.det(m[:3, :3]) < 0:
            world, uvs = world[::-1], uvs[::-1]
        self.faces.append((mat, world, uvs))

    # --- primitives -------------------------------------------------------------------------
    def box(self, mat, c, size, bevel=0.0):
        cx, cy, cz = c
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        b = min(bevel, hx * .9, hy * .9, hz * .9)
        def P(x, y, z): return (cx + x, cy + y, cz + z)
        ix, iy, iz = hx - b, hy - b, hz - b
        for s in (1, -1):
            o = 1 if s > 0 else -1
            q = [P(s * hx, -iy, -iz * o), P(s * hx, iy, -iz * o), P(s * hx, iy, iz * o), P(s * hx, -iy, iz * o)]
            self.face(mat, q)
            q = [P(-ix * o, s * hy, -iz), P(-ix * o, s * hy, iz), P(ix * o, s * hy, iz), P(ix * o, s * hy, -iz)]
            self.face(mat, q)
            q = [P(-ix * o, -iy, s * hz), P(ix * o, -iy, s * hz), P(ix * o, iy, s * hz), P(-ix * o, iy, s * hz)]
            self.face(mat, q)
        if b <= 0: return
        centre = np.array(c)
        def out(q):
            q = np.array(q)
            n = np.cross(q[1] - q[0], q[2] - q[0])
            self.face(mat, q if np.dot(n, q.mean(0) - centre) > 0 else q[::-1])
        for sy in (1, -1):
            for sz in (1, -1): out([P(-ix, sy * hy, sz * iz), P(ix, sy * hy, sz * iz), P(ix, sy * iy, sz * hz), P(-ix, sy * iy, sz * hz)])
            for sx in (1, -1): out([P(sx * ix, sy * hy, -iz), P(sx * ix, sy * hy, iz), P(sx * hx, sy * iy, iz), P(sx * hx, sy * iy, -iz)])
        for sx in (1, -1):
            for sz in (1, -1): out([P(sx * hx, -iy, sz * iz), P(sx * hx, iy, sz * iz), P(sx * ix, iy, sz * hz), P(sx * ix, -iy, sz * hz)])
        for sx in (1, -1):
            for sy in (1, -1):
                for sz in (1, -1): out([P(sx * hx, sy * iy, sz * iz), P(sx * ix, sy * hy, sz * iz), P(sx * ix, sy * iy, sz * hz)])

    def lathe(self, mat, prof, seg=16, c=(0, 0, 0), axis='y', a0=0.0, a1=TAU, squash=1.0):
        """Revolve (radius, height) points, bottom to top, into an outward-facing surface."""
        A, c, t = AXIS[axis], np.array(c, float), tile_size(mat)
        rmax = max(p[0] for p in prof)
        reps = max(1, round(rmax * (a1 - a0) / t))
        length = 0
        def P(r, y, a): return A @ np.array([r * math.cos(a), y, r * math.sin(a) * squash]) + c
        for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
            step = math.hypot(r1 - r0, y1 - y0)
            v0, v1 = length / t, (length + step) / t
            length += step
            for i in range(seg):
                f0, f1 = i / seg, (i + 1) / seg
                a, b = a0 + (a1 - a0) * f0, a0 + (a1 - a0) * f1
                u0, u1 = -f0 * reps, -f1 * reps
                pts = [P(r0, y0, a), P(r1, y1, a), P(r1, y1, b), P(r0, y0, b)]
                uv = [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]
                if r1 < 1e-5: pts, uv = [pts[0], pts[1], pts[3]], [uv[0], uv[1], uv[3]]
                elif r0 < 1e-5: pts, uv = pts[:3], uv[:3]
                self.face(mat, pts, uv)

    def cyl(self, mat, r, y0, y1, seg=12, c=(0, 0, 0), axis='y', r2=None, caps=True):
        r2 = r if r2 is None else r2
        prof = [(r, y0), (r2, y1)]
        if caps: prof = [(0, y0)] + prof + [(0, y1)]
        self.lathe(mat, prof, seg, c, axis)

    def ball(self, mat, r, c=(0, 0, 0), seg=12, rings=7, axis='y', stretch=1.0):
        self.lathe(mat, [(max(0, r * math.sin(math.pi * i / rings)), -r * stretch * math.cos(math.pi * i / rings)) for i in range(rings + 1)], seg, c, axis)

    def ring(self, mat, R, r, c=(0, 0, 0), seg=20, sides=6, axis='y', a0=0, a1=TAU, squash=1.0):
        n = max(3, seg)
        A = AXIS[axis]
        pts = [A @ np.array([R * math.cos(a0 + (a1 - a0) * i / n), 0, R * math.sin(a0 + (a1 - a0) * i / n) * squash]) + np.array(c) for i in range(n + 1)]
        self.tube(mat, pts, r, sides, closed=abs(a1 - a0 - TAU) < 1e-4)

    def tube(self, mat, path, r, sides=6, closed=False, flat=1.0):
        path = [np.array(p, float) for p in path]
        if closed: path = path[:-1] if np.allclose(path[0], path[-1]) else path
        n = len(path)
        loops, along, up = [], [0], None
        for i, p in enumerate(path):
            a = path[(i - 1) % n] if closed or i > 0 else p
            b = path[(i + 1) % n] if closed or i < n - 1 else p
            d = (b - a) / (np.linalg.norm(b - a) + 1e-9)
            if up is None: up = np.array([0, 1, 0.]) if abs(d[1]) < .9 else np.array([1, 0, 0.])
            s = np.cross(d, up); s /= np.linalg.norm(s) + 1e-9
            up = np.cross(s, d)
            rad = r[i] if hasattr(r, '__len__') else r
            loops.append([p + rad * (math.cos(TAU * k / sides) * s - math.sin(TAU * k / sides) * up * flat) for k in range(sides)])
            if i: along.append(along[-1] + np.linalg.norm(p - path[i - 1]))
        self.loft(mat, loops, closed=closed, along=along)

    def loft(self, mat, loops, closed=False, along=None, caps=False, mats=None):
        """Skin a list of equal-length point loops (loop winding: right-hand rule along travel)."""
        t = tile_size(mat)
        k = len(loops[0])
        girth = [0]
        for j in range(k): girth.append(girth[-1] + float(np.linalg.norm(np.array(loops[len(loops) // 2][(j + 1) % k]) - np.array(loops[len(loops) // 2][j]))))
        rng = range(len(loops)) if closed else range(len(loops) - 1)
        for i in rng:
            A, C = loops[i], loops[(i + 1) % len(loops)]
            l0 = along[i] if along else i
            l1 = (along[i + 1] if i + 1 < len(along) else along[i] + 1) if along else i + 1
            for j in range(k):
                q = (j + 1) % k
                m = mats[j] if mats else mat
                if m is None: continue
                self.face(m, [A[j], A[q], C[q], C[j]], [(l0 / t, girth[j] / t), (l0 / t, girth[j + 1] / t), (l1 / t, girth[j + 1] / t), (l1 / t, girth[j] / t)])
        if caps and not closed:
            self.face(mat, list(loops[0])[::-1]); self.face(mat, loops[-1])

    def prism(self, mat, poly, z0, z1, caps=True, side_mat=None):
        """Extrude a counter-clockwise xy polygon along z."""
        for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
            self.face(side_mat or mat, [(x0, y0, z0), (x1, y1, z0), (x1, y1, z1), (x0, y0, z1)])
        if caps:
            t = tile_size(mat)
            uv = [(x / t, y / t) for x, y in poly]
            self.face(mat, [(x, y, z1) for x, y in poly], uv)
            self.face(mat, [(x, y, z0) for x, y in poly][::-1], uv[::-1])

    def beam(self, mat, a, b, w, d=None, bevel=0):
        a, b = np.array(a, float), np.array(b, float)
        d = d or w
        v = b - a; L = np.linalg.norm(v); v /= L
        up = np.array([0, 1, 0.]) if abs(v[1]) < .95 else np.array([0, 0, 1.])
        s = np.cross(up, v); s /= np.linalg.norm(s); u = np.cross(v, s)
        m = np.eye(4); m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = s, u, v, (a + b) / 2
        self.stack.append(self.stack[-1] @ m)
        self.box(mat, (0, 0, 0), (w, d, L), bevel)
        self.stack.pop()

    # --- architectural parts (facing local +z, origin at the sill centre) ---------------------
    def pane(self, w, h, arched=False, z=0.02, mat='window'):
        i, j = self.rng.randrange(2), self.rng.randrange(2)
        pts = [(-w / 2, 0), (w / 2, 0)]
        if arched:
            pts += [(w / 2 * math.cos(math.pi * k / 8), h - w / 2 + w / 2 * math.sin(math.pi * k / 8)) for k in range(9)]
        else: pts += [(w / 2, h), (-w / 2, h)]
        self.face(mat, [(x, y, z) for x, y in pts], [((i + .01 + .98 * (x / w + .5)) / 2, (j + .01 + .98 * y / h) / 2) for x, y in pts])

    def window(self, w, h, trim='stone', arched=False, sill=True, box=False, shutters=None, t=.3, depth=.32):
        self.pane(w, h, arched)
        for s in (-1, 1): self.box(trim, (s * (w / 2 + t / 2), (h - (w / 2 if arched else 0)) / 2, depth / 2 - .05), (t, h - (w / 2 if arched else 0), depth))
        if arched:
            n = 7
            for k in range(n):
                a0, a1 = math.pi * k / n, math.pi * (k + 1) / n
                r0, r1, yc = w / 2, w / 2 + t, h - w / 2
                poly = [(r0 * math.cos(a0), yc + r0 * math.sin(a0)), (r1 * math.cos(a0), yc + r1 * math.sin(a0)), (r1 * math.cos(a1), yc + r1 * math.sin(a1)), (r0 * math.cos(a1), yc + r0 * math.sin(a1))]
                self.prism(trim, poly, -.05, depth - .05 + (.12 if k == n // 2 else 0))
        else: self.box(trim, (0, h + t / 2, depth / 2), (w + t * 2.6, t, depth * 1.25))
        if sill: self.box(trim, (0, -t / 2, depth * .65), (w + t * 2.8, t * .9, depth * 1.7))
        if shutters:
            for s in (-1, 1): self.box(shutters, (s * (w * .78 + t), h / 2, .1), (w * .46, h * .96, .14))
        if box:
            self.box('timber', (0, -t - .35, .55), (w + .3, .55, .7))
            for k in range(6):
                self.ball(['foliage', 'flowerA', 'flowerB'][k % 3], .28, ((k / 5 - .5) * w, -t + .02 + .1 * (k % 2), .6 + .15 * (k % 3 - 1)), 5, 4)

    def lantern(self, y=0, s=1.0):
        with self.at(0, y, 0, s=s):
            self.cyl('iron', .26, 0, .1, 6); self.cyl('lamp', .19, .1, .62, 6, r2=.25)
            self.lathe('iron', [(.36, .62), (.3, .72), (.1, .92), (0, 1.02)], 6)


def material(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
    return m


def to_object(b, angle=38, merge=True):
    """Turn builder faces into one smooth-by-angle Blender object with a slot per material."""
    index, verts, loops, uvs, mids, mats = {}, [], [], [], [], []
    for mat, pts, uv in b.faces:
        ids = []
        for p in pts:
            key = (round(p[0], 3), round(p[1], 3), round(p[2], 3)) if merge else len(verts)
            if key not in index:
                index[key] = len(verts); verts.append((p[0], -p[2], p[1]))
            ids.append(index[key])
        clean = [(i, u) for k, (i, u) in enumerate(zip(ids, uv)) if i != ids[k - 1]]
        if len({i for i, _ in clean}) < 3: continue
        if mat not in mats: mats.append(mat)
        loops.append([i for i, _ in clean]); uvs.extend(u for _, u in clean); mids.append(mats.index(mat))
    me = bpy.data.meshes.new(b.name)
    me.from_pydata(verts, [], loops)
    layer = me.uv_layers.new(name='UVMap')
    layer.data.foreach_set('uv', np.array(uvs, np.float32).ravel())
    me.polygons.foreach_set('material_index', mids)
    me.polygons.foreach_set('use_smooth', [True] * len(loops))
    for m in mats: me.materials.append(material(m))
    me.set_sharp_from_angle(angle=math.radians(angle))
    me.validate(); me.update()
    ob = bpy.data.objects.new(b.name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob
