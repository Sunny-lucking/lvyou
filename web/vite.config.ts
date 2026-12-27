import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';

// 手机局域网用麦克风录音要求 HTTPS/localhost；HTTPS=0 可切回 http
const httpsEnabled = process.env.HTTPS !== '0';

export default defineConfig({
  plugins: [vue()],
  // 前后端共用仓库根目录的 .env
  envDir: '..',
  resolve: {
    // 共享组件通过 file: 软链引入，强制复用宿主的 vue / pinia 实例
    dedupe: ['vue', 'pinia'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
    host: '0.0.0.0',
    https: httpsEnabled
      ? {
          key: readFileSync(fileURLToPath(new URL('./certs/localhost-key.pem', import.meta.url))),
          cert: readFileSync(fileURLToPath(new URL('./certs/localhost-cert.pem', import.meta.url))),
        }
      : undefined,
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: true },
      '/uploads': { target: 'http://localhost:8787', changeOrigin: true },
      '/signal': { target: 'ws://localhost:8787', ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
  },
});
