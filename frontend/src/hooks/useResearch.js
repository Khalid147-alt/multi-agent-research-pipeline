import { useCallback, useEffect, useRef, useState } from "react"
import * as api from "../lib/api"
import { supabase, supabaseConfigured } from "../lib/supabase"

const WS_BASE =
  import.meta.env.VITE_BACKEND_WS_URL ||
  (import.meta.env.PROD
    ? "wss://khalid147-research-pipeline-backend.hf.space"
    : typeof window !== "undefined"
      ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`
      : "")

export function useResearch() {
  const [state, setState] = useState("idle") // idle | running | complete | error
  const [events, setEvents] = useState([])
  const [report, setReport] = useState(null)
  const [progress, setProgress] = useState(0)
  const [topic, setTopic] = useState("")
  const [sessionId, setSessionId] = useState(null)
  const [errorMsg, setErrorMsg] = useState(null)
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(Boolean(supabaseConfigured))
  const wsRef = useRef(null)

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      return
    }
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      const u = data?.session?.user
      setUser(u ? { id: u.id, email: u.email } : null)
      setAuthLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user
      setUser(u ? { id: u.id, email: u.email } : null)
      setAuthLoading(false)
    })
    return () => {
      active = false
      sub?.subscription?.unsubscribe()
    }
  }, [])

  const closeSocket = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close()
      } catch {
        /* ignore */
      }
      wsRef.current = null
    }
  }, [])

  const startResearch = useCallback(async (newTopic) => {
    const t = (newTopic || "").trim()
    if (t.length < 5) {
      setState("error")
      setErrorMsg("Please enter at least 5 characters.")
      return
    }

    closeSocket()
    setState("running")
    setEvents([])
    setReport(null)
    setProgress(0)
    setErrorMsg(null)
    setTopic(t)

    let session
    try {
      session = await api.startResearch(t)
    } catch (e) {
      setState("error")
      setErrorMsg(String(e.message || e))
      return
    }
    if (!session?.session_id) {
      setState("error")
      setErrorMsg("Backend did not return a session_id.")
      return
    }
    const sid = session.session_id
    setSessionId(sid)

    try {
      let ticket = null
      try {
        const ticketRes = await api.getTicket(sid)
        ticket = ticketRes?.ticket || null
        if (!ticket) throw new Error("Could not obtain a session ticket.")
      } catch (ticketErr) {
        // Compatibility with older backends that expose the progress socket
        // without one-time tickets (404 on /api/ticket).
        if (ticketErr.status === 404) ticket = null
        else throw ticketErr
      }

      const wsUrl = ticket
        ? `${WS_BASE}/ws/progress/${sid}?ticket=${encodeURIComponent(ticket)}`
        : `${WS_BASE}/ws/progress/${sid}`
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onmessage = async (e) => {
        let event
        try {
          event = JSON.parse(e.data)
        } catch {
          return
        }
        setEvents((prev) => [event, ...prev].slice(0, 200))
        if (typeof event.percent === "number") setProgress(event.percent)

        if (event.type === "complete") {
          setState("complete")
          setProgress(100)
          try {
            ws.close()
          } catch {
            /* ignore */
          }
          try {
            const data = await api.getReport(event.report_id || sid)
            setReport(data)
          } catch (err) {
            setState("error")
            setErrorMsg(String(err.message || err))
          }
        }
        if (event.type === "error") {
          setState("error")
          setErrorMsg(event.message || "Research failed.")
          try {
            ws.close()
          } catch {
            /* ignore */
          }
        }
      }

      ws.onerror = () => {
        setState("error")
        setErrorMsg("Live connection failed. Please try again.")
      }
    } catch (ticketErr) {
      setState("error")
      setErrorMsg(String(ticketErr.message || ticketErr))
    }
  }, [closeSocket])

  const cancel = useCallback(() => {
    closeSocket()
    setState("idle")
  }, [closeSocket])

  const reset = useCallback(() => {
    closeSocket()
    setState("idle")
    setEvents([])
    setReport(null)
    setProgress(0)
    setTopic("")
    setSessionId(null)
    setErrorMsg(null)
  }, [closeSocket])

  const logout = useCallback(async () => {
    if (supabase) await supabase.auth.signOut()
    setUser(null)
    reset()
  }, [reset])

  return {
    state,
    events,
    report,
    progress,
    topic,
    sessionId,
    errorMsg,
    user,
    // In demo mode (no Supabase configured) the backend accepts anonymous
    // requests, so report actions such as PDF export and sharing stay enabled.
    isAuthenticated: Boolean(user) || !supabaseConfigured,
    authLoading,
    startResearch,
    cancel,
    reset,
    logout,
  }
}
