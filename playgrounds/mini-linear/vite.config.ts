import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import tailwind from "@tailwindcss/vite";

export default defineConfig({
  plugins: [vue(), tailwind()],
  test: { include: ["tests/*.test.ts"] },
  server: {
    fs: {
      allow: [import.meta.dirname],
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", `${import.meta.dirname}/.local/**`],
    },
    watch: { ignored: [`${import.meta.dirname}/.local/**`] },
  },
});
