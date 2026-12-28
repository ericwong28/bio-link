/* 经典 Worker：MediaPipe 的 wasm 加载器依赖 importScripts，不能用 module worker */
let lm = null;
self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      self.exports = {}; self.module = { exports: self.exports };
      importScripts(`${data.base}mp/vision_bundle.js`);
      const V = self.module.exports.HandLandmarker ? self.module.exports : self.exports;
      const fs = await V.FilesetResolver.forVisionTasks(`${data.base}mp/wasm`);
      const make = (delegate) => V.HandLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: `${data.base}mp/hand_landmarker.task`, delegate },
        canvas: new OffscreenCanvas(1, 1), runningMode: 'VIDEO', numHands: data.numHands,
        minHandDetectionConfidence: data.conf, minHandPresenceConfidence: data.conf, minTrackingConfidence: data.conf,
      });
      let delegate = data.delegate;
      try { lm = await make(delegate); } catch (e) { if (delegate === 'CPU') throw e; delegate = 'CPU'; lm = await make('CPU'); }
      self.postMessage({ type: 'ready', delegate });
    } catch (e) { self.postMessage({ type: 'fail', error: String((e && e.message) || e) }); }
  } else if (data.type === 'options') {
    if (lm) lm.setOptions({ numHands: data.numHands });
  } else if (data.type === 'frame') {
    try {
      const r = lm.detectForVideo(data.bmp, data.t);
      self.postMessage({ type: 'result', t: data.t, result: { landmarks: r.landmarks, worldLandmarks: r.worldLandmarks } });
    } catch (e) { self.postMessage({ type: 'error', error: String((e && e.message) || e) }); } finally { data.bmp.close(); }
  }
};
