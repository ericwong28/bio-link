// 合成"手机后置镜头"视角的手：手背朝镜头、从下方伸入、手指朝前。用真实 MediaPipe 识别，输出关键点序列
import * as THREE from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
const W = 480, H = 640; const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); document.body.append(r.domElement);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(64, W / H, 0.01, 10); scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8575, 1.6)); const sun = new THREE.DirectionalLight(0xfff2e0, 2.2); sun.position.set(-0.4, 1, 0.5); scene.add(sun);
{ const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#6f7f86'; g.fillRect(0, 0, 512, 512); let s = 3; const q = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 70; i++) { g.fillStyle = `hsl(${180 + q() * 100} 25% ${25 + q() * 55}%)`; g.fillRect(q() * 512, q() * 512, 10 + q() * 70, 6 + q() * 40); } scene.background = new THREE.CanvasTexture(c); }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = V(1, 0, 0);
const { scene: glb } = await new GLTFLoader().loadAsync('/node_modules/@webxr-input-profiles/assets/dist/profiles/generic-hand/right.glb');
let mesh; const J = {}; glb.traverse((o) => { if (o.isSkinnedMesh) mesh = o; J[o.name] = o; }); mesh.frustumCulled = false; mesh.material = new THREE.MeshStandardMaterial({ color: 0xd6a083, roughness: 0.6, side: THREE.DoubleSide });
const root = new THREE.Group(); scene.add(root); const canon = new THREE.Group(); root.add(canon); canon.add(glb);
// 规范坐标：手指 +Y，手背朝 +Z(镜头)，食指→小指 +X
const B = new THREE.Matrix4().set(0, 0, 1, -0.009, 0, -1, 0, 0.056, 1, 0, 0, -0.03, 0, 0, 0, 1); glb.matrixAutoUpdate = false; glb.matrix.copy(B); root.updateMatrixWorld(true);
const names = Object.keys(J).filter((n) => /wrist|thumb|finger/.test(n)), inv = B.clone().invert(), bind = {}; for (const n of names) { J[n].matrixAutoUpdate = true; bind[n] = B.clone().multiply(J[n].matrix); }
const F = { index: 'index-finger', middle: 'middle-finger', ring: 'ring-finger', pinky: 'pinky-finger' }, SEG = ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.027, 0.3, 8, 20), mesh.material); arm.position.set(0, -0.155, -0.004); root.add(arm);
const pos = (m) => V().setFromMatrixPosition(m); const about = (p, q) => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
function pose({ curl, thumb }) { // curl: 四指弯曲 0–1；thumb: 拇指尖目标(规范坐标)或函数
  const M = { wrist: bind.wrist.clone() };
  Object.keys(F).forEach((f, i) => { let acc = new THREE.Matrix4(); const c = curl[i]; SEG.forEach((s, k) => { const n = `${F[f]}-${s}`; if (k >= 1 && k <= 3) { const a = -[0, 1.35, 1.7, 1.0][k] * c, p = pos(acc.clone().multiply(bind[n])); acc = about(p, new THREE.Quaternion().setFromAxisAngle(X, a)).multiply(acc); } M[n] = acc.clone().multiply(bind[n]); }); });
  const T = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']; T.forEach((n) => (M[n] = bind[n].clone()));
  const goal = typeof thumb === 'function' ? thumb(M) : thumb;
  if (goal) for (let it = 0; it < 30; it++) for (const k of [2, 1, 0]) { const p = pos(M[T[k]]), e = pos(M[T[3]]).sub(p).normalize(), g = goal.clone().sub(p).normalize(), q = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(e, g), k ? 0.25 : 0.5), A = about(p, q); for (let j = k; j < 4; j++) M[T[j]].premultiply(A); }
  for (const n of names) { inv.clone().multiply(M[n]).decompose(J[n].position, J[n].quaternion, J[n].scale); }
}
const lerp = (a, b, k) => a + (b - a) * k, ease = (k) => k * k * (3 - 2 * k), tip = (M) => pos(M['index-finger-tip']);
const near = (gap) => (M) => tip(M).add(V(-gap * 0.75, -gap * 0.6, -0.008)); const tuck = (M) => pos(M['middle-finger-phalanx-intermediate']).add(V(-0.008, 0, -0.012));
const OPEN = { curl: [0.06, 0.04, 0.06, 0.1], thumb: V(-0.075, 0.085, -0.01) }, POINT = { curl: [0.05, 0.85, 0.9, 0.9], thumb: tuck }, FIST = { curl: [0.95, 1, 1, 1], thumb: tuck }, TWO = { curl: [0.05, 0.05, 0.85, 0.9], thumb: tuck };
const L = (gap) => ({ curl: [0.1, 0.85, 0.9, 0.9], thumb: near(gap) }), PINCH = (gap) => ({ curl: [lerp(0.42, 0.18, Math.min(1, gap / 0.07)), 0.3, 0.38, 0.45], thumb: near(gap) });
const mix = (a, b, k) => ({ curl: a.curl.map((v, i) => lerp(v, b.curl[i], k)), thumb: k < 0.5 ? a.thumb : b.thumb });
// 每段动作：t(秒) → { pose, x, y(掌根位置,米), tilt(手指朝前倾角), roll }；基准倾角由 base 变化
const seg = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const CLIPS = {
  swipeArm: { dur: 1.3, want: ['swipeDown'], f: (t, b) => { const k = ease(seg(t, 0.5, 0.75)); return { p: OPEN, y: lerp(-0.01, -0.19, k), tilt: b + 10 * k }; } },
  swipeTwo: { dur: 1.3, want: ['swipeDown'], f: (t, b) => { const k = ease(seg(t, 0.5, 0.75)); return { p: TWO, y: lerp(-0.01, -0.19, k), tilt: b + 10 * k }; } },
  flick: { dur: 1.3, want: ['swipeDown'], f: (t, b) => { const k = ease(seg(t, 0.5, 0.68)); return { p: OPEN, y: lerp(-0.05, -0.085, k), tilt: lerp(b - 15, Math.min(100, b + 55), k) }; } },
  point: { dur: 1.5, want: [], f: (t, b) => ({ p: POINT, x: 0.03 * Math.sin(t * 3), y: -0.08 + 0.02 * Math.sin(t * 2), tilt: b }) },
  pinch: { dur: 1.7, want: ['pinchStart', 'pinchEnd'], f: (t, b) => ({ p: PINCH(t < 0.9 ? lerp(0.06, 0.002, seg(t, 0.4, 0.55)) : lerp(0.002, 0.06, seg(t, 1.3, 1.45))), x: 0.05 * seg(t, 0.65, 1.2), y: -0.07, tilt: b }) },
  zoomIn: { dur: 1.7, want: ['zoomStart'], f: (t, b) => ({ p: L(lerp(0.04, 0.1, seg(t, 0.6, 1.3))), y: -0.08, tilt: b }) },
  zoomOut: { dur: 1.7, want: ['zoomStart'], f: (t, b) => ({ p: L(lerp(0.1, 0.04, seg(t, 0.6, 1.3))), y: -0.08, tilt: b }) },
  burst: { dur: 1.5, want: ['burst'], f: (t, b) => ({ p: mix(FIST, OPEN, ease(seg(t, 0.6, 0.75))), y: -0.07, tilt: b }) },
  gather: { dur: 1.5, want: ['gather'], f: (t, b) => ({ p: mix(OPEN, FIST, ease(seg(t, 0.6, 0.75))), y: -0.07, tilt: b }) },
};
const fs = await FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm'); const lm = await HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: '/public/mp/hand_landmarker.task', delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3 });
const sheet = document.createElement('canvas'), sg = sheet.getContext('2d'); let clock = 1000;
window.run = (tilts, sides = ['R']) => {
  const out = []; const list = Object.keys(CLIPS); sheet.width = 5 * 150; sheet.height = list.length * 200;
  for (const [ci, name] of list.entries()) for (const side of sides) for (const [bi, base] of tilts.entries()) {
    const C = CLIPS[name], frames = []; clock += 2000; const n = Math.round(C.dur * 30); const s = side === 'L' ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const q = C.f(i / 30, base); pose(q.p); root.position.set(s * (0.035 + (q.x || 0)), q.y, -0.34); root.rotation.set((-q.tilt * Math.PI) / 180, 0, s * 0.22, 'ZXY'); root.scale.x = s; r.render(scene, cam);
      const res = lm.detectForVideo(r.domElement, clock + i * 33); const k = 844 / H, ox = (390 - W * k) / 2; // 与 App 相同的 cover 映射 (390×844)
      frames.push({ t: i * 33, side: res.handedness?.[0]?.[0]?.categoryName, hands: res.landmarks.map((p, h) => ({ px: p.map((v) => ({ x: +(v.x * W * k + ox).toFixed(1), y: +(v.y * H * k).toFixed(1) })), world: res.worldLandmarks[h].map((v) => ({ x: +v.x.toFixed(4), y: +v.y.toFixed(4), z: +v.z.toFixed(4) })) })) });
      const pick = [0, 0.38, 0.5, 0.62, 0.95].findIndex((u) => Math.round(u * (n - 1)) === i);
      if (pick >= 0 && bi === (tilts.length >> 1) && side === sides[0]) { sg.drawImage(r.domElement, pick * 150, ci * 200, 150, 200); sg.fillStyle = '#ff0'; for (const p of res.landmarks[0] || []) sg.fillRect(pick * 150 + p.x * 150 - 1, ci * 200 + p.y * 200 - 1, 3, 3); sg.fillStyle = '#fff'; sg.fillText(name, pick * 150 + 4, ci * 200 + 12); }
    }
    out.push({ name, side, tilt: base, want: C.want, frames });
  }
  return { out, sheet: sheet.toDataURL('image/png') };
};
// 只渲染画面，供 ego-app.mjs 当作假摄像头
window.movie = (name, side, base) => { const C = CLIPS[name], s = side === 'L' ? -1 : 1, o = []; for (let i = 0; i < Math.round(C.dur * 30); i++) { const q = C.f(i / 30, base); pose(q.p); root.position.set(s * (0.035 + (q.x || 0)), q.y, -0.34); root.rotation.set((-q.tilt * Math.PI) / 180, 0, s * 0.22, 'ZXY'); root.scale.x = s; r.render(scene, cam); o.push(r.domElement.toDataURL('image/jpeg', 0.92).split(',')[1]); } root.position.y = -5; r.render(scene, cam); const e = r.domElement.toDataURL('image/jpeg', 0.92).split(',')[1]; for (let i = 0; i < 14; i++) o.push(e); return o; };
window.ok = true;
