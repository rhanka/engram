// EM-M2a1 split guard (SPEC §4 lines 221-255, §7 abstention/failure bias): the absence validator's
// purity has to survive the sub-lot split. tests/eval-absence.test.ts keeps the frozen boundary
// assertions on src/eval/absence.ts; this file pins the import allow-list of every file of the trio,
// so relocating the implementation into a satellite cannot relocate it beyond the no-port, no-clock,
// no-network, no-card guarantee that the absence validator is defined by.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SPLIT: readonly { readonly file: string; readonly imports: readonly string[] }[] = [
  { file: "src/eval/absence.ts", imports: [] },
  { file: "src/eval/absence-tokens.ts", imports: ["./absence-types.js"] },
  { file: "src/eval/absence-types.ts", imports: [] },
];
const BARREL = SPLIT[0]!;
// Both `import … from "x"` (including a multi-line block) and the side-effect form `import "x"`.
const importsOf = (source: string): readonly string[] => {
  const named = [...source.matchAll(/^[ \t]*import\b[^;]*?from[ \t]*"([^"]+)"/gm)].map((match) => match[1]!);
  const bare = [...source.matchAll(/^[ \t]*import[ \t]*"([^"]+)"/gm)].map((match) => match[1]!);
  return [...named, ...bare].sort();
};
const allowed = (imports: readonly string[]): readonly string[] => [...imports].sort();

describe("eval absence split guard (EM-M2a1, SPEC §4)", () => {
  it("split_files_keep_the_allow_listed_imports_only", () => {
    for (const entry of SPLIT) {
      const source = readFileSync(join(ROOT, entry.file), "utf8");
      expect(importsOf(source)).toEqual(allowed(entry.imports));
    }
  });

  it("split_files_stay_port_free_and_clock_free", () => {
    for (const entry of SPLIT) {
      const source = readFileSync(join(ROOT, entry.file), "utf8");
      expect(source).not.toMatch(/\bfetch\s*\(|\bnode:|["']https?:\/\//);
      expect(source).not.toMatch(/\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(/);
      expect(source).not.toMatch(/\bimport\s*\(/);
    }
  });

  it("entry_barrel_stays_key_for_key_a_re_export", () => {
    const source = readFileSync(join(ROOT, BARREL.file), "utf8");
    expect(source).toMatch(/export\s*\{[^}]*\bvalidateRunAbsence\b[^}]*\}\s*from\s*"\.\/absence-tokens\.js"/);
    expect(source).toMatch(/export\s*\{[^}]*\bvalidateAbsenceTokens\b[^}]*\}\s*from\s*"\.\/absence-tokens\.js"/);
    expect(source).toMatch(/export\s+type\s*\{[^}]*\bRunAbsenceValidation\b[^}]*\}\s*from\s*"\.\/absence-types\.js"/);
    expect(source).not.toMatch(/Object\.freeze|=>|\bconst\b|\bfunction\b/);
  });
});
