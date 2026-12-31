// In dev, BASE is "" so requests go to the Vite proxy.
// In prod, prefer the build-time env; fall back to the known HF Space so
// requests never hit Vercel (which would 404) if the env var is missing.
import { getAccessToken } from "./supabase"

const PROD_API_FALLBACK = "https://khalid147-research-pipeline-backend.hf.space"
export const BASE =
  import.meta.env.VITE_BACKEND_URL ||
  (import.meta.env.PROD ? PROD_API_FALLBACK : "")

async function authHeaders(extra = {}) {
  const token = await getAccessToken()
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra }
}

async function errorMessage(res) {
  try {
    const data = await res.json()
    if (data?.detail) {
      return typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)
    }
  } catch {
    /* ignore */
  }
  if (res.status === 401) return "Please sign in to continue."
  if (res.status === 429) return "Too many requests. Please wait a moment and try again."
  return `Request failed (${res.status})`
}

export async function startResearch(topic) {
  const res = await fetch(`${BASE}/research`, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ topic }),
  })
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}

export async function getReport(sessionId) {
  const res = await fetch(`${BASE}/report/${encodeURIComponent(sessionId)}`, {
    headers: await authHeaders(),
  })
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}

export const getReportById = getReport

export async function getHistory() {
  const res = await fetch(`${BASE}/history`, { headers: await authHeaders() })
  if (!res.ok) return []
  return res.json()
}

export async function downloadPdf(sessionId) {
  const res = await fetch(`${BASE}/report/${encodeURIComponent(sessionId)}/pdf`, {
    headers: await authHeaders(),
  })
  if (!res.ok) throw new Error(await errorMessage(res))
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `research-${sessionId.slice(0, 8)}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// One-time WebSocket ticket. Ticket is bound to the user + session and
// expires in ~30 seconds; it is consumed when the WS connects.
export async function getTicket(sessionId) {
  const res = await fetch(
    `${BASE}/api/ticket?session_id=${encodeURIComponent(sessionId)}`,
    { method: "POST", headers: await authHeaders() },
  )
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}
