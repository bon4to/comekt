import { execSync } from 'node:child_process'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `npm run build` inlines everything into one index.html in server/web/, which the Go server embeds.
// `npm run dev` proxies the API and the WebSocket to a server on :8080 (COMEKT_TOKEN=dev go run . in server/).
// The version the sidebar shows: the nearest tag, or VITE_VERSION where there is no .git (the Docker build).
const describe = () => {
  try {
    return execSync('git describe --tags', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
}
process.env.VITE_VERSION = (process.env.VITE_VERSION || describe()).replace(/^v/, '')

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  // The build is a single file, so nothing stale piles up; emptying the folder would delete its committed .gitignore.
  build: { outDir: '../server/web', emptyOutDir: false },
  server: { proxy: { '/api': 'http://localhost:8080', '/ws': { target: 'ws://localhost:8080', ws: true } } },
})
