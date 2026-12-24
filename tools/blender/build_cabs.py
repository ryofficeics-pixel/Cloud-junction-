"""Model, light-bake and export the cab interiors.

usage: python build_cabs.py <work dir> <public/assets/cab> <kind> [size samples]   kinds: steam freight streamline mail tram
Writes <work>/<kind>.glb (see tools/pack/cab.mjs), <kind>_cab.webp and <kind>_front.webp (r = daylight through the
openings, g = lamps, b = firebox; all square-root encoded), and <kind>.json with pivots of the moving parts.
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import cv2
import numpy as np
from PIL import Image, ImageFilter
import cabs, shading
from builder import B, to_object

WORK, OUT, KIND = sys.argv[1:4]
SIZE, SAMPLES = (int(v) for v in (sys.argv[4:6] or (1536, 48)))
GAIN = {'day': 1.0, 'lamp': .9, 'fire': .9}
LAMPS = {'lamp', 'glow'}


def select(ob):
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob


def shade(pass_, im):
    s = bpy.context.scene; nt = s.world.node_tree; nt.nodes.clear()
    if pass_ == 'day':
        b = nt.nodes.new('ShaderNodeBackground'); o = nt.nodes.new('ShaderNodeOutputWorld'); b.inputs[0].default_value = (1, 1, 1, 1); nt.links.new(b.outputs[0], o.inputs[0])
    for m in bpy.data.materials:
        d = shading.DEFS.get(m.name) or shading.DEFS.get(m.name.split('_')[0], {}); t = m.node_tree; t.nodes.clear(); out = t.nodes.new('ShaderNodeOutputMaterial')
        lit = (pass_ == 'lamp' and m.name in LAMPS) or (pass_ == 'fire' and m.name == 'ember') or (m.name == 'bulb' and pass_ == 'lamp')
        if lit: sh = t.nodes.new('ShaderNodeEmission'); sh.inputs[1].default_value = {'lamp': 9, 'glow': 2, 'ember': 7, 'bulb': 30}[m.name]
        elif m.name == 'bulb': sh = t.nodes.new('ShaderNodeBsdfTransparent')
        else:  # luminance of the real paint, so bounce light behaves
            c = shading.lin(d.get('color', 'bbbbbb')); y = min(.8, max(.12, .2 * c[0] + .7 * c[1] + .1 * c[2])); sh = t.nodes.new('ShaderNodeBsdfDiffuse'); sh.inputs[0].default_value = (y, y, y, 1)
        t.links.new(sh.outputs[0], out.inputs[0]); n = t.nodes.new('ShaderNodeTexImage'); n.image = im; t.nodes.active = n


def bake(ob, size, passes):
    s = bpy.context.scene; me = ob.data; uv = me.uv_layers.new(name='Bake'); me.uv_layers.active = uv
    select(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0, area_weight=0.2, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=1.6 / size, rotate=True, shape_method='AABB'); bpy.ops.object.mode_set(mode='OBJECT')
    im = bpy.data.images.new('bake', size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    r = s.render.bake; r.margin = 4; r.use_pass_color = False; r.use_pass_direct = r.use_pass_indirect = True
    s.cycles.samples = SAMPLES; s.cycles.max_bounces = s.cycles.diffuse_bounces = 5; s.cycles.sample_clamp_indirect = 4
    channels = []
    for p in ('day', 'lamp', 'fire'):
        if p not in passes: channels.append(Image.new('L', (size, size))); continue
        shade(p, im); bpy.ops.object.bake(type='DIFFUSE')
        v = np.clip(np.array(im.pixels[:], np.float32).reshape(size, size, 4)[::-1, :, :3].mean(-1) * GAIN[p], 0, 1) ** .5
        channels.append(Image.fromarray((v * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3)))
    clean = cv2.fastNlMeansDenoisingColored(np.array(Image.merge('RGB', channels)), None, 5, 5, 5, 15)
    Image.fromarray(clean).save(f'{OUT}/{KIND}_{ob.name}.webp', quality=84, method=5)
    me.uv_layers.active = me.uv_layers['UVMap']; me.uv_layers['UVMap'].active_render = True


t = time.time(); os.makedirs(WORK, exist_ok=True); os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True
cab, front = cabs.CABS[KIND]()
obs = [to_object(cab), to_object(front)]
bulbs = B('bulbs')
for p in cab.bulbs: bulbs.ball('bulb', .09, p, 10, 6)
bulb = to_object(bulbs) if cab.bulbs else None
print(f'@@ {KIND}: cab {sum(len(p.vertices) - 2 for p in obs[0].data.polygons)} tris, front {sum(len(p.vertices) - 2 for p in obs[1].data.polygons)} tris, {time.time() - t:.0f}s', flush=True)
bake(obs[0], SIZE, ('day', 'lamp', 'fire') if KIND in ('steam', 'freight') else ('day', 'lamp'))
bake(obs[1], SIZE // 2, ('day',))
if bulb: bpy.data.objects.remove(bulb)
used = {p['node'] for p in cab.info['parts']}
obs += [to_object(b) for n, b in cabs.moving().items() if n in used] + [to_object(cab.glass)]
for o in obs: o.select_set(True)
for m in bpy.data.materials: m.node_tree.nodes.clear()
bpy.ops.export_scene.gltf(filepath=f'{WORK}/{KIND}.glb', use_selection=True, export_materials='EXPORT', export_image_format='NONE', export_animations=False, export_vertex_color='NONE')
json.dump(cab.info, open(f'{OUT}/{KIND}.json', 'w'), separators=(',', ':'))
print(f'@@ {KIND} done {time.time() - t:.0f}s', flush=True)
