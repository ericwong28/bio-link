import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Gestures, OneEuro, analyse } from '../../src/hands/gestures.js';

// 合成手：手腕在原点、手指朝上(-y)。curl[i]=true 表示弯曲；gap=拇指与食指尖距离(米)
function hand({ x = 200, y = 400, curl = [0, 0, 0, 0], gap = 0.09, thumbTucked = false, k = 1000 } = {}) {
  const w = Array(21).fill(0).map(() => ({ x: 0, y: 0, z: 0 }));
  [-0.03, -0.01, 0.01, 0.03].forEach((fx, i) => {
    const b = 5 + i * 4;
    w[b] = { x: fx, y: -0.09, z: 0 }; w[b + 1] = { x: fx, y: -0.125, z: 0 };
    if (curl[i]) { w[b + 2] = { x: fx, y: -0.11, z: 0.025 }; w[b + 3] = { x: fx, y: -0.08, z: 0.02 }; }
    else { w[b + 2] = { x: fx, y: -0.15, z: 0 }; w[b + 3] = { x: fx, y: -0.17, z: 0 }; }
  });
  w[1] = { x: -0.03, y: -0.02, z: 0 }; w[2] = { x: -0.05, y: -0.045, z: 0 }; w[3] = { x: -0.065, y: -0.07, z: 0 };
  const tip = w[8];
  w[4] = thumbTucked ? { x: -0.005, y: -0.1, z: 0.03 } : { x: tip.x - gap * 0.8, y: tip.y + gap * 0.6, z: 0 };
  return { world: w, px: w.map((p) => ({ x: x + p.x * k, y: y + p.y * k })) };
}
const PALM = {}, FIST = { curl: [1, 1, 1, 1], thumbTucked: true }, L = { curl: [0, 1, 1, 1] };
function run(g, frames, t0 = 0, dt = 33) { const out = []; frames.forEach((f, i) => out.push(...g.update(f ? [].concat(f) : [], t0 + i * dt))); return out.map((e) => e); }
const types = (e) => e.map((x) => x.type);
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('姿势分类', () => {
  assert.ok(analyse(hand(PALM)).palm); assert.ok(analyse(hand(FIST)).fist);
  assert.ok(analyse(hand({ ...L, gap: 0.06 })).Lpose); assert.ok(!analyse(hand(PALM)).Lpose);
  assert.ok(!analyse(hand({ gap: 0.01 })).fist);
});
test('张手快速下划 → 只触发一次 swipeDown', () => {
  const e = types(run(new Gestures(), [...rep(5, () => hand({ y: 250 })), ...rep(6, (i) => hand({ y: 250 + i * 40 })), ...rep(8, () => hand({ y: 450 }))]));
  assert.equal(e.filter((x) => x === 'swipeDown').length, 1);
});
test('慢慢下移不触发菜单', () => assert.ok(!types(run(new Gestures(), rep(60, (i) => hand({ y: 250 + i * 6 })))).includes('swipeDown')));
test('横划不触发菜单', () => assert.ok(!types(run(new Gestures(), rep(12, (i) => hand({ x: 100 + i * 40, y: 300 + i * 8 })))).includes('swipeDown')));
test('下划途中短暂丢失追踪仍能触发', () => {
  const e = types(run(new Gestures(), [...rep(5, () => hand({ y: 250 })), null, null, ...rep(3, (i) => hand({ y: 440 + i * 10 }))]));
  assert.ok(e.includes('swipeDown'));
});
test('张手上划 → swipeUp', () => assert.ok(types(run(new Gestures(), [...rep(4, () => hand({ y: 500 })), ...rep(6, (i) => hand({ y: 500 - i * 45 }))])).includes('swipeUp')));
test('捏合 → 拖动 → 松开', () => {
  const e = run(new Gestures(), [...rep(3, () => hand({ gap: 0.07 })), ...rep(3, () => hand({ gap: 0.01 })), ...rep(5, (i) => hand({ gap: 0.01, x: 200 + i * 10 })), ...rep(2, () => hand({ gap: 0.07 }))]);
  assert.deepEqual([...new Set(types(e))], ['pinchStart', 'pinchMove', 'pinchEnd']);
  assert.ok(Math.abs(e.filter((x) => x.type === 'pinchMove').reduce((s, x) => s + x.dx, 0) - 40) < 1e-6);
});
test('L 手势张开 → 放大，且不会误触发抓取', () => {
  const e = run(new Gestures(), [...rep(10, () => hand({ ...L, gap: 0.045 })), ...rep(10, (i) => hand({ ...L, gap: 0.045 + i * 0.006 }))]);
  assert.ok(types(e).includes('zoomStart')); assert.ok(e.filter((x) => x.type === 'zoom').at(-1).ratio > 1.8); assert.ok(!types(e).includes('pinchStart'));
});
test('L 手势收拢 → 缩小，到底后不立即抓取', () => {
  const e = run(new Gestures(), [...rep(9, () => hand({ ...L, gap: 0.09 })), ...rep(17, (i) => hand({ ...L, gap: Math.max(0.012, 0.09 - i * 0.005) })), ...rep(4, () => hand({ ...L, gap: 0.012 }))]);
  assert.ok(e.filter((x) => x.type === 'zoom').at(-1).ratio < 0.5); assert.ok(types(e).includes('zoomEnd')); assert.ok(!types(e).includes('pinchStart'));
});
test('刚进入缩放就快速捏住 → 取消缩放并抓取', () => {
  const e = types(run(new Gestures(), [...rep(11, () => hand({ ...L, gap: 0.07 })), ...rep(5, () => hand({ ...L, gap: 0.01 }))]));
  assert.ok(e.includes('zoomCancel')); assert.ok(e.indexOf('pinchStart') > e.indexOf('zoomCancel') || e.includes('pinchStart'));
});
test('食指指点（拇指收起）不会进入缩放', () => assert.ok(!types(run(new Gestures(), rep(20, () => hand({ ...L, thumbTucked: true })))).includes('zoomStart')));
test('握拳→张开 = 拆解；张开→握拳 = 合体', () => {
  assert.ok(types(run(new Gestures(), [...rep(9, () => hand(FIST)), ...rep(9, () => hand(PALM))])).includes('burst'));
  assert.ok(types(run(new Gestures(), [...rep(9, () => hand(PALM)), ...rep(9, () => hand(FIST))])).includes('gather'));
});
test('下划后手变成握拳不会误触发合体', () => {
  const e = types(run(new Gestures(), [...rep(8, () => hand({ y: 250 })), ...rep(6, (i) => hand({ y: 250 + i * 45 })), ...rep(8, () => hand({ ...FIST, y: 480 }))]));
  assert.ok(e.includes('swipeDown')); assert.ok(!e.includes('gather'));
});
test('双手捏合拉开 → 放大', () => {
  const two = (d) => [hand({ x: 200 - d, gap: 0.01 }), hand({ x: 200 + d, gap: 0.01 })];
  const g = new Gestures(); const e = []; for (let i = 0; i < 10; i++) e.push(...g.update(two(50 + i * 10), i * 33));
  assert.ok(types(e).includes('zoomStart')); assert.ok(Math.abs(e.at(-1).ratio - 2.8) < 0.01);
});
test('手消失时收尾', () => {
  const e = types(run(new Gestures(), [...rep(3, () => hand({ gap: 0.07 })), ...rep(4, () => hand({ gap: 0.01 })), ...rep(12, () => null)]));
  assert.deepEqual(e.slice(-2), ['pinchEnd', 'lost']);
});
test('OneEuro 静止去抖', () => {
  const f = new OneEuro(); let v; for (let i = 0; i < 60; i++) v = f.next(100 + (i % 2 ? 2 : -2), i * 33); assert.ok(Math.abs(v - 100) < 1);
});
test('快速握拳不会误触发菜单', () => assert.ok(!types(run(new Gestures(), [...rep(9, () => hand(PALM)), ...rep(6, () => hand(FIST))])).includes('swipeDown')));
test('半握的手（没有先张开）不会误触发捏合', () => assert.ok(!types(run(new Gestures(), rep(20, () => hand({ gap: 0.01 })))).includes('pinchStart')));
test('真人录像回放：每次甩手都唤出菜单，没有误触', () => {
  const rec = JSON.parse(readFileSync(new URL('../fixtures/swipe.json', import.meta.url))); const g = new Gestures(); const e = [];
  for (const f of rec) e.push(...g.update(f.hands, f.t)); const t0 = rec[0].t; const downs = e.filter((x) => x.type === 'swipeDown');
  console.log(e.filter((x) => !/Move|^zoom$/.test(x.type)).map((x) => `${((x.t - t0) / 1000).toFixed(2)}s ${x.type}`).join(' | '));
  assert.equal(downs.length, 4, `只触发了 ${downs.length} 次`); assert.ok(!e.some((x) => ['gather', 'burst', 'zoomStart'].includes(x.type)));
});
