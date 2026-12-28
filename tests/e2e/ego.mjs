// 生成后置镜头(手背)手势数据 → tests/fixtures/ego.json
import puppeteer from 'puppeteer-core'; import { createServer } from 'vite'; import { writeFileSync } from 'node:fs';
process.env.NO_SSL = '1'; const srv = await createServer({ server: { port: 4990, host: '127.0.0.1', hmr: false, watch: null }, logLevel: 'error' }); await srv.listen();
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'], protocolTimeout: 90000 }); const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 300)));
await p.goto('http://127.0.0.1:4990/tests/e2e/ego.html'); await p.waitForFunction('window.ok', { timeout: 40000 });
const { out, sheet } = await p.evaluate((t, s) => window.run(t, s), [20, 38, 55], ['R', 'L']); writeFileSync('tests/fixtures/ego.json', JSON.stringify(out)); writeFileSync('tests/e2e/out/ego.png', Buffer.from(sheet.split(',')[1], 'base64'));
console.log(out.length, 'clips'); await Promise.race([b.close(), new Promise((r) => setTimeout(r, 3000))]); process.exit(0);
