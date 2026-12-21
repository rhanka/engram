import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compareVersions, parseFormatVersion } from "../src/sheet-ontology/format-version.js";

interface RetiredRecord {
  readonly kind: string;
  readonly id: string;
  readonly retiredIn: string;
  readonly successorPackage: string;
  readonly reason?: string;
}

interface RetiredLedger {
  readonly format: string;
  readonly entries: readonly RetiredRecord[];
}

interface RegistryEntryRef {
  readonly kind: string;
  readonly id: string;
}

const repoRoot = resolve(import.meta.dirname, "..");
const BOUNDED_RANGE_RE = /^>=(\d+\.\d+\.\d+)\s+<\d+\.\d+\.\d+$/;

function checkRetiredIds(
  ledger: RetiredLedger,
  activeEntries: readonly RegistryEntryRef[],
  catalogueCorePeerRange: string,
): string[] {
  const failures: string[] = [];
  if (ledger.format !== "sentropic.retired-registry-ids/v1") {
    failures.push(`invalid retired ledger format "${ledger.format}"`);
  }
  const seen = new Set<string>();
  const activeKeys = new Set(activeEntries.map((entry) => `${entry.kind}:${entry.id}`));
  let highestRetired: readonly [number, number, number] | null = null;
  let highestRetiredRaw = "";

  for (const record of ledger.entries) {
    const key = `${record.kind}:${record.id}`;
    if (seen.has(key)) failures.push(`duplicate retired entry ${key}`);
    seen.add(key);

    if (activeKeys.has(key)) {
      failures.push(`retired id re-added to core entries: ${key} (retiredIn ${record.retiredIn})`);
    }
    const parsedRetired = parseFormatVersion(record.retiredIn);
    if (!parsedRetired.ok) {
      failures.push(`invalid retiredIn "${record.retiredIn}" for ${key}`);
      continue;
    }
    if (highestRetired === null || compareVersions(parsedRetired.tuple, highestRetired) === 1) {
      highestRetired = parsedRetired.tuple;
      highestRetiredRaw = record.retiredIn;
    }
  }

  const rangeMatch = BOUNDED_RANGE_RE.exec(catalogueCorePeerRange);
  if (!rangeMatch) {
    failures.push(`catalogue @sentropic/engram peer range must be bounded ">=X.Y.Z <A.B.C", got "${catalogueCorePeerRange}"`);
    return failures;
  }
  const peerLower = parseFormatVersion(rangeMatch[1]!);
  if (!peerLower.ok) {
    failures.push(`invalid catalogue peer lower bound "${rangeMatch[1]}"`);
    return failures;
  }
  if (highestRetired !== null && compareVersions(peerLower.tuple, highestRetired) === -1) {
    failures.push(
      `catalogue peer lower bound ${rangeMatch[1]} is below highest retiredIn ${highestRetiredRaw}`,
    );
  }
  return failures;
}

describe("core retired registry ids ledger", () => {
  it("ships an empty registry/retired.v1.json included in core package.json files", () => {
    const ledgerPath = join(repoRoot, "registry/retired.v1.json");
    expect(existsSync(ledgerPath)).toBe(true);
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as RetiredLedger;
    expect(ledger).toEqual({
      format: "sentropic.retired-registry-ids/v1",
      entries: [],
    });

    const corePkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { files?: string[] };
    expect(corePkg.files).toContain("registry/retired.v1.json");
  });

  it("satisfies retired-id and peer-floor checks against the live core and catalogue manifests", () => {
    const ledger = JSON.parse(readFileSync(join(repoRoot, "registry/retired.v1.json"), "utf8")) as RetiredLedger;
    const coreRegistry = JSON.parse(readFileSync(join(repoRoot, "registry/entries.v1.json"), "utf8")) as {
      entries: readonly RegistryEntryRef[];
    };
    const catPkg = JSON.parse(readFileSync(join(repoRoot, "engram-ontologies/package.json"), "utf8")) as {
      peerDependencies?: Record<string, string>;
    };
    expect(checkRetiredIds(ledger, coreRegistry.entries, catPkg.peerDependencies?.["@sentropic/engram"] ?? "")).toEqual([]);
  });

  it("refuses re-adding a retired (kind,id) while allowing same id under another kind", () => {
    const ledger: RetiredLedger = {
      format: "sentropic.retired-registry-ids/v1",
      entries: [
        {
          kind: "ontology",
          id: "sentropic.engram.manufactured",
          retiredIn: "0.37.0",
          successorPackage: "@sentropic/engram-ontologies",
        },
      ],
    };
    expect(checkRetiredIds(ledger, [{ kind: "ontology", id: "sentropic.engram.manufactured" }], ">=0.37.0 <0.39.0"))
      .toEqual([expect.stringContaining("ontology:sentropic.engram.manufactured")]);
    expect(checkRetiredIds(ledger, [{ kind: "mcp", id: "sentropic.engram.manufactured" }], ">=0.37.0 <0.39.0"))
      .toEqual([]);
  });

  it("requires the catalogue peer lower bound to be >= the highest retiredIn and rejects unbounded ranges", () => {
    const ledger: RetiredLedger = {
      format: "sentropic.retired-registry-ids/v1",
      entries: [
        { kind: "ontology", id: "sentropic.engram.manufactured", retiredIn: "0.37.0", successorPackage: "@sentropic/engram-ontologies" },
        { kind: "ontology", id: "sentropic.engram.togaf", retiredIn: "0.38.0", successorPackage: "@sentropic/engram-ontologies" },
      ],
    };
    expect(checkRetiredIds(ledger, [], ">=0.37.0 <0.39.0"))
      .toEqual([expect.stringContaining("below highest retiredIn 0.38.0")]);
    expect(checkRetiredIds(ledger, [], ">=0.38.0 <0.40.0")).toEqual([]);
    expect(checkRetiredIds(ledger, [], "^0.38.0"))
      .toEqual([expect.stringContaining("must be bounded")]);
  });
});
