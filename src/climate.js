import * as THREE from 'three';
import { landAt, lands } from './terrain.js';

// Each landmass carries its own weather. "Local climate" blends between them by position; picking a
// weather in the settings overrides it everywhere.

const WEATHER = {
  clear: { overcast: 0, density: 0.00016, rain: 0, snow: 0, storm: 0, tint: null, warmth: 0, mist: 0.25, leaf: 0 },
  mist: { overcast: 0.35, density: 0.0009, rain: 0, snow: 0, storm: 0, tint: null, warmth: 0, mist: 1, leaf: 0 },
  rain: { overcast: 0.8, density: 0.0005, rain: 0.75, snow: 0, storm: 0, tint: null, warmth: 0, mist: 0.6, leaf: 0 },
  storm: { overcast: 1, density: 0.0008, rain: 1, snow: 0, storm: 1, tint: null, warmth: 0, mist: 0.6, leaf: 0 },
  snow: { overcast: 0.55, density: 0.0006, rain: 0, snow: 1, storm: 0, tint: null, warmth: 0, mist: 0.55, leaf: 0 },
};
const LOCAL = {
  beach: { overcast: 0, density: 0.00013, rain: 0, snow: 0, storm: 0, tint: 0x9fe3f2, warmth: 0.35, mist: 0.3, leaf: 0 },
  frost: { overcast: 0.3, density: 0.00034, rain: 0, snow: 0.8, storm: 0, tint: 0xd6e6fa, warmth: -0.5, mist: 0.62, leaf: 0 },
  pine: { overcast: 0.12, density: 0.00036, rain: 0, snow: 0, storm: 0, tint: 0xc9dcd2, warmth: 0, mist: 0.8, leaf: 0.75 },
  desert: { overcast: 0, density: 0.00032, rain: 0, snow: 0, storm: 0, tint: 0xf4b27c, warmth: 1, mist: 0.42, leaf: 0 },
  storm: { overcast: 0.88, density: 0.0005, rain: 0.8, snow: 0, storm: 0.7, tint: 0x8fa0ae, warmth: -0.4, mist: 0.6, leaf: 0 },
};
const NUMBERS = ['overcast', 'density', 'rain', 'snow', 'storm', 'warmth', 'mist', 'leaf'];

// Stands of trees in blossom or autumn colour, which shed petals and leaves on the wind.
const AUTUMN = ['d8542a', 'eda83a'];
const BLOSSOM = ['f9c9d4', 'fff0f2'];
const groves = [];
export function addGrove(x, z, radius, kind) { groves.push({ x, z, radius, kind }); }
export const leafColors = AUTUMN.map((hex) => new THREE.Color(`#${hex}`));

export const climate = { mode: 'auto', overcast: 0, density: 0.00016, rain: 0, snow: 0, storm: 0, warmth: 0, mist: 0.25, leaf: 0, tint: new THREE.Color(0xffffff), tintAmount: 0 };
const tint = new THREE.Color();

export function updateClimate(position, delta, instant = false) {
  const target = { ...(WEATHER[climate.mode] || WEATHER.clear), tintAmount: 0 };
  if (climate.mode === 'auto') {
    lands.forEach((land) => {
      const local = LOCAL[land.biome];
      const gap = Math.hypot(position.x - land.x, position.z - land.z) / land.radius;
      const weight = Math.max(0, Math.min(1, (1.3 - gap) / 0.5));
      if (weight <= 0) return;
      const eased = weight * weight * (3 - 2 * weight);
      NUMBERS.forEach((key) => { target[key] += (local[key] - target[key]) * eased; });
      target.tint = local.tint;
      target.tintAmount = eased * 0.5;
    });
  }
  let grove = null;
  groves.forEach((item) => {
    const weight = Math.max(0, Math.min(1, (item.radius + 60 - Math.hypot(position.x - item.x, position.z - item.z)) / 60));
    if (weight > (grove?.weight || 0)) grove = { weight, kind: item.kind };
  });
  if (grove) target.leaf = Math.max(target.leaf, grove.weight);
  if (target.snow > 0.2 || target.rain > 0.5) target.leaf = 0;
  if (target.leaf > 0.05) (grove?.kind === 'blossom' ? BLOSSOM : AUTUMN).forEach((hex, index) => leafColors[index].lerp(tint.set(`#${hex}`), instant ? 1 : 1 - Math.exp(-delta * 1.5)));
  const ease = instant ? 1 : 1 - Math.exp(-delta * 0.9);
  NUMBERS.forEach((key) => { climate[key] += (target[key] - climate[key]) * ease; });
  climate.tintAmount += (target.tintAmount - climate.tintAmount) * ease;
  if (target.tint) climate.tint.lerp(tint.set(target.tint), instant ? 1 : ease);
}

export function climateName(position) { return landAt(position.x, position.z, 1.05)?.name || null; }

/** Rain streaks and drifting snow that wrap around the camera entirely on the GPU. */
export class Precipitation {
  constructor(count, scene) {
    this.uniforms = { uTime: { value: 0 }, uAmount: { value: 0 }, uColor: { value: new THREE.Color(1, 1, 1) }, uWind: { value: new THREE.Vector3() }, uScale: { value: 1 }, uClear: { value: 0 }, uLeaf: { value: 0 }, uLeafA: { value: leafColors[0] }, uLeafB: { value: leafColors[1] } };
    const seeds = new Float32Array(count * 2 * 4);
    const ends = new Float32Array(count * 2);
    for (let index = 0; index < count; index += 1) {
      const seed = [Math.random(), Math.random(), Math.random(), Math.random()];
      seeds.set(seed, index * 8);
      seeds.set(seed, index * 8 + 4);
      ends[index * 2 + 1] = 1;
    }
    const head = `attribute vec4 seed; attribute float end; uniform float uTime, uAmount, uScale, uClear; uniform vec3 uWind; varying float vFade;
      vec3 wrap(vec3 p, float size) { return cameraPosition + mod(p - cameraPosition + size, size * 2.0) - size; }`;
    const fragment = (body) => `uniform vec3 uColor, uLeafA, uLeafB; varying float vFade; void main() { ${body} \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`;
    const make = (Kind, vertexShader, fragmentShader, step) => {
      const geometry = new THREE.BufferGeometry();
      const pick = (source, width) => (step === 1 ? source : source.filter((_, index) => Math.floor(index / width) % 2 === 0));
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((count * 2 * 3) / step), 3));
      geometry.setAttribute('seed', new THREE.BufferAttribute(pick(seeds, 4), 4));
      geometry.setAttribute('end', new THREE.BufferAttribute(pick(ends, 1), 1));
      const object = new Kind(geometry, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: this.uniforms, vertexShader, fragmentShader }));
      object.frustumCulled = false;
      object.visible = false;
      object.renderOrder = 8;
      scene.add(object);
      return object;
    };
    this.rain = make(THREE.LineSegments, `${head} void main() {
      vec3 velocity = vec3(uWind.x, -58.0 - seed.w * 14.0, uWind.z);
      vec3 p = wrap(seed.xyz * 140.0 + velocity * uTime, 70.0) + velocity * end * 0.034;
      vFade = step(seed.w, uAmount) * (0.12 + 0.3 * end) * smoothstep(70.0, 20.0, distance(p, cameraPosition)) * step(uClear, distance(p, cameraPosition));
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`, fragment('gl_FragColor = vec4(uColor, vFade);'), 1);
    this.snow = make(THREE.Points, `${head} void main() {
      vec3 drift = vec3(sin(uTime * 0.7 + seed.w * 40.0) * 2.4 + uWind.x * uTime * 0.35, -(3.4 + seed.w * 2.6) * uTime, cos(uTime * 0.6 + seed.x * 50.0) * 2.4 + uWind.z * uTime * 0.35);
      vec3 p = wrap(seed.xyz * 110.0 + drift, 55.0);
      vec4 view = viewMatrix * vec4(p, 1.0);
      float away = -view.z;
      vFade = step(fract(seed.w * 7.31), uAmount) * smoothstep(55.0, 30.0, away) * smoothstep(1.0, 5.0, away) * step(uClear, distance(p, cameraPosition));
      gl_PointSize = uScale * (0.12 + 0.14 * seed.w) / max(away, 0.5);
      gl_Position = projectionMatrix * view; }`, fragment('float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uColor, vFade * smoothstep(0.5, 0.15, d) * 0.9);'), 2);
    // Petals and leaves tumble as they fall: each point is a spinning ellipse seen at a changing tilt.
    this.leaves = make(THREE.Points, `${head} uniform float uLeaf; varying vec3 vTurn; void main() {
      float sway = uTime * (0.8 + seed.w) + seed.x * 40.0;
      vec3 drift = vec3(sin(sway) * 2.2 + (uWind.x * 0.5 + 1.5) * uTime, -(1.3 + seed.w * 1.3) * uTime, cos(sway * 0.83) * 2.2 + (uWind.z * 0.5 + 0.8) * uTime);
      vec3 p = wrap(seed.xyz * 84.0 + drift, 42.0);
      vec4 view = viewMatrix * vec4(p, 1.0);
      float away = -view.z;
      vFade = step(fract(seed.w * 5.17), uLeaf * 0.6) * smoothstep(42.0, 26.0, away) * smoothstep(0.8, 3.0, away) * step(uClear, distance(p, cameraPosition));
      vTurn = vec3(sway * 1.7, 0.25 + 0.75 * abs(sin(sway * 2.1)), fract(seed.y * 9.7));
      gl_PointSize = uScale * (0.16 + 0.12 * seed.w) / max(away, 0.5);
      gl_Position = projectionMatrix * view; }`, `varying vec3 vTurn; ${fragment(`vec2 q = gl_PointCoord - 0.5; float c = cos(vTurn.x), s = sin(vTurn.x); q = mat2(c, -s, s, c) * q;
      float d = length(q / vec2(0.48, 0.3 * vTurn.y)); if (d > 1.0 || vFade < 0.02) discard; gl_FragColor = vec4(mix(uLeafA, uLeafB, vTurn.z) * uColor * (0.75 + 0.35 * vTurn.y), vFade);`)}`, 2);
  }

  /** `clear` keeps an indoor camera's surroundings dry, in metres. */
  update(elapsed, light, sheltered, pixelHeight, fov, clear = 0) {
    this.uniforms.uClear.value = clear;
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uColor.value.copy(light);
    this.uniforms.uWind.value.set(climate.storm * 20 + 4, 0, climate.storm * 7 + 2);
    this.uniforms.uScale.value = pixelHeight / (2 * Math.tan((fov * Math.PI) / 360));
    this.uniforms.uAmount.value = climate.rain > climate.snow ? climate.rain : climate.snow;
    this.uniforms.uLeaf.value = climate.leaf;
    this.leaves.visible = !sheltered && climate.leaf > 0.03;
    this.rain.visible = !sheltered && climate.rain > 0.03 && climate.rain >= climate.snow;
    this.snow.visible = !sheltered && climate.snow > 0.03 && climate.snow > climate.rain;
  }
}
