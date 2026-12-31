import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { Helmet } from "react-helmet-async"
import ReportViewer from "../components/ReportViewer.jsx"
import { getReportById } from "../lib/api.js"
import { metaFor } from "../lib/seo.js"
import { supabaseConfigured } from "../lib/supabase.js"

export default function ReportPage() {
  const { id } = useParams()
  const [report, setReport] = useState(null)
  const [reportStatus, setReportStatus] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErr(null)
    setReport(null)
    setReportStatus(null)

    getReportById(id)
      .then((data) => {
        if (cancelled) return
        if (data?.content) {
          setReport(data)
        } else {
          setReportStatus(data)
        }
      })
      .catch((e) => {
        if (!cancelled) setErr(String(e.message || e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [id])

  const meta = metaFor({
    title: report?.topic || "Research report",
    description: report?.topic
      ? `AI-generated research report on "${report.topic}" — cited, fact-checked, with confidence scores.`
      : undefined,
    type: "article",
  })

  return (
    <div className="mx-auto min-h-screen max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <Helmet>
        <title>{meta.title}</title>
        <meta name="description" content={meta.description} />
        <meta property="og:title" content={meta.og.title} />
        <meta property="og:description" content={meta.og.description} />
        <meta property="og:type" content={meta.og.type} />
      </Helmet>

      <header className="mb-6 flex items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center rounded-lg border border-edge px-3 py-2 text-sm text-muted hover:text-ink"
        >
          ← New research
        </Link>
      </header>

      {loading && (
        <div className="rounded-lg border border-edge bg-panel p-8 text-center text-muted">
          Loading report…
        </div>
      )}

      {err && !loading && (
        <div
          role="alert"
          className="rounded-lg border border-edge bg-panel p-4 text-sm"
          style={{ color: "var(--color-danger)" }}
        >
          Couldn't load report: {err}
          {!supabaseConfigured && (
            <p className="mt-2 text-muted">
              Sign-in is not configured in this environment; only local sessions are available.
            </p>
          )}
        </div>
      )}

      {reportStatus && !loading && !err && (
        <div className="rounded-lg border border-edge bg-panel p-6 text-sm text-muted">
          <p className="font-medium text-ink">
            {reportStatus.status === "failed"
              ? "This research run failed."
              : reportStatus.status === "not_found"
                ? "Report not found."
                : "This report is still being generated."}
          </p>
          {reportStatus.error && <p className="mt-1">{reportStatus.error}</p>}
        </div>
      )}

      {!loading && !err && report && (
        <ReportViewer report={report} sessionId={id} isAuthenticated />
      )}
    </div>
  )
}
