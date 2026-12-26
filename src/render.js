import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

// Filmic view transform shared by the direct and post-processed paths: AgX, as in Blender's default
// view, with a punchier look so painted metal and sunsets keep their colour.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color = AgXToneMapping( color );
    vec3 display = pow( max( color, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
    display = pow( display, vec3( 1.36 ) ) * 1.16;
    float luma = dot( display, vec3( 0.2126, 0.7152, 0.0722 ) );
    // Film print: restrained colour, cool shadows, warm highlights and a slightly lifted black.
    display = max( mix( vec3( luma ), display, 1.12 ), vec3( 0.0 ) );
    display *= mix( vec3( 0.93, 0.99, 1.09 ), vec3( 1.05, 1.0, 0.92 ), smoothstep( 0.08, 0.72, luma ) );
    display = display * 0.985 + vec3( 0.012, 0.014, 0.018 );
    return pow( min( display, vec3( 1.0 ) ), vec3( 2.2 ) );
  }`,
);

const FULLSCREEN = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const MAX_PARTS = 6;

// Open sky around the sun, then smeared away from it: what the trees and hills leave are the shafts.
const skyMask = {
  uniforms: { tColor: { value: null }, tDepth: { value: null }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } },
  vertexShader: FULLSCREEN,
  fragmentShader: `
    uniform sampler2D tColor, tDepth; uniform vec2 uSun; uniform float uAspect; varying vec2 vUv;
    void main() {
      float open = step(0.99995, texture2D(tDepth, vUv).r);
      vec2 away = (vUv - uSun) * vec2(uAspect, 1.0);
      gl_FragColor = vec4(clamp(texture2D(tColor, vUv).rgb - 0.55, 0.0, 2.5) * open * exp(-dot(away, away) * 3.2), 1.0);
    }`,
};
const smear = {
  uniforms: { tColor: { value: null }, uSun: { value: new THREE.Vector2() }, uStep: { value: 0.1 } },
  vertexShader: FULLSCREEN,
  fragmentShader: `
    uniform sampler2D tColor; uniform vec2 uSun; uniform float uStep; varying vec2 vUv;
    void main() {
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 8; i++) sum += texture2D(tColor, mix(vUv, uSun, float(i) * uStep)).rgb * (1.0 - float(i) * 0.06);
      gl_FragColor = vec4(sum / 6.3, 1.0);
    }`,
};

// Shutter and aperture. The train travels with the camera, so its pixels follow its own motion.
const lens = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uPrevious: { value: new THREE.Matrix4() }, uShutter: { value: 0 },
    uFocus: { value: 60 }, uAperture: { value: 0 }, uAspect: { value: 1 }, uNear: { value: 0.2 }, uFar: { value: 8000 }, uTravel: { value: new THREE.Vector3() },
    uPart: { value: Array.from({ length: MAX_PARTS }, () => new THREE.Vector3(0, -9999, 0)) }, uAlong: { value: Array.from({ length: MAX_PARTS }, () => new THREE.Vector3(0, 0, 1)) },
  },
  vertexShader: FULLSCREEN,
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uUnproject, uPrevious; uniform float uShutter, uFocus, uAperture, uAspect, uNear, uFar; uniform vec3 uTravel, uPart[${MAX_PARTS}], uAlong[${MAX_PARTS}]; varying vec2 vUv;
    float metres(float depth) { return uNear * uFar / (uFar - depth * (uFar - uNear)); }
    float blur(float away) { return clamp(abs(1.0 / uFocus - 1.0 / away) * uAperture, 0.0, 0.014); }
    void main() {
      float depth = texture2D(tDepth, vUv).r, away = metres(depth);
      vec4 world = uUnproject * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
      world /= world.w;
      vec3 before = world.xyz;
      for (int i = 0; i < ${MAX_PARTS}; i++) {
        vec3 d = world.xyz - uPart[i];
        float along = dot(d, uAlong[i]);
        if (abs(along) < 9.4 && d.y > 0.35 && d.y < 11.5 && length(d.xz - uAlong[i].xz * along) < 3.7) { before -= uTravel; break; }
      }
      vec4 past = uPrevious * vec4(before, 1.0);
      vec2 drift = (vUv - (past.xy / past.w * 0.5 + 0.5)) * uShutter;
      if (past.w <= 0.0) drift = vec2(0.0);
      drift *= min(1.0, 0.05 / max(length(drift), 1e-5));
      float disc = blur(away);
      float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 sum = texture2D(tDiffuse, vUv).rgb;
      float total = 1.0;
      if (length(drift) + disc > 0.0006) for (int i = 0; i < 14; i++) {
        float t = (float(i) + spin) / 14.0, turn = float(i) * 2.39996 + spin * 6.283;
        vec2 at = vUv + drift * (t - 0.5) + vec2(cos(turn), sin(turn) * uAspect) * sqrt(t) * disc;
        float other = metres(texture2D(tDepth, at).r);
        // Sharp things in front keep their edges.
        float weight = other < away * 0.92 && length(drift) < 0.002 ? smoothstep(0.0, 0.004, blur(other)) : 1.0;
        sum += min(texture2D(tDiffuse, at).rgb, 6.0) * weight;
        total += weight;
      }
      gl_FragColor = vec4(sum / total, 1.0);
    }`,
};

const finish = {
  uniforms: { tDiffuse: { value: null }, tRays: { value: null }, uRays: { value: new THREE.Color(0, 0, 0) } },
  vertexShader: FULLSCREEN,
  fragmentShader: `
    uniform sampler2D tDiffuse, tRays; uniform vec3 uRays; varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      // Contrast-limited sharpening keeps lettering and edges crisp when the picture is scaled up.
      vec2 texel = 1.0 / vec2(textureSize(tDiffuse, 0));
      vec3 n = min(texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb, 4.0), s = min(texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb, 4.0);
      vec3 e = min(texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb, 4.0), w = min(texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb, 4.0);
      vec3 low = min(min(min(n, s), min(e, w)), color.rgb), high = max(max(max(n, s), max(e, w)), color.rgb);
      color.rgb = clamp(color.rgb + (color.rgb - (n + s + e + w) * 0.25) * 0.5, low, high);
      color.rgb += texture2D(tRays, vUv).rgb * uRays;
      vec2 c = vUv - 0.5;
      color.rgb *= 1.0 - smoothstep(0.32, 0.95, length(c) * 1.15) * 0.42;
      gl_FragColor = vec4(color.rgb, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    }`,
};

class LensPass extends ShaderPass {
  constructor() { super(new THREE.ShaderMaterial(lens)); }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    super.render(renderer, writeBuffer, readBuffer);
  }
}

/** Sun shafts at quarter size, added by the finishing pass. */
class ShaftPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    const make = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.targets = [make(), make()];
    this.mask = new FullScreenQuad(new THREE.ShaderMaterial({ ...skyMask, depthTest: false, depthWrite: false }));
    this.smear = new FullScreenQuad(new THREE.ShaderMaterial({ ...smear, depthTest: false, depthWrite: false }));
    this.sun = new THREE.Vector2();
    this.strength = 0;
  }

  setSize(width, height) { this.targets.forEach((target) => target.setSize(Math.max(2, width >> 2), Math.max(2, height >> 2))); }

  render(renderer, writeBuffer, readBuffer) {
    if (this.strength <= 0.004) return;
    const draw = (quad, target) => { renderer.setRenderTarget(target); quad.render(renderer); };
    const { uniforms } = this.mask.material;
    uniforms.tColor.value = readBuffer.texture;
    uniforms.tDepth.value = readBuffer.depthTexture;
    uniforms.uSun.value.copy(this.sun);
    uniforms.uAspect.value = readBuffer.width / readBuffer.height;
    draw(this.mask, this.targets[0]);
    this.smear.material.uniforms.uSun.value.copy(this.sun);
    [0.105, 0.014].forEach((step, index) => {
      this.smear.material.uniforms.tColor.value = this.targets[index].texture;
      this.smear.material.uniforms.uStep.value = step;
      draw(this.smear, this.targets[1 - index]);
    });
  }

  dispose() { this.targets.forEach((target) => target.dispose()); this.mask.dispose(); this.smear.dispose(); }
}

export class RenderPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.scale = 1;
    this.slow = 0;
    this.fast = 0;
    renderer.toneMapping = THREE.CustomToneMapping;
    renderer.toneMappingExposure = 1.12;
  }

  configure(quality, pixelRatio) {
    this.quality = quality;
    this.basePixelRatio = pixelRatio;
    // Quick screens with a fast GPU earn a sharper picture than the tier starts with.
    this.ceiling = Math.max(1, Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1.5 : 2) / pixelRatio);
    this.scale = Math.min(this.scale, this.ceiling);
    this.composer?.dispose();
    this.shafts?.dispose();
    this.shafts = this.lens = null;
    this.composer = null;
    if (quality !== 'low') {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 2, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.shafts = new ShaftPass();
      this.composer.addPass(this.shafts);
      if (quality === 'high') { this.lens = new LensPass(); this.composer.addPass(this.lens); }
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.75, 1.05);
      this.composer.addPass(this.bloom);
      this.finish = new ShaderPass(new THREE.ShaderMaterial(finish));
      this.finish.uniforms.tRays.value = this.shafts.targets[0].texture;
      this.composer.addPass(this.finish);
    }
    this.resize();
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = this.basePixelRatio * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    if (!this.composer) return;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.bloom.setSize(width * ratio * 0.5, height * ratio * 0.5);
  }

  /**
   * Dynamic resolution: trade pixels for smoothness when the GPU falls behind. Returns true when
   * fewer pixels no longer help and the caller should drop a quality tier.
   */
  adapt(fps) {
    // A step up that costs smoothness is taken back, and not tried again.
    if (this.trial) { this.trial = false; if (fps < 45) { this.ceiling = this.scale - 0.1; this.scale = Math.max(0.55, this.ceiling); this.fast = 0; this.resize(); return false; } }
    if (fps < 10 && this.scale > 0.56) { this.scale = 0.55; this.slow = 0; this.resize(); return false; }
    // Without a working GPU even the lowest tier crawls: a coarser picture beats a frozen one.
    if (fps < 10 && this.quality === 'low' && this.scale > 0.36) { this.scale = 0.35; this.resize(); return false; }
    this.slow = fps < 26 ? this.slow + 1 : 0;
    this.fast = fps > 54 ? this.fast + 1 : 0;
    if (this.slow >= 3 && this.scale > 0.56) { this.scale = Math.max(0.55, this.scale - 0.15); this.slow = 0; this.resize(); }
    else if (this.fast >= 5 && this.scale < this.ceiling - 0.01) { this.scale = Math.min(this.ceiling, this.scale + 0.1); this.fast = 0; this.trial = true; this.resize(); }
    return this.scale < 0.56 && fps < 20 && this.slow >= (fps < 10 ? 2 : 6);
  }

  /** `sun`: { direction, light, strength }; `shot`: { focus, aperture, shutter, parts, along, travel }. */
  frame(sun, shot) {
    if (!this.composer) return;
    const { camera } = this;
    const point = camera.position.clone().addScaledVector(sun.direction, 1000).project(camera);
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).dot(sun.direction);
    const outside = Math.max(Math.abs(point.x), Math.abs(point.y)) - 1;
    this.shafts.sun.set(point.x * 0.5 + 0.5, point.y * 0.5 + 0.5);
    this.shafts.strength = facing > 0.05 ? sun.strength * Math.min(1, facing * 2) * Math.max(0, 1 - Math.max(0, outside) * 0.9) : 0;
    this.finish.uniforms.uRays.value.copy(sun.light).multiplyScalar(this.shafts.strength);
    if (!this.lens) return;
    const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const { uniforms } = this.lens;
    const cut = !this.lastPosition || this.lastPosition.distanceTo(camera.position) > 12 || this.lastFov !== camera.fov;
    uniforms.uPrevious.value.copy(cut ? view : this.lastView);
    uniforms.uUnproject.value.copy(view).invert();
    uniforms.uShutter.value = cut ? 0 : shot.shutter;
    uniforms.uFocus.value = shot.focus;
    uniforms.uAperture.value = shot.aperture;
    uniforms.uAspect.value = camera.aspect;
    uniforms.uNear.value = camera.near;
    uniforms.uFar.value = camera.far;
    uniforms.uTravel.value.copy(shot.travel);
    for (let index = 0; index < MAX_PARTS; index += 1) {
      const root = shot.parts[index]?.root;
      if (root) { uniforms.uPart.value[index].copy(root.position); uniforms.uAlong.value[index].set(0, 0, 1).applyQuaternion(root.quaternion); } else uniforms.uPart.value[index].set(0, -9999, 0);
    }
    this.lastView = view;
    this.lastPosition = camera.position.clone();
    this.lastFov = camera.fov;
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
