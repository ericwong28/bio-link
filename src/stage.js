// 3D 舞台：器官加载、放置、拆解、抓取、高亮、标签、特效
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { organById } from './data/organs.js';
import { tissue, shared } from './materials.js';
import { sfx } from './audio.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree; THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree; THREE.Mesh.prototype.raycast = acceleratedRaycast;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)); const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const V = () => new THREE.Vector3();
const glow = (o) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, color: 0x7fdcff, toneMapped: false, ...o });

export class Stage {
  constructor(engine, labelRoot) {
    this.e = engine; this.labelRoot = labelRoot; this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); this.cache = new Map();
    this.parts = []; this.placed = false; this.organ = null; this.fit = 0.78; this.scale = 1; this.scaleT = 1; this.yaw = 0; this.pitch = 0; this.yawT = 0; this.pitchT = 0;
    this.ex = 0; this.exT = 0; this.lift = 0.1; this.reveal = 1; this.revealT = 1; this.labels = true; this.alive = true; this.hover = null; this.selected = null; this.grabbed = null; this.fx = []; this.beatT = 0; this.frame = 0;
    this.ray = new THREE.Raycaster(); this.ray.firstHitOnly = true;
    this.build(); engine.onrenderer = (r) => this.environment(r); if (engine.renderer) this.environment(engine.renderer);
  }

  environment(r) { const p = new THREE.PMREMGenerator(r); this.e.scene.environment = p.fromScene(new RoomEnvironment(), 0.04).texture; this.e.scene.environmentIntensity = 0.55; p.dispose(); }

  build() {
    const s = this.e.scene;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb59a86, 0.55); s.add(this.hemi);
    this.anchor = new THREE.Group(); this.anchor.visible = false; s.add(this.anchor);
    const sun = this.sun = new THREE.DirectionalLight(0xfff4e6, 1.75); sun.position.set(0.35, 1.1, 0.45); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.003; sun.shadow.intensity = 1;
    this.anchor.add(sun, sun.target);
    const floor = this.floor = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.38 })); floor.receiveShadow = true; this.anchor.add(floor);
    // 接触阴影：让模型"压"在桌面上
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(0.5, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); this.blob.position.y = 0.0005; this.anchor.add(this.blob);
    // 底座光环
    this.disc = new THREE.Group(); const ring = (a, b, o, seg = 96) => { const m = new THREE.Mesh(new THREE.RingGeometry(a, b, seg).rotateX(-Math.PI / 2), glow({ opacity: o })); this.disc.add(m); return m; };
    ring(0.965, 1, 0.75); ring(0.9, 0.91, 0.4); this.dash = new THREE.Group(); for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(1.03, i % 6 ? 1.06 : 1.11, 4, 1, (i / 24) * Math.PI * 2, 0.07).rotateX(-Math.PI / 2), glow({ opacity: 0.55 })); this.dash.add(m); }
    this.disc.add(this.dash); this.disc.position.y = 0.001; this.anchor.add(this.disc);
    this.rig = new THREE.Group(); this.anchor.add(this.rig);
    // 放置准星
    this.reticle = new THREE.Group(); const rm = (geo, o) => { const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), glow({ opacity: o })); this.reticle.add(m); return m; };
    rm(new THREE.RingGeometry(0.088, 0.094, 64), 0.95); this.hex = rm(new THREE.RingGeometry(0.066, 0.069, 6), 0.8); rm(new THREE.CircleGeometry(0.006, 20), 1); for (let i = 0; i < 4; i++) rm(new THREE.PlaneGeometry(0.03, 0.003).translate(0.115, 0, 0).rotateZ((i * Math.PI) / 2), 0.9);
    this.reticle.visible = false; s.add(this.reticle);
  }

  // —— 加载 / 切换 ——
  async load(id) {
    const def = organById(id); if (!this.cache.has(id)) this.cache.set(id, this.loader.loadAsync(`${import.meta.env.BASE_URL}models/${id}.glb`).catch((e) => { this.cache.delete(id); throw e; }));
    const token = (this.token = Symbol()); const gltf = await this.cache.get(id); if (token !== this.token) return false;
    gltf.scene.updateMatrixWorld(true); const byName = {}; gltf.scene.traverse((o) => { if (o.isMesh) byName[o.name] = o; });
    // 分帧处理几何体：主线程长时间卡顿会让 SLAM 丢帧、地图错位
    const geos = {}; let tick = performance.now();
    for (const d of def.parts) { if (!byName[d.id]) continue; const g = (geos[d.id] = floatGeometry(byName[d.id])); g.computeBoundingBox(); g.computeBoundingSphere(); g.computeBoundsTree(); if (performance.now() - tick > 6) { await new Promise((r) => setTimeout(r)); if (token !== this.token) return false; tick = performance.now(); } }
    if (this.organ && this.placed) this.shatter(); this.clear(); this.organ = def;
    this.group = new THREE.Group(); this.group.scale.setScalar(def.display); this.rig.add(this.group);
    const box = new THREE.Box3();
    for (const d of def.parts) {
      const geo = geos[d.id]; if (!geo) continue; box.union(geo.boundingBox);
      const mesh = new THREE.Mesh(geo, tissue(d.mat)); mesh.castShadow = !mesh.material.transparent; mesh.renderOrder = mesh.material.transparent ? 2 : 0; this.group.add(mesh);
      const el = document.createElement('div'); el.className = 'tag'; el.innerHTML = `<i></i><b>${d.zh}</b>`; this.labelRoot.append(el);
      const p = { def: d, mesh, el, home: new THREE.Vector3(...(d.ex || [0, 0, 0])), user: V(), userT: V(), hi: 0, center: geo.boundingBox.getCenter(V()), delay: Math.random() * 0.25 }; mesh.userData.part = p; this.parts.push(p);
    }
    this.half = box.getSize(V()).multiplyScalar(0.5); this.radius = Math.hypot(this.half.x, this.half.z) * def.display;
    this.ex = this.exT = 0; this.scale = this.scaleT = 1; this.pitch = this.pitchT = 0; this.yaw = this.yawT = 0; this.baseYaw = ((def.yaw || 0) * Math.PI) / 180; this.lift = this.half.y * def.display;
    this.reveal = this.revealT = 0; this.e.renderer?.compileAsync(this.group, this.e.camera, this.e.scene).catch(() => {}); if (this.placed) { this.faceCamera(); this.appear(); } return true;
  }

  clear() { for (const p of this.parts) { p.mesh.geometry.disposeBoundsTree(); p.mesh.geometry.dispose(); p.mesh.material.dispose(); p.el.remove(); } this.parts = []; this.group?.removeFromParent(); this.hover = this.selected = this.grabbed = null; this.onselect?.(null); }

  aim(x, y) { // 放置模式：准星贴着桌面走
    const p = this.e.tablePoint(x, y); this.reticle.visible = !!p; if (p) { this.reticle.position.lerp(p.setY(0.002), this.aimed ? 0.35 : 1); this.aimed = true; } return !!p;
  }

  place() {
    if (!this.reticle.visible) return false; this.anchor.position.copy(this.reticle.position).setY(0); this.anchor.visible = true; this.placed = true; this.reticle.visible = false; this.aimed = false; this.faceCamera(); this.appear(); return true;
  }

  unplace() { this.placed = false; this.anchor.visible = false; this.aimed = false; }
  faceCamera() { const c = this.e.camera.position, a = this.anchor.position; this.facing = Math.atan2(c.x - a.x, c.z - a.z); this.anchor.rotation.y = this.facing; }

  appear() {
    this.reveal = 0; this.revealT = 1; sfx('place'); const R = this.radius;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 72).rotateX(-Math.PI / 2), glow({ opacity: 1 })); ring.position.y = 0.003;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0), glow({ opacity: 0.4 })); beam.material.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= pow(1.0 - vH, 2.0);'); };
    this.anchor.add(ring, beam);
    this.fx.push({ t: 0, d: 1.3, up: (k) => { const o = 1 - (1 - k) ** 3; ring.scale.setScalar(R * (0.3 + o * 2.6)); ring.material.opacity = (1 - k) ** 1.5; beam.scale.set(R * (1.05 - 0.2 * k), 0.35 * Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5), R * (1.05 - 0.2 * k)); beam.material.opacity = 0.5 * (1 - k) ** 1.4; }, end: () => { ring.removeFromParent(); beam.removeFromParent(); ring.geometry.dispose(); beam.geometry.dispose(); } });
  }

  shatter() { // 切换器官时，旧模型碎成发光多边形
    const N = 220, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.5, -0.3, 0, 0, 0.6, 0], 3));
    const mesh = new THREE.InstancedMesh(geo, glow({ opacity: 0.95 }), N); mesh.frustumCulled = false; const q = [], o = new THREE.Object3D(), w = V(); this.anchor.updateMatrixWorld(true);
    for (let i = 0; i < N; i++) {
      const p = this.parts[Math.floor(Math.random() * this.parts.length)], a = p.mesh.geometry.attributes.position; w.fromBufferAttribute(a, Math.floor(Math.random() * a.count)).applyMatrix4(p.mesh.matrixWorld); this.anchor.worldToLocal(w);
      q.push({ p: w.clone(), v: V().set(w.x * 1.6 + (Math.random() - 0.5) * 0.12, 0.1 + Math.random() * 0.28, w.z * 1.6 + (Math.random() - 0.5) * 0.12), r: [Math.random() * 6, Math.random() * 6], w: 2 + Math.random() * 7, s: 0.004 + Math.random() * 0.012, d: Math.random() * 0.25 }); mesh.setColorAt(i, new THREE.Color().setHSL(0.5 + Math.random() * 0.1, 0.9, 0.55 + Math.random() * 0.35));
    }
    this.anchor.add(mesh); sfx('shatter');
    this.fx.push({ t: 0, d: 1.5, up: (k, t) => { q.forEach((b, i) => { const u = Math.max(0, t - b.d); o.position.copy(b.p).addScaledVector(b.v, u * (1.4 - 0.4 * u)); o.rotation.set(b.r[0] + u * b.w, b.r[1] + u * b.w * 0.7, 0); o.scale.setScalar(b.s * (1 - k) ** 0.7); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.instanceMatrix.needsUpdate = true; mesh.material.opacity = 1 - k * k; }, end: () => { mesh.removeFromParent(); mesh.dispose(); geo.dispose(); } });
  }

  // —— 操作 ——
  explode(on = this.exT < 0.5) { if (!this.organ) return; const was = this.exT > 0.5 || this.parts.some((p) => p.userT.lengthSq() > 1e-6); if (on === (this.exT > 0.5) && !(!on && was)) return; this.exT = on ? 1 : 0; if (on) this.fit = this.fitScale(); for (const p of this.parts) p.userT.set(0, 0, 0); sfx(on ? 'burst' : 'gather'); this.onexplode?.(on); }
  zoomTo(s) { const k = clamp(s, 0.35, 5); const stop = k !== s; const a = Math.round(Math.log2(this.scaleT) * 6), b = Math.round(Math.log2(k) * 6); this.scaleT = k; if (a !== b) sfx('tick', k); return stop; }
  rotateBy(dx, dy) { this.yawT += dx * 0.009; this.pitchT = clamp(this.pitchT + dy * 0.007, -1.3, 1.3); }
  fitScale() { // 拆开后整体缩小到刚好让所有部件留在当前画面里（按真实透视投影计算）
    const m = new THREE.Matrix4().makeRotationFromEuler(this.rig.rotation), v = V(), pts = []; let lo = Infinity; this.anchor.updateMatrixWorld(true);
    for (const p of this.parts) { const b = p.mesh.geometry.boundingBox; for (let i = 0; i < 8; i++) { const q = V().set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).add(p.home).applyMatrix4(m); lo = Math.min(lo, q.y); pts.push(q); } }
    for (let k = 1; k > 0.34; k *= 0.93) {
      const S = this.organ.display * this.scaleT * k;
      if (pts.every((q) => { v.copy(q).multiplyScalar(S); v.y += 0.024 - lo * S; this.anchor.localToWorld(v).project(this.e.camera); return v.z < 1 && Math.abs(v.x) < 0.97 && v.y < 0.93 && v.y > -0.74; })) return k;
    }
    return 0.34;
  }

  reset() { this.scaleT = 1; this.yawT = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2; this.pitchT = 0; this.explode(false); this.select(null); }

  ndc(x, y) { const { w, h } = this.e.size(); return new THREE.Vector2((x / w) * 2 - 1, 1 - (y / h) * 2); }
  pick(x, y, r = 0) { // r>0 时在周围多打几条射线，手指更容易选中
    if (!this.placed || !this.parts.length) return null; const list = this.parts.map((p) => p.mesh);
    for (const [ox, oy] of r ? [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] : [[0, 0]]) {
      this.ray.setFromCamera(this.ndc(x + ox, y + oy), this.e.camera); const hits = this.ray.intersectObjects(list, false); if (!hits.length) continue;
      const solid = hits.find((h) => !h.object.material.transparent); // 透明部件后面若有实体，合体状态下仍先选外层
      const h = this.ex > 0.5 && solid && solid.distance - hits[0].distance < 0.01 ? solid : hits[0]; return { part: h.object.userData.part, point: h.point };
    }
    return null;
  }

  near(x, y) { if (!this.placed || !this.group) return false; const c = this.group.getWorldPosition(V()), p = this.toScreen(c); const e = this.toScreen(c.add(V().set(this.radius * this.scale * 1.8 * (1 + this.ex), 0, 0).applyQuaternion(this.e.camera.quaternion))); return Math.hypot(p.x - x, p.y - y) < Math.max(140, Math.hypot(e.x - p.x, e.y - p.y)); }
  toScreen(v) { const { w, h } = this.e.size(), p = v.clone().project(this.e.camera); return { x: (p.x * 0.5 + 0.5) * w, y: (0.5 - p.y * 0.5) * h, z: p.z }; }

  setHover(p) { if (p === this.hover) return; this.hover = p; if (p) sfx('hover'); }
  select(p) { if (p === this.selected) return; this.selected = p; this.onselect?.(p?.def || null); }

  grab(x, y, r) {
    const h = this.pick(x, y, r); if (!h) return false; const n = this.e.camera.getWorldDirection(V());
    this.grabbed = { p: h.part, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, h.point), from: h.point.clone(), user: h.part.userT.clone(), moved: 0 }; this.select(h.part); sfx('grab'); return true;
  }

  drag(x, y) {
    const g = this.grabbed; if (!g) return; this.ray.setFromCamera(this.ndc(x, y), this.e.camera); const q = this.ray.ray.intersectPlane(g.plane, V()); if (!q) return;
    const a = this.group.worldToLocal(g.from.clone()), b = this.group.worldToLocal(q); g.p.userT.copy(g.user).add(b.sub(a)); g.moved = Math.max(g.moved, g.p.userT.distanceTo(g.user));
  }

  release() {
    const g = this.grabbed; if (!g) return; this.grabbed = null; const p = g.p, off = p.home.clone().multiplyScalar(this.exT).add(p.userT);
    if (g.moved > 0.02 && off.length() < 0.13) { p.userT.copy(p.home).multiplyScalar(-this.exT); sfx('snap'); } else if (g.moved > 0.02) sfx('drop'); else p.userT.copy(g.user);
    if (this.exT > 0.5 && this.parts.every((k) => k.home.clone().add(k.userT).lengthSq() < 1e-5 )) { for (const k of this.parts) k.userT.set(0, 0, 0), k.user.set(0, 0, 0); this.ex = this.exT = 0; sfx('place'); this.onexplode?.(false); }
  }

  // —— 每帧 ——
  update(now) {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now; const t = (shared.uTime.value = now / 1000); this.frame++;
    this.fx = this.fx.filter((f) => { f.t += dt; const k = Math.min(1, f.t / f.d); f.up(k, f.t); if (k >= 1) { f.end(); return false; } return true; });
    if (this.reticle.visible) { this.hex.rotation.y = t * 0.8; const s = 1 + 0.04 * Math.sin(t * 4); this.reticle.scale.setScalar(s); }
    this.e.scene.environmentIntensity = damp(this.e.scene.environmentIntensity, 0.55 * clamp(1 + (this.e.mode === 'xr8' ? this.e.light : 0) * 0.35, 0.55, 1.5), 2, dt);
    if (!this.placed || !this.group) return;
    this.reveal = Math.min(this.revealT, this.reveal + dt / 1.15); shared.uReveal.value = this.reveal;
    this.ex = damp(this.ex, this.exT, 5.5, dt); if (Math.abs(this.ex - this.exT) < 0.001) this.ex = this.exT;
    this.scale = damp(this.scale, this.scaleT, 14, dt); this.yaw = damp(this.yaw, this.yawT, 14, dt); this.pitch = damp(this.pitch, this.pitchT, 14, dt);
    let pulse = 1; const calm = 1 - this.ex;
    if (this.alive && calm > 0.02 && this.reveal >= 1) {
      if (this.organ.beat === 'heart') { const T = 0.86, u = (t % T) / T, b = Math.exp(-(((u - 0.12) / 0.06) ** 2)) + 0.55 * Math.exp(-(((u - 0.36) / 0.07) ** 2)); pulse = 1 - 0.035 * b * calm; const n = Math.floor(t / T); if (n !== this.beatT && calm > 0.9) { this.beatT = n; sfx('lub'); } }
      else if (this.organ.beat === 'breath') pulse = 1 + 0.028 * Math.sin(t * 1.5) * calm;
    }
    this.group.scale.setScalar(this.organ.display * pulse); this.rig.scale.setScalar(this.scale * (1 + (this.fit - 1) * this.ex)); this.rig.rotation.set(this.pitch, this.yaw + this.baseYaw, 0, 'XYZ');

    let low = Infinity; const c = V(), S = this.rig.scale.x * this.organ.display, R = new THREE.Matrix4().makeRotationFromEuler(this.rig.rotation).elements;
    for (const p of this.parts) {
      p.user.lerp(p.userT, 1 - Math.exp(-(this.grabbed?.p === p ? 26 : 10) * dt)); const e = clamp(this.ex * (1 + p.delay) - p.delay * (1 - this.ex), 0, 1);
      p.mesh.position.copy(p.home).multiplyScalar(e).add(p.user);
      const on = p === this.grabbed?.p ? 1 : p === this.hover ? 0.75 : p === this.selected ? 0.45 : 0; p.hi = damp(p.hi, on, 12, dt); p.mesh.material.userData.hi.value = p.hi;
      const b = p.mesh.geometry.boundingBox; for (let i = 0; i < 8; i++) { c.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).add(p.mesh.position); low = Math.min(low, R[1] * c.x + R[5] * c.y + R[9] * c.z); }
    }
    // 始终让最低点贴住桌面（拆开时略微浮起）
    this.lift = damp(this.lift, -low * S + 0.004 + 0.02 * this.ex, 12, dt); this.rig.position.y = this.lift;
    const r = this.radius * this.scale; const disc = r * 1.18 * (1 + (this.fit * 1.35 - 1) * this.ex); this.disc.scale.set(disc, 1, disc); this.dash.rotation.y = t * 0.12; this.blob.scale.setScalar(r * 2.5 * (1 + this.ex * 0.6)); this.blob.material.opacity = this.reveal * (0.85 - 0.5 * this.ex);
    const span = Math.max(0.12, r * 2.6 * (1 + this.ex)), sc = this.sun.shadow.camera; if (Math.abs((sc.right || 0) - span) > span * 0.04) { sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 0.01; sc.far = 4 + span; sc.updateProjectionMatrix(); this.sun.position.set(0.35, 1.1, 0.45).multiplyScalar(1 + span * 0.6); }
    this.floor.material.opacity = 0.38 * this.reveal; if (this.frame % 2 === 0) this.tags();
  }

  tags() { // 贪心避让：近的优先，互相重叠就隐藏
    const all = this.labels && this.ex > 0.7, used = [], c = V(), { w, h } = this.e.size(); const rows = [];
    for (const p of this.parts) { const force = p === this.hover || p === this.selected || p === this.grabbed?.p; if (!(all || force) || this.muteTags) { p.el.style.opacity = 0; continue; } c.copy(p.center); p.mesh.localToWorld(c); const s = this.toScreen(c); rows.push({ p, s, force }); }
    rows.sort((a, b) => b.force - a.force || a.s.z - b.s.z);
    for (const { p, s, force } of rows) {
      p.w ||= p.el.offsetWidth || 60; const left = s.x + p.w > w - 4; const box = left ? [s.x - p.w, s.y - 11, s.x + 6, s.y + 11] : [s.x - 6, s.y - 11, s.x + p.w, s.y + 11]; const hit = used.some((u) => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1]); const show = s.z < 1 && s.x > 0 && s.x < w && s.y > 0 && s.y < h && (force || !hit);
      if (show) used.push(box); p.el.style.opacity = show ? 1 : 0; p.el.classList.toggle('on', force); p.el.classList.toggle('left', left); if (show) p.el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)${left ? ' translateX(-100%)' : ''}`;
    }
  }
}

function floatGeometry(src) { // 解量化并烘焙节点变换，方便材质用物体空间坐标、BVH 直接使用
  const g = src.geometry, P = g.attributes.position, N = g.attributes.normal, n = P.count, p = new Float32Array(n * 3), q = new Float32Array(n * 3), v = V(), nm = new THREE.Matrix3().getNormalMatrix(src.matrixWorld);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(src.matrixWorld).toArray(p, i * 3); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(q, i * 3); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.BufferAttribute(q, 3)); o.setIndex(new THREE.BufferAttribute(g.index.array.slice(), 1)); return o;
}
