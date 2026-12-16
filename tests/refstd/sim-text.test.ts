import { describe, expect, it } from "vitest";
import {
  checkReceiptNoText,
  checkTextSimilarity,
  type TextEntry,
} from "../../src/refstd/sim-text.js";

const STD_DEFS: readonly TextEntry[] = [
  {
    id: "STD-A-01",
    text: "A written instrument evidencing an agreement between two contracting entities for risk transfer.",
  },
  {
    id: "STD-A-02",
    text: "The unique identifier assigned by the issuing registry to track a submitted claim dossier.",
  },
];

describe("refstd N3 sim-text word runs (RED)", () => {
  it("flags a copied definition exceeding the allowed shared word run", () => {
    const core: readonly TextEntry[] = [
      {
        id: "core:AgreementDoc",
        text: "Record of an agreement between two contracting entities for risk transfer in a portfolio.",
      },
    ];
    const res = checkTextSimilarity(core, STD_DEFS, { maxWordRun: 5 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-similarity-unexplained");
      expect(res.receipt?.verdict).toBe("fail");
      expect(res.receipt?.counts.flaggedPairs).toBe(1);
      expect(res.receipt?.counts.maxRunObserved).toBeGreaterThan(5);
    }
  });

  it("passes independent core definitions with short incidental overlap", () => {
    const core: readonly TextEntry[] = [
      {
        id: "core:ContractNote",
        text: "Formal bilateral memorandum capturing mutually agreed coverage terms and obligations.",
      },
      {
        id: "core:ClaimRef",
        text: "Opaque local key identifying a reported loss event within the tenant ledger.",
      },
    ];
    const res = checkTextSimilarity(core, STD_DEFS, { maxWordRun: 5 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.receipt.verdict).toBe("pass");
      expect(res.value.receipt.counts.flaggedPairs).toBe(0);
      expect(res.value.annex).toHaveLength(0);
    }
  });

  it("excludes definition text from receipts and refuses text injected into a receipt", () => {
    const copied: readonly TextEntry[] = [
      {
        id: "core:Copy",
        text: "Unique identifier assigned by the issuing registry to track a dossier.",
      },
    ];
    const simRes = checkTextSimilarity(copied, STD_DEFS, { maxWordRun: 4 });
    expect(simRes.ok).toBe(false);
    if (!simRes.ok && simRes.receipt) {
      const serialized = JSON.stringify(simRes.receipt).toLowerCase();
      expect(serialized).not.toContain("issuing registry");
      expect(serialized).not.toContain("contracting entities");
      const cleanCheck = checkReceiptNoText(
        simRes.receipt,
        STD_DEFS.map((d) => d.text),
      );
      expect(cleanCheck.ok).toBe(true);
    }

    const leakedReceipt = {
      kind: "L3",
      verdict: "fail",
      detail: "Matched phrase: an agreement between two contracting entities for risk transfer",
    };
    const leakedRes = checkReceiptNoText(
      leakedReceipt,
      STD_DEFS.map((d) => d.text),
    );
    expect(leakedRes.ok).toBe(false);
    if (!leakedRes.ok) expect(leakedRes.code).toBe("refstd-receipt-text-forbidden");

    const proseFieldReceipt = {
      kind: "L3",
      verdict: "pass",
      definition: "Short note",
    };
    const fieldRes = checkReceiptNoText(proseFieldReceipt, []);
    expect(fieldRes.ok).toBe(false);
    if (!fieldRes.ok) expect(fieldRes.code).toBe("refstd-receipt-text-forbidden");
  });

  it("returns closed failures on invalid inputs without throwing", () => {
    const badLimit = checkTextSimilarity([], STD_DEFS, { maxWordRun: -1 });
    expect(badLimit.ok).toBe(false);
    if (!badLimit.ok) expect(badLimit.code).toBe("refstd-input-invalid");

    const badSurrogate = checkTextSimilarity(
      [{ id: "core:Bad", text: "broken \uD800 surrogate" }],
      STD_DEFS,
      { maxWordRun: 4 },
    );
    expect(badSurrogate.ok).toBe(false);
    if (!badSurrogate.ok) expect(badSurrogate.code).toBe("refstd-input-invalid");

    const badReceipt = checkReceiptNoText(null, []);
    expect(badReceipt.ok).toBe(false);
    if (!badReceipt.ok) expect(badReceipt.code).toBe("refstd-input-invalid");
  });
});
