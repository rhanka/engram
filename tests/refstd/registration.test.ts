// RED-first tests for local registration, confinement, offline & sha256 verification (lot R8).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRefstdProfile } from "../../src/refstd/codes.js";
import { loadAndVerifyRegistration, resolveInsideRegistration, writeInsideRegistration } from "../../src/refstd/registration.js";

const TMP_BASE = join(process.cwd(), ".tmp");
const createdDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  while (createdDirs.length > 0) { try { rmSync(createdDirs.pop()!, { recursive: true, force: true }); } catch { /* ignore */ } }
});
function makeWorkDir(prefix: string): string {
  mkdirSync(TMP_BASE, { recursive: true }); const dir = mkdtempSync(join(TMP_BASE, prefix)); createdDirs.push(dir); return dir;
}
const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

function createSynthRegistration(): { regDir: string; outsideDir: string; files: Record<string, string> } {
  const parent = makeWorkDir("refstd-reg-"); const regDir = join(parent, "reg"); const outsideDir = join(parent, "outside");
  mkdirSync(regDir, { recursive: true }); mkdirSync(outsideDir, { recursive: true });
  const files: Record<string, string> = {
    "standards.csv": "id,label,kind,sector,version,source_access,license_status,evidence,source_ref,definition\nstd-synth,Synthetic Std,external,sector-x,1.0,public,open,read,doc:synth/std,\n",
    "layers.csv": "id,label,standard,kind,license_ref,version,source_access,license_status,evidence,source_ref,definition\nl-info,Information,std-synth,information,lic-synth,1.0,public,open,read,doc:synth/l,\n",
    "nodes.csv": "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition\nn-1,Party Core,InformationClass,l-info,std-synth,1.0,public,open,read,doc:synth/n1,Synthetic party\n",
    "relations.csv": "id,type,source,target,version,evidence,source_ref\nr-1,in_layer,n-1,l-info,1.0,read,doc:synth/r1\n",
    "mappings.csv": "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note\nm-1,o-1,n-1,std-synth,1.0,same,definition,\n",
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(regDir, name), content, "utf8");
  const yaml = "standard: std-synth\nprofile: reference-standard@1\nscope: private:tenant-synth\nentry_id: entry-synth-1\nfiles:\n"
    + `  standards: { path: standards.csv, sha256: ${sha(files["standards.csv"]!)} }\n  layers: { path: layers.csv, sha256: ${sha(files["layers.csv"]!)} }\n`
    + `  nodes: { path: nodes.csv, sha256: ${sha(files["nodes.csv"]!)} }\n  relations: { path: relations.csv, sha256: ${sha(files["relations.csv"]!)} }\n  mappings: { path: mappings.csv, sha256: ${sha(files["mappings.csv"]!)} }`;
  writeFileSync(join(regDir, "registration.yaml"), yaml, "utf8");
  return { regDir, outsideDir, files };
}

describe("refstd/registration RED suite (R8)", () => {
  it("loads registration, verifies sha256s, and binds profile without changing profile_hash", () => {
    const { regDir } = createSynthRegistration();
    const unbound = loadRefstdProfile(); expect(unbound.ok).toBe(true); if (!unbound.ok) return;
    const loaded = loadAndVerifyRegistration(regDir); expect(loaded.ok).toBe(true); if (!loaded.ok) return;
    expect(loaded.manifest.scope).toBe("private:tenant-synth");
    expect(loaded.boundProfile.profile_hash).toBe(unbound.profile.profile_hash);
    expect(loaded.boundProfile.registries.standards?.bound_source_path).toBe(join(loaded.registrationDir, "standards.csv"));
    expect(loaded.boundProfile.registries.information_classes?.bound_source_path).toBe(join(loaded.registrationDir, "nodes.csv"));
  });

  it("refuses sha256 mismatch on any registered file (RED: sha mismatch refused)", () => {
    for (const file of ["standards.csv", "layers.csv", "nodes.csv", "relations.csv", "mappings.csv"]) {
      const { regDir, files } = createSynthRegistration();
      writeFileSync(join(regDir, file), `${files[file]} `, "utf8");
      const res = loadAndVerifyRegistration(regDir); expect(res.ok).toBe(false);
      if (!res.ok) expect(res.diagnostics.some((d) => d.code === "refstd-input-invalid" && /sha256/i.test(d.message))).toBe(true);
    }
  });

  it("writes only under registrationDir and refuses traversal, outside paths, and symlink escapes (RED: writes only under registration)", () => {
    const { regDir, outsideDir, files } = createSynthRegistration();
    const okWrite = writeInsideRegistration(regDir, "out/receipt.json", '{"ok":true}'); expect(okWrite.ok).toBe(true);
    expect(readFileSync(join(regDir, "out/receipt.json"), "utf8")).toBe('{"ok":true}');
    const outsideRel = writeInsideRegistration(regDir, "../outside/escape.json", "bad"); expect(outsideRel.ok).toBe(false);
    expect(existsSync(join(outsideDir, "escape.json"))).toBe(false);
    const outsideAbs = writeInsideRegistration(regDir, join(outsideDir, "abs-escape.json"), "bad"); expect(outsideAbs.ok).toBe(false);
    expect(existsSync(join(outsideDir, "abs-escape.json"))).toBe(false);
    symlinkSync(outsideDir, join(regDir, "link-out"));
    const symWrite = writeInsideRegistration(regDir, "link-out/sym-escape.json", "bad"); expect(symWrite.ok).toBe(false);
    if (!symWrite.ok) expect(symWrite.diagnostics.map((d) => d.message).join(" ")).toMatch(/escapes registration directory via link/);
    expect(existsSync(join(outsideDir, "sym-escape.json"))).toBe(false);
    writeFileSync(join(outsideDir, "secret.csv"), files["nodes.csv"]!, "utf8");
    symlinkSync(join(outsideDir, "secret.csv"), join(regDir, "sym-nodes.csv"));
    const badYaml = readFileSync(join(regDir, "registration.yaml"), "utf8").replace("path: nodes.csv", "path: sym-nodes.csv");
    writeFileSync(join(regDir, "registration.yaml"), badYaml, "utf8");
    const symRes = loadAndVerifyRegistration(regDir); expect(symRes.ok).toBe(false);
    if (!symRes.ok) {
      const msgs = symRes.diagnostics.map((d) => d.message).join(" ");
      expect(msgs).toMatch(/not a contained regular file/); expect(msgs).not.toMatch(/sha256 mismatch/);
    }
  });

  it("enforces offline-only inputs and makes zero network calls (RED: offline only)", () => {
    const fetchSpy = vi.fn(() => { throw new Error("network forbidden"); });
    vi.stubGlobal("fetch", fetchSpy); vi.stubGlobal("XMLHttpRequest", fetchSpy); vi.stubGlobal("WebSocket", fetchSpy);
    const { regDir } = createSynthRegistration();
    expect(loadAndVerifyRegistration(regDir).ok).toBe(true); expect(fetchSpy).not.toHaveBeenCalled();
    const urlCases: [[unknown, unknown][], RegExp][] = [
      [["https://example.invalid/reg", undefined], /Registration directory must be a local path/],
      [[regDir, { profilePath: "https://example.invalid/profile.yaml" }], /Profile path must be a local path/],
    ];
    for (const [[dir, opts], re] of urlCases) {
      const bad = loadAndVerifyRegistration(dir as string, opts as { profilePath?: string }); expect(bad.ok).toBe(false);
      if (!bad.ok) { expect(bad.diagnostics[0]!.code).toBe("refstd-input-invalid"); expect(bad.diagnostics.map((d) => d.message).join(" ")).toMatch(re); }
    }
    const badWrite = writeInsideRegistration(regDir, "https://example.invalid/out.json", "{}");
    expect(badWrite.ok).toBe(false);
    if (!badWrite.ok) expect(badWrite.diagnostics.map((d) => d.message).join(" ")).toMatch(/local non-network path/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("snapshots hostile registration options once and rejects symbol or extra fields (RED: hostile opts)", () => {
    const { regDir } = createSynthRegistration();
    const sym: Record<string, unknown> = {}; sym[Symbol("extra")] = 1;
    expect(loadAndVerifyRegistration(regDir, sym as never).ok).toBe(false);
    expect(loadAndVerifyRegistration(regDir, { profilePath: undefined, bogus: 1 } as never).ok).toBe(false);
    let reads = 0; const hostile: Record<string, unknown> = {};
    Object.defineProperty(hostile, "profilePath", { enumerable: true, get() { reads++; return reads === 1 ? undefined : "https://example.invalid/profile.yaml"; } });
    const snapRes = loadAndVerifyRegistration(regDir, hostile as never); expect(snapRes.ok).toBe(true); expect(reads).toBe(1);
    const symResolve: Record<string, unknown> = {}; symResolve[Symbol("extra")] = 1;
    expect(resolveInsideRegistration(regDir, "nodes.csv", symResolve as never).ok).toBe(false);
    const first = loadAndVerifyRegistration(regDir); expect(first.ok).toBe(true); if (!first.ok) return;
    (first.manifest as unknown as Record<string, unknown>)["entry_id"] = "tampered";
    const second = loadAndVerifyRegistration(regDir); expect(second.ok).toBe(true);
    if (second.ok) expect(second.manifest.entry_id).toBe("entry-synth-1");
  });

  it("returns closed refstd-input-invalid diagnostics on malformed registration.yaml without throwing", () => {
    const { regDir } = createSynthRegistration();
    expect(loadAndVerifyRegistration(null as unknown as string).ok).toBe(false);
    writeFileSync(join(regDir, "registration.yaml"), "standard: std-synth\nextra_field: nope\n", "utf8");
    const foreign = loadAndVerifyRegistration(regDir); expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
    writeFileSync(join(regDir, "registration.yaml"), "standard: std-synth\nprofile: reference-standard@1\nscope: public\nentry_id: e1\nfiles: {}\n", "utf8");
    expect(loadAndVerifyRegistration(regDir).ok).toBe(false);
  });
});
