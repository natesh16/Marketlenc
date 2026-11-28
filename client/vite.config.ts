import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.VITE_PROXY_TARGET?.trim();

  // The proxy is only used by the dev server. `vite build` (Docker/Render/Vercel)
  // must not require it, since production builds do not proxy requests.
  if (command === 'serve' && !target) {
    throw new Error(
      'VITE_PROXY_TARGET is not set. Add it to client/.env (see client/.env.example).',
    );
  }

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: target ? { '/api': { target, changeOrigin: true } } : undefined,
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            charts: ['recharts'],
          },
        },
      },
    },
  };
});
