// RED-first tests for reference-standard@1 local CLI (lot R8).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRegistration, runRefstdCli } from "../../src/refstd/cli.js";
const netHook = vi.hoisted(() => { const f = (() => { (f as unknown as { calls: number }).calls++; throw new Error("network forbidden"); }) as unknown as { calls: number }; f.calls = 0; return f; });
vi.mock("node:http", () => { const m = { request: netHook, get: netHook, createServer: netHook }; return { ...m, default: m }; });
vi.mock("node:https", () => { const m = { request: netHook, get: netHook, createServer: netHook }; return { ...m, default: m }; });
vi.mock("node:net", () => { const m = { connect: netHook, createConnection: netHook }; return { ...m, default: m }; });
vi.mock("node:tls", () => { const m = { connect: netHook }; return { ...m, default: m }; });
vi.mock("node:dns", () => { const m = { lookup: netHook }; return { ...m, default: m }; });
const TMP_BASE = join(process.cwd(), ".tmp");
const createdDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  while (createdDirs.length > 0) { try { rmSync(createdDirs.pop()!, { recursive: true, force: true }); } catch { /* ignore */ } }
});
const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");
function reachableLocalFiles(start: string): string[] {
  const seen = new Set<string>(); const queue = [start];
  while (queue.length > 0) { const f = queue.pop()!; if (seen.has(f)) continue; seen.add(f); let src = ""; try { src = readFileSync(join(process.cwd(), f), "utf8"); } catch { continue; } for (const m of src.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g)) { const sp = m[1]!; if (!sp.startsWith(".")) continue; const t = join(dirname(f), sp).replace(/\.js$/, ".ts"); if (!seen.has(t)) queue.push(t); } }
  return [...seen];
}
function makeFixture(): { regDir: string; outsideDir: string; nodesCsv: string } {
  mkdirSync(TMP_BASE, { recursive: true });
  const parent = mkdtempSync(join(TMP_BASE, "refstd-cli-")); createdDirs.push(parent);
  const regDir = join(parent, "reg"); const outsideDir = join(parent, "outside");
  mkdirSync(regDir, { recursive: true }); mkdirSync(outsideDir, { recursive: true });
  const standardsCsv = "id,label,kind,sector,version,source_access,license_status,evidence,source_ref,definition\nstd-synth,Synthetic Std,external,sector-x,1.0,public,open,read,doc:synth/std,\n";
  const layersCsv = "id,label,standard,kind,license_ref,version,source_access,license_status,evidence,source_ref,definition\nl-info,Information,std-synth,information,lic-synth,1.0,public,open,read,doc:synth/l,\n";
  const nodesCsv = "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition\nn-1,Party Core,InformationClass,l-info,std-synth,1.0,public,open,read,doc:synth/n1,Synthetic party definition\n";
  const relationsCsv = "id,type,source,target,version,evidence,source_ref\nr-1,in_layer,n-1,l-info,1.0,read,doc:synth/r1\n";
  const mappingsCsv = "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note\nm-1,o-1,n-1,std-synth,1.0,same,definition,\n";
  const orgJson = JSON.stringify({ profileId: "org-synth", profileVersion: "1.0", nodes: [{ id: "o-1", label: "Org Party", node_type: "InformationClass", definition: "Synthetic party definition" }], edges: [] });
  for (const [k, v] of [["standards.csv", standardsCsv], ["layers.csv", layersCsv], ["nodes.csv", nodesCsv], ["relations.csv", relationsCsv], ["mappings.csv", mappingsCsv], ["organisation.json", orgJson]] as const) writeFileSync(join(regDir, k), v, "utf8");
  const yaml = "standard: std-synth\nprofile: reference-standard@1\nscope: private:tenant-synth\nentry_id: entry-synth-1\nfiles:\n"
    + `  standards: { path: standards.csv, sha256: ${sha(standardsCsv)} }\n  layers: { path: layers.csv, sha256: ${sha(layersCsv)} }\n`
    + `  nodes: { path: nodes.csv, sha256: ${sha(nodesCsv)} }\n  relations: { path: relations.csv, sha256: ${sha(relationsCsv)} }\n  mappings: { path: mappings.csv, sha256: ${sha(mappingsCsv)} }`;
  writeFileSync(join(regDir, "registration.yaml"), yaml, "utf8");
  return { regDir, outsideDir, nodesCsv };
}
describe("refstd/cli RED suite (R8)", () => {
  it("runs offline with zero network calls and refuses URL arguments (RED: offline only)", () => {
    const netSpy = vi.fn(() => { throw new Error("network forbidden"); });
    vi.stubGlobal("fetch", netSpy); vi.stubGlobal("XMLHttpRequest", netSpy); vi.stubGlobal("WebSocket", netSpy);
    const { regDir } = makeFixture();
    const checkRes = runRefstdCli(["check", "--dir", regDir]); expect(checkRes.ok).toBe(true); expect(checkRes.exitCode).toBe(0);
    const gapRes = runRefstdCli(["gap", "--dir", regDir]); expect(gapRes.ok).toBe(true); expect(gapRes.exitCode).toBe(0);
    expect(netHook.calls).toBe(0); expect(netSpy).not.toHaveBeenCalled();
    const urlCases: [string[], RegExp][] = [
      [["check", "--dir", "https://example.invalid/reg"], /Registration directory must be a local path/],
      [["check", "--dir", regDir, "--out", "https://example.invalid/receipt.json"], /local non-network path/],
      [["gap", "--dir", regDir, "--org", "http://example.invalid/org.json"], /local non-network path/],
      [["bind", "--dir", regDir, "--profile", "https://example.invalid/profile.yaml"], /Profile path must be a local path/],
    ];
    expect(urlCases[0]![0][2]).toMatch(/^https:\/\//);
    for (const [args, re] of urlCases) {
      const bad = runRefstdCli(args); expect(bad.ok).toBe(false); expect(bad.exitCode).toBe(1);
      if (!bad.ok) { expect(bad.diagnostics[0]!.code).toBe("refstd-input-invalid"); expect(bad.diagnostics.map((d) => d.message).join(" ")).toMatch(re); }
    }
    const seen = reachableLocalFiles("src/refstd/cli.ts"); expect(seen.length).toBeGreaterThan(5);
    for (const k of ["src/refstd/cli-ops.ts", "src/refstd/registration.ts", "src/refstd/gap.ts", "src/refstd/check.ts", "src/refstd/codes.ts"]) expect(seen).toContain(k);
    for (const rel of seen) {
      let src = ""; try { src = readFileSync(join(process.cwd(), rel), "utf8"); } catch { continue; }
      expect(src).not.toMatch(/node:(?:http|https|net|tls|dns|dgram|http2)|from\s+["'](?:http|https|net|tls|dns|dgram|http2)["']|fetch\s*\(|XMLHttpRequest|WebSocket/);
    }
    expect(netHook.calls).toBe(0); expect(netSpy).not.toHaveBeenCalled();
  });
  it("rejects a flag token as a flag value and writes nothing (RED: missing value before dispatch)", () => { const { regDir } = makeFixture();
    for (const args of [
      ["check", "--dir", regDir, "--out", "--no-write"], ["gap", "--dir", regDir, "--out", "--no-write"],
      ["check", "--dir", regDir, "--out", "--bogus"], ["check", "--out", "--no-write", "--dir", regDir],
      ["check", "--dir", "--no-write"], ["gap", "--dir", regDir, "--org", "--receipt", "receipt.json"],
    ]) {
      const res = runRefstdCli(args); expect(res.ok).toBe(false); expect(res.exitCode).toBe(1);
      if (!res.ok) expect(res.diagnostics.map((d) => d.message).join(" ")).toMatch(/requires a value/);
    }
    expect(existsSync(join(regDir, "--no-write"))).toBe(false); expect(existsSync(join(regDir, "receipt.json"))).toBe(false); expect(existsSync(join(regDir, "gap-report.json"))).toBe(false);
  });
  it("rejects duplicate flags and command-inapplicable options without writing (RED: closed option sets)", () => { const { regDir } = makeFixture();
    for (const args of [
      ["check", "--dir", regDir, "--dir", regDir], ["check", "--dir", regDir, "--out", "a.json", "--out", "b.json"],
      ["check", "--dir", regDir, "--no-write", "--no-write"], ["check", regDir, "--dir", regDir],
      ["bind", "--dir", regDir, "--out", "x.json"], ["bind", "--dir", regDir, "--no-write"],
      ["check", "--dir", regDir, "--org", "organisation.json"], ["check", "--dir", regDir, "--receipt", "receipt.json"],
      ["check", "--dir", regDir, "--reviewed-absent", "n-1"], ["gap", "--dir", regDir, "--slice", "n-1"],
      ["bind", "--dir", regDir, "--slice", "n-1"], ["gap", "--dir", regDir, "--out", "g.json", "--out", "h.json"],
    ]) {
      const res = runRefstdCli(args); expect(res.ok).toBe(false); expect(res.exitCode).toBe(1);
      if (!res.ok) expect(res.diagnostics.map((d) => d.message).join(" ")).toMatch(/duplicate|not valid/i);
    }
    for (const f of ["receipt.json", "gap-report.json", "a.json", "b.json", "g.json", "h.json", "x.json"]) expect(existsSync(join(regDir, f))).toBe(false);
  });
  it("snapshots hostile argv once and rejects symbol or non-enumerable extras (RED: hostile argv)", () => { const { regDir } = makeFixture();
    const reads = [0, 0, 0]; const hostile: string[] = ["bind", "--dir", regDir];
    for (const idx of [0, 1, 2]) { const v = hostile[idx]!; Object.defineProperty(hostile, idx, { enumerable: true, configurable: true, get() { reads[idx]++; return v; } }); }
    const snapRes = runRefstdCli(hostile); expect(snapRes.ok).toBe(true); expect(reads).toEqual([1, 1, 1]);
    const symArgv: string[] = ["bind", "--dir", regDir]; (symArgv as unknown as Record<symbol, unknown>)[Symbol("extra")] = 1; expect(runRefstdCli(symArgv).ok).toBe(false);
    const nonEnum: string[] = ["bind", "--dir", regDir]; Object.defineProperty(nonEnum, "extra", { value: 1, enumerable: false }); expect(runRefstdCli(nonEnum).ok).toBe(false);
  });
  it("rejects hostile option objects and returns copies (RED: hostile opts)", () => { const { regDir } = makeFixture();
    const sym: Record<string, unknown> = { registrationDir: regDir, write: false }; sym[Symbol("extra")] = 1; expect(checkRegistration(sym as never).ok).toBe(false);
    const nonEnum: Record<string, unknown> = { registrationDir: regDir, write: false }; Object.defineProperty(nonEnum, "extra", { value: 1, enumerable: false }); expect(checkRegistration(nonEnum as never).ok).toBe(false);
    expect(checkRegistration({ registrationDir: regDir, write: false, bogus: 1 } as never).ok).toBe(false);
    const first = checkRegistration({ registrationDir: regDir, write: false }); expect(first.ok).toBe(true); if (!first.ok) return;
    (first.receipt as unknown as Record<string, unknown>)["referenceDigest"] = "tampered";
    const second = checkRegistration({ registrationDir: regDir, write: false }); expect(second.ok).toBe(true);
    if (second.ok) expect((second.receipt as unknown as Record<string, unknown>)["referenceDigest"]).not.toBe("tampered");
  });
  it("writes receipts and gap reports only under the registration directory (RED: writes only under registration)", () => { const { regDir, outsideDir } = makeFixture();
    const checkOk = runRefstdCli(["check", "--dir", regDir]); expect(checkOk.ok).toBe(true); expect(existsSync(join(regDir, "receipt.json"))).toBe(true);
    const gapOk = runRefstdCli(["gap", "--dir", regDir]); expect(gapOk.ok).toBe(true); expect(existsSync(join(regDir, "gap-report.json"))).toBe(true);
    expect(readFileSync(join(regDir, "gap-report.json"), "utf8")).toContain("engram.refstd-gap/1");
    expect(readFileSync(join(regDir, "gap-report.json"), "utf8")).not.toContain("Synthetic party definition");
    for (const badOut of ["../outside/escape.json", join(outsideDir, "abs.json")]) {
      const cBad = runRefstdCli(["check", "--dir", regDir, "--out", badOut]); expect(cBad.ok).toBe(false); expect(cBad.exitCode).toBe(1);
      const gBad = runRefstdCli(["gap", "--dir", regDir, "--out", badOut]); expect(gBad.ok).toBe(false); expect(gBad.exitCode).toBe(1);
    }
    expect(existsSync(join(outsideDir, "escape.json"))).toBe(false); expect(existsSync(join(outsideDir, "abs.json"))).toBe(false);
  });
  it("refuses sha mismatch on check and gap without writing outputs (RED: sha mismatch refused)", () => { const { regDir, nodesCsv } = makeFixture();
    writeFileSync(join(regDir, "nodes.csv"), nodesCsv.replace("Party Core", "Party Tampered"), "utf8");
    const checkRes = runRefstdCli(["check", "--dir", regDir]); expect(checkRes.ok).toBe(false); expect(checkRes.exitCode).toBe(1); expect(existsSync(join(regDir, "receipt.json"))).toBe(false);
    if (!checkRes.ok) expect(checkRes.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
    const gapRes = runRefstdCli(["gap", "--dir", regDir]); expect(gapRes.ok).toBe(false); expect(gapRes.exitCode).toBe(1); expect(existsSync(join(regDir, "gap-report.json"))).toBe(false);
  });
  it("refuses tampered receipts in gap and returns closed errors for bad CLI usage", () => { const { regDir } = makeFixture();
    writeFileSync(join(regDir, "bad-receipt.json"), JSON.stringify({ referenceDigest: "0".repeat(64) }), "utf8");
    const tampered = runRefstdCli(["gap", "--dir", regDir, "--receipt", "bad-receipt.json"]); expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(tampered.diagnostics.some((d) => d.code === "refstd-gap-reference-unchecked")).toBe(true);
    for (const badArgv of [[], ["unknown", "--dir", regDir], ["check"], ["check", "--dir", regDir, "--bogus"], null as unknown as string[]]) {
      const res = runRefstdCli(badArgv); expect(res.ok).toBe(false); expect(res.exitCode).toBe(1);
    }
  });
});
