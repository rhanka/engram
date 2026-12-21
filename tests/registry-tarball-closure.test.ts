import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface AssetRef {
  readonly path: string;
  readonly sha256?: string;
}

interface RegistryEntry {
  readonly kind: string;
  readonly id: string;
  readonly publisher: { readonly packageName: string; readonly packageVersion: string };
  readonly assets?: readonly AssetRef[];
  readonly mcp?: { readonly manifestAsset?: string };
  readonly ontology?: { readonly provenance?: { readonly sourceRef?: string; readonly sourceRevision?: string } };
}

interface PublisherAssets {
  readonly publisher: { readonly packageName: string; readonly packageVersion: string };
  readonly assets: readonly AssetRef[];
  readonly schemas?: readonly { readonly tool: string; readonly inputAsset?: string; readonly outputAsset?: string }[];
}

// Explicit allowlist of permitted registry entry kinds.
// Standard G0 RegistryKind values live in src/ontology-guardian/catalog.ts:18.
const ALLOWED_REGISTRY_KINDS = new Set<string>([
  "skill",
  "mcp",
  "ontology",
  // Deliberate non-profile kind outside G0 RegistryKind pending spec amendment (review F4);
  // pinned by tests/ontology-guardian-archi-v2-intents.test.ts and tests/ontology-guardian-app-context.test.ts.
  // Its referenced asset paths are still required in the tarball below.
  "ontology-intent-catalog",
]);

const SHA256_RE = /^[0-9a-f]{64}$/;
const repoRoot = resolve(import.meta.dirname, "..");
const readJson = <T>(relPath: string): T => JSON.parse(readFileSync(join(repoRoot, relPath), "utf8")) as T;

function isSafeRelativePath(relPath: string): boolean {
  if (!relPath || relPath.startsWith("/") || relPath.includes("\\")) return false;
  return !relPath.split("/").some((seg) => seg === "" || seg === "." || seg === "..");
}

function loadPackIndex(): Map<string, number> {
  const raw = execFileSync("npm", ["pack", "--dry-run", "--offline", "--ignore-scripts", "--json"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const parsed = JSON.parse(raw) as Array<{ files: Array<{ path: string; size: number }> }>;
  expect(parsed).toHaveLength(1);
  return new Map(parsed[0]!.files.map((file) => [file.path, file.size]));
}

function checkAsset(owner: string, ref: AssetRef, packed: Map<string, number>, failures: string[]): void {
  if (!isSafeRelativePath(ref.path)) {
    failures.push(`${owner}: unsafe asset path "${ref.path}"`);
    return;
  }
  const packedSize = packed.get(ref.path);
  if (packedSize === undefined) {
    failures.push(`${owner}: missing from npm pack -> ${ref.path}`);
    return;
  }
  const fullPath = join(repoRoot, ref.path);
  const stat = lstatSync(fullPath, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) {
    failures.push(`${owner}: not a regular file (missing or symlink) -> ${ref.path}`);
    return;
  }
  if (packedSize !== stat.size) {
    failures.push(`${owner}: packed size ${packedSize} != disk size ${stat.size} -> ${ref.path}`);
  }
  if (ref.sha256 !== undefined) {
    const actual = createHash("sha256").update(readFileSync(fullPath)).digest("hex");
    if (actual !== ref.sha256) {
      failures.push(`${owner}: sha256 mismatch -> ${ref.path} (expected ${ref.sha256}, got ${actual})`);
    }
  }
}

describe("registry-to-tarball closure", () => {
  const pkg = readJson<{ name: string; version: string }>("package.json");
  const packed = loadPackIndex();

  it("packs registry/entries.v1.json and every asset referenced by every entry", () => {
    const registry = readJson<{ entries: readonly RegistryEntry[] }>("registry/entries.v1.json");
    const failures: string[] = [];

    if (!packed.has("registry/entries.v1.json")) {
      failures.push("package: missing from npm pack -> registry/entries.v1.json");
    }
    for (const entry of registry.entries) {
      const owner = `${entry.kind}:${entry.id}`;
      if (!ALLOWED_REGISTRY_KINDS.has(entry.kind)) {
        failures.push(`${owner}: kind "${entry.kind}" is not in ALLOWED_REGISTRY_KINDS`);
      }
      // publisher.packageVersion === pkg.version is tracked separately with release stamping / R-2;
      // engram-diagram-intents-1 currently stays at 0.29.1.
      if (entry.publisher.packageName !== pkg.name) {
        failures.push(`${owner}: publisher.packageName "${entry.publisher.packageName}" != "${pkg.name}"`);
      }
      for (const asset of entry.assets ?? []) checkAsset(owner, asset, packed, failures);
      if (entry.mcp?.manifestAsset) {
        checkAsset(`${owner} (mcp.manifestAsset)`, { path: entry.mcp.manifestAsset }, packed, failures);
      }
      const sourceRef = entry.ontology?.provenance?.sourceRef;
      if (sourceRef) {
        const rev = entry.ontology?.provenance?.sourceRevision;
        checkAsset(`${owner} (provenance.sourceRef)`, { path: sourceRef, sha256: rev && SHA256_RE.test(rev) ? rev : undefined }, packed, failures);
      }
    }
    expect(failures).toEqual([]);
  });

  it("packs every asset referenced by registry/publisher-assets.v1.json", () => {
    // publisher-assets.v1.json itself is intentionally off-package (scripts/gen-mcp-memory-assets.mjs:11).
    const receipt = readJson<PublisherAssets>("registry/publisher-assets.v1.json");
    const failures: string[] = [];
    const owner = "publisher-assets.v1.json";

    if (receipt.publisher.packageName !== pkg.name) {
      failures.push(`${owner}: publisher.packageName "${receipt.publisher.packageName}" != "${pkg.name}"`);
    }
    for (const asset of receipt.assets) checkAsset(owner, asset, packed, failures);
    for (const schema of receipt.schemas ?? []) {
      if (schema.inputAsset) checkAsset(`${owner} (${schema.tool}.inputAsset)`, { path: schema.inputAsset }, packed, failures);
      if (schema.outputAsset) checkAsset(`${owner} (${schema.tool}.outputAsset)`, { path: schema.outputAsset }, packed, failures);
    }
    expect(failures).toEqual([]);
  });
});
