import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compareRegistryEntryVersions } from "../../src/ontology-guardian/registry-entry-version.js";
import {
  checkCatalogueR2,
  checkCatalogueTarballClosure,
  compareEntryVersions,
  findLatestOntologiesTag,
  isTagRequired,
} from "../../scripts/check-ontologies-package.mjs";

interface CatalogueEntryRecord {
  readonly kind: string;
  readonly id: string;
  readonly entryVersion: string;
  readonly publisher: { readonly packageName: string; readonly packageVersion: string };
  readonly compatibility?: { readonly packages?: readonly { readonly name: string; readonly range: string }[] };
  readonly assets?: readonly { readonly path: string; readonly sha256?: string }[];
  readonly ontology?: { readonly provenance?: { readonly sourceRef?: string; readonly sourceRevision?: string } };
}

interface CatalogueRegistryDoc {
  readonly format: string;
  readonly entries: readonly CatalogueEntryRecord[];
}

const repoRoot = resolve(import.meta.dirname, "../..");
const pkgRoot = join(repoRoot, "engram-ontologies");
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");

function makeEntry(overrides: Partial<CatalogueEntryRecord> = {}): CatalogueEntryRecord {
  const bytes = Buffer.from("profile: test\n", "utf8");
  return {
    kind: "ontology",
    id: "sentropic.engram.sample",
    entryVersion: "0.1.0",
    publisher: { packageName: "@sentropic/engram-ontologies", packageVersion: "0.1.0" },
    compatibility: { packages: [{ name: "@sentropic/engram", range: ">=0.37.0 <0.39.0" }] },
    assets: [{ path: "profiles/sample/0.1.0/profile.yaml", sha256: sha256(bytes) }],
    ...overrides,
  };
}

describe("catalogue K0 gates (G-TAR-CAT and G-R2-CAT)", () => {
  it("passes G-TAR-CAT closure on the packed @sentropic/engram-ontologies scaffold tarball", () => {
    expect(existsSync(join(pkgRoot, "package.json"))).toBe(true);
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as {
      name: string;
      version: string;
      exports?: Record<string, unknown>;
    };
    const registryBytes = readFileSync(join(pkgRoot, "registry/entries.v1.json"));
    const registry = JSON.parse(registryBytes.toString("utf8")) as CatalogueRegistryDoc;
    const raw = execFileSync("npm", ["pack", "--dry-run", "--offline", "--ignore-scripts", "--json"], {
      cwd: pkgRoot,
      encoding: "utf8",
    });
    const parsed = JSON.parse(raw) as Array<{ files: Array<{ path: string; size: number }> }>;
    expect(parsed).toHaveLength(1);
    const packed = new Map(parsed[0]!.files.map((file) => [file.path, file.size]));
    const readFile = (relPath: string): { size: number; bytes: Buffer } | null => {
      const fullPath = join(pkgRoot, relPath);
      if (!existsSync(fullPath)) return null;
      const bytes = readFileSync(fullPath);
      return { size: bytes.length, bytes };
    };

    expect(checkCatalogueTarballClosure({ pkg, registry, packed, readFile })).toEqual([]);
  });

  it("enforces strict G-TAR-CAT rules: ontology-only kind, packageVersion stamp, peer compatibility, mandatory sha256", () => {
    const assetBytes = Buffer.from("profile: test\n", "utf8");
    const assetHash = sha256(assetBytes);
    const files = new Map<string, Buffer>([
      ["registry/entries.v1.json", Buffer.from("{}")],
      ["profiles/sample/0.1.0/profile.yaml", assetBytes],
    ]);
    const packed = new Map([...files.entries()].map(([p, b]) => [p, b.length]));
    const readFile = (relPath: string): { size: number; bytes: Buffer } | null => {
      const bytes = files.get(relPath);
      return bytes ? { size: bytes.length, bytes } : null;
    };
    const pkg = {
      name: "@sentropic/engram-ontologies",
      version: "0.1.0",
      exports: { "./registry/manifest-json": "./registry/entries.v1.json" },
    };

    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [makeEntry()] }, packed, readFile })).toEqual([]);

    const badKind = makeEntry({ kind: "ontology-intent-catalog" });
    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [badKind] }, packed, readFile }))
      .toEqual([expect.stringContaining('kind "ontology-intent-catalog"')]);

    const badPkgVersion = makeEntry({ publisher: { packageName: "@sentropic/engram-ontologies", packageVersion: "0.0.9" } });
    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [badPkgVersion] }, packed, readFile }))
      .toEqual([expect.stringContaining('publisher.packageVersion "0.0.9" != "0.1.0"')]);

    const missingCompat = makeEntry({ compatibility: { packages: [] } });
    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [missingCompat] }, packed, readFile }))
      .toEqual([expect.stringContaining("compatibility.packages")]);

    const missingAssetSha = makeEntry({ assets: [{ path: "profiles/sample/0.1.0/profile.yaml" }] });
    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [missingAssetSha] }, packed, readFile }))
      .toEqual([expect.stringContaining("sha256")]);

    const missingSourceRev = makeEntry({
      ontology: { provenance: { sourceRef: "profiles/sample/0.1.0/profile.yaml" } },
    });
    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [missingSourceRev] }, packed, readFile }))
      .toEqual([expect.stringContaining("sourceRevision")]);

    const badDigest = makeEntry({ assets: [{ path: "profiles/sample/0.1.0/profile.yaml", sha256: "0".repeat(64) }] });
    expect(checkCatalogueTarballClosure({ pkg, registry: { format: "sentropic.registry-package/v1", entries: [badDigest] }, packed, readFile }))
      .toEqual([expect.stringContaining("sha256 mismatch")]);

    expect(assetHash).toHaveLength(64);
  });

  it("selects only ontologies-v* tags for G-R2-CAT and matches core entry version comparator", () => {
    expect(findLatestOntologiesTag(["v0.36.0", "v0.37.0", "ontologies-v0.1.0", "ontologies-v0.2.1", "ontologies-v0.2.0"]))
      .toBe("ontologies-v0.2.1");
    expect(findLatestOntologiesTag(["v0.35.0", "v0.36.0"])).toBeNull();
    expect(findLatestOntologiesTag(["ontologies-v0.9.0", "ontologies-v0.10.0"])).toBe("ontologies-v0.10.0");
    expect(isTagRequired("0.0.0", undefined)).toBe(false);
    expect(isTagRequired("0.1.0", undefined)).toBe(false);
    expect(isTagRequired("0.1.0", "1")).toBe(true);
    expect(isTagRequired("0.2.0", undefined)).toBe(true);

    for (const [left, right] of [
      ["0.1.1", "0.1.0"],
      ["0.1.0", "0.1.0"],
      ["0.1.0", "0.2.0"],
      ["3", "0.4.0"],
      ["3", "0.3.0"],
      ["bad", "0.1.0"],
      ["0.1.0", "bad"],
    ] as const) {
      expect(compareEntryVersions(left, right)).toBe(compareRegistryEntryVersions(left, right));
    }
  });

  it("enforces G-R2-CAT with zero baselines and refuses equal, decreasing, or undefined previous versions", () => {
    const mk = (id: string, entryVersion: string | undefined, packageVersion: string): CatalogueEntryRecord => ({
      kind: "ontology",
      id,
      entryVersion: entryVersion as string,
      publisher: { packageName: "@sentropic/engram-ontologies", packageVersion },
    });

    const prev: CatalogueRegistryDoc = {
      format: "sentropic.registry-package/v1",
      entries: [
        mk("sentropic.engram.a", "0.1.0", "0.1.0"),
        mk("sentropic.engram.b", "0.1.0", "0.1.0"),
        mk("sentropic.engram.c", "0.2.0", "0.1.0"),
        mk("sentropic.engram.d", undefined, "0.1.0"),
        mk("sentropic.engram.e", "not-semver", "0.1.0"),
      ],
    };
    const curr: CatalogueRegistryDoc = {
      format: "sentropic.registry-package/v1",
      entries: [
        mk("sentropic.engram.a", "0.1.1", "0.1.1"),
        mk("sentropic.engram.b", "0.1.0", "0.1.1"),
        mk("sentropic.engram.c", "0.1.9", "0.1.1"),
        mk("sentropic.engram.d", "0.1.1", "0.1.1"),
        mk("sentropic.engram.e", "0.1.1", "0.1.1"),
        mk("sentropic.engram.new", "0.1.0", "0.1.1"),
      ],
    };

    const failures = checkCatalogueR2(prev, curr);
    expect(failures).toHaveLength(4);
    expect(failures.join("\n")).toContain("ontology:sentropic.engram.b");
    expect(failures.join("\n")).toContain("ontology:sentropic.engram.c");
    expect(failures.join("\n")).toContain("ontology:sentropic.engram.d");
    expect(failures.join("\n")).toContain("ontology:sentropic.engram.e");
    expect(failures.join("\n")).not.toContain("ontology:sentropic.engram.a");
    expect(failures.join("\n")).not.toContain("ontology:sentropic.engram.new");
  });

  it("runs scripts/check-ontologies-package.mjs cleanly against the scaffold", () => {
    const output = execFileSync(process.execPath, [join(repoRoot, "scripts/check-ontologies-package.mjs")], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    expect(output).toContain("@sentropic/engram-ontologies");
  });
});
