import { appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readdirSync = (...args: [string]): string[] => {
    const out = actual.readdirSync(args[0]) as string[];
    return args[0].endsWith("contracts") ? [...out].sort().reverse() : out;
  };
  return { ...actual, readdirSync };
});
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
      expect(inventory).toHaveLength(14);
      const paths = inventory.map((c) => c.path).sort();
      const expectedPaths = [...lock.files.map((f) => `l04/${f.upstream}`), "schemas/engram-corpus-arrow-v1.json", "schemas/engram-corpus-committed-plan-v1.json", "schemas/engram-corpus-release-v1.json", "schemas/engram-handoff-v1.json", "licenses/LICENSE-CONTRACTS"].sort();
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

  it("a kit inventory that names a path outside the kit root is refused with corpus-path-escape", () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    const relTarget = join(dirname(kit), "outside.json");
    const absDir = mkdtempSync(join(tmpdir(), "corpus-abs-"));
    const absTarget = join(absDir, "outside.json");
    try {
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      const relBytes = Buffer.from('{"outside":true}\n', "utf8");
      writeFileSync(relTarget, relBytes);
      const absBytes = Buffer.from('{"abs":true}\n', "utf8");
      writeFileSync(absTarget, absBytes);
      const inventory = JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as { path: string; bytes: number; sha256: string }[];
      inventory.push({ path: "../outside.json", bytes: 1, sha256: "00".repeat(32) });
      writeFileSync(join(kit, "inventory.json"), `${JSON.stringify(inventory, null, 2)}\n`);
      const relEntry = { path: "../outside.json", bytes: relBytes.length, sha256: sha256Of(relBytes) };
      const absEntry = { path: absTarget, bytes: absBytes.length, sha256: sha256Of(absBytes) };
      const fixed = (JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as typeof inventory).filter((e) => e.path !== "../outside.json");
      fixed.push(relEntry, absEntry);
      writeFileSync(join(kit, "inventory.json"), `${JSON.stringify(fixed, null, 2)}\n`);
      try {
        readKitAsset(kit, "../outside.json");
        expect.unreachable("relative escape must throw");
      } catch (error) {
        expect((error as CorpusAssetError).code).toBe("corpus-path-escape");
      }
      try {
        readKitAsset(kit, absTarget);
        expect.unreachable("absolute escape must throw");
      } catch (error) {
        expect((error as CorpusAssetError).code).toBe("corpus-path-escape");
      }
    } finally {
      rmSync(relTarget, { force: true });
      rmSync(absDir, { recursive: true, force: true });
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("staging refuses a mutated source tree and names the vendored path", () => {
    const lock = loadLock(REPO);
    const entry = lock.files[2]?.vendored ?? lock.files[0]?.vendored ?? "";
    const dir = scratchTree();
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    try {
      const target = join(dir, entry);
      const bytes = readFileSync(target);
      bytes[0] = bytes[0] === 0 ? 1 : 0;
      writeFileSync(target, bytes);
      expect(() => stageKitTree({ repoRoot: dir, kitDir: kit })).toThrow(entry);
      expect(readdirSync(kit)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("staging copies contracts schemas and caller extra pairs with verified readback in sorted order", () => {
    const dir = scratchTree();
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    try {
      writeFileSync(join(dir, "contracts/engram-z-probe.json"), '{"z":1}\n');
      writeFileSync(join(dir, "contracts/engram-a-probe.json"), '{"a":1}\n');
      const extraSource = "tests/fixtures/corpus/l04/schemas/source-plan-v1.json";
      const inventory = stageKitTree({ repoRoot: dir, kitDir: kit, extra: [{ source: extraSource, kitPath: "extras/copied.json" }] });
      const probeZ = inventory.find((c) => c.path === "schemas/engram-z-probe.json");
      const probeA = inventory.find((c) => c.path === "schemas/engram-a-probe.json");
      expect(probeZ?.bytes).toBeGreaterThan(0);
      expect(probeA?.bytes).toBeGreaterThan(0);
      const names = inventory.filter((c) => c.path.startsWith("schemas/engram-")).map((c) => c.path);
      expect(names.indexOf("schemas/engram-a-probe.json")).toBeLessThan(names.indexOf("schemas/engram-z-probe.json"));
      const extra = inventory.find((c) => c.path === "extras/copied.json");
      expect(extra?.bytes).toBeGreaterThan(0);
      expect(readKitAsset(kit, "schemas/engram-a-probe.json").toString("utf8")).toBe('{"a":1}\n');
      expect(readKitAsset(kit, "extras/copied.json").toString("utf8")).toBe(readFileSync(join(dir, extraSource), "utf8"));
      expect(inventory).toHaveLength(14);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("reading without ENGRAM_CORPUS_KIT refuses and names the asset", () => {
    delete process.env.ENGRAM_CORPUS_KIT;
    try {
      readKitAssetFromEnv("l04/schemas/source-plan-v1.json");
      expect.unreachable("unset kit must throw");
    } catch (error) {
      expect(String(error)).toMatch(/corpus-kit-unset/);
      expect(String(error)).toMatch(/l04\/schemas\/source-plan-v1\.json/);
      expect((error as CorpusAssetError).code).toBe("corpus-kit-unset");
    }
  });

  it("a lock with eight files, a fixtures-corpus upstream, a duplicated entry or an unknown upstream is refused", () => {
    const readLock = (dir: string): unknown => JSON.parse(readFileSync(join(dir, LOCK_REL), "utf8"));
    const dir8 = scratchTree();
    try {
      const lock = readLock(dir8) as { files: unknown[] };
      lock.files = lock.files.slice(0, 8);
      writeFileSync(join(dir8, LOCK_REL), `${JSON.stringify(lock, null, 2)}\n`);
      expect(() => loadLock(dir8)).toThrow(/corpus-lock-invalid/);
      expect(() => verifyContractAssets(dir8)).toThrow(/corpus-lock-invalid/);
    } finally {
      rmSync(dir8, { recursive: true, force: true });
    }
    const dirFx = scratchTree();
    try {
      const lock = readLock(dirFx) as { files: { upstream: string; vendored: string }[] };
      lock.files[0]!.upstream = "fixtures/corpus/canaries.json";
      lock.files[0]!.vendored = "tests/fixtures/corpus/l04/fixtures/corpus/canaries.json";
      writeFileSync(join(dirFx, LOCK_REL), `${JSON.stringify(lock, null, 2)}\n`);
      expect(() => loadLock(dirFx)).toThrow(/never vendored/);
      expect(() => verifyContractAssets(dirFx)).toThrow(/never vendored/);
    } finally {
      rmSync(dirFx, { recursive: true, force: true });
    }
    const dirDup = scratchTree();
    try {
      const lock = readLock(dirDup) as { files: unknown[] };
      lock.files[lock.files.length - 1] = lock.files[0];
      writeFileSync(join(dirDup, LOCK_REL), `${JSON.stringify(lock, null, 2)}\n`);
      expect(() => loadLock(dirDup)).toThrow(/corpus-lock-invalid/);
      expect(() => verifyContractAssets(dirDup)).toThrow(/corpus-lock-invalid/);
    } finally {
      rmSync(dirDup, { recursive: true, force: true });
    }
    const dirUnknown = scratchTree();
    try {
      const lock = readLock(dirUnknown) as { files: { upstream: string; vendored: string }[] };
      lock.files[0]!.upstream = "schemas/training-shards-v1.json";
      lock.files[0]!.vendored = "tests/fixtures/corpus/l04/schemas/training-shards-v1.json";
      writeFileSync(join(dirUnknown, LOCK_REL), `${JSON.stringify(lock, null, 2)}\n`);
      expect(() => loadLock(dirUnknown)).toThrow(/corpus-lock-invalid/);
      expect(() => verifyContractAssets(dirUnknown)).toThrow(/corpus-lock-invalid/);
    } finally {
      rmSync(dirUnknown, { recursive: true, force: true });
    }
    const dirStray = scratchTree();
    try {
      const lock = readLock(dirStray) as { files: { upstream: string; vendored: string }[] };
      lock.files[0]!.vendored = "tests/fixtures/corpus/l04/stray.json";
      writeFileSync(join(dirStray, LOCK_REL), `${JSON.stringify(lock, null, 2)}\n`);
      expect(() => loadLock(dirStray)).toThrow(/corpus-lock-invalid/);
      expect(() => verifyContractAssets(dirStray)).toThrow(/corpus-lock-invalid/);
    } finally {
      rmSync(dirStray, { recursive: true, force: true });
    }
  });

  it("a malformed lock and a missing or malformed inventory fail closed with CorpusAssetError", () => {
    const dirBad = scratchTree();
    try {
      writeFileSync(join(dirBad, LOCK_REL), "{}\n");
      try {
        loadLock(dirBad);
        expect.unreachable("malformed lock must throw");
      } catch (error) {
        expect(error).toBeInstanceOf(CorpusAssetError);
        expect((error as CorpusAssetError).code).toBe("corpus-lock-invalid");
      }
      expect(() => verifyContractAssets(dirBad)).toThrow(/corpus-lock-invalid/);
    } finally {
      rmSync(dirBad, { recursive: true, force: true });
    }
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    try {
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      rmSync(join(kit, "inventory.json"));
      try {
        readKitAsset(kit, "l04/schemas/source-plan-v1.json");
        expect.unreachable("missing inventory must throw");
      } catch (error) {
        expect(error).toBeInstanceOf(CorpusAssetError);
      }
      writeFileSync(join(kit, "inventory.json"), "{bad json\n");
      expect(() => readKitAsset(kit, "l04/schemas/source-plan-v1.json")).toThrow(/corpus-inventory-invalid/);
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      rmSync(join(kit, "l04/schemas/source-plan-v1.json"));
      expect(() => readKitAsset(kit, "l04/schemas/source-plan-v1.json")).toThrow(/corpus-asset-missing/);
    } finally {
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("kit children named ..foo stay inside while symlinks outside are refused", () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    const outsideDir = mkdtempSync(join(tmpdir(), "corpus-outside-"));
    try {
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      const dotBytes = Buffer.from('{"dot":true}\n', "utf8");
      writeFileSync(join(kit, "..foo.json"), dotBytes);
      const inventory = JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as { path: string; bytes: number; sha256: string }[];
      inventory.push({ path: "..foo.json", bytes: dotBytes.length, sha256: sha256Of(dotBytes) });
      writeFileSync(join(kit, "inventory.json"), `${JSON.stringify(inventory, null, 2)}\n`);
      expect(readKitAsset(kit, "..foo.json").equals(dotBytes)).toBe(true);
      const secret = Buffer.from('{"secret":true}\n', "utf8");
      const secretPath = join(outsideDir, "secret.json");
      writeFileSync(secretPath, secret);
      rmSync(join(kit, "linked.json"), { force: true });
      symlinkSync(secretPath, join(kit, "linked.json"));
      const inventory2 = JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as typeof inventory;
      inventory2.push({ path: "linked.json", bytes: secret.length, sha256: sha256Of(secret) });
      writeFileSync(join(kit, "inventory.json"), `${JSON.stringify(inventory2, null, 2)}\n`);
      try {
        readKitAsset(kit, "linked.json");
        expect.unreachable("symlink escape must throw");
      } catch (error) {
        expect((error as CorpusAssetError).code).toBe("corpus-path-escape");
      }
    } finally {
      rmSync(kit, { recursive: true, force: true });
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it("staging into a kit with a symlinked directory is refused and writes nothing outside", () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    const outsideDir = mkdtempSync(join(tmpdir(), "corpus-outside-"));
    try {
      symlinkSync(outsideDir, join(kit, "l04"));
      try {
        stageKitTree({ repoRoot: REPO, kitDir: kit });
        expect.unreachable("symlinked staging dir must throw");
      } catch (error) {
        expect((error as CorpusAssetError).code).toBe("corpus-path-escape");
      }
      expect(readdirSync(outsideDir)).toEqual([]);
    } finally {
      rmSync(kit, { recursive: true, force: true });
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it("a kit inventory with malformed entries fails closed with corpus-inventory-invalid", () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-kit-"));
    try {
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      for (const bad of [[null], [{ path: 42, bytes: 1, sha256: "00".repeat(32) }], [{ path: "l04/x", bytes: "1", sha256: "00".repeat(32) }]]) {
        writeFileSync(join(kit, "inventory.json"), JSON.stringify(bad));
        try {
          readKitAsset(kit, "l04/schemas/source-plan-v1.json");
          expect.unreachable("malformed inventory must throw");
        } catch (error) {
          expect(error).toBeInstanceOf(CorpusAssetError);
          expect((error as CorpusAssetError).code).toBe("corpus-inventory-invalid");
        }
      }
    } finally {
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("a vendored file replaced by a symlink outside is refused as corpus-path-escape", () => {
    const dir = scratchTree();
    const outsideDir = mkdtempSync(join(tmpdir(), "corpus-outside-"));
    try {
      const lock = loadLock(dir);
      const entry = lock.files[0]!;
      const target = join(dir, entry.vendored);
      const bytes = readFileSync(target);
      const secretPath = join(outsideDir, "secret.json");
      writeFileSync(secretPath, bytes);
      rmSync(target);
      symlinkSync(secretPath, target);
      try {
        verifyContractAssets(dir);
        expect.unreachable("symlinked source must throw");
      } catch (error) {
        expect((error as CorpusAssetError).code).toBe("corpus-path-escape");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it("the fixture tree holds exactly ten regular files and no fixtures-corpus path", () => {
    const files = listFilesRecursive(join(REPO, L04_REL));
    expect(files).toHaveLength(10);
    for (const full of files) {
      expect(statSync(full).isFile()).toBe(true);
      expect(full).not.toMatch(/fixtures\/corpus\/fixtures\/corpus/);
    }
    const rels = files.map((f) => f.slice(join(REPO, L04_REL).length + 1));
    expect(rels).not.toContain("fixtures/corpus/canaries.json");
    expect(rels.sort()).toEqual(
      [...EXPECTED_NINE.map((u) => u), "LICENSE-CONTRACTS"].map((p) => (p === "LICENSE-CONTRACTS" ? p : p)).sort(),
    );
  });
});
