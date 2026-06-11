import { defineConfig } from "vitest/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    globals: true,
    testTimeout: 30_000,
    include: ["tests/**/*.test.ts"],
  },
  // Studio lib files (e.g. graphAdapter.js) imported by root tests use the
  // same source aliases the studio vite build defines, so the root vitest run
  // must resolve them too (otherwise tests/studio-scene.test.ts cannot import
  // graphAdapter.js → @engram/graph-layout).
  resolve: {
    alias: {
      "@engram/graph-layout": resolve(here, "src/graph-layout.ts"),
      "@sentropic/graph": resolve(here, "packages/graph/src/index.ts"),
    },
  },
});
