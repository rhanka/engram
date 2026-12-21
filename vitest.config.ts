import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));

// Root aliases shared by every project: the studio lib files (e.g.
// graphAdapter.js) imported by root tests need the source alias the studio vite
// build defines, otherwise tests/studio-scene.test.ts cannot import
// graphAdapter.js → @graphify/graph-layout. `@sentropic/graph` is NOT aliased:
// it resolves to the published package from node_modules.
const sharedAlias = [{ find: "@graphify/graph-layout", replacement: resolve(here, "src/graph-layout.ts") }];

// The optional peer `@sentropic/llm-mesh` is installed at the pinned version by
// CI. A stale local install (0.1.0) publishes no `./facade` or `./node` export
// subpath, so Vite cannot even resolve src/scrap/mesh-host.ts, whose lazy peer
// imports are static specifiers. That resolution support is needed by exactly
// one group of suites — the eval judge mesh fixtures that load the real
// src/scrap/mesh-host.ts assembly — so it belongs to a dedicated Vitest project
// and never to the root config: every ordinary suite keeps Node's resolution,
// where a missing peer must keep failing (that failure is itself under test).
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

/** The eval judge suites that load the real mesh host assembly. */
const MESH_PEER_SUITES = "tests/eval-judge-mesh-*.test.ts";
const common = { globals: true, testTimeout: 30_000 };

export default defineConfig({
  test: {
    projects: [
      {
        test: { ...common, name: "default", include: ["tests/**/*.test.ts"], exclude: [...configDefaults.exclude, MESH_PEER_SUITES] },
        resolve: { alias: sharedAlias },
      },
      {
        test: { ...common, name: "eval-judge-mesh-peer", include: [MESH_PEER_SUITES] },
        resolve: { alias: [...sharedAlias, ...stalePeerAlias] },
      },
      {
        test: { ...common, name: "engram-ontologies", include: ["engram-ontologies/tests/**/*.test.ts"], exclude: [...configDefaults.exclude] },
      },
    ],
  },
});
