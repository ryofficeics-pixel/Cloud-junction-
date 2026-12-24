import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

// Filmic view transform shared by the direct and post-processed paths: AgX, as in Blender's default
// view, with a punchier look so painted metal and sunsets keep their colour.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color = AgXToneMapping( color );
    vec3 display = pow( max( color, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
    display = pow( display, vec3( 1.22, 1.24, 1.26 ) ) * 1.07;
    float luma = dot( display, vec3( 0.2126, 0.7152, 0.0722 ) );
    display = max( mix( vec3( luma ), display, 1.34 ), vec3( 0.0 ) );
    return pow( min( display, vec3( 1.0 ) ), vec3( 2.2 ) );
  }`,
);

const finish = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      // Contrast-limited sharpening keeps lettering and edges crisp when the picture is scaled up.
      vec2 texel = 1.0 / vec2(textureSize(tDiffuse, 0));
      vec3 n = min(texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb, 4.0), s = min(texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb, 4.0);
      vec3 e = min(texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb, 4.0), w = min(texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb, 4.0);
      vec3 low = min(min(min(n, s), min(e, w)), color.rgb), high = max(max(max(n, s), max(e, w)), color.rgb);
      color.rgb = clamp(color.rgb + (color.rgb - (n + s + e + w) * 0.25) * 0.55, low, high);
      vec2 c = vUv - 0.5;
      color.rgb *= 1.0 - smoothstep(0.32, 0.95, length(c) * 1.15) * 0.42;
      gl_FragColor = vec4(color.rgb, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    }`,
};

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
    this.composer = null;
    if (quality !== 'low') {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 2 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.75, 1.05);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new ShaderPass(new THREE.ShaderMaterial(finish)));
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
    this.slow = fps < 26 ? this.slow + 1 : 0;
    this.fast = fps > 54 ? this.fast + 1 : 0;
    if (this.slow >= 3 && this.scale > 0.56) { this.scale = Math.max(0.55, this.scale - 0.15); this.slow = 0; this.resize(); }
    else if (this.fast >= 5 && this.scale < this.ceiling - 0.01) { this.scale = Math.min(this.ceiling, this.scale + 0.1); this.fast = 0; this.trial = true; this.resize(); }
    return this.scale < 0.56 && fps < 20 && this.slow >= (fps < 10 ? 2 : 6);
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
