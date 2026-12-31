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
  const data = sections.map((s) => ({
    name: s.name || s.title || "Section",
    value: s.confidence ?? s.value ?? 0,
  }))

  return (
    <div className="rounded-lg border border-edge bg-panel p-4">
      <div className="mb-3 text-xs font-medium uppercase tracking-wider text-muted">
        Confidence per section
      </div>
      <ResponsiveContainer width="100%" height={Math.max(180, 44 * data.length)}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ left: 4, right: 24, top: 4, bottom: 4 }}
        >
          <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
          <XAxis
            type="number"
            domain={[0, 100]}
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            width={110}
          />
          <Tooltip
            cursor={{ fill: "var(--color-surface-2)" }}
            contentStyle={{
              background: "var(--color-surface)",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              color: "var(--color-text)",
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
