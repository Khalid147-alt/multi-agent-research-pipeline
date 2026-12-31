import { useEffect, useState } from "react"

const EXAMPLES = [
  "AI impact on software engineering jobs 2025",
  "Latest breakthroughs in fusion energy research",
  "Effectiveness of intermittent fasting for metabolic health",
  "How quantum computers will disrupt cryptography",
  "Economic effects of remote work post-2020",
]

export default function TopicInput({ onSubmit, disabled }) {
  const [value, setValue] = useState("")
  const [placeholderIdx, setPlaceholderIdx] = useState(0)

  useEffect(() => {
    const t = setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % EXAMPLES.length)
    }, 3200)
    return () => clearInterval(t)
  }, [])

  const trimmed = value.trim()
  const tooShort = value.length > 0 && trimmed.length < 5

  const handle = (e) => {
    e.preventDefault()
    if (disabled || trimmed.length < 5) return
    onSubmit(trimmed)
  }

  return (
    <form onSubmit={handle} className="w-full" noValidate>
      <label htmlFor="topic-input" className="sr-only">
        Research topic
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="topic-input"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={`e.g. ${EXAMPLES[placeholderIdx]}`}
          disabled={disabled}
          maxLength={300}
          aria-invalid={tooShort}
          aria-describedby="topic-help"
          className="w-full min-h-[44px] rounded-lg border border-edge bg-panel px-4 py-3 text-base text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || trimmed.length < 5}
          className="min-h-[44px] rounded-lg bg-accent px-5 py-3 font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Research
        </button>
      </div>
      <p
        id="topic-help"
        role={tooShort ? "alert" : undefined}
        className={`mt-2 text-xs ${tooShort ? "text-low" : "text-muted"}`}
      >
        {tooShort
          ? "Please enter at least 5 characters."
          : "4 AI agents will search, analyze, fact-check, and write a cited report."}
      </p>
    </form>
  )
}
