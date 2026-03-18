import { resolve } from "node:path";
import { defineConfig } from "vite";

/**
 * Vite config for building the Chrome extension.
 *
 * Outputs each entry point as a standalone JS file with no code splitting,
 * matching the paths expected by manifest.json.
 */
export default defineConfig({
  build: {
    outDir: "dist",
    emptyDirOnBuildStart: true,
    rollupOptions: {
      input: {
        "src/background/service-worker": resolve(__dirname, "src/background/service-worker.ts"),
        "src/content/content-script": resolve(__dirname, "src/content/content-script.ts"),
        "src/sidepanel/sidepanel": resolve(__dirname, "src/sidepanel/sidepanel.ts"),
      },
      output: {
        entryFileNames: "[name].js",
        // Inline all shared code — service workers can't use dynamic imports
        inlineDynamicImports: false,
      },
    },
    minify: false,
    target: "esnext",
    modulePreload: false,
    // Emit CSS alongside the importing JS entry
    cssCodeSplit: true,
  },
  publicDir: "public",
});
