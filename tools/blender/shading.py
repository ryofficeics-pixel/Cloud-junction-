"""Cycles versions of the game's materials, driven by the same src/materials.json and textures."""
import json, os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
TEX = os.path.join(ROOT, 'public/assets/tex')
DEFS = json.load(open(os.path.join(ROOT, 'src/materials.json')))


def lin(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in v] + [1]


def image(name, data=False):
    im = bpy.data.images.load(os.path.join(TEX, name + '.webp'), check_existing=True)
    if data: im.colorspace_settings.name = 'Non-Color'
    return im


def tint(nt, a, b):
    m = nt.nodes.new('ShaderNodeMix'); m.data_type = 'RGBA'; m.blend_type = 'MULTIPLY'; m.inputs[0].default_value = 1
    nt.links.new(a, m.inputs[6])
    if hasattr(b, 'links'): nt.links.new(b, m.inputs[7])
    else: m.inputs[7].default_value = b
    return m.outputs[2]


def setup(mat, color=None, night=.6):
    """Fill a Blender material from its definition; `color` overrides the tint."""
    base = mat.name.split('.')[0].split('@')[0]
    d = DEFS.get(base) or DEFS.get(base.split('_')[0]) or {'color': 'ff00ff', 'rough': 1}
    mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    out = N('ShaderNodeOutputMaterial'); p = N('ShaderNodeBsdfPrincipled'); L(p.outputs[0], out.inputs[0])
    col = lin(color or d['color']); p.inputs['Base Color'].default_value = col; p.inputs['Roughness'].default_value = d['rough']; p.inputs['Metallic'].default_value = d.get('metal', 0)
    if d.get('coat'): p.inputs['Coat Weight'].default_value = d['coat']; p.inputs['Coat Roughness'].default_value = .12
    if base == 'ground': return ground(mat, nt, p)
    t = d.get('tex')
    if t:
        i = N('ShaderNodeTexImage'); i.image = image(t)
        if t == 'window': L(i.outputs[0], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = night
        else:
            L(tint(nt, i.outputs[0], col), p.inputs['Base Color'])
            n = N('ShaderNodeTexImage'); n.image = image(t + '_n', True); m = N('ShaderNodeNormalMap'); m.uv_map = 'UVMap'; m.inputs[0].default_value = d.get('normal', .5); L(n.outputs[0], m.inputs[1]); L(m.outputs[0], p.inputs['Normal'])
    elif d.get('emissive'): p.inputs['Emission Color'].default_value = lin(d['emissive']); p.inputs['Emission Strength'].default_value = d['glow'] * night * 1.5
    if d.get('glass'):
        g = N('ShaderNodeBsdfTransparent'); g.inputs[0].default_value = (.85, .95, .94, 1); x = N('ShaderNodeMixShader'); x.inputs[0].default_value = .22; L(g.outputs[0], x.inputs[1]); L(p.outputs[0], x.inputs[2]); L(x.outputs[0], out.inputs[0])
    if base in ('leaves', 'needles', 'leafcore', 'blade'):
        g = N('ShaderNodeNewGeometry'); s = N('ShaderNodeBsdfTranslucent'); s.inputs[0].default_value = [c * 1.3 for c in col[:3]] + [1]; x = N('ShaderNodeMixShader'); x.inputs[0].default_value = .4; L(p.outputs[0], x.inputs[1]); L(s.outputs[0], x.inputs[2]); last = x
        if base in ('leaves', 'needles') and os.path.exists(f'{TEX}/{base}.webp'):
            i = N('ShaderNodeTexImage'); i.image = image(base); c = tint(nt, i.outputs[0], col); L(c, p.inputs['Base Color']); L(c, s.inputs[0])
            tr = N('ShaderNodeBsdfTransparent'); y = N('ShaderNodeMixShader'); r = N('ShaderNodeMath'); r.operation = 'GREATER_THAN'; r.inputs[1].default_value = .4; L(i.outputs[1], r.inputs[0]); L(r.outputs[0], y.inputs[0]); L(tr.outputs[0], y.inputs[1]); L(x.outputs[0], y.inputs[2]); last = y
        L(last.outputs[0], out.inputs[0])
    return mat


def ground(mat, nt, p):
    """Island blend: world-space grass on top, triplanar rock below, mixed by the vertex colour."""
    N, L = nt.nodes.new, nt.links.new
    geo = N('ShaderNodeNewGeometry'); at = N('ShaderNodeVertexColor'); at.layer_name = 'Color'; sep = N('ShaderNodeSeparateColor'); L(at.outputs[0], sep.inputs[0])
    def tex(name, size, box):
        m = N('ShaderNodeVectorMath'); m.operation = 'SCALE'; m.inputs[3].default_value = 1 / size; L(geo.outputs['Position'], m.inputs[0]); i = N('ShaderNodeTexImage'); i.image = image(name)
        if box: i.projection = 'BOX'; i.projection_blend = .3
        L(m.outputs[0], i.inputs[0]); return i.outputs[0]
    g, g2, r = tex('grass', 14, False), tex('grass', 90, False), tex('rock', 46, True)
    gg = N('ShaderNodeMix'); gg.data_type = 'RGBA'; gg.inputs[0].default_value = .5; L(g, gg.inputs[6]); L(g2, gg.inputs[7])
    mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; L(sep.outputs[0], mx.inputs[0]); L(r, mx.inputs[6])
    info = N('ShaderNodeObjectInfo'); L(tint(nt, gg.outputs[2], info.outputs['Color']), mx.inputs[7])
    L(mx.outputs[2], p.inputs['Base Color'])
    b = N('ShaderNodeBump'); b.inputs[0].default_value = .5; b.inputs[1].default_value = 1.0; L(mx.outputs[2], b.inputs['Height']); L(b.outputs[0], p.inputs['Normal'])
    return mat
