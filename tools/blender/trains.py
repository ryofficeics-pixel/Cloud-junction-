"""Rolling stock. Vehicles run on y=0 rail tops and face -z."""
import math
from builder import B, TAU
import numpy as np


def wheelset(name, r, spokes=8, crank=False):
    """One axle, centred on its own origin so the game can spin it about x."""
    b = B(name)
    b.cyl('iron', .16, -2.3, 2.3, 8, axis='x')
    for s in (-1, 1):
        x = s * 2.12
        # tyre with flange on the inside
        prof = [(r * .84, -.2), (r * 1.0, -.2), (r * 1.0, .12), (r * 1.09, .14), (r * 1.09, .24), (r * .84, .24), (r * .84, -.2)]
        prof = [(p[0], p[1] * -s) for p in prof]
        b.lathe('steel', prof if s < 0 else prof[::-1], 22, (x, 0, 0), 'x')
        b.cyl('wheel', r * .24, -.26, .26, 10, (x, 0, 0), 'x')
        b.cyl('brass', r * .12, -.32, .32, 8, (x, 0, 0), 'x')
        for k in range(spokes):
            a = TAU * k / spokes
            b.beam('wheel', (x, r * .2 * math.cos(a), r * .2 * math.sin(a)), (x, r * .88 * math.cos(a), r * .88 * math.sin(a)), .15, .13)
        if crank:
            n = 6
            poly = [(r * .86 * math.sin(-.6 + 1.2 * i / n), -r * .86 * math.cos(-.6 + 1.2 * i / n)) for i in range(n + 1)]
            with b.at(x, 0, 0, ry=math.pi / 2): b.prism('wheel', poly, -.12, .12)
            b.cyl('steel', .15, -.38, .38, 8, (x + s * .3, r * .5, 0), 'x')
    return b


def rods(name, zs, r, piston_z):
    """Coupling rod assembly; the game translates it round the crank circle."""
    b = B(name)
    for s in (-1, 1):
        x = s * 2.66
        b.beam('steel', (x, 0, zs[0]), (x, 0, zs[-1]), .1, .26, .03)
        for z in zs: b.cyl('steel', .24, -.1, .1, 10, (x, 0, z), 'x')
        b.beam('steel', (x + s * .16, 0, zs[len(zs) // 2]), (x + s * .16, .22, piston_z), .1, .2, .03)
    return b


def bogie(b, z, r=1.12, base=2.5):
    for s in (-1, 1):
        x = s * 2.72
        b.box('iron', (x, r + .22, z), (.24, .34, base + 1.5), .05)
        b.box('iron', (x, r - .35, z), (.2, .22, base * .7), .04)
        for dz in (-base / 2, base / 2):
            b.box('iron', (x + s * .06, r, z + dz), (.36, .62, .66), .08)
            b.cyl('brass', .17, -.05, .28 if s > 0 else -.28, 8, (x + s * .1, r, z + dz), 'x')
        for k in range(4): b.ring('steel', .2, .05, (x + s * .02, r - .2 + k * .13, z), 10, 5)
        b.beam('iron', (x, r + .1, z - base / 2), (x, r - .35, z - base * .32), .14)
        b.beam('iron', (x, r + .1, z + base / 2), (x, r - .35, z + base * .32), .14)


def buffers(b, z, s, y=1.95):
    b.box('red', (0, y, z), (5.3, .62, .36), .06)
    for x in (-1.75, 1.75):
        b.cyl('iron', .27, 0, .55 * s, 10, (x, y, z + .1 * s), 'z') if s > 0 else b.cyl('iron', .27, -.55, 0, 10, (x, y, z - .1), 'z')
        b.ball('steel', .46, (x, y, z + s * .68), 12, 6, 'z', .28)
    b.box('steel', (0, y - .05, z + s * .55), (.34, .5, .9), .08)
    for x in (-.8, .8): b.tube('rubber', [(x, y - .2, z + s * .2), (x, y - .85, z + s * .55), (x, y - .8, z + s * .8)], .08, 5)


def section(hw, y0, y_waist, y_band, y_eave, y_top, inset=.0):
    """Coach half-section: returns (points, material-per-edge) going anticlockwise seen from +z."""
    right = [(hw * .93, y0), (hw * .985, y0 + .3), (hw, y_waist), (hw * .985, y_band), (hw * .95, y_eave), (hw * .97, y_eave + .1)]
    roof = [(hw * math.cos(a) * .97, y_eave + .1 + (y_top - y_eave - .1) * math.sin(a) ** .92) for a in [math.pi * k / 14 for k in range(1, 14)]]
    left = [(-x, y) for x, y in right[::-1]]
    pts = right + roof + left
    m = ['paint', 'paint', 'band', 'band', 'trim'] + ['roofpaint'] * 14 + ['trim', 'band', 'band', 'paint', 'paint'] + ['iron']
    return pts, m


def shell(b, hw, y0, yw, yb, ye, yt, z0, z1, round0=.6, round1=.6, nose=None):
    """Coach body as a loft along z with softly rounded ends. The travel is +z, loops CCW from +z."""
    pts, mats = section(hw, y0, yw, yb, ye, yt)
    zs = []
    for f in (1, .92, .7, .38, 0): zs.append((z0 + round0 * (1 - f), 1 - .17 * f ** 2.4, f))
    n = max(2, int((z1 - z0) / 2.4))
    for i in range(1, n): zs.append((z0 + round0 + (z1 - z0 - round0 - round1) * i / n, 1, 0))
    for f in (0, .38, .7, .92, 1): zs.append((z1 - round1 * (1 - f), 1 - .17 * f ** 2.4, f))
    loops, al = [], []
    for z, k, f in zs:
        loop = []
        for x, y in pts:
            yy = y if y < ye else ye + (y - ye) * (1 - .3 * f ** 2.4)
            zz = z
            if nose: zz, yy, kk = nose(z, yy, f); loop.append((x * k * kk, yy, zz)); continue
            loop.append((x * k, yy, zz))
        loops.append(loop); al.append(z)
    b.loft('paint', loops, along=al, mats=mats)
    ends = [('band', loops[0][::-1]), ('band', loops[-1])]
    for m, l in ends: b.face(m, l)
    return loops


def side_window(b, x, y, z, w, h, s, r=.0):
    with b.at(x, y, z, ry=s * math.pi / 2):
        b.pane(w, h, z=.05)
        t = .13
        b.box('brass', (0, -t / 2, .05), (w + t * 2, t, .16)); b.box('brass', (0, h + t / 2, .05), (w + t * 2, t, .16))
        for q in (-1, 1): b.box('brass', (q * (w / 2 + t / 2), h / 2, .05), (t, h, .16))
        b.box('brass', (0, h * .68, .06), (w, .07, .08))


def door(b, x, z, s, y0=1.75, h=4.0, w=1.5):
    with b.at(x, y0, z, ry=s * math.pi / 2):
        b.box('door', (0, h / 2, .02), (w, h, .16), .04)
        for q in (-1, 1): b.box('trim', (q * w / 2, h / 2, .06), (.12, h, .16))
        b.box('trim', (0, h, .06), (w + .24, .14, .2))
        with b.at(0, h * .52, .12): b.pane(w * .62, h * .36, z=.0)
        b.box('trim', (0, h * .25, .1), (w * .62, h * .3, .06), .02)
        b.tube('brass', [(w * .55, h * .2, .1), (w * .55, h * .25, .24), (w * .55, h * .55, .24), (w * .55, h * .6, .1)], .04, 5)
        b.box('iron', (0, -.35, .2), (w, .08, .5)); b.box('iron', (0, -.8, .32), (w * .9, .08, .5))
        for q in (-1, 1): b.box('iron', (q * w * .48, -.45, .25), (.06, .8, .3))


def underframe(b, L):
    b.box('iron', (0, 1.72, 0), (4.6, .5, L), .06)
    for s in (-1, 1):
        b.tube('iron', [(s * 2.2, 1.6, -L * .3), (s * 2.2, .85, -L * .12), (s * 2.2, .85, L * .12), (s * 2.2, 1.6, L * .3)], .06, 5)
        for z in (-L * .12, L * .12): b.box('iron', (s * 2.2, 1.2, z), (.12, .8, .12))
        b.box('iron', (s * 1.75, 1.1, 0), (.9, .8, 2.4), .08)
        for k in range(3): b.box('steel', (s * 2.23, 1.1, -.7 + k * .7), (.06, .5, .45), .02)
    b.cyl('iron', .42, -1.3, 1.3, 10, (0, 1.05, L * .22), 'z')


def roof_ribs(b, zs, hw, ye, yt, mat='trim'):
    for z in zs:
        b.tube(mat, [(hw * .985 * math.cos(math.pi * k / 14), ye + .1 + (yt - ye - .06) * math.sin(math.pi * k / 14) ** .92, z) for k in range(15)], .07, 4)


def passenger_car():
    b = B('car_passenger', 5)
    L, hw = 14.0, 2.65
    underframe(b, L - 1)
    shell(b, hw, 1.85, 3.55, 5.75, 6.0, 7.35, -L / 2, L / 2)
    for s in (-1, 1):
        # vertical pressed ribs on the lower panels, as on old electric railcars
        for k in range(24):
            z = -L / 2 + .95 + k * (L - 1.9) / 23
            if min(abs(z - 5.35), abs(z + 5.35)) > .85: b.box('paint', (s * hw * .995, 2.7, z), (.1, 1.45, .14), .02)
        b.box('brass', (s * hw * 1.0, 3.6, 0), (.14, .16, L - 1.5), .03)
        b.box('brass', (s * hw * .955, 6.02, 0), (.2, .14, L - 1.3), .03)
        b.box('trim', (s * hw * .96, 1.95, 0), (.14, .18, L - 1.4), .03)
        for k in range(5): side_window(b, s * hw * .992, 3.95, -3.6 + k * 1.8, 1.32, 1.6, s)
        for z in (-5.35, 5.35): door(b, s * hw * .985, z, s)
    roof_ribs(b, [-5.6, -3.4, -1.1, 1.1, 3.4, 5.6], hw, 6.0, 7.35, 'roofpaint')
    # clerestory with lit side glazing, then ventilators
    b.box('band', (0, 7.45, 0), (1.9, .62, 9.4), .08)
    b.lathe('roofpaint', [(1.12, -5), (1.12, 5)], 10, (0, 7.72, 0), 'z', math.pi, TAU, .34)
    for z in (-5, 5): b.lathe('roofpaint', [(0, 0), (1.12, .02)] if z < 0 else [(1.12, -.02), (0, 0)], 10, (0, 7.72, z), 'z', math.pi, TAU, .34)
    for s in (-1, 1):
        for k in range(7):
            with b.at(s * .96, 7.28, -3.9 + k * 1.3, ry=s * math.pi / 2): b.pane(.95, .32)
    for z in (-3.2, 0, 3.2):
        b.cyl('copper', .16, 8.0, 8.34, 8, (0, 0, z)); b.lathe('copper', [(.34, 8.3), (.3, 8.42), (0, 8.52)], 8, (0, 0, z))
    for e in (-1, 1):
        # gangway bellows keep the train reading as one ribbon
        for k in range(4):
            w = .98 if k % 2 else .86
            b.box('rubber', (0, 4.0, e * (L / 2 + .06 + k * .13)), (2.3 * w, 4.2 * w, .12), .05)
        for x in (-2.0, 2.0): b.lathe('tail', [(0, 0), (.2, .02), (.16, .16), (0, .2)] if e > 0 else [(0, -.2), (.16, -.16), (.2, -.02), (0, 0)], 8, (x, 3.1, e * (L / 2 - .1)), 'z')
    bogie(b, -4.2); bogie(b, 4.2)
    return b


def mail_car():
    b = B('car_mail', 6)
    L, hw = 14.0, 2.62
    underframe(b, L - 1)
    shell(b, hw, 1.85, 3.3, 5.75, 6.0, 7.2, -L / 2, L / 2, .4, .4)
    for s in (-1, 1):
        for y in (2.35, 3.3, 5.6): b.box('trim', (s * hw * .99, y, 0), (.12, .14, L - 1), .03)
        for z in (-6, -4.6, -1.9, 1.9, 4.6, 6): b.box('trim', (s * hw * .99, 3.9, z), (.14, 4.1, .16), .03)
        with b.at(s * hw * .985, 1.95, 0, ry=s * math.pi / 2):
            for q in (-1, 1):
                b.box('door', (q * .92, 1.95, .1), (1.75, 3.7, .16), .04)
                b.beam('trim', (q * .92 - .8, .2, .2), (q * .92 + .8, 1.9, .2), .14); b.beam('trim', (q * .92 + .8, .2, .2), (q * .92 - .8, 1.9, .2), .14)
                with b.at(q * .92, 2.35, .2): b.pane(1.1, 1.0)
            b.box('brass', (0, 3.95, .2), (4.2, .16, .2))
        for z in (-3.25, 3.25):
            side_window(b, s * hw * .992, 3.9, z, 1.2, 1.25, s)
            b.cyl('brass', .42, 0, .1 * s, 14, (s * hw * .99, 2.8, z), 'x') if s > 0 else b.cyl('brass', .42, -.1, 0, 14, (s * hw * .99, 2.8, z), 'x')
    roof_ribs(b, [-6, -4, -2, 0, 2, 4, 6], hw, 6.0, 7.2)
    for z in (-3.6, 0, 3.6): b.cyl('copper', .4, 7.1, 7.55, 10, (0, 0, z)); b.lathe('copper', [(.62, 7.55), (.5, 7.75), (0, 7.9)], 10, (0, 0, z))
    for e in (-1, 1):
        for k in range(3): b.box('rubber', (0, 4.0, e * (L / 2 + .06 + k * .13)), (2.2 * (.9 + .1 * (k % 2)), 4.1 * (.9 + .1 * (k % 2)), .12), .05)
    bogie(b, -4.2); bogie(b, 4.2)
    return b


def box_car():
    b = B('car_box', 7)
    L, W = 13.4, 5.1
    underframe(b, L - .4)
    b.box('wood_red', (0, 4.35, 0), (W, 4.5, L), .05)
    for s in (-1, 1):
        for k in range(8):
            z = -L / 2 + .1 + k * (L - .2) / 7
            b.box('iron', (s * W / 2, 4.35, z), (.18, 4.5, .2), .03)
        for y in (2.15, 6.5): b.box('iron', (s * W / 2, y, 0), (.2, .24, L), .03)
        for sg in (-1, 1):
            for q in (0, 1):
                z0 = sg * (2.0 + q * 1.9); b.beam('iron', (s * (W / 2 + .03), 2.3 if q else 6.3, z0), (s * (W / 2 + .03), 6.3 if q else 2.3, z0 + sg * 1.85), .1, .16)
        b.box('wood', (s * (W / 2 + .14), 4.2, 0), (.18, 4.1, 3.2), .05)
        for y in (2.5, 4.2, 5.9): b.box('iron', (s * (W / 2 + .25), y, 0), (.08, .2, 3.2))
        b.box('steel', (s * (W / 2 + .2), 6.45, .8), (.16, .16, 6.4))
    for e in (-1, 1):
        for x in (-1.7, 0, 1.7): b.box('iron', (x, 4.35, e * L / 2), (.18, 4.5, .16), .03)
        for k in range(6): b.box('iron', (2.1, 2.6 + k * .7, e * (L / 2 + .16)), (.7, .07, .07))
        b.box('rubber', (0, 1.95, e * (L / 2 + .4)), (.5, .5, .9), .06)
    poly = [(2.75 * math.cos(math.pi * k / 10), 6.55 + 1.05 * math.sin(math.pi * k / 10)) for k in range(11)]
    b.prism('roofpaint', poly, -L / 2 - .15, L / 2 + .15)
    b.box('wood', (0, 7.72, 0), (.8, .1, L - .4))
    bogie(b, -4.2); bogie(b, 4.2)
    return b


def tank_car():
    b = B('car_tank', 8)
    L, r = 13.6, 2.35
    underframe(b, L)
    b.box('wood', (0, 2.05, 0), (5.0, .22, L), .04)
    prof = [(0, -6.3), (r * .5, -6.2), (r * .82, -5.95), (r * .97, -5.55), (r, -5.2), (r, 5.2), (r * .97, 5.55), (r * .82, 5.95), (r * .5, 6.2), (0, 6.3)]
    b.lathe('paint', prof, 24, (0, 4.6, 0), 'z')
    for z in (-5, -3, -1, 1, 3, 5): b.ring('brass', r + .02, .09, (0, 4.6, z), 24, 5, 'z')
    b.cyl('brass', .95, 6.7, 7.5, 16); b.lathe('brass', [(1.05, 7.5), (.95, 7.7), (.4, 7.86), (0, 7.88)], 16); b.ring('iron', 1.05, .07, (0, 7.5, 0), 16, 5)
    b.box('wood', (0, 7.02, 0), (1.3, .08, 9.4))
    for s in (-1, 1):
        b.tube('steel', [(s * .8, 7.0, -4.7), (s * .8, 7.75, -4.7), (s * .8, 7.75, 4.7), (s * .8, 7.0, 4.7)], .045, 5)
        for z in (-1.6, 1.6): b.tube('iron', [(s * 2.55, 2.1, z), (s * 2.6, 4.5, z), (s * 1.9, 6.4, z), (s * .8, 7.0, z)], .06, 5)
        for k in range(6): b.box('iron', (s * (2.6 - max(0, k - 3) * .3), 2.6 + k * .7, 0), (.06, .06, 3.2))
        for z in (-3.8, 0, 3.8): b.box('iron', (s * 1.5, 2.55, z), (1.0, .9, .4), .06)
    for e in (-1, 1): b.box('rubber', (0, 1.95, e * (L / 2 + .3)), (.5, .5, .9), .06)
    bogie(b, -4.2); bogie(b, 4.2)
    return b


def lamp_front(b, y, z, r=.62, x=0):
    b.lathe('brass', [(0, -.15), (r * .7, 0), (r, .35), (r * 1.12, .75), (r * 1.02, .8), (r * .92, .72)][::-1] and [(r * .92, -.72), (r * 1.02, -.8), (r * 1.12, -.75), (r, -.35), (r * .7, 0), (0, .15)], 16, (x, y, z), 'z')
    b.lathe('headlight', [(0, -.8), (r * .55, -.79), (r * .92, -.72)], 16, (x, y, z), 'z')
    b.box('iron', (x, y - r * 1.15, z - .2), (r * .7, r * .6, .5), .05)


def steam(kind='steam'):
    freight = kind == 'freight'
    b = B('loco_' + kind, 9)
    r = 2.0 if not freight else 2.15
    cy = 5.0
    # frames, buffer beams and footplate with curved valance
    b.box('iron', (0, 1.9, .2), (3.0, 1.3, 15.4), .08)
    buffers(b, -7.7, -1); b.box('red', (0, 1.95, 7.9), (5.2, .6, .3), .05)
    for s in (-1, 1):
        b.box('paint', (s * 2.3, 3.0, -.7), (1.15, .16, 12.6), .04)
        b.box('brass', (s * 2.88, 2.98, -.7), (.09, .26, 12.6), .03)
        b.box('paint', (s * 2.82, 2.72, 2.6), (.08, .5, 6), .02)
        # splashers over the driving wheels
        for z in (-1.75, 1.15, 4.05):
            poly = [(1.5 * math.cos(math.pi * k / 10), .1 + 1.05 * math.sin(math.pi * k / 10)) for k in range(11)]
            if z < 3:
                with b.at(s * 2.35, 2.95, z, ry=math.pi / 2):
                    b.prism('paint', poly, -.3, .3)
                    b.tube('brass', [(x, y, s * .31) for x, y in poly], .055, 5)
        # cylinders, slide bars, steam pipes
        b.cyl('paint', .78, -6.3, -4.1, 16, (s * 2.35, 1.75, 0), 'z')
        for z in (-6.3, -4.1): b.ring('brass', .78, .07, (s * 2.35, 1.75, z), 16, 5, 'z')
        b.ball('steel', .62, (s * 2.35, 1.75, -6.32), 12, 6, 'z', .25)
        b.cyl('iron', .4, -6.1, -4.3, 10, (s * 2.35, 2.75, 0), 'z')
        b.tube('copper', [(s * 2.3, 2.9, -5.2), (s * 2.35, 4.0, -5.2), (s * 1.8, 5.4, -5.1)], .26, 8)
        b.beam('steel', (s * 2.62, 1.75, -4.1), (s * 2.62, 1.75, -2.6), .16)
        # handrail, feed pipe and injector
        b.tube('brass', [(s * (r + .28), cy + .55, -6.4), (s * (r + .28), cy + .55, 2.7)], .055, 6)
        for z in (-6.0, -3.6, -1.2, 1.2): b.cyl('brass', .07, 0, .4, 6, (s * r * .97, cy + .55, z), 'x') if s > 0 else b.cyl('brass', .07, -.4, 0, 6, (s * r * .97, cy + .55, z), 'x')
        b.tube('copper', [(s * (r + .1), cy - .5, 2.8), (s * (r + .12), cy - .5, -1.6), (s * (r + .02), cy + .2, -2.3), (s * r * .8, cy + 1.25, -2.4)], .1, 6)
        # compressor / sandbox
        b.cyl('iron', .36, 3.1, 4.5, 10, (s * 2.42, 0, -3.2)); b.cyl('brass', .4, 3.75, 3.95, 10, (s * 2.42, 0, -3.2))
    # smokebox, boiler and firebox
    b.lathe('iron', [(0, -7.0), (r * .55, -6.98), (r * .9, -6.86), (r * 1.0, -6.7), (r * 1.03, -6.6), (r * 1.03, -4.5)], 28, (0, cy, 0), 'z')
    b.lathe('paint', [(r * 1.0, -4.5), (r * 1.0, 1.4), (r * 1.08, 1.8), (r * 1.08, 3.4)], 28, (0, cy, 0), 'z')
    for z in (-4.5, -2.6, -.7, 1.2): b.ring('brass', r * 1.005 + .02, .075, (0, cy, z), 28, 5, 'z')
    for k in range(20):
        a = TAU * k / 20
        b.ball('steel', .07, (r * .94 * math.cos(a), cy + r * .94 * math.sin(a), -6.84), 5, 4)
    # smokebox door furniture
    b.lathe('iron', [(0, -7.24), (r * .4, -7.18), (r * .68, -7.05), (r * .7, -6.95)], 22, (0, cy, 0), 'z')
    b.ring('brass', r * .7, .06, (0, cy, -7.02), 24, 5, 'z')
    for y in (-.55, .55): b.beam('steel', (-1.35, cy + y, -7.2), (.5, cy + y, -7.24), .14, .1)
    b.ring('steel', .32, .05, (0, cy, -7.45), 12, 5, 'z'); b.cyl('steel', .07, -7.5, -7.1, 6, (0, cy, 0), 'z')
    b.cyl('brass', .5, -7.24, -7.2, 20, (0, cy - 1.0, 0), 'z')
    lamp_front(b, cy + r + .72, -5.95, .56)
    # chimney
    sm = -5.4 if not freight else -5.5
    b.lathe('iron', [(1.0, cy + r * .86), (.7, cy + r + .15), (.56, cy + r + .55), (.6, cy + r + 1.7), (.68, cy + r + 1.9)], 18, (0, 0, sm + (.0)))
    b.lathe('copper', [(.64, cy + r + 1.7), (.98, cy + r + 1.95), (1.02, cy + r + 2.2), (.78, cy + r + 2.42), (.6, cy + r + 2.4), (.55, cy + r + 1.6)], 18, (0, 0, sm))
    # domes, safety valves, whistle
    for z, rr, h in ((-2.9, .72, .9), (-.6, .86, 1.25)):
        b.lathe('brass' if rr > .8 else 'paint', [(rr * 1.35, cy + r * .86), (rr * 1.04, cy + r + .12), (rr, cy + r + h * .45), (rr * .86, cy + r + h * .8), (rr * .5, cy + r + h * 1.02), (0, cy + r + h * 1.1)], 18, (0, 0, z))
        if rr < .8: b.ring('brass', rr * 1.03, .05, (0, cy + r + .2, z), 18, 5)
    for x in (-.28, .28): b.cyl('brass', .15, cy + r, cy + r + .85, 8, (x, 0, 1.9)); b.cyl('steel', .06, cy + r + .8, cy + r + 1.1, 6, (x, 0, 1.9))
    b.cyl('brass', .1, cy + r, cy + r + .9, 8, (.8, -.15, 2.5)); b.ball('brass', .16, (.8, cy + r + .8, 2.5), 8, 5)
    first = len(b.faces)
    # cab: shaped side sheets, arched windows, curved roof
    for s in (-1, 1):
        with b.at(s * 2.62, 2.9, 5.0, ry=s * math.pi / 2):
            poly = [(-1.75, 0), (1.75, 0), (1.75, 2.3), (1.45, 2.45), (1.45, 4.1), (-1.75, 4.1)]
            if s < 0: poly = [(-x, y) for x, y in poly][::-1]
            b.prism('paint', poly, -.12, .12)
            for q in (-.8, .62):
                with b.at(q * (1 if s > 0 else -1), 2.25, .13): b.window(1.02, 1.35, 'brass', True, True, t=.1, depth=.12)
            b.box('brass', (0, 1.9, .14), (3.3, .07, .06)); b.box('brass', (0, .25, .14), (3.3, .07, .06))
            b.box('brass', (0, 1.08, .15), (1.9, .55, .06), .02)
            for q in (-1.9, 1.95): b.tube('brass', [(q, .4, .05), (q, 2.6, .05)], .05, 5)
        b.box('iron', (s * 2.5, 1.7, 6.9), (.7, .1, 1.0)); b.box('iron', (s * 2.5, 2.4, 6.9), (.7, .1, 1.0))
    with b.at(0, 2.9, 3.28, ry=math.pi):
        b.box('paint', (0, 2.4, 0), (5.2, 4.8 - .6, .16))
        for q in (-1.95, 1.95):
            with b.at(q, 2.75, .1): b.window(.75, 1.1, 'brass', True, False, t=.09, depth=.12)
    roof = [(3.05 * math.cos(math.pi * k / 14), 6.95 + 1.25 * math.sin(math.pi * k / 14)) for k in range(15)]
    b.prism('roofpaint', roof, 2.75, 7.35)
    for z in (2.85, 5.0, 7.25): b.tube('brass', [(x * 1.005, y + .03, z) for x, y in roof], .07, 5)
    b.box('roofpaint', (0, 8.25, 5.2), (1.5, .3, 1.8), .08)
    # bunker with coal, rear lamps
    b.box('paint', (0, 3.6, 7.55), (5.0, 2.3, 1.1), .1); b.box('brass', (0, 4.7, 7.55), (5.1, .1, 1.2), .03)
    for k in range(16): b.ball('coal', .32 + .14 * b.rng.random(), (b.rng.uniform(-2.1, 2.1), 4.85 + .2 * b.rng.random(), 7.35 + .5 * b.rng.random()), 5, 4)
    for x in (-1.9, 1.9): b.ball('tail', .22, (x, 3.2, 8.12), 8, 5)
    b.cab = (first, len(b.faces))  # lets cabs.py keep only what the driver sees ahead
    # cowcatcher
    for k in range(9):
        x = (k - 4) * .52
        b.beam('iron', (x, 1.6, -7.95), (x * 1.08, .35, -8.75 + abs(x) * .28), .13)
    b.beam('iron', (-2.3, .36, -8.1), (0, .36, -8.75), .14); b.beam('iron', (2.3, .36, -8.1), (0, .36, -8.75), .14)
    if freight:
        for s in (-1, 1):  # pannier tanks
            b.box('wood', (s * 2.05, 5.6, -.8), (1.1, 1.9, 5.6), .22)
            for z in (-3, -.8, 1.4): b.box('brass', (s * 2.05, 5.6, z), (1.16, 1.96, .14), .2)
    return b


def railcar(kind):
    """Streamliner / mail motor / tram: smooth lofted bodies with different noses."""
    b = B('loco_' + kind, 11)
    L, hw = 16.6, 2.7
    underframe(b, L - 3)
    z0, z1 = -L / 2, L / 2 - .2
    slope = {'streamline': 3.6, 'mail': 1.5, 'tram': 1.1}[kind]
    top = {'streamline': 7.1, 'mail': 7.4, 'tram': 7.5}[kind]
    y0, yw, yb, ye = 1.75, 3.55, 5.8, 6.05
    pts, mats = section(hw, y0, yw, yb, ye, top)
    if kind == 'streamline':
        mats = ['paint', 'paint', 'band', 'paint', 'trim'] + ['paint'] * 14 + ['trim', 'paint', 'band', 'paint', 'paint', 'iron']
    loops, al = [], []
    steps = [0, .06, .16, .3, .48, .68, .86, 1.0]
    zs = [('n', t) for t in steps] + [('b', i / 7) for i in range(1, 7)] + [('r', t) for t in (0, .4, .75, 1)]
    nose_len = {'streamline': 5.0, 'mail': 2.0, 'tram': 1.6}[kind]
    for tag, t in zs:
        loop = []
        for x, y in pts:
            if tag == 'n':
                k = math.sin(t * math.pi / 2) ** (.55 if kind == 'streamline' else .4)
                wx = {'streamline': .42, 'mail': .8, 'tram': .72}[kind]
                sx = wx + (1 - wx) * k
                rake = max(0, (y - 3.0) / (top - 3.0))
                z = z0 + nose_len * t + slope * rake ** 1.25 * (1 - t) ** 1.2
                yy = y if y < 3 else 3 + (y - 3) * ({'streamline': .52, 'mail': .84, 'tram': .9}[kind] * (1 - k) + k)
                loop.append((x * sx, yy, z))
            elif tag == 'b': loop.append((x, y, z0 + nose_len + (z1 - z0 - nose_len - .6) * t))
            else: loop.append((x * (1 - .15 * t ** 2.4), y if y < ye else ye + (y - ye) * (1 - .3 * t ** 2.4), z1 - .6 + .6 * t))
        loops.append(loop); al.append(loop[0][2])
    b.loft('paint', loops, along=al, mats=mats)
    b.face('paint', loops[0][::-1]); b.face('band', loops[-1])
    # windscreen strips lie on the lofted nose
    def nose_point(u, y, out=.05):
        """Point on the nose at height y and lateral u in -1..1."""
        best = None
        for (t0, A), (t1, C) in zip(list(zip(steps, loops)), list(zip(steps, loops))[1:]):
            for loop in (A, C):
                for (xa, ya, za), (xb, yb2, zb) in zip(loop[:-1], loop[1:]):
                    if (ya - y) * (yb2 - y) <= 0 and abs(ya - yb2) > 1e-6:
                        f = (y - ya) / (yb2 - ya); x = xa + (xb - xa) * f; z = za + (zb - za) * f
                        if x * u >= 0:
                            d = abs(abs(x) - abs(u) * hw)
                            if best is None or d < best[0]: best = (d, x, z)
        return best
    prof = {}
    def surf(x, y):
        samples = prof.get(y)
        if samples is None:
            samples = []
            for loop in loops[:len(steps)]:
                half = loop[:13]
                for (xa, ya, za), (xb, yb2, zb) in zip(half[:-1], half[1:]):
                    if (ya - y) * (yb2 - y) <= 0 and abs(ya - yb2) > 1e-6:
                        f = (y - ya) / (yb2 - ya); samples.append((xa + (xb - xa) * f, za + (zb - za) * f)); break
            samples.sort(); prof[y] = samples
        ax = abs(x)
        if ax <= samples[0][0]: return samples[0][1]
        for (x0, za), (x1, zb) in zip(samples, samples[1:]):
            if ax <= x1: return za + (zb - za) * (ax - x0) / max(1e-6, x1 - x0)
        return samples[-1][1]
    if kind == 'streamline': panes, yl, yh = [(-1.85, -.98), (-.88, -.06), (.06, .88), (.98, 1.85)], 4.35, 5.35
    elif kind == 'mail': panes, yl, yh = [(-2.2, -1.0), (-.85, .85), (1.0, 2.2)], 4.3, 5.8
    else: panes, yl, yh = [(-2.25, -1.2), (-1.05, 1.05), (1.2, 2.25)], 4.1, 5.95
    b.surf, b.panes, b.sill, b.head = surf, panes, yl, yh  # the interior in cabs.py follows the same nose
    for xa, xb in panes:
        n = 5
        xs = [xa + (xb - xa) * i / n for i in range(n + 1)]
        ys = [yl, (yl + yh) / 2, yh]
        for i in range(n):
            for j in range(2):
                q = [(xs[i + 1], ys[j]), (xs[i], ys[j]), (xs[i], ys[j + 1]), (xs[i + 1], ys[j + 1])]
                b.face('window', [(x, y, surf(x, y) - .06) for x, y in q], [((x - xa) / (xb - xa) * .48 + .01, (y - yl) / (yh - yl) * .48 + .01) for x, y in q])
        edge = [(x, yl) for x in xs] + [(x, yh) for x in xs[::-1]]
        b.tube('brass', [(x, y, surf(x, y) - .07) for x, y in edge] + [(xs[0], yl, surf(xs[0], yl) - .07)], .06, 5)
    # headlights
    if kind == 'tram':
        lamp_front(b, 3.0, z0 - .05, .5); lamp_front(b, 7.6, z0 + 2.4, .42)
    else:
        for x in ((-1.0, 1.0) if kind == 'streamline' else (-1.6, 1.6)): lamp_front(b, 3.15, surf(x, 3.15) + .35, .4, x)
    if kind == 'streamline':
        for y in (2.35, 2.7, 3.9):  # chrome whiskers sweeping round the nose
            for s in (-1, 1):
                xs = [s * hw * .99 * i / 14 for i in range(15)]
                path = [(x, y, surf(x, y) - .04) for x in xs]
                path = [p for p in path if p[2] < z0 + nose_len] + [(s * hw * 1.0, y, z0 + nose_len + 2)]
                b.tube('brass', path, .07, 5)
        b.lathe('brass', [(0, -.35), (.34, -.2), (.42, 0)], 14, (0, 4.05, surf(0, 4.05)), 'z')
        poly = [(-7.6, 0), (1.2, 0), (0.6, .8), (-1.8, 1.35), (-5.8, .8)]  # dorsal fin
        with b.at(0, 6.95, 0, ry=math.pi / 2): b.prism('trim', poly, -.16, .16)
    cowl = {'streamline': 1.6, 'mail': 1.6, 'tram': 1.4}[kind]
    b.lathe('iron', [(0, .5), (1.6, .55), (2.0, 1.75), (2.0, 1.95)], 20, (0, 0, z0 + 1.6))
    # sides
    bays = {'streamline': [-1.4, .5, 2.4, 4.3], 'mail': [1.9, 3.7], 'tram': [-3.3, -1.5, .3, 2.1, 3.9]}[kind]
    for s in (-1, 1):
        for z in bays: side_window(b, s * hw * .992, 3.95, z, 1.4, 1.6, s)
        b.box('brass', (s * hw, 3.6, 1.9), (.14, .16, 11), .03)
        b.box('brass', (s * hw * .955, 6.07, 1.9), (.2, .14, 11), .03)
        door(b, s * hw * .985, 6.4, s, 1.75)
        if kind != 'streamline': door(b, s * hw * .985, -5.2, s, 1.75)
        if kind == 'mail':
            with b.at(s * hw * .985, 1.95, -1.6, ry=s * math.pi / 2):
                b.box('door', (0, 1.95, .08), (3.0, 3.7, .16), .04); b.beam('trim', (-1.35, .2, .18), (1.35, 1.8, .18), .14); b.beam('trim', (1.35, .2, .18), (-1.35, 1.8, .18), .14)
                with b.at(0, 2.3, .18): b.pane(2.2, 1.0)
        if kind == 'tram':
            for k in range(26):
                z = -6.2 + k * .5
                if min(abs(z - 6.4), abs(z + 5.2)) > .85: b.box('paint', (s * hw * .995, 2.65, z), (.1, 1.4, .14), .02)
    if kind != 'streamline':
        roof_ribs(b, [-3.5, -1, 1.5, 4, 6.5], hw, 6.05, top, 'roofpaint')
        b.box('copper', (0, top + .15, 3.4), (1.8, .5, 3.0), .12)
        for k in range(6): b.box('iron', (0, top + .42, 2.2 + k * .48), (1.5, .06, .16))
    if kind == 'tram':  # pantograph
        for s in (-1, 1):
            b.beam('steel', (s * .9, 7.6, -.8), (s * .8, 8.7, -2.2), .1); b.beam('steel', (s * .8, 8.7, -2.2), (s * .9, 9.7, -.8), .1)
        b.box('brass', (0, 9.75, -.8), (3.2, .12, .3), .04); b.box('iron', (0, 7.6, -.8), (2.4, .2, 1.6), .05)
    if kind == 'mail':
        for z in (-1.8, 0): b.cyl('copper', .45, top - .2, top + .6, 12, (0, 0, z)); b.lathe('brass', [(.45, top + .6), (.62, top + .75), (.4, top + .9), (0, top + .92)], 12, (0, 0, z))
    for k in range(4): b.box('rubber', (0, 4.0, z1 + .06 + k * .13), (2.3 * (.86 + .12 * (k % 2)), 4.2 * (.86 + .12 * (k % 2)), .12), .05)
    bogie(b, -5.0); bogie(b, 5.0)
    return b
