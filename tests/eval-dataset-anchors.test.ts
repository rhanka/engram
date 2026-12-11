import { expect, it } from "vitest";
import { devFrozenAt, digest, fixture, group, seal } from "./eval-dataset-fixture.js";
import { itemIdsDigestOf, parseDatasetManifest } from "../src/eval/dataset.js";
type Rec = Record<string, unknown>;
function failureOf(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  return new Error("none");
}
const codeOf = (run: () => unknown) => String((failureOf(run) as { code?: unknown }).code);
const messageOf = (run: () => unknown) => failureOf(run).message;
const parse = (patch: Rec) => () => parseDatasetManifest(seal({ ...fixture(), ...patch }));
const support = () => fixture().fieldSupport!;
it("attestation_bound_to_manifest_commitment", () => {
  const manifest = parseDatasetManifest(fixture());
  expect(manifest.custodianAttestationDigest).toBe(digest("e"));
  expect(codeOf(parse({ custodianAttestationDigest: "attestation" }))).toBe("digest");
  expect(codeOf(parse({ custodianAttestationDigest: digest("e").slice(1) }))).toBe("digest");
  const absent = fixture() as unknown as Rec;
  Reflect.deleteProperty(absent, "custodianAttestationDigest");
  expect(codeOf(() => parseDatasetManifest(absent))).toBe("closed");
  const stale = fixture() as unknown as Rec;
  stale.custodianAttestationDigest = digest("d");
  expect(codeOf(() => parseDatasetManifest(stale))).toBe("digest");
  const rebound = seal({ ...fixture(), custodianAttestationDigest: digest("d") });
  expect(rebound.manifestDigest).not.toBe(fixture().manifestDigest);
  expect(parseDatasetManifest(rebound).custodianAttestationDigest).toBe(digest("d"));
});
it("dev_frozen_at_bound_by_manifest_digest", () => {
  expect(parseDatasetManifest(fixture()).devFrozenAt).toBe(devFrozenAt);
  const stale = fixture() as unknown as Rec;
  stale.devFrozenAt = "2026-02-01T00:00:00.000Z";
  expect(codeOf(() => parseDatasetManifest(stale))).toBe("digest");
  const rebound = seal({ ...fixture(), devFrozenAt: "2026-02-01T00:00:00.000Z" });
  expect(rebound.manifestDigest).not.toBe(fixture().manifestDigest);
  expect(parseDatasetManifest(rebound).devFrozenAt).toBe("2026-02-01T00:00:00.000Z");
  expect(codeOf(parse({ devFrozenAt: null }))).toBe("instant");
});
it("instant_requires_millisecond_utc_form", () => {
  const refused = ["2026-01-01T00:00:00Z", "2026-01-01T00:00:00.1Z", "2026-01-01T00:00:00.000+00:00",
    "2026-01-01 00:00:00.000Z", "2026-1-01T00:00:00.000Z", "01/01/2026", "", 0, true, null];
  for (const value of refused) {
    expect(codeOf(parse({ devFrozenAt: value }))).toBe("instant");
  }
  expect(parseDatasetManifest(seal({ ...fixture(), devFrozenAt: "2024-02-29T00:00:00.000Z" })).devFrozenAt).toBe("2024-02-29T00:00:00.000Z");
});
it("impossible_calendar_dates_refused", () => {
  const refused = ["2026-02-30T00:00:00.000Z", "2026-04-31T00:00:00.000Z", "2026-13-01T00:00:00.000Z",
    "2026-00-10T00:00:00.000Z", "2026-01-32T00:00:00.000Z", "2025-02-29T00:00:00.000Z",
    "2100-02-29T00:00:00.000Z", "2026-01-01T24:00:00.000Z", "2026-01-01T00:60:00.000Z"];
  for (const value of refused) {
    expect(codeOf(parse({ devFrozenAt: value }))).toBe("instant");
  }
});
it("field_support_cells_closed", () => {
  const cells = support().accessoryFieldCells;
  expect(parseDatasetManifest(fixture()).fieldSupport!.accessoryFieldCells).toEqual(cells);
  expect(parseDatasetManifest(seal({ ...fixture(), fieldSupport: null })).fieldSupport).toBeNull();
  const withCells = (accessoryFieldCells: Rec[]) => ({ fieldSupport: { ...support(), accessoryFieldCells } });
  for (const [patch, code] of [[{ eventType: " fundraising" }, "field_support"], [{ eventType: "" }, "field_support"],
    [{ field: "" }, "field_support"], [{ nCited: -1 }, "field_support"], [{ nCited: 1.5 }, "field_support"],
    [{ status: "eligible" }, "field_support"], [{ extra: true }, "closed"], [{ nCited: Number.MAX_SAFE_INTEGER + 1 }, "field_support"]] as const) {
    expect(codeOf(parse(withCells([{ ...cells[0]!, ...patch }])))).toBe(code);
  }
  expect(codeOf(parse(withCells([cells[0]!, cells[0]!])))).toBe("field_support");
  expect(codeOf(parse(withCells([cells[1]!, cells[0]!])))).toBe("field_support");
  expect(codeOf(parse(withCells([])))).toBe("field_support");
  expect(codeOf(parse({ fieldSupport: { ...support(), extra: true } }))).toBe("closed");
  expect(codeOf(parse({ fieldSupport: { ...support(), fieldSupportPopulationDigest: "raw" } }))).toBe("digest");
  expect(codeOf(parse({ fieldSupport: { ...support(), fieldAttestationDigest: "raw" } }))).toBe("digest");
});
it("field_support_bound_by_manifest_digest", () => {
  const stale = fixture() as unknown as Rec;
  const supportStale = stale.fieldSupport as Rec;
  (supportStale.accessoryFieldCells as Rec[])[0]!.nCited = 61;
  expect(codeOf(() => parseDatasetManifest(stale))).toBe("digest");
  const base = fixture().manifestDigest;
  const variants = [null, { ...support(), fieldSupportPopulationDigest: digest("9") }, { ...support(), fieldAttestationDigest: digest("8") }];
  for (const fieldSupport of variants) {
    expect(seal({ ...fixture(), fieldSupport }).manifestDigest).not.toBe(base);
  }
});
it("sealed_group_commitments_are_three_non_dev_rows", () => {
  const manifest = parseDatasetManifest(fixture());
  expect(manifest.sealedGroupCommitments.map((row) => row.partition)).toEqual(["eval-open", "eval-sealed", "test"]);
  const row = (partition: unknown) => ({ partition, groupsDigest: digest("a") });
  const rows = [row("eval-open"), row("eval-sealed"), row("test")];
  const bad = [[row("eval-sealed"), row("eval-open"), row("test")], rows.slice(0, 2), [row("dev"), ...rows.slice(1)],
    [...rows, row("dev")], [row("eval-open"), row("eval-sealed"), row("nope")]];
  for (const sealedGroupCommitments of bad) {
    expect(codeOf(parse({ sealedGroupCommitments }))).toBe("commitments");
  }
  expect(codeOf(parse({ sealedGroupCommitments: rows.map((entry, index) =>
    index === 2 ? { partition: "test", groupsDigest: "raw" } : entry) }))).toBe("commitments");
  expect(codeOf(parse({ sealedGroupCommitments: [{ ...rows[0]!, extra: true }, row("eval-sealed"), row("test")] }))).toBe("closed");
  const staleGroups = fixture() as unknown as Rec;
  (staleGroups.sealedGroupCommitments as Rec[])[2]!.groupsDigest = digest("d");
  expect(codeOf(() => parseDatasetManifest(staleGroups))).toBe("digest");
  const changedGroups = fixture().sealedGroupCommitments.map((row, index) => index === 2 ? { ...row, groupsDigest: digest("d") } : row);
  expect(seal({ ...fixture(), sealedGroupCommitments: changedGroups }).manifestDigest).not.toBe(fixture().manifestDigest);
});
it("non_dev_partition_row_refuses_item_ids", () => {
  const manifest = fixture();
  const [dev, open, sealedPartition, test] = manifest.partitions;
  const withIds = (partition: string, ...itemIds: string[]) => ({ partition, itemIds, itemIdsDigest: itemIdsDigestOf(itemIds) });
  const bad = [[dev, open, sealedPartition, withIds("test", "b1")], [dev, withIds("eval-open", "c1"), sealedPartition, test],
    [withIds("eval-sealed", "d1"), open, sealedPartition, test]];
  for (const partitions of bad) {
    expect(codeOf(parse({ partitions }))).toBe("partitions");
  }
  const devWithoutIds = { partition: "dev", itemIdsDigest: itemIdsDigestOf(["a1", "a2", "a3"]) };
  expect(codeOf(parse({ partitions: [devWithoutIds, open, sealedPartition, test] }))).toBe("closed");
  expect(Object.keys(parseDatasetManifest(fixture()).partitions[3]!)).toEqual(["partition", "itemIdsDigest"]);
  const text = JSON.stringify(parseDatasetManifest(fixture()));
  for (const sealedId of ["b1", "c1", "d1"]) {
    expect(text.includes(`"${sealedId}"`)).toBe(false);
  }
  const staleParts = fixture() as unknown as Rec;
  (staleParts.partitions as Rec[])[1]!.itemIdsDigest = digest("d");
  expect(codeOf(() => parseDatasetManifest(staleParts))).toBe("digest");
  const changedParts = fixture().partitions.map((row, index) => index === 1 ? { partition: "eval-open" as const, itemIdsDigest: digest("d") } : row);
  expect(seal({ ...fixture(), partitions: changedParts }).manifestDigest).not.toBe(fixture().manifestDigest);
  const malformedParts = fixture().partitions.map((row, index) => index === 3 ? { partition: "test" as const, itemIdsDigest: "raw" } : row);
  expect(codeOf(parse({ partitions: malformedParts }))).toBe("digest");
});
it("non_dev_group_row_refused", () => {
  const manifest = fixture();
  const asRows = (rows: Rec[]) => rows as unknown as typeof manifest.duplicateGroups;
  const row = (partition: string, ...memberIds: string[]) => ({ groupId: "g1", stratumId: "s1", partition, memberIds });
  const bad = [row("test", "b1"), row("eval-open", "c1"), row("eval-open", "a1"), row("test", "a1", "a2")];
  for (const groupRow of bad) {
    expect(codeOf(parse({ duplicateGroups: asRows([groupRow]) }))).toBe("groups");
  }
  expect(codeOf(parse({ duplicateGroups: [group("g1", "s1", "a1", "b1")] }))).toBe("groups");
  expect(messageOf(parse({ duplicateGroups: [group("g1", "s1", "zzSealedMember9")] }))).not.toContain("zzSealedMember9");
  expect(parseDatasetManifest(fixture()).duplicateGroups).toEqual(manifest.duplicateGroups);
});
it("exposure_flag_outside_dev_refused", () => {
  for (const itemId of ["b1", "c1", "d1", "nobody"]) {
    expect(codeOf(parse({ exposures: [{ itemId, exposed: true }] }))).toBe("exposure");
    expect(codeOf(parse({ exposures: [{ itemId, exposed: false }] }))).toBe("exposure");
  }
  expect(messageOf(parse({ exposures: [{ itemId: "zzSealedItem9", exposed: true }] }))).not.toContain("zzSealedItem9");
  expect(messageOf(parse({ exposures: [{ itemId: "zzSealedItem9", exposed: "yes" }] }))).not.toContain("zzSealedItem9");
  const devFlags = [{ itemId: "a2", exposed: false }, { itemId: "a3", exposed: true }];
  expect(parseDatasetManifest(seal({ ...fixture(), exposures: devFlags })).exposures).toEqual(devFlags);
});
