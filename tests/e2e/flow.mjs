// 合成手势走完整流程（不依赖摄像头画面）
import { boot } from './lib.mjs'; import assert from 'node:assert/strict';
const t = await boot({ query: '?ar=simple' }); const { page, wait } = t; await page.click('#start'); await page.waitForFunction(() => window.__app.tracker.ready && window.__app.engine.mode, { timeout: 40000 }); await wait(1600);
await page.evaluate(() => {
  const a = window.__app; a.tracker.feed = async () => {}; document.querySelector('#cam').style.opacity = 0; document.body.style.background = '#b9a88f';
  // tip = 食指尖目标位置(像素)；世界坐标为右手、指尖朝上
  window.hand = ({ x, y, curl = [0, 0, 0, 0], gap = 0.09, tuck = false, k = 900 }) => {
    const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    [-0.03, -0.01, 0.01, 0.03].forEach((fx, i) => { const b = 5 + i * 4; w[b] = { x: fx, y: -0.09, z: 0 }; w[b + 1] = { x: fx, y: -0.125, z: 0 }; w[b + 2] = curl[i] ? { x: fx, y: -0.11, z: 0.025 } : { x: fx, y: -0.15, z: 0 }; w[b + 3] = curl[i] ? { x: fx, y: -0.08, z: 0.02 } : { x: fx, y: -0.17, z: 0 }; });
    w[1] = { x: -0.03, y: -0.02, z: 0 }; w[2] = { x: -0.05, y: -0.045, z: 0 }; w[3] = { x: -0.065, y: -0.07, z: 0 }; w[4] = tuck ? { x: -0.005, y: -0.1, z: 0.03 } : { x: w[8].x - gap * 0.8, y: w[8].y + gap * 0.6, z: 0 };
    const rx = gap < 0.02 ? (w[4].x + w[8].x) / 2 : w[8].x, ry = gap < 0.02 ? (w[4].y + w[8].y) / 2 : w[8].y; return { world: w, px: w.map((p) => ({ x: x + (p.x - rx) * k, y: y + (p.y - ry) * k })) };
  };
  window.play = async (fr) => { for (const f of fr) { a.tracker.onhands(f ? [].concat(f).map(window.hand) : [], performance.now()); await new Promise((r) => setTimeout(r, 30)); } };
  window.rep = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / (n - 1 || 1)));
});
const st = () => page.evaluate(() => { const { stage: s, menu: m, S } = window.__app; return { menu: m.isOpen, placed: s.placed, placing: S.placing, organ: s.organ?.id, ex: +s.ex.toFixed(2), exT: s.exT, scale: +s.scaleT.toFixed(2), sel: s.selected?.def.id, yaw: +s.yawT.toFixed(2), log: S.log.slice(-6).join(',') }; });
const step = async (name, fn, check) => { await fn(); const s = await st(); let ok = true; try { check(s); } catch (e) { ok = false; process.exitCode = 1; console.log('   ', e.message.split('\n')[0]); } console.log(ok ? '✔' : '✖', name, ok ? '' : JSON.stringify(s)); };
const P = { curl: [0, 1, 1, 1], tuck: true };

await step('张手下划唤出菜单', () => page.evaluate(() => play([...rep(5, () => ({ x: 300, y: 200 })), ...rep(5, (i, k) => ({ x: 300, y: 200 + k * 260 })), ...rep(16, () => ({ x: 385, y: 640, curl: [0, 1, 1, 1], tuck: true }))])), (s) => assert.ok(s.menu));
await t.shot('f1-menu');
const center = (sel, i) => page.evaluate((sel, i) => { const r = document.querySelectorAll(sel)[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel, i);
const c1 = await center('.main .row', 1);
await step('指向"循环呼吸"停留展开子菜单', () => page.evaluate((c, P) => play(rep(26, () => ({ ...c, ...P }))), c1, P), (s) => assert.ok(s.menu)); await wait(350); await t.shot('f2-sub');
const n = await page.$$eval('.sub .row', (r) => r.map((x) => x.textContent)); console.log('   子菜单:', n.join(' | '));
const c2 = await center('.sub .row', 0);
await step('指向"心脏"并捏合确认', async () => { await page.evaluate((c, P) => play([...rep(10, () => ({ ...c, ...P })), ...rep(3, () => ({ ...c, curl: [0, 1, 1, 1], gap: 0.05 })), ...rep(5, () => ({ ...c, curl: [0, 1, 1, 1], gap: 0.01 })), ...rep(4, () => ({ ...c, curl: [0, 0, 1, 1], gap: 0.06 }))]), c2, P); await wait(1200); }, (s) => { assert.equal(s.organ, 'heart'); assert.ok(!s.menu); assert.ok(s.placing); });
await t.shot('f3-place');
await step('捏一下放到桌面', async () => { await page.evaluate(() => play([...rep(4, () => ({ x: 200, y: 600, gap: 0.08 })), ...rep(4, () => ({ x: 200, y: 600, gap: 0.01 })), ...rep(4, () => ({ x: 200, y: 600, gap: 0.08 }))])); await wait(300); await t.shot('f4-appear'); await wait(1400); }, (s) => assert.ok(s.placed));
const scr = (id) => page.evaluate((id) => { const s = window.__app.stage; for (let y = 200; y < 700; y += 6) for (let x = 40; x < 350; x += 6) if (s.pick(x, y)?.part.def.id === id) { let x2 = x; while (s.pick(x2 + 6, y)?.part.def.id === id) x2 += 6; if (x2 - x > 24) return { x: (x + x2) / 2, y: y + 6 }; } return null; }, id);
const rv = await scr('rv');
await step('捏住右心室拖出来', async () => { await page.evaluate((c) => play([...rep(5, () => ({ ...c, gap: 0.07 })), ...rep(4, () => ({ ...c, gap: 0.01 })), ...rep(12, (i, k) => ({ x: c.x - 90 * k, y: c.y + 60 * k, gap: 0.01 }))]), rv); await wait(250); await t.shot('f5-grab'); }, (s) => assert.equal(s.sel, 'rv'));
await step('拖回原位自动吸附', async () => { await page.evaluate((c) => play([...rep(12, (i, k) => ({ x: c.x - 90 * (1 - k) + 6, y: c.y + 60 * (1 - k), gap: 0.01 })), ...rep(4, () => ({ ...c, gap: 0.08 }))]), rv); }, () => {});
console.log('    右心室偏移:', await page.evaluate(() => window.__app.stage.parts.find((p) => p.def.id === 'rv').userT.length().toFixed(4)));
const L = { curl: [0, 1, 1, 1] };
await step('L 手势放大', () => page.evaluate((L) => play([...rep(10, () => ({ x: 200, y: 300, ...L, gap: 0.045 })), ...rep(12, (i, k) => ({ x: 200, y: 300, ...L, gap: 0.045 + 0.045 * k })), ...rep(10, () => null)]), L), (s) => assert.ok(s.scale > 1.6)); await wait(300); await t.shot('f6-zoom');
await step('L 手势缩小', () => page.evaluate((L) => play([...rep(10, () => ({ x: 200, y: 300, ...L, gap: 0.09 })), ...rep(12, (i, k) => ({ x: 200, y: 300, ...L, gap: 0.09 - 0.045 * k })), ...rep(10, () => null)]), L), (s) => assert.ok(s.scale < 1.3));
await step('握拳→张开 = 拆解', async () => { await page.evaluate(() => play([...rep(9, () => ({ x: 200, y: 300, curl: [1, 1, 1, 1], tuck: true })), ...rep(10, () => ({ x: 200, y: 220 })), ...rep(10, () => null)])); await wait(1200); }, (s) => assert.equal(s.exT, 1)); await t.shot('f7-burst');
await step('张开→握拳 = 合体', async () => { await page.evaluate(() => play([...rep(9, () => ({ x: 200, y: 220 })), ...rep(10, () => ({ x: 200, y: 300, curl: [1, 1, 1, 1], tuck: true })), ...rep(10, () => null)])); await wait(900); }, (s) => assert.equal(s.exT, 0));
await step('模型旁边捏住拖动 = 旋转', () => page.evaluate(() => play([...rep(5, () => ({ x: 60, y: 420, gap: 0.07 })), ...rep(4, () => ({ x: 60, y: 420, gap: 0.01 })), ...rep(10, (i, k) => ({ x: 60 + 100 * k, y: 420, gap: 0.01 })), ...rep(3, () => ({ x: 160, y: 420, gap: 0.08 })), ...rep(10, () => null)])), (s) => assert.ok(Math.abs(s.yaw) > 0.4));
await step('换器官：旧模型碎裂', async () => { page.evaluate(() => window.__app.choose('brain')); await wait(500); await t.shot('f8-shatter'); await wait(1500); }, (s) => assert.equal(s.organ, 'brain'));
await step('触屏双击拆解', async () => { await page.mouse.click(195, 420); await wait(90); await page.mouse.click(195, 420); await wait(300); }, (s) => assert.equal(s.exT, 1));
const bad = t.logs.filter((l) => /^(error|warn)|PAGEERROR/i.test(l) && !/GPU stall|GL Driver|TensorFlow/i.test(l)); if (bad.length) console.log([...new Set(bad)].slice(0, 12).join('\n')); await t.done(); process.exit();
