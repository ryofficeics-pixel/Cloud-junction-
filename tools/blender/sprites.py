"""Cycles-rendered sprites: volumetric clouds with six-way lighting, and leaf/needle sprays.

usage: python sprites.py <work dir> cloud <variant 0-7> | leaves | pack
Six-way lighting stores how the volume responds to light from right/left/top and bottom/behind/front,
so the game can relight real multiple-scattering renders for any sun position.
"""
import math, os, random, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image

WORK, KIND = sys.argv[1], sys.argv[2]
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../public/assets/tex'))
W, H = 1024, 512
# Light travel directions in Blender space for a camera looking along +y.
LIGHTS = {'right': (-1, .0, 0), 'left': (1, .0, 0), 'top': (0, 0, -1), 'bottom': (0, 0, 1), 'back': (0, -1, 0), 'front': (0, 1, 0)}


def scene(w, h, samples):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = samples; s.cycles.use_denoising = True; s.render.film_transparent = True
    s.render.resolution_x, s.render.resolution_y = w, h; s.render.image_settings.color_mode = 'RGBA'; s.render.image_settings.color_depth = '16'; s.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); s.camera = cam; cam.data.type = 'ORTHO'; cam.location = (0, -30, 0); cam.rotation_euler = (math.pi / 2, 0, 0)
    s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True; s.world.node_tree.nodes.clear()
    return bpy, s, cam


def cloud(v):
    bpy, s, cam = scene(W, H, 10)
    from mathutils import Vector
    rng = random.Random(50 + v); cam.data.ortho_scale = 10.2
    bpy.ops.object.select_all(action='DESELECT')
    import bmesh
    bm = bmesh.new()
    flat = v >= 6  # long stratus banks for the cloud sea
    puffs = []
    n = 34 if not flat else 44
    for i in range(n):
        x = rng.gauss(0, 2.0 if not flat else 2.6); x = max(-4.2, min(4.2, x)); env = max(.12, 1 - (abs(x) / 4.6) ** 1.6)
        r = rng.uniform(.45, 1.05) * (env ** .5) * (1 if not flat else .72); z = -1.15 + r * .5 + rng.random() ** 1.3 * (2.3 if not flat else .5) * env
        puffs.append((x, rng.uniform(-1, 1) * .9 * env, z, r))
    for x, y, z, r in list(puffs):  # cauliflower buds on the crowns
        for _ in range(6):
            a, u = rng.uniform(0, math.tau), rng.uniform(.0, 1); q = math.sqrt(1 - u * u); rr = r * rng.uniform(.28, .5); puffs.append((x + q * math.cos(a) * r * .92, y + q * math.sin(a) * r * .92, z + u * r * .92, rr))
    from mathutils import Matrix
    for x, y, z, r in puffs: bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r, matrix=Matrix.Translation((x, y, max(z, -1.35 + r * .35))))
    me = bpy.data.meshes.new('m'); bm.to_mesh(me); src = bpy.data.objects.new('src', me); s.collection.objects.link(src); src.hide_render = True
    vol = bpy.data.volumes.new('v'); ob = bpy.data.objects.new('cloud', vol); s.collection.objects.link(ob)
    rem = src.modifiers.new('r', 'REMESH'); rem.mode = 'VOXEL'; rem.voxel_size = .07
    m = ob.modifiers.new('mv', 'MESH_TO_VOLUME'); m.object = src; m.resolution_mode = 'VOXEL_AMOUNT'; m.voxel_amount = 190; m.density = 1; m.interior_band_width = .32
    for size, strength in ((.9, .4), (.34, .24), (.15, .15)):
        t = bpy.data.textures.new('t', 'CLOUDS'); t.noise_scale = size; t.noise_depth = 2; t.cloud_type = 'COLOR'; d = ob.modifiers.new('d', 'VOLUME_DISPLACE'); d.texture = t; d.strength = strength; d.texture_map_mode = 'LOCAL'; d.texture_mid_level = (.5, .5, .5)
    mat = bpy.data.materials.new('c'); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); p = nt.nodes.new('ShaderNodeVolumePrincipled'); p.inputs['Color'].default_value = (.985, .985, .985, 1); p.inputs['Density'].default_value = 0; p.inputs['Anisotropy'].default_value = .35
    a = nt.nodes.new('ShaderNodeVolumeInfo'); mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = .02; mr.inputs[2].default_value = .9; mr.inputs[4].default_value = 8
    tc = nt.nodes.new('ShaderNodeTexCoord'); no = nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 2.6; no.inputs['Detail'].default_value = 4; ad = nt.nodes.new('ShaderNodeMath'); ad.operation = 'SUBTRACT'; sc = nt.nodes.new('ShaderNodeMath'); sc.operation = 'MULTIPLY'; sc.inputs[1].default_value = .55
    p.inputs['Density Attribute'].default_value = ''
    L = nt.links.new; L(tc.outputs['Object'], no.inputs['Vector']); L(no.outputs[0], sc.inputs[0]); L(a.outputs['Density'], ad.inputs[0]); L(sc.outputs[0], ad.inputs[1]); L(ad.outputs[0], mr.inputs[0]); L(mr.outputs[0], p.inputs['Density']); L(p.outputs[0], o.inputs['Volume']); vol.materials.append(mat)
    s.cycles.volume_bounces = 10; s.cycles.max_bounces = 12
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); s.collection.objects.link(sun); sun.data.energy = 3.2; sun.data.angle = .35
    for name, d in LIGHTS.items():
        t0 = time.time(); sun.rotation_euler = Vector(d).to_track_quat('-Z', 'Y').to_euler(); s.render.filepath = f'{WORK}/cloud{v}_{name}.png'; bpy.ops.render.render(write_still=True); print('@@', v, name, round(time.time() - t0, 1), flush=True)


def leaves():
    for kind in ('leaves', 'needles'):
        bpy, s, cam = scene(512, 512, 24)
        from builder import B, to_object
        rng = random.Random(3); b = B(kind); cam.data.ortho_scale = 2
        for i in range(2):
            for j in range(2):
                ox, oy = i - .5, j - .5
                if kind == 'leaves':
                    for k in range(120):
                        a, r = rng.uniform(0, math.tau), .37 * math.sqrt(rng.random()); x, y, z = ox + r * math.cos(a), oy + r * math.sin(a), rng.uniform(-.1, .1); f = a + rng.uniform(-.9, .9); l, w = rng.uniform(.1, .15), rng.uniform(.045, .06)
                        c, sn = math.cos(f), math.sin(f); T = rng.uniform(-.05, .05)
                        P = lambda u, q, h: (x + c * u - sn * q, y + sn * u + c * q, z + h)
                        m = f'lf{k % 5}'; root, tip, midv = P(-l * .5, 0, 0), P(l * .5, 0, 0), P(0, 0, .02)
                        b.face(m, [root, P(-l * .15, -w, T), P(l * .22, -w * .75, T), tip, midv]); b.face(m, [root, midv, tip, P(l * .22, w * .75, -T), P(-l * .15, w, -T)])
                else:
                    b.tube('stem', [(ox, oy + .46, 0), (ox + .02, oy, .02), (ox, oy - .44, 0)], .012, 4)
                    for k in range(110):
                        t = rng.random(); y = oy + .46 - .86 * t; sg = rng.choice((-1, 1)); l = (.1 + .3 * math.sin(math.pi * min(1, t * .8 + .15))) * rng.uniform(.75, 1.1); z = rng.uniform(-.05, .05); w = .016
                        e = (ox + sg * l, y - l * .75, z + rng.uniform(-.05, .05)); b.face(f'lf{k % 5}', [(ox, y + w, z), (ox, y - w, z), (e[0], e[1] - w * .4, e[2]), (e[0], e[1] + w * .4, e[2])])
        ob = to_object(b, 10)
        ob.rotation_euler = (0, 0, 0)
        for i, m in enumerate(ob.data.materials):
            nt = m.node_tree; p = nt.nodes['Principled BSDF']; g = [.62, .74, .84, .94, 1.0][i % 5]; p.inputs['Base Color'].default_value = (g, g, g * .86, 1) if m.name != 'stem' else (.3, .22, .16, 1); p.inputs['Roughness'].default_value = .9
        w = s.world.node_tree; bg = w.nodes.new('ShaderNodeBackground'); o = w.nodes.new('ShaderNodeOutputWorld'); bg.inputs[1].default_value = .75; bg.inputs[0].default_value = (1, 1, 1, 1); w.links.new(bg.outputs[0], o.inputs[0])
        sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); s.collection.objects.link(sun); sun.data.energy = 1.4; sun.rotation_euler = (.9, .3, 0)
        s.render.filepath = f'{WORK}/{kind}.png'; bpy.ops.render.render(write_still=True)
        im = np.array(Image.open(f'{WORK}/{kind}.png')).astype(float) / (65535 if np.array(Image.open(f'{WORK}/{kind}.png')).dtype == np.uint16 else 255)
        rgb, al = bleed(im[..., :3], im[..., 3]); Image.fromarray((np.clip(np.dstack([rgb, al]), 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{kind}.webp', quality=88, exact=True)


def bleed(rgb, a):
    """Fill transparent texels with nearby colour so mip-maps never pick up a dark fringe."""
    w = (a > .5).astype(float); acc, ww = rgb * w[..., None], w
    out, have = rgb.copy(), w > 0
    for k in range(7):
        r = 2 ** k; A = acc.copy(); Wt = ww.copy()
        for dy, dx in ((0, r), (0, -r), (r, 0), (-r, 0)): A += np.roll(acc, (dy, dx), (0, 1)); Wt += np.roll(ww, (dy, dx), (0, 1))
        new = (~have) & (Wt > 0); out[new] = (A / np.maximum(Wt, 1e-6)[..., None])[new]; have |= Wt > 0; acc, ww = A / 5, Wt / 5
    return out, a


def pack():
    maps = [np.zeros((H * 4, W * 2, 4)) for _ in range(2)]
    for v in range(8):
        L = {k: np.asarray(Image.open(f'{WORK}/cloud{v}_{k}.png')).astype(float) / 255 for k in LIGHTS}
        y, x = v // 2 * H, v % 2 * W
        for m, keys in zip(maps, (('right', 'left', 'top'), ('bottom', 'back', 'front'))):
            for c, k in enumerate(keys): m[y:y + H, x:x + W, c] = L[k][..., 0]
            m[y:y + H, x:x + W, 3] = sum(q[..., 3] for q in L.values()) / 6
    for m, n in zip(maps, 'ab'):
        rgb, a = bleed(m[..., :3], m[..., 3]); Image.fromarray((np.clip(np.dstack([rgb, a]), 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/cloud_{n}.webp', quality=84, exact=True)
        Image.fromarray((np.clip(np.dstack([rgb, a]), 0, 1) * 255).astype(np.uint8)).save(f'{WORK}/cloud_{n}.png')


if KIND == 'cloud':
    for v in sys.argv[3:]: cloud(int(v))
elif KIND == 'leaves': leaves()
else: pack()
