import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compareRegistryEntryVersions } from "../src/ontology-guardian/registry-entry-version.js";

interface EntryRecord {
  readonly kind: string;
  readonly id: string;
  readonly entryVersion: string;
  readonly publisher: { readonly packageName: string; readonly packageVersion: string };
}
interface RegistryDoc { readonly entries: readonly EntryRecord[]; }
interface BaselineViolation {
  readonly key: string;
  readonly fromPackageVersion: string;
  readonly toPackageVersion: string;
  readonly entryVersion: string;
  readonly dated: string;
  readonly reason: string;
}

const PREVIOUS_RELEASE_TAG = "v0.35.0";
const REGISTRY_PATH = "registry/entries.v1.json";
const repoRoot = resolve(import.meta.dirname, "..");

// Dated baseline (2026-12-20) of pre-existing G0 R-2 violations from release 0.36.0.
// Do NOT alter entryVersion here; only NEW violations fail this gate.
// Note: ontology:sentropic.engram.manufactured is absent from v0.35.0 (new in 0.36.0),
// so 3 entries (not 4) changed publisher.packageVersion 0.35.0 -> 0.36.0 without bumping entryVersion.
const R2_BASELINE: readonly BaselineViolation[] = [
  {
    key: "mcp:sentropic.engram.memory",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.36.0",
    entryVersion: "1.0.0",
    dated: "2026-12-20",
    reason: "0.36.0 bumped publisher only; scripts/mcp-memory-l4-packed-acceptance.mjs:1281 pins 1.0.0",
  },
  {
    key: "ontology:sentropic.engram.app-context",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.36.0",
    entryVersion: "1.0.0",
    dated: "2026-12-20",
    reason: "0.36.0 bumped publisher only (pending release-script entryVersion patch bump)",
  },
  {
    key: "ontology:sentropic.engram.togaf",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.36.0",
    entryVersion: "0.1.0",
    dated: "2026-12-20",
    reason: "0.36.0 bumped publisher only (pending release-script entryVersion patch bump)",
  },
  {
    key: "mcp:sentropic.engram.memory",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.38.0",
    entryVersion: "1.0.0",
    dated: "2026-12-28",
    reason: "0.38.0 bumped publisher only; scripts/mcp-memory-l4-packed-acceptance.mjs:1281 pins 1.0.0",
  },
  {
    key: "ontology:sentropic.engram.app-context",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.38.0",
    entryVersion: "1.0.0",
    dated: "2026-12-28",
    reason: "0.38.0 bumped publisher only (pending entryVersion patch bump)",
  },
  {
    key: "ontology:sentropic.engram.togaf",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.38.0",
    entryVersion: "0.1.0",
    dated: "2026-12-28",
    reason: "0.38.0 bumped publisher only (pending entryVersion patch bump)",
  },
  {
    key: "mcp:sentropic.engram.memory",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.39.0",
    entryVersion: "1.0.0",
    dated: "2027-01-02",
    reason: "0.39.0 bumped publisher only; scripts/mcp-memory-l4-packed-acceptance.mjs:1281 pins 1.0.0",
  },
  {
    key: "ontology:sentropic.engram.app-context",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.39.0",
    entryVersion: "1.0.0",
    dated: "2027-01-02",
    reason: "0.39.0 bumped publisher only (pending entryVersion patch bump)",
  },
  {
    key: "ontology:sentropic.engram.togaf",
    fromPackageVersion: "0.35.0",
    toPackageVersion: "0.39.0",
    entryVersion: "0.1.0",
    dated: "2027-01-02",
    reason: "0.39.0 bumped publisher only (pending entryVersion patch bump)",
  },
];

const entryKey = (entry: EntryRecord): string => `${entry.kind}:${entry.id}`;

function readPreviousRegistry(tag: string): { available: true; doc: RegistryDoc } | { available: false; reason: string } {
  let raw: string;
  try {
    raw = execFileSync("git", ["show", `${tag}:${REGISTRY_PATH}`], {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim() ?? String(error);
    if (/invalid object name|does not exist|not a valid object|unknown revision|bad revision/i.test(stderr)) {
      return { available: false, reason: stderr.split("\n")[0] ?? "tag unavailable" };
    }
    throw error;
  }
  return { available: true, doc: JSON.parse(raw) as RegistryDoc };
}

function checkRegistryR2(
  previous: RegistryDoc,
  current: RegistryDoc,
  baseline: readonly BaselineViolation[],
): { baselined: string[]; unexpected: string[] } {
  const prevByKey = new Map(previous.entries.map((entry) => [entryKey(entry), entry]));
  const baselined: string[] = [];
  const unexpected: string[] = [];

  for (const curr of current.entries) {
    const key = entryKey(curr);
    const prev = prevByKey.get(key);
    if (!prev || prev.publisher.packageVersion === curr.publisher.packageVersion) continue;
    if (compareRegistryEntryVersions(curr.entryVersion, prev.entryVersion) === 1) continue;

    const match = baseline.find(
      (item) =>
        item.key === key &&
        item.fromPackageVersion === prev.publisher.packageVersion &&
        item.toPackageVersion === curr.publisher.packageVersion &&
        item.entryVersion === curr.entryVersion,
    );
    const summary =
      `${key}: publisher ${prev.publisher.packageVersion} -> ${curr.publisher.packageVersion} ` +
      `with entryVersion ${prev.entryVersion} -> ${curr.entryVersion}`;
    if (match) baselined.push(`${summary} (baselined ${match.dated})`);
    else unexpected.push(summary);
  }
  return { baselined, unexpected };
}

describe("registry entry R-2 versioning gate", () => {
  it(`requires entryVersion to advance whenever publisher.packageVersion changes since ${PREVIOUS_RELEASE_TAG}`, (ctx) => {
    const previous = readPreviousRegistry(PREVIOUS_RELEASE_TAG);
    if (!previous.available) {
      const message = `Skipping R-2 gate: git tag ${PREVIOUS_RELEASE_TAG} is unavailable (${previous.reason}).`;
      console.warn(message);
      ctx.skip(message);
      return;
    }
    const current = JSON.parse(readFileSync(resolve(repoRoot, REGISTRY_PATH), "utf8")) as RegistryDoc;
    const result = checkRegistryR2(previous.doc, current, R2_BASELINE);
    if (result.baselined.length > 0) {
      console.info(`[registry-entry-r2] Baselined violations:\n  - ${result.baselined.join("\n  - ")}`);
    }
    expect(result.unexpected).toEqual([]);
  });

  it("blocks new violations and rejects reused baseline keys on newer package versions", () => {
    const mk = (kind: string, id: string, entryVersion: string, packageVersion: string): EntryRecord => ({
      kind, id, entryVersion, publisher: { packageName: "@x/p", packageVersion },
    });
    const prev: RegistryDoc = { entries: [mk("ontology", "a", "0.1.0", "0.35.0"), mk("ontology", "b", "0.1.0", "0.35.0"), mk("ontology", "c", "0.2.0", "0.35.0")] };
    const curr: RegistryDoc = { entries: [mk("ontology", "a", "0.1.0", "0.37.0"), mk("ontology", "b", "0.1.1", "0.37.0"), mk("ontology", "c", "0.1.9", "0.37.0"), mk("ontology", "new", "0.1.0", "0.37.0")] };
    const baseline: BaselineViolation[] = [
      { key: "ontology:a", fromPackageVersion: "0.35.0", toPackageVersion: "0.36.0", entryVersion: "0.1.0", dated: "2026-12-20", reason: "old" },
    ];
    expect(checkRegistryR2(prev, curr, baseline)).toEqual({
      baselined: [],
      unexpected: [
        "ontology:a: publisher 0.35.0 -> 0.37.0 with entryVersion 0.1.0 -> 0.1.0",
        "ontology:c: publisher 0.35.0 -> 0.37.0 with entryVersion 0.2.0 -> 0.1.9",
      ],
    });
  });
});
