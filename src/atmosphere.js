import * as THREE from 'three';

// Ground mist lit by the sun, shared by every built-in material, and mirrored water.

// Plain objects, so that three's per-material uniform cloning keeps pointing at these same values.
const layer = { x: 0, y: 20, z: 0, w: 0 }; // base height, scale height, density at the base, time
const sunward = { x: 0, y: 1, z: 0 };
const glow = { x: 0, y: 0, z: 0 };
// three hands fogColor over already display-encoded when drawing straight to the screen, so the air keeps its own linear copy.
const haze = { x: 0, y: 0, z: 0 };
export const mist = { layer, sunward, glow };

Object.values(THREE.ShaderLib).forEach(({ uniforms }) => {
  if (uniforms?.fogColor) Object.assign(uniforms, { uMistLayer: { value: layer }, uMistSun: { value: sunward }, uMistGlow: { value: glow }, uMistHaze: { value: haze } });
});
THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  uniform vec4 uMistLayer; varying vec3 vFogRay; varying float vBanks;
#endif`;
THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogRay = mvPosition.xyz * mat3(viewMatrix);
  // Slow banks drifting through the valley; soft enough to work out per corner.
  vec3 mistAt = cameraPosition + vFogRay;
  vBanks = 0.8 + 0.35 * sin(mistAt.x * 0.021 + uMistLayer.w * 0.11) * sin(mistAt.z * 0.017 - uMistLayer.w * 0.07);
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform float fogDensity; uniform vec4 uMistLayer; uniform vec3 uMistSun, uMistGlow, uMistHaze; varying vec3 vFogRay; varying float vBanks;
#endif`;
// Mixed in as light, ahead of the one tone curve, so every tier shows the same air.
THREE.ShaderChunk.fog_fragment = '';
THREE.ShaderChunk.tonemapping_fragment = `
#ifdef USE_FOG
  float fogAway = length(vFogRay);
  // Optical depth of an exponential layer along the view ray.
  float mistNear = clamp((cameraPosition.y - uMistLayer.x) / uMistLayer.y, -0.6, 9.0);
  float mistRise = clamp(mistNear + vFogRay.y / uMistLayer.y, -0.6, 9.0) - mistNear;
  float mistDepth = uMistLayer.z * vBanks * fogAway * exp(-mistNear) * (abs(mistRise) > 0.01 ? (1.0 - exp(-mistRise)) / mistRise : 1.0);
  float veil = 1.0 - mix(1.0, exp(-mistDepth), 0.9) * exp(-fogDensity * fogDensity * fogAway * fogAway);
  float toSun = max(dot(vFogRay, uMistSun) / max(fogAway, 0.001), 0.0);
  float wide = toSun * toSun, tight = wide * wide;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistHaze + uMistGlow * (0.22 * wide + 0.9 * tight * tight * toSun), veil);
#endif
` + THREE.ShaderChunk.tonemapping_fragment;

/** `amount` runs from 0 (clear air) to 1 (thick valley mist). */
export function updateMist(ground, amount, height, direction, light, air, elapsed) {
  layer.x = ground;
  layer.y = height;
  layer.z = 0.0125 * amount * amount;
  layer.w = elapsed;
  Object.assign(sunward, { x: direction.x, y: direction.y, z: direction.z });
  Object.assign(haze, { x: air.r, y: air.g, z: air.b });
  Object.assign(glow, { x: light.r, y: light.g, z: light.b });
}

export const mirror = {
  uMirror: { value: null }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 },
};

/** Draws the scene upside down below the nearest water, for lakes and calm seas. */
export class WaterMirror {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.waters = [];
    this.eye = new THREE.PerspectiveCamera();
    this.target = null;
    this.frame = 0;
  }

  add(mesh, x, z, radius, level, reach) { this.waters.push({ mesh, level, reach, sphere: new THREE.Sphere(new THREE.Vector3(x, level, z), radius) }); }

  configure(quality) {
    this.share = { low: 0, medium: 0.4, high: 0.6 }[quality];
    this.every = quality === 'high' ? 1 : 2;
    this.target?.dispose();
    this.target = this.share ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality === 'high' ? 2 : 0 }) : null;
    mirror.uMirror.value = this.target?.texture || null;
    mirror.uMirrorOn.value = 0;
  }

  update(camera, skyDome, hidden) {
    if (!this.target) return;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const nearby = this.waters
      .map((water) => ({ ...water, gap: Math.max(0, camera.position.distanceTo(water.sphere.center) - water.sphere.radius) }))
      .filter((water) => water.gap < water.reach && camera.position.y > water.level && camera.position.y < water.level + 90 && frustum.intersectsSphere(water.sphere))
      .sort((a, b) => a.gap - b.gap)[0];
    mirror.uMirrorOn.value = nearby ? 1 : 0;
    if (!nearby) return;
    this.frame += 1;
    if (this.frame % this.every && this.last === nearby.level) return;
    this.last = nearby.level;
    const { renderer, scene, eye, target } = this;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2()).multiplyScalar(this.share).floor();
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);

    const flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, nearby.level * 2, 0);
    const reflect = (vector) => vector.clone().applyMatrix4(flip);
    const ahead = new THREE.Vector3(0, 0, -1).applyMatrix4(camera.matrixWorld);
    const above = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    eye.position.copy(reflect(camera.position));
    eye.up.set(above.x, -above.y, above.z);
    eye.lookAt(reflect(ahead));
    eye.near = camera.near;
    eye.far = 1500;
    eye.fov = camera.fov;
    eye.aspect = camera.aspect;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    mirror.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Clip whatever lies under the surface with an oblique near plane.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -nearby.level + 0.05).applyMatrix4(eye.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    const corner = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];

    const away = [...hidden, ...this.waters.map((water) => water.mesh)].filter((object) => object?.visible);
    away.forEach((object) => { object.visible = false; });
    const dome = { position: skyDome.position.clone(), scale: skyDome.scale.x };
    skyDome.position.copy(eye.position);
    skyDome.scale.setScalar(eye.far * 0.5);
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(previous);
    renderer.shadowMap.autoUpdate = shadows;
    skyDome.position.copy(dome.position);
    skyDome.scale.setScalar(dome.scale);
    away.forEach((object) => { object.visible = true; });
  }
}
