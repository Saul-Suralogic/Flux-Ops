import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react(), { name: 'flux-ops-identity', configureServer(server) { server.middlewares.use('/__flux_ops_identity', (_req, res) => { res.setHeader('Content-Type', 'text/plain'); res.end('flux-ops-dev-v1') }) } }],
  root: 'src/renderer',
  base: './',
  server: {
    port: 5180,
    strictPort: true
  },
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true
  }
})
