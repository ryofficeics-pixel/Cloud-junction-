"""Sculpt and hydraulically erode the large landmasses around their railway lines.

usage: python erode.py <public/assets/terrain> [ids...] [preview dir=...]
Reads src/world.json. Writes <id>.png: left half r,g = 16-bit height (land.floor + v * land.height),
b = ambient occlusion; right half r = water flow, g = scatter noise.
"""
import json, math, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WORLD = json.load(open(f'{HERE}/../../src/world.json'))
N = 384
SPAN = 1.16  # half-width of the map in land radii


def noise(x, z, seed):
    """Vectorised gradient noise."""
    r = np.random.RandomState(seed); perm = np.concatenate([r.permutation(256)] * 2); ang = r.rand(256) * math.tau
    xi, zi = np.floor(x).astype(int), np.floor(z).astype(int); xf, zf = x - xi, z - zi
    u, v = xf ** 3 * (xf * (xf * 6 - 15) + 10), zf ** 3 * (zf * (zf * 6 - 15) + 10)
    def g(i, j): a = ang[perm[perm[(xi + i) & 255] + ((zi + j) & 255)]]; return np.cos(a) * (xf - i) + np.sin(a) * (zf - j)
    return ((g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v) * 1.5


def fbm(x, z, seed, octaves=5):
    return sum(noise(x * 2.03 ** i, z * 2.03 ** i, seed + i) * .5 ** i for i in range(octaves)) / 1.6


def ridged(x, z, seed, octaves=6):
    v, a, w = 0, .5, 1
    for i in range(octaves):
        n = np.clip(1 - np.abs(noise(x * 2.05 ** i, z * 2.05 ** i, seed + i)), 0, 1) ** 2.4 * w; w = np.clip(n * 1.6, 0, 1); v = v + a * n; a *= .5
    return v


def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def route_path(points):
    """Centripetal Catmull-Rom, matching THREE.CatmullRomCurve3."""
    p = np.array([[0, 338, 0], [120, 338, 0], [240, 338, 0], *points, [-240, 338, 0], [-120, 338, 0], [0, 338, 0]], float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1:i + 3]; t = [np.linalg.norm(q - r) ** .5 for q, r in ((a, b), (b, c), (c, d))]
        m1 = ((b - a) / t[0] - (c - a) / (t[0] + t[1]) + (c - b) / t[1]) * t[1]; m2 = ((c - b) / t[1] - (d - b) / (t[1] + t[2]) + (d - c) / t[2]) * t[1]
        s = np.linspace(0, 1, 60, endpoint=False)[:, None]
        out.append(b * (2 * s ** 3 - 3 * s ** 2 + 1) + m1 * (s ** 3 - 2 * s ** 2 + s) + c * (-2 * s ** 3 + 3 * s ** 2) + m2 * (s ** 3 - s ** 2))
    return np.vstack(out)


def erode(h, cell, drops, seed, steps=70, capacity=5, deposit=.25, dissolve=.3, rain=None):
    """Droplet erosion, thousands of droplets at a time."""
    r = np.random.RandomState(seed); n = h.shape[0]; batch = 6000; flow = np.zeros_like(h); h = h / cell
    for _ in range(drops // batch):
        x, z = r.rand(2, batch) * (n - 3) + 1; dx = dz = np.zeros(batch); speed = np.ones(batch); water = np.ones(batch); load = np.zeros(batch); live = np.ones(batch, bool)
        for _ in range(steps):
            i, j = x.astype(int), z.astype(int); u, v = x - i, z - j
            a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
            gx, gz = (b - a) * (1 - v) + (d - c) * v, (c - a) * (1 - u) + (d - b) * u; here = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
            dx, dz = dx * .08 - gx * .92, dz * .08 - gz * .92; l = np.hypot(dx, dz) + 1e-9; dx, dz = dx / l, dz / l
            nx, nz = x + dx, z + dz; live &= (nx > 1) & (nx < n - 2) & (nz > 1) & (nz < n - 2) & (l > 1e-7)
            nx, nz = np.where(live, nx, x), np.where(live, nz, z); p, q = nx.astype(int), nz.astype(int); s, t = nx - p, nz - q
            there = (h[q, p] * (1 - s) + h[q, p + 1] * s) * (1 - t) + (h[q + 1, p] * (1 - s) + h[q + 1, p + 1] * s) * t; dh = there - here
            cap = np.maximum(-dh, .01) * speed * water * capacity
            drop = np.where(dh > 0, np.minimum(dh, load), np.where(load > cap, (load - cap) * deposit, -np.minimum((cap - load) * dissolve, np.maximum(-dh, 0) * .9))) * live; drop = np.clip(drop, -.05, .05)
            load = load - drop
            delta = np.zeros_like(h)
            for jj, ii, w in ((0, 0, (1 - u) * (1 - v)), (0, 1, u * (1 - v)), (1, 0, (1 - u) * v), (1, 1, u * v)):
                np.add.at(delta, (j + jj, i + ii), drop * w); np.add.at(flow, (j + jj, i + ii), water * w * live)
            h += np.clip(delta, -.12, .12); speed = np.sqrt(np.clip(speed ** 2 * .9 - dh * 1.2, .02, 9)); water *= .985; x, z = nx, nz
        h = h * .985 + .015 * (np.roll(h, 1, 0) + np.roll(h, -1, 0) + np.roll(h, 1, 1) + np.roll(h, -1, 1)) / 4
    return h * cell, flow


def occlusion(h, cell):
    out = np.zeros_like(h); dirs = 12
    for k in range(dirs):
        a = math.tau * k / dirs; best = np.zeros_like(h)
        for d in (1, 2, 3, 5, 8, 12, 18, 27, 40):
            i, j = round(math.cos(a) * d), round(math.sin(a) * d)
            best = np.maximum(best, (np.roll(h, (-j, -i), (0, 1)) - h) / (math.hypot(i, j) * cell))
        out += 1 - np.sin(np.arctan(best))
    return out / dirs


def blur(a, sigma):
    r = int(sigma * 3) + 1; k = np.exp(-.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    for axis in (0, 1): a = np.apply_along_axis(lambda m: np.convolve(np.pad(m, r, 'edge'), k, 'valid'), axis, a)
    return a


def land(cfg, seed):
    R = cfg['radius']; cx, cz = cfg['centre']; half = R * SPAN; cell = 2 * half / (N - 1)
    axis = np.linspace(-half, half, N); X, Z = np.meshgrid(axis + cx, axis + cz); lx, lz = X - cx, Z - cz
    ang = np.arctan2(lz, lx); q = np.hypot(lx, lz) / R; outline = 1 + .1 * fbm(np.cos(ang) * 1.6 + 5, np.sin(ang) * 1.6 + 5, seed + 90, 4) * 1.4; q = q / outline
    path = route_path(WORLD['routes'][cfg['route']]['points']); path = path[np.hypot(path[:, 0] - cx, path[:, 2] - cz) < R * 1.4]
    tang = np.gradient(path, axis=0); tang /= np.hypot(tang[:, 0], tang[:, 2])[:, None]
    tun = np.max([1 - smooth(half_ - 25, half_ + 25, np.hypot(path[:, 0] - x, path[:, 2] - z)) for x, z, half_ in cfg.get('tunnels', [])] + [np.zeros(len(path))], 0)
    gor = np.max([1 - smooth(w * .45, w, np.hypot(path[:, 0] - x, path[:, 2] - z)) for x, z, w in cfg.get('gorges', [])] + [np.zeros(len(path))], 0)
    D = np.full(X.shape, 1e9); best = np.zeros(X.shape, int)
    for i in range(len(path)):
        d = np.hypot(X - path[i, 0], Z - path[i, 2]); m = d < D; D[m] = d[m]; best[m] = i
    side = (X - path[best, 0]) * -tang[best, 2] + (Z - path[best, 2]) * tang[best, 0]  # + = left of travel
    D = np.where(np.abs(side) < 1, D, D); T = tun[best]; G = gor[best]; ty = path[best, 1]
    T = blur(T, 2.5); ty = blur(ty, 8); G = blur(G, 1.5)
    stations = [s for s in WORLD['stations'] if math.hypot(s['at'][0] - cx, s['at'][1] - cz) < R]
    S = np.min([np.hypot(X - s['at'][0], Z - s['at'][1]) for s in stations], 0)
    f = 1 / R; b = cfg['biome']; n = fbm(lx * f * 3, lz * f * 3, seed); fine = fbm(lx * f * 11, lz * f * 11, seed + 20)
    valley = smooth(35, 330, D) ; valley = valley + (1 - valley) * T; valley = valley * smooth(90, 330, S)
    edge = 1 - smooth(.78, 1.0, q)
    if b == 'beach':
        sea = cfg['sea']; s = (Z - path[best, 2] > 0) * D - (Z - path[best, 2] <= 0) * D; s = s + n * 60 * smooth(80, 260, D)
        hills = ridged(lx * f * 1.9, lz * f * 1.9, seed + 5) * 230 + n * 60
        h = sea + 8 - smooth(22, 95, s) * 11 - smooth(95, 420, s) * 34 + smooth(-40, -420, s) * np.maximum(hills, 0) * .8 * smooth(100, 330, S) + (fine * 3)
        stacks = smooth(.52, .72, noise(lx * f * 7, lz * f * 7, seed + 7) + .12) * smooth(260, 380, s) * (1 - smooth(.8, .92, q)); h = h + stacks * 105
        h = h + T * (62 + 40 * n) * np.exp(-(D / 190) ** 2) * (s < 60) + T * 45 * np.exp(-(D / 120) ** 2)
        drops = 420000
    elif b == 'desert':
        base = ty - 5 + n * 26
        m = ridged(lx * f * 1.5, lz * f * 1.5, seed + 3, 4) + n * .25; m = m * valley
        lev = m * 6.2; terr = np.floor(lev) + smooth(.62, .98, lev - np.floor(lev)); h = base + terr * 44 + fine * 9
        h = h + T * (70 - 0) * np.exp(-(D / 170) ** 4)
        drops = 160000
    else:
        amp, freq = {'frost': (620, 1.9), 'pine': (330, 1.9), 'storm': (390, 2.3)}[b]
        r = ridged(lx * f * freq + .3, lz * f * freq, seed + 3)
        h = ty - 6 + (r * amp * (.75 + .5 * n) + amp * .06 * fine) * valley
        h = h + T * amp * .34 * np.exp(-(D / 260) ** 2) + np.minimum(0, n + .1) * 60 * smooth(120, 320, D)
        if b == 'pine': lake = np.exp(-((lx - 330) ** 2 + (lz + 180) ** 2) / 190 ** 2); h = h * (1 - .75 * lake) + (np.mean(path[:, 1]) - 45) * .75 * lake
        drops = 520000
    if len(cfg.get('gorges', [])):
        along = np.min([np.abs((X - x) * tang[np.argmin(np.hypot(path[:, 0] - x, path[:, 2] - z)), 0] + (Z - z) * tang[np.argmin(np.hypot(path[:, 0] - x, path[:, 2] - z)), 2] + 45 * fbm(lx * f * 4, lz * f * 4, seed + 60)) / w for x, z, w in cfg['gorges']], 0)
        h = h - 66 * np.exp(-(along * 1.5) ** 4) * smooth(1.6, 0, np.maximum(0, D / 420))
    fall = smooth(.93, 1.09, q + .035 * fine)
    if b != 'beach': h = h * edge ** .0; h = ty * (1 - edge) + h * edge - (1 - edge) * 14 * (1 + n)
    crag = ridged(np.cos(ang) * 7, np.sin(ang) * 7, seed + 41, 4)
    h = h - fall * (330 + 260 * crag) - np.maximum(0, q - 1.09) * 900
    h, flow = erode(h, cell, drops, seed)
    h = blur(h, .55)
    ao = occlusion(h, cell); flow = np.clip(np.log1p(flow) / np.log1p(np.percentile(flow, 99.7)), 0, 1)
    v = np.clip((h - cfg['floor']) / cfg['height'], 0, 1); hi = (v * 65535).astype(int)
    left = np.stack([hi >> 8, hi & 255, np.clip(ao * 255, 0, 255)], -1); grain = np.clip(fbm(lx * f * 6, lz * f * 6, seed + 70) * .9 + .5, 0, 1)
    right = np.stack([flow * 255, grain * 255, np.zeros_like(flow)], -1)
    g = np.gradient(h, cell); shade = np.clip((.55 * g[1] + .45 * g[0] + .8) / np.sqrt(1 + g[0] ** 2 + g[1] ** 2), 0, 1) * (.35 + .65 * ao)
    print(cfg['id'], f'cell {cell:.1f} m, height {h.min():.0f}..{h.max():.0f}, clipped {np.mean(v >= 1):.3%}', flush=True)
    img = np.stack([shade] * 3, -1) * 255
    if 'sea' in cfg: img[h < cfg['sea']] *= (.4, .8, 1)
    near = D < cell * .8; img[near] = np.where(T[near][:, None] > .5, (255, 60, 60), (255, 220, 60))
    return np.hstack([left, right]).astype(np.uint8), img.astype(np.uint8)


if __name__ == '__main__':
    out = sys.argv[1]; pick = [a for a in sys.argv[2:] if '=' not in a]; prev = dict(a.split('=') for a in sys.argv[2:] if '=' in a).get('preview')
    os.makedirs(out, exist_ok=True)
    for k, cfg in enumerate(WORLD['lands']):
        if pick and cfg['id'] not in pick: continue
        data, img = land(cfg, 11 + k * 7); Image.fromarray(data).save(f"{out}/{cfg['id']}.png", optimize=True)
        if prev: Image.fromarray(img).save(f"{prev}/terrain_{cfg['id']}.png")
