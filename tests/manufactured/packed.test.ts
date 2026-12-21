import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, expect, it } from "vitest";
import { MANUFACTURED_MEMBERS, readManufacturedAssets } from "../../src/manufactured/assets.js";
import { loadManufacturedRegistry, MANUFACTURED_INDEX } from "../../src/manufactured/registry.js";
import {
  ManufacturedIndexRefusal,
  ManufacturedRefusal,
  resolveManufacturedRelease,
} from "../../src/manufactured/release.js";
import { checkProfilePayloadCoherence } from "../../src/ontology-guardian/admission.js";
import { pinsDigestOf, resultDigestOf, stableForHash } from "../../src/ontology-guardian/digests.js";

const pins = {
  nativeDigest: "e9699d48cf7ff54cacd96ec2a5b885c334e08a730f48206a4d4650093a62241e",
  manifestDigest: "6a234c1276ce22c41e983c39b36cc3d4f51c51901c8edce9db43d78d6ee9c991",
  bundleDigest: "56b9d782c1445e2aafac17dd44c613cd88e8c3e5e871d8c04aaf24d7b837cc1f",
};
const nativeBundleDigest = "09fae4040b5946cb0c786d7492a9feb4288c6fba26bd66c990fcb4a8adc3251d";
const claim = { namespace: "engram", ref: "manufactured@0.1.0", digest: pins.nativeDigest };
const profilePin = { id: "manufactured", version: "0.1.0", contentDigest: pins.nativeDigest };
const dir = "profiles/manufactured/0.1.0/";
const path = dir + "manifest.json";
const registry = "registry/entries.v1.json";
const bad = "0".repeat(64);
const draft = {
  admitted: false,
  code: "missing-receipt",
  reason: "required receipt family-corpus from @sentropic/engram@0.36.0 missing: no candidate",
};
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const packIssue = {
  diagnostics: [{ code: "mfg-pack-invalid", severity: "error", path: "pack", subjectRef: "pack[0]" }],
};

function refused(
  call: () => unknown,
  type: typeof ManufacturedRefusal | typeof ManufacturedIndexRefusal,
  details: object,
) {
  try {
    call();
  } catch (error) {
    expect(error).toBeInstanceOf(type);
    expect(error).toMatchObject({ code: "invalid_input", ...details });
    return;
  }
  expect.fail("accepted an invalid registration or claim");
}

mkdirSync(".tmp", { recursive: true });
const tmp = mkdtempSync(resolve(".tmp/manufactured-"));
const root = join(tmp, "package");
const read = (name: string) => readFileSync(join(root, name), "utf8");
const entry = (data: any) => data.entries.find((e: any) => e.id === "sentropic.engram.manufactured");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

it("rejects registry drift, shadowing and contradictory artifact bindings before admission", () => {
  const trust = {
    profilesRoot: resolve("profiles"),
    indexDigest: pins.manifestDigest,
    registryDigest: pins.manifestDigest,
    model: pins,
    snapshot: { ...pins },
  };
  expect(resolveManufacturedRelease(trust, claim)).toMatchObject({ pins, entry: { pin: claim } });
  mkdirSync(join(tmp, "registry"));
  const file = join(tmp, registry);
  const load = () => loadManufacturedRegistry(tmp);
  refused(load, ManufacturedRefusal, packIssue);
  const text = readFileSync(registry, "utf8");
  writeFileSync(file, text);
  expect(load()).toEqual({ registryDigest: pins.manifestDigest, admission: draft });
  writeFileSync(file, '{"entries":[],' + text.slice(1));
  refused(load, ManufacturedRefusal, packIssue);
  const malformed = Buffer.from(text);
  malformed[malformed.indexOf("Engram Memory")] = 255;
  writeFileSync(file, malformed);
  refused(load, ManufacturedRefusal, packIssue);
  const edits: ((e: any, data: any) => void)[] = [
    (_, data) => { data.format = "other"; },
    (_, data) => { data.entries = []; },
    (e, data) => { data.entries.push({ ...e, id: "shadow" }); },
    (e, data) => { data.entries.push({ ...e, ontology: { ...e.ontology, canonicalRef: "other" } }); },
    e => { e.kind = "other"; },
    e => { e.id = "other"; },
    e => { e.ontology.canonicalRef = "other"; },
    e => { e.ontology.artifactBinding.profilePin.contentDigest = bad; },
    e => { e.ontology.stack.unshift(profilePin); e.ontology.artifactBinding.stack.unshift(profilePin); },
    e => { e.ontology.namespace = "other"; },
    e => { e.ontology.owner = "other"; },
    e => { e.ontology.visibility = "private"; },
    e => { e.ontology.ruleSheets.push({}); },
    e => { e.entryVersion = "0.1.1"; },
    e => { e.publisher.packageName = "other"; },
    e => { e.publisher.packageVersion = "0.0.0"; },
    e => { e.format = "other"; },
    e => { e.assets[1].sha256 = bad; },
    e => { e.assets[0].sha256 = bad; },
    e => { e.ontology.digests.pinsDigest = bad; },
    e => { e.ontology.digests.resultEvidence.digest = bad; },
    e => { e.ontology.corpusRef.digest = bad; },
    e => { e.ontology.lifecycle = "reference"; },
    e => { e.ontology.receipts.push({}); },
    e => { e.compatibility.schemaProfiles = ["manufactured/1"]; },
    e => { e.ontology.provenance.sourceRevision = bad; },
    e => { e.bindings[0].contract = "other"; },
    e => { e.assets[0].path = "other"; },
    e => { e.assets.push(e.assets[0]); },
    e => {
      const p = e.ontology;
      p.digests.contentDigest = bad;
      for (const item of [p, p.artifactBinding]) {
        item.profilePin.contentDigest = item.stack[0].contentDigest = bad;
      }
    },
  ];
  for (const edit of edits) {
    const data = JSON.parse(text);
    edit(entry(data), data);
    writeFileSync(file, JSON.stringify(data));
    refused(load, ManufacturedRefusal, packIssue);
  }
});

it("ships every registry-referenced file and loads the manufactured assets from the packed layout", async () => {
  const filename = execFileSync(
    "npm",
    ["pack", "--offline", "--ignore-scripts", "--silent", "--pack-destination", tmp],
    { encoding: "utf8" },
  ).trim();
  const tarball = join(tmp, filename);
  const archiveMembers = new Set(
    execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).trim().split("\n"),
  );
  execFileSync("tar", ["-xzf", tarball, "-C", tmp]);

  const pkg = JSON.parse(read("package.json"));
  const manifest = JSON.parse(read(path));
  const expectedFiles = [path, ...MANUFACTURED_MEMBERS.map(f => dir + f)].sort();
  expect(pkg.files.filter((p: string) => p.startsWith("profiles/manufactured/")).sort()).toEqual(expectedFiles);
  for (const rel of expectedFiles) {
    expect(archiveMembers.has("package/" + rel), rel).toBe(true);
    expect(existsSync(join(root, rel)), rel).toBe(true);
  }
  expect(sha(read(path))).toBe(pins.manifestDigest);
  expect(manifest.files).toEqual(
    MANUFACTURED_MEMBERS.map(name => ({ path: name, sha256: sha(readFileSync(join(root, dir, name))) })),
  );
  expect(manifest.nativePin).toEqual(profilePin);
  expect(manifest.nativeBundleDigest).toBe(nativeBundleDigest);
  expect(manifest.bundleDigest).toBe(pins.bundleDigest);

  const registration = entry(JSON.parse(read(registry)));
  expect(registration).toBeDefined();
  const referencedPaths = new Set<string>([
    registry,
    ...registration.assets.map((asset: { path: string }) => asset.path),
    registration.ontology.provenance.sourceRef,
  ]);
  for (const rel of referencedPaths) {
    expect(archiveMembers.has("package/" + rel), `tarball missing ${rel}`).toBe(true);
    expect(existsSync(join(root, rel)), `extracted layout missing ${rel}`).toBe(true);
  }
  for (const asset of registration.assets as { path: string; sha256: string }[]) {
    expect(sha(readFileSync(join(root, asset.path)))).toBe(asset.sha256);
  }
  expect(sha(readFileSync(join(root, registration.ontology.provenance.sourceRef)))).toBe(
    registration.ontology.provenance.sourceRevision,
  );

  const payload = registration.ontology;
  expect(checkProfilePayloadCoherence(payload)).toBeNull();
  expect(payload).toMatchObject({
    profilePin,
    canonicalRef: "engram:manufactured@0.1.0",
    lifecycle: "draft",
    receipts: [],
    stack: [profilePin],
    digests: { pinsDigest: pinsDigestOf({ layers: [profilePin] }) },
  });
  expect(payload.corpusRef.digest).toBe(sha("[]"));
  expect(registration.assets).toContainEqual({
    path,
    role: "profile-manifest",
    mediaType: "application/json",
    sha256: pins.manifestDigest,
  });
  expect(registration.assets).toContainEqual({
    path: dir + "profile.yaml",
    role: "profile-data",
    mediaType: "application/yaml",
    sha256: manifest.files[0].sha256,
  });

  const probe = join(root, "probe.mjs");
  writeFileSync(
    probe,
    'export * from "@sentropic/engram"; export { manifest } from "@sentropic/engram/registry/manifest";',
  );
  const esm = await import(pathToFileURL(probe).href);
  expect(entry(esm.manifest)).toEqual(registration);
  expect(Object.isFrozen(MANUFACTURED_INDEX[0])).toBe(true);
  expect(MANUFACTURED_INDEX).toEqual([{ ref: claim.ref, path, sha256: pins.manifestDigest }]);

  const packedRegistry = loadManufacturedRegistry(root);
  expect(packedRegistry).toEqual({ registryDigest: pins.manifestDigest, admission: draft });
  const packedTrust = {
    profilesRoot: join(root, "profiles"),
    indexDigest: MANUFACTURED_INDEX[0].sha256,
    registryDigest: packedRegistry.registryDigest,
    model: pins,
    snapshot: { ...pins },
  };
  const loadedAssets = readManufacturedAssets(packedTrust);
  expect(loadedAssets).toMatchObject({
    manifestDigest: pins.manifestDigest,
    nativePin: profilePin,
    nativeBundleDigest,
    bundleDigest: pins.bundleDigest,
  });
  const load = () => resolveManufacturedRelease(packedTrust, claim);
  const release = load();
  expect(release).toMatchObject({
    pins,
    nativeBundleDigest,
    entry: { pin: claim },
    profile: { profile_hash: pins.nativeDigest },
  });
  expect(release.entry.baseRef).toBeUndefined();
  expect(Object.isFrozen(release.semantics.partitions)).toBe(true);
  const { profile_hash, ...normalized } = release.profile;
  expect(payload.digests.resultEvidence).toEqual({
    evidenceState: "resolved",
    digest: resultDigestOf({
      effectiveDeclarations: stableForHash(normalized) as Record<string, unknown>,
      effectiveRuleSet: [],
      severityPolicyDigest: null,
    }),
  });

  for (const api of [esm, createRequire(probe)("@sentropic/engram")]) {
    const legacy = {
      namespace: "engram",
      ref: "app-context@1",
      digest: "f04ea89ae549471fe0dc62460dccd5b3c87204717b98ea7f4235cbf0d835819a",
    };
    const native = {
      ...legacy,
      ref: "app-context@0.1.0",
      digest: "71ef56996aef165e2bc5b60bbc7910d5e808a4ea5d3b445c3071ab11ab3d7ae3",
    };
    const profile = (name: string) => api.parseOntologyProfile(read("profiles/" + name + "/profile.yaml"));
    const index = api.buildProfileVersionIndex([
      { pin: legacy, profile: profile("app-context/v1") },
      { pin: native, profile: profile("app-context/0.1.0"), baseRef: legacy },
      { pin: claim, profile: profile("manufactured/0.1.0") },
    ]).index;
    for (const pin of [legacy, native, claim]) {
      expect(index.resolve(pin).entry.pin).toEqual(pin);
    }
    expect(index.resolve(native).entry.baseRef).toEqual(legacy);
  }

  refused(
    () => resolveManufacturedRelease(packedTrust, { ...claim, digest: bad }),
    ManufacturedIndexRefusal,
    { nativeCode: "digest-mismatch" },
  );
  refused(
    () => resolveManufacturedRelease({ ...packedTrust, snapshot: { ...pins, bundleDigest: bad } }, claim),
    ManufacturedRefusal,
    packIssue,
  );
  refused(
    () => resolveManufacturedRelease({ ...packedTrust, model: { ...pins, nativeDigest: bad } }, claim),
    ManufacturedRefusal,
    packIssue,
  );
  refused(
    () => resolveManufacturedRelease(packedTrust, { ...claim, ref: "manufactured@0.1.1" }),
    ManufacturedIndexRefusal,
    { nativeCode: "unknown-ref" },
  );
  for (const file of [registry, path, dir + "README.md"]) {
    const original = read(file);
    const changed = file === registry ? original.replaceAll(pins.manifestDigest, bad) : original + " ";
    writeFileSync(join(root, file), changed);
    try {
      refused(
        () => {
          const reg = loadManufacturedRegistry(root);
          return resolveManufacturedRelease({ ...packedTrust, registryDigest: reg.registryDigest }, claim);
        },
        ManufacturedRefusal,
        packIssue,
      );
    } finally {
      writeFileSync(join(root, file), original);
    }
  }
}, 90_000);
