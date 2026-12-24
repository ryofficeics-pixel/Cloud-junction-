"""Tileable PBR texture set (albedo with cavity shading, normal). Pure numpy, fully periodic.

usage: python textures.py <output dir>
"""
import sys, os
import numpy as np
from PIL import Image

N = 1024
yy, xx = np.mgrid[0:N, 0:N] / N
R = np.random.default_rng(7)


def noise(freq, seed, n=N):
    """Periodic gradient noise, -1..1."""
    r = np.random.default_rng(seed); a = r.uniform(0, 2 * np.pi, (freq, freq)); g = np.stack([np.cos(a), np.sin(a)], -1)
    p = np.mgrid[0:n, 0:n] / n * freq; i = p.astype(int); f = p - i; u = f * f * f * (f * (f * 6 - 15) + 10); out = 0
    for dy in (0, 1):
        for dx in (0, 1):
            q = g[(i[0] + dy) % freq, (i[1] + dx) % freq]; d = q[..., 0] * (f[0] - dy) + q[..., 1] * (f[1] - dx)
            out = out + d * (u[0] if dy else 1 - u[0]) * (u[1] if dx else 1 - u[1])
    return out * 1.5


def fbm(freq, seed, oct=5, gain=.5, ridged=False):
    v, a, t = 0, 1, 0
    for o in range(oct):
        if freq * 2 ** o > N // 3: break
        n = noise(freq * 2 ** o, seed + o); v = v + a * ((1 - np.abs(n)) * 2 - 1 if ridged else n); t += a; a *= gain
    return v / t


def warp(img, dx, dy):
    X = ((xx + dx) * N) % N; Y = ((yy + dy) * N) % N; x0, y0 = X.astype(int) % N, Y.astype(int) % N; fx, fy = X - np.floor(X), Y - np.floor(Y); x1, y1 = (x0 + 1) % N, (y0 + 1) % N
    if img.ndim == 3: fx, fy = fx[..., None], fy[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x1] * fx) * (1 - fy) + (img[y1, x0] * (1 - fx) + img[y1, x1] * fx) * fy


def worley(cells, seed, jitter=.8):
    r = np.random.default_rng(seed); px, py = r.uniform(.5 - jitter / 2, .5 + jitter / 2, (2, cells, cells)); X, Y = xx * cells, yy * cells; ix, iy = X.astype(int), Y.astype(int)
    d1 = np.full((N, N), 9.); d2 = d1.copy(); ident = np.zeros((N, N), int)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            cx, cy = (ix + ox) % cells, (iy + oy) % cells; d = np.hypot(ix + ox + px[cy, cx] - X, iy + oy + py[cy, cx] - Y); near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d)); ident = np.where(near, cy * cells + cx, ident); d1 = np.where(near, d, d1)
    return d1, d2, ident


def blur(h, s):
    f = np.fft.fftfreq(N) * N; k = np.exp(-2 * (np.pi * s / N) ** 2 * (f[:, None] ** 2 + f[None] ** 2)); return np.real(np.fft.ifft2(np.fft.fft2(h) * k))


def smooth(a, b, v): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def srgb(h): return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)]) / 255
def mix(a, b, t): return a + (b - a) * (t[..., None] if np.ndim(t) == 2 else t)


def save(name, albedo, height, strength, cavity=1.0, size=1024):
    cav = np.clip((height - blur(height, 9)) * 7 * cavity, -.4, .22) + np.clip((height - blur(height, 40)) * 2.2 * cavity, -.2, .12)
    a = np.clip(albedo * (1 + cav)[..., None], 0, 1)
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength * N / 100; gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength * N / 100
    n = np.stack([-gx, gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # image row 0 is the top (v=1), hence gy keeps its sign for a +y-up normal map
    for tag, im, q in (('', a, 82), ('_n', n * .5 + .5, 86)):
        Image.fromarray((im * 255 + .5).astype(np.uint8)).resize((size, size), Image.LANCZOS).save(f'{OUT}/{name}{tag}.webp', quality=q, method=6)


def blocks(rows, cols, gap, seed, offset=.5, var=.0):
    """Running-bond blocks: returns (edge distance, id, local u, local v)."""
    r = np.random.default_rng(seed); Y = yy * rows; row = Y.astype(int) % rows; X = xx * cols + offset * (row % 2) + var * r.uniform(-1, 1, rows)[row] * 0
    col = np.floor(X).astype(int) % cols; u, v = X - np.floor(X), Y - np.floor(Y); d = np.minimum(np.minimum(u, 1 - u) * rows / cols, np.minimum(v, 1 - v)); return d, row * cols + col, u, v


def main():
    # rock: weathered cliff - vertical runnels cut across warped strata, no cell outlines
    w = fbm(3, 1); runnel = warp(fbm(5, 20, 6, .52, True), w * .08, yy * 0 + w * .05); runnel = warp(runnel, .05 * fbm(6, 23), .10 * fbm(4, 25))
    strata = np.sin((yy * 7 + w * .8) * 2 * np.pi) * .6 + np.sin((yy * 17 + w * 1.3) * 2 * np.pi) * .3; shelf = smooth(-.3, .5, strata + .5 * fbm(9, 29))
    h = .5 * runnel + .22 * shelf + .12 * fbm(20, 31, 4)
    c = mix(srgb('8b8175'), srgb('c4b69d'), smooth(-.45, .6, h + .5 * fbm(5, 40))); c = mix(c, srgb('b08e6d'), smooth(.0, .6, fbm(4, 50)) * .5); c = mix(c, srgb('74806a'), smooth(.1, .6, fbm(6, 60)) * .45)
    save('rock', c, h, 1.3, .45)
    # grass: painterly layered strokes
    r = np.random.default_rng(5); base = fbm(4, 70); streak = blur(r.normal(size=(N, N)), 2.0); streak /= streak.std(); streak = warp(streak, .01 * noise(9, 90), .02 * noise(7, 95)); clump = fbm(26, 100, 3)
    h = .1 * streak + .35 * clump
    c = mix(srgb('6a963f'), srgb('93b955'), smooth(-.5, .6, h + .7 * base)); c = mix(c, srgb('b9c766'), smooth(.15, .8, fbm(6, 110)) * .45); c = mix(c, srgb('517d3a'), smooth(.1, .8, fbm(5, 120)) * .5)
    save('grass', c, h * .5, .6, .32, 512)
    # plaster: trowelled lime render with faint stains
    h = .3 * fbm(5, 130, 5, .5); crack = smooth(.0, .02, np.abs(warp(fbm(3, 150, 4), w * .05, w * .05)) + .06 * smooth(-.1, .2, fbm(4, 155)))
    c = mix(srgb('eee2c8'), srgb('faf2e0'), smooth(-.4, .5, h * 3)); c = mix(c, srgb('dcc7a4'), smooth(.1, .7, fbm(3, 160, 5)) * .5); c = mix(c, srgb('cdb692'), (1 - crack) * .3)
    save('plaster', c, h - .05 * (1 - crack), .6, .16, 512)
    # stone: ashlar courses with worn edges
    d, i, u, v = blocks(8, 4, .04, 11); d = d + .02 * fbm(30, 170, 3); r = np.random.default_rng(12); tone = r.uniform(-1, 1, 64)[i]; tilt = (r.uniform(-1, 1, 64)[i] * (u - .5) + r.uniform(-1, 1, 64)[i] * (v - .5)) * .1
    h = smooth(.02, .13, d) * .5 + tilt + .12 * fbm(16, 180, 5) ; c = mix(srgb('bdb096'), srgb('dccfb2'), .5 + .5 * tone); c = mix(c, srgb('9d9a86'), smooth(.1, .7, fbm(5, 190)) * .5); c = mix(srgb('a39679'), c, smooth(.02, .07, d))
    save('stone', c, h, 1.0, .4)
    # paving
    d1, d2, i = worley(9, 21, .62); e = warp(d2 - d1, .006 * noise(20, 3), .006 * noise(20, 4)); r = np.random.default_rng(22); h = smooth(.03, .2, e) * .4 + .08 * fbm(20, 200, 4) + r.uniform(-.05, .05, 81)[i]
    c = mix(srgb('b3a48b'), srgb('d6c8ab'), r.uniform(0, 1, 81)[i]); c = mix(srgb('94866a'), c, smooth(.03, .1, e)); save('paving', c, h, .9, .45)
    # roof: fish-scale tiles, neutral so each roof can be tinted. Row 0 of the image is up-slope.
    rows, cols = 8, 8
    H = np.zeros((N, N)); ID = np.zeros((N, N), int); E = np.zeros((N, N))
    for k in range(rows + 1, -2, -1):
        X = xx * cols + .5 * (k % 2); u = X - np.floor(X) - .5; col = np.floor(X).astype(int) % cols; t = yy * rows - k + 1; lip = 1.35 + .5 * np.sqrt(np.clip(1 - (u / .5) ** 2, 0, 1)); inside = (t > 0) & (t < lip) & (np.abs(u) < .49)
        z = .3 + .33 * t - .55 * u * u; edge = np.minimum(lip - t, (.5 - np.abs(u)) * 1.4); H = np.where(inside, z * smooth(0, .07, edge) + z * .6 * (1 - smooth(0, .07, edge)), H); ID = np.where(inside, (k % rows) * cols + col, ID); E = np.where(inside, edge, E)
    r = np.random.default_rng(33); tone = r.uniform(.62, 1.0, 64)[ID]; warmv = r.uniform(-.05, .05, 64)[ID]; g = tone * (.86 + .14 * fbm(20, 210, 4)) * (.55 + .45 * smooth(0, .1, E)); g *= 1 - .22 * smooth(.1, .6, fbm(4, 220)); c = np.stack([g * (1 + warmv), g, g * (1 - warmv)], -1)
    save('roof', c, H + .04 * fbm(30, 230, 3), .75, .8)
    # wood planks along x
    rows = 10; Y = yy * rows; row = Y.astype(int); v = Y - row; r = np.random.default_rng(44); grain = np.zeros((N, N)); g0 = noise(6, 240)
    ph = r.uniform(0, 1, rows)[row]; G = warp(blur(np.repeat(r.normal(size=(N, 1)), N, 1), .8), 0 * xx, .012 * noise(5, 250) + ph); G /= G.std(); d = np.minimum(v, 1 - v); h = smooth(.02, .1, d) * .35 + .05 * G + .04 * noise(8, 260)
    c = mix(srgb('8a603d'), srgb('b98a5b'), np.clip(.5 + .22 * G + .4 * (r.uniform(-1, 1, rows)[row]), 0, 1)); c = mix(srgb('5a3f2a'), c, smooth(.015, .06, d)); save('wood', c, h, .8, .4, 512)
    # painted metal: orange-peel, faint streaks and edge chips; neutral for tinting
    h = .06 * fbm(12, 270, 4) + .02 * fbm(120, 280, 2); st = blur(np.repeat(R.normal(size=(1, N)), N, 0), 2); st = st / st.std(); g = .93 + .035 * st * smooth(-.2, .5, fbm(4, 290)) + .06 * fbm(5, 300, 5); speck = smooth(.42, .5, fbm(40, 310, 3)); g -= .16 * speck
    save('paint', np.stack([g, g * .995, g * .985], -1), h - .05 * speck, .5, .3, 512)
    # ballast
    d1, d2, i = worley(26, 51, .9); r = np.random.default_rng(52); h = np.sqrt(np.clip(1 - (d1 / .72) ** 2, 0, 1)) * .4 + r.uniform(-.1, .1, 676)[i]; c = mix(srgb('6d645a'), srgb('aa9c87'), r.uniform(0, 1, 676)[i]); c = mix(srgb('3c352f'), c, smooth(0, .18, d2 - d1)); save('ballast', c, h, 1.0, .8, 512)
    # sand: wind ripples broken up by drift
    w = .02 * fbm(4, 400, 3); rip = .5 + .5 * np.sin(2 * np.pi * (yy * 26 + 34 * w + .5 * noise(6, 410))); h = .16 * rip ** 1.6 * smooth(-.35, .25, noise(4, 420)) + .22 * fbm(5, 430, 4) + .02 * R.normal(size=(N, N)); c = mix(srgb('d9bd8f'), srgb('f3dfb6'), np.clip(.5 + .5 * fbm(6, 440, 5) + .22 * (rip - .5), 0, 1)); c *= (1 + .035 * R.normal(size=(N, N)))[..., None]; save('sand', c, h, .55, .35, 512)
    # snow: soft drifts with a faint blue in the hollows
    h = .5 * fbm(4, 450, 4) + .04 * fbm(40, 460, 3); c = mix(srgb('dfe9f6'), srgb('ffffff'), np.clip(.62 + .7 * fbm(5, 470, 4), 0, 1)); save('snow', c, h, .6, .2, 512)
    # window atlas: four lit interiors with mullions (rgb emission-ready)
    A = np.zeros((512, 512, 3)); r = np.random.default_rng(61)
    for j in range(2):
        for i in range(2):
            v, u = np.mgrid[0:256, 0:256] / 255; glow = np.exp(-(((u - r.uniform(.3, .7)) / .5) ** 2 + ((v - .35) / .55) ** 2)); c = mix(srgb('b8622a'), srgb('ffd98a'), glow)
            curtain = (np.abs(u - .5) > .27 + .1 * v ** 2 * (1 if (i + j) % 2 else -.3)); fold = .72 + .2 * np.sin(u * 90); c = np.where(curtain[..., None], c * fold[..., None] * np.array([1, .8, .66]), c)
            if (i + 2 * j) in (1, 2):
                body = ((u - .55) / .1) ** 2 + ((v - .98) / .36) ** 2 < 1; head = ((u - .55) / .055) ** 2 + ((v - .55) / .075) ** 2 < 1; c = np.where((body | head)[..., None], c * .28, c)
            bar = (np.abs(u - .5) < .022) | (np.abs(v - .36) < .02) | (np.abs(v - .7) < .02) | (u < .035) | (u > .965) | (v < .03) | (v > .97); c = np.where(bar[..., None], srgb('3a2416') * .7, c); A[j * 256:j * 256 + 256, i * 256:i * 256 + 256] = c
    Image.fromarray((np.clip(A, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/window.webp', quality=88)


OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True); main()
