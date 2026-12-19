import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { scanFixtureBytes, scanFixtureFile } from "../scripts/session-fixture-scan.mjs";
import {
  EXPECTED_FIXTURE_BYTES,
  EXPECTED_FIXTURE_LINES,
  FIXTURE_PATH,
  ROOT,
  SCAN_SCRIPT,
} from "./helpers/claude-code-replay-test-fixtures.js";

describe("tests/session-context-replay.test.ts", () => {
  it("the fixture passes the scan of scripts/session-fixture-scan.mjs, and stays under its size bound", () => {
    const result = scanFixtureFile(FIXTURE_PATH);
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
    expect(result.bytes).toBe(EXPECTED_FIXTURE_BYTES);
    expect(result.bytes).toBeLessThanOrEqual(result.maxBytes);
    expect(result.lines).toBe(EXPECTED_FIXTURE_LINES);

    const cliOut = execFileSync(process.execPath, [SCAN_SCRIPT, FIXTURE_PATH], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(cliOut).toContain("OK");
    expect(cliOut).toContain(String(EXPECTED_FIXTURE_BYTES));

    // Negative controls exercising every guard in scripts/session-fixture-scan.mjs.
    const emptyScan = scanFixtureBytes(Buffer.alloc(0));
    expect(emptyScan.ok).toBe(false);
    expect(emptyScan.findings.some((f) => f.kind === "empty_fixture")).toBe(true);

    const overBound = scanFixtureBytes(Buffer.from('{"type":"user"}\n', "utf8"), { maxBytes: 8 });
    expect(overBound.ok).toBe(false);
    expect(overBound.findings.some((f) => f.kind === "size_bound_exceeded")).toBe(true);

    const badJson = scanFixtureBytes(Buffer.from("{not-json}\n", "utf8"));
    expect(badJson.ok).toBe(false);
    expect(badJson.findings.some((f) => f.kind === "invalid_json")).toBe(true);

    const nonObj = scanFixtureBytes(Buffer.from("[1,2,3]\n", "utf8"));
    expect(nonObj.ok).toBe(false);
    expect(nonObj.findings.some((f) => f.kind === "invalid_json_object")).toBe(true);

    const leakedEmail = scanFixtureBytes(
      Buffer.from('{"type":"user","email":"alice@example.com"}\n', "utf8"),
    );
    expect(leakedEmail.ok).toBe(false);
    expect(leakedEmail.findings.some((f) => f.kind === "email_address")).toBe(true);

    const okEmailPlaceholder = scanFixtureBytes(
      Buffer.from('{"type":"user","email":"redacted@example.invalid"}\n', "utf8"),
    );
    expect(okEmailPlaceholder.ok).toBe(true);

    const leakedAccountUuid = scanFixtureBytes(
      Buffer.from('{"type":"session-owner","accountUuid":"11111111-1111-4111-8111-111111111111"}\n', "utf8"),
    );
    expect(leakedAccountUuid.ok).toBe(false);
    expect(leakedAccountUuid.findings.some((f) => f.kind === "account_or_org_uuid")).toBe(true);

    const leakedOrgUuid = scanFixtureBytes(
      Buffer.from('{"type":"session-owner","organizationUuid":"22222222-2222-4222-8222-222222222222"}\n', "utf8"),
    );
    expect(leakedOrgUuid.ok).toBe(false);
    expect(leakedOrgUuid.findings.some((f) => f.kind === "account_or_org_uuid")).toBe(true);

    const leakedPreCompactOrg = scanFixtureBytes(
      Buffer.from('{"type":"system","compactMetadata":{"preCompactOrganizations":["33333333-3333-4333-8333-333333333333"]}}\n', "utf8"),
    );
    expect(leakedPreCompactOrg.ok).toBe(false);
    expect(leakedPreCompactOrg.findings.some((f) => f.kind === "account_or_org_uuid")).toBe(true);

    const okUuidPlaceholder = scanFixtureBytes(
      Buffer.from('{"type":"session-owner","accountUuid":"00000000-0000-4000-8000-000000000000","organizationUuid":"00000000-0000-4000-8000-000000000000"}\n', "utf8"),
    );
    expect(okUuidPlaceholder.ok).toBe(true);

    for (const badPath of [
      "/home/alice/project",
      "/Users/bob/project",
      "/root/.ssh/id_ed25519",
      "C:\\\\Users\\\\alice\\\\project",
    ]) {
      const scan = scanFixtureBytes(Buffer.from(`{"type":"user","cwd":"${badPath}"}\n`, "utf8"));
      expect(scan.ok, badPath).toBe(false);
      expect(scan.findings.some((f) => f.kind === "home_path"), badPath).toBe(true);
    }

    for (const token of [
      "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789",
      "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "AKIAIOSFODNN7EXAMPLE",
      "Bearer eyJhbGciOiJIUzI1NiJ9.abcdef0123456789",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "-----BEGIN RSA PRIVATE KEY-----",
      "xoxb-1234567890-abcdefghij",
      "AIzaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe",
      "https://user:supersecret@example.com/repo",
    ]) {
      const scan = scanFixtureBytes(Buffer.from(JSON.stringify({ type: "user", text: token }) + "\n", "utf8"));
      expect(scan.ok, token).toBe(false);
      expect(scan.findings.some((f) => f.kind === "token_shaped_string"), token).toBe(true);
    }
  });
});
