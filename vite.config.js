import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE || (process.env.NODE_ENV === 'production' ? '/setia.id/' : '/'),
  plugins: [react()],
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('exceljs')) return 'exceljs';
            if (id.includes('@zxing')) return 'zxing';
            if (id.includes('react')) return 'react-vendor';
          }
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    allowedHosts: ['allert.auroramedia.online', '.loca.lt'],
    strictPort: true,
    proxy: {
      '/api/live': {
        target: 'http://127.0.0.1:7071',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/live/, '/api'),
      },
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    allowedHosts: [".trycloudflare.com"],
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.js'],
  },
})
