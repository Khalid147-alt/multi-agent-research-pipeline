import { defineConfig, loadEnv } from "vite"
import react from "@vitejs/plugin-react"

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "")
  // Local development proxies to the local FastAPI server by default.
  // Set VITE_BACKEND_URL / VITE_BACKEND_WS_URL to point somewhere else.
  const backend = env.VITE_BACKEND_URL || "http://localhost:8000"
  const wsBackend = env.VITE_BACKEND_WS_URL || "ws://localhost:8000"
  // API GET /report/:id shares a path with the SPA route /report/:id.
  // Only proxy fetch/XHR calls; let browser navigations (Accept: text/html)
  // fall through to index.html so reloads and deep links work in dev.
  const spaBypass = (req) =>
    (req.headers.accept || "").includes("text/html") ? "/index.html" : undefined
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        "/research": backend,
        "/report": { target: backend, bypass: spaBypass },
        "/history": backend,
        "/health": backend,
        "/api": backend,
        "/ws": { target: wsBackend, ws: true },
      },
    },
  }
})
