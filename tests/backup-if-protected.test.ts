/**
 * Backups for protected output.
 *
 * Snapshot graph artifacts to a dated subfolder before overwrite when the
 * graph cost real LLM tokens or has been human-curated.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { migrateLegacyState } from "../src/migrate-state.js";
import { backupIfProtected } from "../src/export.js";

describe("backupIfProtected", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "engram-backup-"));
    delete process.env.ENGRAM_NO_BACKUP;
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.ENGRAM_NO_BACKUP;
  });

  it("returns null when no graph.json is present", () => {
    expect(backupIfProtected(tmpDir)).toBeNull();
  });

  it("returns null when graph.json exists but no sentinel and no curated labels", () => {
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    expect(backupIfProtected(tmpDir)).toBeNull();
  });

  it("backs up a semantic graph after conversion of its marker", () => {
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    writeFileSync(join(tmpDir, "GRAPH_REPORT.md"), "# Report");
    writeFileSync(join(tmpDir, ".graphify_semantic_marker"), '{"output_tokens":1234}');
    expect(() => backupIfProtected(tmpDir)).toThrow(/engram migrate-state/);
    migrateLegacyState({ root: tmpDir, apply: true });
    const backup = backupIfProtected(tmpDir);
    expect(backup).not.toBeNull();
    expect(existsSync(backup!)).toBe(true);
    expect(existsSync(join(backup!, "graph.json"))).toBe(true);
    expect(existsSync(join(backup!, "GRAPH_REPORT.md"))).toBe(true);
    expect(existsSync(join(backup!, ".engram_semantic_marker"))).toBe(true);
  });

  it("keeps a single dated backup folder per day for identical content (no _N accumulation)", () => {
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    writeFileSync(join(tmpDir, ".graphify_semantic_marker"), "{}");

    migrateLegacyState({ root: tmpDir, apply: true });
    const b1 = backupIfProtected(tmpDir);
    const b2 = backupIfProtected(tmpDir);

    expect(b1).not.toBeNull();
    expect(b2).toBe(b1);
    const dated = readdirSync(tmpDir).filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n));
    expect(dated).toHaveLength(1);
  });

  it("overwrites today's backup in place when graph.json content changed", () => {
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    writeFileSync(join(tmpDir, ".graphify_semantic_marker"), "{}");
    migrateLegacyState({ root: tmpDir, apply: true });
    const b1 = backupIfProtected(tmpDir);

    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[{"id":"x"}],"edges":[]}');
    const b2 = backupIfProtected(tmpDir);

    expect(b2).toBe(b1);
    expect(readFileSync(join(b2!, "graph.json"), "utf-8")).toContain('"id":"x"');
    const dated = readdirSync(tmpDir).filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n));
    expect(dated).toHaveLength(1);
  });

  it("creates a backup when .graphify_labels.json has at least one non-default label", () => {
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    writeFileSync(
      join(tmpDir, ".graphify_labels.json"),
      JSON.stringify({ "0": "Auth Pipeline", "1": "Community 1" }),
    );
    expect(() => backupIfProtected(tmpDir)).toThrow(/engram migrate-state/);
    migrateLegacyState({ root: tmpDir, apply: true });
    const backup = backupIfProtected(tmpDir);
    expect(backup).not.toBeNull();
  });

  it("does not back up when all labels are the default 'Community N'", () => {
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    writeFileSync(
      join(tmpDir, ".graphify_labels.json"),
      JSON.stringify({ "0": "Community 0", "1": "Community 1" }),
    );
    expect(() => backupIfProtected(tmpDir)).toThrow(/engram migrate-state/);
    migrateLegacyState({ root: tmpDir, apply: true });
    expect(backupIfProtected(tmpDir)).toBeNull();
  });


  it("is disabled by the ENGRAM_NO_BACKUP env var", () => {
    process.env.ENGRAM_NO_BACKUP = "1";
    writeFileSync(join(tmpDir, "graph.json"), '{"nodes":[],"edges":[]}');
    writeFileSync(join(tmpDir, ".engram_semantic_marker"), "{}");
    expect(backupIfProtected(tmpDir)).toBeNull();
  });
});
