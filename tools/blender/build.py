"""Model, bake and export game assets.

usage: python build.py <work dir> <group> [preview]   groups: trains city station bridges sky props nature biomes all
Writes <work>/<asset>.glb and <work>/bake/<asset>.png (r = occlusion, g = spill light from lit windows).
"""
import math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import biomes as bm, buildings as bd, nature as nt, trains as tr
from builder import B, to_object
import shading

WORK, GROUP = sys.argv[1], sys.argv[2]
PREVIEW = 'preview' in sys.argv
BAKE = 512

TOWERS = [dict(seg=24, roof='cone', bart=2, h=24), dict(seg=16, roof='dome', bart=0, pipes=True, mid=58), dict(seg=8, roof='cone', bart=3, h=28, bays=8), dict(seg=24, roof='cone', annex=True, bart=1, h=22, mid=52), dict(seg=20, roof='dome', bart=2, annex=True, pipes=True, top=92)]

# asset -> (builder factory, bake distance in metres, stands on ground)
ASSETS = {
    'trains': {**{k: (f, 2.5, False) for k, f in {
        'loco_steam': lambda: tr.steam('steam'), 'loco_freight': lambda: tr.steam('freight'), 'loco_streamline': lambda: tr.railcar('streamline'), 'loco_mail': lambda: tr.railcar('mail'), 'loco_tram': lambda: tr.railcar('tram'),
        'car_passenger': tr.passenger_car, 'car_mail': tr.mail_car, 'car_box': tr.box_car, 'car_tank': tr.tank_car}.items()},
        'wheel_driver': (lambda: tr.wheelset('wheel_driver', 1.5, 12, True), .8, False), 'wheel_bogie': (lambda: tr.wheelset('wheel_bogie', 1.12, 8), .8, False),
        'rods': (lambda: tr.rods('rods', [-2.9, 0, 2.9], 1.5, -4.6), 0, False)},
    'city': {**{f'tower_{i}': ((lambda i=i: bd.tower(f'tower_{i}', 200 + i, TOWERS[i])), 9, True) for i in range(5)}, 'clock_tower': (bd.clock_tower, 8, True)},
    'station': {'station_house': (bd.station_house, 5, True), 'train_shed': (bd.shed, 10, True), 'platform_small': (lambda: bd.platform('platform_small', 14, 52, 4), 3, False), 'platform_grand': (lambda: bd.platform('platform_grand', 30, 150, 7), 3, False), 'platform_island': (lambda: bd.platform('platform_island', 9, 150, 7), 3, False),
        'house_0': (lambda: bd.cottage('house_0', 11), 5, True), 'house_1': (lambda: bd.cottage('house_1', 12, 12, 10, 4.8, 4.2, wing=True), 5, True), 'house_2': (lambda: bd.cottage('house_2', 13, 11, 10.5, 5.2, 4.2, tall=True), 5, True)},
    'bridges': {'viaduct_bay': (bd.viaduct, 7, False), 'steel_bay': (bd.trestle, 5, False), 'steel_span': (lambda: bd.trestle(False), 5, False), 'suspension_bay': (bd.suspension, 5, False), 'sky_bridge': (bd.aqueduct_bridge, 4, False), 'cable_pylon': (bd.pylon, 4, False)},
    'sky': {'airship': (bd.airship, 5, False), 'gondola_cabin': (bd.cabin, 3, False), 'observatory': (bd.observatory, 7, True), 'windmill': (lambda: bd.windmill()[0], 6, True), 'windmill_blades': (lambda: bd.windmill()[1], 0, False), **{b.name: ((lambda i=i: nt.aurelion()[i][0]), 0, False) for i, (b, _) in enumerate(nt.aurelion())}},
    'props': {b.name: ((lambda i=i: bd.props()[i]), 1.5, b.name != 'fence') for i, b in enumerate(bd.props())},
    'nature': {}, 'biomes': bm.ASSETS,
}
NATURE = ['island_0', 'island_1', 'island_2', 'island_hub', 'tree_0', 'tree_1', 'tree_far', 'pine_0', 'pine_far', 'bush_0', 'bush_1', 'tuft_0', 'tuft_1', 'tuft_2', 'rock_0', 'rock_1']


def select(ob):
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True
    return s


def bake(ob, name, dist, ground):
    s = bpy.context.scene; me = ob.data
    uv = me.uv_layers.new(name='Bake'); me.uv_layers.active = uv
    select(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.2, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    im = bpy.data.images.new('bake', BAKE, BAKE, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in me.materials:
        nt_ = m.node_tree; nt_.nodes.clear(); out = nt_.nodes.new('ShaderNodeOutputMaterial'); base = m.name.split('.')[0]; d = shading.DEFS.get(base, {})
        if d.get('glow'): sh = nt_.nodes.new('ShaderNodeEmission'); sh.inputs[1].default_value = min(2.5, d['glow'] * 1.0)
        elif d.get('glass'): sh = nt_.nodes.new('ShaderNodeBsdfTransparent')
        else: sh = nt_.nodes.new('ShaderNodeBsdfDiffuse'); sh.inputs[0].default_value = (.7, .7, .7, 1)
        nt_.links.new(sh.outputs[0], out.inputs[0]); n = nt_.nodes.new('ShaderNodeTexImage'); n.image = im; nt_.nodes.active = n
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0)); g = bpy.context.object; select(ob)
    s.world.node_tree.nodes.clear(); s.world.light_settings.distance = dist
    s.render.bake.margin = 5; s.render.bake.use_pass_color = False; s.render.bake.use_pass_direct = True; s.render.bake.use_pass_indirect = True
    s.cycles.samples = 40; bpy.ops.object.bake(type='AO')
    ao = np.array(im.pixels[:]).reshape(BAKE, BAKE, 4)[..., 0].copy()
    s.cycles.samples = 48; s.cycles.max_bounces = 2; s.cycles.sample_clamp_indirect = 2; bpy.ops.object.bake(type='DIFFUSE')
    gl = np.array(im.pixels[:]).reshape(BAKE, BAKE, 4)[..., 0].copy()
    gl = np.clip(gl / .9, 0, 1) ** .5  # stored square-rooted for precision in the dark end
    from PIL import Image, ImageFilter
    os.makedirs(f'{WORK}/bake', exist_ok=True)
    px = np.stack([np.clip(ao, 0, 1), gl, np.zeros_like(ao)], -1)
    img = Image.fromarray((px * 255).astype(np.uint8)[::-1]); img = Image.merge('RGB', (img.getchannel(0), img.getchannel(1).filter(ImageFilter.MedianFilter(3)), img.getchannel(2))); img.save(f'{WORK}/bake/{name}.png')
    if ground: bpy.data.objects.remove(g)
    me.uv_layers.active = me.uv_layers['UVMap']; me.uv_layers['UVMap'].active_render = True


def bake_ground(ob):
    me = ob.data; s = bpy.context.scene; s.world.light_settings.distance = .35; s.cycles.samples = 48
    a = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = a; select(ob)
    s.render.bake.target = 'VERTEX_COLORS'; bpy.ops.object.bake(type='AO'); s.render.bake.target = 'IMAGE_TEXTURES'
    v = np.zeros(len(me.vertices) * 4, np.float32); me.color_attributes['AO'].data.foreach_get('color', v); c = np.zeros_like(v); me.color_attributes['Color'].data.foreach_get('color', c)
    c[1::4] = v[0::4]; c[2::4] = np.clip(c[2::4], 0, 1); me.color_attributes['Color'].data.foreach_set('color', c); me.color_attributes.remove(me.color_attributes['AO']); me.color_attributes.active_color = me.color_attributes['Color']


def nature_asset(name):
    if name.startswith('island'):
        i = name.split('_')[1]
        b = nt.island(name, *({'0': (3, 72, 26, 5), '1': (8, 72, 26, 7), '2': (15, 64, 24, 4), 'hub': (21, 128, 40, 9, .8)}[i]))
        ob = to_object(b, 70); nt.ground_attributes(ob); bake_ground(ob); return ob
    f = {'tree_0': lambda: nt.tree(name, 4, 330, 2.7), 'tree_1': lambda: nt.tree(name, 9, 330, 2.7), 'tree_far': lambda: nt.tree(name, 4, 90, 4.4, True), 'pine_0': lambda: nt.pine(name, 5, 260, 2.9), 'pine_far': lambda: nt.pine(name, 5, 34, 5.6, 5, 6), 'bush_0': lambda: nt.bush(name, 6), 'bush_1': lambda: nt.bush(name, 7, 'flowerA')}
    if name in f:
        b, c = f[name](); ob = to_object(b, 60, merge=True); nt.bend_normals(ob, c); return ob
    if name in bm.FOLIAGE:
        b, c = bm.FOLIAGE[name](); ob = to_object(b, 60, merge=True); nt.bend_normals(ob, c); return ob
    if name.startswith('tuft'): return to_object(nt.tuft(name, 30 + int(name[-1]), 18 if name[-1] == '0' else 12, {'1': 'flowerA', '2': 'flowerC'}.get(name[-1])), 60)
    return to_object(nt.rock(name, 40 + int(name[-1])), 45)


def export(ob, name):
    select(ob)
    for m in ob.data.materials: m.node_tree.nodes.clear()
    bpy.ops.export_scene.gltf(filepath=f'{WORK}/{name}.glb', use_selection=True, export_apply=False, export_materials='EXPORT', export_image_format='NONE', export_animations=False, export_vertex_color='ACTIVE' if 'Color' in ob.data.color_attributes else 'NONE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True)


def main():
    os.makedirs(WORK, exist_ok=True)
    groups = ASSETS if GROUP == 'all' else {g: ASSETS[g] for g in GROUP.split(',')}
    todo = [(n, v) for g in groups.values() for n, v in g.items()] + ([(n, None) for n in NATURE] if 'nature' in groups else []) + ([(n, None) for n in bm.FOLIAGE] if 'biomes' in groups else [])
    only = [a for a in sys.argv[3:] if a != 'preview']
    for name, spec in todo:
        if only and name not in only: continue
        t = time.time(); clear()
        if spec: ob = to_object(spec[0]())
        else: ob = nature_asset(name)
        ob.name = name; tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if PREVIEW: preview(ob, name)
        else:
            if spec and spec[1]: bake(ob, name, spec[1], spec[2])
            export(ob, name)
        print(f'@@ {name}: {tris} tris, {len(ob.data.vertices)} verts, {time.time() - t:.1f}s', flush=True)


def preview(ob, name):
    s = bpy.context.scene
    for m in ob.data.materials:
        shading.setup(m); nt_ = m.node_tree; out = next(n for n in nt_.nodes if n.type == 'OUTPUT_MATERIAL')
        if m.name.split('.')[0] in ('leaves', 'needles', 'blade', 'glassroof', 'canvas') or m.name.startswith('flower'): continue
        g = nt_.nodes.new('ShaderNodeNewGeometry'); e = nt_.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (1, 0, 1, 1); x = nt_.nodes.new('ShaderNodeMixShader'); src = out.inputs[0].links[0].from_socket
        nt_.links.new(g.outputs['Backfacing'], x.inputs[0]); nt_.links.new(src, x.inputs[1]); nt_.links.new(e.outputs[0], x.inputs[2]); nt_.links.new(x.outputs[0], out.inputs[0])
    from mathutils import Vector
    pts = [Vector(c) for c in ob.bound_box]; c = sum(pts, Vector()) / 8; r = max((p - c).length for p in pts)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); s.camera = cam; cam.data.lens = 60; cam.data.clip_end = 1e4
    d = Vector((.75, 1.0, .42) if 'loco' in name or 'car_' in name or 'portal' in name else (.7, -1.0, .35)).normalized(); cam.location = c + d * r * 3.1; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); s.collection.objects.link(sun); sun.data.energy = 3.5; sun.data.angle = .03; sun.data.color = (1, .86, .66); sun.rotation_euler = (d + Vector((.9 if d.y > 0 else -.9, 0, .5))).to_track_quat('Z', 'Y').to_euler()
    b = s.world.node_tree.nodes.new('ShaderNodeBackground'); s.world.node_tree.nodes.clear(); b = s.world.node_tree.nodes.new('ShaderNodeBackground'); o = s.world.node_tree.nodes.new('ShaderNodeOutputWorld'); b.inputs[0].default_value = (.35, .5, .75, 1); b.inputs[1].default_value = .8; s.world.node_tree.links.new(b.outputs[0], o.inputs[0])
    s.cycles.samples = 24; s.cycles.use_denoising = True; s.render.resolution_x = s.render.resolution_y = 640; s.view_settings.view_transform = 'AgX'; s.render.filepath = f'{WORK}/prev_{name}.png'; bpy.ops.render.render(write_still=True)


main()
