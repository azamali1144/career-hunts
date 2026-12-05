import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const api = process.env.API_URL || 'http://localhost:4000';

// While the API is starting or restarting, answer 503 quietly instead of logging a stack trace.
// The app retries on its own (the live sync stream reconnects).
const API_DOWN = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']);
function quietWhileApiStarts(proxy) {
  const emit = proxy.emit.bind(proxy);
  proxy.emit = (event, err, req, res, ...rest) => {
    const code = err?.code || err?.errors?.[0]?.code;
    if (event === 'error' && API_DOWN.has(code)) {
      if (res && typeof res.writeHead === 'function' && !res.headersSent && !res.writableEnded) {
        res.writeHead(503, { 'Content-Type': 'text/plain', 'Retry-After': '2' }).end('API is starting');
      } else res?.end?.();
      return true;
    }
    return emit(event, err, req, res, ...rest);
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { '/api': { target: api, changeOrigin: true, configure: quietWhileApiStarts } },
  },
  build: { outDir: 'dist', sourcemap: false },
});
