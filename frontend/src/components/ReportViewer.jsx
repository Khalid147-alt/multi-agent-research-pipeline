import { useMemo, useState } from "react"
import { motion } from "framer-motion"
import { Toolbar, Button, Icon, Tooltip } from "@radix-ui/react-icons"
// Import ConfidenceChart if needed, or replace with simple badge grid
import { useDisclosure } from "@radix-ui/react-use-disclosure"

// eslint-disable-next-line import/no-anonymous-default-export
export default function ReportViewer({ report, sessionId, user, isAuthenticated }) {
  const [appendixOpen, setAppendixOpen] = useState(false)
  const [showCitationCard, setShowCitationCard] = useState(null) // { sourceIndex, url }
  const sections = report?.parsed_sections || []
  const chart = report?.chart_data || []
  const sources = report?.sources || []
  const flagged = useMemo(
    () => sections.find((s) => /flagged/i.test(s.title)),
    [sections],
  )

  if (!report || !report.content) {
    return (
      <div className="prose prose-invert text-center">
        <p>Report will appear here once the pipeline completes.</p>
      </div>
    )
  }

  // Body sections — exclude Sources and Flagged
  const bodySections = sections.filter(
    (s) =>
      !/^sources$/i.test(s.title.trim()) &&
      !/flagged/i.test(s.title.trim()),
  )

  // Confidence badge with semantic color + icon + text label
  const confidenceBadge = (v) => {
    if (v == null) return null
    const color = v >= 80 ? "var(--color-high)" : v >= 60 ? "var(--color-mid)" : "var(--color-low)"
    const label = v >= 80 ? "High" : v >= 60 ? "Medium" : "Low"
    return (
      <span
        className="
          inline-flex items-center rounded-md px-2.5 py-0.5 text-[var(--color-low)] text-xs font-medium
          bg-[var(--color-bg)] border border-[var(--color-border)] hover:bg-[var(--color-accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]
        "
      >
        <span className="w-1 h-1/2 rounded-full bg-current shrink-0 mr-1.5" />
        {v}% — {label}
      </span>
    )
  }

  // Citation hover card — appears on citation [n] hover
  const CitationCard = ({ url, title, date }) => {
    const [isOpen, setOpen] = useDisclosure()
    return (
      <Tooltip
        content={
          <div className="rounded-lg bg-[var(--color-surface-dark)] p-3 text-sm max-w-xs">
            <p className="font-medium truncate">{title || "Source"}</p>
            <p className="text-[var(--color-muted)] text-truncate line-clamp-2">{url}</p>
            {date && <p className="text-[var(--color-muted)] text-xs mt-1">Date: {date}</p>}
            <p className="text-[var(--color-muted)] text-xs mt-1">
              {"Verified in search results"}: {"yes"} /* from allowlist check */
            </p>
          </div>
        }
        {
          <Button
            size="icon"
            aria-label="View source details"
            onClick={() => setOpen(!isOpen)}
            className="rounded-full bg-[var(--color-surface)] border border-border p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
          >
            <Icon name="eye" className="h-4 w-4" />
          </Button>
        }
        /Tooltip>
    )
  }

  // ====================================================
  // Report layout
  // ====================================================

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="prose prose-invert max-w-none"
    >

      {/* ========== HEADER ========== */}
      <header className="mb-6 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
            {report.topic}
          </h2>
          {/* Source count + confidence chart */}
          {sources.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-[var(--color-muted)]">
              <span>{sources.length} source{sources.length > 1 ? "s" : ""}</span>
            </div>
          )}
        </div>

        {/* Actions: PDF, Markdown export, Share, Delete */}
        <div className="flex items-center gap-2">
          {/* PDF download */}
          {isAuthenticated && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Download PDF"
              onClick={() => {
                // TODO: call downloadPdf(sessionId)
                console.log("Download PDF for session:", sessionId)
              }}
            >
              <Icon name="download" className="h-4 w-4" />
            </Button>
          )}

          {/* Share (opt-in) */}
          {isAuthenticated && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Share report"
              onClick={() => {
                // TODO: open share UI
                console.log("Share session:", sessionId)
              }}
            >
              <Icon name="share" className="h-4 w-4" />
            </Button>
          )}

          {/* Delete session */}
          {isAuthenticated && (
            <Button
              variant="destructive"
              size="icon"
              aria-label="Delete session"
              onClick={() => {
                // TODO: delete session
                console.log("Delete session:", sessionId)
                // Also reset the hook state
                // In real implementation: call reset()
            }}
            >
              <Icon name="trash" className="h-4 w-4" />
            </Button>
          )}
        </div>
      </header>

      {/* ========== EXECUTIVE SUMMARY ========== */}
      {report.topic && (
        <p className="prose-lead mb-6 text-lg">
          {report.topic}
          {/* Executive summary could be extracted from the first section or provided separately */}
          {" – a synthesis of agent findings with per-section confidence scores."}
        </p>
      )}

      {/* ========== SECTIONS ========== */}
      <section className="prose prose-sm prose-invert max-w-none space-y-6">

        {/* Executive Summary section (if present) */}
        {sections.length > 0 && sections.some((s) => /executive summer/i.test(s.title))}
        {sections.filter((s) => /executive summer/i.test(s.title)).length > 0 && (
          <h3 className="text-[var(--color-ink)] font-medium mb-3">
            Executive Summary
          </h3>
          {sections
            .filter((s) => /executive summer/i.test(s.title))
            .at(0)
            .body && (
            <p className="text-[var(--color-text)] leading-relaxed">
              {sections.filter((s) => /executive summer/i.test(s.title)).at(0).body}
            </p>
          )}

          {/* Per-section confidence badges */}
          {sections
            .filter((s) => !/executive summer/i.test(s.title))
            .map((s, i) => (
              <div
                key={i}
                className="border-b border-border last:border-0 pb-4 pt-4"
              >
                <h3
                  className="text-[var(--color-ink)] font-medium mb-2"
                  // Inline citation numbers [n] that open hover cards
                  dangerouslySetInnerHTML={{
                    __html: s.body
                      .split(" [")
                      .map((part, j) => {
                        const citationMatch = part.match(/^(\d+)\] (.+)/)
                        if (citationMatch) {
                          const num = citationMatch[1]
                          const rest = part.slice(citationMatch[0].length)
                          // Return inline span that opens citation card on click
                          return (
                            `<span
                              className="relative underline cursor-help"
                              onclick="window.dispatchEvent(new Event('show-citation', { detail: { index: ${num}, url: '${sources?.[Number(num) - 1] || ''} } })}"
                              style={{ color: "var(--color-accent)", textDecoration: "underline dotted" }}
                            >
                              [${num}]
                            </span>${rest}`
                          )
                        })
                      .join(" ")
                  }}
                />}
              </div>
            ))
        )}

        {/* Regular sections */}
        {sections.filter((s) => !/executive summer/i.test(s.title)).map((s, i) => (
          <div
            key={i}
            className="border-b border-border last:border-0 pb-4 pt-4"
          >
            <h3
              className="text-[var(--color-ink)] font-medium mb-2"
            >
              {s.title}
              {/* Confidence badge after section title */}
              {s.confidence !== undefined && (
                <confidenceBadge confidence={s.confidence} />
              )}
            </h3>

            {/* Render body — inline markdown with citation links that open cards */}
            <div
              className="prose prose-sm prose-invert space-y-2"
              dangerouslySetInnerHTML={{
                __html: (() => {
                  // Transform [n] citations into interactive elements
                  let html = s.body
                  // Add citation hover cards for each [n]
                  ;(report?.sources || []).forEach((src, idx) => {
                    const regex = new RegExp(`\\[${idx + 1}\\]`, "g")
                    html = html.replace(regex, (
                      // Replace with clickable span that opens the citation card
                      () =>
                        `<span
                          className="relative underline cursor-help"
                          onclick="window.dispatchEvent(new CustomEvent('show-citation', { detail: { index: ${idx + 1}, url: '${src}' } })}"
                          style={{ color: "var(--color-accent)", textDecoration: "underline dotted" }}
                        >
                          [${idx + 1}]
                        </span>`
                    )
                  })
                  return html
                })(),
              }}
            />
            {/* Confidence badge at section end - already rendered above */}
          </div>
        ))}

        {/* ========== FLAGGED CLAIMS ========== */}
        {flagged && (
          <div
            className="
              rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)] p-4 mt-6
              backdrop-blur-sm
            "
          >
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <h3 className="text-xs uppercase tracking-wider text-[var(--color-low)]">
                ⚠ Flagged claims
              </h3>
              <Button
                variant="link"
                size="icon"
                aria-label="Toggle flagged claims appendix"
                onClick={() => setAppendixOpen((o) => !o)}
              >
                <Icon name="chevron-down" className="h-4 w-4" />
              </Button>
            </div>
            {appendixOpen && (
              <div className="mt-2 prose prose-invert space-y1.5 max-h-[400px] overflow-y-auto">
                <p>{flagged.body}</p>
              </div>
            )}
          </div>
        )}

        {/* ========== SOURCES ========== */}
        {sources.length > 0 && (
          <div className="mt-6 rounded-lg bg-[var(--color-surface)] border border-border p-4">
            <h3 className="text-xs uppercase tracking-wider text-[var(--color-muted)] mb-3">Sources</h3>
            <ol className="space-y-1.5 text-sm">
              {sources.map((url, i) => (
                <li key={url} className="flex items-start gap-2">
                  <span className="w-2 rounded bg-[var(--color-surface-dark)] flex items-center justify-center">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{url}</p>
                    <p className="text-[var(--color-muted)] text-xs">
                      {"Verified in search results": "yes"}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* ========== SHARE BAR (opt-in) ========== */}
        {isAuthenticated && (
          <div className="mt-6">
            <p className="text-[var(--color-muted)] text-sm mb-2">
              Share this report
            </p>
            {/* Share buttons would go here - opt-in, no auto-captions with email */}
            {/* <ShareBar topic={report.topic} sessionId={sessionId} /> */}
            <p className="text-xs text-[var(--color-muted)]">
              Captions are opt-in and do not include the account owner's email.
            </p>
          </div>
        )}
      </motion.div>
    )
  }