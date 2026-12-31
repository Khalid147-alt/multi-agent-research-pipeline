/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--color-bg)",
        panel: "var(--color-surface)",
        surface2: "var(--color-surface-2)",
        edge: "var(--color-border)",
        ink: "var(--color-text)",
        muted: "var(--color-muted)",
        accent: "var(--color-accent)",
        amber: "var(--color-low)",
        ok: "var(--color-high)",
        low: "var(--color-low)",
        danger: "var(--color-danger)",
      },
      borderRadius: {
        DEFAULT: "12px",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["Source Serif 4", "Georgia", "serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
}
