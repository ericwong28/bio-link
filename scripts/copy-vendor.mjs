// 把手势模型运行时与 8th Wall 引擎复制到 public/（npm install 后自动执行）
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('public/mp/wasm', { recursive: true });
const mp = 'node_modules/@mediapipe/tasks-vision/';
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cpSync(`${mp}wasm/${f}`, `public/mp/wasm/${f}`);
cpSync(`${mp}vision_bundle.cjs`, 'public/mp/vision_bundle.js');
const xr = 'node_modules/@8thwall/engine-binary/dist/';
for (const f of ['xr.js', 'xr-slam.js', 'LICENSE', 'resources']) cpSync(xr + f, `public/xr/${f}`, { recursive: true });
