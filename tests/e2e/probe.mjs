// 诊断：红点在 SLAM 世界坐标里的位置随时间是否稳定；特征点 id 是否持久
import { boot } from './lib.mjs'; import { readFileSync } from 'node:fs'; const t = await boot({ video: 'tests/e2e/out/desk.mjpeg', mobile: true, query: '?ar=xr8' }); const { page, wait } = t;
const src = readFileSync('tests/e2e/drift.mjs', 'utf8'); const setup = src.slice(src.indexOf('await page.evaluate(() => {') + 'await page.evaluate(() => {'.length, src.indexOf("await page.click('#start')")).replace(/\}\);\s*$/, ''); await page.evaluate(new Function(setup));
await page.click('#start'); await page.waitForFunction(() => window.__app.engine.mode === 'xr8', { timeout: 30000 });
// 记录卡顿帧、手势就绪时间、红点世界坐标；第 14 秒放置器官
const rows = await page.evaluate(async () => { const a = window.__app, t0 = performance.now(), T = () => +((performance.now() - t0) / 1000).toFixed(1), rows = [], long = []; let last = performance.now(); const f = a.engine.onframe; a.engine.onframe = (n) => { const d = n - last; last = n; if (d > 120) long.push(`${T()}s:${d | 0}ms`); f(n); };
  let ready = 0, base = null; for (let i = 0; i < 48; i++) { await new Promise((r) => setTimeout(r, 500)); if (!ready && a.tracker.ready) ready = T(); if (i === 26) { a.S.placing = false; await a.stage.load('heart'); const r = red(); a.stage.aimed = false; a.stage.aim(r.x, r.y); a.stage.place(); rows.push(`--- ${T()}s 放置`); } const r = red(), q = r && a.engine.tablePoint(r.x, r.y); if (q) rows.push(`${T()}s [${q.x.toFixed(3)}, ${q.z.toFixed(3)}]${a.stage.placed ? ' err ' + (() => { const p = a.stage.toScreen(a.stage.anchor.position); return Math.hypot(p.x - r.x, p.y - r.y).toFixed(1); })() : ''}`); }
  return { ready, long, rows }; });
console.log('手势就绪', rows.ready, 's  卡顿帧', rows.long.join(' ')); console.log(rows.rows.join('\n')); await t.done(); process.exit(0);
