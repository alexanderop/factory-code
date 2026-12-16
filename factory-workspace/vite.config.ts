import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    assetsInlineLimit: (path) => (/\.woff2?$/.test(path) ? false : undefined),
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "icons", test: /node_modules[\\/]lucide[\\/]/ }],
        },
      },
    },
  },
});
