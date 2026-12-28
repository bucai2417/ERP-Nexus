import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // 优先解析 .ts，避免同目录遗留的 CommonJS 影子文件（constants.js 等）被 Vite 当成 ESM 导入。
    extensions: ['.ts', '.tsx', '.mjs', '.js', '.jsx', '.json'],
    // 直接跟踪共享源码，避免运行中的 Vite 缓存旧版 CommonJS 权限与校验规则。
    alias: { '@nexus/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
