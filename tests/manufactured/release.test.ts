import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as native from "../../src/ontology-profile.js";
import * as bundles from "../../src/profile-bundle.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { MANUFACTURED_MEMBERS, manufacturedBundleDigest } from "../../src/manufactured/assets.js";
import { loadManufacturedRegistry, MANUFACTURED_INDEX } from "../../src/manufactured/registry.js";
import { ManufacturedIndexRefusal, ManufacturedRefusal, resolveManufacturedRelease } from "../../src/manufactured/release.js";

const source = "profiles/manufactured/0.1.0/";
const read = (file: string) => readFileSync(source + file, "utf8");
const manifest = JSON.parse(read("manifest.json"));
const nativeDigest: string = manifest.nativePin.contentDigest;
const manifestDigest: string = MANUFACTURED_INDEX[0].sha256;
const bundleDigest: string = manifest.bundleDigest;
const pins = { nativeDigest, manifestDigest, bundleDigest };
const claim = { namespace: "engram", ref: "manufactured@0.1.0", digest: nativeDigest };
const bad = "0".repeat(64);
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

let root: string;
let dir: string;
beforeEach(() => {
  mkdirSync(".tmp", { recursive: true });
  root = mkdtempSync(".tmp/mfg-pack-");
  dir = join(root, "manufactured", "0.1.0");
  cpSync(source, dir, { recursive: true });
});
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

const trust = (model = pins) => ({
  profilesRoot: root, indexDigest: model.manifestDigest, registryDigest: model.manifestDigest, model, snapshot: { ...model },
});
function repin(edit: (m: any) => void, encode: (m: unknown) => string = JSON.stringify) {
  const m = JSON.parse(read("manifest.json"));
  edit(m);
  const text = encode(m);
  writeFileSync(join(dir, "manifest.json"), text);
  return trust({ ...pins, manifestDigest: sha(text), bundleDigest: m.bundleDigest });
}
function replace(index: number, text: string | Buffer) {
  writeFileSync(join(dir, MANUFACTURED_MEMBERS[index]!), text);
  return repin(m => {
    m.files[index].sha256 = sha(text);
    m.bundleDigest = manufacturedBundleDigest(m.nativeBundleDigest, m.files.map((f: { sha256: string }) => f.sha256));
  });
}
function refused(fn: () => unknown, cls: typeof ManufacturedRefusal | typeof ManufacturedIndexRefusal, nativeCode?: string) {
  try { fn(); } catch (error) {
    expect(error).toBeInstanceOf(LinkedRefusal);
    expect(error).toBeInstanceOf(cls);
    if (nativeCode) expect(error).toMatchObject({ code: "invalid_input", nativeCode });
    else expect(error).toMatchObject({ code: "invalid_input", diagnostics: [{ severity: "error", code: "mfg-pack-invalid" }] });
    return;
  }
  expect.fail("expected refusal");
}

it("verifies and resolves the packaged release with exact pin and digest", () => {
  const resolved = resolveManufacturedRelease(trust(), claim);
  expect(resolved.entry.pin).toStrictEqual(claim);
  expect(resolved.entry.baseRef).toBeUndefined();
  expect(resolved.pins).toStrictEqual(pins);
  expect(Object.isFrozen(resolved.semantics.partitions)).toBe(true);
});

it("refuses malformed version claims, wrong namespace, missing digest and ambiguous registrations", () => {
  const profile = native.parseOntologyProfile(read("profile.yaml"));
  for (const version of ["0.01.0", "0.1.0-beta", "^0.1.0", "1.0.0", "latest"]) {
    refused(() => resolveManufacturedRelease(trust(), { ...claim, ref: "manufactured@" + version }), ManufacturedIndexRefusal, "invalid-ref");
  }
  refused(() => resolveManufacturedRelease(trust(), { ...claim, namespace: undefined }), ManufacturedIndexRefusal, "invalid-ref");
  refused(() => resolveManufacturedRelease(trust(), { ...claim, namespace: "other" }), ManufacturedIndexRefusal, "namespace-mismatch");
  refused(() => resolveManufacturedRelease(trust(), { ...claim, ref: "manufactured@0.1.1" }), ManufacturedIndexRefusal, "unknown-ref");
  for (const digest of [undefined, bad]) {
    refused(() => resolveManufacturedRelease(trust(), { ...claim, digest }), ManufacturedIndexRefusal, "digest-mismatch");
  }
  refused(() => resolveManufacturedRelease(trust(), claim, [{ pin: claim, profile }]), ManufacturedIndexRefusal, "ambiguous-ref");
});

it.each(MANUFACTURED_MEMBERS)("refuses altered member %s", member => {
  writeFileSync(join(dir, member), read(member) + " ");
  refused(() => resolveManufacturedRelease(trust(), claim), ManufacturedRefusal);
});

it("refuses symlinks, extra files, missing members, duplicate manifest keys and companion drift", () => {
  const mPath = join(dir, "manifest.json");
  rmSync(mPath);
  symlinkSync(process.cwd() + "/" + source + "manifest.json", mPath);
  refused(() => resolveManufacturedRelease(trust(), claim), ManufacturedRefusal);
  rmSync(mPath);
  writeFileSync(mPath, read("manifest.json"));
  writeFileSync(join(dir, "extra.txt"), "x");
  refused(() => resolveManufacturedRelease(trust(), claim), ManufacturedRefusal);
  rmSync(join(dir, "extra.txt"));
  refused(() => resolveManufacturedRelease(repin(() => {}, m => '{"profile":"other",' + JSON.stringify(m).slice(1)), claim), ManufacturedRefusal);
  refused(() => resolveManufacturedRelease(replace(1, JSON.stringify({ ...JSON.parse(read("semantics.json")), partitions: {} })), claim), ManufacturedRefusal);
  refused(() => resolveManufacturedRelease(replace(2, JSON.stringify({ ...JSON.parse(read("discovery.json")), slice: {} })), claim), ManufacturedRefusal);
  const yaml = read("profile.yaml");
  const normalize = vi.spyOn(native, "normalizeOntologyProfile");
  refused(() => resolveManufacturedRelease(replace(0, yaml + "\nviews: []\n"), claim), ManufacturedRefusal);
  expect(normalize).toHaveBeenCalledTimes(0);
  const verify = vi.spyOn(bundles, "verifyProfileBundle");
  verify.mockReturnValueOnce({ ok: false, code: "digest-mismatch" });
  refused(() => resolveManufacturedRelease(trust(), claim), ManufacturedRefusal);
});

it("refuses registry drift and shadowing", () => {
  const regDir = join(root, "registry");
  mkdirSync(regDir);
  const regFile = join(regDir, "entries.v1.json");
  const raw = readFileSync("registry/entries.v1.json", "utf8");
  writeFileSync(regFile, raw);
  expect(loadManufacturedRegistry(root)).toMatchObject({ registryDigest: manifestDigest, admission: { admitted: false } });
  const edits: ((e: any, data: any) => void)[] = [
    (_, d) => d.entries.push({ ...d.entries.at(-1), id: "shadow" }),
    e => e.ontology.lifecycle = "reference",
    e => e.ontology.digests.pinsDigest = bad,
    e => e.ontology.digests.resultEvidence.digest = bad,
    e => e.assets[0].sha256 = bad,
    e => e.assets[1].sha256 = bad,
  ];
  for (const edit of edits) {
    const data = JSON.parse(raw);
    edit(data.entries.find((e: any) => e.id === "sentropic.engram.manufactured"), data);
    writeFileSync(regFile, JSON.stringify(data));
    refused(() => loadManufacturedRegistry(root), ManufacturedRefusal);
  }
});
