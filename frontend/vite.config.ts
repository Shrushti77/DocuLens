import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type ProxyOptions } from 'vite'

function apiProxy(): ProxyOptions {
  return {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
    configure(proxy) {
      proxy.on('proxyReq', (proxyReq, request) => {
        const rawOrigin = request.headers.origin
        const rawHost = request.headers.host
        const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin
        const host = Array.isArray(rawHost) ? rawHost[0] : rawHost
        if (!origin || !host) return
        try {
          const url = new URL(origin)
          // The preview browser uses an Arena-owned origin, while FastAPI's
          // CSRF allowlist intentionally permits only local development hosts.
          // Translate only the trusted preview origin at this dev proxy edge;
          // unrelated cross-site origins still reach FastAPI unchanged/rejected.
          if (
            url.protocol === 'https:'
            && url.hostname.endsWith('.e2b.app')
            && url.host.toLowerCase() === host.toLowerCase()
          ) {
            proxyReq.setHeader('origin', 'http://127.0.0.1:5173')
          }
        } catch {
          // Leave malformed origins untouched so backend validation rejects them.
        }
      })
    },
  }
}

// In development the React app runs on :5173 and proxies API calls to FastAPI
// on :8000. In production `npm run build` emits to ./dist and FastAPI serves it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
  server: {
    host: '0.0.0.0',
    allowedHosts: ['.e2b.app'],
    port: 5173,
    strictPort: true,
    proxy: {
      '/check-session': apiProxy(),
      '/upload-pdf': apiProxy(),
      '/reset-session': apiProxy(),
      '/clear-conversation': apiProxy(),
      '/ask': apiProxy(),
      '/extract': apiProxy(),
      '/compare-pdf': apiProxy(),
      '/api': apiProxy(),
      '/docs': apiProxy(),
      '/openapi.json': apiProxy(),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks: {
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
