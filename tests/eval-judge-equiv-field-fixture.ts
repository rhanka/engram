import { createHash } from "node:crypto";
import { expect } from "vitest";
import { JudgeEquivRefusal, type JudgeEquivRefusalCode } from "../src/eval/judge-equiv-closed.js";

export const source = "Intro. Zen paid. Acme raised. End.";
export const sourceSha256 = createHash("sha256").update(source).digest("hex");
export const cardDigest = "a".repeat(64);
export const codec = () => ({ currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["Series A"]) });
export const quote = (start: number, text: string) => ({ start, end: start + text.length, quote: text });
export const excerpt = (start: number, text: string) => ({ start, end: start + text.length, text });
export const fieldBinding = () => ({
  source, codec: codec(), loci: [
    { tx_locus_id: "C0#T0", clauses: [excerpt(7, "Zen paid.")], parsedQuotes: [] },
    { tx_locus_id: "C1#T0", clauses: [excerpt(17, "Acme raised.")], parsedQuotes: [
      { fieldPath: "investors[]", quote: quote(17, "Acme"), value: "Other" },
      { fieldPath: "buyer", quote: quote(22, "raised"), value: "Other" },
      { fieldPath: "buyer", quote: quote(18, "cme"), value: "Other" },
      { fieldPath: "buyer", quote: quote(17, "Acm"), value: "Other" },
      { fieldPath: "buyer", quote: quote(17, "Acme"), value: "Acme" },
    ] },
  ],
});
export const fieldPair = () => ({
  unitId: "buyer-1", eventPairUnitId: "pair-1", fieldPath: "buyer",
  ref: { value: "Zen", tx_locus_id: "C0#T0", quote: quote(7, "Zen") },
  pred: { value: "Acme", tx_locus_id: "C1#T0", quote: quote(17, "Acme") },
  sourceExcerpt: excerpt(7, "Zen paid. Acme raised."), cardExcerpt: "Check support.",
});
export const fieldInput = () => ({
  bindings: fieldBinding(), sourceSha256, cardDigest, registeredCardDigests: new Set([cardDigest]),
  pairs: [fieldPair()], unresolvedRows: [],
  judge: { model: "judge-1", rubricVersion: "r1", promptDigest: "b".repeat(64) },
});
export function expectRefusal(
  actual: unknown, reason: JudgeEquivRefusalCode, detail: {
    code?: string; conflicts?: readonly string[]; missing?: readonly string[]; subCause?: string;
  } = {},
) {
  expect(actual).toBeInstanceOf(JudgeEquivRefusal);
  expect(actual).toMatchObject({
    ok: false, reason, code: detail.code ?? "invalid_input", conflicts: detail.conflicts ?? [], missing: detail.missing ?? [],
  });
  expect((actual as JudgeEquivRefusal).subCause).toBe(detail.subCause);
}
