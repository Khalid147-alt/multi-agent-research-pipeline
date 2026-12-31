import { useEffect, useState } from "react"
import { getHistory } from "../lib/api"

export default function HistorySidebar({ user, onSelect, onDelete, onRename }) {
  const [items, setItems] = useState([])
  const [isAuthenticated, setIsAuthenticated] = useState(false)

  useEffect(() => {
    getHistory()
      .then((data) => {
        setItems(Array.isArray(data) ? data : [])
        // Check if user is authenticated by looking at the items's user_id
        // and comparing with the current user
        if (user && user.id) {
          setIsAuthenticated(true)
        }
      })
      .catch(() => setItems([]))
  }, [user?.id])

  const wrapperClass = ""
    ? ""
    : "bg-panel border border-edge rounded-xl p-4 h-fit sticky top-4"

  return (
    <aside className={wrapperClass}>
      {!wrapperClass && (
        <div className="text-xs uppercase tracking-wider text-muted mb-3">
          Recent research
        </div>
      )}
      {items.length === 0 ? (
        <div className="text-sm text-muted italic">
          No sessions yet.
        </div>
      ) : (
        <ul className="space-y-1">
          {items.slice(0, 20).map((s) => {
            // Determine if this session belongs to the current user
            const isOwnSession = user && s.user_id === user.id
            const statusClass = isOwnSession
              ? "text-[var(--color-high)]"
              : s.status === "complete"
                ? "text-ok"
                : s.status === "failed"
                  ? "text-red-400"
                  : "text-amber"

            return (
              <li key={s.id} className="flex items-center gap-2 min-h-[44px]">
                {/* Lock icon for private sessions */}
                {s.user_id !== user?.id && (
                  <span className="text-[var(--color-muted)] text-xs opacity-80">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="1" y="4" width="22" height="20" rx="2" ry="2" />
                      <path d="M15 3h6v5h-6v-5zm0 6h6v5h-6v-5" />
                    </svg>
                    Private
                  </span>
                )}

                <button
                  onClick={() => onSelect?.(s.id)}
                  className="
                    w-full text-left text-sm px-2 py-2 rounded hover:bg-[var(--color-surface)]/5 transition-colors
                    min-h-[44px]
                    flex items-center gap-2
                    {isOwnSession && 'bg-[var(--color-surface)] border-border'}
                  "
                  title={s.topic}
                >
                  {/* Lock icon for own sessions */}
                  {isOwnSession && (
                    <span className="text-[var(--color-high)] text-xs">
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                        <line x1="9" y1="9" x2="15" y2="9" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                    </span>
                  )}

                  <span className="truncate flex-1">
                    {/* Show "Private to you" for own sessions, otherwise just the topic */}
                    {isOwnSession ? (
                      <>
                        <span className="font-medium">{s.topic}</span>
                        <span className="text-[var(--color-muted)] text-xs ml-1">Private to you</span>
                      </>
                    ) : (
                      <span className="truncate">{s.topic}</span>
                    )}
                  </span>
                </button>
              </li>
            )
          ))}
        </ul>
      )}
    </aside>
  )