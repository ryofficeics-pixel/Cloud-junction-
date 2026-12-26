import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import definitions from './materials.json';

// Models are authored and light-baked in Blender/Cycles (see tools/blender). This module loads them,
// owns the shared material library, and places them as clones or per-area instanced batches.

const BASE = `${import.meta.env.BASE_URL}assets/`;
const FOLIAGE = new Set(['leaves', 'needles', 'leafcore', 'blade', 'flowerA', 'flowerB', 'flowerC', 'frond']);

// Shared by every material so the day cycle only has to update one place.
export const shared = {
  time: { value: 0 }, night: { value: 0 }, windowGlow: { value: 1 }, spill: { value: 0 },
  sunView: { value: new THREE.Vector3(0, 1, 0) }, sunTint: { value: new THREE.Color(1, 1, 1) },
};

const assets = new Map();
const textures = {};
const library = new Map();
let quality = 'high';

export async function loadAssets(renderer, level, onProgress) {
  quality = level;
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_, loaded, total) => onProgress?.(loaded / total);
  const loader = new THREE.TextureLoader(manager);
  const anisotropy = Math.min(level === 'high' ? 8 : level === 'medium' ? 4 : 2, renderer.capabilities.getMaxAnisotropy());
  const names = new Set(['rock', 'rock_n', 'grass', 'leaves', 'needles', 'cloud_a', 'cloud_b', 'sand_n']);
  Object.values(definitions).forEach((entry) => {
    if (!entry.tex) return;
    names.add(entry.tex);
    if (entry.normal && level !== 'low') names.add(`${entry.tex}_n`);
  });
  const jobs = [...names].map(async (name) => {
    const texture = await loader.loadAsync(`${BASE}tex/${name}.webp`);
    texture.colorSpace = name.endsWith('_n') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.flipY = false;
    texture.anisotropy = anisotropy;
    textures[name] = texture;
  });
  jobs.push((async () => {
    const texture = await loader.loadAsync(`${BASE}tex/${level === 'high' ? 'bake' : 'bake_2k'}.webp`);
    texture.flipY = false;
    texture.channel = 1;
    texture.anisotropy = 2;
    textures.bake = texture;
  })());
  jobs.push((async () => {
    const gltf = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).loadAsync(`${BASE}world.glb`);
    gltf.scene.children.forEach((node) => {
      const parts = [];
      node.updateMatrix();
      node.traverse((child) => {
        if (!child.isMesh) return;
        const { geometry } = child;
        if (geometry.attributes.color) { geometry.setAttribute('mask', geometry.attributes.color); geometry.deleteAttribute('color'); }
        // Quantised geometry keeps its dequantisation transform on the node.
        const matrix = child === node ? node.matrix.clone() : (child.updateMatrix(), new THREE.Matrix4().multiplyMatrices(node.matrix, child.matrix));
        parts.push({ geometry, material: child.material.name, matrix, baked: Boolean(geometry.attributes.uv1) });
      });
      assets.set(node.name, parts);
    });
  })());
  await Promise.all(jobs);
}

export function getTexture(name) { return textures[name]; }

const WEATHERED = new Set(['paint', 'band', 'roofpaint', 'red']);

function patchBaked(material) {
  const worn = WEATHERED.has(material.name) && quality !== 'low';
  // r: Cycles occlusion, g: spill light from lit windows and lamps (square-root encoded).
  material.aoMap = textures.bake;
  material.aoMapIntensity = 1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSpill = shared.spill;
    if (worn) shader.uniforms.uGrime = { value: textures.rock };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSpill;${worn ? '\nuniform sampler2D uGrime;' : ''}`)
      // Road dirt gathers in the seams and dulls the enamel in patches.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${worn ? `float seams = 1.0 - texture2D(aoMap, vAoMapUv).r;
        float grime = clamp(seams * 0.75 + smoothstep(0.35, 0.75, texture2D(uGrime, vAoMapUv * 9.0).g) * 0.32, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.45, 0.4) + 0.012, grime * 0.7);
        roughnessFactor = min(1.0, roughnessFactor + grime * 0.3);` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 bakeTexel = texture2D(aoMap, vAoMapUv).rgb;
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.2) * bakeTexel.g * bakeTexel.g * uSpill;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.4);`);
  };
  material.customProgramCacheKey = () => `baked-${worn}`;
}

function patchFoliage(material, name) {
  const wind = name === 'blade' || name.startsWith('flower') ? 0.16 : 0.018;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: shared.time, uSunView: shared.sunView, uSunTint: shared.sunTint });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vHeight;\nvarying float vSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 root = vec3(0.0);
        #ifdef USE_INSTANCING
          root = instanceMatrix[3].xyz;
        #endif
        vHeight = position.y;
        vSeed = fract(sin(dot(floor(root.xz), vec2(12.99, 78.23))) * 43758.5);
        float gust = sin(uTime * 1.4 + root.x * 0.05 + root.z * 0.04) + 0.5 * sin(uTime * 3.1 + root.x * 0.3 + position.y);
        transformed.xz += gust * ${wind.toFixed(3)} * max(0.0, position.y) * vec2(0.8, 0.5);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunView;\nuniform vec3 uSunTint;\nvarying float vHeight;\nvarying float vSeed;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Dissolve foliage that would otherwise block the lens.
        float lens = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (length(vViewPosition) < mix(7.0, 24.0, lens) && ${name === 'blade' || name.startsWith('flower') ? 'false' : 'true'}) discard;
        ${name.startsWith('flower') ? '' : `vec3 season = diffuse.r > diffuse.g * 1.03 ? mix(vec3(0.84, 0.88, 0.92), vec3(1.14, 1.08, 1.0), vSeed) : mix(vec3(0.84, 0.94, 0.86), vec3(1.2, 1.06, 0.8), vSeed);
        diffuseColor.rgb *= season;`}
        ${name === 'blade' ? 'diffuseColor.rgb *= mix(0.5, 1.25, clamp(vHeight, 0.0, 1.0));' : ''}`)
      // Normals were bent outwards in Blender, so never flip them for back faces.
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <aomap_fragment>', `
        float through = pow(clamp(dot(normalize(vViewPosition), -uSunView), 0.0, 1.0), 3.0) * 0.55 + 0.12 * clamp(0.5 - dot(normal, uSunView) * 0.5, 0.0, 1.0);
        reflectedLight.directDiffuse += diffuseColor.rgb * uSunTint * through * vec3(1.1, 1.0, 0.5);`);
  };
  material.customProgramCacheKey = () => `foliage-${name}`;
}

/** Terrain: world-space grass and triplanar cliff rock, blended and occluded by baked vertex data. */
export function groundMaterial(tint, rockTint) {
  const key = `ground:${tint}:${rockTint}`;
  if (library.has(key)) return library.get(key);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.96, envMapIntensity: 0.8 });
  const detailed = quality !== 'low';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uGrass: { value: textures.grass }, uRock: { value: textures.rock }, uRockN: { value: textures.rock_n },
      uGrassTint: { value: new THREE.Color(tint) }, uRockTint: { value: new THREE.Color(rockTint) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 mask;\nvarying vec3 vMask;\nvarying vec3 vWorldP;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vMask = mask.rgb;
        vWorldP = (modelMatrix * vec4(position, 1.0)).xyz;
        vWorldN = inverseTransformDirection(normalMatrix * normal, viewMatrix);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uGrass; uniform sampler2D uRock; uniform sampler2D uRockN; uniform vec3 uGrassTint; uniform vec3 uRockTint;
        varying vec3 vMask; varying vec3 vWorldP; varying vec3 vWorldN;
        vec3 triWeights;`)
      .replace('#include <map_fragment>', `
        triWeights = pow(abs(normalize(vWorldN)), vec3(5.0));
        triWeights /= triWeights.x + triWeights.y + triWeights.z;
        vec3 rp = vWorldP / 34.0;
        vec3 rockColor = texture2D(uRock, rp.zy).rgb * triWeights.x + texture2D(uRock, rp.xz).rgb * triWeights.y + texture2D(uRock, rp.xy).rgb * triWeights.z;
        ${detailed ? 'rockColor = mix(rockColor, texture2D(uRock, vWorldP.xy / 130.0 + vWorldP.z / 210.0).rgb, 0.35);' : ''}
        rockColor *= uRockTint * mix(0.8, 1.1, vMask.b);
        vec3 grassNear = texture2D(uGrass, vWorldP.xz / 13.0).rgb;
        vec3 grassFar = texture2D(uGrass, vWorldP.xz / 97.0 + 0.37).rgb;
        vec3 grassColor = mix(grassNear, grassFar, 0.5) * uGrassTint * mix(0.86, 1.12, vMask.b);
        float turf = smoothstep(0.35, 0.65, vMask.r + (rockColor.g - 0.35) * 0.5 * step(vMask.r, 0.98));
        diffuseColor.rgb *= mix(rockColor, grassColor, turf);`)
      .replace('#include <normal_fragment_maps>', detailed ? `
        vec3 nx = texture2D(uRockN, rp.zy).xyz * 2.0 - 1.0; vec3 ny = texture2D(uRockN, rp.xz).xyz * 2.0 - 1.0; vec3 nz = texture2D(uRockN, rp.xy).xyz * 2.0 - 1.0;
        vec3 bump = vec3(0.0, -nx.y, nx.x) * triWeights.x + vec3(ny.x, 0.0, -ny.y) * triWeights.y + vec3(nz.x, -nz.y, 0.0) * triWeights.z;
        normal = normalize(normal + (viewMatrix * vec4(bump * (1.0 - turf) * 1.1, 0.0)).xyz);` : '')
      .replace('#include <aomap_fragment>', `
        float ambientOcclusion = mix(vMask.g, 1.0, 0.1);
        reflectedLight.indirectDiffuse *= ambientOcclusion;
        reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.35);`);
  };
  material.customProgramCacheKey = () => `ground-${detailed}`;
  library.set(key, material);
  return material;
}

/** Look up a library material; `tint` (hex string) recolours it. */
export function getMaterial(name, tint = null, baked = false) {
  const key = `${name}:${tint || ''}:${baked}`;
  if (library.has(key)) return library.get(key);
  const entry = definitions[name] || definitions[name.split('_')[0]];
  if (!entry) throw new Error(`Unknown material ${name}`);
  const color = new THREE.Color(`#${tint || entry.color}`);
  const foliage = FOLIAGE.has(name);
  const Type = entry.coat && quality === 'high' ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const material = new Type({ color, roughness: entry.rough, metalness: entry.metal || 0 });
  material.name = name;
  if (Type === THREE.MeshPhysicalMaterial) { material.clearcoat = entry.coat; material.clearcoatRoughness = 0.14; }
  else if (entry.coat) material.roughness *= 0.85;
  if (entry.tex && entry.tex !== 'window') {
    material.map = textures[entry.tex];
    if (entry.normal && textures[`${entry.tex}_n`]) { material.normalMap = textures[`${entry.tex}_n`]; material.normalScale.set(entry.normal, -entry.normal); }
  }
  if (entry.emissive) {
    material.emissive.set(`#${entry.emissive}`);
    material.userData.glow = entry.glow;
    if (entry.tex === 'window') material.emissiveMap = textures.window;
    glowing.push(material);
  }
  if (entry.glass) Object.assign(material, { transparent: true, opacity: entry.glass, depthWrite: false, envMapIntensity: 1.6 });
  if (!entry.glass) material.side = THREE.DoubleSide;
  if (foliage) {
    if (name === 'leaves' || name === 'needles') { material.map = textures[name]; material.alphaTest = 0.42; }
    material.envMapIntensity = 0.75;
    patchFoliage(material, name);
  } else if (baked) patchBaked(material);
  library.set(key, material);
  return material;
}

const glowing = [];
/** Windows and lamps are gently lit by day and take over after dusk. */
export function updateGlow(night) {
  glowing.forEach((material) => {
    const lamp = material.userData.glow;
    material.emissiveIntensity = material.name === 'window' ? 0.42 + night * 2.1 : lamp * (0.45 + night * 1.6);
  });
  shared.night.value = night;
  shared.spill.value = 0.1 + night * 2.4;
}

function partMaterial(part, tints) {
  if (part.material === 'ground') return tints.ground;
  return getMaterial(part.material, tints?.[part.material] || null, part.baked);
}

function castsShadow(name) { return quality !== 'low' && name !== 'glassroof' && name !== 'window' && !name.startsWith('flower') && name !== 'blade'; }

/** One movable copy of an asset. */
export function spawn(name, tints = {}, options = {}) {
  const parts = assets.get(name);
  if (!parts) throw new Error(`Missing asset ${name}`);
  const group = new THREE.Group();
  group.name = name;
  parts.forEach((part) => {
    const mesh = new THREE.Mesh(part.geometry, partMaterial(part, tints));
    mesh.applyMatrix4(part.matrix);
    mesh.castShadow = options.shadow !== false && castsShadow(part.material);
    mesh.receiveShadow = true;
    if (part.material === 'glassroof') mesh.renderOrder = 3;
    group.add(mesh);
  });
  return group;
}

const reaches = new Map();
/** Widest horizontal reach of an asset from its origin: how far a crown spreads beyond its trunk. */
export function assetReach(name) {
  if (!reaches.has(name)) {
    const point = new THREE.Vector3();
    let reach = 0;
    assets.get(name).forEach(({ geometry, matrix }) => {
      const { position } = geometry.attributes;
      for (let index = 0; index < position.count; index += 1) { point.fromBufferAttribute(position, index).applyMatrix4(matrix); reach = Math.max(reach, Math.hypot(point.x, point.z)); }
    });
    reaches.set(name, reach);
  }
  return reaches.get(name);
}

const composed = new THREE.Matrix4();
/** Instanced copies sharing one set of draw calls; frustum-culled as a cluster. */
export function spawnInstances(name, matrices, tints = {}, options = {}) {
  const group = new THREE.Group();
  group.name = `${name} x${matrices.length}`;
  if (!matrices.length) return group;
  assets.get(name).forEach((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, partMaterial(part, tints), matrices.length);
    matrices.forEach((matrix, index) => mesh.setMatrixAt(index, composed.multiplyMatrices(matrix, part.matrix)));
    mesh.castShadow = options.shadow !== false && castsShadow(part.material);
    mesh.receiveShadow = true;
    if (part.material === 'glassroof') mesh.renderOrder = 3;
    mesh.computeBoundingSphere();
    group.add(mesh);
  });
  return group;
}

/** Collects placements and flushes them into instanced batches per parent, asset and tint. */
export class Batcher {
  constructor() { this.groups = new Map(); }

  add(parent, name, matrix, tints = {}, options = {}) {
    const key = `${parent.uuid}|${name}|${JSON.stringify(tints)}`;
    if (!this.groups.has(key)) this.groups.set(key, { parent, name, tints, options, matrices: [] });
    this.groups.get(key).matrices.push(matrix.clone());
  }

  flush() {
    // Batches that share an area and a distant stand-in become one LOD with a single far draw.
    const families = new Map();
    this.groups.forEach((entry) => {
      const { parent, name, tints, options, matrices } = entry;
      if (!options.far && !options.range) { parent.add(spawnInstances(name, matrices, tints, options)); return; }
      const key = `${parent.uuid}|${options.far || ''}|${options.range}`;
      if (!families.has(key)) families.set(key, []);
      families.get(key).push(entry);
    });
    families.forEach((entries) => {
      const { parent, options, tints } = entries[0];
      const lod = new THREE.LOD();
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      const everything = entries.flatMap((entry) => entry.matrices);
      everything.forEach((matrix) => box.expandByPoint(point.setFromMatrixPosition(matrix)));
      box.getCenter(lod.position);
      const reach = box.getSize(point).length() / 2;
      const wrap = (objects) => { const holder = new THREE.Group(); holder.position.copy(lod.position).negate(); if (objects.length) holder.add(...objects); return holder; };
      lod.addLevel(wrap(entries.map((entry) => spawnInstances(entry.name, entry.matrices, entry.tints, entry.options))), 0);
      if (options.far) lod.addLevel(wrap([spawnInstances(options.far, everything, tints, { shadow: false })]), reach + options.range);
      lod.addLevel(new THREE.Group(), reach + (options.far ? options.cull || 3000 : options.range));
      parent.add(lod);
    });
    this.groups.clear();
  }
}
