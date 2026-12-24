"""Gauge faces, engraved plates and paperwork for the cabs. usage: dials.py <public/assets/cab>

One 4 x 4 atlas of 512 px cells, drawn oversized and reduced. Needles sweep 270 degrees clockwise from lower left.
"""
import math, os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import random

C, K = 1024, 4
SERIF = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'
SANS = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
CREAM, INK, RED, BLACK, BRASS = (246, 235, 208), (34, 29, 26), (178, 42, 28), (24, 25, 27), (214, 168, 92)
atlas = Image.new('RGB', (C * K, C * K), CREAM)
rng = random.Random(4)

# What each round dial shows: (title, unit, max, major step, minor per major, red from, dark face)
DIALS = {
    0: ('SPEED', 'km/h', 160, 20, 4, 140, False), 1: ('BOILER', 'bar', 16, 2, 4, 14, False),
    2: ('BRAKE PIPE', 'bar', 10, 2, 4, None, False), 3: ('BRAKE CYL.', 'bar', 6, 1, 5, 5, False),
    4: ('STEAM CHEST', 'bar', 16, 2, 4, 14, False), 5: ('TRACTION', 'amps', 800, 100, 4, 700, True),
    6: ('LINE', 'volts', 1000, 200, 4, 900, True), 7: ('SPEED', 'km/h', 160, 20, 4, 140, True),
    8: ('OIL', '°C', 120, 20, 4, 100, False), 10: ('HEATING', 'bar', 6, 1, 5, 5, False), 11: ('ALTITUDE', 'metres', 600, 100, 5, None, False),
}


def font(path, size): return ImageFont.truetype(path, size)


def cell(i): return Image.new('RGB', (C, C), CREAM)


def put(i, im): atlas.paste(im, (i % K * C, i // K * C))


def polar(a, r): return C / 2 + math.sin(a) * r, C / 2 - math.cos(a) * r


def text(d, xy, s, f, fill): d.text(xy, s, font=f, fill=fill, anchor='mm')


def face(dark):
    base, ink = (BLACK, CREAM) if dark else (CREAM, INK)
    im = Image.new('RGB', (C, C), base); d = ImageDraw.Draw(im)
    if not dark:  # aged edge
        for k in range(60):
            t = k / 60; d.ellipse([k * 1.2, k * 1.2, C - k * 1.2, C - k * 1.2], fill=tuple(int(b * (.86 + .14 * t)) for b in base))
    return im, d, ink


for i, (title, unit, top, major, minor, red, dark) in DIALS.items():
    im, d, ink = face(dark)
    d.ellipse([34, 34, C - 34, C - 34], outline=ink, width=5)
    ang = lambda v: math.radians(-135 + 270 * v / top)
    if red is not None: d.arc([62, 62, C - 62, C - 62], -225 + 270 * red / top, 45, fill=RED, width=26)
    steps = int(top / major) * minor
    for s in range(steps + 1):
        a = ang(s * major / minor); big = s % minor == 0
        d.line([polar(a, 452), polar(a, 380 if big else 415)], fill=ink, width=13 if big else 6)
        if big: text(d, polar(a, 318), str(int(s / minor * major)), font(SERIF, 68 if top < 200 else 56), ink)
    text(d, (C / 2, 372), title, font(SERIF, 44), ink); text(d, (C / 2, 690), unit, font(SERIF, 46), ink)
    text(d, (C / 2, 800), 'CELESTIAL RY.', font(SANS, 27), ink); text(d, (C / 2, 838), 'SKYWORKS', font(SANS, 21), ink)
    put(i, im)

# 9: clock
im, d, ink = face(False)
d.ellipse([34, 34, C - 34, C - 34], outline=ink, width=8)
for s in range(60):
    a = math.radians(s * 6); d.line([polar(a, 460), polar(a, 415 if s % 5 == 0 else 440)], fill=ink, width=14 if s % 5 == 0 else 5)
for h, n in enumerate(['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']): text(d, polar(math.radians(h * 30), 345), n, font(SERIF, 74), ink)
text(d, (C / 2, 660), 'CLOUD JUNCTION', font(SERIF, 34), ink)
put(9, im)


def plate(d, box, rows, bg, fg, border=BRASS, width=10):
    d.rounded_rectangle(box, 26, fill=bg, outline=border, width=width)
    d.rounded_rectangle([box[0] + 20, box[1] + 20, box[2] - 20, box[3] - 20], 16, outline=fg, width=4)
    n = len(rows); h = (box[3] - box[1] - 60) / n
    for k, (s, size) in enumerate(rows): text(d, ((box[0] + box[2]) / 2, box[1] + 30 + h * (k + .5)), s, font(SERIF, size), fg)


# 12: two wide plates (top half: builder, bottom half: notice)
im = Image.new('RGB', (C, C), BRASS); d = ImageDraw.Draw(im)
plate(d, [0, 0, C, C // 2], [('CELESTIAL RAILWAY', 78), ('SKYWORKS · CLOUD JUNCTION', 48), ('No. 1907', 104)], (120, 30, 22), (244, 214, 150))
plate(d, [0, C // 2, C, C], [('DRIVERS MUST SOUND THE HORN', 46), ('BEFORE ENTERING ANY TUNNEL', 46), ('AND KEEP A SHARP LOOK-OUT', 46)], (30, 58, 56), (246, 235, 208))
put(12, im)

# 13: engraved control labels, 2 columns x 8 rows
LABELS = ['REGULATOR', 'BRAKE', 'REVERSER', 'SAND', 'WIPER', 'HORN', 'HEAD LAMPS', 'BLOWER', 'INJECTOR', 'DAMPER', 'HEATING', 'DOORS', 'PANTOGRAPH', 'COMPRESSOR', 'CAB LAMP', 'POWER']
im = Image.new('RGB', (C, C), BLACK); d = ImageDraw.Draw(im)
for k, s in enumerate(LABELS):
    x, y = k % 2 * C // 2, k // 2 * C // 8
    d.rectangle([x, y, x + C // 2 - 1, y + C // 8 - 1], fill=BLACK, outline=BRASS, width=7)
    size = 62
    while font(SANS, size).getlength(s) > C / 2 - 60: size -= 2
    text(d, (x + C / 4, y + C / 16), s, font(SANS, size), CREAM)
put(13, im)

# 14: working timetable on aged paper
im = Image.new('RGB', (C, C), (240, 225, 188)); d = ImageDraw.Draw(im)
for _ in range(9000):
    x, y = rng.randrange(C), rng.randrange(C); v = rng.randint(-9, 5); d.point((x, y), (240 + v, 225 + v, 188 + v))
text(d, (C / 2, 62), 'CELESTIAL RAILWAY', font(SERIF, 52), INK); text(d, (C / 2, 118), 'WORKING TIMETABLE', font(SERIF, 34), RED)
d.line([40, 152, C - 40, 152], fill=INK, width=5)
rows = ['Grand Cloud Junction', 'Coral Coast', 'Frostpeak Range', 'Pinewood Highlands', 'Amber Canyon', 'Thunder Highlands', 'The Great Sky Bridge', 'Grand Cloud Junction']
for k, s in enumerate(rows):
    y = 205 + k * 82
    d.text((56, y), s, font=font(SERIF, 38), fill=INK, anchor='lm')
    d.text((C - 56, y), f'{(372 + k * 27) // 60}.{(372 + k * 27) % 60:02d}', font=font(SERIF, 40), fill=INK, anchor='rm'); d.line([50, y + 41, C - 50, y + 41], fill=(150, 130, 100), width=2)
text(d, (C / 2, 910), 'Whistle at tunnels · Mind the reindeer', font(SERIF, 32), RED)
d.ellipse([760, 780, 980, 1000], outline=(150, 100, 60), width=6)  # tea ring
put(14, im.filter(ImageFilter.GaussianBlur(.6)))

# 15: line diagram / map card
im = Image.new('RGB', (C, C), (38, 84, 84)); d = ImageDraw.Draw(im)
text(d, (C / 2, 62), 'LINE DIAGRAM', font(SERIF, 50), CREAM)
for r, (a, b, col) in enumerate([(300, 230, (232, 117, 95)), (400, 150, (255, 218, 117)), (220, 330, (160, 214, 205))]):
    pts = [(C / 2 + a * math.cos(t / 40 * math.tau) * (1 + .12 * math.sin(3 * t / 40 * math.tau + r)), 560 + b * math.sin(t / 40 * math.tau) * (1 + .1 * math.cos(2 * t / 40 * math.tau + r))) for t in range(41)]
    d.line(pts, fill=col, width=14, joint='curve')
    for t in range(0, 40, 8): x, y = pts[t]; d.ellipse([x - 17, y - 17, x + 17, y + 17], fill=CREAM, outline=INK, width=6)
put(15, im)

out = sys.argv[1]; os.makedirs(out, exist_ok=True)
atlas.resize((2048, 2048), Image.LANCZOS).save(f'{out}/dials.webp', quality=86, method=5)
