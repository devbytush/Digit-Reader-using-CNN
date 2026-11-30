/** Colours are theme-aware CSS variables (see src/index.css), so every component re-themes together.
 *  The legacy token names (ink, paper, desk, rule, stamp ...) are kept and re-pointed at the glass palette. */
const c = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        desk:      { DEFAULT: c("bg"), light: c("bg-2"), 2: c("bg-2") },
        paper:     { DEFAULT: c("paper"), dim: c("paper-dim") },
        ink:       { DEFAULT: c("ink"), deep: c("ink-deep"), glow: c("ink") },
        stamp:     { DEFAULT: c("stamp"), deep: c("stamp-deep"), glow: c("stamp") },
        violet:    c("violet"),
        muted:     c("muted"),
        "on-desk": { DEFAULT: c("text"), muted: c("muted") },
        rule:      { DEFAULT: c("rule"), soft: c("rule-soft"), dim: c("rule-dim") },
        amber:     c("amber"),
      },
      fontFamily: {
        display: ['"Space Grotesk"', "system-ui", "sans-serif"],
        body:    ["Inter", "system-ui", "sans-serif"],
        mono:    ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      boxShadow: {
        card: "var(--shadow)",
        glow: "0 0 40px rgb(var(--ink) / 0.25)",
      },
      animation: {
        "pulse-soft": "pulseSoft 2s ease-in-out infinite",
        "fade-in": "fadeIn 0.5s ease-out forwards",
      },
      keyframes: {
        pulseSoft: { "0%,100%": { opacity: "1" }, "50%": { opacity: "0.5" } },
        fadeIn: { from: { opacity: "0" }, to: { opacity: "1" } },
      },
    },
  },
  plugins: [],
};
