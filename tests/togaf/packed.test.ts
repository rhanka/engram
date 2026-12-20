import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, expect, it } from "vitest";
import { checkProfilePayloadCoherence } from "../../src/ontology-guardian/admission.js";
import { pinsDigestOf, resultDigestOf, stableForHash } from "../../src/ontology-guardian/digests.js";
import { TogafRefusal } from "../../src/togaf/diagnostics.js";

const pins = {
  nativeDigest: "49ea75d16807dfbea6fa305f674de80df7c5f560253286e5fa5adebdb9e83131",
  manifestDigest: "d59f8cdac7ea1c1e182c64bfa62f0a991c5ac3956cb6e820b0d916b4ac71a40c",
  bundleDigest: "a5c646fcc20f3ef93211c858df65107824382cd52ab92694c7d4d6f8e356d010",
};
const claim = { namespace: "engram", ref: "togaf@0.1.0", digest: pins.nativeDigest };
const profilePin = { id: "togaf", version: "0.1.0", contentDigest: pins.nativeDigest };
const dir = "profiles/togaf/0.1.0/", path = dir + "manifest.json", registry = "registry/entries.v1.json";
const trust = { model: pins, snapshot: { ...pins } }, bad = "0".repeat(64);
const draft = { admitted: false, code: "missing-receipt",
  reason: "required receipt family-corpus from @sentropic/engram@0.35.0 missing: no candidate" };
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const packIssue = { diagnostics: [{ code: "togaf-pack-invalid", severity: "error", path: "pack", subjectRef: "pack[0]" }] };
function refused(call: () => unknown, type: typeof TogafRefusal | typeof import("../../src/togaf/release.js").TogafIndexRefusal, details: object) {
  try { call(); } catch (error) {
    expect(error).toBeInstanceOf(type);
    expect(error).toMatchObject({ code: "invalid_input", ...details });
    return;
  }
  expect.fail("accepted an invalid registration or claim");
}
mkdirSync(".tmp", { recursive: true });
const tmp = mkdtempSync(resolve(".tmp/togaf-")), root = join(tmp, "package");
const read = (name: string) => readFileSync(join(root, name), "utf8");
const entry = (data: any) => data.entries.find((e: any) => e.id === "sentropic.engram.togaf");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

it("rejects registry drift, shadowing and contradictory artifact bindings before admission", async () => {
  const { loadTogafRegistry, resolveTogafRelease } = await import("../../src/togaf/registry.js");
  expect(resolveTogafRelease(trust, claim)).toMatchObject({ pins, admission: draft, entry: { pin: claim } });
  mkdirSync(join(tmp, "registry"));
  const file = join(tmp, registry), load = () => loadTogafRegistry(tmp);
  refused(load, TogafRefusal, packIssue);
  const text = readFileSync(registry, "utf8");
  writeFileSync(file, text);
  expect(load()).toEqual({ registryDigest: pins.manifestDigest, admission: draft });
  writeFileSync(file, '{"entries":[],' + text.slice(1));
  refused(load, TogafRefusal, packIssue);
  const malformed = Buffer.from(text);
  malformed[malformed.indexOf("Engram Memory")] = 255;
  writeFileSync(file, malformed);
  refused(load, TogafRefusal, packIssue);
  const edits: ((e: any, data: any) => void)[] = [
    (_, data) => data.format = "other", (_, data) => data.entries = [],
    (e, data) => data.entries.push({ ...e, id: "shadow" }),
    (e, data) => data.entries.push({ ...e, ontology: { ...e.ontology, canonicalRef: "other" } }),
    e => e.kind = "other", e => e.id = "other", e => e.ontology.canonicalRef = "other",
    e => e.ontology.artifactBinding.profilePin.contentDigest = bad,
    e => { e.ontology.stack.unshift(profilePin); e.ontology.artifactBinding.stack.unshift(profilePin); },
    e => e.ontology.namespace = "other", e => e.ontology.owner = "other", e => e.ontology.visibility = "private",
    e => e.ontology.ruleSheets.push({}), e => e.entryVersion = "0.1.1", e => e.publisher.packageName = "other",
    e => e.format = "other", e => e.assets[1].sha256 = bad, e => e.assets[0].sha256 = bad,
    e => e.ontology.digests.pinsDigest = bad, e => e.ontology.digests.resultEvidence.digest = bad,
    e => e.ontology.corpusRef.digest = bad, e => e.ontology.lifecycle = "reference",
    e => e.ontology.receipts.push({}), e => e.compatibility.schemaProfiles = ["togaf/1"],
    e => e.ontology.provenance.sourceRevision = bad,
    e => e.bindings[0].contract = "other", e => e.assets[0].path = "other", e => e.assets.push(e.assets[0]),
    e => { const p = e.ontology; p.digests.contentDigest = bad;
      for (const item of [p, p.artifactBinding]) item.profilePin.contentDigest = item.stack[0].contentDigest = bad; },
  ];
  for (const edit of edits) {
    const data = JSON.parse(text); edit(entry(data), data); writeFileSync(file, JSON.stringify(data));
    refused(load, TogafRefusal, packIssue);
  }
});

it("ships the exact manifest, declaration, registry and six members under both package conditions", async () => {
  const filename = execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--silent", "--pack-destination", tmp],
    { encoding: "utf8" }).trim();
  execFileSync("tar", ["-xzf", join(tmp, filename), "-C", tmp]);
  const pkg = JSON.parse(read("package.json")), manifest = JSON.parse(read(path));
  const files = ["profile.yaml", "semantics.json", "archimate.json", "discovery.json", "README.md"];
  expect(pkg.files.filter((p: string) => p.startsWith("profiles/togaf/")).sort()).toEqual([path, ...files.map(f => dir + f)].sort());
  expect(sha(read(path))).toBe(pins.manifestDigest);
  expect(manifest.files).toEqual(files.map(name => ({ path: name, sha256: sha(readFileSync(join(root, dir, name))) })));
  expect(manifest.nativePin).toEqual(profilePin);
  const registration = entry(JSON.parse(read(registry))), payload = registration.ontology;
  expect(checkProfilePayloadCoherence(payload)).toBeNull();
  expect(payload).toMatchObject({ profilePin, canonicalRef: "engram:togaf@0.1.0", lifecycle: "draft", receipts: [],
    stack: [profilePin], digests: { pinsDigest: pinsDigestOf({ layers: [profilePin] }) } });
  const corpus = ["blocks.json", "invalid.json", "reviews.json", "states.json"];
  expect(payload.corpusRef.digest).toBe(sha(JSON.stringify(corpus.map(f => [f, sha(readFileSync("tests/fixtures/togaf/" + f))]))));
  expect(registration.assets).toContainEqual({ path, role: "profile-manifest", mediaType: "application/json", sha256: pins.manifestDigest });
  const declaration = read(pkg.exports["."].types);
  for (const symbol of ["resolveTogafRelease", "TOGAF_INDEX", "TogafPins", "TogafIndexRefusal", "TogafRefusal"])
    expect(declaration.split("\n").some(line => line.startsWith("export {") && line.includes(symbol))).toBe(true);
  const probe = join(root, "probe.mjs");
  writeFileSync(probe, 'export * from "@sentropic/engram"; export { manifest } from "@sentropic/engram/registry/manifest";');
  const esm = await import(pathToFileURL(probe).href);
  expect(entry(esm.manifest)).toEqual(registration);
  for (const api of [esm, createRequire(probe)("@sentropic/engram")]) {
    expect(Object.isFrozen(api.TOGAF_INDEX[0])).toBe(true);
    expect(api.TOGAF_INDEX).toEqual([{ ref: claim.ref, path, sha256: pins.manifestDigest }]);
    const load = () => api.resolveTogafRelease(trust, claim), release = load();
    expect(release).toMatchObject({ pins, admission: draft, entry: { pin: claim }, profile: { profile_hash: pins.nativeDigest } });
    expect(release.entry.baseRef).toBeUndefined();
    expect(release.semantics.policy).toEqual({ guidancePolicy: "prefer-same-level" });
    expect(release.nativeBundleDigest).toBe("2e437a5b2e4f566859d0789e78fcd3ede9192315b95804cd70dbe91127f38c5f");
    const { profile_hash, ...normalized } = release.profile;
    expect(payload.digests.resultEvidence).toEqual({ evidenceState: "resolved", digest: resultDigestOf({
      effectiveDeclarations: stableForHash(normalized) as Record<string, unknown>, effectiveRuleSet: [], severityPolicyDigest: null }) });
    const legacy = { namespace: "engram", ref: "app-context@1", digest: "f04ea89ae549471fe0dc62460dccd5b3c87204717b98ea7f4235cbf0d835819a" };
    const native = { ...legacy, ref: "app-context@0.1.0", digest: "71ef56996aef165e2bc5b60bbc7910d5e808a4ea5d3b445c3071ab11ab3d7ae3" };
    const profile = (name: string) => api.parseOntologyProfile(read("profiles/" + name + "/profile.yaml"));
    const index = api.buildProfileVersionIndex([{ pin: legacy, profile: profile("app-context/v1") },
      { pin: native, profile: profile("app-context/0.1.0"), baseRef: legacy }, { pin: claim, profile: profile("togaf/0.1.0") }]).index;
    for (const pin of [legacy, native, claim]) expect(index.resolve(pin).entry.pin).toEqual(pin);
    expect(index.resolve(native).entry.baseRef).toEqual(legacy);
    refused(() => api.resolveTogafRelease(trust, { ...claim, digest: bad }), api.TogafIndexRefusal, { nativeCode: "digest-mismatch" });
    refused(() => api.resolveTogafRelease({ ...trust, snapshot: { ...pins, bundleDigest: bad } }, claim), api.TogafRefusal, packIssue);
    refused(() => api.resolveTogafRelease({ ...trust, model: { ...pins, nativeDigest: bad } }, claim), api.TogafRefusal, packIssue);
    refused(() => api.resolveTogafRelease(trust, { ...claim, ref: "togaf@0.1.1" }), api.TogafIndexRefusal, { nativeCode: "unknown-ref" });
    for (const file of [registry, path, dir + "README.md"]) {
      const original = read(file), changed = file === registry ? original.replaceAll(pins.manifestDigest, bad) : original + " ";
      writeFileSync(join(root, file), changed);
      try { refused(load, api.TogafRefusal, packIssue); } finally { writeFileSync(join(root, file), original); }
    }
  }
}, 90_000);
