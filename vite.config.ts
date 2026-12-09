import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api/v1/screen-ops': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/api/kehoach': {
        target: 'https://kehoach.inkava.com.vn',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/kehoach/, '/api'),
      },
    },
  },
});
