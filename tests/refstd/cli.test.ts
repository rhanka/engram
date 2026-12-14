// RED-first tests for reference-standard@1 local CLI (lot R8).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runRefstdCli } from "../../src/refstd/cli.js";

const TMP_BASE = join(process.cwd(), ".tmp");
const createdDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (createdDirs.length > 0) {
    try { rmSync(createdDirs.pop()!, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

function makeFixture(): { regDir: string; outsideDir: string; nodesCsv: string } {
  mkdirSync(TMP_BASE, { recursive: true });
  const parent = mkdtempSync(join(TMP_BASE, "refstd-cli-"));
  createdDirs.push(parent);
  const regDir = join(parent, "reg");
  const outsideDir = join(parent, "outside");
  mkdirSync(regDir, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
  const standardsCsv = "id,label,kind,sector,version,source_access,license_status,evidence,source_ref,definition\nstd-synth,Synthetic Std,external,sector-x,1.0,public,open,read,doc:synth/std,\n";
  const layersCsv = "id,label,standard,kind,license_ref,version,source_access,license_status,evidence,source_ref,definition\nl-info,Information,std-synth,information,lic-synth,1.0,public,open,read,doc:synth/l,\n";
  const nodesCsv = "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition\nn-1,Party Core,InformationClass,l-info,std-synth,1.0,public,open,read,doc:synth/n1,Synthetic party definition\n";
  const relationsCsv = "id,type,source,target,version,evidence,source_ref\nr-1,in_layer,n-1,l-info,1.0,read,doc:synth/r1\n";
  const mappingsCsv = "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note\nm-1,o-1,n-1,std-synth,1.0,same,definition,\n";
  const orgJson = JSON.stringify({ profileId: "org-synth", profileVersion: "1.0", nodes: [{ id: "o-1", label: "Org Party", node_type: "InformationClass", definition: "Synthetic party definition" }], edges: [] });
  for (const [k, v] of [["standards.csv", standardsCsv], ["layers.csv", layersCsv], ["nodes.csv", nodesCsv], ["relations.csv", relationsCsv], ["mappings.csv", mappingsCsv], ["organisation.json", orgJson]] as const) {
    writeFileSync(join(regDir, k), v, "utf8");
  }
  const yaml = [
    "standard: std-synth",
    "profile: reference-standard@1",
    "scope: private:tenant-synth",
    "entry_id: entry-synth-1",
    "files:",
    `  standards: { path: standards.csv, sha256: ${sha(standardsCsv)} }`,
    `  layers: { path: layers.csv, sha256: ${sha(layersCsv)} }`,
    `  nodes: { path: nodes.csv, sha256: ${sha(nodesCsv)} }`,
    `  relations: { path: relations.csv, sha256: ${sha(relationsCsv)} }`,
    `  mappings: { path: mappings.csv, sha256: ${sha(mappingsCsv)} }`,
  ].join("\n");
  writeFileSync(join(regDir, "registration.yaml"), yaml, "utf8");
  return { regDir, outsideDir, nodesCsv };
}

describe("refstd/cli RED suite (R8)", () => {
  it("runs offline with zero network calls and refuses URL arguments (RED: offline only)", () => {
    const fetchSpy = vi.fn(() => { throw new Error("network forbidden"); });
    vi.stubGlobal("fetch", fetchSpy);
    const { regDir } = makeFixture();

    const checkRes = runRefstdCli(["check", "--dir", regDir]);
    expect(checkRes.ok).toBe(true);
    expect(checkRes.exitCode).toBe(0);

    const gapRes = runRefstdCli(["gap", "--dir", regDir]);
    expect(gapRes.ok).toBe(true);
    expect(gapRes.exitCode).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    for (const urlArgs of [
      ["check", "--dir", "https://example.invalid/reg"],
      ["check", "--dir", regDir, "--out", "https://example.invalid/receipt.json"],
      ["gap", "--dir", regDir, "--org", "http://example.invalid/org.json"],
    ]) {
      const bad = runRefstdCli(urlArgs);
      expect(bad.ok).toBe(false);
      expect(bad.exitCode).toBe(1);
    }
    for (const rel of ["src/refstd/cli.ts", "src/refstd/cli-ops.ts", "src/refstd/cli-types.ts", "src/refstd/registration.ts", "src/refstd/registration-paths.ts"]) {
      const src = readFileSync(join(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/node:(?:http|https|net|tls|dns|dgram|http2)|fetch\s*\(|XMLHttpRequest|WebSocket/);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("writes receipts and gap reports only under the registration directory (RED: writes only under registration)", () => {
    const { regDir, outsideDir } = makeFixture();
    const checkOk = runRefstdCli(["check", "--dir", regDir]);
    expect(checkOk.ok).toBe(true);
    expect(existsSync(join(regDir, "receipt.json"))).toBe(true);

    const gapOk = runRefstdCli(["gap", "--dir", regDir]);
    expect(gapOk.ok).toBe(true);
    expect(existsSync(join(regDir, "gap-report.json"))).toBe(true);
    const reportBytes = readFileSync(join(regDir, "gap-report.json"), "utf8");
    expect(reportBytes).toContain("engram.refstd-gap/1");
    expect(reportBytes).not.toContain("Synthetic party definition");

    for (const badOut of ["../outside/escape.json", join(outsideDir, "abs.json")]) {
      const cBad = runRefstdCli(["check", "--dir", regDir, "--out", badOut]);
      expect(cBad.ok).toBe(false);
      expect(cBad.exitCode).toBe(1);
      const gBad = runRefstdCli(["gap", "--dir", regDir, "--out", badOut]);
      expect(gBad.ok).toBe(false);
      expect(gBad.exitCode).toBe(1);
    }
    expect(existsSync(join(outsideDir, "escape.json"))).toBe(false);
    expect(existsSync(join(outsideDir, "abs.json"))).toBe(false);
  });

  it("refuses sha mismatch on check and gap without writing outputs (RED: sha mismatch refused)", () => {
    const { regDir, nodesCsv } = makeFixture();
    writeFileSync(join(regDir, "nodes.csv"), nodesCsv.replace("Party Core", "Party Tampered"), "utf8");

    const checkRes = runRefstdCli(["check", "--dir", regDir]);
    expect(checkRes.ok).toBe(false);
    expect(checkRes.exitCode).toBe(1);
    expect(existsSync(join(regDir, "receipt.json"))).toBe(false);
    if (!checkRes.ok) expect(checkRes.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const gapRes = runRefstdCli(["gap", "--dir", regDir]);
    expect(gapRes.ok).toBe(false);
    expect(gapRes.exitCode).toBe(1);
    expect(existsSync(join(regDir, "gap-report.json"))).toBe(false);
  });

  it("refuses tampered receipts in gap and returns closed errors for bad CLI usage", () => {
    const { regDir } = makeFixture();
    writeFileSync(join(regDir, "bad-receipt.json"), JSON.stringify({ referenceDigest: "0".repeat(64) }), "utf8");
    const tampered = runRefstdCli(["gap", "--dir", regDir, "--receipt", "bad-receipt.json"]);
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(tampered.diagnostics.some((d) => d.code === "refstd-gap-reference-unchecked")).toBe(true);

    for (const badArgv of [[], ["unknown", "--dir", regDir], ["check"], ["check", "--dir", regDir, "--bogus"], null as unknown as string[]]) {
      const res = runRefstdCli(badArgv);
      expect(res.ok).toBe(false);
      expect(res.exitCode).toBe(1);
    }
  });
});
