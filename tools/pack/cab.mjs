// Compress the cab models. usage: node cab.mjs <work dir> <public/assets/cab> <kind...>
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [work, out, ...kinds] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
for (const kind of kinds) {
  const document = await io.read(path.join(work, `${kind}.glb`));
  await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeTexcoord: 14, quantizeNormal: 8 }));
  const file = path.join(out, `${kind}.glb`);
  await io.write(file, document);
  console.log(kind, `${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
}
