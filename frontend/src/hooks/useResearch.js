import { useState, useRef, useCallback, useEffect } from "react"
// Supabase provider SDK (baked at build time via Vite env)
import { createClient } from "@supabase/supabase-js"
// API client (same as before; BASE is still used for REST calls)
import * as api from "../lib/api"

// ============================================================
// Supabase client — injected at build time via VITE_SUPABASE_* env vars
// ============================================================
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || ""
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ""
supa = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// ============================================================
// Auth state
// ============================================================
const [user, setUser] = useState(null) // { id, email } | null
const [session, setSession] = useState(null) // { session_id, ticket } | null

// Initialize Supabase auth state on mount
useEffect(() => {
  // Listen to auth changes: session changed, user signed in/out
  const { data: authListener } = supa.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user?.id) {
      setUser({ id: session.user.id, email: session.user.email })
      console.log("Supabase: user signed in", session.user.id)
    } else if (event === "SIGNED_OUT") {
      setUser(null)
      setSession(null) // clear any stale session ticket
      console.log("Supabase: user signed out")
    }
  })
  return () => data?.subscribe ? data.subscribe() : data?.unsubscribe ? data.unsubscribe() : () => {}
}, [])

// Helper: check if user is authenticated
const isAuthenticated = !!user?.id

// ============================================================
// Start research — now requires auth + ticket
// ============================================================
const startResearch = useCallback(async (newTopic) => {
    if (newTopic.length < 5) {
      setState("error")
      setErrorMsg("Topic must be at least 5 characters.")
      return
    }

    if (!isAuthenticated) {
      setState("error")
      setErrorMsg("Please sign in to start research.")
      return
    }

    setState("running")
    setEvents([])
    setReport(null)
    setProgress(0)
    setErrorMsg(null)
    setTopic(newTopic)

    // 1. Start research on the backend (POST /research)
    //    The backend will bind the session to user_id via the Depends(get_current_user)
    let session
    try {
      session = await api.startResearch(newTopic)
    } catch (e) {
      console.error("POST /research failed:", e)
      setState("error")
      setErrorMsg(String(e.message || e))
      return
    }
    if (!session?.session_id) {
      console.error("No session_id in response, aborting WS open")
      setState("error")
      setErrorMsg("Backend did not return a session_id")
      return
    }
    const bsId = session.session_id
    console.log("session_id:", bsId)

    // 2. Request a one-time WS ticket from the backend
    try {
      const ticketRes = await api.getTicket(bsId)  // new endpoint: POST /api/ticket
      const ticket = ticketRes.ticket
      console.log("Got WS ticket:", ticket?.substring(0, 8) + "...")

      // 3. Open WebSocket with ticket in query string
      const wsUrl = `${api.BASE}/ws/progress/${bsId}?ticket=${ticket}`
      console.log("Opening WebSocket:", wsUrl)
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => console.log("WebSocket OPENED ✅", wsUrl)

      ws.onclose = (e) =>
        console.log("WebSocket CLOSED:", e.code, e.reason)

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
          ws.close()
          try {
            const data = await api.getReport(event.report_id)
            setReport(data)
          } catch (err) {
            setErrorMsg(String(err.message || err))
          }
        }
        if (event.type === "error") {
          setState("error")
          setErrorMsg(event.message || "Unknown error")
          ws.close()
        }
      }

      ws.onerror = (e) => {
        console.error("WebSocket ERROR ❌", e, "url:", wsUrl)
        setState("error")
        setErrorMsg("WebSocket connection failed")
      }
    } catch (ticketErr) {
      console.error("Failed to get WS ticket:", ticketErr)
      setState("error")
      setErrorMsg(String(ticketErr.message || ticketErr))
    }
  }, [])

// ... keep cancel and reset the same as before ...

  const cancel = useCallback(() => {
    wsRef.current?.close()
    setState("idle")
  }, [])

  const reset = useCallback(() => {
    wsRef.current?.close()
    setState("idle")
    setEvents([])
    setReport(null)
    setProgress(0)
    setTopic("")
    setSessionId(null)
    setErrorMsg(null)
  }, [])

// ============================================================
// Return everything the UI needs
// ============================================================
return {
    state,
    events,
    report,
    progress,
    topic,
    sessionId,
    errorMsg,
    user,                 // { id, email } | null — for UI display
    isAuthenticated,     // boolean — protect UI elements
    startResearch,
    cancel,
    reset,
    // Supabase login/logout helpers (UI can call these directly or via buttons)
    supa,
    login: async () => {
      // Trigger the Supabase OAuth/signin flow; the redirect URL should point back
      // to the app. We'll use the supa.auth.signInWithO redirect method.
      // For now, just initiate the flow:
      await supa.auth.signInWithOAuth({
        provider: "google", // or "email" for password-only
        // redirectTo: window.location.origin + "/auth/callback"
      })
    },
    logout: async () => {
      await supa.auth.signOut()
      setUser(null)
      setSession(null)
    },
  }