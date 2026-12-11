import { defineConfig, loadEnv, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // npm run dev: the page reaches the online server through this dev server ("/online", see
  // .env.development), so phones and other computers that open http://<this computer>:5173 can play
  // online too. The online server only lets in its own website: the dev server speaks for the pages
  // it serves (RMR_ONLINE_ORIGIN).
  const env = loadEnv(mode, process.cwd(), 'RMR_ONLINE_');
  const proxy: Record<string, ProxyOptions> = {};
  if (env.RMR_ONLINE_TARGET) {
    proxy['/online'] = {
      target: env.RMR_ONLINE_TARGET,
      ws: true,
      changeOrigin: true,
      rewrite: (p) => p.replace(/^\/online/, '') || '/',
      headers: env.RMR_ONLINE_ORIGIN ? { origin: env.RMR_ONLINE_ORIGIN } : {},
    };
  }
  return {
    plugins: [react()],
    server: { proxy },
    build: {
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        // three.js in its own file: it changes far less often than the game, so browsers keep it cached
        output: { manualChunks: { three: ['three'] } },
      },
    },
  };
});
