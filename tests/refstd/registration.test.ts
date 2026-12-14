// RED-first tests for local registration, confinement, offline & sha256 verification (lot R8).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRefstdProfile } from "../../src/refstd/codes.js";
import {
  loadAndVerifyRegistration,
  writeInsideRegistration,
} from "../../src/refstd/registration.js";

const TMP_BASE = join(process.cwd(), ".tmp");
const createdDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (createdDirs.length > 0) {
    try { rmSync(createdDirs.pop()!, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

function makeWorkDir(prefix: string): string {
  mkdirSync(TMP_BASE, { recursive: true });
  const dir = mkdtempSync(join(TMP_BASE, prefix));
  createdDirs.push(dir);
  return dir;
}

const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

function createSynthRegistration(): { regDir: string; outsideDir: string; files: Record<string, string> } {
  const parent = makeWorkDir("refstd-reg-");
  const regDir = join(parent, "reg");
  const outsideDir = join(parent, "outside");
  mkdirSync(regDir, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
  const files: Record<string, string> = {
    "standards.csv": "id,label,kind,sector,version,source_access,license_status,evidence,source_ref,definition\nstd-synth,Synthetic Std,external,sector-x,1.0,public,open,read,doc:synth/std,\n",
    "layers.csv": "id,label,standard,kind,license_ref,version,source_access,license_status,evidence,source_ref,definition\nl-info,Information,std-synth,information,lic-synth,1.0,public,open,read,doc:synth/l,\n",
    "nodes.csv": "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition\nn-1,Party Core,InformationClass,l-info,std-synth,1.0,public,open,read,doc:synth/n1,Synthetic party\n",
    "relations.csv": "id,type,source,target,version,evidence,source_ref\nr-1,in_layer,n-1,l-info,1.0,read,doc:synth/r1\n",
    "mappings.csv": "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note\nm-1,o-1,n-1,std-synth,1.0,same,definition,\n",
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(regDir, name), content, "utf8");
  const yaml = [
    "standard: std-synth",
    "profile: reference-standard@1",
    "scope: private:tenant-synth",
    "entry_id: entry-synth-1",
    "files:",
    `  standards: { path: standards.csv, sha256: ${sha(files["standards.csv"]!)} }`,
    `  layers: { path: layers.csv, sha256: ${sha(files["layers.csv"]!)} }`,
    `  nodes: { path: nodes.csv, sha256: ${sha(files["nodes.csv"]!)} }`,
    `  relations: { path: relations.csv, sha256: ${sha(files["relations.csv"]!)} }`,
    `  mappings: { path: mappings.csv, sha256: ${sha(files["mappings.csv"]!)} }`,
  ].join("\n");
  writeFileSync(join(regDir, "registration.yaml"), yaml, "utf8");
  return { regDir, outsideDir, files };
}

describe("refstd/registration RED suite (R8)", () => {
  it("loads registration, verifies sha256s, and binds profile without changing profile_hash", () => {
    const { regDir } = createSynthRegistration();
    const unbound = loadRefstdProfile();
    expect(unbound.ok).toBe(true);
    if (!unbound.ok) return;

    const loaded = loadAndVerifyRegistration(regDir);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.manifest.scope).toBe("private:tenant-synth");
    expect(loaded.boundProfile.profile_hash).toBe(unbound.profile.profile_hash);
    expect(loaded.boundProfile.registries.standards?.bound_source_path).toBe(join(loaded.registrationDir, "standards.csv"));
    expect(loaded.boundProfile.registries.information_classes?.bound_source_path).toBe(join(loaded.registrationDir, "nodes.csv"));
  });

  it("refuses sha256 mismatch on any registered file (RED: sha mismatch refused)", () => {
    for (const file of ["standards.csv", "layers.csv", "nodes.csv", "relations.csv", "mappings.csv"]) {
      const { regDir, files } = createSynthRegistration();
      writeFileSync(join(regDir, file), `${files[file]} `, "utf8");
      const res = loadAndVerifyRegistration(regDir);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics.some((d) => d.code === "refstd-input-invalid" && /sha256/i.test(d.message))).toBe(true);
      }
    }
  });

  it("writes only under registrationDir and refuses traversal, outside paths, and symlink escapes (RED: writes only under registration)", () => {
    const { regDir, outsideDir } = createSynthRegistration();
    const okWrite = writeInsideRegistration(regDir, "out/receipt.json", '{"ok":true}');
    expect(okWrite.ok).toBe(true);
    expect(readFileSync(join(regDir, "out/receipt.json"), "utf8")).toBe('{"ok":true}');

    const outsideRel = writeInsideRegistration(regDir, "../outside/escape.json", "bad");
    expect(outsideRel.ok).toBe(false);
    expect(existsSync(join(outsideDir, "escape.json"))).toBe(false);

    const outsideAbs = writeInsideRegistration(regDir, join(outsideDir, "abs-escape.json"), "bad");
    expect(outsideAbs.ok).toBe(false);
    expect(existsSync(join(outsideDir, "abs-escape.json"))).toBe(false);

    symlinkSync(outsideDir, join(regDir, "link-out"));
    const symWrite = writeInsideRegistration(regDir, "link-out/sym-escape.json", "bad");
    expect(symWrite.ok).toBe(false);
    expect(existsSync(join(outsideDir, "sym-escape.json"))).toBe(false);

    writeFileSync(join(outsideDir, "secret.csv"), "x", "utf8");
    symlinkSync(join(outsideDir, "secret.csv"), join(regDir, "sym-nodes.csv"));
    const badYaml = readFileSync(join(regDir, "registration.yaml"), "utf8").replace("path: nodes.csv", "path: sym-nodes.csv");
    writeFileSync(join(regDir, "registration.yaml"), badYaml, "utf8");
    expect(loadAndVerifyRegistration(regDir).ok).toBe(false);
  });

  it("enforces offline-only inputs and makes zero network calls (RED: offline only)", () => {
    const fetchSpy = vi.fn(() => { throw new Error("network forbidden"); });
    vi.stubGlobal("fetch", fetchSpy);
    const { regDir } = createSynthRegistration();
    expect(loadAndVerifyRegistration(regDir).ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(loadAndVerifyRegistration("https://example.invalid/reg").ok).toBe(false);
    expect(loadAndVerifyRegistration(regDir, { profilePath: "https://example.invalid/profile.yaml" }).ok).toBe(false);
    expect(writeInsideRegistration(regDir, "https://example.invalid/out.json", "{}").ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns closed refstd-input-invalid diagnostics on malformed registration.yaml without throwing", () => {
    const { regDir } = createSynthRegistration();
    expect(loadAndVerifyRegistration(null as unknown as string).ok).toBe(false);
    writeFileSync(join(regDir, "registration.yaml"), "standard: std-synth\nextra_field: nope\n", "utf8");
    const foreign = loadAndVerifyRegistration(regDir);
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    writeFileSync(join(regDir, "registration.yaml"), "standard: std-synth\nprofile: reference-standard@1\nscope: public\nentry_id: e1\nfiles: {}\n", "utf8");
    expect(loadAndVerifyRegistration(regDir).ok).toBe(false);
  });
});
