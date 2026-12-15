import { describe, expect, it } from "vitest";
import { R0_CORE_TYPES, checkProvenance, type LineageRow, type ProvenanceRecord } from "../../src/refstd/provenance.js";

const LINEAGES: readonly LineageRow[] = [
  { family: "fam-alpha", independence: "independent" },
  { family: "fam-beta", independence: "independent" },
  { family: "fam-gamma", independence: "unknown" },
  { family: "fam-target", independence: "target" },
  { family: "fam-target-derivative", independence: "independent", derivedFrom: "fam-target" },
  { family: "fam-alpha-alias", independence: "independent", derivedFrom: "fam-alpha" },
  { family: "fam-beta-alias", independence: "independent", derivedFrom: "fam-alpha" },
];
const SOURCES = [...LINEAGES.map((row) => row.family), "fam-nowhere"]
  .map((family) => ({ ledgerId: `ledger-${family}`, family }));
const ctx = (over: Record<string, unknown> = {}) => ({ lineages: LINEAGES, sourceLedger: SOURCES, ...over });
const cite = (family: string) => ({ ledgerId: `ledger-${family}`, locator: `locator:${family}`, family });
function record(over: Record<string, unknown> = {}): ProvenanceRecord {
  return { element: "Capability", kind: "core-element", authoredFrom: "session-1", citations: [cite("fam-alpha"), cite("fam-beta")], trainingIndependence: "unverifiable", ...over } as ProvenanceRecord;
}
const check = (over: Record<string, unknown> = {}, requiredElements?: readonly string[]) =>
  checkProvenance([record(over)], ctx({ requiredElements }));
const registry = (): ProvenanceRecord[] => R0_CORE_TYPES.map((element) => record({ element }));

describe("N2 provenance: checkProvenance", () => {
  it("accepts two independent lineages", () => {
    expect(check()).toEqual({ status: "ok", checked: 1, elements: ["Capability"] });
  });

  it("accepts a bridge row on one lineage and a registry complete over the r0 types", () => {
    expect(check({ kind: "bridge-row", citations: [cite("fam-alpha")] })).toMatchObject({ status: "ok" });
    expect(checkProvenance(registry(), ctx({ requiredElements: R0_CORE_TYPES })))
      .toMatchObject({ status: "ok", checked: R0_CORE_TYPES.length });
  });

  it("refuses a citation whose ledger id the source ledger does not hold", () => {
    expect(checkProvenance([record({ citations: [cite("fam-alpha"), { ledgerId: "ledger-absent", locator: "locator:x", family: "fam-beta" }] })], ctx()))
      .toMatchObject({ status: "refused", code: "refstd-provenance-source-missing", element: "Capability" });
  });

  it("refuses a citation whose declared family the source ledger does not own", () => {
    const sourceLedger = [{ ledgerId: "ledger-fam-alpha", family: "fam-target" }, ...SOURCES.filter((row) => row.ledgerId !== "ledger-fam-alpha")];
    expect(checkProvenance([record()], ctx({ sourceLedger })))
      .toMatchObject({ status: "refused", code: "refstd-provenance-family-mismatch", element: "Capability" });
  });

  it("refuses a core element or a bridge row without authored_from", () => {
    for (const kind of ["core-element", "bridge-row"]) {
      for (const authoredFrom of [undefined, null, "", "  ", "unknown", 42]) {
        expect(check({ kind, authoredFrom })).toMatchObject({
          status: "refused", code: "refstd-provenance-authored-from-missing", element: "Capability",
        });
      }
    }
  });

  it("refuses a target-family citation, direct or derived, and an unknown family", () => {
    for (const family of ["fam-target", "fam-target-derivative"]) {
      expect(check({ citations: [cite("fam-alpha"), cite(family)] }))
        .toMatchObject({ status: "refused", code: "refstd-provenance-target-family" });
    }
    expect(check({ citations: [cite("fam-alpha"), cite("fam-nowhere")] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-missing" });
  });

  it("refuses one lineage, or two lineages that derive from each other", () => {
    for (const citations of [[], [cite("fam-alpha")]]) {
      expect(check({ citations })).toMatchObject({ status: "refused", code: "refstd-provenance-lineages-insufficient" });
    }
    expect(check({ citations: [cite("fam-alpha"), cite("fam-alpha-alias")] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-not-independent" });
    expect(check({ citations: [cite("fam-alpha"), cite("fam-alpha")] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-not-independent" });
  });

  it("refuses two sibling families that share an ancestor", () => {
    expect(check({ citations: [cite("fam-alpha-alias"), cite("fam-beta-alias")] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-not-independent", element: "Capability" });
  });

  it("refuses an ancestry that is incomplete or cyclic", () => {
    const orphan = [...LINEAGES, { family: "fam-orphan", independence: "independent", derivedFrom: "fam-absent" }];
    expect(checkProvenance([record()], ctx({ lineages: orphan })))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-missing" });
    const loop = [...LINEAGES,
      { family: "fam-loop-a", independence: "independent", derivedFrom: "fam-loop-b" },
      { family: "fam-loop-b", independence: "independent", derivedFrom: "fam-loop-a" },
    ];
    expect(checkProvenance([record()], ctx({ lineages: loop })))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-cycle" });
  });

  it("does not count an unknown lineage", () => {
    expect(check({ citations: [cite("fam-alpha"), cite("fam-gamma")] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-unknown" });
    expect(check({ citations: [cite("fam-gamma"), cite("fam-gamma")] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-unknown" });
  });

  it("refuses an r0 type without a provenance record", () => {
    const records = registry().filter((r) => r.element !== "DataAttribute");
    expect(checkProvenance(records, ctx({ requiredElements: R0_CORE_TYPES }))).toMatchObject({
      status: "refused", code: "refstd-provenance-record-missing", element: "DataAttribute",
    });
  });

  it("refuses a repeated record and closes malformed input without throwing", () => {
    expect(checkProvenance([record(), record()], ctx()))
      .toMatchObject({ status: "refused", code: "refstd-provenance-invalid", element: "Capability" });
    const bads = [null, undefined, 42, "str", {}, [{ element: "Capability" }], [record({ kind: "relation" })],
      [record({ citations: "fam-alpha" })], [record({ citations: [{ ledgerId: "", locator: "l", family: "fam-alpha" }] })],
      [record({ citations: [{ ledgerId: "l", locator: "l", family: "fam-alpha", note: "x" }] })], [record({ note: "x" })]];
    for (const bad of bads) {
      expect(checkProvenance(bad as never, ctx())).toMatchObject({ status: "refused", code: "refstd-provenance-invalid" });
    }
    expect(checkProvenance([record()], null as never)).toMatchObject({ status: "refused", code: "refstd-provenance-invalid" });
    expect(checkProvenance([record()], ctx({ lineages: null }))).toMatchObject({ status: "refused", code: "refstd-provenance-invalid" });
    expect(checkProvenance([record()], ctx({ sourceLedger: null }))).toMatchObject({ status: "refused", code: "refstd-provenance-invalid" });
    expect(checkProvenance([record()], ctx({ lineages: [{ family: "fam-alpha", independence: "free" }] })))
      .toMatchObject({ status: "refused", code: "refstd-provenance-invalid" });
  });

  it("rejects non-enumerable, symbol and accessor extras", () => {
    const hidden = { ...record() };
    Object.defineProperty(hidden, "note", { value: "x", enumerable: false });
    const symbol = { ...record(), [Symbol("note")]: "x" };
    const accessor = { element: "Capability", kind: "core-element", authoredFrom: "session-1", citations: [cite("fam-alpha"), cite("fam-beta")], get trainingIndependence() { return "unverifiable"; } };
    for (const bad of [hidden, symbol, accessor]) {
      expect(checkProvenance([bad], ctx())).toMatchObject({ status: "refused", code: "refstd-provenance-invalid" });
    }
  });
});
