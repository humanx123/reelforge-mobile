import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Development only: /v1 is proxied to a FreeLLMAPI on this PC so the browser can test without CORS.
// If FREELLM_KEY_FILE points to a JSON with "apiKey", the proxy adds that key itself (it never reaches the page).
function devKey() {
  try { return JSON.parse(readFileSync(process.env.FREELLM_KEY_FILE, 'utf8')).apiKey || ''; } catch { return ''; }
}
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0 },
  server: {
    proxy: {
      '/v1': {
        target: process.env.FREELLM || 'http://127.0.0.1:31415',
        changeOrigin: true,
        configure: (proxy) => {
          const key = devKey();
          if (key) proxy.on('proxyReq', (req) => req.setHeader('Authorization', `Bearer ${key}`));
        },
      },
    },
  },
});
