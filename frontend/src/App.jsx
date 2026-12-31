import { useEffect, useState } from "react"
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom"
import { Helmet } from "react-helmet-async"

import { useResearch } from "./hooks/useResearch.js"
import { supabase, supabaseConfigured } from "./lib/supabase.js"
import { getHistory } from "./lib/api.js"
import TopicInput from "./components/TopicInput.jsx"
import HistorySidebar from "./components/HistorySidebar.jsx"
import ReportViewer from "./components/ReportViewer.jsx"
import ReportPage from "./pages/ReportPage.jsx"

const STAGES = [
  { key: "Researcher", label: "Researching" },
  { key: "Analyst", label: "Analyzing" },
  { key: "Fact Checker", label: "Fact-checking" },
  { key: "Writer", label: "Writing" },
]

const EXAMPLE_TOPICS = [
  "AI impact on software engineering jobs 2025",
  "Latest breakthroughs in fusion energy research",
  "Effectiveness of intermittent fasting for metabolic health",
]

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

function ProgressTimeline({ events, state }) {
  const current = STAGES.find((stage) => {
    const evs = events.filter((e) => e.agent === stage.key)
    return evs.length > 0 && !evs.some((e) => e.type === "agent_finish")
  })

  return (
    <div aria-live="polite">
      <p className="sr-only">
        {state === "complete"
          ? "Research complete"
          : current
            ? `${current.label} in progress`
            : "Waiting for agents"}
      </p>
      <ol className="space-y-2">
        {STAGES.map((stage) => {
          const evs = events.filter((e) => e.agent === stage.key)
          const done = evs.some((e) => e.type === "agent_finish")
          const active = state === "running" && !done && evs.length > 0
          const latest = evs.find((e) => e.preview || e.task || e.tool)
          const line = latest ? latest.preview || latest.task || latest.tool : null
          const statusText = done ? "Done" : active ? "In progress" : "Waiting"
          return (
            <li key={stage.key} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                  done ? "bg-ok" : active ? "animate-pulse bg-accent" : "bg-edge"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-sm font-medium ${
                      done || active ? "text-ink" : "text-muted"
                    }`}
                  >
                    {stage.label}
                  </span>
                  <span className="text-xs text-muted">{statusText}</span>
                </div>
                {active && line && (
                  <p className="truncate text-xs text-muted">{String(line).slice(0, 140)}</p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function EmptyExamples({ onPick, disabled }) {
  return (
    <section
      aria-label="Example topics"
      className="rounded-lg border border-edge bg-panel p-5"
    >
      <h3 className="mb-3 text-sm font-medium text-muted">Or try an example</h3>
      <div className="flex flex-col gap-2">
        {EXAMPLE_TOPICS.map((t) => (
          <button
            key={t}
            type="button"
            disabled={disabled}
            onClick={() => onPick(t)}
            className="min-h-[44px] rounded-lg border border-edge px-4 py-2 text-left text-sm text-accent hover:bg-surface2 disabled:opacity-40"
          >
            {t}
          </button>
        ))}
      </div>
    </section>
  )
}

function EvidencePanel({ report }) {
  const sources = report?.sources || []
  return (
    <aside
      aria-label="Evidence"
      className="h-fit rounded-lg border border-edge bg-panel p-4 lg:sticky lg:top-4"
    >
      <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted">
        Evidence
      </h2>
      {sources.length === 0 ? (
        <p className="text-sm text-muted">
          Sources will appear here once a report is ready.
        </p>
      ) : (
        <ol className="space-y-2">
          {sources.map((url, i) => (
            <li key={`${url}-${i}`}>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2 rounded-lg p-1.5 text-sm hover:bg-surface2"
              >
                <span className="mt-0.5 font-mono text-xs text-muted">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">{hostOf(url)}</span>
                  <span className="block truncate text-xs text-muted">{url}</span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </aside>
  )
}

function HomePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    state,
    events,
    report,
    progress,
    topic,
    sessionId,
    errorMsg,
    user,
    isAuthenticated,
    authLoading,
    startResearch,
    reset,
  } = useResearch()
  const [historyRefresh, setHistoryRefresh] = useState(0)

  useEffect(() => {
    if (state === "complete") setHistoryRefresh((k) => k + 1)
  }, [state])

  if (supabaseConfigured && authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted">
        Loading…
      </div>
    )
  }
  if (supabaseConfigured && !isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  const running = state === "running"

  return (
    <div className="min-h-screen bg-bg text-ink">
      <Helmet>
        <title>Research Pipeline</title>
        <meta
          name="description"
          content="Multi-agent research: submit a topic, watch 4 agents collaborate, get a cited report with confidence scores."
        />
      </Helmet>

      <header className="sticky top-0 z-30 border-b border-edge bg-panel/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold tracking-tight sm:text-xl">
              Research <span className="text-accent">Pipeline</span>
            </h1>
            {!supabaseConfigured && (
              <span className="hidden rounded-full border border-edge px-2 py-0.5 text-[11px] text-muted sm:inline">
                Local dev mode
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {state !== "idle" && (
              <button
                type="button"
                onClick={reset}
                className="min-h-[44px] rounded-lg border border-edge px-3 py-2 text-sm font-medium hover:bg-surface2"
              >
                New research
              </button>
            )}
            {user ? (
              <Link
                to="/account"
                className="inline-flex min-h-[44px] items-center rounded-full border border-edge px-3 py-2 text-sm font-medium hover:bg-surface2"
              >
                {user.email?.split("@")[0] || "Account"}
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex min-h-[44px] items-center rounded-lg px-3 py-2 text-sm text-muted hover:text-ink"
                >
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-edge px-3 py-2 text-sm font-medium hover:bg-surface2"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)_280px]">
          <div className="order-2 lg:order-1">
            <HistorySidebar
              user={user}
              activeId={sessionId}
              onSelect={(id) => navigate(`/report/${id}`)}
              refreshKey={historyRefresh}
            />
          </div>

          <section className="order-1 min-w-0 space-y-6 lg:order-2">
            {!supabaseConfigured && (
              <p className="rounded-lg border border-edge bg-panel p-3 text-xs text-muted">
                Local development mode — authentication is not configured (set
                VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for accounts). Sessions stay
                on this machine.
              </p>
            )}

            {state === "idle" && !report && (
              <>
                <div className="rounded-lg border border-edge bg-panel p-5">
                  <h2 className="mb-2 text-xl font-semibold">Start a research project</h2>
                  <p className="mb-4 text-sm text-muted">
                    Enter a topic (5+ characters). Four agents will research, analyze,
                    fact-check, and write a cited report.
                  </p>
                  <TopicInput onSubmit={startResearch} disabled={running} />
                </div>
                <EmptyExamples onPick={startResearch} disabled={running} />
              </>
            )}

            {state !== "idle" && (
              <div className="rounded-lg border border-edge bg-panel p-4">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wider text-muted">
                      {running ? "Researching" : state === "complete" ? "Complete" : "Stopped"}
                    </p>
                    <p className="truncate font-medium">{topic}</p>
                  </div>
                  <span className="font-mono text-xs text-muted">
                    {Math.round(progress)}%
                  </span>
                </div>
                <ProgressTimeline events={events} state={state} />
              </div>
            )}

            {state === "running" && (
              <div className="space-y-3" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-lg border border-edge bg-panel"
                  />
                ))}
              </div>
            )}

            {state === "error" && (
              <div role="alert" className="rounded-lg border border-edge bg-panel p-4">
                <p className="mb-3 text-sm" style={{ color: "var(--color-danger)" }}>
                  {errorMsg || "Something went wrong."}
                </p>
                <button
                  type="button"
                  onClick={() => (topic ? startResearch(topic) : reset())}
                  className="min-h-[44px] rounded-lg border border-edge px-4 py-2 text-sm font-medium hover:bg-surface2"
                >
                  {topic ? "Retry" : "Dismiss"}
                </button>
              </div>
            )}

            {state === "complete" && report && (
              <ReportViewer
                report={report}
                sessionId={sessionId}
                isAuthenticated={isAuthenticated}
                user={user}
              />
            )}
          </section>

          <div className="order-3">
            <EvidencePanel report={report} />
          </div>
        </div>
      </main>

      <footer className="mt-8 pb-6 text-center text-xs text-muted">
        Built with CrewAI · FastAPI · React
      </footer>
    </div>
  )
}

const AUTH_TITLES = { login: "Sign in", signup: "Create account", forgot: "Reset password" }

function AuthPage({ mode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) navigate("/", { replace: true })
    })
  }, [navigate])

  if (!supabaseConfigured) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
        <div className="rounded-xl border border-edge bg-panel p-6">
          <h1 className="mb-2 text-2xl font-semibold">Accounts not configured</h1>
          <p className="mb-4 text-sm text-muted">
            This deployment is running in local development mode. Set
            VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign-in.
          </p>
          <Link to="/" className="text-sm text-accent hover:underline">
            ← Back to research
          </Link>
        </div>
      </main>
    )
  }

  const from = location.state?.from?.pathname || "/"

  const handle = async (e) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setBusy(true)
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
        navigate(from, { replace: true })
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (data?.session) navigate("/", { replace: true })
        else setNotice("Check your email to verify your account, then sign in.")
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/login`,
        })
        if (error) throw error
        setNotice("If an account exists for that email, a reset link is on its way.")
      }
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <Helmet>
        <title>{AUTH_TITLES[mode]} · Research Pipeline</title>
      </Helmet>
      <Link to="/" className="mb-8 text-sm text-muted hover:text-ink">
        ← Research Pipeline
      </Link>
      <div className="rounded-xl border border-edge bg-panel p-6">
        <h1 className="mb-1 text-2xl font-semibold">{AUTH_TITLES[mode]}</h1>
        <p className="mb-6 text-sm text-muted">
          Your research sessions are private to you.
        </p>
        <form onSubmit={handle} className="space-y-4">
          <div>
            <label htmlFor="auth-email" className="mb-1 block text-sm font-medium">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          {mode !== "forgot" && (
            <div>
              <label htmlFor="auth-password" className="mb-1 block text-sm font-medium">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm" style={{ color: "var(--color-danger)" }}>
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm" style={{ color: "var(--color-high)" }}>
              {notice}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-lg bg-accent px-4 py-3 font-medium text-white disabled:opacity-50"
          >
            {busy ? "Please wait…" : AUTH_TITLES[mode]}
          </button>
        </form>
        <div className="mt-4 space-y-2 text-sm text-muted">
          {mode === "login" && (
            <>
              <p>
                No account?{" "}
                <Link to="/signup" state={location.state} className="text-accent hover:underline">
                  Sign up
                </Link>
              </p>
              <p>
                <Link to="/forgot" className="text-accent hover:underline">
                  Forgot password?
                </Link>
              </p>
            </>
          )}
          {mode === "signup" && (
            <p>
              Already have an account?{" "}
              <Link to="/login" className="text-accent hover:underline">
                Sign in
              </Link>
            </p>
          )}
          {mode === "forgot" && (
            <p>
              <Link to="/login" className="text-accent hover:underline">
                ← Back to sign in
              </Link>
            </p>
          )}
        </div>
      </div>
    </main>
  )
}

function AccountPage() {
  const navigate = useNavigate()
  const { user, authLoading, logout } = useResearch()
  const [notice, setNotice] = useState(null)

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted">
        Loading…
      </div>
    )
  }
  if (supabaseConfigured && !user) {
    return <Navigate to="/login" replace />
  }

  const handleExport = async () => {
    try {
      const history = await getHistory()
      const payload = {
        exportedAt: new Date().toISOString(),
        account: user?.email || "local-dev-user",
        sessions: history,
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = "my-research-data.json"
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (e) {
      setNotice(String(e.message || e))
    }
  }

  const handleLogout = async () => {
    await logout()
    navigate("/login")
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Helmet>
        <title>Account · Research Pipeline</title>
      </Helmet>
      <Link to="/" className="mb-8 inline-block text-sm text-muted hover:text-ink">
        ← Back to research
      </Link>
      <div className="rounded-xl border border-edge bg-panel p-6">
        <h1 className="mb-4 text-2xl font-semibold">Account</h1>
        <p className="mb-6 text-sm text-muted">
          Signed in as{" "}
          <span className="font-medium text-ink">
            {user?.email || "local development user"}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] rounded-lg border border-edge px-4 py-2 text-sm font-medium hover:bg-surface2"
          >
            Export my data
          </button>
          {user && (
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[44px] rounded-lg border border-edge px-4 py-2 text-sm font-medium hover:bg-surface2"
            >
              Sign out
            </button>
          )}
        </div>
        {notice && <p className="mt-3 text-sm text-muted">{notice}</p>}
        <p className="mt-6 text-xs text-muted">
          To permanently delete your account and all research sessions, contact the
          site owner from the profile of this project.
        </p>
      </div>
    </main>
  )
}

function NotFound() {
  return (
    <main className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="mb-2 text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="text-sm text-accent hover:underline">
        ← Back to research
      </Link>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="/forgot" element={<AuthPage mode="forgot" />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/report/:id" element={<ReportPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
