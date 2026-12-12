import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));

// The optional peer `@sentropic/llm-mesh` is installed at the pinned version by
// CI. A stale local install (0.1.0) publishes no `./facade` or `./node` export
// subpath, so Vite cannot even resolve src/scrap/mesh-host.ts, whose lazy peer
// imports are static specifiers. Alias exactly those two subpaths to an inert
// test stub, and only when the installed package lacks them: on a pinned
// install this list is empty and the real modules load unchanged.
const peerManifest = resolve(here, "node_modules/@sentropic/llm-mesh/package.json");
const peerExports = (existsSync(peerManifest)
  ? (JSON.parse(readFileSync(peerManifest, "utf8")) as { exports?: Record<string, unknown> }).exports
  : undefined) ?? {};
const peerSubpathsMissing = !Object.hasOwn(peerExports, "./facade") || !Object.hasOwn(peerExports, "./node");
const stalePeerAlias = peerSubpathsMissing
  ? [{
    find: /^@sentropic\/llm-mesh\/(?:facade|node)$/,
    replacement: resolve(here, "tests/helpers/llm-mesh-peer-stub.ts"),
  }]
  : [];

export default defineConfig({
  test: {
    globals: true,
    testTimeout: 30_000,
    include: ["tests/**/*.test.ts"],
  },
  // Studio lib files (e.g. graphAdapter.js) imported by root tests use the
  // same source aliases the studio vite build defines, so the root vitest run
  // must resolve them too (otherwise tests/studio-scene.test.ts cannot import
  // graphAdapter.js → @graphify/graph-layout). `@sentropic/graph` is NOT
  // aliased: it resolves to the published package from node_modules.
  resolve: {
    alias: [
      { find: "@graphify/graph-layout", replacement: resolve(here, "src/graph-layout.ts") },
      ...stalePeerAlias,
    ],
  },
});
