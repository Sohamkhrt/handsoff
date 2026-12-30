import { defineConfig } from "vite";

/** Bundles the extension's page script into one file, committed so the folder loads as it is. */
export default defineConfig({
  publicDir: false,
  define: { global: "globalThis" },
  build: {
    outDir: "../extension",
    emptyOutDir: false,
    lib: { entry: "extension-src/warn.ts", formats: ["iife"], name: "handsoffWarn", fileName: () => "warn.js" },
  },
});
