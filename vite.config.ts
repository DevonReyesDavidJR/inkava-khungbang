import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // Server-only env (NO VITE_ prefix so it is NEVER embedded in browser JS bundle)
  const env = loadEnv(mode, process.cwd(), '');
  const kehoachApiKey = (env.KEHOACH_API_KEY || '').trim();

  return {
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
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              // Inject API key server-side in Vite dev proxy only if browser didn't send one
              if (kehoachApiKey && !proxyReq.getHeader('x-api-key')) {
                proxyReq.setHeader('X-Api-Key', kehoachApiKey);
              }
            });
          },
        },
      },
    },
  };
});
