import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as native from "../../src/ontology-profile.js";
import * as bundles from "../../src/profile-bundle.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { resolveTogafRelease } from "../../src/togaf/release.js";
const nativeDigest = "49ea75d16807dfbea6fa305f674de80df7c5f560253286e5fa5adebdb9e83131";
const manifestDigest = "d59f8cdac7ea1c1e182c64bfa62f0a991c5ac3956cb6e820b0d916b4ac71a40c";
const bundleDigest = "a5c646fcc20f3ef93211c858df65107824382cd52ab92694c7d4d6f8e356d010";
const nativeBundleDigest = "2e437a5b2e4f566859d0789e78fcd3ede9192315b95804cd70dbe91127f38c5f";
const pins = { nativeDigest, manifestDigest, bundleDigest }, bad = "0".repeat(64);
const claim = { namespace: "engram", ref: "togaf@0.1.0", digest: nativeDigest };
const source = "profiles/togaf/0.1.0/", sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const files = ["profile.yaml", "semantics.json", "archimate.json", "discovery.json", "README.md"];
const read = (path: string) => readFileSync(source + path, "utf8");
const profile = native.parseOntologyProfile(read(files[0]!));
let root: string, dir: string;
beforeEach(() => {
  mkdirSync(".tmp", { recursive: true });
  root = mkdtempSync(".tmp/pack-"); dir = root + "/togaf/0.1.0/";
  cpSync(source, dir, { recursive: true });
});
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true }); });
const trust = (model = pins) => ({ profilesRoot: root, indexDigest: model.manifestDigest,
  registryDigest: model.manifestDigest, model, snapshot: { ...model } });
function repin(edit: (m: any) => void, encode: (m: unknown) => string = JSON.stringify) {
  const m = JSON.parse(read("manifest.json")); edit(m);
  const text = encode(m); writeFileSync(dir + "manifest.json", text);
  return trust({ ...pins, manifestDigest: sha(text), bundleDigest: m.bundleDigest });
}
const releaseHash = (m: any, policy: string) => sha(JSON.stringify(["engram.togaf/0.1.0", m.nativeBundleDigest,
  ...m.files.map((f: { sha256: string }) => f.sha256), policy]));
function replace(i: number, text: string | Buffer, policy = "prefer-same-level", stale = false) {
  writeFileSync(dir + files[i], text);
  return repin(m => {
    m.files[i].sha256 = sha(text);
    if (!stale) m.bundleDigest = releaseHash(m, policy);
  });
}
function refused(args: Parameters<typeof resolveTogafRelease>, nativeCode?: string) {
  try { resolveTogafRelease(...args); } catch (error) {
    expect(error).toBeInstanceOf(LinkedRefusal);
    expect(error).toMatchObject({ code: "invalid_input", ...(nativeCode ? { nativeCode } : { diagnostics: [
      { severity: "error", code: "togaf-pack-invalid", path: "pack", subjectRef: "pack[0]" },
    ] }) });
    return;
  }
  expect.fail("accepted invalid release or claim");
}
const invalid = (input = trust()) => refused([input, claim]);
it("resolves the delivered immutable pin without a base", () => {
  const result = resolveTogafRelease(trust(), claim);
  expect(result.entry.pin).toStrictEqual(claim);
  expect(result.entry.baseRef).toBeUndefined();
  expect(result).toMatchObject({ pins, nativeBundleDigest, profile: { profile_hash: nativeDigest },
    semantics: { policy: { guidancePolicy: "prefer-same-level" } }, discovery: { schema: "studio.discovery-profile/1" } });
  expect(Object.isFrozen(result.semantics.policy)).toBe(true);
});
it.each([null, {}])("refuses non-iterable registrations %j", registrations => {
  refused([trust(), claim, registrations as never], "invalid-profile");
});
it("refuses a symlink to the genuine manifest and a directory in its place", () => {
  const path = dir + "manifest.json";
  rmSync(path);
  symlinkSync(process.cwd() + "/" + source + "manifest.json", path);
  invalid();
  rmSync(path);
  mkdirSync(path);
  invalid();
});
it("keeps native claim and registration refusals", () => {
  for (const version of ["0.01.0", "0.1.0-beta", "^0.1.0", "1.0.0", "0.1.9007199254740992", "latest"])
    refused([trust(), { ...claim, ref: "togaf@" + version }], "invalid-ref");
  refused([trust(), { ...claim, namespace: undefined }], "invalid-ref");
  refused([trust(), { ...claim, ref: "togaf@0.1.1" }], "unknown-ref");
  refused([trust(), { ...claim, namespace: "other" }], "namespace-mismatch");
  for (const digest of [undefined, bad]) refused([trust(), { ...claim, digest }], "digest-mismatch");
  refused([trust(), claim, [{ pin: claim, profile }]], "ambiguous-ref");
  const pin = { ...claim, namespace: "other" };
  refused([trust(), { ref: claim.ref }, [{ pin, profile }]], "ambiguous-ref");
  refused([trust(), { get ref(): string { throw Error("unreadable"); } }], "invalid-ref");
  refused([trust(), { ref: Symbol() as never }], "invalid-ref");
  refused([trust(), pin, [{ pin, profile }]], "namespace-mismatch");
  refused([trust(), claim, [{ pin, profile: {} }]], "invalid-profile");
  refused([trust(), claim, [{ pin, profile, baseRef: pin }]], "base-cycle");
  const other = { ...profile, id: "other" };
  const foreign = { ...claim, ref: "other@0.1.0", digest: native.normalizeOntologyProfile(other).profile_hash };
  refused([trust(), foreign, [{ pin: foreign, profile: other }]], "unknown-ref");
});
it("checks both authorities and every model and snapshot pin before lookup", () => {
  for (const key of ["indexDigest", "registryDigest"]) invalid({ ...trust(), [key]: bad });
  for (const key of ["model", "snapshot"]) for (const field of Object.keys(pins))
    refused([{ ...trust(), [key]: { ...pins, [field]: bad } }, { ...claim, digest: bad }]);
});
it.each(files)("rejects altered bytes of %s", path => {
  writeFileSync(dir + path, read(path) + " "); invalid();
});
it("rejects extra files, missing assets, duplicate keys and duplicate members", () => {
  invalid(repin(m => m.files.push(m.files[0])));
  invalid(repin(m => m.files[0].sha256 = bad));
  invalid(repin(() => {}, m => '{"profile":"other",' + JSON.stringify(m).slice(1)));
  writeFileSync(dir + "manifest.json", read("manifest.json"));
  writeFileSync(dir + "extra", "");
  invalid();
  rmSync(dir + "extra"); rmSync(dir + "README.md"); invalid();
  symlinkSync(process.cwd() + "/" + source + "README.md", dir + "README.md"); invalid();
});
it("checks the exact release, format and native and release digests even after repinning", () => {
  for (const key of ["directory", "profile", "versionScheme", "bundleFormat", "bundleDigest"])
    invalid(repin(m => m[key] = bad));
  invalid(repin(m => m.nativePin.contentDigest = bad));
  invalid(repin(m => { m.nativeBundleDigest = bad; m.bundleDigest = releaseHash(m, "prefer-same-level"); }));
});
it.each([1, 2, 3])("rejects repinned companion %i drift", i => {
  const text = read(files[i]!);
  for (const field of ["profilePin", "schema", ...[[], ["ranks", "domains", "comparison"],
    ["native", "notation", "pairs"], ["info", "slice"]][i]!])
    invalid(replace(i, JSON.stringify({ ...JSON.parse(text), [field]: {} })));
});
it("pins raw policy and effective guidance, including omission and strict opt-in", () => {
  const policy = (value: unknown) => JSON.stringify({ ...JSON.parse(read("semantics.json")), policy: value });
  const strict = "same-level-only", text = policy({ guidancePolicy: strict });
  invalid(replace(1, text, strict, true)); invalid(replace(1, text));
  for (const p of [undefined, { guidancePolicy: "other" }, { allowCrossLevelGuidance: true }]) invalid(replace(1, policy(p)));
  for (const [raw, guidancePolicy] of [[text, strict], [policy({}), "prefer-same-level"]] as const)
    expect(resolveTogafRelease(replace(1, raw, guidancePolicy), claim)).toMatchObject({
      nativeBundleDigest, semantics: { policy: { guidancePolicy } } });
});
it("stops before normalization on invalid native input and refuses drift on rebuild", () => {
  const yaml = read("profile.yaml"), normalize = vi.spyOn(native, "normalizeOntologyProfile");
  invalid(replace(0, yaml.replace("0.1.0", "0.1.1")));
  invalid(replace(0, Buffer.concat([Buffer.from(yaml + "\n#"), Buffer.from([255])])));
  invalid(replace(0, yaml + "\nviews: []\n"));
  invalid(replace(0, yaml.replace("default_language: en", "")));
  invalid(replace(0, yaml.replace("id: togaf", "id: changed")));
  const build = vi.spyOn(bundles, "bundleProfileCanonical"), verify = vi.spyOn(bundles, "verifyProfileBundle");
  expect(normalize).toHaveBeenCalledTimes(0);
  invalid(replace(0, yaml.replace("min_refs: 1", "min_refs: 2")));
  expect(build).toHaveBeenCalledTimes(0);
  const good = build(profile); if (!good.ok) throw Error("fixture");
  build.mockReturnValueOnce({ ...good, bundle: { ...good.bundle, profilePin: { ...good.bundle.profilePin, id: "other" } } });
  invalid(replace(0, yaml));
  expect(verify).toHaveBeenCalledTimes(0);
  verify.mockReturnValueOnce({ ok: false, code: "digest-mismatch" });
  invalid(replace(0, yaml));
});
