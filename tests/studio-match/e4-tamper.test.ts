import { expect, it, vi } from "vitest";
import { buildOfflineArchive, readOfflineArchive } from "../../src/studio-match/archive.js";
import { approved, digest, fixture, members, refused, zip } from "./e4-fixtures.js";

const orderedJson = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) =>
  item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : Number(a > b))) : item,
);
const entry = (name: string, value: unknown) => ({ name, bytes: Buffer.from(orderedJson(value)) });

function reseal(bytes: Uint8Array, change: (members: ReturnType<typeof readOfflineArchive>) => void) {
  const body = readOfflineArchive(bytes);
  change(body);
  const entries = [entry("ontology.json", body.ontology)];
  if (body.evolution) entries.push(entry("evolution.json", body.evolution));
  const { archiveDigest: previous, ...unsigned } = body.manifest;
  unsigned.members = entries.map(({ name, bytes }) => ({
    name: name as "ontology.json" | "evolution.json", sha256: digest(bytes),
  }));
  return zip([entry("manifest.json", { ...unsigned, archiveDigest: digest(orderedJson(unsigned)) }), ...entries]);
}

it("refuses altered, missing, extra and reordered members and corrupt ZIP bytes", () => {
  const bytes = buildOfflineArchive(fixture(), { includeEvolution: true });
  const [manifest, ontology, evolution] = members(bytes);
  for (const entries of [
    [manifest!, evolution!], [ontology!, evolution!], [manifest!, evolution!, ontology!],
    [manifest!, ontology!, evolution!, { name: "unexpected.json", bytes: Buffer.from("{}") }],
  ]) refused(() => readOfflineArchive(zip(entries)), "integrity_failure", "member_layout");
  for (const entries of [[manifest!, ontology!], [
    manifest!, { ...ontology!, bytes: Buffer.from(Buffer.from(ontology!.bytes).toString().replace("Process", "Changed")) }, evolution!,
  ], [manifest!, ontology!, { ...evolution!, bytes: Buffer.from("{}") }]]) {
    refused(() => readOfflineArchive(zip(entries)), "integrity_failure", "digest_mismatch");
  }
  const corrupt = Buffer.from(bytes);
  corrupt[45] = corrupt[45]! ^ 1;
  refused(() => readOfflineArchive(corrupt), "integrity_failure", "unreadable_zip");
  refused(() => readOfflineArchive(new Uint8Array()), "integrity_failure", "unreadable_zip");
});

it("checks individual digests, whole digest, schema and exact manifest shape", () => {
  const original = buildOfflineArchive(fixture());
  const [, ontology] = members(original);
  const manifest = readOfflineArchive(original).manifest;
  const check = (value: unknown) => readOfflineArchive(zip([entry("manifest.json", value), ontology!]));
  refused(() => check({ ...manifest, archiveDigest: "0".repeat(64) }), "integrity_failure", "digest_mismatch");
  refused(() => check({ ...manifest, schema: "studio.offline-archive/2" }), "unsupported_version", "unsupported_schema");
  refused(() => check({ ...manifest, scope: "/home/private" }), "integrity_failure", "invalid_manifest");
  refused(() => check({ ...manifest, engramVersion: 33 }), "integrity_failure", "invalid_manifest");
  refused(() => check({ ...manifest, decisionDigest: "bad" }), "integrity_failure", "invalid_manifest");
  refused(() => check({ ...manifest, inventories: null }), "integrity_failure", "invalid_manifest");
  refused(() => check({ ...manifest, timestamp: "2026-12-18" }), "integrity_failure", "invalid_manifest");
  refused(() => check({ ...manifest, members: [{ name: "ontology.json", sha256: "0".repeat(64) }] }),
    "integrity_failure", "invalid_manifest");
  refused(() => readOfflineArchive(zip([{ name: "manifest.json", bytes: Buffer.from(" " + orderedJson(manifest)) }, ontology!])),
    "integrity_failure", "noncanonical_json");
  const unicode = buildOfflineArchive({ ...fixture(), scope: "demo\ufffd" });
  const [utf8, payload] = members(unicode);
  const invalid = Buffer.concat(Buffer.from(utf8!.bytes).toString().split("\ufffd").map(text => Buffer.from(text))
    .flatMap((text, i) => i ? [Buffer.from([0xff]), text] : [text]));
  refused(() => readOfflineArchive(zip([{ name: "manifest.json", bytes: invalid }, payload!])),
    "integrity_failure", "noncanonical_json");
});

it("checks ZIP canonicality and honors an independently pinned whole-file digest", () => {
  const bytes = buildOfflineArchive(fixture());
  const zipMetadata = Buffer.from(bytes);
  // The DOS timestamp in the local header is outside the member CRCs.
  zipMetadata[10] = 1;
  refused(() => readOfflineArchive(zipMetadata), "integrity_failure", "noncanonical_zip");
  const pin = digest(bytes);
  expect(readOfflineArchive(bytes, pin).ontology.links.map(link => link.id)).toEqual(["R3", "R8"]);
  const different = buildOfflineArchive({ ...fixture(), scope: "other" });
  refused(() => readOfflineArchive(different, pin), "integrity_failure", "digest_mismatch");
});

it("validates schemas, authorized alias members and canonical order after successful digest verification", () => {
  const bytes = buildOfflineArchive(approved(), { includeEvolution: true });
  const check = (change: Parameters<typeof reseal>[1]) =>
    refused(() => readOfflineArchive(reseal(bytes, change)), "integrity_failure", "invalid_archived_content");
  check(value => { Object.assign(value.ontology, { rawRows: ["private"] }); });
  check(value => { Object.assign(value.ontology, { aliases: {} }); });
  check(value => { Object.assign(value.ontology, { aliases: [[["X", "B1"]]] }); });
  check(value => { Object.assign(value.ontology, { aliases: [[["X", "B1"], ["Y", "P1", "extra"]]] }); });
  check(value => { Object.assign(value.ontology, { aliases: [[["Y", "P1"], ["Z", "B1"]]] }); });
  check(value => { Object.assign(value.ontology, { aliases: [[["X", "/home/user"], ["Y", "P1"]]] }); });
  check(value => { Object.assign(value.ontology, { aliases: [[["X", "B1"], ["X", "B1"]]] }); });
  check(value => { Object.assign(value.ontology, { links: [...value.ontology.links].reverse() }); });
  check(value => { Object.assign(value.ontology, { linkAlignments: [[["X", "R3"]]] }); });
  check(value => { Object.assign(value.ontology, { linkAlignments: [[["X", "R3"], ["Y", "P1"], ["Y", "P2"]]] }); });
  check(value => { Object.assign(value.ontology, { linkAlignments: [[["X", "R3"], ["X", "R8"]]] }); });
  check(value => {
    const duplicate = [["X", "R3"], ["Y", "R8"]];
    Object.assign(value.ontology, { linkAlignments: [duplicate, duplicate] });
  });
  check(value => { Object.assign(value.evolution!, { rawRows: ["private"] }); });
  check(value => { Object.assign(value.evolution!, { snapshots: [
    { id: "z", digest: "d".repeat(64) }, { id: "a", digest: "c".repeat(64) },
  ] }); });
});

it("accepts a valid re-sealed edit without a pin and refuses it under the original pin", () => {
  const original = buildOfflineArchive(fixture());
  const pin = digest(original);
  const originalDigest = readOfflineArchive(original).manifest.archiveDigest;
  const forged = reseal(original, body => { body.ontology.entities[0]!.label = "Re-sealed"; });
  const reopened = readOfflineArchive(forged);
  expect(reopened.ontology.entities[0]!.label).toBe("Re-sealed");
  expect(reopened.manifest.archiveDigest).not.toBe(originalDigest);
  refused(() => readOfflineArchive(forged, pin), "integrity_failure", "digest_mismatch");
});

it("refuses malformed expectedSha256 pins with invalid_pin instead of digest_mismatch", () => {
  const bytes = buildOfflineArchive(fixture());
  const pin = digest(bytes);
  for (const badPin of [pin.toUpperCase(), "A".repeat(64), "a".repeat(63), "a".repeat(65), "", "g".repeat(64), 5 as never]) {
    refused(() => readOfflineArchive(bytes, badPin), "invalid_input", "invalid_pin");
  }
});

it("maps unexpected runtime errors during archive verification to closed internal_error", () => {
  const bytes = buildOfflineArchive(fixture());
  const originalClone = globalThis.structuredClone;
  for (const failAt of [1, 2]) {
    let calls = 0;
    const spy = vi.spyOn(globalThis, "structuredClone").mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
      if (++calls === failAt) throw new RangeError("secret-runtime-detail");
      return originalClone(value, options);
    }) as typeof structuredClone);
    try {
      let caught: unknown;
      try { readOfflineArchive(bytes); } catch (error) { caught = error; }
      expect(caught).toMatchObject({ code: "unavailable_data", reason: "internal_error", message: "unavailable_data" });
    } finally {
      spy.mockRestore();
    }
  }
});
