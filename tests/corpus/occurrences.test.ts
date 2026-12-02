import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { extract, extractJs, setCorpusOccurrenceSink } from "../../src/extract.js";
import type { CorpusCallOccurrence, ExtractionResult } from "../../src/extract.js";
import {
  extractFileOccurrences,
  OccurrenceError,
  type BoundOccurrence,
  type OccurrenceCacheStore,
} from "../../src/corpus/occurrences.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
// Each public input is read exactly once here; every case below derives from these buffers.
const EXPECTED_PATH = JSON.parse(readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json"), "utf8")) as {
  entities: { entry: string; dispatch: string; blue: string };
  bindings: { caller: string; symbol: string; callee: string }[];
  hops: {
    subject_id: string; object_entity_id: string; source_ref: string;
    slice: string; occurrence: string; utf16: [string, string]; utf8: [string, string];
  }[];
};
const ENTRY_TS = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/entry.ts"));
const ROUTE_TS = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/route.ts"));
const MANIFEST = JSON.parse(
  readFileSync(join(REPO, "engram-live/grammar-manifest.json"), "utf8"),
) as { languages: Record<string, { file: string; sourcePath: string; sha256: string; bytes: number }> };
const CORE_TEXT = readFileSync(join(REPO, "src/extract-core.ts"), "utf8");
const INVALID_UTF8 = Buffer.from([0x66, 0x28, 0xff, 0xfe, 0xfd]);
const TWO_CALLS = `export function blue(): string {\n  return "blue";\n}\nexport function entry(): string {\n  blue();\n  return blue();\n}\n`;
const ONE_LINE_TWO_CALLS = `export function blue(): string {\n  return "blue";\n}\nexport function entry(): string {\n  return blue() + blue();\n}\n`;

const scratchDirs: string[] = [];
afterEach(() => {
  setCorpusOccurrenceSink(null);
  while (scratchDirs.length > 0) rmSync(scratchDirs.pop() as string, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
}

function writeSources(dir: string, files: Record<string, string>): string[] {
  return Object.entries(files).map(([rel, text]) => {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
    return abs;
  });
}

function tinyLayout(dir: string): { entry: string; route: string; rootDir: string } {
  const rootDir = join(dir, "src");
  const [entry, route] = writeSources(dir, {
    "src/entry.ts": ENTRY_TS.toString("utf8"),
    "src/route.ts": ROUTE_TS.toString("utf8"),
  }) as [string, string];
  return { entry: entry as string, route: route as string, rootDir };
}

function captureSink(): { seen: CorpusCallOccurrence[]; install: () => void } {
  const seen: CorpusCallOccurrence[] = [];
  return { seen, install: () => { setCorpusOccurrenceSink({ onCallOccurrence: (o) => { seen.push(o); } }); } };
}

describe("P07 source occurrences", () => {
  it("a blob that is not valid UTF-8 is refused before the parser is called", async () => {
    let parserCalls = 0;
    const spy = async (): Promise<ExtractionResult> => {
      parserCalls += 1;
      return { nodes: [], edges: [] };
    };
    const dir = scratch("corpus-p07-utf8-");
    const filePath = join(dir, "bad.ts");
    const failure = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/bad.ts", filePath, rootDir: dir,
      plannedBytes: INVALID_UTF8, permittedFiles: [filePath], extractor: spy,
    }).then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(OccurrenceError);
    expect((failure as OccurrenceError).code).toBe("corpus-source-not-utf8");
    expect(parserCalls).toBe(0);
  });

  it("a materialized file whose bytes differ from the admitted bytes is refused before the parser is called", async () => {
    let parserCalls = 0;
    const spy = async (): Promise<ExtractionResult> => {
      parserCalls += 1;
      return { nodes: [], edges: [] };
    };
    const dir = scratch("corpus-p07-dirty-");
    const [filePath] = writeSources(dir, { "entry.ts": `${ENTRY_TS.toString("utf8")}// dirty\n` });
    const failure = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: filePath as string, rootDir: dir,
      plannedBytes: ENTRY_TS, permittedFiles: [filePath as string], extractor: spy,
    }).then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(OccurrenceError);
    expect((failure as OccurrenceError).code).toBe("corpus-source-changed");
    expect(parserCalls).toBe(0);
  });

  it("the sink receives the callee token of each call as a half-open UTF-16 range, captured before pair suppression: two calls from one caller to one callee give two occurrences and one ordinary edge", async () => {
    const dir = scratch("corpus-p07-two-");
    const [only] = writeSources(dir, { "one.ts": TWO_CALLS });
    const { seen, install } = captureSink();
    install();
    const result = await extractJs(only as string, dir);
    expect(seen).toEqual([
      { calleeName: "blue", calleeStartUtf16: 88, calleeEndUtf16: 92, callerNid: "one_entry", sourceFile: only },
      { calleeName: "blue", calleeStartUtf16: 105, calleeEndUtf16: 109, callerNid: "one_entry", sourceFile: only },
    ]);
    expect(result.edges.filter((e) => e.relation === "calls")).toHaveLength(1);
  });

  it("with both function-body walks active, two calls to the same callee on one line give exactly two occurrences, one per range", async () => {
    const dir = scratch("corpus-p07-line-");
    const [only] = writeSources(dir, { "one.ts": ONE_LINE_TWO_CALLS });
    const { seen, install } = captureSink();
    install();
    const result = await extractJs(only as string, dir);
    expect(seen).toEqual([
      { calleeName: "blue", calleeStartUtf16: 95, calleeEndUtf16: 99, callerNid: "one_entry", sourceFile: only },
      { calleeName: "blue", calleeStartUtf16: 104, calleeEndUtf16: 108, callerNid: "one_entry", sourceFile: only },
    ]);
    expect(result.edges.filter((e) => e.relation === "calls")).toHaveLength(1);
  });

  it("the explicit named import of dispatch in src/entry.ts is reported before the unresolved local target is discarded, and the host binds it to the unique export of src/route.ts in the permitted tree", async () => {
    const dir = scratch("corpus-p07-bind-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const { occurrences, extraction } = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir,
      plannedBytes: ENTRY_TS, permittedFiles: [entry, route],
    });
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ callee: "dispatch", callerNid: "entry_entry", targetNid: "route_dispatch" });
    expect(extraction.edges.filter((e) => e.relation === "calls" && e.source === "entry_entry")).toHaveLength(0);
    expect(EXPECTED_PATH.bindings).toEqual([
      { caller: "entry_entry", symbol: "dispatch", callee: "route_dispatch" },
      { caller: "route_dispatch", symbol: "blue", callee: "route_blue" },
    ]);
  });

  it("an ambiguous binding is refused: two candidate exports, or an export outside the permitted tree", async () => {
    const dir = scratch("corpus-p07-amb-");
    const [main, dupTs, dupTsx] = writeSources(dir, {
      "src/main.ts": `import { blue } from "./dup";\nexport function entry(): string {\n  return blue();\n}\n`,
      "src/dup.ts": `export function blue(): string {\n  return "blue";\n}\n`,
      "src/dup.tsx": `export function blue(): string {\n  return "blue";\n}\n`,
    });
    const both = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/main.ts", filePath: main as string, rootDir: join(dir, "src"),
      plannedBytes: readFileSync(main as string), permittedFiles: [main, dupTs, dupTsx] as string[],
    }).then(() => null, (error: unknown) => error);
    expect(both).toBeInstanceOf(OccurrenceError);
    expect((both as OccurrenceError).code).toBe("corpus-binding-ambiguous");
    const outDir = scratch("corpus-p07-out-");
    const [lone] = writeSources(outDir, {
      "src/main.ts": `import { blue } from "../outside";\nexport function entry(): string {\n  return blue();\n}\n`,
      "outside.ts": `export function blue(): string {\n  return "blue";\n}\n`,
    });
    const outside = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/main.ts", filePath: lone as string, rootDir: join(outDir, "src"),
      plannedBytes: readFileSync(lone as string), permittedFiles: [lone] as string[],
    }).then(() => null, (error: unknown) => error);
    expect(outside).toBeInstanceOf(OccurrenceError);
    expect((outside as OccurrenceError).code).toBe("corpus-binding-outside-tree");
  });

  it("on the tiny fixture the two occurrences carry the ranges and the discriminators of expected-path.json, and each is bound to the resolved node IDs", async () => {
    const dir = scratch("corpus-p07-tiny-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const first = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir,
      plannedBytes: ENTRY_TS, permittedFiles: [entry, route],
    });
    const second = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/route.ts", filePath: route, rootDir,
      plannedBytes: ROUTE_TS, permittedFiles: [entry, route],
    });
    const [hopEntry, hopRoute] = EXPECTED_PATH.hops as [
      { subject_id: string; object_entity_id: string; slice: string; occurrence: string; utf16: [string, string]; utf8: [string, string] },
      { subject_id: string; object_entity_id: string; slice: string; occurrence: string; utf16: [string, string]; utf8: [string, string] },
    ];
    expect(hopEntry?.occurrence).toBe("calls@80-88");
    expect(hopRoute?.occurrence).toBe("calls@177-181");
    const bySource = new Map(first.occurrences.concat(second.occurrences).map((o) => [o.sourceRef, o] as const));
    const forEntry = bySource.get("tiny:src/entry.ts") as BoundOccurrence;
    const forRoute = bySource.get("tiny:src/route.ts") as BoundOccurrence;
    expect(forEntry).toMatchObject({
      callee: "dispatch", callerNid: hopEntry?.subject_id, targetNid: hopEntry?.object_entity_id,
      startUtf16: Number(hopEntry?.utf16[0]), endUtf16: Number(hopEntry?.utf16[1]),
      startUtf8: Number(hopEntry?.utf8[0]), endUtf8: Number(hopEntry?.utf8[1]),
      occurrence: "calls@80-88",
    });
    expect(forRoute).toMatchObject({
      callee: "blue", callerNid: hopRoute?.subject_id, targetNid: hopRoute?.object_entity_id,
      startUtf16: Number(hopRoute?.utf16[0]), endUtf16: Number(hopRoute?.utf16[1]),
      startUtf8: Number(hopRoute?.utf8[0]), endUtf8: Number(hopRoute?.utf8[1]),
      occurrence: "calls@177-181",
    });
    expect(forEntry.callerNid).toBe("entry_entry");
    expect(forEntry.targetNid).toBe(EXPECTED_PATH.entities.dispatch);
    expect(forRoute.callerNid).toBe(EXPECTED_PATH.entities.dispatch);
    expect(forRoute.targetNid).toBe(EXPECTED_PATH.entities.blue);
  });

  it("a cold run, a warm cache hit and a legacy cache entry give the same occurrences: a cached result without its occurrence, grammar and source bindings is extracted again from the planned bytes", async () => {
    const dir = scratch("corpus-p07-cache-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const store = new Map<string, unknown>();
    const cache: OccurrenceCacheStore = {
      load: (key) => (store.has(key) ? store.get(key) : null),
      save: (key, value) => { store.set(key, value); },
    };
    let extractorCalls = 0;
    const counting = async (filePath: string, root: string): Promise<ExtractionResult> => {
      extractorCalls += 1;
      return extractJs(filePath, root);
    };
    const args = {
      repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir,
      plannedBytes: ENTRY_TS, permittedFiles: [entry, route], cache, extractor: counting,
    };
    const cold = await extractFileOccurrences(args);
    expect(cold.cacheHit).toBe(false);
    expect(extractorCalls).toBe(1);
    const warm = await extractFileOccurrences(args);
    expect(warm.cacheHit).toBe(true);
    expect(extractorCalls).toBe(1);
    expect(warm.occurrences).toEqual(cold.occurrences);
    store.set("tiny:src/entry.ts", { nodes: [], edges: [] });
    const revived = await extractFileOccurrences(args);
    expect(revived.cacheHit).toBe(false);
    expect(extractorCalls).toBe(2);
    expect(revived.occurrences).toEqual(cold.occurrences);
  });

  it("with no sink installed the extraction result of the tiny fixture is deep-equal to that of the receiving base", async () => {
    const dir = scratch("corpus-p07-base-");
    mkdirSync(join(dir, "src"), { recursive: true });
    cpSync(join(REPO, "tests/fixtures/corpus/tiny/src/entry.ts"), join(dir, "src/entry.ts"));
    cpSync(join(REPO, "tests/fixtures/corpus/tiny/src/route.ts"), join(dir, "src/route.ts"));
    const first = await extract([join(dir, "src/entry.ts"), join(dir, "src/route.ts")]);
    const second = await extract([join(dir, "src/entry.ts"), join(dir, "src/route.ts")]);
    expect(second).toEqual(first);
    expect(first.edges.filter((e) => e.relation === "calls")).toEqual([
      expect.objectContaining({ source: "route_dispatch", target: "route_blue", relation: "calls" }),
    ]);
  });

  it("src/extract-core.ts takes no value import from src/corpus, and the seam markers and the edges.push literal of the call pass are present verbatim", () => {
    const valueImports = CORE_TEXT.split("\n").filter(
      (line) => /^\s*import\s+(?!type\b)/.test(line) && /from\s+["'][^"']*corpus\//.test(line),
    );
    expect(valueImports).toEqual([]);
    for (const symbol of [
      "LiveExtractionPorts", "readonly cacheStore?:", "readonly grammarWasm?:",
      "live !== undefined", "liveNoCache", "liveExtractionKey", "liveOperationScope", "resolveLiveLanguage",
    ]) {
      expect(CORE_TEXT.includes(symbol)).toBe(true);
    }
    expect(CORE_TEXT.includes("from \"../corpus/")).toBe(false);
    expect(CORE_TEXT.includes("from \"./corpus/")).toBe(false);
    expect(CORE_TEXT.includes([
      "        edges.push({",
      "          source: callerNid, target: tgtNid, relation: \"calls\",",
      "          confidence: \"EXTRACTED\", source_file: strPath,",
      "          source_location: `L${line}`, weight: 1.0,",
      "        });",
    ].join("\n"))).toBe(true);
    expect(MANIFEST.languages["typescript"]?.sha256).toBe("778025db5a8be0e70f8ccc3671e486dfeddd048c25d9e8a70c26de2e1bf6f97d");
    expect(MANIFEST.languages["typescript"]?.bytes).toBe(1413849);
  });

  it("R1/M3 non-ASCII prefix: the sink reports the UTF-16 callee range and the host mints the UTF-8 discriminator", async () => {
    const dir = scratch("corpus-p07-r1-");
    const mainText = `// \u{1F30A} caf\u00E9 \u2014 na\u00EFve\nimport { blue } from "./route";\nexport function entry(): string {\n  return blue();\n}\n`;
    const routeText = `export function blue(): string {\n  return "blue";\n}\n`;
    const [main, route] = writeSources(dir, { "src/main.ts": mainText, "src/route.ts": routeText });
    const planned = readFileSync(main as string);
    const { occurrences } = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/main.ts", filePath: main as string, rootDir: join(dir, "src"),
      plannedBytes: planned, permittedFiles: [main, route] as string[],
    });
    expect(occurrences).toHaveLength(1);
    const occ = occurrences[0] as BoundOccurrence;
    expect(occ.callee).toBe("blue");
    expect(planned.toString("utf8").slice(occ.startUtf16, occ.endUtf16)).toBe("blue");
    expect(planned.subarray(occ.startUtf8, occ.endUtf8).toString("utf8")).toBe("blue");
    expect([occ.startUtf8, occ.endUtf8]).not.toEqual([occ.startUtf16, occ.endUtf16]);
    expect(occ.occurrence).toBe(`calls@${occ.startUtf8}-${occ.endUtf8}`);
    expect(occ.targetNid).toBe("route_blue");
  });

  it("R2 aliased named import blue as azure binds to the imported export keeping azure as the callee", async () => {
    const dir = scratch("corpus-p07-r2-");
    const [main, dup] = writeSources(dir, {
      "src/main.ts": `import { blue as azure } from "./dup";\nexport function entry(): string {\n  return azure();\n}\n`,
      "src/dup.ts": `export function blue(): string {\n  return "blue";\n}\n`,
    });
    const { occurrences } = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/main.ts", filePath: main as string, rootDir: join(dir, "src"),
      plannedBytes: readFileSync(main as string), permittedFiles: [main, dup] as string[],
    });
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ callee: "azure", callerNid: "main_entry", targetNid: "dup_blue" });
  });

  it("R3 member-expression svc.blue() reports the property token range slicing blue", async () => {
    const dir = scratch("corpus-p07-r3-");
    const text = `export function blue(): string {\n  return "blue";\n}\nexport function entry(): string {\n  const svc = { blue };\n  return svc.blue();\n}\n`;
    const [only] = writeSources(dir, { "one.ts": text });
    const { seen, install } = captureSink();
    install();
    await extractJs(only as string, dir);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.calleeName).toBe("blue");
    expect(text.slice(seen[0]?.calleeStartUtf16 as number, seen[0]?.calleeEndUtf16 as number)).toBe("blue");
  });

  it("R4/M4 a varied source misses the cache: the source digest binds the entry", async () => {
    const dir = scratch("corpus-p07-r4src-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const store = new Map<string, unknown>();
    const cache: OccurrenceCacheStore = { load: (k) => store.get(k) ?? null, save: (k, v) => { store.set(k, v); } };
    let calls = 0;
    const counting = async (fp: string, root: string): Promise<ExtractionResult> => { calls += 1; return extractJs(fp, root); };
    const base = { repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir, plannedBytes: ENTRY_TS, permittedFiles: [entry, route], cache, extractor: counting };
    const cold = await extractFileOccurrences(base);
    expect(cold.cacheHit).toBe(false);
    expect(calls).toBe(1);
    const varied = Buffer.concat([ENTRY_TS, Buffer.from("// varied\n")]);
    writeFileSync(entry, varied);
    const miss = await extractFileOccurrences({ ...base, plannedBytes: varied });
    expect(miss.cacheHit).toBe(false);
    expect(calls).toBe(2);
  });

  it("R4 a shrunken permitted tree refuses outside-tree instead of returning the warm binding", async () => {
    const dir = scratch("corpus-p07-r4tree-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const store = new Map<string, unknown>();
    const cache: OccurrenceCacheStore = { load: (k) => store.get(k) ?? null, save: (k, v) => { store.set(k, v); } };
    const full = { repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir, plannedBytes: ENTRY_TS, permittedFiles: [entry, route], cache };
    const cold = await extractFileOccurrences(full);
    expect(cold.occurrences).toHaveLength(1);
    const failure = await extractFileOccurrences({ ...full, permittedFiles: [entry] }).then(() => null, (e: unknown) => e);
    expect(failure).toBeInstanceOf(OccurrenceError);
    expect((failure as OccurrenceError).code).toBe("corpus-binding-outside-tree");
  });

  it("R4 a warm hit returns copies that a caller mutation cannot corrupt", async () => {
    const dir = scratch("corpus-p07-r4copy-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const store = new Map<string, unknown>();
    const cache: OccurrenceCacheStore = { load: (k) => store.get(k) ?? null, save: (k, v) => { store.set(k, v); } };
    const args = { repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir, plannedBytes: ENTRY_TS, permittedFiles: [entry, route], cache };
    const cold = await extractFileOccurrences(args);
    const frozen = JSON.parse(JSON.stringify(cold.occurrences)) as BoundOccurrence[];
    (cold.occurrences[0] as BoundOccurrence).callee = "MUT";
    cold.occurrences.push({ ...frozen[0] as BoundOccurrence });
    const warm = await extractFileOccurrences(args);
    expect(warm.cacheHit).toBe(true);
    expect(warm.occurrences).toEqual(frozen);
  });

  it("R5 a source-changed refusal installs no sink: resetting afterwards returns null", async () => {
    const dir = scratch("corpus-p07-r5-");
    const [filePath] = writeSources(dir, { "entry.ts": `${ENTRY_TS.toString("utf8")}// dirty\n` });
    const failure = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: filePath as string, rootDir: dir,
      plannedBytes: ENTRY_TS, permittedFiles: [filePath as string],
    }).then(() => null, (e: unknown) => e);
    expect(failure).toBeInstanceOf(OccurrenceError);
    expect((failure as OccurrenceError).code).toBe("corpus-source-changed");
    expect(setCorpusOccurrenceSink(null)).toBeNull();
  });

  it("R5 concurrent captures refuse reentrancy with corpus-sink-busy instead of an empty result", async () => {
    const dir = scratch("corpus-p07-r5con-");
    const { entry, route, rootDir } = tinyLayout(dir);
    const delayed = async (fp: string, root: string): Promise<ExtractionResult> => {
      await new Promise((r) => setTimeout(r, 10));
      return extractJs(fp, root);
    };
    const a = extractFileOccurrences({ repoRoot: REPO, sourceRef: "tiny:src/entry.ts", filePath: entry, rootDir, plannedBytes: ENTRY_TS, permittedFiles: [entry, route], extractor: delayed });
    const b = extractFileOccurrences({ repoRoot: REPO, sourceRef: "tiny:src/route.ts", filePath: route, rootDir, plannedBytes: ROUTE_TS, permittedFiles: [entry, route], extractor: delayed });
    const [ra, rb] = await Promise.allSettled([a, b]);
    const fulfilled = [ra, rb].filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ occurrences: BoundOccurrence[] }>[];
    const rejected = [ra, rb].filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0]?.reason as OccurrenceError).code).toBe("corpus-sink-busy");
    expect(fulfilled[0]?.value.occurrences.length).toBeGreaterThan(0);
    expect(setCorpusOccurrenceSink(null)).toBeNull();
  });

  it("R6 builtins are skipped, not refused as outside-tree", async () => {
    const dir = scratch("corpus-p07-r6bi-");
    const text = `export function blue(): string {\n  return "blue";\n}\nexport function entry(): string {\n  return blue() + String(parseInt("1", 10));\n}\n`;
    const [only] = writeSources(dir, { "one.ts": text });
    const planned = readFileSync(only as string);
    const { occurrences } = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/one.ts", filePath: only as string, rootDir: dir,
      plannedBytes: planned, permittedFiles: [only as string],
    });
    expect(occurrences.map((o) => o.callee)).toEqual(["blue"]);
  });

  it("R6 a recursive self-call binds to its caller instead of refusing outside-tree", async () => {
    const dir = scratch("corpus-p07-r6self-");
    const text = `export function blue(): string {\n  return "blue";\n}\nexport function f(): string {\n  f();\n  return blue();\n}\nexport function entry(): string {\n  return f();\n}\n`;
    const [only] = writeSources(dir, { "one.ts": text });
    const planned = readFileSync(only as string);
    const { occurrences } = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/one.ts", filePath: only as string, rootDir: dir,
      plannedBytes: planned, permittedFiles: [only as string],
    });
    const self = occurrences.find((o) => o.callerNid === "one_f" && o.callee === "f");
    expect(self).toBeDefined();
    expect(self?.targetNid).toBe("one_f");
    expect(occurrences.find((o) => o.callee === "blue")).toBeDefined();
  });

  it("M-a a ./route.js specifier resolves to route.ts", async () => {
    const dir = scratch("corpus-p07-ma-");
    const [main, route] = writeSources(dir, {
      "src/main.ts": `import { blue } from "./route.js";\nexport function entry(): string {\n  return blue();\n}\n`,
      "src/route.ts": `export function blue(): string {\n  return "blue";\n}\n`,
    });
    const { occurrences } = await extractFileOccurrences({
      repoRoot: REPO, sourceRef: "tiny:src/main.ts", filePath: main as string, rootDir: join(dir, "src"),
      plannedBytes: readFileSync(main as string), permittedFiles: [main, route] as string[],
    });
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ callee: "blue", targetNid: "route_blue" });
  });
});
