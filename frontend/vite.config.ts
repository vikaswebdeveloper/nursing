import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Backend address for the dev server (default: local uvicorn on port 8000).
const API_URL = process.env.API_URL ?? 'http://localhost:8000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // During development, /api/* is forwarded to the FastAPI backend on port 8000.
    proxy: {
      '/api': {
        target: API_URL,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // The API docs page (/api/docs) loads its spec from here.
      '/openapi.json': API_URL,
    },
  },
})
