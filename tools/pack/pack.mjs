// Merge the per-asset GLBs from Blender into one meshopt-compressed file and lay the Cycles bakes
// out in a single atlas (8 x 8 cells), rewriting UV1 to match.
// usage: node pack.mjs <work dir> <public/assets dir>   (writes atlas.json for atlas.py)
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mergeDocuments, meshopt, unpartition, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [work, out] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const names = fs.readdirSync(work).filter((file) => file.endsWith('.glb')).map((file) => file.slice(0, -4)).sort();
const baked = names.filter((name) => fs.existsSync(path.join(work, 'bake', `${name}.png`)));
if (baked.length > 64) throw new Error('bake atlas is full');
const target = await io.read(path.join(work, `${names[0]}.glb`));
target.getRoot().listScenes().forEach((scene) => scene.dispose());
target.getRoot().listNodes().forEach((node) => node.dispose());
const scene = target.createScene('assets');
const materials = new Map();
for (const name of names) {
  const source = await io.read(path.join(work, `${name}.glb`));
  const cell = baked.indexOf(name);
  const mesh = source.getRoot().listMeshes()[0];
  mesh.setName(name);
  mesh.listPrimitives().forEach((primitive) => {
    const uv = primitive.getAttribute('TEXCOORD_1');
    if (!uv) return;
    if (cell < 0) { primitive.setAttribute('TEXCOORD_1', null); return; }
    const values = uv.getArray().slice();
    for (let index = 0; index < values.length; index += 2) {
      values[index] = ((cell % 8) + values[index]) / 8;
      values[index + 1] = (Math.floor(cell / 8) + values[index + 1]) / 8;
    }
    primitive.setAttribute('TEXCOORD_1', source.createAccessor().setType('VEC2').setArray(values).setBuffer(source.getRoot().listBuffers()[0]));
  });
  const map = mergeDocuments(target, source);
  const merged = map.get(mesh);
  merged.listPrimitives().forEach((primitive) => {
    const material = primitive.getMaterial();
    const key = material.getName().split('.')[0];
    if (!materials.has(key)) materials.set(key, material.setName(key));
    primitive.setMaterial(materials.get(key));
  });
  scene.addChild(target.createNode(name).setMesh(merged));
}
target.getRoot().listScenes().filter((item) => item !== scene).forEach((item) => item.dispose());
target.getRoot().setDefaultScene(scene);
await target.transform(prune({ keepAttributes: true, keepLeaves: false }), unpartition(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeTexcoord: 14, quantizeNormal: 8 }));
fs.mkdirSync(out, { recursive: true });
await io.write(path.join(out, 'world.glb'), target);
fs.writeFileSync(path.join(work, 'atlas.json'), JSON.stringify(baked));
console.log(`${names.length} assets, ${baked.length} baked, ${(fs.statSync(path.join(out, 'world.glb')).size / 1e6).toFixed(2)} MB`);
