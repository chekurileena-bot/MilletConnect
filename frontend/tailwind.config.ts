import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        millet: {
          green: "#276749",
          "green-dark": "#164B35",
          "green-hover": "#1E523A",
          sage: "#5F9B6D",
          "sage-soft": "#E8F3E9",
          cream: "#FAF8F0",
          "cream-deep": "#F2EDE0",
          ink: "#24352C",
          muted: "#718078",
          accent: "#D9A441",
          "accent-soft": "#FDF6E7",
          border: "#E2E6DC",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "-apple-system", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
