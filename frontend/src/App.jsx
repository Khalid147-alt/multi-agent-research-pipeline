import { useMemo, useState } from "react"
import { Routes, Route, useNavigate } from "react-router-dom"
import { Helmet } from "react-helmet-async"
import { motion, AnimatePresence } from "framer-motion"
import TopicInput from "./components/TopicInput.jsx"
import { useResearch } from "./hooks/useResearch.js"
import { metaFor } from "./lib/seo.js"

// Vertical timeline replaces the four agent cards
const ProgressTimeline = ({ events, state }) => {
  // Group events by stage
  const stages = ["Researching", "Analyzing", "Fact-checking", "Writing"]
  const stageOrder = { Researcher: 0, Analyst: 1, FactChecker: 2, Writer: 3 }

  // Calculate progress percentage from events
  const completedStages = events
    .filter((e) => e.type === "agent_finish")
    .sort((a, b) => (stageOrder[a.agent] || 0) - (stageOrder[b.agent] || 0))
    .length

  const percent = Math.round((completedStages / 4) * 100)

  return (
    <div className="space-y-2">
      {stages.map((stage, i) => {
        const stageEvents = events.filter(
          (e) => (e.agent || "").includes(stage.replace("ing", "")).toLowerCase()
        )
        const finished = stageEvents.some((e) => e.type === "agent_finish")
        const active = stageEvents.some((e) => e.type === "agent_start" || e.type === "tool_use")

        return (
          <div
            key={i}
            className="
              flex items-baseline gap-2 py-1 border-b border-border last:border-0
              bg-[var(--color-surface)] text-[var(--color-ink)] last:mb-0
            "
          >
            <span
              className="
                w-1 h-1/2 rounded-full bg-[var(--color-accent)]
                shrink-0 transition-colors Duration 200
                group/indicator:opacity-0 group/indicator:hover:opacity-100
              "
            />
            <span className="text-xs font-medium capitalize">
              {stage}
            </span>
            <span className="text-[var(--color-muted)] text-opacity-60">
              {finished ? "✓" : active ? "●" : "○"}
            </span>
            {finished && (
              <span className="text-[var(--color-high)] text-xs">
                {(events.filter((e) => e.agent?.includes(stage.replace("ing", "")) && e.type === "agent_finish")
                    .at(0)?.preview || "--")
                    .substring(0, 20)}
                </span>
            )}
          </div>
        )
      })}
      <div className="text-[var(--color-muted)] text-xs">
        {percent}% complete
      </div>
    </div>
  )
}

// Empty state with 3 example topics
const EmptyState = () => (
  <div className="bg-[var(--color-surface)] border border-border rounded-lg p-8 text-center text-[var(--color-muted)]">
    <h3 className="text-[var(--color-ink)] font-medium mb-2">Start a research project</h3>
    <p className="mb-6">
      Enter a topic (5+ characters) to begin. Our four agents will research, analyze, fact-check,
      and write a cited report with per-section confidence scores.
    </p>
    <div className="space-y-3">
      {["AI impact on jobs", "Fusion energy breakthroughs", "Intermittent fasting health effects"].map(
        (topic, i) => (
          <button
            key={i}
            onClick={() => {
              // TODO: call startResearch(topic) — passed via context in real usage
              console.log("Would start research with topic:", topic)
            }}
            className="
              w-full justify-center rounded-lg border border-border hover:bg-[var(--color-accent)]/10
              px-4 py-2 text-sm font-medium text-[var(--color-accent)] transition-colors
            "
          >
            {topic}
          </button>
        )
      )}
    </div>
  </div>
}

// Account button — shows when user is authenticated
const AccountButton = ({ user, onLogout }) => (
  <button
    aria-label="Account menu"
    className="
      relative inline-flex items-center rounded-full
      bg-[var(--color-surface)] border border-border px-3 py-1.5 text-sm font-medium text-[var(--color-ink)]
      hover:bg-[var(--color-surface-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]
    "
  >
    <span className="flex items-center gap-2">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="group-hover:text-[var(--color-accent)]"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M8 14s1.5 2 4 2 4-2 4-2" />
        <line x1="9" y1="9" x2=15" y2="9" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
      <span>{user?.email?.split("@")[0] || "Khalid"}</span>
    </span>
  </button>
)

// ====================================================
// HomePage — redesigned with 3-column layout, timeline, etc.
// ====================================================
function HomePage() {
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
    startResearch,
    cancel,
    reset,
  } = useResearch()

  // Compact: show account button only when authed
  const showAccount = isAuthenticated && user

  return (
    <div className="min-h-screen bg-background text-[var(--color-text)]">
      <Helmet>
        <title>Research Pipeline</title>
        <meta
          name="description"
          content="Multi-agent research: submit a topic, watch 4 agents collaborate, get a cited report with confidence scores."
        />
      </Helmet>

      <header className="border-b border-border bg-[var(--color-surface)]/80 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Research <span className="accent-color">Pipeline</span>
            </h1>
            {showAccount && (
              <AccountButton user={user} onLogout={reset} />
            )}
          </div>

          {/* Mobile-only search/NEW button */}
          {window.innerWidth < 1024 ? (
            <div className="flex items-center gap-2">
              <TopicInput onSubmit={startResearch} disabled={state === "running"} />
              <button
                onClick={reset}
                className="hidden sm:inline-flex items-center rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
              >
                New research
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <main className="max-w-[1400px] mx-auto p-4 sm:p-6">

        {/* ========== TOP BAR: actions + error/empty state ========== */}
        {state === "error" && (
          <div className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-lg p-4 mb-6">
            <p className="text-[var(--color-low)] mb-2">
              {errorMsg || "An error occurred. Select Retry to try again."}
            </p>
            {sessionId && (
              <button
                onClick={reset}
                className="
                  w-full justify-center rounded-lg border border-[var(--color-accent)] px-4 py-2 text-sm font-medium text-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]
                >
                  Retry
                </button>
            )}
          </div>
        )}

        {state === "idle" && !report && (
          <EmptyState />
        )}

        {/* ========== SECTION: Progress + Topic ========== */}
        {state !== "idle" && (
          <div className="mb-6 rounded-lg border border-border bg-[var(--color-surface)] p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-xs uppercase tracking-wider text-[var(--color-muted)]">Researching</p>
                <p className="font-medium break-words">{topic}</p>
              </div>
              <ProgressBar percent={progress} />
            </div>
            <ProgressTimeline events={events} state={state} />
          </div>
        )}

        {/* ========== THREE-COLUMN LAYOUT ========== */}
        <div className="grid grid-cols-1 lg:grid-cols-[260px,1fr,280px] gap-6">

          {/* ========== LEFT: History (searchable, grouped by date, rename, delete) ========== */}
          <div className="lg:col-span-1 space-y-3">
            <HistorySidebar
              user={user}
              onSelect={(id) => {
                // Navigate to report page
                // In real implementation: navigate to /report/${id}
                console.log("View report:", id)
              }}
              onDelete={(id) => {
                // Delete session
                console.log("Delete session:", id)
                reset()
              }}
              onRename={(id, newTopic) => {
                // Rename session
                console.log("Rename session:", id, "to", newTopic)
              }}
            />
          </div>

          {/* ========== CENTER: The Report ========== */}
          <div lg:col-span-1 space-y-6>

            {/* When research is in progress, show partial results with skeletons */}
            {state === "running" && (
              <div className="prose max-w-none prose-invert">
                <h2 className="text-[var(--color-ink)] font-medium mb-4">Research in progress</h2>
                <div class="space-y-3">
                  {/* Skeleton sections for report body */}
                  {[...Array(3)].map((_, i) => (
                    <div
                      key={i}
                      className="
                        rounded-lg bg-[var(--color-surface-dark)] p-3 mb-2
                        animate-pulse border-border
                      "
                    >
                      <p className="text-[var(--color-muted)] text-sm h-6">
                        Section content placeholder
                      </p>
                    </div>
                  ))}
                  {/* Skeleton confidence chart */}
                  <div className="h-6 bg-[var(--color-surface-dark)] rounded animate-pulse border-border w-full max-w-xs"></div>
                </div>
                <p className="text-xs text-[var(--color-muted)] mt-2">
                  Agents are researching <span className="font-medium">{topic}</span>...
                </p>
              </div>
            )}

            {/* When complete, show the ReportViewer */}
            {state === "complete" && report && (
              <ReportViewer
                report={report}
                sessionId={sessionId}
                user={user}
                isAuthenticated={isAuthenticated}
              />
            )}

            {/* When error, show friendly error with Retry */}
            {state === "error" && (
              <div className="prose prose-invert">
                <p className="text-[var(--color-low)] mb-4">
                  {errorMsg || "Research failed. Select Retry to try again."}
                </p>
                {sessionId && (
                  <button
                    onClick={reset}
                    className="
                      w-full justify-center rounded-lg border-[var(--color-accent)] px-4 py-2 text-sm font-medium text-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]
                    >
                      Retry
                    </button>
                )}
              </div>
            )}
          </div>

          {/* ========== RIGHT: Evidence panel — sources with hover cards ========== */}
          <div lg:col-span-1 space-y-3">
            {/* Only show when we have a report with sources */}
            {report && report.sources && report.sources.length > 0 && (
              <div className="rounded-lg bg-[var(--color-surface)] border border-border p-4">
                <h3 className="text-xs uppercase tracking-wider text-[var(--color-muted)] mb-3">Evidence</h3>
                <ol className="space-y-1.5 text-sm">
                  {report.sources.map((url, i) => {
                    const title = `Source ${i + 1}`
                    return (
                      <li
                        key={url}
                        className="
                          hover:bg-[var(--color-accent)]/10 transition-colors
                          rounded-sm p-2.5 cursor-help
                        "
                        onMouseEnter={() => console.log("Show hover card for:", url)}
                        onMouseLeave={() => console.log("Hide hover card")}
                        role="button"
                        tabindex="0"
                        aria-label={`View source ${title}: ${url}`}
                        style={{
                          // In a full implementation, this would be a clickable card
                          // showing title, domain, date, verification status
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-8 rounded bg-[var(--color-surface-dark)] flex items-center justify-center">
                            <span className="text-[var(--color-muted)] text-xs">{i + 1}</span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-medium truncate">{title}</p>
                            <p className="text-[var(--color-muted)] text-xs truncate">{url}</p>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}

            {/* No sources yet state */}
            {!report || (report && (!report.sources || report.sources.length === 0)) && (
              <p className="text-[var(--color-muted)] text-sm">
                No sources yet. The report will appear here once the research pipeline completes.
              </p>
            )}
          </div>
        </div>
      </main>

      {/* ========== FOOTER ========== */}
      <footer className="mt-8 text-xs text-[var(--color-muted)] text-center">
        Built with CrewAI · FastAPI · React. Portfolio project by Khalid Hussain.
        {/* Show privacy notice when authenticated */}
        {showAccount && (
          <span className="ml-2 text-[var(--color-muted)]">
            • {"Private to you".split("").map((c, i) => (
              <span key={i} className="opacity-75">
                {c}
              </span>
            )}.}
          </span>
        )}
      </footer>
    </div>
  )
}

// ====================================================
// ReportPage — deep-link page
// ====================================================
function ReportPage() {
  const { id } = useParams()
  const { report, err, loading, user, isAuthenticated } = useResearch()

  // Page-level meta
  const meta = metaFor({
    title: report?.topic || "Research report",
    description:
      report?.topic
        ? `AI-generated research report on "${report.topic}" — cited, fact-checked, with confidence scores.`
      : undefined,
  })

  return (
    <div className="min-h-screen bg-background text-[var(--color-text)]">
      <Helmet>
        <title>{meta.title}</title>
        <meta
          name="description"
          content={meta.description}
        />
        <meta property="og:title" content={meta.og.title} />
        <meta property="og:description" content={meta.og.description} />
        <meta property="og:type" content={meta.og.type} />
        <meta property="og:url" content={meta.og.url} />
        <meta property="og:site_name" content={meta.og.siteName} />
        <meta name="twitter:card" content={meta.twitter.card} />
        <meta name="twitter:title" content={meta.twitter.title} />
        <meta name="twitter:description" content={meta.twitter.description} />
      </header>

      <header className="border-b border-border bg-[var(--color-surface)]/80 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <Link
            to="/"
            className="
              text-sm text-[var(--color-muted)] hover:text-[var(--color-ink)]
              border border-border rounded-lg px-3 py-1.5 inline-flex items-center
            "
          >
            ← New research
          </Link>
          <span className="text-xs text-[var(--color-muted)] font-mono break-all">
            /report/{id}
          </span>
        </div>
      </header>

      <main className="max-w-[1400px] mx-auto p-4 sm:p-6">

        {loading && (
          <div className="prose prose-invert text-center">
            <p>Loading report…</p>
          </div>
        )}

        {err && !loading && (
          <div className="prose prose-invert">
            <p className="text-[var(--color-low)]">
              Couldn't load report: {err}
              {/* Retry button */}
              {sessionId && (
                <button
                  onClick={() => {
                    // Reset and re-fetch
                    console.log("Retry loading report for session:", sessionId)
                  }}
                  className="
                    rounded-lg border-[var(--color-accent)] px-4 py-2 text-sm font-medium text-[var(--color-accent)]
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]
                  "
                >
                  Retry
                </button>
              )}
            </p>
          </div>
        )}

        {!loading && !err && report && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="prose prose-invert max-w-none"
          >
            <ReportViewer
              report={report}
              sessionId={id}
              user={user}
              isAuthenticated={isAuthenticated}
            />
          </motion.div>)
        )}
      </main>

      <footer className="mt-8 text-[var(--color-muted)] text-center">
        Built with CrewAI · FastAPI · React. Portfolio project by Khalid Hussain.
      </footer>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/report/:id" element={<ReportPage />} />
    </Routes>
  )
}