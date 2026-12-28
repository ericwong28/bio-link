import { defineConfig } from 'vite';
import ssl from '@vitejs/plugin-basic-ssl';
// 手机访问摄像头必须是 HTTPS；NO_SSL=1 供本机自动化测试使用
export default defineConfig({ base: './', plugins: process.env.NO_SSL ? [] : [ssl()], build: { target: 'es2022', chunkSizeWarningLimit: 1500 } });
