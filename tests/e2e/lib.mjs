import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
export const OUT = 'tests/e2e/out/';
export async function boot({ video, query = '', mobile = false, port = 4300 + Math.floor(Math.random() * 500), w = 390, h = 844 } = {}) {
  process.env.NO_SSL = '1'; const srv = await preview({ preview: { port, host: '127.0.0.1' }, logLevel: 'error' });
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(video ? [`--use-file-for-fake-video-capture=${process.cwd().replace(/\\/g, '/')}/${video}`] : []), '--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu'] });
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  if (mobile) await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36');
  const logs = []; page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`)); page.on('pageerror', (e) => logs.push(`PAGEERROR ${e.stack || e.message}`)); page.on('requestfailed', (r) => logs.push(`REQFAIL ${r.url()}`));
  await page.goto(`http://127.0.0.1:${srv.httpServer.address().port}/${query}`); await page.waitForSelector('#start');
  return { page, browser, logs, shot: (n) => page.screenshot({ path: `${OUT}${n}.png` }), done: async () => { await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {}); srv.httpServer.closeAllConnections?.(); srv.httpServer.close(); }, wait: (ms) => new Promise((r) => setTimeout(r, ms)) };
}
