import { appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CorpusAssetError,
  loadLock,
  readKitAsset,
  readKitAssetFromEnv,
  stageKitTree,
  verifyContractAssets,
} from "../../src/corpus/contract-assets.js";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const LOCK_REL = "contracts/corpus-v1.lock.json";
const L04_REL = "tests/fixtures/corpus/l04";

function lockedEntries(lock: {
  files: { upstream: string; vendored: string; bytes: number; blob: string; sha256: string }[];
  notice: { upstream: string; source_commit: string; bytes: number; blob: string; sha256: string };
}): { upstream: string; vendored: string; bytes: number; blob: string; sha256: string }[] {
  return [...lock.files, { ...lock.notice, vendored: `${L04_REL}/${lock.notice.upstream}` }];
}

function scratchTree(): string {
  const dir = mkdtempSync(join(tmpdir(), "corpus-p01-"));
  cpSync(join(REPO, L04_REL), join(dir, L04_REL), { recursive: true });
  cpSync(join(REPO, LOCK_REL), join(dir, LOCK_REL));
  return dir;
}

function sha256Of(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function listFilesRecursive(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(root);
  return out;
}

const EXPECTED_NINE = [
  "schemas/engram-corpus-arrow-v1.json",
  "schemas/fixture-release-v1.json",
  "schemas/source-plan-v1.json",
  "fixtures/graph/rows.json",
  "fixtures/graph/expected.json",
  "schemas/session-handoff-v1.json",
  "schemas/latent-query-v1.json",
  "schemas/learning-receipt-v1.json",
  "fixtures/memory/wire-vectors.json",
];

describe("contract assets", () => {
  it("every locked path has the SHA-256 and the byte length the lock records, the three wire schemas and the memory vectors included", () => {
    const checked = verifyContractAssets(REPO);
    const lock = loadLock(REPO);
    expect(checked).toHaveLength(10);
    for (const entry of lockedEntries(lock)) {
      const seen = checked.find((c) => c.path === entry.vendored);
      expect(seen?.bytes).toBe(entry.bytes);
      expect(seen?.sha256).toBe(entry.sha256);
    }
    const upstreams = lock.files.map((f) => f.upstream);
    for (const wire of [
      "schemas/session-handoff-v1.json",
      "schemas/latent-query-v1.json",
      "schemas/learning-receipt-v1.json",
      "fixtures/memory/wire-vectors.json",
    ]) {
      expect(upstreams).toContain(wire);
    }
  });

  it("a one-byte mutation of any of the ten locked files fails verification and names the path", () => {
    const lock = loadLock(REPO);
    for (const entry of lockedEntries(lock)) {
      const dir = scratchTree();
      try {
        const target = join(dir, entry.vendored);
        const bytes = readFileSync(target);
        bytes[0] = bytes[0] === 0 ? 1 : 0;
        writeFileSync(target, bytes);
        expect(() => verifyContractAssets(dir)).toThrow(entry.vendored);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("a missing locked file and a changed trailing newline each fail verification and name the path", () => {
    const lock = loadLock(REPO);
    const missing = lock.files[0]?.vendored ?? "";
    const dir1 = scratchTree();
    try {
      rmSync(join(dir1, missing));
      expect(() => verifyContractAssets(dir1)).toThrow(missing);
    } finally {
      rmSync(dir1, { recursive: true, force: true });
    }
    const newline = lock.files[1]?.vendored ?? "";
    const dir2 = scratchTree();
    try {
      appendFileSync(join(dir2, newline), "\n");
      expect(() => verifyContractAssets(dir2)).toThrow(newline);
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  it("staging copies the permitted bytes into a kit tree with no network access and writes an inventory of path, length and SHA-256", () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    try {
      const inventory = stageKitTree({ repoRoot: REPO, kitDir: kit });
      for (const item of inventory) {
        expect(item.path).toBeTruthy();
        expect(item.bytes).toBeGreaterThan(0);
        expect(item.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
      const lock = loadLock(REPO);
      for (const entry of lockedEntries(lock)) {
        const staged = inventory.find((c) => c.sha256 === entry.sha256);
        expect(staged?.bytes).toBe(entry.bytes);
      }
      expect(inventory).toHaveLength(11);
      const paths = inventory.map((c) => c.path).sort();
      const expectedPaths = [...lock.files.map((f) => `l04/${f.upstream}`), "schemas/engram-corpus-arrow-v1.json", "licenses/LICENSE-CONTRACTS"].sort();
      expect(paths).toEqual(expectedPaths);
      for (const entry of lock.files) {
        const staged = inventory.find((c) => c.path === `l04/${entry.upstream}`);
        expect(staged?.sha256).toBe(entry.sha256);
        expect(staged?.bytes).toBe(entry.bytes);
      }
      const onDisk = JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8"));
      expect(onDisk).toEqual(inventory);
      expect(readFileSync(join(kit, "schemas/engram-corpus-arrow-v1.json"), "utf8")).toBe(
        readFileSync(join(REPO, L04_REL, "schemas/engram-corpus-arrow-v1.json"), "utf8"),
      );
      const source = readFileSync(join(REPO, "src/corpus/contract-assets.ts"), "utf8");
      expect(source).not.toMatch(/node:net|node:http|node:dns|fetch\(|Socket/);
    } finally {
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("a kit asset whose bytes differ from the kit inventory is refused before use, and a path that leaves the kit root is refused", () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    try {
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      process.env.ENGRAM_CORPUS_KIT = kit;
      const asset = "l04/schemas/source-plan-v1.json";
      expect(() => readKitAssetFromEnv(asset)).not.toThrow();
      appendFileSync(join(kit, asset), " ");
      expect(() => readKitAsset(kit, asset)).toThrow(asset);
      expect(() => readKitAssetFromEnv(asset)).toThrow(asset);
      expect(() => readKitAsset(kit, "../escape.json")).toThrow("escape");
      expect(() => readKitAsset(kit, "/abs/escape.json")).toThrow("escape");
    } finally {
      delete process.env.ENGRAM_CORPUS_KIT;
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("the lock names exactly the nine upstream files and the notice, and no path under GraphLM's fixtures/corpus", () => {
    const lock = loadLock(REPO);
    expect(lock.files).toHaveLength(9);
    expect(lock.notice.upstream).toBe("LICENSE-CONTRACTS");
    for (const entry of [...lock.files.map((f) => f.upstream), lock.notice.upstream]) {
      expect(entry).not.toMatch(/fixtures\/corpus/);
    }
    expect(lock.files.map((f) => f.upstream).sort()).toEqual([...EXPECTED_NINE].sort());
    for (const f of lock.files) {
      expect(f.vendored).toBe(`tests/fixtures/corpus/l04/${f.upstream}`);
    }
    for (const upstream of lock.files.map((f) => f.upstream)) {
      expect(upstream).toMatch(/^(schemas\/[^/]+\.json|fixtures\/graph\/[^/]+\.json|fixtures\/memory\/[^/]+\.json)$/);
    }
  });

});
