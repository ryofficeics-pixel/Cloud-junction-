"""Compose the Cycles bakes into the shared atlas. usage: atlas.py <work dir> <public/assets/tex>"""
import json, sys
from PIL import Image
work, out = sys.argv[1:3]
atlas = Image.new('RGB', (4096, 4096), (255, 0, 0))
for i, name in enumerate(json.load(open(f'{work}/atlas.json'))): atlas.paste(Image.open(f'{work}/bake/{name}.png'), (i % 8 * 512, i // 8 * 512))
atlas.save(f'{out}/bake.webp', quality=80, method=4)
atlas.resize((2048, 2048), Image.BOX).save(f'{out}/bake_2k.webp', quality=82, method=4)
