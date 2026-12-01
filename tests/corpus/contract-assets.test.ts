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

});
