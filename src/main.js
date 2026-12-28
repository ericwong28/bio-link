import '@fontsource/rajdhani/500.css'; import '@fontsource/rajdhani/600.css'; import './style.css';
import { AREngine } from './ar/engine.js';
import { HandTracker } from './hands/tracker.js';
import { Gestures } from './hands/gestures.js';
import { Stage } from './stage.js';
import { Menu } from './ui/menu.js';
import { icon } from './ui/icons.js';
import { CATEGORIES, ORGANS, organById } from './data/organs.js';
import { sfx, unlock, setMuted, isMuted } from './audio.js';

const $ = (s) => document.querySelector(s);
const engine = new AREngine($('#ar'), $('#cam')); const stage = new Stage(engine, $('#tags')); const tracker = new HandTracker({ numHands: 1 }); const gestures = new Gestures();
const S = { placing: false, twoHands: false, zoom0: 1, drag: null, handSeen: false, menuSeen: false, last: null };

// —— 提示 ——
let hintTimer; function hint(html, ms = 0) { const h = $('#hint'); clearTimeout(hintTimer); if (!html) { h.classList.remove('on'); h.dataset.k = ''; return; } h.innerHTML = html; h.classList.add('on'); if (ms) hintTimer = setTimeout(() => h.classList.remove('on'), ms); }
let zoomTimer; function showZoom() { const z = $('#zoom'); z.textContent = `${Math.round(stage.scaleT * 100)}%`; z.classList.add('on'); clearTimeout(zoomTimer); zoomTimer = setTimeout(() => z.classList.remove('on'), 650); }
stage.onselect = (d) => { const c = $('#card'); c.classList.toggle('on', !!d); if (d) c.innerHTML = `<b>${d.zh}</b><small>${d.en}</small><p>${d.info || ''}</p>`; };
stage.onexplode = () => dock();

// —— 菜单内容 ——
const menu = new Menu($('#menu'), () => [
  ...CATEGORIES.map((c) => ({ ...c, desc: ORGANS.filter((o) => o.cat === c.id).map((o) => o.zh).join('、'), items: ORGANS.filter((o) => o.cat === c.id).map((o) => ({ zh: o.zh, en: o.en, icon: o.icon, meta: `${o.size}<br>可拆 ${o.parts.length} 个部件`, desc: o.desc, run: () => { choose(o.id); } })) })),
  { zh: '设置', en: 'System', icon: 'gear', desc: '显示、声音与手势', items: [
    { zh: stage.labels ? '标签：开' : '标签：关', en: 'Labels', icon: 'tag', desc: '拆开时显示每个部件的名字。', run: () => { stage.labels = !stage.labels; return stage.labels ? '标签：开' : '标签：关'; } },
    { zh: isMuted() ? '声音：关' : '声音：开', en: 'Sound', icon: 'sound', desc: '界面音效与心跳声。', run: () => { setMuted(!isMuted()); return isMuted() ? '声音：关' : '声音：开'; } },
    { zh: S.twoHands ? '双手：开' : '双手：关', en: 'Two hands', icon: 'hands', desc: '手机架在支架上时打开：双手捏合拉开来缩放。会略微增加耗电。', run: () => { S.twoHands = !S.twoHands; tracker.setNumHands(S.twoHands ? 2 : 1); return S.twoHands ? '双手：开' : '双手：关'; } },
    { zh: '换个位置', en: 'Re-place', icon: 'pin', desc: '重新在桌面上选一个点。', run: () => { replace(); } },
    { zh: '手势说明', en: 'Help', icon: 'help', desc: '查看全部手势。', run: () => { help(); } },
  ] },
]);
function openMenu(x, y, cx, lean) { if (S.placing) stopPlacing(); stage.release(); stage.setHover(null); stage.muteTags = true; S.menuSeen = true; hint(''); menu.open(x, y, cx, lean); }
const oldClose = menu.close.bind(menu); menu.close = (s) => { oldClose(s); stage.muteTags = false; dock(); if (!stage.placed && stage.organ && !S.placing) startPlacing(); };

async function choose(id) {
  hint(`正在载入 ${organById(id).zh}…`); const placed = stage.placed;
  try { if (!(await stage.load(id))) return; } catch (e) { console.error(e); sfx('error'); hint('模型载入失败，请检查网络后重试', 3500); return; }
  dock(); if (placed) tips(); else startPlacing();
}
function startPlacing() { if (!stage.organ || menu.isOpen) return; S.placing = true; dock(); }
function stopPlacing() { S.placing = false; stage.reticle.visible = false; }
function replace() { if (!stage.organ) return; stage.unplace(); stage.select(null); startPlacing(); }
function place() { if (!S.placing) return; if (stage.place()) { S.placing = false; dock(); tips(); } else sfx('error'); }
function tips() { hint(S.tipped ? '' : '捏住部件往外拉 · 握拳再张开＝整体拆解', 5200); S.tipped = true; }

// —— 底部工具条（手势之外的保底操作）——
function dock() {
  const d = $('#dock'), has = !!stage.organ; const b = (k, zh, ic, o = '') => `<button data-k="${k}" aria-label="${zh}" ${o}>${icon(ic)}<small>${zh}</small></button>`;
  d.innerHTML = b('menu', '菜单', 'menu') + (S.placing ? b('place', '放置', 'pin', 'class="act"') : b('explode', stage.exT > 0.5 ? '合体' : '拆解', 'burst', stage.placed ? (stage.exT > 0.5 ? 'class="act"' : '') : 'disabled') + b('reset', '复位', 'reset', stage.placed ? '' : 'disabled') + b('move', '移动', 'pin', has ? '' : 'disabled')) + b('help', '手势', 'help');
}
$('#dock').addEventListener('click', (e) => { const k = e.target.closest('button')?.dataset.k; if (!k) return; unlock(); ({ menu: () => (menu.isOpen ? menu.close() : openMenu(innerWidth - 60, innerHeight * 0.4)), place, explode: () => stage.explode(), reset: () => { stage.reset(); showZoom(); }, move: () => { menu.close(true); replace(); }, help })[k]?.(); });
function help() {
  const h = $('#help'); h.innerHTML = `<div><h2>手势说明</h2><dl><dt>手的方向</dt><dd>像平时伸手拿东西那样，手从手机下方伸到镜头前，<b>手背朝着自己</b>，指尖朝前</dd><dt>下划</dt><dd>五指张开，快速向下一划，唤出菜单</dd><dt>指向</dt><dd>食指指着条目停留，或捏一下确认</dd><dt>再划一次</dt><dd>五指张开再向下（或向上）一划，关闭菜单</dd><dt>捏住拖</dt><dd>捏住部件把它拉出来，拖回原位会自动吸附；在模型旁边捏住拖动则旋转</dd><dt>缩放</dt><dd>拇指食指比"L"、其余三指收拢，停一下后张开＝放大，收拢＝缩小</dd><dt>拆 / 合</dt><dd>握拳再张开＝整体拆解；张开再握拳＝合体</dd><dt>触屏</dt><dd>单指旋转、双指缩放、点按查看部件、双击拆解</dd></dl><button>知道了</button></div>`; h.hidden = false;
}
$('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('button')) $('#help').hidden = true; });

// —— 手势 ——
const cur = $('#cursor'), sk = $('#skeleton'), g2 = sk.getContext('2d'); const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]];
function skeleton(hands) {
  const k = Math.min(devicePixelRatio, 2); if (sk.width !== Math.round(innerWidth * k)) { sk.width = Math.round(innerWidth * k); sk.height = Math.round(innerHeight * k); } g2.setTransform(k, 0, 0, k, 0, 0); g2.clearRect(0, 0, innerWidth, innerHeight);
  for (const { px } of hands) { g2.lineWidth = 1.6; g2.strokeStyle = 'rgba(170,235,255,.75)'; for (const b of BONES) { g2.beginPath(); b.forEach((i, n) => g2[n ? 'lineTo' : 'moveTo'](px[i].x, px[i].y)); g2.stroke(); } for (const [i, p] of px.entries()) { g2.fillStyle = i === 8 || i === 4 ? '#ffb648' : '#fff'; g2.beginPath(); g2.arc(p.x, p.y, i === 8 || i === 4 ? 4 : 2.2, 0, 7); g2.fill(); } }
}
function onGesture(e) {
  S.last = e.type; (S.log ||= []).push(e.type);
  switch (e.type) {
    case 'swipeDown': if (!menu.isOpen) openMenu(e.x, e.y, e.cx, e.lean); else if (e.palm) menu.close(); break; // 与参考视频一致：同一动作开/关
    case 'swipeUp': menu.close(); break;
    case 'pinchStart':
      if (menu.isOpen) menu.pinch(); else if (S.placing) { place(); S.drag = null; } else if (stage.grab(e.x, e.y, 16)) S.drag = 'part'; else if (stage.near(e.x, e.y)) { S.drag = 'rotate'; stage.select(null); sfx('grab'); } break;
    case 'pinchMove': if (S.drag === 'part') stage.drag(e.x, e.y); else if (S.drag === 'rotate') stage.rotateBy(e.dx, e.dy); break;
    case 'pinchEnd': if (S.drag === 'part') stage.release(); S.drag = null; break;
    case 'zoomStart': S.zoom0 = stage.scaleT; if (stage.placed && !menu.isOpen) { S.zooming = true; sfx('zoomOn'); showZoom(); } break;
    case 'zoom': if (S.zooming) { stage.zoomTo(S.zoom0 * e.ratio ** (e.hands === 2 ? 1 : 1.15)); showZoom(); } break;
    case 'zoomCancel': if (S.zooming) stage.zoomTo(S.zoom0); S.zooming = false; break;
    case 'zoomEnd': S.zooming = false; break;
    case 'burst': if (!menu.isOpen && stage.placed) stage.explode(true); break;
    case 'gather': if (!menu.isOpen && stage.placed) stage.explode(false); break;
    case 'lost': stage.setHover(null); menu.leave(); break;
  }
}
tracker.onhands = (hands, t) => {
  skeleton(hands); if (hands.length && !S.handSeen) { S.handSeen = true; if (!S.menuSeen) hint('看到你的手了！五指张开，快速<b>向下一划</b>'); }
  for (const e of gestures.update(hands, t)) onGesture(e);
  const a = hands.length && gestures.a; cur.style.opacity = a ? 1 : 0; if (!a) return; const p = gestures.pinch ? a.grab : a.tip; let prog = 0;
  if (menu.isOpen) prog = menu.cursor(a.tip.x, a.tip.y, t);
  else if (stage.placed && !gestures.pinch && !gestures.zoom && a.ext[0] && !a.palm) { if (!S.pickAt || t - S.pickAt > 90) { S.pickAt = t; stage.setHover(stage.pick(p.x, p.y, 10)?.part || null); } } else if (!gestures.pinch) stage.setHover(null);
  cur.style.transform = `translate(${p.x}px,${p.y}px)`; cur.style.setProperty('--p', prog); cur.classList.toggle('pinch', !!gestures.pinch);
};

// —— 触屏 ——
const touches = new Map(); let gesture2 = null, downAt = 0, moved = 0, lastTap = 0;
function bindTouch(c) {
  c.addEventListener('pointerdown', (e) => { unlock(); if (menu.isOpen) { menu.close(); return; } c.setPointerCapture?.(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); downAt = performance.now(); moved = 0; if (touches.size === 2) { const [p, q] = [...touches.values()]; gesture2 = { d: Math.hypot(p.x - q.x, p.y - q.y), a: Math.atan2(q.y - p.y, q.x - p.x), s: stage.scaleT }; } });
  c.addEventListener('pointermove', (e) => { const p = touches.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (!stage.placed) return;
    if (touches.size === 1 && !gesture2 && moved > 6) stage.rotateBy(dx, dy); else if (touches.size === 2 && gesture2) { const [m, n] = [...touches.values()]; const a = Math.atan2(n.y - m.y, n.x - m.x); let da = a - gesture2.a; da = Math.atan2(Math.sin(da), Math.cos(da)); gesture2.a = a; stage.yawT -= da; stage.zoomTo((gesture2.s * Math.hypot(m.x - n.x, m.y - n.y)) / gesture2.d); showZoom(); } });
  const up = (e) => { if (!touches.delete(e.pointerId)) return; if (touches.size === 0) { const tap = !gesture2 && moved < 10 && performance.now() - downAt < 350; gesture2 = null; if (!tap || e.type === 'pointercancel') return; if (S.placing) { stage.aimed = false; stage.aim(e.clientX, e.clientY); place(); return; } const now = performance.now(); if (now - lastTap < 320) { stage.explode(); lastTap = 0; return; } lastTap = now; const h = stage.pick(e.clientX, e.clientY, 8); if (h) sfx('hover'); stage.select(h?.part || null); } };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('wheel', (e) => { e.preventDefault(); if (stage.placed) { stage.zoomTo(stage.scaleT * Math.exp(-e.deltaY * 0.0012)); showZoom(); } }, { passive: false });
}
bindTouch(engine.canvas); engine.oncanvas = bindTouch;
for (const ev of ['gesturestart', 'contextmenu']) addEventListener(ev, (e) => e.preventDefault());

// —— 主循环 ——
let scanHint = '';
engine.onframe = (now) => {
  tracker.feed(engine.video, engine.size());
  if (S.placing && !menu.isOpen) { const ok = stage.aim(innerWidth / 2, innerHeight * 0.52); const h = !ok ? '把镜头往下，对准桌面' : engine.mode === 'xr8' && engine.tracking === 'LIMITED' ? '慢慢左右移动手机，让它认识桌面' : '对准桌面，<b>捏一下</b>或点屏幕放置'; if (h !== scanHint || !$('#hint').classList.contains('on')) hint((scanHint = h)); } else scanHint = '';
  stage.update(now);
};

// —— 启动 ——
const ERR = { camera: '摄像头没有打开。请在浏览器设置里允许此网站使用摄像头，再点一次。', insecure: '浏览器只允许 HTTPS 网页使用摄像头，请用 https:// 地址打开。' };
$('#start').addEventListener('click', async () => {
  const b = $('#start'), st = $('#status'); b.disabled = true; st.className = ''; const say = (t) => { st.textContent = t; };
  try {
    unlock(); sfx('start'); if (!window.isSecureContext) throw Object.assign(new Error(), { code: 'insecure' });
    await AREngine.askMotion().catch(() => { say('没有运动传感器权限，空间锁定会不可用。'); });
    // 必须先加载手势模型再开 SLAM：它初始化时会卡顿 1–2 秒，SLAM 运行中遇到会丢帧、地图错位
    say('正在载入手势识别（首次约 20 MB）…'); if (!tracker.ready) await tracker.init().catch((e) => { console.error('[hands]', e); S.noHands = true; });
    say('正在启动空间追踪…'); await engine.start(); $('#dock').hidden = false; dock();
    $('#gate').classList.add('go'); setTimeout(() => $('#gate').remove(), 1500); navigator.wakeLock?.request('screen').catch(() => {});
    if (S.noHands) hint('这台设备无法运行手势识别，请使用下方按钮', 6000); else hint('另一只手伸到手机前方，<b>手背朝自己</b>，五指张开<b>向下一划</b>');
    if (engine.mode === 'simple' && engine.slamError) setTimeout(() => hint('空间锁定启动失败，已切换为简易模式（走动时模型会跟着动）', 7000), 2500);
    stage.loader.loadAsync(`${import.meta.env.BASE_URL}models/heart.glb`).catch(() => {});
  } catch (e) { console.error(e); st.className = 'err'; say(ERR[e.code] || `启动失败：${e.message || e}`); b.disabled = false; }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { unlock(); navigator.wakeLock?.request('screen').catch(() => {}); } });
engine.onerror = () => hint('空间追踪中断，请刷新页面', 0);
window.__app = { engine, stage, tracker, gestures, menu, S, onGesture, choose, place };
