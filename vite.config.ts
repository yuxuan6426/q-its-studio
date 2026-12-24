import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { devResources } from './scripts/dev-resources.ts'
export default defineConfig({
  plugins: [react(), devResources()],
  server: { host: '127.0.0.1', strictPort: true },
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 1024 },
})
