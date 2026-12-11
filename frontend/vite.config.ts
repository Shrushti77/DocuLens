import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'

// In development the React app runs on :5173 and proxies API calls to FastAPI
// on :8000. In production `npm run build` emits to ./dist and FastAPI serves it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/check-session': 'http://127.0.0.1:8000',
      '/upload-pdf': 'http://127.0.0.1:8000',
      '/reset-session': 'http://127.0.0.1:8000',
      '/ask': 'http://127.0.0.1:8000',
      '/api': 'http://127.0.0.1:8000',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three', '@react-three/fiber', '@react-three/drei'],
          pdf: ['pdfjs-dist'],
          markdown: ['react-markdown', 'remark-gfm'],
        },
      },
    },
  },
  optimizeDeps: {
    include: ['pdfjs-dist/build/pdf.worker.min.mjs'],
  },
})
