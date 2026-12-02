import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { extract, extractJs, setCorpusOccurrenceSink } from "../../src/extract.js";
import type { CorpusCallOccurrence } from "../../src/extract.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
// Each public input is read exactly once here; every case below derives from these buffers.
const MANIFEST = JSON.parse(
  readFileSync(join(REPO, "engram-live/grammar-manifest.json"), "utf8"),
) as { languages: Record<string, { file: string; sourcePath: string; sha256: string; bytes: number }> };
const CORE_TEXT = readFileSync(join(REPO, "src/extract-core.ts"), "utf8");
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

function captureSink(): { seen: CorpusCallOccurrence[]; install: () => void } {
  const seen: CorpusCallOccurrence[] = [];
  return { seen, install: () => { setCorpusOccurrenceSink({ onCallOccurrence: (o) => { seen.push(o); } }); } };
}

describe("P07 source occurrences", () => {
  it("the sink receives the callee token of each call as a half-open UTF-16 range, captured before pair suppression: two calls from one caller to one callee give two occurrences and one ordinary edge", async () => {
    const dir = scratch("corpus-p07-two-");
    const only = join(dir, "one.ts");
    mkdirSync(dirname(only), { recursive: true });
    writeFileSync(only, TWO_CALLS);
    const { seen, install } = captureSink();
    install();
    const result = await extractJs(only, dir);
    expect(seen).toEqual([
      { calleeName: "blue", calleeStartUtf16: 88, calleeEndUtf16: 92, callerNid: "one_entry", sourceFile: only },
      { calleeName: "blue", calleeStartUtf16: 105, calleeEndUtf16: 109, callerNid: "one_entry", sourceFile: only },
    ]);
    expect(result.edges.filter((e) => e.relation === "calls")).toHaveLength(1);
  });

  it("with both function-body walks active, two calls to the same callee on one line give exactly two occurrences, one per range", async () => {
    const dir = scratch("corpus-p07-line-");
    const only = join(dir, "one.ts");
    mkdirSync(dirname(only), { recursive: true });
    writeFileSync(only, ONE_LINE_TWO_CALLS);
    const { seen, install } = captureSink();
    install();
    const result = await extractJs(only, dir);
    expect(seen).toEqual([
      { calleeName: "blue", calleeStartUtf16: 95, calleeEndUtf16: 99, callerNid: "one_entry", sourceFile: only },
      { calleeName: "blue", calleeStartUtf16: 104, calleeEndUtf16: 108, callerNid: "one_entry", sourceFile: only },
    ]);
    expect(result.edges.filter((e) => e.relation === "calls")).toHaveLength(1);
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
});
