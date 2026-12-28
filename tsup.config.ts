import { defineConfig, type Options } from "tsup";
import type { Plugin } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { declarationEntries } from "./scripts/dts-entries.js";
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

// Corpus parses an in-memory program with no language service plugins. Remove
// the compiler's unused ambient plugin loader from both published closures.
const closedCorpusCompiler: Plugin = {
  name: "closed-corpus-compiler",
  setup(build) {
    build.onLoad({ filter: /[\\/]typescript[\\/]lib[\\/]typescript\.js$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const loader = `        try {
          const modulePath = resolveJSModule(moduleName, baseDir, nodeSystem);
          return { module: require(modulePath), modulePath, error: void 0 };
        } catch (error2) {
          return { module: void 0, modulePath: void 0, error: error2 };
        }`;
      if (!source.includes(loader)) throw new Error("TypeScript plugin loader changed; verify the corpus compiler closure");
      return {
        loader: "js",
        contents: source.replace(loader, `        return { module: void 0, modulePath: void 0, error: new Error("TypeScript plugins are disabled in corpus bundles") };`),
      };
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

// S9b: the browser entry of the sheet ontology — ESM, minified, self-contained (no externals, no splitting) so a
// Sheets add-on can inline the file into an HtmlService page (addendum H2/H3). Four module substitutions, all
// browser-only, keyed by the resolved source file so every spelling of the specifier hits (`./canonical.js`,
// `../../../ontology-guardian/canonical.js`, … — 91 modules import the digest seam):
//  - `canonical.ts` -> `canonical-browser.ts`: the digest seam of the whole guardian. Node keeps `node:crypto`
//    (the pinned preimage receipts of `tests/fixtures/p1-7-replay.ts` instrument `crypto.createHash`), the browser
//    build gets the constant digests `scripts/gen-sheet-browser-data.mjs` precomputed with `node:crypto` — no
//    SHA-256 implementation ships, and any runtime preimage refuses for the host port (B2);
//  - `bpmn-profile/bundle.ts` (reads the vendored descriptor from disk) -> `bundle-inline.ts`, which builds the
//    same five values from `descriptor-inline.generated.ts`;
//  - `bpmn-profile/descriptor.ts` -> the same inline descriptor for DI tree validation, without filesystem access.
//  - `sheet-ontology/node-crypto.ts` (the Node port) -> `node-crypto-absent.ts`: hashing is the host's required
//    synchronous port, and the shared modules' Node default must refuse closedly instead of picking an ambient hash.
// A substitution that stops applying fails the build instead of shipping a bundle that reads `node:` or a file.
// `package.json` is trimmed to its `version` for the same build: the served text may hold no comment-like sequence,
// and the manifest's repository/homepage URLs are build metadata, not runtime data (`metamodel-pins.ts` reads only
// `pkg.version`).
const sheetBrowserSubstitutions = (): Plugin => ({
  name: "sheet-browser-substitutions",
  setup(build) {
    const through: Record<string, string> = {
      "src/ontology-guardian/canonical.js": "src/ontology-guardian/canonical-browser.ts",
      "src/bpmn-profile/descriptor.js": "src/bpmn-profile/bundle-inline.ts",
      "src/bpmn-profile/bundle.js": "src/bpmn-profile/bundle-inline.ts",
      "src/sheet-ontology/node-crypto.js": "src/sheet-ontology/node-crypto-absent.ts",
    };
    const reached = new Set<string>();
    build.onResolve({ filter: /\.js$/ }, (args) => {
      if (!args.path.startsWith(".")) return null;
      const source = relative(process.cwd(), resolve(args.resolveDir, args.path)).split(sep).join("/");
      const target = through[source];
      if (target === undefined) return null;
      reached.add(source);
      return { path: resolve(process.cwd(), target) };
    });
    build.onEnd(() => {
      const missed = Object.keys(through).filter((source) => !reached.has(source));
      if (missed.length > 0) throw new Error(`sheet-browser: substitution never applied for ${missed.join(", ")}`);
    });
    build.onResolve({ filter: /^\.\.\/\.\.\/package\.json$/ }, (args) => ({ path: args.path, namespace: "engram-version" }));
    build.onLoad({ filter: /.*/, namespace: "engram-version" }, async () => {
      const manifest = JSON.parse(await readFile(resolve("package.json"), "utf8")) as { version: string };
      return { contents: JSON.stringify({ version: manifest.version }), loader: "json" };
    });
  },
});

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
  authoring: "src/authoring/index.ts",
  "authoring/xml": "src/authoring/xml.ts",
  "profile-bundle": "src/profile-bundle.ts",
  archi: "src/archi.ts",
  "archi-mermaid": "src/archi-mermaid/index.ts",
  "extraction-batch": "src/extraction-batch.ts",
};

// Corpus has separate bundles because its TypeScript compiler needs a custom Node host.
const corpusEntry = { corpus: "src/corpus/index.ts" };
// C4d D3 (CI memory): the public codecs entry gets its own DTS-only worker, like corpus.
const codecsEntry = { codecs: "src/diagram-pivot/codecs.ts" };
const sheetEntry = { "sheet-ontology": "src/sheet-ontology/index.ts" };
// S9b: the browser subpath is its own entry, never a member of the shared blocks — it must stay a single file.
const sheetBrowserEntry = { "sheet-ontology-browser": "src/sheet-ontology-browser.ts" };
const esmSharedEntries = {
  ...sharedEntries,
  ...codecsEntry,
  evaluation: "src/evaluation.ts",
  linked: "src/linked.ts",
  "linked-node": "src/linked-node.ts",
  "session-front-contracts": "src/session-front-contracts.ts",
  "lineage-registry": "src/lineage-registry/store.ts",
  "h2a-lineage": "src/h2a-lineage/index.ts",
  dreaming: "src/dreaming/index.ts",
  ...sheetEntry,
};
const { codecs: _codecsDts, ...declarations } = esmSharedEntries;
const { sharedDtsEntries, isolated } = declarationEntries(declarations, optionalRuntimeDeps);
const cjsOptions: Options = {
  // Root and sheet entries both load BPMN pins relative to the bundle at module initialization.
  banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" },
  esbuildOptions(options) {
    options.define = { ...options.define, "import.meta.url": "__importMetaUrl" };
  },
  format: ["cjs"],
  sourcemap: true,
  target: "node20",
  splitting: false,
  external: optionalRuntimeDeps,
};

// The bundled TypeScript compiler uses Node's CommonJS host globals.
const compilerHostGlobals = `import { createRequire as __createRequire } from "node:module";
import { fileURLToPath as __fileURLToPath } from "node:url";
import { dirname as __pathDirname } from "node:path";
const require = __createRequire(import.meta.url);
const __filename = __fileURLToPath(import.meta.url);
const __dirname = __pathDirname(__filename);`;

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
    dts: {
      entry: sharedDtsEntries,
      compilerOptions: {
        types: ['node'],
        rootDir: '.', // Include the temporary declaration entries beside src/.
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
    entry: corpusEntry,
    format: ["esm"],
    banner: { js: compilerHostGlobals },
    esbuildPlugins: [closedCorpusCompiler, metafileEvidence("corpus-esm")],
    dts: false,
    sourcemap: true,
    target: "node20",
    // Keep verifyRelease's lazy runner in a relative chunk of this build.
    splitting: true,
    external: optionalRuntimeDeps,
  },
  {
    // CJS build without splitting, as 0.21.3 did: `import.meta.url` would
    // otherwise survive in the CJS output and crash every require() caller.
    // Same entries, externals, plugins and target as the ESM block above.
    // Declarations come from the ESM and DTS-only blocks.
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
    esbuildPlugins: [closedCorpusCompiler, metafileEvidence("corpus-cjs")],
    dts: false,
  },
  {
    ...cjsOptions,
    entry: sheetEntry,
    esbuildPlugins: [metafileEvidence("sheet-cjs")],
    dts: { compilerOptions: { types: ["node"] } },
  },
  {
    entry: { cli: "src/cli.ts" },
    esbuildPlugins: [literalFileTypeImports, jsonPdfjsGlyphs, closedCorpusCompiler, metafileEvidence("cli")],
    format: ["esm"],
    banner: { js: `#!/usr/bin/env node\n${compilerHostGlobals}` },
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
    // S9b: the sheet-ontology browser entry. One self-contained minified ESM file, platform browser, nothing
    // external: the add-on inlines it verbatim into a page, so a `node:` import, a sourcemap comment or a
    // legal comment would all survive into the served text (H3). Its metafile is build evidence like every
    // other bundle (`tests/corpus/handoff.test.ts` requires one per exported JS file).
    entry: sheetBrowserEntry,
    format: ["esm"],
    platform: "browser",
    target: "es2020",
    splitting: false,
    sourcemap: false,
    minify: true,
    external: [],
    noExternal: [/.*/],
    dts: false,
    esbuildPlugins: [sheetBrowserSubstitutions(), metafileEvidence("sheet-browser")],
    esbuildOptions(options) {
      options.legalComments = "none";
    },
  },
  ...isolated,
  {
    // S9b (CI memory): DTS-only block for the browser subpath — its own worker and heap, so the shared declaration
    // worker does not grow. The JavaScript is the browser block above.
    entry: sheetBrowserEntry,
    format: ["esm"],
    dts: { only: true, compilerOptions: { types: ["node"] } },
    target: "node20",
    external: optionalRuntimeDeps,
  },
  {
    // P18 (CI memory): DTS-only block for the corpus subpath — its own worker and heap.
    entry: corpusEntry,
    format: ["esm"],
    dts: { only: true, compilerOptions: { types: ["node"] } },
    target: "node20",
    external: optionalRuntimeDeps,
  },
  {
    // C4d D3 (CI memory): DTS-only block for the public codecs subpath — its own worker and heap. Its JavaScript is
    // emitted by the shared ESM block above (splitting).
    entry: codecsEntry,
    format: ["esm"],
    dts: { only: true, compilerOptions: { types: ["node"] } },
    target: "node20",
    external: optionalRuntimeDeps,
  },
];

// The build wrapper cleans the output directory before tsup starts its workers.
export default defineConfig(configs);
