import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { verifyRetiredDiagram } from "../src/internal/verify-retired-diagram.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import { OPENERP_PROFILE_V1 } from "../src/ontology-guardian/openerp-profile.js";
import frozenReplay from "./fixtures/openerp/p1-7-baseline.json";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { buildFrozenF4Bundle, buildOpenerpSuccessorV2, SUCCESSOR_V2_PIN } from "./fixtures/openerp/fx-op-09.js";
import { bundleProfile, bundleProfileCanonical, verifyProfileBundle } from "../src/profile-bundle.js";

const profile = `id: f4-probe
version: "2"
node_types:
  Item:
    definition: Example item
relation_types: {}`;
const historicalSchema = "engram.profile-bundle/v1";
const canonicalSchema = "engram.profile-bundle/0.1.0";
// SHA-256 of the original canonical { document, registries, registriesMode, schema } bytes.
const historicalDigest = "25df3e725a69ad444805b91c2469167e1423c4f2294aaaec8c06c5b6c2ef366f";
const wrongDigest = "f".repeat(64);
const exactProfile = profile.replace('"2"', '"0.1.7"');
const frozenF4 = buildFrozenF4Bundle();
const openerpRefusal = {
  ok: false, status: "refused", refusalCode: "unsupported_profile_version",
  errors: [{ path: "version",
    message: "This OpenERP version is reserved for historical verification. Use the working openerp@0.1.0 declaration to issue a new bundle." }],
};
const retiredVersions = [
  2, 3, "2", "3", "1.0", "2.0", "3.0",
  "1.0.0", "2.0.0", "3.0.0", "1.0.1", "2.0.1", "3.0.1", "0.2.0",
];

function openerpInputs(version: string | number) {
  const scalar = JSON.stringify(version);
  const body = "node_types:\n  Item: {}\nrelation_types: {}";
  return {
    object: { ...buildOpenerpSuccessorV2(), version },
    yaml: `id: openerp\nversion: ${scalar}\n${body}`,
    aliasedIdKey: `key: &key id\n? *key\n: openerp\nversion: ${scalar}\n${body}`,
    aliasedVersionKey: `key: &key version\nid: openerp\n? *key\n: ${scalar}\n${body}`,
    aliasedValues: `label: &label openerp\nrevision: &revision ${scalar}\nid: *label\nversion: *revision\n${body}`,
    merged: `%YAML 1.1\n---\nbase: &base\n  id: openerp\n  version: ${scalar}\n<<: *base\n${body}`,
  };
}

function requireBundle<T>(result: { ok: true; bundle: T } | { ok: false }): T {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.bundle;
}

describe("profile bundle format version", () => {
  it("keeps the retired verifier independent of writers and rejects changed replay inputs", () => {
    const entry = fileURLToPath(new URL("../src/internal/verify-retired-diagram.ts", import.meta.url));
    const { metafile } = buildSync({ entryPoints: [entry], bundle: true, platform: "node", metafile: true, write: false });
    expect(Object.keys(metafile!.inputs)).toEqual(expect.arrayContaining([expect.stringMatching(/verify-retired-diagram\.ts$/)]));
    expect(Object.keys(metafile!.inputs).filter((path) => !/\/(?:verify-retired-diagram|canonical|canonical-core|json-value)\.ts$/.test(path))).toEqual([]);
    expect(verifyRetiredDiagram("p1-7-openerp", frozenReplay)).toBe(true);
    expect(verifyRetiredDiagram("p1-7-openerp", {
      ...frozenReplay, record: { ...frozenReplay.record, visibility: "private:other" },
    })).toBe(false);
  });

  it.each(retiredVersions)("refuses new issuance of retired OpenERP version %j", (version) => {
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      for (const [form, input] of Object.entries(openerpInputs(version))) {
        expect(write(input), form).toMatchObject(openerpRefusal);
      }
    }
  });

  it.each([1, "1"])("keeps OpenERP %j in the legacy format for P1–7 replay", (version) => {
    for (const [form, input] of Object.entries(openerpInputs(version))) {
      const replay = requireBundle(bundleProfile(input));
      expect(verifyProfileBundle(replay), form).toEqual({
        ok: true, schema: historicalSchema, digest: replay.digest,
      });
      expect(bundleProfileCanonical(input), form).toMatchObject(openerpRefusal);
    }
  });

  it("preserves syntax diagnostics for a duplicate OpenERP version key", () => {
    const yaml = `${openerpInputs("0.2.0").yaml}\nversion: "0.1.0"`;
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      expect(write(yaml)).toMatchObject({
        ok: false, refusalCode: "invalid_profile_syntax", errors: [{ path: "version" }],
      });
    }
  });

  it.each(["id", "version"] as const)("rejects a self-replacing %s getter without invoking it", (key) => {
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      for (const throws of [false, true]) {
        const input = openerpInputs("0.2.0").object;
        const original = input[key];
        let reads = 0;
        Object.defineProperty(input, key, {
          get() {
            reads++;
            Object.defineProperty(input, key, { value: original, enumerable: true, configurable: true });
            if (throws) throw new Error("unexpected getter read");
            return "0.1.0";
          },
          enumerable: true,
          configurable: true,
        });
        expect.soft(write(input)).toMatchObject({ ok: false, refusalCode: "invalid_profile_schema" });
        expect.soft(reads).toBe(0);
      }
    }
  });

  it("uses the version from the projected properties even when a proxy get trap disagrees", () => {
    const input = openerpInputs("0.2.0").object;
    let reads = 0;
    const wrapped = new Proxy(input, {
      get(target, key, receiver) {
        if (key === "version") {
          reads++;
          return "0.1.0";
        }
        return Reflect.get(target, key, receiver);
      },
      getOwnPropertyDescriptor: Reflect.getOwnPropertyDescriptor,
    });
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      expect.soft(write(wrapped)).toMatchObject(openerpRefusal);
    }
    expect(reads).toBe(0);
  });

  it("rejects non-OpenERP accessors without invoking them", () => {
    let reads = 0;
    const input = {
      get id() { reads++; return "f4-probe"; },
      get version() { reads++; return "0.1.0"; },
      node_types: { Item: {} },
      relation_types: {},
    };
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      expect(write(input)).toMatchObject({ ok: false, refusalCode: "invalid_profile_schema" });
    }
    expect(reads).toBe(0);
  });

  it.each([[["0.1.0"]], [[1]]])("refuses the authored runtime profile version %j", (version) => {
    const runtime = normalizeOntologyProfile({
      metamodel_version: "engram.metamodel/v1",
      id: "openerp",
      version: version as unknown as string,
      node_types: { Item: {} },
      relation_types: {},
    });
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      expect.soft(write(runtime)).toMatchObject(openerpRefusal);
    }
  });

  it.each(["2.0", '" 0.2.0 "', '" 1 "'])("refuses raw OpenERP YAML version %s", (version) => {
    const yaml = openerpInputs("0.2.0").yaml.replace('version: "0.2.0"', `version: ${version}`);
    for (const write of [bundleProfile, bundleProfileCanonical]) {
      expect(write(yaml)).toMatchObject(openerpRefusal);
    }
  });

  it("verifies a serialized v1 bundle with its original digest", () => {
    const legacy = requireBundle(bundleProfile(profile));
    expect(legacy.schema).toBe(historicalSchema);
    expect(legacy.digest).toBe(historicalDigest);
    expect(verifyProfileBundle(JSON.parse(JSON.stringify(legacy)))).toEqual({
      ok: true, schema: historicalSchema, digest: historicalDigest,
    });
  });

  it("writes 0.1.0 on opt-in with the exact profile pin and historical predecessor", () => {
    const legacy = requireBundle(bundleProfile(exactProfile));
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    expect(bundle.schema).toBe(canonicalSchema);
    expect(bundle.profilePin).toEqual({ id: "f4-probe", version: "0.1.7", contentDigest: legacy.profileHash });
    expect(bundle.predecessor).toEqual({ schema: historicalSchema, digest: legacy.digest });
    expect(bundle.digest).not.toBe(legacy.digest);
    expect(verifyProfileBundle(JSON.parse(JSON.stringify(bundle)))).toEqual({
      ok: true, schema: canonicalSchema, digest: bundle.digest,
    });
  });

  it("verifies the frozen F4 pin and predecessor at their original digests", () => {
    const { profilePin, predecessor, ...rest } = frozenF4;
    expect(profilePin).toEqual({ ...SUCCESSOR_V2_PIN, version: "0.2.0" });
    expect(profilePin.contentDigest).toBe("da41330ae7318fc723982e7a0e855376cef742a2431259d00b9ec0b8c3b81837");
    expect(rest.profileVersion).toBe("2");
    expect(rest.digest).toBe("9b75b7248cdcbf76c3479ff238201c543e44a10e96be8d254cce15489e1a5c1b");
    expect(predecessor.digest).toBe("f46c89554b3ed0daf51689bbec7bd70fa8333e26039ed127b63f455b4adea750");
    expect(verifyProfileBundle(frozenF4)).toEqual({ ok: true, schema: canonicalSchema, digest: rest.digest });
    expect(verifyProfileBundle({ ...rest, ...predecessor })).toEqual({ ok: true, ...predecessor });
    expect(verifyProfileBundle({ ...frozenF4, digest: wrongDigest })).toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...frozenF4, predecessor: { ...predecessor, digest: wrongDigest } }))
      .toEqual({ ok: false, code: "digest-mismatch" });
  });

  it("verifies the working OpenERP bundle", () => {
    const current = requireBundle(bundleProfileCanonical(OPENERP_PROFILE_V1));
    expect(current.profilePin).toMatchObject({ id: "openerp", version: "0.1.0" });
    expect(verifyProfileBundle(current)).toEqual({ ok: true, schema: canonicalSchema, digest: current.digest });
  });

  it("rejects a self-replacing bundle schema getter without invoking it", () => {
    let reads = 0;
    const forgedF4 = {
      ...buildOpenerpSuccessorV2(),
      tampered: true,
      digest: frozenF4.predecessor.digest,
      get schema() {
        reads++;
        Object.defineProperty(this, "schema", { value: "forged", enumerable: true, configurable: true });
        return historicalSchema;
      },
    };
    expect.soft(verifyProfileBundle(forgedF4)).toEqual({ ok: false, code: "invalid-bundle" });
    expect(reads).toBe(0);
  });

  it.each([...retiredVersions, [[1]], [["0.1.0"]]])("refuses a self-consistent bundle at disallowed OpenERP version %j", (version) => {
    const { schema: _schema, digest: _digest, profilePin: _pin, predecessor: _predecessor, ...old } = frozenF4;
    const documentProjection = { ...buildOpenerpSuccessorV2(), version, default_language: "fr" };
    const profile = normalizeOntologyProfile({ ...documentProjection, version: version as string | number });
    const preimage = { schema: historicalSchema, document: documentProjection, registries: old.registries, registriesMode: old.registriesMode };
    const legacy = {
      ...old, schema: historicalSchema, documentProjection, profile, profileVersion: profile.version,
      profileHash: profile.profile_hash, digest: digestOfPreimage(preimage),
    };
    expect.soft(verifyProfileBundle(legacy)).toEqual({ ok: false, code: "digest-mismatch" });
    const metadata = {
      schema: canonicalSchema,
      profilePin: { id: profile.id, version: profile.version, contentDigest: profile.profile_hash },
      predecessor: { schema: historicalSchema, digest: legacy.digest },
    };
    expect(verifyProfileBundle({ ...legacy, ...metadata, digest: digestOfPreimage(metadata) }))
      .toEqual({ ok: false, code: "pin-mismatch" });
  });

  it.each([SUCCESSOR_V2_PIN, { ...frozenF4.profilePin, contentDigest: wrongDigest }])(
    "refuses a tampered F4 pin even with a matching digest", (profilePin) => {
      const metadata = { schema: frozenF4.schema, profilePin, predecessor: frozenF4.predecessor };
      expect(verifyProfileBundle({ ...frozenF4, ...metadata, digest: digestOfPreimage(metadata) }))
        .toEqual({ ok: false, code: "pin-mismatch" });
    },
  );

  it.each([profile, profile.replace('"2"', '"2.1.3"'), profile.replace('"2"', '"0.01.7"')])(
    "refuses an unregistered or invalid canonical profile version (%#)", (authored) => {
      expect(bundleProfile(authored).ok).toBe(true);
      expect(bundleProfileCanonical(authored)).toMatchObject({ ok: false, status: "refused", refusalCode: "unsupported_profile_version" });
    },
  );

  it("refuses malformed bundle input, missing schema and malformed metadata", () => {
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    const { schema: _schema, ...withoutSchema } = bundle;
    for (const invalid of [null, [], "bundle", withoutSchema, { ...bundle, schema: 1 }, { ...bundle, digest: 1 },
      { ...bundle, profilePin: [] }, { ...bundle, profilePin: { ...bundle.profilePin, version: 2 } },
      { ...bundle, predecessor: null }, { ...bundle, predecessor: { ...bundle.predecessor, digest: 1 } }]) {
      expect(verifyProfileBundle(invalid)).toEqual({ ok: false, code: "invalid-bundle" });
    }
  });

  it("refuses altered tags, replayed digests and broken pins in both formats", () => {
    const legacy = requireBundle(bundleProfile(exactProfile));
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    for (const b of [legacy, bundle]) {
      expect(verifyProfileBundle({ ...b, schema: "engram.profile-bundle/0.1.1" }))
        .toEqual({ ok: false, code: "unsupported-bundle-format" });
      expect(verifyProfileBundle({ ...b, digest: wrongDigest })).toEqual({ ok: false, code: "digest-mismatch" });
      expect(verifyProfileBundle({ ...b, documentProjection: { id: "different-profile" } }))
        .toEqual({ ok: false, code: "digest-mismatch" });
    }
    expect(verifyProfileBundle({ ...legacy, schema: canonicalSchema })).toEqual({ ok: false, code: "invalid-bundle" });
    expect(verifyProfileBundle({ ...bundle, schema: historicalSchema, digest: legacy.digest }))
      .toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, digest: legacy.digest })).toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, profilePin: { ...bundle.profilePin, version: "2.0.1" } }))
      .toEqual({ ok: false, code: "pin-mismatch" });
    expect(verifyProfileBundle({ ...bundle, predecessor: { ...bundle.predecessor, digest: wrongDigest } }))
      .toEqual({ ok: false, code: "digest-mismatch" });
  });

  it.each([
    ["profilePin", "contentDigest", wrongDigest],
    ["profilePin", "id", "different-profile"],
    ["predecessor", "schema", canonicalSchema],
  ] as const)("rejects independent tampering of %s.%s", (key, field, value) => {
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    expect(verifyProfileBundle({ ...bundle, [key]: { ...bundle[key], [field]: value } }))
      .toEqual({ ok: false, code: "pin-mismatch" });
  });
});
