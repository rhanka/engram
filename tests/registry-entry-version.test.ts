import { expect, it } from "vitest";
import * as registry from "../src/ontology-guardian/diagram-registry.js";
import type { RegistryEnvelope } from "../src/ontology-guardian/catalog.js";
import { validateCompanionPublication } from "../src/ontology-guardian/companion-publication.js";
import { pubInput } from "./fixtures/g0-companion-fixture.js";

const historical = registry.ENVELOPE_CONTRACT_FOLD;
const history = [registry.ENVELOPE_CONTRACT, registry.ENVELOPE_CONTRACT_QUALIFIED, historical];
const identity = ({ kind, id, entryVersion }: RegistryEnvelope): registry.RegistryEntryIdentity => ({ kind, id, entryVersion });
const predecessor = identity(historical);
const candidate = { ...historical, id: "engram-diagram-presentation-4", entryVersion: "0.4.0" };
const link = { successor: identity(candidate), predecessor };
const foldDigest = "ca05b40ca8c62ff50852aabf8cb4fa8b97b266c6eff39d3000ea9f459fd48cd9";

it("keeps the published revision link and historical entry digest", () => {
  expect(registry.checkContractCatalogRevision(
    historical, registry.ENVELOPE_CONTRACT_QUALIFIED, registry.CONTRACT_FOLD_REVISION,
  )).toEqual({ outcome: "ok" });
  expect(registry.envelopeEntryDigest(historical)).toBe(foldDigest);
});

it("orders historical aliases numerically while resolving only exact identities", () => {
  expect(registry.compareRegistryEntryVersions("3", "0.4.0")).toBe(-1);
  expect(registry.compareRegistryEntryVersions("3", "0.3.0")).toBe(0);
  expect(registry.compareRegistryEntryVersions("unknown", "0.4.0")).toBeUndefined();
  expect(registry.findRegistryEntry(history, identity(history[0]!))?.entryVersion).toBe("1");
  expect(registry.findRegistryEntry(history, identity(history[1]!))?.entryVersion).toBe("2");
  expect(registry.findRegistryEntry(history, predecessor)).toBe(historical);
  expect(registry.findRegistryEntry(history, { ...predecessor, entryVersion: "0.3.0" })).toBeUndefined();
});

it("writes the next minor with the exact predecessor and preserves historical bytes", () => {
  const result = registry.createDiagramRegistry(history)(candidate, predecessor);
  expect(result).toEqual({ ok: true, entry: candidate, link });
  if (!result.ok) throw new Error(result.code);
  expect(registry.envelopeEntryDigest(result.entry)).toBe(registry.envelopeEntryDigest(candidate));
  expect(registry.envelopeEntryDigest(historical)).toBe(foldDigest);
});

it("passes the closed publication validator with the unlinked envelope digest", () => {
  const input = pubInput();
  const previous = { ...input.envelope, entryVersion: "0.3.0" };
  const entry = { ...input.envelope, entryVersion: "0.4.0" };
  const result = registry.createDiagramRegistry([previous])(entry, identity(previous));
  if (!result.ok) throw new Error(result.code);
  const entryDigest = registry.envelopeEntryDigest(entry);
  expect(validateCompanionPublication({ ...input, envelope: result.entry, expectedEntryDigest: entryDigest }))
    .toMatchObject({ ok: true, entryDigest });
});

it("admits a new series and a later canonical patch", () => {
  const write = registry.createDiagramRegistry(history);
  const root = { ...candidate, id: "new-series", entryVersion: "0.3.0" };
  expect(write(root)).toEqual({ ok: true, entry: root });
  expect(write(candidate, predecessor).ok).toBe(true);
  const patch = { ...candidate, id: "engram-diagram-presentation-5", entryVersion: "0.4.1" };
  expect(write(patch, link.successor))
    .toEqual({ ok: true, entry: patch, link: { successor: identity(patch), predecessor: link.successor } });
});

it("refuses a predecessor of another kind even when the exact identity resolves", () => {
  const { ontology: _ontology, skill: _skill, mcp: _mcp, ...base } = historical;
  const otherKind: RegistryEnvelope = {
    ...base, kind: "mcp",
    mcp: { manifestAsset: "manifest.json", connectorIds: [], transportProfiles: [], protocolVersions: [] },
  };
  const previous = identity(otherKind);
  expect(registry.findRegistryEntry([otherKind], previous)).toBe(otherKind);
  expect(registry.createDiagramRegistry([otherKind])(candidate, previous))
    .toEqual({ ok: false, code: "unresolved-predecessor" });
});

it("refuses a fork after a canonical successor has advanced the head", () => {
  const write = registry.createDiagramRegistry(history);
  expect(write(candidate, predecessor).ok).toBe(true);
  const fork = { ...candidate, id: "fork" };
  expect(write(fork, predecessor))
    .toEqual({ ok: false, code: "predecessor-not-head" });
});

it("refuses a successor when the head links to a missing 0.1.0 ancestor", () => {
  const head = { ...candidate, entryVersion: "0.2.0" };
  const missing = { ...identity(head), entryVersion: "0.1.0" };
  const write = registry.createDiagramRegistry([{ entry: head, predecessor: missing }]);
  expect(write({ ...head, entryVersion: "0.3.0" }, identity(head)))
    .toEqual({ ok: false, code: "unresolved-predecessor" });
});

it("refuses inserting after a predecessor inside the historical chain", () => {
  const insert = { ...candidate, entryVersion: "0.3.0" };
  expect(registry.createDiagramRegistry(history)(insert, identity(history[1]!)))
    .toEqual({ ok: false, code: "predecessor-not-head" });
});

it.each([
  ["single-component new version", history, { ...candidate, entryVersion: "4" }, predecessor, "invalid-entry-version"],
  ["historical alias collision", history, { ...candidate, entryVersion: "0.3.0" }, predecessor, "entry-version-collision"],
  ["ancestor tuple collision across spellings", history, { ...candidate, entryVersion: "0.1.0" }, predecessor, "entry-version-collision"],
  ["canonical collision", [...history, candidate], { ...candidate, id: "duplicate" }, link.successor, "entry-version-collision"],
  ["alias used as predecessor", history, candidate, { ...predecessor, entryVersion: "0.3.0" }, "unresolved-predecessor"],
  ["missing predecessor for existing series", history, { ...candidate, id: historical.id }, undefined, "unresolved-predecessor"],
  ["wrong predecessor kind", history, candidate, { ...predecessor, kind: "mcp" as const }, "unresolved-predecessor"],
  ["non-increasing successor", history, { ...candidate, entryVersion: "0.2.9" }, predecessor, "non-increasing-entry-version"],
  ["skipped historical minor", history, { ...candidate, entryVersion: "0.5.0" }, predecessor, "invalid-historical-successor"],
] as const)("refuses %s", (_name, entries, entry, previous, code) => {
  expect(registry.createDiagramRegistry(entries)(entry, previous)).toEqual({ ok: false, code });
});

it("resolves the ten explicit draft entries and checks fresh presentation predecessor links", () => {
  const { DIAGRAM_CATALOG_0XY: entries, PRESENTATION_ENTRIES_0XY: presentation, CONTRACT_REVISIONS_0XY: links } = registry;
  expect(entries.map((entry) => entry.entryVersion).sort()).toEqual([
    ...Array(8).fill("0.1.0"), "0.2.0", "0.3.0",
  ]);
  for (const entry of entries) {
    expect(registry.resolveDiagramCatalogEntry0xy(identity(entry))).toBe(entry);
    expect(registry.resolveDiagramCatalogEntry0xy({ ...identity(entry), entryVersion: "1" })).toBeUndefined();
    expect(entry.ontology).toMatchObject({ lifecycle: "draft", receipts: [], digests: { resultEvidence: { evidenceState: "unresolved" } } });
  }
  expect(registry.PRESENTATION_QUALIFICATION_ENTRY_0XY).toBe(presentation[2]);
  expect(presentation.map((entry) => registry.resolveDiagramCatalogEntry0xy(identity(entry), "qualification")))
    .toEqual([undefined, undefined, presentation[2]]);
  expect(presentation.map((entry) => entry.ontology?.profilePin.version)).toEqual(["0.1.0", "0.1.0", "0.1.0"]);
  expect(links.map((link) => link.predecessor.entryDigest)).toEqual([
    "c9e80cddcfd33859c6dd7075b5ae3df26e52ec50156aa257716ae75d4df14041",
    "7dd76b2d244baa645c88174f5886733b308a10837e144e5d400c90a5009656bf",
  ]);
  for (const [index, link] of links.entries()) {
    expect(registry.checkContractCatalogRevision(presentation[index + 1]!, presentation[index]!, link)).toEqual({ outcome: "ok" });
    const changedPredecessor = { ...presentation[index]!, description: "Changed" };
    expect(registry.checkContractCatalogRevision(presentation[index + 1]!, changedPredecessor, link)).toMatchObject({
      outcome: "refused", path: "predecessor.entryDigest",
    });
  }
  expect(registry.checkContractCatalogRevision(history[1]!, history[0]!)).toEqual({ outcome: "ok" });
  expect(registry.createDiagramRegistry(presentation)({ ...candidate, id: "next" }, identity(presentation[1])))
    .toEqual({ ok: false, code: "predecessor-not-head" });
});
