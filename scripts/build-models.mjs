// 把 HRA 源模型(models-src/*.glb)按 src/data/organs.js 合并部件、减面、压缩 → public/models/<id>.glb
// 用法: node scripts/build-models.mjs [organId ...]
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { mkdirSync, statSync } from 'node:fs';
import { ORGANS } from '../src/data/organs.js';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
mkdirSync('public/models', { recursive: true });

const cache = new Map();
async function loadSrc(name) {
  if (cache.has(name)) return cache.get(name);
  const doc = await io.read(`models-src/3d-${name}.glb`);
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const m = node.getWorldMatrix(); const pos = []; const idx = [];
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION'); const base = pos.length / 3; const v = [];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, v);
        pos.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]);
      }
      const I = prim.getIndices();
      const n = I ? I.getCount() : P.getCount();
      for (let i = 0; i < n; i++) idx.push(base + (I ? I.getScalar(i) : i));
    }
    out.push({ name: node.getName().replace(/^(VH_[MF]|Allen)_/, ''), pos, idx });
  }
  cache.set(name, out); return out;
}

function weld(pos, idx) {
  const map = new Map(); const np = []; const ni = [];
  const remap = new Uint32Array(pos.length / 3);
  for (let i = 0; i < pos.length; i += 3) {
    const k = `${Math.round(pos[i] * 1e6)},${Math.round(pos[i + 1] * 1e6)},${Math.round(pos[i + 2] * 1e6)}`;
    let j = map.get(k);
    if (j === undefined) { j = np.length / 3; map.set(k, j); np.push(pos[i], pos[i + 1], pos[i + 2]); }
    remap[i / 3] = j;
  }
  for (let i = 0; i < idx.length; i += 3) {
    const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]];
    if (a !== b && b !== c && a !== c) ni.push(a, b, c);
  }
  return { pos: np, idx: ni };
}

// 沿平面精确裁切，保留 keep 一侧
function clip({ pos, idx }, axis, at, keep, cap = false) {
  const s = keep === 'max' ? 1 : -1; const out = [...pos]; const ni = []; const edge = new Map();
  const d = (i) => s * (out[i * 3 + axis] - at);
  const cut = (a, b) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (edge.has(k)) return edge.get(k);
    const t = d(a) / (d(a) - d(b)); const j = out.length / 3;
    for (let q = 0; q < 3; q++) out.push(out[a * 3 + q] + t * (out[b * 3 + q] - out[a * 3 + q]));
    edge.set(k, j); return j;
  };
  for (let i = 0; i < idx.length; i += 3) {
    const tri = [idx[i], idx[i + 1], idx[i + 2]]; const poly = [];
    for (let q = 0; q < 3; q++) {
      const a = tri[q], b = tri[(q + 1) % 3];
      if (d(a) >= 0) poly.push(a);
      if ((d(a) >= 0) !== (d(b) >= 0)) poly.push(cut(a, b));
    }
    for (let q = 1; q + 1 < poly.length; q++) ni.push(poly[0], poly[q], poly[q + 1]);
  }
  if (cap && edge.size > 2) { // 给截断的骨干封口：截面点按角度排序后做扇形
    const [u, v] = [0, 1, 2].filter((q) => q !== axis), ring = [...new Set(edge.values())], c = [0, 0, 0]; for (const j of ring) for (let q = 0; q < 3; q++) c[q] += out[j * 3 + q] / ring.length;
    let R = 0; for (const j of ring) R = Math.max(R, Math.hypot(out[j * 3 + u] - c[u], out[j * 3 + v] - c[v]));
    const outer = ring.filter((j) => Math.hypot(out[j * 3 + u] - c[u], out[j * 3 + v] - c[v]) > R * 0.5).sort((a, b) => Math.atan2(out[a * 3 + v] - c[v], out[a * 3 + u] - c[u]) - Math.atan2(out[b * 3 + v] - c[v], out[b * 3 + u] - c[u]));
    const base = out.length / 3; out.push(...c); for (const j of outer) out.push(out[j * 3], out[j * 3 + 1], out[j * 3 + 2]);
    for (let q = 0; q < outer.length; q++) ni.push(base, base + 1 + q, base + 1 + ((q + 1) % outer.length));
  }
  const c = compact(out, ni); return weld(c.pos, c.idx); // 去掉被裁掉的顶点，否则包围盒会偏大
}

function compact(pos, idx) {
  const map = new Map(); const np = []; const ni = new Uint32Array(idx.length);
  idx.forEach((v, i) => { let j = map.get(v); if (j === undefined) { j = map.size; map.set(v, j); np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } ni[i] = j; });
  return { pos: new Float32Array(np), idx: ni };
}

function normals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const q of [a, b, c]) { n[q] += x; n[q + 1] += y; n[q + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

const only = process.argv.slice(2);
for (const organ of ORGANS) {
  if (only.length && !only.includes(organ.id)) continue;
  const meshes = [];
  for (const f of organ.files) for (const m of await loadSrc(f)) meshes.push({ ...m, file: f });
  const used = new Set(); const parts = [];
  for (const part of organ.parts) {
    const res = part.src.map((r) => new RegExp(`^(?:${r.replace(/\$$/, '')})(?:_[LR])?(?:_[a-i])?$`));
    const pos = []; const idx = []; let hit = 0;
    for (const m of meshes) {
      if (!res.some((r) => r.test(m.name)) || (used.has(m) && !part.split)) continue;
      used.add(m); hit++; const base = pos.length / 3;
      for (const v of m.pos) pos.push(v); for (const v of m.idx) idx.push(v + base);
    }
    if (!hit) { console.warn(`  !! ${organ.id}/${part.id} 没有匹配到网格`); continue; }
    let g = weld(pos, idx);
    if (part.split) {
      const ax = 'xyz'.indexOf(part.split[0]); let lo = Infinity, hi = -Infinity;
      for (let i = ax; i < g.pos.length; i += 3) { lo = Math.min(lo, g.pos[i]); hi = Math.max(hi, g.pos[i]); }
      g = clip(g, ax, (lo + hi) / 2, part.split[1]);
    }
    if (organ.clip) {
      const ax = 'xyz'.indexOf(organ.clip.axis), ref = meshes.find((m) => m.name === organ.clip.around).pos; let c = 0; for (let i = ax; i < ref.length; i += 3) c += ref[i] / (ref.length / 3);
      g = clip(clip(g, ax, c - organ.clip.half, 'max', true), ax, c + organ.clip.half, 'min', true);
    }
    parts.push({ part, ...g });
  }
  const miss = meshes.filter((m) => !used.has(m) && !m.file.includes('vasculature')).map((m) => m.name);
  if (miss.length && organ.id !== 'torso') console.warn(`  未使用: ${organ.id}: ${miss.join(', ')}`);

  // 归一化：中心移到原点，最大边长 = 1
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const g of parts) for (let i = 0; i < g.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], g.pos[i]); hi[i % 3] = Math.max(hi[i % 3], g.pos[i]); }
  const S = 1 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const total = parts.reduce((a, g) => a + g.idx.length / 3, 0); const ratio = Math.min(1, organ.tris / total);

  const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene(organ.id); let tris = 0;
  for (const g of parts) {
    const P = new Float32Array(g.pos.map((v, i) => (v - (lo[i % 3] + hi[i % 3]) / 2) * S));
    let I = new Uint32Array(g.idx);
    if (ratio < 1) {
      // 小部件少减，大部件多减
      const n = I.length / 3; const target = Math.min(n, Math.max(400, Math.round(n * ratio))) * 3;
      if (target < I.length) [I] = MeshoptSimplifier.simplify(I, P, 3, target, 0.02);
    }
    const c = compact(P, I); tris += c.idx.length / 3;
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(c.pos).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals(c.pos, c.idx)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(c.idx).setBuffer(buf));
    scene.addChild(doc.createNode(g.part.id).setMesh(doc.createMesh(g.part.id).addPrimitive(prim)));
  }
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const file = `public/models/${organ.id}.glb`; await io.write(file, doc);
  console.log(`${organ.id.padEnd(9)} ${parts.length} 部件  ${total} → ${tris} 面  ${(statSync(file).size / 1024).toFixed(0)} KB`);
}
