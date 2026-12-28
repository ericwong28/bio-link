// 手势状态机（纯逻辑，无 DOM，便于单测）
// 输入: update(hands, t) ; hands = [{ px: [{x,y}×21] 屏幕像素, world: [{x,y,z}×21] 米 }], t 毫秒
// 输出: 事件 { type, ... }：
//   swipeDown {x,y} / swipeUp        张手快速下划/甩手腕(开关菜单, palm=起手为张掌) / 上划(关闭)
//   pinchStart/pinchMove/pinchEnd    捏合抓取 {x,y,dx,dy}
//   zoomStart/zoom/zoomEnd/zoomCancel  L 形手势(拇指+食指张开,其余收拢)改变开合 {ratio}；双手捏合同样触发
//   burst / gather                   握拳→张开(拆解) / 张开→握拳(合体)
//   lost                             手离开画面

export const T = {
  pinchOn: 0.24, pinchOff: 0.4,
  zoomHold: 200, zoomGrace: 160, zoomCancelWindow: 450, zoomStartGap: 0.3,
  pinchHold: 45, pinchArm: 900,
  swipeWindow: 380, swipeDist: 1.25, swipeCooldown: 800,
  poseHold: 180, burstWindow: 750, burstConfirm: 190, lostAfter: 260,
};

const sub = (a, b) => [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const dist = (a, b) => len(sub(a, b));
const cosAt = (a, b, c) => { const u = sub(b, a), v = sub(c, b); return (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (len(u) * len(v) || 1); };

export function analyse(hand) {
  const w = hand.world || hand.px; const q = hand.px;
  const scale = Math.max(dist(w[0], w[9]), dist(w[5], w[17]) * 1.25) || 1e-6;
  const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([m, p, t]) => ({
    cos: cosAt(w[m], w[p], w[t]),
    fold: dist(w[t], w[0]) / (dist(w[p], w[0]) || 1e-6),
  }));
  const ext = fingers.map((f) => f.cos > 0.6 && f.fold > 1.08);
  const curl = fingers.map((f) => f.cos < 0.35 || f.fold < 1.0);
  const gap = dist(w[4], w[8]) / scale;
  const thumbOut = Math.min(dist(w[4], w[9]), dist(w[4], w[10])) / scale > 0.42;
  const fist = curl.every(Boolean) && fingers[0].fold < 1.0;
  const palm = ext.every(Boolean) && gap > 0.45;
  const Lpose = !curl[0] && curl[1] && curl[2] && curl[3] && thumbOut && !fist;
  // 屏幕上的手掌尺寸，兼顾透视压缩
  const d2 = (a, b) => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y);
  const size = Math.max(d2(0, 9), d2(5, 17) * 1.25, d2(0, 5));
  return {
    gap, ext, curl, fist, palm, Lpose, size,
    tip: { x: q[8].x, y: q[8].y },
    grab: { x: (q[4].x + q[8].x) / 2, y: (q[4].y + q[8].y) / 2 },
    center: { x: (q[0].x + q[5].x + q[17].x) / 3, y: (q[0].y + q[5].y + q[17].y) / 3 },
  };
}

export class Gestures {
  constructor() { this.reset(); }

  reset() {
    this.trail = []; this.pinch = null; this.zoom = null; this.two = null;
    this.Lsince = null; this.Llast = 0; this.lastSwipe = -1e9; this.lastSeen = -1e9; this.present = false;
    this.pose = null; this.poseSince = 0; this.held = null; this.blockPinch = false; this.armed = -1e9; this.closing = null; this.a = null;
  }

  update(hands, t) {
    const ev = []; const emit = (type, d = {}) => ev.push({ type, t, ...d });
    if (!hands.length) {
      if (this.present && t - this.lastSeen > T.lostAfter) {
        this.endAll(emit); this.present = false; this.trail = []; this.held = null; this.pose = null; this.a = null; emit('lost');
      }
      return ev;
    }
    this.lastSeen = t; this.present = true;
    const A = hands.map(analyse); const a = A[0]; this.a = a;

    if (A.length > 1 && this.twoHands(A, emit)) { this.trail = []; this.held = null; return ev; }
    if (this.two) { this.two = null; emit('zoomEnd'); this.blockPinch = true; }

    this.swipe(a, t, emit);
    this.zoomPose(a, t, emit);
    this.pinching(a, t, emit);
    this.burst(a, t, emit);
    return ev;
  }

  endAll(emit) {
    if (this.pinch) { this.pinch = null; emit('pinchEnd'); }
    if (this.zoom || this.two) { this.zoom = this.two = null; emit('zoomEnd'); }
    this.Lsince = null; this.blockPinch = false;
  }

  twoHands(A, emit) {
    const on = A.every((h) => !h.fist && h.gap < (this.two ? T.pinchOff : T.pinchOn));
    if (!on) return false;
    const d = Math.hypot(A[0].grab.x - A[1].grab.x, A[0].grab.y - A[1].grab.y);
    if (!this.two) {
      if (this.pinch) { this.pinch = null; emit('pinchEnd'); }
      if (this.zoom) { this.zoom = null; emit('zoomEnd'); }
      this.two = { d: Math.max(d, 1) }; emit('zoomStart', { hands: 2 });
    } else emit('zoom', { ratio: d / this.two.d, hands: 2 });
    return true;
  }

  swipe(a, t, emit) {
    const tr = this.trail; tr.push({ t, x: a.tip.x, y: a.tip.y, cx: a.center.x, cy: a.center.y, open: a.ext[0], palm: a.palm });
    while (tr.length && t - tr[0].t > T.swipeWindow) tr.shift();
    if (this.pinch || this.zoom || t - this.lastSwipe < T.swipeCooldown || tr.length < 3) return;
    const need = a.size * T.swipeDist;
    for (const s of tr) {
      const dy = a.tip.y - s.y, dx = Math.abs(a.tip.x - s.x), cy = a.center.y - s.cy;
      // 整只手下移，或甩手腕（指尖甩到掌心以下）。单纯握拳时指尖停在掌心附近，不算
      const flick = a.tip.y > a.center.y + a.size * 0.3;
      if (s.open && dy > need && (cy > need * 0.35 || flick) && dx < dy * 0.7) {
        this.fired(t); emit('swipeDown', { x: a.tip.x, y: a.tip.y, palm: s.palm, cx: a.center.x }); return;
      }
      if (s.palm && a.palm && -dy > need && -cy > need * 0.6 && dx < -dy * 0.7) { this.fired(t); emit('swipeUp'); return; }
    }
  }

  fired(t) { this.lastSwipe = t; this.trail = []; this.held = null; this.poseSince = t; this.Lsince = null; this.armed = -1e9; this.closing = null; }

  zoomPose(a, t, emit) {
    if (this.pinch) { this.Lsince = null; return; }
    if (a.Lpose) this.Llast = t;
    if (!this.zoom) {
      if (!a.Lpose || a.gap < T.zoomStartGap || t - this.lastSwipe < 350) { this.Lsince = null; return; }
      if (this.Lsince === null) { this.Lsince = t; return; }
      if (t - this.Lsince >= T.zoomHold) { this.zoom = { t0: t, gap: a.gap }; emit('zoomStart', { hands: 1 }); }
      return;
    }
    if (a.gap < T.pinchOn) {
      const quick = t - this.zoom.t0 < T.zoomCancelWindow; this.zoom = null; this.Lsince = null;
      // 刚进入缩放就捏住 → 用户其实想抓取；否则是缩到底，松开前不触发抓取
      if (quick) emit('zoomCancel'); else { emit('zoomEnd'); this.blockPinch = true; }
      return;
    }
    if (t - this.Llast > T.zoomGrace) { this.zoom = null; this.Lsince = null; emit('zoomEnd'); return; }
    if (a.Lpose) emit('zoom', { ratio: a.gap / this.zoom.gap, hands: 1 });
  }

  pinching(a, t, emit) {
    if (this.zoom) return;
    if (a.gap > T.pinchOff) this.blockPinch = false;
    // 捏合 = 食指伸着、与拇指分开 → 合拢。半握的手拇指食指本来就挨着，不能算
    if (a.gap > T.pinchOff && a.ext[0]) this.armed = t;
    if (!this.pinch) {
      if (this.blockPinch || a.fist || a.gap >= T.pinchOn || t - this.armed > T.pinchArm) { this.closing = null; return; }
      this.closing ??= t;
      if (t - this.closing >= T.pinchHold) { this.pinch = { ...a.grab }; this.held = null; this.closing = null; emit('pinchStart', { ...a.grab, size: a.size }); }
      return;
    }
    if (a.gap > T.pinchOff || a.fist) { this.pinch = null; emit('pinchEnd'); return; }
    emit('pinchMove', { x: a.grab.x, y: a.grab.y, dx: a.grab.x - this.pinch.x, dy: a.grab.y - this.pinch.y, size: a.size });
    this.pinch = { ...a.grab };
  }

  burst(a, t, emit) {
    const pose = this.pinch || this.zoom ? null : a.fist ? 'fist' : a.palm ? 'palm' : null;
    if (pose !== this.pose) { this.pose = pose; this.poseSince = t; }
    if (!pose) return;
    if (this.held && this.held.pose !== pose) {
      // 新姿势要稳住一小会儿、且手基本没挪位置：排除"抬手准备下划"
      const still = Math.hypot(a.center.x - this.held.x, a.center.y - this.held.y) < a.size * 0.6;
      if (t - this.held.t > T.burstWindow || t - this.lastSwipe < 600 || !still) this.held = null;
      else if (t - this.poseSince >= T.burstConfirm) { this.held = { pose, t, ...a.center }; emit(pose === 'palm' ? 'burst' : 'gather'); }
      return;
    }
    if (t - this.poseSince >= T.poseHold) this.held = { pose, t, ...a.center };
  }
}

// One-Euro 滤波：静止时稳、快速移动时跟手
export class OneEuro {
  constructor(min = 1.4, beta = 0.012) { this.min = min; this.beta = beta; this.x = null; this.dx = 0; this.t = 0; }
  static k(fc, dt) { const r = 2 * Math.PI * fc * dt; return r / (r + 1); }
  next(v, t) {
    if (this.x === null || t - this.t > 300) { this.x = v; this.dx = 0; this.t = t; return v; }
    const dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    this.dx += OneEuro.k(1, dt) * ((v - this.x) / dt - this.dx);
    this.x += OneEuro.k(this.min + this.beta * Math.abs(this.dx), dt) * (v - this.x);
    return this.x;
  }
}
