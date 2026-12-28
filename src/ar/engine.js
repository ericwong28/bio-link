// AR 后端：
//   xr8    — 8th Wall SLAM，iOS Safari / Android Chrome 都有真正的 6DoF 空间锁定
//   simple — 桌面浏览器或 SLAM 不可用时：摄像头画面 + 陀螺仪（只有转动，没有平移）
import * as THREE from 'three';

const BASE = import.meta.env.BASE_URL;
export const EYE = 0.45; // 相机起始高度：桌面 y=0，世界单位 ≈ 米
const loadScript = (src, attrs = {}) => new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = src; s.async = true; for (const k in attrs) s.setAttribute(k, attrs[k]);
  s.onload = ok; s.onerror = () => no(new Error(`无法加载 ${src}`)); document.head.append(s);
});
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class AREngine {
  constructor(canvas, video) {
    this.canvas = canvas; this.fallbackVideo = video; this.video = null;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 50);
    this.camera.position.set(0, EYE, 0.42); this.camera.lookAt(0, 0.05, 0);
    this.tracking = 'INIT'; this.light = 1; this.onframe = null; this.dpr = Math.min(devicePixelRatio || 1, 2);
    addEventListener('resize', () => this.resize());
  }

  static async askMotion() { // iOS 必须在点击回调里请求
    for (const E of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
      if (E?.requestPermission) { const r = await E.requestPermission().catch(() => 'denied'); if (r !== 'granted') throw new Error('MOTION_DENIED'); }
    }
  }

  async start() {
    const want = new URLSearchParams(location.search).get('ar');
    if (want !== 'simple' && (want === 'xr8' || isMobile())) {
      try { await this.startXR8(); this.mode = 'xr8'; return; } catch (e) {
        if (e.code === 'camera') { this.replaceCanvas(); throw e; } // 清理现场，用户授权后可再点一次
        console.warn('[ar] SLAM 启动失败，改用简易模式', e); this.slamError = String(e.message || e); this.replaceCanvas();
      }
    }
    await this.startSimple(); this.mode = 'simple';
  }

  replaceCanvas() { // 同一个 canvas 不能换 GL 上下文属性
    try { window.XR8?.stop(); window.XR8?.clearCameraPipelineModules(); } catch { /* 引擎未启动 */ }
    this.renderer?.dispose(); this.renderer = null; const c = this.canvas.cloneNode(); this.canvas.replaceWith(c); this.canvas = c; this.oncanvas?.(c);
  }

  makeRenderer(opts) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance', ...opts });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; this.onrenderer?.(r); return r;
  }

  size() { return { w: innerWidth, h: innerHeight }; }

  resize() {
    const { w, h } = this.size();
    if (this.mode === 'xr8' || this.xrRunning) { this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr); return; }
    if (!this.renderer) return; this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.fov = w < h ? 66 : 48; this.camera.updateProjectionMatrix();
  }

  async startXR8() {
    if (!window.XR8) {
      const ready = new Promise((ok) => window.addEventListener('xrloaded', ok, { once: true }));
      await loadScript(`${BASE}xr/xr.js`, { 'data-preload-chunks': 'slam' });
      if (!window.XR8) await Promise.race([ready, new Promise((_, no) => setTimeout(() => no(new Error('SLAM 引擎加载超时')), 30000))]);
    }
    const XR8 = window.XR8; if (XR8.loadChunk) await XR8.loadChunk('slam');
    const cam = this.camera; cam.position.set(0, EYE, 0); cam.rotation.set(-0.7, 0, 0); cam.updateMatrixWorld();
    const origin = { origin: { x: 0, y: EYE, z: 0 }, facing: { w: cam.quaternion.w, x: cam.quaternion.x, y: cam.quaternion.y, z: cam.quaternion.z } };
    this.canvas.width = Math.round(innerWidth * this.dpr); this.canvas.height = Math.round(innerHeight * this.dpr); this.xrRunning = true;
    XR8.XrController.configure({ disableWorldTracking: false, enableLighting: true, scale: 'responsive' });
    await new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error('SLAM 启动超时')), 40000); let started = false;
      const fail = (e, code) => { clearTimeout(timer); const err = e instanceof Error ? e : new Error(String(e?.message || e)); if (code) err.code = code; if (started) { console.error('[xr8]', err); this.onerror?.(err); } else { this.xrRunning = false; no(err); } };
      const sync = (w, h) => XR8.XrController.updateCameraProjectionMatrix({ ...origin, cam: { pixelRectWidth: w, pixelRectHeight: h, nearClipPlane: 0.01, farClipPlane: 50 } });
      XR8.addCameraPipelineModules([
        XR8.GlTextureRenderer.pipelineModule(),
        XR8.XrController.pipelineModule(),
        {
          name: 'biology-three',
          onCameraStatusChange: ({ status, video }) => {
            if (video) this.video = video;
            if (status === 'failed') fail(new Error('无法打开摄像头'), 'camera');
          },
          onStart: ({ canvasWidth, canvasHeight, GLctx }) => {
            const r = this.makeRenderer({ context: GLctx, alpha: false }); r.autoClear = false; r.setPixelRatio(1); r.setSize(canvasWidth, canvasHeight, false); sync(canvasWidth, canvasHeight);
          },
          onCanvasSizeChange: ({ canvasWidth, canvasHeight }) => { if (this.renderer) { this.renderer.setSize(canvasWidth, canvasHeight, false); sync(canvasWidth, canvasHeight); } },
          onUpdate: ({ processCpuResult }) => {
            const R = processCpuResult.reality; if (!R) return; const { rotation: q, position: p, intrinsics, lighting, trackingStatus } = R;
            if (intrinsics) { cam.projectionMatrix.fromArray(intrinsics); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); }
            if (q) cam.quaternion.set(q.x, q.y, q.z, q.w); if (p) cam.position.set(p.x, p.y, p.z); cam.updateMatrixWorld();
            if (trackingStatus) this.tracking = trackingStatus; if (lighting) this.light = lighting.exposure ?? this.light;
            if (!started) { started = true; clearTimeout(timer); ok(); }
          },
          onRender: () => { const r = this.renderer; if (!r) return; this.onframe?.(performance.now()); r.resetState(); r.clearDepth(); r.render(this.scene, cam); r.resetState(); },
          onException: (e) => fail(e),
        },
      ]);
      try { XR8.run({ canvas: this.canvas, allowedDevices: XR8.XrConfig.device().MOBILE_AND_HEADSETS, cameraConfig: { direction: XR8.XrConfig.camera().BACK }, glContextConfig: { alpha: false, antialias: true, preserveDrawingBuffer: false } }); } catch (e) { fail(e); }
    });
  }

  async startSimple() {
    let stream; const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('INSECURE'), { code: 'insecure' });
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...size } }); } catch (e) { throw Object.assign(e, { code: 'camera' }); }
    const v = this.video = this.fallbackVideo; v.srcObject = stream; v.hidden = false; await v.play();
    this.makeRenderer({ alpha: true }); this.resize(); this.tracking = 'NORMAL'; this.camera.position.set(0, EYE, 0.42); this.camera.lookAt(0, 0.05, 0);
    const gyro = isMobile(); if (gyro) this.gyro();
    const loop = (t) => { this.onframe?.(t); this.renderer.render(this.scene, this.camera); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }

  gyro() { // 3DoF：以首帧朝向为基准
    const q0 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), z = new THREE.Vector3(0, 0, 1), e = new THREE.Euler(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(); const D = Math.PI / 180; let yaw0 = null;
    addEventListener('deviceorientation', (o) => {
      if (o.beta === null) return; e.set(o.beta * D, o.alpha * D, -o.gamma * D, 'YXZ'); q.setFromEuler(e).multiply(q0).multiply(qs.setFromAxisAngle(z, -(screen.orientation?.angle || 0) * D));
      if (yaw0 === null) yaw0 = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
      this.camera.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw0).multiply(q);
    });
  }

  recenter() { if (this.mode === 'xr8') window.XR8.XrController.recenter(); }

  // 屏幕像素 → 桌面(y=0)交点；看向地平线以上时返回 null
  tablePoint(x, y, out = new THREE.Vector3()) {
    const { w, h } = this.size(); const n = new THREE.Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    if (n.y > -0.06) return null; const k = -this.camera.position.y / n.y; if (k < 0 || k > 4) return null; return out.copy(this.camera.position).addScaledVector(n, k).setY(0);
  }
}
