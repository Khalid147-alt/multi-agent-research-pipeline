// In dev, BASE is "" so requests go to the Vite proxy.
// In prod, prefer the build-time env; fall back to the known HF Space so
// requests never hit Vercel (which would 404) if the env var is missing.
const PROD_API_FALLBACK = "https://khalid147-research-pipeline-backend.hf.space"
const BASE =
  import.meta.env.VITE_BACKEND_URL ||
  (import.meta.env.PROD ? PROD_API_FALLBACK : "")

export async function startResearch(topic) {
  console.log("POST /research to:", `${BASE}/research`)
  const res = await fetch(`${BASE}/research`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic }),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`POST /research failed ${res.status}: ${err}`)
  }
  const data = await res.json()
  console.log("POST /research response:", data)
  return data
}

export async function getReport(sessionId) {
  const res = await fetch(`${BASE}/report/${sessionId}`)
  if (!res.ok) throw new Error(`getReport failed: ${res.status}`)
  return res.json()
}

// Alias for routes that load a historic report by id — same endpoint,
// readable name at the call site.
export const getReportById = getReport

export async function getHistory() {
  const res = await fetch(`${BASE}/history`)
  if (!res.ok) return []
  return res.json()
}

export async function downloadPdf(sessionId) {
  const res = await fetch(`${BASE}/report/${sessionId}/pdf`)
  if (!res.ok) throw new Error("PDF unavailable")
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `research-${sessionId}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// NEW: Get a one-time WebSocket ticket for the given session.
// Requires the user to be authenticated (the browser will include the
// Supabase session cookie / JWT automatically via the supa client,
// but the backend verifies it via the Depends(get_current_user) pattern).
export async function getTicket(sessionId) {
  const res = await fetch(`${BASE}/api/ticket?sessionId=${sessionId}`, {
    method: "GET",
    headers: {
      // The browser Supabase client sends auth cookies automatically;
      // no manual Authorization header needed here.
      // If using a custom JWT, add: Authorization: Bearer <jwt>
    },
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`getTicket failed ${res.status}: ${err}`)
  }
  const data = await res.json()
  return data // { ticket, expires_in }
}
