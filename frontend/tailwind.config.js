/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "rgb(var(--bg-canvas) / <alpha-value>)",
        surface: "rgb(var(--bg-surface) / <alpha-value>)",
        "surface-muted": "rgb(var(--bg-surface-muted) / <alpha-value>)",
        rail: "rgb(var(--bg-rail) / <alpha-value>)",
        "auth-panel": "rgb(var(--bg-auth-panel) / <alpha-value>)",
        "auth-form": "rgb(var(--bg-auth-form) / <alpha-value>)",
        subtle: "rgb(var(--border-subtle) / <alpha-value>)",
        ink: "rgb(var(--text-primary) / <alpha-value>)",
        "ink-secondary": "rgb(var(--text-secondary) / <alpha-value>)",
        "ink-muted": "rgb(var(--text-muted) / <alpha-value>)",
        brand: {
          DEFAULT: "rgb(var(--accent) / <alpha-value>)",
          hover: "rgb(var(--accent-hover) / <alpha-value>)",
          fg: "rgb(var(--accent-fg) / <alpha-value>)",
          text: "rgb(var(--accent-text) / <alpha-value>)",
        },
      },
    },
  },
  plugins: [],
};
