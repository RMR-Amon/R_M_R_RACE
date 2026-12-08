import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      // three.js in its own file: it changes far less often than the game, so browsers keep it cached
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
