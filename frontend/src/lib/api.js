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

async function apiError(res) {
  let message
  try {
    const data = await res.json()
    if (data?.detail) {
      message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)
    }
  } catch {
    /* ignore */
  }
  if (!message) {
    if (res.status === 401) message = "Please sign in to continue."
    else if (res.status === 429) message = "Too many requests. Please wait a moment and try again."
    else message = `Request failed (${res.status})`
  }
  const err = new Error(message)
  err.status = res.status
  return err
}

export async function startResearch(topic) {
  const res = await fetch(`${BASE}/research`, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ topic }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function getReport(sessionId) {
  const res = await fetch(`${BASE}/report/${encodeURIComponent(sessionId)}`, {
    headers: await authHeaders(),
  })
  if (!res.ok) throw await apiError(res)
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
  if (!res.ok) throw await apiError(res)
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
  if (!res.ok) throw await apiError(res)
  return res.json()
}
