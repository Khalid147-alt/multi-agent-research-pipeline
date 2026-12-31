import { useEffect, useMemo, useState } from "react"
import { getHistory } from "../lib/api"

function dateLabel(iso) {
  if (!iso) return "Earlier"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "Earlier"
  const today = new Date()
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  if (sameDay(d, today)) return "Today"
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(d, yesterday)) return "Yesterday"
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

function LockIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

function StatusIcon({ status }) {
  if (status === "complete") return <span aria-label="Complete" className="text-ok">✓</span>
  if (status === "failed") return <span aria-label="Failed" className="text-danger">✕</span>
  return <span aria-label="In progress" className="text-amber">●</span>
}

export default function HistorySidebar({ user, activeId, onSelect, refreshKey }) {
  const [items, setItems] = useState([])
  const [query, setQuery] = useState("")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    getHistory()
      .then((data) => {
        if (active) setItems(Array.isArray(data) ? data : [])
      })
      .catch(() => {
        if (active) setItems([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user?.id, refreshKey])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = items.filter((s) =>
      (s.topic || "").toLowerCase().includes(q),
    )
    const map = new Map()
    for (const s of filtered) {
      const label = dateLabel(s.created_at)
      if (!map.has(label)) map.set(label, [])
      map.get(label).push(s)
    }
    return Array.from(map.entries())
  }, [items, query])

  return (
    <aside
      aria-label="Research history"
      className="h-fit rounded-lg border border-edge bg-panel p-4 lg:sticky lg:top-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted">
          History
        </h2>
        <span className="inline-flex items-center gap-1 text-[11px] text-muted">
          <LockIcon /> Private to you
        </span>
      </div>

      <label htmlFor="history-search" className="sr-only">
        Search history
      </label>
      <input
        id="history-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your research…"
        className="mb-3 w-full min-h-[44px] rounded-lg border border-edge bg-bg px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent"
      />

      {loading ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : groups.length === 0 ? (
        <p className="text-sm italic text-muted">
          {items.length === 0 ? "No sessions yet." : "No matches."}
        </p>
      ) : (
        <div className="space-y-4">
          {groups.map(([label, list]) => (
            <div key={label}>
              <h3 className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted">
                {label}
              </h3>
              <ul className="space-y-1">
                {list.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => onSelect?.(s.id)}
                      aria-current={activeId === s.id ? "true" : undefined}
                      className={`flex min-h-[44px] w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition hover:bg-surface2 ${
                        activeId === s.id ? "bg-surface2" : ""
                      }`}
                      title={s.topic}
                    >
                      <StatusIcon status={s.status} />
                      <span className="min-w-0 flex-1 truncate">{s.topic}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="mt-4 flex items-center gap-1 text-[11px] text-muted">
        <LockIcon /> Only you can see these sessions.
      </p>
    </aside>
  )
}
