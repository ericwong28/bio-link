// 用真人手势视频当摄像头，验证：识别 → 下划唤出菜单
import { boot } from './lib.mjs';
const t = await boot({ video: 'tests/e2e/out/hand.mjpeg' });
await t.shot('0-gate'); await t.page.click('#start');
await t.page.waitForFunction(() => window.__app.tracker.ready, { timeout: 40000 }).catch(() => {});
await t.page.evaluate(() => { window.__opens = 0; const m = window.__app.menu, o = m.open.bind(m); m.open = (...a) => { window.__opens++; o(...a); }; });
let shots = 0; for (let i = 0; i < 90; i++) { await t.wait(200); const s = await t.page.evaluate(() => [window.__app.menu.isOpen, window.__opens]); if (s[0] && shots < 4) { await t.wait(shots * 250); await t.shot(`1-menu-${shots++}`); } if (s[1] >= 2 && shots >= 4) break; }
console.log(await t.page.evaluate(() => { const a = window.__app, c = {}; for (const e of a.S.log || []) c[e] = (c[e] || 0) + 1; return { opens: window.__opens, mode: a.engine.mode, hands: a.tracker.mode, delegate: a.tracker.delegate, fps: a.tracker.fps.toFixed(1), latency: a.tracker.latency?.toFixed(0), events: c }; }));
console.log(t.logs.filter((l) => !/INFO|W0000|I0000/.test(l)).slice(0, 25).join('\n')); await t.done(); process.exit(0);
