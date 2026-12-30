import { defineConfig } from "vite";

/** Bundles the API into one plain file that the host runs as it is. */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: "api-src/check.ts",
    outDir: "server",
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: "check.js", codeSplitting: false } },
    minify: false,
  },
  ssr: { noExternal: true },
});
