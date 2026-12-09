import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleSharePointFile, SharePointError, writeSharePointError } from './server/sharepoint.mjs';

export default defineConfig(({ mode }) => {
  // Server-only env (NO VITE_ prefix so it is NEVER embedded in browser JS bundle)
  const env = loadEnv(mode, process.cwd(), '');
  const kehoachApiKey = (env.KEHOACH_API_KEY || '').trim();

  return {
    plugins: [react(), tailwindcss(), {
      name: 'local-sharepoint-file',
      configureServer(server) {
        if (env.VITE_DATA_MODE?.toLowerCase() === 'api') return;
        server.middlewares.use('/api/sharepoint/source-file', (req, res) => {
          if (req.method !== 'POST') return writeSharePointError(res, new SharePointError('Phương thức không hợp lệ.', 405));
          const host = req.headers.host ?? '';
          const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) &&
            ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
          if (!loopback || req.headers.origin !== `http://${host}`) {
            return writeSharePointError(res, new SharePointError('Mở ứng dụng qua localhost để đồng bộ SharePoint ở chế độ cục bộ.', 403));
          }
          void handleSharePointFile(req, res, env.SHAREPOINT_PHONG_BANG_URL);
        });
      },
    }],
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
