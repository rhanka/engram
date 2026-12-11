// EM-J3b fixr1 split (B1): closed parsing of one seat model's verdict text
// and the verdict-blind prompt bytes that elicit it. Anything malformed (bad
// JSON, wrong types, extra keys, side-inconsistent reasonCode) becomes a
// failed outcome with the closed malformed_output sub-cause: a production
// verdict is never fabricated from unparsable model text.
import { parseJsonFromLlmText } from "../llm-json-port.js";
import type { JudgePromptPayload, SeatCallOutcome } from "./judge-run-closed.js";
import type { JudgeReasonCode } from "./judge-types.js";

const SUPPORT_CODES: readonly JudgeReasonCode[] = ["verbatim-support", "paraphrase-support", "normalized-support"];
const REFUTE_CODES: readonly JudgeReasonCode[] = ["no-support", "contradicted", "wrong-source", "insufficient-context"];

/** The closed verdict schema the bridge prompt asks the seat model to emit. */
export const JUDGE_VERDICT_SCHEMA = "JSON object: {\"acceptable\": boolean, \"reasonCode\"?: string} or {\"abstained\": true}";

const malformedOutcome = (): SeatCallOutcome => ({ kind: "failed", subCause: "malformed_output" });

/** Parse one model verdict text closed: verdict, abstention, or a failed outcome. */
export function verdictOutcomeOfText(text: string): SeatCallOutcome {
  let parsed: unknown;
  try {
    parsed = parseJsonFromLlmText(text);
  } catch {
    return malformedOutcome();
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return malformedOutcome();
  }
  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 1 && keys[0] === "abstained" && record.abstained === true) {
    return { kind: "abstained" };
  }
  if (!keys.every((key) => key === "acceptable" || key === "reasonCode")) {
    return malformedOutcome();
  }
  if (typeof record.acceptable !== "boolean") {
    return malformedOutcome();
  }
  if (record.reasonCode === undefined) {
    return { kind: "verdict", acceptable: record.acceptable };
  }
  const allowed = record.acceptable ? SUPPORT_CODES : REFUTE_CODES;
  if (typeof record.reasonCode !== "string" || !allowed.includes(record.reasonCode as JudgeReasonCode)) {
    return malformedOutcome();
  }
  return { kind: "verdict", acceptable: record.acceptable, reasonCode: record.reasonCode as JudgeReasonCode };
}

/** Verdict-blind judge prompt bytes from the fixed payload (same builder for all seats). */
export function judgePromptText(payload: JudgePromptPayload): string {
  return [
    "You are a citation judge. Decide whether the quote supports the value for the field.",
    `fieldPath: ${payload.fieldPath}`,
    `value: ${payload.value}`,
    `quote: ${payload.quote}`,
    `sourceSha256: ${payload.sourceSha256}`,
    "Reply with JSON only.",
  ].join("\n");
}
