import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getMaterial, shared } from './assets.js';

// Driver's-eye interiors. Each engine type has its own cab (tools/blender/cabs.py), fetched the first time it is
// needed. Cycles baked three light layers into it: daylight through the openings, lamps, and the firebox.

const BASE = `${import.meta.env.BASE_URL}assets/cab/`;
const kinds = new Map();
let dials;
const light = { uDay: { value: 4.2 }, uLamp: { value: 0 }, uFire: { value: 0 }, uUnshadowed: { value: 0 } };
const SWEEP = Math.PI * 1.5;
const clamp01 = (value) => Math.min(1, Math.max(0, value));

async function loadTexture(name, colour) {
  const texture = await new THREE.TextureLoader().loadAsync(`${BASE}${name}.webp`);
  texture.flipY = false;
  if (colour) { texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; } else texture.channel = 1;
  return texture;
}

/** Fetch one engine type's cab; repeated calls share the same request, failed ones can be retried. */
export function loadCab(kind) {
  if (!kinds.has(kind)) {
    dials ||= loadTexture('dials', true);
    const request = Promise.all([
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${BASE}${kind}.glb`),
      fetch(`${BASE}${kind}.json`).then((response) => { if (!response.ok) throw new Error(`Cab ${kind}: ${response.status}`); return response.json(); }),
      loadTexture(`${kind}_cab`), loadTexture(`${kind}_front`), dials,
    ]).then(([gltf, info, cab, front, atlas]) => ({ nodes: new Map(gltf.scene.children.map((node) => [node.name, node])), info, bakes: { cab, front }, atlas }));
    request.catch(() => { kinds.delete(kind); dials = null; });
    kinds.set(kind, request);
  }
  return kinds.get(kind);
}

/** Relight a library material with the baked layers; parts that move use one flat value instead. */
function cabMaterial(name, tint, bake, atlas) {
  const source = getMaterial(name, tint);
  const material = source.clone();
  material.name = name;
  if (name === 'dial') { material.map = atlas; material.emissiveMap = atlas; }
  if (bake) { material.aoMap = bake; material.aoMapIntensity = 1; }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDay, uLamp, uFire, uUnshadowed;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 baked = ${bake ? 'texture2D(aoMap, vAoMapUv).rgb' : 'vec3(0.37, 0.26, 0.2)'};
        baked *= baked;
        ${bake ? '' : 'baked.gb *= 0.12 + 0.75 * pow(clamp(dot(normal, normalize(vViewPosition + vec3(0.0, 0.5, 0.0))), 0.0, 1.0), 2.0);'}
        totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.62, 0.28) * baked.g * uLamp + vec3(1.0, 0.33, 0.08) * baked.b * uFire);`)
      .replace('#include <aomap_fragment>', `
        float daylight = baked.r * uDay;
        reflectedLight.indirectDiffuse *= daylight;
        reflectedLight.indirectSpecular *= min(1.0, daylight * 0.8 + 0.03);
        reflectedLight.indirectSpecular += material.specularColor * (vec3(1.0, 0.62, 0.28) * baked.g * uLamp + vec3(1.0, 0.33, 0.08) * baked.b * uFire) * 0.5;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= min(1.0, daylight * 0.8 + 0.03);
        #endif
        float direct = mix(1.0, min(1.0, baked.r * 1.6), uUnshadowed);
        reflectedLight.directDiffuse *= direct;
        reflectedLight.directSpecular *= direct;`);
  };
  material.customProgramCacheKey = () => `cab-${Boolean(bake)}`;
  return material;
}

// The engine's own body stays in the scene only as a shadow caster, so sunlight falls through its real windows.
const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });

export class Cab {
  constructor(train, { nodes, info, bakes, atlas }) {
    this.train = train;
    this.info = info;
    this.root = new THREE.Group();
    this.root.name = 'cab';
    this.moving = [];
    this.values = new Map();
    this.lookAhead();
    const { paint, band } = train.livery;
    const tints = {
      ...train.livery,
      enamel: new THREE.Color(`#${paint}`).lerp(new THREE.Color(0x1c2826), 0.55).getHexString(),
      cabpaint: new THREE.Color(`#${band}`).lerp(new THREE.Color(0xf6ead0), 0.5).getHexString(),
    };
    const library = new Map();
    this.library = library;
    const material = (name, bake) => {
      const key = `${name}:${bake || ''}`;
      if (!library.has(key)) library.set(key, cabMaterial(name, tints[name] || null, bake && bakes[bake], atlas));
      return library.get(key);
    };
    const place = (name, parent, bake) => {
      const copy = nodes.get(name).clone(true);
      copy.traverse((child) => {
        if (!child.isMesh) return;
        child.material = material(child.material.name.split('.')[0], bake);
        child.receiveShadow = true;
        if (name === 'glass') child.renderOrder = 4;
      });
      parent.add(copy);
    };
    place('cab', this.root, 'cab');
    place('front', this.root, 'front');
    place('glass', this.root);
    info.parts.forEach((part) => {
      const mount = new THREE.Group();
      mount.applyMatrix4(new THREE.Matrix4().fromArray(part.matrix));
      const pivot = new THREE.Group();
      mount.add(pivot);
      place(part.node, pivot);
      this.root.add(mount);
      if (part.drive) this.moving.push({ ...part, mount, pivot });
    });
    this.addBoard();
    this.body = train.parts[0].root.children.filter((child) => child.isMesh).map((mesh) => ({ mesh, material: mesh.material }));
  }

  addBoard() {
    const canvas = document.createElement('canvas');
    canvas.width = 768; canvas.height = 384;
    this.board = { canvas, context: canvas.getContext('2d'), texture: new THREE.CanvasTexture(canvas), text: '' };
    this.board.texture.colorSpace = THREE.SRGBColorSpace;
    this.board.texture.anisotropy = 8;
    const { width, matrix } = this.info.board;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 2), new THREE.MeshBasicMaterial({ map: this.board.texture }));
    face.applyMatrix4(new THREE.Matrix4().fromArray(matrix));
    face.translateZ(-0.028);
    this.root.add(face);
    this.board.face = face;
  }

  paintBoard(lines) {
    const text = lines.join('|');
    if (text === this.board.text) return;
    this.board.text = text;
    const { context: c, texture } = this.board;
    c.fillStyle = '#12201f'; c.fillRect(0, 0, 768, 384);
    c.textBaseline = 'middle'; c.textAlign = 'left';
    const write = (value, x, y, size, colour, width = 700, family = 'Georgia, serif') => {
      c.fillStyle = colour; c.font = `600 ${size}px ${family}`;
      c.fillText(value, x, y, width);
    };
    write('NEXT STATION', 34, 48, 30, '#d8a85c', 400, 'Arial, sans-serif');
    write(lines[0], 34, 122, 72, '#fbeecb');
    c.fillStyle = '#d8a85c'; c.fillRect(34, 180, 700, 3);
    ['DISTANCE', 'ARRIVAL', 'GRADIENT'].forEach((title, index) => {
      write(title, 34 + index * 242, 222, 27, '#8fb7ad', 220, 'Arial, sans-serif');
      write(lines[index + 1], 34 + index * 242, 296, 62, '#ffd98a', 225);
    });
    texture.needsUpdate = true;
  }

  lookAhead({ yaw, pitch } = this.info) { this.yaw = this.targetYaw = yaw; this.pitch = this.targetPitch = pitch; }

  turn(yaw, pitch) {
    this.targetYaw += yaw;
    this.targetPitch = Math.min(1.35, Math.max(-1.35, this.targetPitch + pitch));
  }

  /** Swap the closed exterior for the interior, or back. */
  show(visible, shadows) {
    if (this.visible === visible && this.shadows === shadows) return;
    this.visible = visible;
    this.shadows = shadows;
    const engine = this.train.parts[0].root;
    if (visible) engine.add(this.root); else engine.remove(this.root);
    this.body.forEach(({ mesh, material }) => {
      mesh.material = visible ? shadowOnly : material;
      mesh.visible = !visible || (shadows && mesh.castShadow);
    });
    light.uUnshadowed.value = shadows ? 0 : 1;
  }

  ease(key, target, delta, rate = 6) {
    const value = this.values.has(key) ? this.values.get(key) + (target - this.values.get(key)) * (1 - Math.exp(-delta * rate)) : target;
    this.values.set(key, value);
    return value;
  }

  update(delta, { elapsed, hour, night, shelter, altitude, wet, horn, board, still }) {
    const { train } = this;
    const speed = train.speed / train.maxSpeed;
    const shake = still ? 0 : speed;
    const jitter = (seed) => Math.sin(elapsed * 23 + seed * 5) * Math.sin(elapsed * 17.3 + seed) * shake;
    const boiler = 12.7 - train.throttle * 0.7 + Math.sin(elapsed * 0.11) * 0.3;
    const readings = {
      speed: (train.speed * 3.6) / 160, boiler: boiler / 16, chest: (train.throttle * (boiler - 1)) / 16, heating: 0.55,
      pipe: (5 - train.brake * 3.4) / 10, cylinder: (train.brake * 4.2) / 6,
      amps: clamp01(train.throttle * (1.05 - speed * 0.6)) * 0.86, volts: 0.75 - train.throttle * 0.05, altitude: altitude / 600,
    };
    this.moving.forEach((part, index) => {
      const { pivot, span } = part;
      const travel = (value) => span[0] + (span[1] - span[0]) * clamp01(value);
      switch (part.drive) {
        case 'gauge': pivot.rotation.z = SWEEP / 2 - SWEEP * clamp01(this.ease(part.value, readings[part.value], delta, 4) + jitter(index) * 0.004); break;
        case 'hour': pivot.rotation.z = -(hour / 12) * Math.PI * 2; break;
        case 'minute': pivot.rotation.z = -(hour % 1) * Math.PI * 2; break;
        case 'throttle': pivot.rotation[part.axis] = travel(this.ease('throttle', train.throttle, delta, 12)); break;
        case 'brake': pivot.rotation[part.axis] = travel(this.ease('brake', train.brake, delta, 12)); break;
        case 'reverser': pivot.rotation.z = this.ease('reverser', train.direction * (4 - speed * 2.6) * 2.2, delta, 2); break;
        case 'cutoff': pivot.position.x = this.ease('cutoff', train.direction * (1 - speed * 0.7) * part.travel, delta, 2); break;
        case 'key': pivot.rotation.y = this.ease('key', train.direction > 0 ? 0 : Math.PI / 2, delta, 8); break;
        case 'horn': pivot.position.y = -this.ease('horn', horn ? 0.2 : 0, delta, 14); pivot.rotation.z = Math.sin(elapsed * 2.1) * 0.03 * (shake + 0.2); break;
        case 'lever_horn': pivot.rotation.x = this.ease('horn', horn ? 0.4 : 0, delta, 14); break;
        case 'water': pivot.scale.y = 0.42 + part.side * 0.01 + (Math.sin(elapsed * 2.7 + part.side) * 0.02 + jitter(index) * 0.02) * (shake + 0.1); break;
        case 'swing': pivot.rotation.set(Math.sin(elapsed * 2.3) * 0.05 * shake + (train.throttle - train.brake) * 0.04, 0, Math.sin(elapsed * 1.9 + 1) * 0.07 * shake); break;
        case 'wiper': pivot.rotation.z = this.ease(`wiper${index}`, wet ? Math.sin(elapsed * 4.2) * 0.72 : 1.2, delta, wet ? 30 : 4); break;
        default: break;
      }
    });
    this.paintBoard(board);
    const lamps = 0.12 + night * 2.6 + shelter * 2.2;
    light.uDay.value = this.info.style === 'steam' ? 2.6 : 4.2;
    light.uLamp.value = lamps;
    light.uFire.value = 1.1 + train.throttle * 0.9 + Math.sin(elapsed * 9) * 0.12 + Math.sin(elapsed * 14.7) * 0.1;
    this.board.face.material.color.setScalar(0.62 + 0.2 * (1 - night));
    this.library.forEach((material) => {
      const { glow } = material.userData;
      if (!glow) return;
      material.emissiveIntensity = material.name === 'ember' ? glow * (0.8 + train.throttle * 0.4) * (0.9 + Math.sin(elapsed * 11) * 0.1) : material.name === 'dial' ? glow * (0.05 + lamps * 1.1) : glow * (0.25 + lamps * 0.35);
    });
  }

  /** Place the camera at the driver's eye, turned by however far the player has looked round. */
  aim(camera, delta, elapsed, still, pose = this.info) {
    const engine = this.train.parts[0].root;
    const ease = 1 - Math.exp(-delta * 16);
    this.yaw += (this.targetYaw - this.yaw) * ease;
    this.pitch += (this.targetPitch - this.pitch) * ease;
    const sway = still ? 0 : (this.train.speed / this.train.maxSpeed) * 0.012;
    const eye = new THREE.Vector3().fromArray(pose.eye);
    eye.x += Math.sin(elapsed * 1.7) * sway;
    eye.y += (Math.sin(elapsed * 7.3) * 0.5 + Math.sin(elapsed * 11.9) * 0.3) * sway;
    engine.updateMatrixWorld();
    camera.position.copy(engine.localToWorld(eye));
    camera.quaternion.copy(engine.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')));
  }

  /** The control under the pointer, if any: throttle, brake, horn or reverser. */
  pick(ray) {
    let best = null;
    this.moving.forEach((part) => {
      const control = { throttle: 'throttle', brake: 'brake', horn: 'horn', lever_horn: 'horn', key: 'reverser', reverser: 'reverser' }[part.drive];
      if (!control) return;
      const hit = ray.ray.intersectBox(new THREE.Box3().setFromObject(part.pivot).expandByScalar(0.035), new THREE.Vector3());
      const distance = hit ? hit.distanceTo(ray.ray.origin) : Infinity;
      if (distance < (best?.distance ?? Infinity)) best = { control, distance };
    });
    return best?.control || null;
  }
}

/** Night level is shared with the rest of the world's lamps. */
export function cabNight() { return shared.night.value; }
