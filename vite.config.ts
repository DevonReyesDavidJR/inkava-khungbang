import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api/kehoach': {
        target: 'https://kehoach.inkava.com.vn',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/kehoach/, '/api'),
      },
    },
  },
});
