import { describe, expect, it } from "vitest";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { checkStructSimilarity } from "../../src/refstd/sim-struct.js";
import { checkReceiptNoText, checkTextSimilarity } from "../../src/refstd/sim-text.js";
import { compareCoreRederivation, type WriterOutput } from "../../src/refstd/rederive.js";

const NS = "urn:example:std-a";
const REF: DeclarationRecord[] = [
  { kind: "type", path: `T{${NS}}Dossier`, content: "element-only", datatype: "" },
  { kind: "compositor", path: `T{${NS}}Dossier/1`, model: "sequence", min: 1, max: 1 },
  { kind: "element", path: `T{${NS}}Dossier/1/1`, name: `{${NS}}id`, min: 1, max: 1, type: "token", nillable: false, default: null, fixed: null },
  { kind: "element", path: `T{${NS}}Dossier/1/2`, name: `{${NS}}quorumLedger`, min: 0, max: 1, type: `T{${NS}}Dossier/1/2/type`, nillable: false, default: null, fixed: null },
  { kind: "type", path: `T{${NS}}Dossier/1/2/type`, content: "element-only", datatype: "" },
  { kind: "compositor", path: `T{${NS}}Dossier/1/2/type/1`, model: "sequence", min: 1, max: 1 },
  { kind: "element", path: `T{${NS}}Dossier/1/2/type/1/1`, name: `{${NS}}syndicateShare`, min: 1, max: 1, type: "decimal", nillable: false, default: null, fixed: null },
];
const LIM = { maxRareTokenOverlap: 0, maxEdgeOverlap: 0 };
const STD = "agreement between two contracting entities for risk transfer";

function expectInvalid(res: { readonly ok: boolean; readonly code?: string }): void {
  expect(res.ok).toBe(false);
  if (!res.ok) expect(res.code).toBe("refstd-input-invalid");
}
function expectForbidden(res: { readonly ok: boolean; readonly code?: string }): void {
  expect(res.ok).toBe(false);
  if (!res.ok) expect(res.code).toBe("refstd-receipt-text-forbidden");
}
function withThrowingKey(obj: object, key: string): object {
  Object.defineProperty(obj, key, { enumerable: true, get(): never { throw new Error("hostile getter"); } });
  return obj;
}
function circular(extra: Record<string, unknown>): Record<string, unknown> {
  const obj: Record<string, unknown> = { ...extra };
  obj["self"] = obj;
  return obj;
}

describe("refstd N3 fixr1 item 1: rare token rarity from reference only", () => {
  it("flags a rare standard token copied into two core elements", () => {
    const res = checkStructSimilarity(
      [
        { id: "c1", name: "CoreA", tokens: ["syndicate"] },
        { id: "c2", name: "CoreB", tokens: ["syndicate"] },
      ],
      [],
      REF,
      LIM,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-similarity-unexplained");
      expect(res.receipt?.counts.rareTokenOverlaps).toBe(1);
    }
  });
});

describe("refstd N3 fixr1 item 2: closed results, never throw", () => {
  it("checkStructSimilarity rejects a BigInt extra on a core element", () => {
    expectInvalid(checkStructSimilarity([{ id: "c1", name: "N", extra: 1n } as never], [], REF, LIM));
  });
  it("checkStructSimilarity rejects a circular extra on a core element", () => {
    expectInvalid(checkStructSimilarity([circular({ id: "c1", name: "N" })] as never, [], REF, LIM));
  });
  it("checkStructSimilarity rejects a throwing getter on a core element", () => {
    expectInvalid(checkStructSimilarity([withThrowingKey({ name: "N" }, "id")] as never, [], REF, LIM));
  });
  it("checkStructSimilarity rejects a BigInt extra on limits", () => {
    expectInvalid(checkStructSimilarity([], [], REF, { ...LIM, extra: 1n } as never));
  });
  it("checkTextSimilarity rejects a BigInt extra on an entry", () => {
    expectInvalid(checkTextSimilarity([{ id: "a", text: "hello world", extra: 1n } as never], [], { maxWordRun: 4 }));
  });
  it("checkTextSimilarity rejects a circular extra on an entry", () => {
    expectInvalid(checkTextSimilarity([circular({ id: "a", text: "hello world" })] as never, [], { maxWordRun: 4 }));
  });
  it("checkTextSimilarity rejects a throwing getter on an entry", () => {
    expectInvalid(checkTextSimilarity([withThrowingKey({ id: "a" }, "text")] as never, [], { maxWordRun: 4 }));
  });
  it("checkTextSimilarity rejects a BigInt extra on limits", () => {
    expectInvalid(checkTextSimilarity([], [], { maxWordRun: 4, extra: 1n } as never));
  });
  it("checkReceiptNoText rejects a BigInt extra in the receipt", () => {
    expectInvalid(checkReceiptNoText({ kind: "L3", extra: 1n }, []));
  });
  it("checkReceiptNoText rejects a circular receipt", () => {
    expectInvalid(checkReceiptNoText(circular({ kind: "L3" }), []));
  });
  it("checkReceiptNoText rejects a throwing getter in the receipt", () => {
    expectInvalid(checkReceiptNoText(withThrowingKey({ kind: "L3" }, "detail"), []));
  });
  it("compareCoreRederivation rejects a BigInt extra on a writer", () => {
    const w = { writerId: "w1", modelFamily: "Alpha", matchedRefIds: [], extra: 1n } as never;
    expectInvalid(compareCoreRederivation(w, { writerId: "w2", modelFamily: "Beta", matchedRefIds: [] }));
  });
  it("compareCoreRederivation rejects a circular extra on a writer", () => {
    const w = circular({ writerId: "w1", modelFamily: "Alpha", matchedRefIds: [] }) as never;
    expectInvalid(compareCoreRederivation(w, { writerId: "w2", modelFamily: "Beta", matchedRefIds: [] }));
  });
  it("compareCoreRederivation rejects a throwing getter on a writer", () => {
    const w = withThrowingKey({ modelFamily: "Alpha", matchedRefIds: [] }, "writerId") as never;
    expectInvalid(compareCoreRederivation(w, { writerId: "w2", modelFamily: "Beta", matchedRefIds: [] }));
  });
});

describe("refstd N3 fixr1 item 3: checkReceiptNoText forbidden keys and keys", () => {
  it("refuses an array value under a forbidden text key", () => {
    expectForbidden(checkReceiptNoText({ kind: "L3", definition: ["Copied note"] }, []));
  });
  it("refuses a nested object value under a forbidden text key", () => {
    expectForbidden(checkReceiptNoText({ kind: "L3", definition: { note: "Copied note" } }, []));
  });
  it("refuses a long source phrase used as an object key", () => {
    expectForbidden(checkReceiptNoText({ kind: "L3", [STD]: 1 }, [`An instrument for ${STD} purposes.`]));
  });
});

describe("refstd N3 fixr1 item 4: rederive trim validation", () => {
  const other: WriterOutput = { writerId: "w2", modelFamily: "Beta", matchedRefIds: [] };
  it("compareCoreRederivation rejects a whitespace-only writerId", () => {
    expectInvalid(compareCoreRederivation({ writerId: "   ", modelFamily: "Alpha", matchedRefIds: [] }, other));
  });
  it("compareCoreRederivation rejects a whitespace-only matchedRefId", () => {
    expectInvalid(compareCoreRederivation({ writerId: "w1", modelFamily: "Alpha", matchedRefIds: ["  "] }, other));
  });
});
