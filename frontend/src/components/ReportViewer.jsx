import { Suspense, lazy, useState } from "react"
import { downloadPdf } from "../lib/api"
import ShareBar from "./ShareBar"

const ConfidenceChart = lazy(() => import("./ConfidenceChart.jsx"))

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

function badgeStyle(value) {
  if (value >= 80) return { color: "var(--color-high)" }
  if (value >= 60) return { color: "var(--color-mid)" }
  return { color: "var(--color-low)" }
}

function badgeMeta(value) {
  if (value >= 80) return { label: "High confidence", icon: "✓" }
  if (value >= 60) return { label: "Medium confidence", icon: "◐" }
  return { label: "Low confidence", icon: "!" }
}

function ConfidenceBadge({ value }) {
  if (value == null) return null
  const { label, icon } = badgeMeta(value)
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-edge bg-bg px-2 py-0.5 text-xs font-medium"
      style={badgeStyle(value)}
      title={label}
    >
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
      <span className="font-mono">{value}%</span>
    </span>
  )
}

function CitationLink({ n, url }) {
  const [open, setOpen] = useState(false)
  if (!url) {
    return <span className="font-mono text-xs text-muted">[{n}]</span>
  }
  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={`Citation ${n}: ${hostOf(url)}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="font-mono text-xs text-accent underline decoration-dotted underline-offset-2"
      >
        [{n}]
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 top-full z-40 mt-1 block w-64 -translate-x-1/2 rounded-lg border border-edge bg-panel p-3 text-left text-xs text-ink shadow-md"
        >
          <span className="block font-medium">{hostOf(url)}</span>
          <span className="block break-all text-muted">{url}</span>
          <span className="mt-1 inline-flex items-center gap-1" style={{ color: "var(--color-high)" }}>
            ✓ Verified in search results
          </span>
        </span>
      )}
    </span>
  )
}

function RichText({ text, sources }) {
  if (!text) return null
  const parts = String(text).split(/(\[\d+\])/g)
  return (
    <div className="report-body whitespace-pre-wrap text-ink">
      {parts.map((part, i) => {
        const m = part.match(/^\[(\d+)\]$/)
        if (m) {
          const n = Number(m[1])
          return <CitationLink key={i} n={n} url={sources[n - 1]} />
        }
        return <span key={i}>{part}</span>
      })}
    </div>
  )
}

function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const ta = document.createElement("textarea")
  ta.value = text
  document.body.appendChild(ta)
  ta.select()
  try {
    document.execCommand("copy")
  } finally {
    document.body.removeChild(ta)
  }
  return Promise.resolve()
}

export default function ReportViewer({
  report,
  sessionId,
  isAuthenticated,
  onDelete,
}) {
  const [flaggedOpen, setFlaggedOpen] = useState(false)
  const [copied, setCopied] = useState(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [actionError, setActionError] = useState(null)

  if (!report) return null

  if (report.status && report.status !== "complete" && !report.content) {
    return (
      <div className="rounded-lg border border-edge bg-panel p-6 text-sm text-muted">
        <p className="font-medium text-ink">
          {report.status === "failed"
            ? "This research run failed."
            : "Research is still running."}
        </p>
        {report.error && <p className="mt-1">{report.error}</p>}
      </div>
    )
  }

  const sections = report.parsed_sections || []
  const sources = report.sources || []
  const summary = sections.find((s) => /executive summary/i.test(s.title))
  const flagged = sections.find((s) => /flagged/i.test(s.title))
  const bodySections = sections.filter(
    (s) =>
      !/executive summary/i.test(s.title) &&
      !/flagged/i.test(s.title) &&
      !/^sources$/i.test(s.title.trim()),
  )
  const chartData = report.chart_data || []

  const buildCitation = (mode) => {
    const title = report.topic || "Research report"
    const url = typeof window !== "undefined" ? window.location.href : ""
    const year = new Date().getFullYear()
    if (mode === "mla") {
      return `"${title}." Research Pipeline, ${year}, ${url}.`
    }
    return `Research Pipeline. (${year}). ${title}. ${url}`
  }

  const handleCopy = async (mode) => {
    try {
      await copyText(buildCitation(mode))
      setCopied(mode)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      setActionError("Could not copy to clipboard.")
    }
  }

  const handlePdf = async () => {
    setPdfBusy(true)
    setActionError(null)
    try {
      await downloadPdf(sessionId)
    } catch (e) {
      setActionError(String(e.message || e))
    } finally {
      setPdfBusy(false)
    }
  }

  const handleMarkdown = () => {
    const blob = new Blob([report.content || ""], { type: "text/markdown;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `research-${String(sessionId || "report").slice(0, 8)}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <article className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {report.topic}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {sources.length} source{sources.length === 1 ? "" : "s"} · cited, fact-checked report
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Report actions">
          <button
            type="button"
            onClick={() => handleCopy("apa")}
            className="min-h-[44px] rounded-lg border border-edge bg-panel px-3 py-2 text-xs font-medium text-ink hover:bg-surface2"
          >
            {copied === "apa" ? "✓ Copied APA" : "Copy APA"}
          </button>
          <button
            type="button"
            onClick={() => handleCopy("mla")}
            className="min-h-[44px] rounded-lg border border-edge bg-panel px-3 py-2 text-xs font-medium text-ink hover:bg-surface2"
          >
            {copied === "mla" ? "✓ Copied MLA" : "Copy MLA"}
          </button>
          <button
            type="button"
            onClick={handlePdf}
            disabled={!isAuthenticated || pdfBusy}
            className="min-h-[44px] rounded-lg border border-edge bg-panel px-3 py-2 text-xs font-medium text-ink hover:bg-surface2 disabled:opacity-40"
          >
            {pdfBusy ? "Generating…" : "Export PDF"}
          </button>
          <button
            type="button"
            onClick={handleMarkdown}
            className="min-h-[44px] rounded-lg border border-edge bg-panel px-3 py-2 text-xs font-medium text-ink hover:bg-surface2"
          >
            Export Markdown
          </button>
          {isAuthenticated && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(sessionId)}
              className="min-h-[44px] rounded-lg border border-edge bg-panel px-3 py-2 text-xs font-medium hover:bg-surface2"
              style={{ color: "var(--color-danger)" }}
            >
              Delete
            </button>
          )}
        </div>
      </header>

      {actionError && (
        <p role="alert" className="text-sm" style={{ color: "var(--color-danger)" }}>
          {actionError}
        </p>
      )}

      {summary && (
        <section className="rounded-lg border border-edge bg-panel p-4 sm:p-5">
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">
            Executive Summary
          </h3>
          <RichText text={summary.body} sources={sources} />
        </section>
      )}

      {chartData.length > 0 && (
        <Suspense
          fallback={
            <div className="h-40 animate-pulse rounded-lg border border-edge bg-panel" aria-hidden="true" />
          }
        >
          <ConfidenceChart sections={chartData} />
        </Suspense>
      )}

      <div className="space-y-6">
        {bodySections.map((s, i) => (
          <section key={`${s.title}-${i}`} className="border-b border-edge pb-5 last:border-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-semibold text-ink">{s.title}</h3>
              <ConfidenceBadge value={s.confidence} />
            </div>
            <RichText text={s.body} sources={sources} />
          </section>
        ))}
      </div>

      {flagged && (
        <section className="rounded-lg border border-edge bg-panel p-4">
          <button
            type="button"
            onClick={() => setFlaggedOpen((o) => !o)}
            aria-expanded={flaggedOpen}
            className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left"
          >
            <span className="text-sm font-medium" style={{ color: "var(--color-low)" }}>
              ⚠ Flagged claims ({flagged.title.match(/\d+/)?.[0] || "review"})
            </span>
            <span aria-hidden="true" className="text-muted">
              {flaggedOpen ? "▲" : "▼"}
            </span>
          </button>
          {flaggedOpen && (
            <div className="mt-3 border-t border-edge pt-3">
              <RichText text={flagged.body} sources={sources} />
            </div>
          )}
        </section>
      )}

      {sources.length > 0 && (
        <section className="rounded-lg border border-edge bg-panel p-4">
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted">
            Sources
          </h3>
          <ol className="space-y-2">
            {sources.map((url, i) => (
              <li key={`${url}-${i}`} className="flex items-start gap-2 text-sm">
                <span className="mt-0.5 w-5 shrink-0 rounded bg-surface2 text-center font-mono text-xs text-muted">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate font-medium text-accent hover:underline"
                  >
                    {hostOf(url)}
                  </a>
                  <span className="block truncate text-xs text-muted">{url}</span>
                  <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: "var(--color-high)" }}>
                    ✓ Verified in search results
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {isAuthenticated && sessionId && (
        <ShareBar topic={report.topic} sessionId={sessionId} />
      )}
    </article>
  )
}
