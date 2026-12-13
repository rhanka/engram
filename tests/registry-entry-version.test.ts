import { expect, it } from "vitest";
import * as registry from "../src/ontology-guardian/diagram-registry.js";

const historical = registry.ENVELOPE_CONTRACT_FOLD;
const history = [registry.ENVELOPE_CONTRACT, registry.ENVELOPE_CONTRACT_QUALIFIED, historical];
const predecessor = { kind: historical.kind, id: historical.id, entryVersion: "3" };
const candidate = { ...historical, entryVersion: "0.4.0" };
const foldDigest = "a88a522fc5bdfd8f883fa6f2d40f705d696550bdf745a9afe98eed28291c980a";

it("keeps the published revision link and historical entry digest", () => {
  expect(registry.checkContractCatalogRevision(
    historical, registry.ENVELOPE_CONTRACT_QUALIFIED, registry.CONTRACT_FOLD_REVISION,
  )).toEqual({ outcome: "ok" });
  expect(registry.envelopeEntryDigest(historical)).toBe(foldDigest);
});

it("orders historical aliases numerically while resolving only exact identities", () => {
  expect(registry.compareRegistryEntryVersions("3", "0.4.0")).toBe(-1);
  expect(registry.compareRegistryEntryVersions("3", "0.3.0")).toBe(0);
  expect(registry.findRegistryEntry(history, predecessor)).toBe(historical);
  expect(registry.findRegistryEntry(history, { ...predecessor, entryVersion: "0.3.0" })).toBeUndefined();
});

it("writes the next minor with the exact predecessor and preserves historical bytes", () => {
  const result = registry.writeCanonicalDiagramEntry(history, candidate, predecessor);
  expect(result).toEqual({ ok: true, entry: { ...candidate, predecessor } });
  if (!result.ok) throw new Error(result.code);
  expect(registry.envelopeEntryDigest(result.entry)).not.toBe(foldDigest);
  expect(registry.envelopeEntryDigest(historical)).toBe(foldDigest);
});

it("admits a new series and a later canonical patch", () => {
  const root = { ...candidate, id: "new-series", entryVersion: "0.3.0" };
  expect(registry.writeCanonicalDiagramEntry(history, root)).toEqual({ ok: true, entry: root });
  const previous = { ...predecessor, entryVersion: "0.4.0" };
  const patch = { ...candidate, entryVersion: "0.4.1" };
  expect(registry.writeCanonicalDiagramEntry([...history, candidate], patch, previous))
    .toEqual({ ok: true, entry: { ...patch, predecessor: previous } });
});

it.each([
  ["single-component new version", history, { ...candidate, entryVersion: "4" }, predecessor, "invalid-entry-version"],
  ["historical alias collision", history, { ...candidate, entryVersion: "0.3.0" }, predecessor, "entry-version-collision"],
  ["canonical collision", [...history, candidate], candidate, predecessor, "entry-version-collision"],
  ["alias used as predecessor", history, candidate, { ...predecessor, entryVersion: "0.3.0" }, "unresolved-predecessor"],
  ["missing predecessor for existing series", history, candidate, undefined, "unresolved-predecessor"],
  ["wrong predecessor kind", history, candidate, { ...predecessor, kind: "mcp" as const }, "unresolved-predecessor"],
  ["non-increasing successor", history, { ...candidate, entryVersion: "0.2.9" }, predecessor, "non-increasing-entry-version"],
  ["skipped historical minor", history, { ...candidate, entryVersion: "0.5.0" }, predecessor, "invalid-historical-successor"],
] as const)("refuses %s", (_name, entries, entry, previous, code) => {
  expect(registry.writeCanonicalDiagramEntry(entries, entry, previous)).toEqual({ ok: false, code });
});
