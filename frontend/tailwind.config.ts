import type { Config } from "tailwindcss";
import containerQueries from "@tailwindcss/container-queries";

// Design tokens carried over 1:1 from the HTML build (assets/js/tailwind.config.js).
// Fonts point at the next/font CSS variables set in app/layout.tsx.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-k2d)", "Helvetica", "Arial", "sans-serif"],
        sans: ["var(--font-roboto)", "Helvetica", "Arial", "sans-serif"],
      },
      colors: {
        forest: { 950: "#06201F", 900: "#0C3130", 800: "#103C3B", 700: "#1E4645", 600: "#2C5A58" },
        brand: {
          50: "#EBF8F2", 100: "#D2F0E3", 200: "#A6E3C9", 300: "#6FE0B4", 400: "#2FB683",
          500: "#0E8F62", 600: "#0B7A53", 700: "#086244", 800: "#064C35",
        },
        gold: { 100: "#FBF0D9", 200: "#F6E0B0", 300: "#F0C977", 400: "#E8B04B", 500: "#D29A2F", 700: "#8A5F0D" },
        paper: { DEFAULT: "#F5F1E8", 200: "#ECE5D6", 300: "#DCD2BE" },
        ink: { 900: "#12302F", 700: "#2F4A50", 500: "#5D7275", 300: "#9BACAD", 100: "#E2E9E7" },
      },
      maxWidth: { site: "1280px" },
      boxShadow: {
        poster: "0 40px 80px -30px rgba(0, 0, 0, .65)",
        lift: "0 24px 50px -24px rgba(12, 49, 48, .35)",
        gold: "0 12px 40px -12px rgba(232, 176, 75, .65)",
      },
    },
  },
  plugins: [containerQueries],
};

export default config;
