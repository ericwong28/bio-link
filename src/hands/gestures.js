// 手势状态机（纯逻辑，无 DOM，便于单测）
// 输入: update(hands, t) ; hands = [{ px: [{x,y}×21] 屏幕像素, world: [{x,y,z}×21] 米 }], t 毫秒
// 输出: 事件 { type, ... }：
//   swipeDown {x,y,lean} / swipeUp   张手快速下划/甩手腕(开关菜单, palm=起手五指张开) / 上划(关闭)
//   pinchStart/pinchMove/pinchEnd    捏合抓取 {x,y,dx,dy}
//   zoomStart/zoom/zoomEnd/zoomCancel  L 形手势(拇指+食指张开,其余收拢)改变开合 {ratio}；双手捏合同样触发
//   burst / gather                   握拳→张开(拆解) / 张开→握拳(合体)
//   lost                             手离开画面

// 后置镜头看到的是手背：拇指和指尖常被手掌挡住，模型给的三维深度不可靠（捏住时三维间距仍显示张开），
// 但画面上的二维位置很准。所以姿势全部用"屏幕二维比例"判断，手心、手背、左右手通用。
export const T = {
  pinchNear: 0.46, pinchDrop: 0.7, pinchArmGap: 0.4, pinchArm: 700, pinchHold: 60, pinchRelease: 0.17,
  zoomHold: 180, zoomGrace: 200, zoomCancelWindow: 200, zoomDead: 0.08, zoomClosed: 0.36,
  swipeWindow: 380, swipeDist: 1.25, swipeCooldown: 800,
  poseHold: 180, poseGrace: 90, unsureMax: 300, burstWindow: 750, burstConfirm: 190, lostAfter: 260,
};

export function analyse(hand) {
  const q = hand.px, d = (a, b) => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y);
  const size = Math.max(d(0, 9), d(5, 17) * 1.25, d(0, 5)) || 1; // 屏幕上的手掌尺寸，兼顾透视压缩
  // 伸展度 = 指尖到手腕 / 指根到手腕：伸直约 1.2–1.8，收拢约 0.5–0.9
  const reach = [[5, 8], [9, 12], [13, 16], [17, 20]].map(([m, t]) => d(t, 0) / (d(m, 0) || 1));
  const rest = (reach[1] + reach[2] + reach[3]) / 3, mean = (reach[0] + rest * 3) / 4;
  const gap = d(4, 8) / size, ext = reach.map((r) => r > 1.1);
  const palm = Math.min(...reach) > 0.98 && mean > 1.22 && gap > 0.5;
  const fist = Math.max(...reach) < 0.98 && mean < 0.84;
  const point = reach[0] > 1.08 && rest < 0.92 && reach[0] - rest > 0.36; // 只有食指伸着
  const thumbOut = Math.min(d(4, 9), d(4, 10)) / size > 0.42;
  // 看手背时模型偶尔把左右手认反：只有"小指"伸着，其实那是食指
  const flipped = reach[3] > 1.15 && Math.max(reach[0], reach[1], reach[2]) < 1.12 && reach[3] - reach[0] > 0.3, tip = q[flipped ? 20 : 8];
  // 比例不可能出现在真手上的帧（认反、关键点乱飞）只用来跟踪位置，不参与姿势判断
  const unsure = flipped || Math.max(...reach) > 2.05 || gap > 1.45 || reach[3] - reach[0] > 0.35;
  return {
    lean: (q[0].x - q[9].x) / size, // 前臂从哪边伸进画面：右手 > 0，左手 < 0
    unsure, gap, reach, rest, ext, fist, palm, point, Lpose: point && thumbOut, size,
    tip: { x: tip.x, y: tip.y }, wrist: { x: q[0].x, y: q[0].y },
    grab: { x: (q[4].x + q[8].x) / 2, y: (q[4].y + q[8].y) / 2 },
    center: { x: (q[0].x + q[5].x + q[17].x) / 3, y: (q[0].y + q[5].y + q[17].y) / 3 },
  };
}

export class Gestures {
  constructor() { this.reset(); }

  reset() {
    this.trail = []; this.pinch = null; this.zoom = null; this.two = null;
    this.Lsince = null; this.Llast = 0; this.lastSwipe = -1e9; this.lastSeen = -1e9; this.present = false;
    this.pose = null; this.poseSince = 0; this.held = null; this.blockPinch = false; this.open = []; this.closing = null; this.a = null; this.lastSure = -1e9; this.Lmove = 0; this.steady = [];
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
    if (a.unsure && t - this.lastSure < T.unsureMax) return ev;
    if (!a.unsure) this.lastSure = t;
    else { this.endAll(emit); return ev; }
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
    const on = A.every((h) => !h.fist && h.gap < (this.two ? 0.5 : 0.3));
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
    const tr = this.trail; tr.push({ t, x: a.tip.x, y: a.tip.y, cx: a.center.x, cy: a.center.y, open: a.ext[0], palm: a.palm, size: a.size, lean: a.lean });
    while (tr.length && t - tr[0].t > T.swipeWindow) tr.shift();
    if (this.pinch || this.zoom || t - this.lastSwipe < T.swipeCooldown || tr.length < 3) return;
    for (const [i, s] of tr.entries()) {
      if (s.size > a.size * 2 || s.size < a.size * 0.5) continue;
      const need = Math.max(a.size, s.size) * T.swipeDist;
      let step = 0; for (let j = i + 1; j < tr.length; j++) step = Math.max(step, Math.abs(tr[j].y - tr[j - 1].y));
      if (step > Math.abs(a.tip.y - s.y) * 0.85 && t - tr[tr.length - 2].t < 60) continue; // 一帧跳到位 = 识别跳点，不是真的划动
      const dy = a.tip.y - s.y, dx = Math.abs(a.tip.x - s.x), cy = a.center.y - s.cy;
      // 整只手下移，或甩手腕（指尖甩到掌心以下）。单纯握拳时指尖停在掌心附近，不算
      const flick = a.tip.y > a.center.y + a.size * 0.3;
      if (s.open && dy > need && (cy > need * 0.35 || flick) && dx < dy * 0.7) {
        this.fired(t); emit('swipeDown', { x: a.tip.x, y: a.tip.y, palm: s.palm, cx: a.center.x, lean: s.lean }); return;
      }
      if (s.palm && a.palm && -dy > need && -cy > need * 0.6 && dx < -dy * 0.7) { this.fired(t); emit('swipeUp'); return; }
    }
  }

  fired(t) { this.lastSwipe = t; this.trail = []; this.held = null; this.poseSince = t; this.Lsince = null; this.open = []; this.closing = null; }

  zoomPose(a, t, emit) {
    if (this.pinch) { this.Lsince = null; return; }
    if (a.Lpose) this.Llast = t;
    if (!this.zoom) {
      if (!a.Lpose || a.gap < T.zoomClosed || t - this.lastSwipe < 350) { if (t - this.Llast > 70 || a.gap < T.zoomClosed) this.Lsince = null; return; }
      if (this.Lsince === null) { this.Lsince = t; this.Lgap = a.gap; this.Lmove = 0; return; }
      if (t - this.Lsince < T.zoomHold) { this.Lgap += (a.gap - this.Lgap) * 0.4; return; }
      // 摆好 L 之后，开合真的变了才算缩放；只是指着东西不会误触
      const k = a.gap / this.Lgap; if (Math.abs(k - 1) < T.zoomDead) { this.Lmove = 0; return; }
      if (++this.Lmove < 2) return; // 连续两帧才算，单帧跳点不算
      this.zoom = { t0: t, gap: this.Lgap * (k > 1 ? 1 + T.zoomDead : 1 - T.zoomDead) }; emit('zoomStart', { hands: 1 });
    }
    if (a.gap < T.zoomClosed) {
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
    if (this.pinch) {
      this.pinch.min = Math.min(this.pinch.min, a.gap);
      if (a.gap > 0.6 || (a.gap > 0.36 && a.gap > this.pinch.min + T.pinchRelease)) { this.pinch = null; this.open = []; emit('pinchEnd'); return; }
      emit('pinchMove', { x: a.grab.x, y: a.grab.y, dx: a.grab.x - this.pinch.x, dy: a.grab.y - this.pinch.y, size: a.size });
      this.pinch.x = a.grab.x; this.pinch.y = a.grab.y; return;
    }
    // 捏合 = 拇指食指的间距相对刚才明显缩短，同时其余手指基本没动（一起收拢的是握拳）
    const o = this.open; while (o.length && t - o[0].t > T.pinchArm) o.shift();
    if (this.blockPinch && a.gap > 0.5) this.blockPinch = false;
    // 参考开度取第二大值：单独一帧的跳点不算
    const ref = o.length > 1 ? o.map((k) => k.gap).sort((x, y) => y - x)[1] : 0, last = o[o.length - 1];
    const near = last && a.gap < T.pinchNear && a.gap < ref * T.pinchDrop && (a.rest > 0.78 || a.rest > last.rest * 0.74) && !(a.fist && last.palm);
    if (this.blockPinch || !near || t - this.lastSwipe < 400) { this.closing = null; // 斜着看时手指被压短，张开的手也像半握：间距稳住好几帧才当作参考
      const st = this.steady; if (st.length && Math.abs(st[0] - a.gap) > 0.06) st.length = 0; st.push(a.gap);
      if (a.gap > T.pinchArmGap && (!a.fist || st.length > 4)) o.push({ t, gap: a.gap, rest: a.rest, palm: o.some((k) => k.palm) || a.palm }); return; }
    this.closing ??= t;
    if (t - this.closing >= T.pinchHold) { this.pinch = { ...a.grab, min: a.gap }; this.held = null; this.closing = null; this.open = []; emit('pinchStart', { ...a.grab, size: a.size }); }
  }

  burst(a, t, emit) {
    const pose = this.pinch || this.zoom ? null : a.fist ? 'fist' : a.palm ? 'palm' : null;
    if (pose) this.poseSeen = t; else if (this.pose && t - this.poseSeen < T.poseGrace && !this.pinch && !this.zoom) return;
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
