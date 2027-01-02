import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PORT = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088;
const CLIENT_PORT = Number(process.env.NEXUSTAVERN_CLIENT_PORT) || 5173;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@app': path.resolve(__dirname, 'src/app'),
      '@ui': path.resolve(__dirname, 'src/ui'),
      '@core': path.resolve(__dirname, 'src/core'),
      '@features': path.resolve(__dirname, 'src/features'),
      '@styles': path.resolve(__dirname, 'src/styles'),
      '@assets': path.resolve(__dirname, 'src/assets'),
    },
  },
  server: {
    host: process.env.NEXUSTAVERN_HOST || '127.0.0.1',
    port: CLIENT_PORT,
    strictPort: true,
    allowedHosts: [],
    headers: { 'Referrer-Policy': 'no-referrer' },
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**'],
    },
    open: `http://localhost:${CLIENT_PORT}`,
    watch: {
      ignored: ['**/data/**', '**/dist/**'],
    },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${SERVER_PORT}`,
        changeOrigin: true,
        xfwd: true,
      },
      '/user-data': {
        target: `http://127.0.0.1:${SERVER_PORT}`,
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    allowedHosts: [],
    headers: { 'Referrer-Policy': 'no-referrer' },
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
    // Local/self-hosted SPA core shell (~1.4 MB raw / ~425 kB gzip) after splitting icons, tabs, sheets & modals.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      treeshake: {
        moduleSideEffects: (id) => id.endsWith('.css'),
      },
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/')) {
            if (
              norm.includes('/node_modules/react/') ||
              norm.includes('/node_modules/react-dom/') ||
              norm.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (norm.includes('/node_modules/dompurify/')) {
              return 'vendor-dompurify';
            }
          }
          if (norm.includes('/src/ui/atoms/ModelIcon/icons/') && !norm.includes('/generic.svg')) {
            return 'model-icons-local';
          }
          // Keep vendor & fallback icon chunks isolated; let Rollup preserve actual lazy UI/dependency boundaries without circular chunks.
          return undefined;
        },
      },
    },
  },
});
