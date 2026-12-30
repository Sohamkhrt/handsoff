import { defineConfig } from "vite";

export default defineConfig({
  define: { global: "globalThis" },
  build: { chunkSizeWarningLimit: 2000, rollupOptions: { input: { main: "index.html", embed: "embed.html" } } },
});
