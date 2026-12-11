import react from '@vitejs/plugin-react'
import { defineConfig, type ProxyOptions } from 'vite'

const apiProxy: ProxyOptions = {
  target: process.env.API_TARGET ?? 'http://127.0.0.1:3001',
  configure(proxy) {
    proxy.on('error', (_error, _request, response) => {
      if (
        'writeHead' in response &&
        !response.headersSent &&
        !response.writableEnded
      ) {
        response.writeHead(502, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            error: {
              message: 'An error occurred. Please try again.',
            },
          }),
        )
      }
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  root: 'client',
  plugins: [react()],
  server: {
    proxy: { '/api': apiProxy },
  },
  preview: { proxy: { '/api': apiProxy } },
  build: { outDir: '../data/build-client', emptyOutDir: true },
})
