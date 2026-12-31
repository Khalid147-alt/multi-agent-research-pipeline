import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

function barColor(v) {
  if (v >= 80) return "var(--color-high)"
  if (v >= 60) return "var(--color-mid)"
  return "var(--color-low)"
}

export default function ConfidenceChart({ sections }) {
  if (!sections || sections.length === 0) return null
  const data = sections.map((s) => ({ name: s.title, value: s.confidence }))

  return (
    <div className="rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] p-4">
      <div className="text-xs uppercase tracking-wider text-[var(--color-muted)] mb-3">
        Confidence per section
      </div>
      <ResponsiveContainer width="100%" height={Math.max(180, 44 * data.length)}>
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 24, top: 4, bottom: 4 }}>
          <CartesianGrid
            stroke="var(--color-muted)"
            strokeDasharray="3 3"
          />
          <XAxis
            type="number"
            domain={[0, 100]}
            tick={{ fill: var(--color-muted), fontSize: 11 }}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fill: var(--color-muted), fontSize: 11 }}
            width={110}
          />
          <Tooltip
            cursor={{ fill: "var(--color-bg)" }}
            contentStyle={{
              background: "var(--color-bg)",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              color: var(--color-text),
            }}
            formatter={(v) => `${v}%`}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {data.map((entry, i) => (
              <Cell key={i} fill={barColor(entry.value)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}