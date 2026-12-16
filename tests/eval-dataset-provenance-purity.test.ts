// EM-M1b2 (L11b fix r1) minors (NOTE D-L11b §4) and M1: the verifier mutates nothing, reads no
// clock, no egress and no ambient port — proven over the whole relative-import closure, not only
// over the L11b files — and it imports the merged kernel instant and source-pass parsers instead of
// keeping a second copy of either.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { bound, makeCard, manifestFor } from "./eval-dataset-provenance-fixture.js";
import type { Rec } from "./eval-dataset-provenance-fixture.js";
import { verifyProvenance } from "../src/eval/dataset-provenance.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOTS = ["dataset-provenance", "dataset-provenance-attestation", "dataset-provenance-check",
  "dataset-provenance-closed", "dataset-provenance-criteria", "dataset-provenance-digests",
  "dataset-provenance-evidence", "dataset-provenance-fields", "dataset-provenance-freshness",
  "dataset-provenance-sourcepass", "dataset-provenance-types"];
const MERGED = ["dataset-sourcepass", "dataset-anchors", "dataset-closed"];
const FORBIDDEN = [/node:(?!crypto)/, /\bfetch\s*\(/, /Math\.random/, /Date\.now\s*\(/, /new Date\s*\(\s*\)/,
  /\bprocess\./, /\brequire\s*\(/];

const pathOf = (name: string): string => resolve(here, `../src/eval/${name}.ts`);
const importClosure = (roots: readonly string[]): Map<string, string> => {
  const seen = new Map<string, string>();
  const queue = roots.map((name) => pathOf(name));
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    const source = readFileSync(file, "utf8");
    seen.set(file, source);
    for (const match of source.matchAll(/from "(\.[^"]+)"/g)) {
      queue.push(resolve(dirname(file), match[1]!.replace(/\.js$/, ".ts")));
    }
  }
  return seen;
};

it("validators_make_zero_port_calls_and_mutate_nothing", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card));
  const before = { manifest: structuredClone(manifest), evidence: structuredClone(evidence), card: structuredClone(card) };
  const result = verifyProvenance(manifest, evidence, card);
  expect(manifest).toEqual(before.manifest);
  expect(evidence).toEqual(before.evidence);
  expect(card).toEqual(before.card);
  expect(result.datasetDigest).toBe((before.manifest as Rec).manifestDigest);
});

it("no_transitive_clock_egress_or_ambient_port", () => {
  const closure = importClosure(ROOTS);
  for (const merged of MERGED) {
    expect([...closure.keys()]).toContain(pathOf(merged));
  }
  expect(closure.size).toBeGreaterThan(ROOTS.length + MERGED.length);
  for (const [file, source] of closure) {
    for (const token of FORBIDDEN) {
      expect(`${file.split("/src/")[1]}: ${String(token)}: ${String(token.test(source))}`)
        .toBe(`${file.split("/src/")[1]}: ${String(token)}: false`);
    }
  }
});

it("l11b_imports_the_merged_kernel_parsers", () => {
  for (const root of ROOTS) {
    const source = readFileSync(pathOf(root), "utf8");
    for (const duplicate of [/function isInstant\b/, /function instantText\b/, /function parseIdentity\b/,
      /kind: "engram\.eval\.dataset\.source-pass-block\/v1"/]) {
      expect(`${root}: ${String(duplicate)}: ${String(duplicate.test(source))}`).toBe(`${root}: ${String(duplicate)}: false`);
    }
  }
  expect(readFileSync(pathOf("dataset-provenance-attestation"), "utf8")).toContain('from "./dataset-sourcepass.js"');
  expect(readFileSync(pathOf("dataset-provenance-freshness"), "utf8")).toContain("export function isFreshDev");
  expect(readFileSync(pathOf("dataset-closed"), "utf8")).toContain("export function instantValue");
});
