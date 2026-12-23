import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(({ mode }) => {
  const target =
    loadEnv(mode, process.cwd()).VITE_BACKEND_TARGET || 'http://localhost:8080'
  const proxy = { target, changeOrigin: true }
  return {
    base: './',
    plugins: [react(), tailwind()],
    server: { host: '0.0.0.0', proxy: { '/admin': proxy, '/health': proxy } },
  }
})
