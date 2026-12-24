import * as THREE from 'three';
import { getTexture } from './assets.js';
import world from './world.json';

// Sky dome, image-based lighting and clouds. Cloud sprites are Cycles volume renders lit from six
// directions; the shader recombines them for the current sun so they relight through the whole day.

export const NOISE = `
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }`;

export function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      topColor: { value: new THREE.Color() }, horizonColor: { value: new THREE.Color() }, bottomColor: { value: new THREE.Color() }, sunColor: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) }, moonDirection: { value: new THREE.Vector3(0, 1, 0) }, night: { value: 0 }, time: { value: 0 }, overcast: { value: 0 }, disc: { value: 1 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position, 0.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 topColor, horizonColor, bottomColor, sunColor, sunDirection, moonDirection; uniform float night, time, overcast, disc; varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 color = mix(horizonColor, topColor, 1.0 - exp(-up * 3.4));
        color = mix(color, bottomColor, smoothstep(0.02, -0.28, d.y));
        float s = max(dot(d, sunDirection), 0.0);
        float low = 1.0 - smoothstep(0.0, 0.5, sunDirection.y);
        // Warm scattering hugs the horizon on the sunward side.
        color = mix(color, sunColor, (0.55 * pow(s, 5.0) + 0.25 * pow(s, 1.6)) * low * exp(-abs(d.y) * 3.0) * (1.0 - night));
        color += sunColor * (0.35 * pow(s, 24.0) + 0.9 * pow(s, 420.0)) * (1.0 - night) * (1.0 - overcast);
        color += sunColor * disc * 22.0 * smoothstep(0.99955, 0.99975, s) * (1.0 - overcast) * smoothstep(-0.12, -0.02, d.y);
        float m = max(dot(d, moonDirection), 0.0);
        color += vec3(0.75, 0.85, 1.0) * night * (disc * 1.6 * smoothstep(0.99965, 0.9998, m) + 0.05 * pow(m, 60.0));
        // High cirrus, painted thin and swept by the wind.
        if (d.y > 0.02) {
          vec2 p = d.xz / (d.y + 0.16);
          vec2 q = vec2(p.x * 0.55 + p.y * 0.2, p.y * 1.7) + time * 0.0025;
          float c = fbm(q * 1.5 + 2.2 * fbm(q * 0.7)) ;
          c = smoothstep(0.5, 0.92, c) * smoothstep(0.02, 0.22, d.y) * 0.62;
          vec3 cirrus = mix(horizonColor * 1.15, sunColor, 0.35 + 0.4 * pow(s, 3.0)) * mix(1.0, 0.28, night);
          color = mix(color, cirrus, c * (1.0 - overcast * 0.6));
        }
        color = mix(color, vec3(dot(color, vec3(0.3, 0.5, 0.2))) * 0.72, overcast * 0.75);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Re-captures the sky into a prefiltered environment map whenever the light has moved enough. */
export class SkyEnvironment {
  constructor(renderer, skyMaterial) {
    this.generator = new THREE.PMREMGenerator(renderer);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), skyMaterial));
    this.uniforms = skyMaterial.uniforms;
    this.key = -9;
    this.target = null;
  }

  update(scene, key, tolerance) {
    if (Math.abs(key - this.key) < tolerance) return;
    this.key = key;
    this.uniforms.disc.value = 0;
    const next = this.generator.fromScene(this.scene, 0.02, 0.1, 50, { size: 128 });
    this.uniforms.disc.value = 1;
    scene.environment = next.texture;
    this.target?.dispose();
    this.target = next;
  }
}

export const cloudUniforms = {
  uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
  uTime: { value: 0 }, uHazeDensity: { value: 0.00016 }, uFlash: { value: 0 },
};
const SPAN = 5000;
const LANDS = world.lands.map((land) => new THREE.Vector3(land.centre[0], land.centre[1], land.radius));

function cloudMaterial(steam) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { ...cloudUniforms, uA: { value: getTexture('cloud_a') }, uB: { value: getTexture('cloud_b') }, uLands: { value: LANDS } },
    vertexShader: `
      uniform vec3 uLands[${LANDS.length}];
      attribute vec3 aPosition; attribute vec4 aShape; attribute float aAlpha; // shape: width, height, variant, mirror
      uniform float uTime; varying vec2 vUv; varying vec3 vRight, vUp, vFacing; varying float vFade, vMirror, vDistance, vAlt;
      void main() {
        vec3 centre = aPosition;
        ${steam ? '' : `centre.x += uTime * 1.6;
        // The cloudscape tiles endlessly around the viewer.
        centre.xz = cameraPosition.xz + mod(centre.xz - cameraPosition.xz + ${SPAN}.0, ${SPAN * 2}.0) - ${SPAN}.0;`}
        vec3 toCamera = cameraPosition - centre;
        vDistance = length(toCamera);
        vFacing = toCamera / vDistance;
        vRight = normalize(cross(vec3(0.0, 1.0, 0.0), vFacing) + vec3(1e-4, 0.0, 0.0));
        vUp = cross(vFacing, vRight);
        vec3 world = centre + vRight * position.x * aShape.x + vUp * position.y * aShape.y;
        float column = mod(aShape.z, 2.0), row = floor(aShape.z / 2.0);
        vMirror = aShape.w;
        vec2 local = vec2(position.x * aShape.w + 0.5, 0.5 - position.y);
        vUv = (vec2(column, row) + clamp(local, 0.004, 0.996)) / vec2(2.0, 4.0);
        vAlt = position.y;
        vFade = aAlpha${steam ? '' : ` * smoothstep(aShape.x * 0.25, aShape.x * 0.8, vDistance) * (1.0 - smoothstep(${(SPAN * 0.78).toFixed(1)}, ${(SPAN * 0.98).toFixed(1)}, max(abs(centre.x - cameraPosition.x), abs(centre.z - cameraPosition.z))))`};
        ${steam ? '' : `for (int i = 0; i < ${LANDS.length}; i++) vFade *= max(smoothstep(0.86, 1.12, (distance(centre.xz, uLands[i].xy) - aShape.x * 0.3) / uLands[i].z), step(1250.0, centre.y));`}
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uA, uB; uniform vec3 uSun, uSunColor, uSky, uGround, uHaze; uniform float uHazeDensity, uFlash;
      varying vec2 vUv; varying vec3 vRight, vUp, vFacing; varying float vFade, vMirror, vDistance, vAlt;
      void main() {
        vec4 a = texture2D(uA, vUv);
        float alpha = a.a * vFade;
        if (alpha < 0.004) discard;
        vec3 b = texture2D(uB, vUv).rgb; // a: right left top, b: bottom behind front
        vec3 l = vec3(dot(uSun, vRight) * vMirror, dot(uSun, vUp), dot(uSun, vFacing));
        vec3 w = l * l;
        float lit = w.x * (l.x > 0.0 ? a.r : a.g) + w.y * (l.y > 0.0 ? a.b : b.r) + w.z * (l.z > 0.0 ? b.b : b.g * 1.7);
        float wrap = (a.r + a.g + a.b + b.r + b.b) * 0.2;
        vec3 color = uSunColor * (lit * 1.55 + wrap * 0.12) + uSky * (a.b * 0.75 + wrap * 0.55) + uGround * (b.r * 0.6 + wrap * 0.35);
        color += vec3(0.7, 0.8, 1.0) * uFlash * wrap * 2.0;
        color = mix(color, uHaze, ${steam ? '0.0' : '(1.0 - exp(-vDistance * uHazeDensity)) * 0.82'});
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

class Sprites {
  constructor(count, material) {
    this.count = count;
    const geometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position);
    this.position = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPosition', this.position);
    geometry.setAttribute('aShape', this.shape);
    geometry.setAttribute('aAlpha', this.alpha);
    geometry.instanceCount = count;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  write(slot, sprite) {
    this.position.setXYZ(slot, sprite.x, sprite.y, sprite.z);
    this.shape.setXYZW(slot, sprite.width, sprite.height, sprite.variant, sprite.mirror);
    this.alpha.setX(slot, sprite.alpha);
  }

  commit() { this.position.needsUpdate = true; this.shape.needsUpdate = true; this.alpha.needsUpdate = true; }
}

/** Cloud sea, mid-level banks and hero cumulus, depth-sorted a few times per second. */
export class CloudField {
  constructor(count, range, trackDistance) {
    this.sprites = [];
    const add = (x, y, z, width, variant, alpha = 1) => this.sprites.push({ x, y, z, width, height: width * 0.5 * range(0.86, 1.12), variant, mirror: range(0, 1) > 0.5 ? 1 : -1, alpha, order: 0 });
    const sea = Math.floor(count * 0.62);
    for (let index = 0; index < sea; index += 1) {
      const cumulus = range(0, 1) > 0.55;
      add(range(-SPAN, SPAN), range(26, 118) + (cumulus ? 26 : 0), range(-SPAN, SPAN), range(520, 980) * (cumulus ? 0.85 : 1.1), cumulus ? Math.floor(range(0, 6)) : 6 + Math.floor(range(0, 2)));
    }
    let guard = 0;
    while (this.sprites.length < count && guard < count * 20) {
      guard += 1;
      const hero = this.sprites.length % 5 === 0;
      const radius = hero ? range(1900, 4800) : range(500, 4800);
      const angle = range(0, Math.PI * 2);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = hero ? range(300, 520) : range(190, 860);
      const width = hero ? range(900, 1500) : range(170, 420);
      if (!hero && trackDistance(x, y, z, 120, 260) < width * 0.62) continue;
      add(x, y, z, width, Math.floor(range(0, hero ? 6 : 8)), hero ? 1 : 0.92);
    }
    this.view = new Sprites(this.sprites.length, cloudMaterial(false));
    this.view.mesh.renderOrder = 4;
    this.mesh = this.view.mesh;
    this.timer = 0;
  }

  update(delta, elapsed, camera) {
    cloudUniforms.uTime.value = elapsed;
    // Cloud cards face the lens, so the map view from far above shows only the cloud floor.
    this.mesh.visible = camera.position.y < 2600;
    this.timer -= delta;
    if (this.timer > 0) return;
    this.timer = 0.3;
    const wrap = (value) => ((((value + SPAN) % (SPAN * 2)) + SPAN * 2) % (SPAN * 2)) - SPAN;
    this.sprites.forEach((sprite) => {
      sprite.order = wrap(sprite.x + elapsed * 1.6 - camera.position.x) ** 2 + (sprite.y - camera.position.y) ** 2 + wrap(sprite.z - camera.position.z) ** 2;
    });
    this.sprites.sort((a, b) => b.order - a.order);
    this.sprites.forEach((sprite, slot) => this.view.write(slot, sprite));
    this.view.commit();
  }
}

/** Chimney steam built from the same volume sprites. */
export class Steam {
  constructor(count) {
    this.view = new Sprites(count, cloudMaterial(true));
    this.mesh = this.view.mesh;
    this.mesh.renderOrder = 5;
    this.puffs = Array.from({ length: count }, () => ({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 1, size: 1, width: 0, height: 0, variant: 0, mirror: 1, alpha: 0 }));
    this.next = 0;
  }

  emit(origin, velocity, size) {
    const puff = this.puffs[this.next];
    this.next = (this.next + 1) % this.puffs.length;
    Object.assign(puff, { x: origin.x, y: origin.y, z: origin.z, vx: velocity.x + (Math.random() - 0.5) * 1.4, vy: velocity.y + Math.random() * 1.6, vz: velocity.z + (Math.random() - 0.5) * 1.4, age: 0, life: 2.6 + Math.random() * 1.6, size, variant: Math.floor(Math.random() * 6), mirror: Math.random() > 0.5 ? 1 : -1 });
  }

  /** Puffs within `clear` metres fade out, so none billow through a cab. */
  update(delta, camera, clear = 0) {
    this.puffs.forEach((puff) => {
      puff.age += delta;
      const t = Math.min(1, puff.age / puff.life);
      const drag = Math.exp(-delta * 1.1);
      puff.vx *= drag; puff.vz *= drag; puff.vy = puff.vy * Math.exp(-delta * 0.5);
      puff.x += puff.vx * delta; puff.y += puff.vy * delta; puff.z += puff.vz * delta;
      puff.width = puff.size * (1.6 + 9 * Math.sqrt(t)); puff.height = puff.width * 0.78;
      puff.alpha = t >= 1 ? 0 : Math.min(1, puff.age * 7) * (1 - t) ** 1.4 * 0.8;
      puff.order = (puff.x - camera.position.x) ** 2 + (puff.y - camera.position.y) ** 2 + (puff.z - camera.position.z) ** 2;
      if (clear) puff.alpha *= Math.min(1, Math.max(0, (Math.sqrt(puff.order) - puff.width * 0.5 - clear * 0.4) / clear));
    });
    [...this.puffs].sort((a, b) => b.order - a.order).forEach((puff, slot) => this.view.write(slot, puff));
    this.view.commit();
  }
}

/** The solid-looking floor of the cloud sea beneath the sprites. */
export function createCloudFloor() {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { ...cloudUniforms },
    vertexShader: 'varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      uniform vec3 uSun, uSunColor, uSky, uGround, uHaze; uniform float uTime, uHazeDensity; varying vec3 vWorld;
      ${NOISE}
      float height(vec2 p){ return fbm(p) + 0.35 * fbm(p * 2.7 + 9.0); }
      void main() {
        vec2 p = (vWorld.xz - vec2(uTime * 1.6, 0.0)) / 420.0;
        float h = height(p), e = 0.09;
        vec3 n = normalize(vec3(h - height(p + vec2(e, 0.0)), 0.42 * e * 6.0, h - height(p + vec2(0.0, e))));
        float light = clamp(dot(n, normalize(uSun + vec3(0.0, 0.25, 0.0))) * 0.6 + 0.4, 0.0, 1.0);
        vec3 color = uSunColor * light * 0.85 * mix(0.6, 1.0, h) + uSky * (0.45 + 0.4 * h) + uGround * 0.2;
        float distance = length(vWorld - cameraPosition);
        color = mix(color, uHaze, 1.0 - exp(-distance * uHazeDensity * 1.5));
        gl_FragColor = vec4(color, smoothstep(0.32, 0.75, h) * 0.55 + 0.45);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(26000, 64), material);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 22;
  floor.renderOrder = 3;
  return floor;
}

export function updateCloudLight({ direction, light, sky, ground, haze, hazeDensity, flash }) {
  cloudUniforms.uSun.value.copy(direction);
  cloudUniforms.uSunColor.value.copy(light);
  cloudUniforms.uSky.value.copy(sky);
  cloudUniforms.uGround.value.copy(ground);
  cloudUniforms.uHaze.value.copy(haze);
  cloudUniforms.uHazeDensity.value = hazeDensity;
  cloudUniforms.uFlash.value = flash;
}

/** Falling water that leaves the lip of an island and breaks into mist. */
export function createWaterfall(reach, drop, width) {
  const steps = 26;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const lip = 0.24;
    const x = t < lip ? (t / lip - 1) * reach : ((t - lip) / (1 - lip)) ** 0.55 * width * 0.55;
    const y = t < lip ? 0.62 : 0.62 - ((t - lip) / (1 - lip)) ** 1.6 * drop;
    const half = width * (t < lip ? 0.34 + 0.1 * (t / lip) : 0.44 + 0.25 * t);
    for (let side = 0; side <= 6; side += 1) {
      const s = side / 6 - 0.5;
      positions.push(x + (t > lip ? Math.cos(s * 3) * width * 0.08 : 0), y, s * 2 * half);
      uvs.push(side / 6, t);
      if (step < steps && side < 6) { const a = step * 7 + side; indices.push(a, a + 1, a + 7, a + 1, a + 8, a + 7); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  waterMaterial ||= new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...cloudUniforms },
    vertexShader: 'varying vec2 vUv; varying float vD; void main(){ vUv = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vD = -m.z; gl_Position = projectionMatrix * m; }',
    fragmentShader: `
      uniform vec3 uSunColor, uSky, uHaze; uniform float uTime, uHazeDensity; varying vec2 vUv; varying float vD;
      ${NOISE}
      void main() {
        float fall = smoothstep(0.2, 0.3, vUv.y);
        float speed = mix(0.35, 1.5, fall);
        float streak = fbm(vec2(vUv.x * 13.0, vUv.y * 9.0 - uTime * speed)) * 0.65 + noise(vec2(vUv.x * 34.0, vUv.y * 22.0 - uTime * speed * 2.2)) * 0.4;
        float foam = smoothstep(0.38, 0.85, streak + fall * 0.22);
        vec3 deep = vec3(0.10, 0.36, 0.42) * (uSky * 0.9 + uSunColor * 0.35);
        vec3 white = uSunColor * 0.55 + uSky * 0.85;
        vec3 color = mix(deep, white, foam);
        float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float alpha = edge * mix(0.88, 0.5 + 0.5 * foam, fall) * (1.0 - smoothstep(0.55, 1.0, vUv.y + (streak - 0.5) * 0.25)) * smoothstep(0.0, 0.05, vUv.y);
        gl_FragColor = vec4(mix(color, uHaze, 1.0 - exp(-vD * uHazeDensity)), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, waterMaterial);
  mesh.renderOrder = 3;
  return mesh;
}
let waterMaterial;
