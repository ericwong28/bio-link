// 手部关键点追踪：优先在 Worker 里跑 MediaPipe（不阻塞渲染），失败则退回主线程
import { OneEuro } from './gestures.js';

const BASE = new URL(import.meta.env.BASE_URL, location.href).href;
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class HandTracker {
  constructor({ numHands = 1 } = {}) {
    this.conf = +new URLSearchParams(location.search).get('conf') || 0.3; this.numHands = numHands; this.busy = false; this.ready = false; this.filters = []; this.fps = 0; this.lastDone = 0; this.lastVideoTime = -1;
    this.delegate = new URLSearchParams(location.search).get('delegate') || (IOS ? 'CPU' : 'GPU');
  }

  async init() {
    try { await this.initWorker(); this.mode = 'worker'; } catch (e) {
      console.warn('[hands] worker 不可用，改用主线程', e); this.worker?.terminate(); this.worker = null;
      await this.initMain(); this.mode = 'main';
    }
    await this.warmUp(); this.ready = true; console.info('[hands] ready', this.mode, this.delegate);
  }

  initWorker() {
    return new Promise((ok, no) => {
      const w = this.worker = new Worker(`${BASE}hand-worker.js`);
      const timer = setTimeout(() => no(new Error('worker 超时')), 45000);
      w.onerror = (e) => { clearTimeout(timer); no(new Error(e.message || 'worker error')); };
      w.onmessage = ({ data }) => {
        if (data.type === 'ready') { clearTimeout(timer); this.delegate = data.delegate; ok(); }
        else if (data.type === 'fail') { clearTimeout(timer); no(new Error(data.error)); }
        else if (data.type === 'result') this.warmed ? this.warmed() : this.finish(data.result, data.t);
        else if (data.type === 'error') { this.warmed?.(); this.busy = false; console.warn('[hands]', data.error); }
      };
      w.postMessage({ type: 'init', base: BASE, delegate: this.delegate, numHands: this.numHands, conf: this.conf });
    });
  }

  async initMain() {
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const fs = await FilesetResolver.forVisionTasks(`${BASE}mp/wasm`);
    const make = (delegate) => HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: `${BASE}mp/hand_landmarker.task`, delegate }, runningMode: 'VIDEO', numHands: this.numHands, minHandDetectionConfidence: this.conf, minHandPresenceConfidence: this.conf, minTrackingConfidence: this.conf });
    try { this.lm = await make(this.delegate); } catch { this.delegate = 'CPU'; this.lm = await make('CPU'); }
  }

  async warmUp() { // 跑一帧空图，把 GPU 着色器编译的卡顿提前消化掉
    const c = document.createElement('canvas'); c.width = 288; c.height = 384; c.getContext('2d').fillRect(0, 0, 288, 384); const t = performance.now();
    if (!this.worker) { this.lm.detectForVideo(c, t); return; }
    const bmp = await createImageBitmap(c); await new Promise((ok) => { this.warmed = ok; setTimeout(ok, 8000); this.worker.postMessage({ type: 'frame', bmp, t }, [bmp]); }); this.warmed = null;
  }

  setNumHands(n) { this.numHands = n; if (this.worker) this.worker.postMessage({ type: 'options', numHands: n }); else this.lm?.setOptions({ numHands: n }); }

  // 每帧调用；内部限流：上一帧没算完就跳过
  async feed(video, view) {
    if (!this.ready || this.busy || !video || video.readyState < 2 || !video.videoWidth) return;
    if (video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime; this.busy = true;
    const t = performance.now(); this.view = { ...view, vw: video.videoWidth, vh: video.videoHeight };
    try {
      if (this.worker) {
        const k = Math.min(1, 512 / Math.max(video.videoWidth, video.videoHeight));
        const bmp = await createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k) }).catch(() => createImageBitmap(video));
        this.worker.postMessage({ type: 'frame', bmp, t }, [bmp]);
      } else this.finish(this.lm.detectForVideo(video, t), t);
    } catch (e) { this.busy = false; console.warn('[hands] frame', e); }
  }

  finish(res, t) {
    this.busy = false; const now = performance.now();
    this.fps += 0.1 * (1000 / Math.max(1, now - this.lastDone) - this.fps); this.lastDone = now; this.latency = now - t;
    const { w, h, vw, vh } = this.view; const s = Math.max(w / vw, h / vh); // object-fit: cover
    const ox = (w - vw * s) / 2, oy = (h - vh * s) / 2;
    const hands = res.landmarks.map((lm, i) => {
      const f = this.filters[i] ||= Array.from({ length: 42 }, () => new OneEuro());
      return {
        px: lm.map((p, j) => ({ x: f[j * 2].next(p.x * vw * s + ox, t), y: f[j * 2 + 1].next(p.y * vh * s + oy, t) })),
        world: res.worldLandmarks[i],
      };
    });
    this.onhands?.(hands, t);
  }
}
