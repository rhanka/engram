import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_FIXTURE_MAX_BYTES } from "../scripts/session-fixture-scan.mjs";
import { buildClaudeCodeReplayPlan } from "./helpers/claude-code-replay.js";
import {
  EXPECTED_CLAUDE_VERSION,
  EXPECTED_FIXTURE_BYTES,
  EXPECTED_FIXTURE_LINES,
  EXPECTED_FIXTURE_SHA256,
  EXPECTED_SESSION_ID,
  FIXTURE_PATH,
  MANIFEST_PATH,
  REPORT_SCRIPT,
  ROOT,
  fixtureBytes,
  independentSha256,
} from "./helpers/claude-code-replay-test-fixtures.js";

describe("tests/session-context-replay.test.ts", () => {
  it("the fixture bytes match the digest of their manifest", () => {
    const bytes = fixtureBytes();
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as {
      readonly schemaVersion: string;
      readonly fixtureId: string;
      readonly file: string;
      readonly bytes: number;
      readonly lines: number;
      readonly maxBytes: number;
      readonly sha256: string;
      readonly provenance: {
        readonly hostId: string;
        readonly claudeCodeVersion: string;
        readonly sessionId: string;
        readonly recorder: string;
        readonly redaction: {
          readonly rule: string;
          readonly accountAndOrgUuidPlaceholder: string;
          readonly accountAndOrgUuidsReplaced: number;
          readonly emailPlaceholder: string;
          readonly emailsReplaced: number;
        };
      };
    };

    const actualSha256 = independentSha256(bytes);
    const actualLines = bytes.toString("utf8").split("\n").filter((l) => l.length > 0).length;

    expect(manifest.schemaVersion).toBe("engram.session-replay-fixture-manifest/v1");
    expect(manifest.fixtureId).toBe("F-CC");
    expect(manifest.file).toBe("claude-code-retry.jsonl");
    expect(actualSha256).toBe(EXPECTED_FIXTURE_SHA256);
    expect(manifest.sha256).toBe(actualSha256);
    expect(bytes.byteLength).toBe(EXPECTED_FIXTURE_BYTES);
    expect(manifest.bytes).toBe(bytes.byteLength);
    expect(actualLines).toBe(EXPECTED_FIXTURE_LINES);
    expect(manifest.lines).toBe(actualLines);
    expect(bytes.byteLength).toBeLessThanOrEqual(manifest.maxBytes);
    expect(manifest.maxBytes).toBe(DEFAULT_FIXTURE_MAX_BYTES);
    expect(manifest.provenance.hostId).toBe("claude");
    expect(manifest.provenance.claudeCodeVersion).toBe(EXPECTED_CLAUDE_VERSION);
    expect(manifest.provenance.sessionId).toBe(EXPECTED_SESSION_ID);
    expect(manifest.provenance.redaction).toMatchObject({
      accountAndOrgUuidPlaceholder: "00000000-0000-4000-8000-000000000000",
      accountAndOrgUuidsReplaced: 2,
      emailPlaceholder: "redacted@example.invalid",
      emailsReplaced: 12,
    });
  });

  it("prints a per-step replay report showing what was noted, what would be injected, and byte sizes", () => {
    const plan = buildClaudeCodeReplayPlan(fixtureBytes());
    expect(plan.claudeCodeVersion).toBe(EXPECTED_CLAUDE_VERSION);
    expect(plan.sessionId).toBe(EXPECTED_SESSION_ID);

    const output = execFileSync(process.execPath, [REPORT_SCRIPT, FIXTURE_PATH], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(output).toContain(EXPECTED_FIXTURE_SHA256);
    expect(output).toContain(EXPECTED_CLAUDE_VERSION);
    expect(output).toContain("Model calls: 0");
    expect(output).toContain("compact_boundary:manual");
    expect(output).toContain("0 B");
  });
});
