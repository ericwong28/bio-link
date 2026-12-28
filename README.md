# BIO LINK · 人体器官 WebAR

手机浏览器打开即用：后置摄像头识别手势，甩手唤出 SAO 风格菜单，把可拆解的真实人体器官固定在桌面上。

**在线地址：https://ericwong28.github.io/bio-link/**（手机直接打开，更新用 `npm run deploy`）

```bash
npm install      # 会自动复制手势模型运行时与 SLAM 引擎到 public/
npm start        # 构建并启动 https://<电脑局域网IP>:5180
npm test         # 手势引擎单元测试（含真人动作回放）
npm run test:e2e # 需先 npm run build；合成手势走完整流程
```

手机与电脑连同一 Wi-Fi，打开上面的地址；自签名证书会有警告，选"继续访问"。摄像头只在 HTTPS 下可用。
正式发布时把 `dist/` 整个放到任意 HTTPS 静态托管即可，没有后端。

## 手势（一手拿手机，一手做动作）

| 动作 | 效果 |
|---|---|
| 五指张开快速向下一划（手背朝自己，后置镜头看到的是手背） | 打开 / 关闭菜单 |
| 食指指着条目停留，或捏一下 | 选择 |
| 捏住部件拖动 | 拆下部件；拖回原位自动吸附 |
| 在模型旁边捏住拖动 | 旋转 |
| 拇指食指比 L、其余三指收拢，停一下再张开 / 收拢 | 放大 / 缩小 |
| 握拳 → 张开；张开 → 握拳 | 整体拆解；合体 |

触屏同样可用：单指旋转、双指缩放、点按看介绍、双击拆解。

## 结构

- `src/hands/gestures.js` 手势状态机（纯逻辑，阈值都在 `T`）；`tracker.js` + `public/hand-worker.js` 在 Worker 里跑 MediaPipe
- `src/ar/engine.js` AR 后端：手机用 8th Wall SLAM，桌面退回"摄像头 + 固定相机"
- `src/stage.js` 放置、拆解、抓取、标签、特效；`src/materials.js` 组织材质；`src/audio.js` 合成音效；`src/ui/menu.js` 菜单
- `src/data/organs.js` 器官、部件、讲解、拆解方向。改部件分组后运行 `npm run models`
- `scripts/build-models.mjs` 读取 `models-src/`（HRA 原始 GLB，未入库）生成 `public/models/`

后置镜头看到的是**手背**（手从画面下方伸入），拇指和指尖常被挡住，MediaPipe 的三维深度不可靠，所以姿势都用屏幕二维比例判断。
`node tests/e2e/ego.mjs` 生成手背视角测试数据，`ego-report.mjs` 看各倾角识别结果，`ego-app.mjs R 30` 把它当摄像头跑完整应用。

注意：**手势模型必须在 SLAM 启动前加载完**，否则初始化卡顿会让 SLAM 丢帧、地图错位（`tests/e2e/drift.mjs` 可量化）。
`?ar=simple` 强制简易模式，`?delegate=CPU` 强制手势走 CPU。

## 许可

- 器官模型：Human Reference Atlas 3D Reference Object Library，CC BY 4.0，需保留署名
- SLAM：8th Wall 引擎二进制，© Niantic Spatial，XR Engine License。**不可用于"收费且价值主要来自该引擎"的产品**，需保留署名
- 手势：MediaPipe，Apache-2.0
