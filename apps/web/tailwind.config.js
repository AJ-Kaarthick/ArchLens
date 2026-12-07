/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        blueprint: {
          canvas: "#020617",
          surface: "#0f172a",
          accent: "#22d3ee",
        },
      },
    },
  },
  plugins: [],
};
