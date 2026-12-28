// 无贴图的"湿润组织"材质：物体空间三平面噪声 → 颜色斑驳 + 微凹凸 + 边缘透光；并支持从下往上的显形动画
import * as THREE from 'three';
import { MATERIALS } from './data/organs.js';

export const shared = { uTime: { value: 0 }, uReveal: { value: 1 }, uNoise: { value: null } };

function noiseTexture(n = 256) { // 可平铺的多倍频值噪声：R 粗 G 细
  const layer = (cells) => { const g = Float32Array.from({ length: cells * cells }, Math.random); const s = (t) => t * t * (3 - 2 * t);
    return (x, y) => { const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), a = s(u - i), b = s(v - j), at = (p, q) => g[((q + cells) % cells) * cells + ((p + cells) % cells)];
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; }; };
  const L = [8, 16, 32, 64, 96].map(layer), d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = (y * n + x) * 4, v = L.map((f) => f(x, y)); d[k] = 255 * (v[0] * 0.5 + v[1] * 0.3 + v[2] * 0.2); d[k + 1] = 255 * (v[2] * 0.35 + v[3] * 0.4 + v[4] * 0.25); d[k + 2] = 0; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export function tissue(name) {
  shared.uNoise.value ||= noiseTexture();
  const [color, rough, opacity] = MATERIALS[name];
  const bone = /^(bone|cartilage)/.test(name), clear = opacity !== undefined;
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, side: THREE.DoubleSide, transparent: clear, opacity: opacity ?? 1, depthWrite: !clear, envMapIntensity: clear ? 1.6 : 1 });
  m.userData.hi = { value: 0 };
  const amp = { value: clear ? 0 : bone ? 0.5 : 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uHi: m.userData.hi, uAmp: amp });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOP; varying vec3 vON; uniform sampler2D uNoise; uniform float uTime, uReveal, uHi, uAmp; vec2 gN; float gEdge;
        vec2 tri(vec3 p, vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z + 1e-5); return texture2D(uNoise, p.yz).rg * w.x + texture2D(uNoise, p.zx).rg * w.y + texture2D(uNoise, p.xy).rg * w.z; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        gN = tri(vOP * 1.7, vON); float rv = (vOP.y + 0.5) + (gN.r - 0.5) * 0.16; float cut = uReveal * 1.35 - 0.12;
        if (rv > cut) discard; gEdge = uReveal < 0.999 ? smoothstep(0.07, 0.0, cut - rv) : 0.0;
        diffuseColor.rgb *= mix(1.0, 0.7 + 0.58 * gN.r, uAmp); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 0.8, 0.78), uAmp * smoothstep(0.52, 0.72, gN.g) * 0.55);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (gN.g - 0.5) * 0.35 * uAmp, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float h = (gN.r * 1.5 + gN.g * 0.22) * 0.0065 * uAmp; vec3 sx = dFdx(vOP), sy = dFdy(vOP); float l = max(length(sx) + length(sy), 1e-6);
          vec3 vx = dFdx(-vViewPosition), vy = dFdy(-vViewPosition); vec3 r1 = cross(vy, normal), r2 = cross(normal, vx); float det = dot(vx, r1); float k = length(vx) / max(length(sx), 1e-6);
          vec3 g = sign(det) * (dFdx(h) * k * r1 + dFdy(h) * k * r2); if (l < 0.05) normal = normalize(abs(det) * normal - g); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float f = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * f * 0.28 * uAmp;
          totalEmissiveRadiance += uHi * (vec3(1.0, 0.56, 0.1) * (0.12 + 0.75 * f));
          totalEmissiveRadiance += vec3(0.35, 0.85, 1.0) * gEdge * 2.4; }`);
  };
  m.customProgramCacheKey = () => 'tissue1';
  return m;
}
