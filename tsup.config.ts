import { defineConfig, type Options } from "tsup";
import type { Plugin } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pdfjsGlyphData } from "./scripts/pdfjs-glyph-data.mjs";

const jsonPdfjsGlyphs = {
  name: "json-pdfjs-glyphs",
  setup(build) {
    build.onLoad({ filter: /[\\/]unpdf[\\/]dist[\\/]pdfjs\.mjs$/ }, async ({ path }) => ({
      loader: "js", contents: pdfjsGlyphData(await readFile(path, "utf8")),
    }));
  },
};

// P18 (M2): the input graph of every bundle this build ships is build evidence. Each esbuild build of this config writes
// its own metafile beside the output directory — never inside it (`dist` is packed, `.metafiles/` is not) — under its own
// name, so no build can overwrite another's graph. `tests/corpus/handoff.test.ts` consumes these files rather than
// re-bundling one entry with an esbuild run of its own.
const metafileEvidence = (name: string): Plugin => ({
  name: `p18-metafiles-${name}`,
  setup(build) {
    build.onEnd(async (result) => {
      const metafile = result.metafile;
      if (!metafile) throw new Error(`p18 metafiles: the ${name} build produced no metafile`);
      const outDir = resolve(build.initialOptions.outdir ?? join(process.cwd(), "dist"));
      const target = join(dirname(outDir), ".metafiles", `${name}.json`);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, `${JSON.stringify(metafile)}\n`, "utf8");
    });
  },
});

// file-type's two literal imports otherwise go through import(specifier).
// Resolve that helper while bundling; the published closure stays inspectable.
const literalFileTypeImports = {
  name: "literal-file-type-imports",
  setup(build: {
    onLoad: (
      filter: { filter: RegExp },
      load: (args: { path: string }) => Promise<{ contents: string; loader: "js" }>,
    ) => void;
  }) {
    build.onLoad({ filter: /[\\/]file-type[\\/]source[\\/]index\.js$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const helper = "function importAtRuntime(specifier) {\n\treturn import(specifier);\n}";
      if (!source.includes(helper)) throw new Error("file-type import helper changed; verify its closed targets");
      return { loader: "js", contents: source.replace(helper, `function importAtRuntime(specifier) {
        if (specifier === "node:fs/promises") return import("node:fs/promises");
        if (specifier === "strtok3") return import("strtok3");
        throw new Error("unsupported file-type import");
      }`) };
    });
  },
};

const optionalRuntimeDeps = [
  "@mixmark-io/domino",
  "@sentropic/agent-stats-core",
  "@sentropic/agent-stats-core/*",
  "@sentropic/engram/mcp-memory",
  "@sentropic/llm-mesh",
  "@sentropic/llm-mesh/*",
  "@sentropic/mcp-broker",
  "@sentropic/mcp-broker/*",
  "@sentropic/mcp-platform",
  "@sentropic/mcp-platform/*",
  "better-sqlite3",
  "fs-ext",
  "apache-arrow",
  "@modelcontextprotocol/sdk",
  "@modelcontextprotocol/sdk/*",
  "chokidar",
  "exceljs",
  "mammoth",
  "neo4j-driver",
  "pdf-parse",
  "faster-whisper-ts",
  "turndown",
];

const sharedEntries = {
  index: "src/index.ts",
  "llm-mesh": "src/llm-mesh.ts",
  "memory-tools": "src/memory-tools/index.ts",
  "time-reference": "src/time-reference/index.ts",
  "memory-substrate": "src/memory-substrate/index.ts",
  "mcp-memory": "src/mcp-memory/index.ts",
  "registry/manifest": "src/registry/manifest.ts",
  "registry/definitions": "src/registry/definitions.ts",
  "registry/validator": "src/registry/validator.ts",
  "profile-bundle": "src/profile-bundle.ts",
  archi: "src/archi.ts",
  "archi-mermaid": "src/archi-mermaid/index.ts",
  "extraction-batch": "src/extraction-batch.ts",
};

// Corpus (P18): named corpus in the ESM map and its own CJS block below (commands-shared reads import.meta.url at load).
const corpusEntry = { corpus: "src/corpus/index.ts" };
const sheetEntry = { "sheet-ontology": "src/sheet-ontology/index.ts" };
const esmSharedEntries = {
  ...sharedEntries,
  ...corpusEntry,
  "session-front-contracts": "src/session-front-contracts.ts",
  "lineage-registry": "src/lineage-registry/store.ts",
  "h2a-lineage": "src/h2a-lineage/index.ts",
  dreaming: "src/dreaming/index.ts",
  ...sheetEntry,
};
const { corpus: _corpusDts, ...sharedDtsEntries } = esmSharedEntries;
const cjsOptions: Options = {
  format: ["cjs"],
  sourcemap: true,
  target: "node20",
  splitting: false,
  external: optionalRuntimeDeps,
};

const configs: Options[] = [
  {
    entry: esmSharedEntries,
    format: ["esm"],
    esbuildPlugins: [jsonPdfjsGlyphs, metafileEvidence("esm-shared")],
    // DTS-only self-reference mapping: `src/registry/definitions.ts` lazily
    // imports the public subpath `@sentropic/engram/mcp-memory`, deliberately
    // kept external in the JS bundle (see `external` above). A clean checkout
    // has no dist/, so the DTS step cannot resolve it through the package
    // self-reference; map it to the source entry for types only. Scoped to
    // this DTS step: the runtime specifier stays external, no provider copy
    // is inlined. Chosen over ordering the builds because the entries of this
    // block compile in parallel workers, so an order-based fix would be racy.
    // P18 (CI memory): the corpus declarations are emitted by their own DTS-only block below, in a separate worker,
    // so this worker's declaration graph stays the pre-corpus one (same heap ceiling, no NODE_OPTIONS raise).
    dts: {
      entry: sharedDtsEntries,
      compilerOptions: {
        types: ['node'],
        paths: { '@sentropic/engram/mcp-memory': ['./src/mcp-memory/index.ts'] },
      },
    },
    sourcemap: true,
    target: "node20",
    // Shared provenance (L4): entries that share the private fenced-store
    // registry must resolve to ONE module instance. Splitting puts the
    // shared internals in one internal chunk imported by both ESM entries.
    splitting: true,
    external: optionalRuntimeDeps,
  },
  {
    // CJS build without splitting, as 0.21.3 did: `import.meta.url` would
    // otherwise survive in the CJS output and crash every require() caller.
    // Same entries, externals, plugins and target as the ESM block above.
    // DTS for these shared entries is generated by the ESM block.
    ...cjsOptions,
    entry: {
      ...sharedEntries,
      "session-front-contracts": "src/session-front-contracts.ts",
      "lineage-registry": "src/lineage-registry/store.ts",
      "h2a-lineage": "src/h2a-lineage/index.ts",
      dreaming: "src/dreaming/index.ts",
    },
    esbuildPlugins: [jsonPdfjsGlyphs, metafileEvidence("cjs-shared")],
    dts: false,
  },
  {
    // Corpus CJS twin: import.meta.url must resolve to this bundle at load time.
    ...cjsOptions,
    entry: corpusEntry,
    esbuildPlugins: [metafileEvidence("corpus-cjs")],
    dts: false,
    banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" },
    esbuildOptions(options) {
      options.define = { ...options.define, "import.meta.url": "__importMetaUrl" };
    },
  },
  {
    ...cjsOptions,
    entry: sheetEntry,
    esbuildPlugins: [metafileEvidence("sheet-cjs")],
    dts: { compilerOptions: { types: ["node"] } },
    // BPMN pins resolve vendored files relative to the sheet bundle at load time.
    banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" },
    esbuildOptions(options) {
      options.define = { ...options.define, "import.meta.url": "__importMetaUrl" };
    },
  },
  {
    entry: { cli: "src/cli.ts" },
    esbuildPlugins: [literalFileTypeImports, jsonPdfjsGlyphs, metafileEvidence("cli")],
    format: ["esm"],
    banner: { js: "#!/usr/bin/env node" },
    sourcemap: true,
    target: "node20",
    splitting: false,
    external: optionalRuntimeDeps,
  },
  {
    entry: { "cli-compat": "src/cli-compat.ts" },
    esbuildPlugins: [metafileEvidence("cli-compat")],
    format: ["esm"],
    banner: { js: "#!/usr/bin/env node" },
    sourcemap: false,
    target: "node20",
    splitting: false,
    external: optionalRuntimeDeps,
  },
  {
    entry: { "skill-runtime": "src/skill-runtime.ts" },
    esbuildPlugins: [jsonPdfjsGlyphs, metafileEvidence("skill-runtime")],
    format: ["esm"],
    sourcemap: true,
    target: "node20",
    splitting: false,
    external: optionalRuntimeDeps,
  },
  {
    // P18 (CI memory): DTS-only block for the corpus subpath — its own worker and heap. The JavaScript of the corpus
    // entry is still emitted by the shared ESM block above (splitting) and by its CJS block.
    entry: corpusEntry,
    format: ["esm"],
    dts: { only: true, compilerOptions: { types: ["node"] } },
    target: "node20",
    external: optionalRuntimeDeps,
  },
];

// The build wrapper cleans the output directory before tsup starts its workers.
export default defineConfig(configs);
