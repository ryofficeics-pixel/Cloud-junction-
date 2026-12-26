import * as THREE from 'three';
import { Steam } from './sky.js';
import { climate, leafColors } from './climate.js';

// What a passing train stirs up: powder snow, spray from wet rails, leaves and petals. Also its headlight beams.

const VERTEX = `
  attribute vec3 velocity; attribute vec4 born; attribute vec3 tone; // born: time, life, size, kind (0 spray, 1 leaf)
  uniform float uTime, uScale; varying float vFade, vKind, vTurn, vTilt; varying vec3 vTone;
  void main() {
    float age = uTime - born.x, t = clamp(age / born.y, 0.0, 1.0);
    vKind = born.w; vTone = tone;
    float slow = mix(1.0 - exp(-age * 1.1), 1.0 - exp(-age * 1.7), vKind);
    vec3 p = position + velocity * slow / mix(1.1, 1.7, vKind);
    p.y -= mix(4.6 * age * age, 0.75 * age * age, vKind);
    if (vKind > 0.5) p.xz += vec2(sin(age * 3.0 + born.z * 90.0), cos(age * 2.6 + born.z * 70.0)) * 0.6 * age;
    vFade = age < 0.0 || t >= 1.0 ? 0.0 : (1.0 - t) * min(1.0, age * 14.0);
    vTurn = age * 5.0 + born.z * 200.0; vTilt = 0.25 + 0.75 * abs(sin(age * 6.0 + born.z * 80.0));
    vec4 view = viewMatrix * vec4(p, 1.0);
    gl_PointSize = vFade > 0.0 ? clamp(uScale * born.z / max(-view.z, 0.5), 1.0, 60.0) : 0.0;
    gl_Position = vFade > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const FRAGMENT = `
  uniform vec3 uLight; varying float vFade, vKind, vTurn, vTilt; varying vec3 vTone;
  void main() {
    vec2 q = gl_PointCoord - 0.5; float c = cos(vTurn), s = sin(vTurn);
    float d = vKind > 0.5 ? length(mat2(c, -s, s, c) * q / vec2(0.48, 0.3 * vTilt)) : length(q) * 2.0;
    if (d > 1.0) discard;
    gl_FragColor = vec4(vTone * uLight, vKind > 0.5 ? min(1.0, vFade * 3.0) : vFade * 0.5 * (1.0 - d));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const LAMPS = { steam: [[0, 7.7, -6.9]], freight: [[0, 7.9, -6.9]], streamline: [[-1, 3.15, -8.6], [1, 3.15, -8.6]], mail: [[-1.6, 3.15, -8.8], [1.6, 3.15, -8.8]], tram: [[0, 3, -9.2]] };

export class Wake {
  constructor(quality, scene, trains) {
    this.count = { low: 160, medium: 500, high: 1200 }[quality];
    this.rate = { low: 0.3, medium: 0.65, high: 1 }[quality];
    const geometry = new THREE.BufferGeometry();
    const attribute = (name, size, fill = 0) => { const item = new THREE.BufferAttribute(new Float32Array(this.count * size).fill(fill), size).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, item); return item; };
    this.data = { position: attribute('position', 3), velocity: attribute('velocity', 3), born: attribute('born', 4, -99), tone: attribute('tone', 3) };
    this.uniforms = { uTime: { value: 0 }, uScale: { value: 1 }, uLight: { value: new THREE.Color() } };
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.powder = new Steam({ low: 24, medium: 60, high: 130 }[quality]);
    scene.add(this.points, this.powder.mesh);
    this.next = 0;
    this.timers = trains.map(() => ({ puff: 0, speck: 0 }));
    this.beams = trains.map((train) => this.fitLamps(train));
  }

  /** A soft shaft of light and a flare for every headlight. */
  fitLamps(train) {
    this.beamMaterial ??= new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uBeam: { value: 0 } },
      vertexShader: 'varying vec3 vN, vV; varying float vAlong; void main(){ vAlong = uv.y; vec4 v = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -v.xyz; gl_Position = projectionMatrix * v; }',
      fragmentShader: `uniform float uBeam; varying vec3 vN, vV; varying float vAlong;
        void main() { float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * uBeam * edge * vAlong * vAlong * smoothstep(1.5, 9.0, length(vV)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    if (!this.beamShape) { this.beamShape = new THREE.ConeGeometry(5.4, 46, 28, 1, true); this.beamShape.translate(0, -23, 0); this.beamShape.rotateX(Math.PI / 2 - 0.05); }
    if (!this.flareMaterial) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const context = canvas.getContext('2d');
      const fade = context.createRadialGradient(64, 64, 0, 64, 64, 64);
      [[0, 'rgba(255,250,235,1)'], [0.08, 'rgba(255,238,205,.85)'], [0.25, 'rgba(255,214,150,.22)'], [1, 'rgba(255,190,110,0)']].forEach(([stop, colour]) => fade.addColorStop(stop, colour));
      context.fillStyle = fade;
      context.fillRect(0, 0, 128, 128);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      this.flareMaterial = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    }
    const root = train.parts[0].root;
    return LAMPS[train.type].map(([x, y, z]) => {
      const beam = new THREE.Mesh(this.beamShape, this.beamMaterial);
      const flare = new THREE.Sprite(this.flareMaterial);
      beam.position.set(x, y, z);
      flare.position.set(x, y, z - 0.35);
      beam.renderOrder = 9;
      flare.renderOrder = 9;
      root.add(beam, flare);
      return { beam, flare };
    });
  }

  throw(origin, velocity, life, size, kind, tone) {
    const slot = this.next;
    this.next = (this.next + 1) % this.count;
    this.data.position.setXYZ(slot, origin.x, origin.y, origin.z);
    this.data.velocity.setXYZ(slot, velocity.x, velocity.y, velocity.z);
    this.data.born.setXYZW(slot, this.uniforms.uTime.value, life, size, kind);
    this.data.tone.setXYZ(slot, tone.r, tone.g, tone.b);
    this.dirty = true;
  }

  update(delta, { trains, elapsed, camera, light, pixelHeight, night, sheltered, indoors, snowAt }) {
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uLight.value.copy(light);
    this.uniforms.uScale.value = pixelHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const beam = Math.min(1, 0.12 + night * 0.7 + climate.mist * 0.35 + climate.rain * 0.4);
    this.beamMaterial.uniforms.uBeam.value = beam * 0.34;
    this.flareMaterial.opacity = 0.55 + 0.45 * beam;
    this.beams.forEach((lamps, index) => {
      const root = trains[index].parts[0].root;
      const away = root.position.distanceTo(camera.position);
      const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(root.quaternion).dot(camera.position.clone().sub(root.position).normalize());
      lamps.forEach((lamp) => {
        lamp.beam.visible = !indoors && away < 700;
        lamp.flare.visible = !indoors && facing > 0.05;
        lamp.flare.scale.setScalar((1.6 + Math.min(12, away * 0.022)) * (0.5 + 1.1 * Math.max(0, facing)) * (0.7 + beam * 0.8));
      });
    });

    const forward = new THREE.Vector3();
    const across = new THREE.Vector3();
    const origin = new THREE.Vector3();
    const velocity = new THREE.Vector3();
    const white = new THREE.Color(0.9, 0.95, 1);
    if (delta > 0 && !sheltered) trains.forEach((train, index) => {
      const { root } = train.parts[0];
      if (train.speed < 6 || root.position.distanceToSquared(camera.position) > 320 * 320) return;
      const timer = this.timers[index];
      const pace = train.speed / 25;
      const pick = (part) => {
        forward.set(0, 0, -1).applyQuaternion(part.root.quaternion);
        across.set(1, 0, 0).applyQuaternion(part.root.quaternion);
        const side = Math.random() > 0.5 ? 1 : -1;
        origin.copy(part.root.position).addScaledVector(across, side * (1.7 + Math.random() * 0.8)).addScaledVector(forward, (Math.random() - 0.5) * 14);
        velocity.copy(across).multiplyScalar(side * (2 + Math.random() * 3) * pace);
      };
      const any = () => train.parts[Math.floor(Math.random() * train.parts.length)];
      const powdered = climate.snow > 0.2 && snowAt(root.position);
      timer.puff -= delta;
      if (powdered && timer.puff <= 0) {
        timer.puff = 0.055 / this.rate / pace;
        const tail = Math.random() > 0.35;
        pick(tail ? train.parts[train.parts.length - 1] : any());
        if (tail) origin.addScaledVector(forward, -7.5);
        origin.y += 0.4;
        velocity.addScaledVector(forward, train.speed * 0.35).setY(1 + Math.random() * 1.4);
        this.powder.emit(origin, velocity, tail ? 1.15 : 0.6);
      }
      const spray = Math.max(climate.rain, powdered ? 0.5 : 0);
      const leaf = climate.leaf;
      timer.speck += delta * this.rate * pace * (spray * 170 + leaf * 60);
      while (timer.speck > 1) {
        timer.speck -= 1;
        pick(any());
        const leafy = Math.random() * (spray * 170 + leaf * 60) < leaf * 60;
        origin.y += leafy ? 0.1 : 0.35;
        velocity.addScaledVector(forward, train.speed * (leafy ? 0.55 : 0.25)).setY(leafy ? 2 + Math.random() * 4.5 : 1.2 + Math.random() * 3.2);
        if (leafy) this.throw(origin, velocity, 2.2 + Math.random() * 1.6, 0.16 + Math.random() * 0.14, 1, leafColors[Math.random() > 0.5 ? 1 : 0]);
        else this.throw(origin, velocity, 0.45 + Math.random() * 0.4, 0.07 + Math.random() * 0.12, 0, white);
      }
    });
    if (this.dirty) { Object.values(this.data).forEach((item) => { item.needsUpdate = true; }); this.dirty = false; }
    this.powder.update(delta, camera, indoors ? 9 : 0);
  }
}
