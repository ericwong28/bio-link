// 每个器官截两张图：合体 / 拆解。参数: 器官 id 列表
import { boot } from './lib.mjs'; const ids = process.argv.slice(2);
const t = await boot({ query: '?ar=simple' }); await t.page.click('#start'); await t.page.waitForFunction(() => window.__app.engine.mode, { timeout: 30000 }); await t.wait(1500);
await t.page.evaluate(() => { document.querySelector('#gate').style.display = 'none'; document.querySelector('#cam').style.filter = 'brightness(0)'; document.body.style.background = '#b9a88f'; document.querySelector('#cam').style.opacity = 0; });
for (const id of ids) {
  const r = await t.page.evaluate(async (id) => { const a = window.__app; a.stage.shatter = () => {}; await a.choose(id); if (!a.stage.placed) { await new Promise((r) => setTimeout(r, 300)); a.place(); } return [a.stage.placed, a.stage.parts.length, a.stage.organ.parts.length]; }, id);
  await t.wait(1900); await t.shot(`g-${id}-a`); await t.page.evaluate(() => window.__app.stage.explode(true)); await t.wait(1500); await t.shot(`g-${id}-b`);
  const fps = await t.page.evaluate(() => new Promise((r) => { let n = 0; const s = performance.now(); const f = () => { n++; performance.now() - s > 500 ? r(Math.round((n * 1000) / (performance.now() - s))) : requestAnimationFrame(f); }; f(); })); console.log(id, r.join('/'), 'fps', fps);
}
const bad = t.logs.filter((l) => /error|warn|PAGEERROR/i.test(l) && !/GPU stall|GL Driver|TensorFlow|INFO/i.test(l)); if (bad.length) console.log([...new Set(bad)].slice(0, 12).join('\n')); await t.done(); process.exit(0);
