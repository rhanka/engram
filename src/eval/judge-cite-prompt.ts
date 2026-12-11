// L08b (SPEC s5.1 J-CITE inputs; conductor ruling 11/12 item 5): the fixed
// J-CITE v1 prompt bytes. Exactly four inputs — proposed value, canonical
// fieldPath, citation quote verbatim, and the source-context excerpt from
// the frozen snapshot identified by sourceSha256 —plus the judge rubric.
// No card excerpt and no fifth input. The excerpt policy (verbatim quote
// window from the frozen snapshot) is part of the hashed template bytes:
// judgeCitePromptDigest() binds the template, and the mesh port refuses any
// seat identity whose promptDigest differs (JUDGE_PROMPT_DIGEST_MISMATCH).
import { sha256Hex } from "../ontology-guardian/canonical.js";
import { parseJsonFromLlmText } from "../llm-json-port.js";
import type { JudgePromptPayload, SeatCallOutcome } from "./judge-run-closed.js";
import type { JudgeReasonCode } from "./judge-types.js";

/** The closed verdict schema the seat model is asked to emit. */
export const JUDGE_VERDICT_SCHEMA = "JSON object: {\"acceptable\": boolean, \"reasonCode\"?: string} or {\"abstained\": true}";

const TEMPLATE_LINES: readonly string[] = [
  "You are a citation judge. Decide whether the citation quote supports the proposed value for the field.",
  "Judge type: J-CITE.",
  "Inputs: the proposed value, the canonical fieldPath, the citation quote verbatim, and the source excerpt"
    + " from the frozen snapshot identified by sourceSha256. No card excerpt and no fifth input.",
  "Source excerpt policy: the verbatim quote window from the frozen source snapshot identified by sourceSha256.",
  "Reply with JSON only: {\"acceptable\": boolean, \"reasonCode\": string} or {\"abstained\": true}.",
  "reasonCode when acceptable is true: verbatim-support, paraphrase-support, or normalized-support.",
  "reasonCode when acceptable is false: no-support, contradicted, wrong-source, or insufficient-context.",
];

/** The fixed template bytes every J-CITE seat must be pinned to. */
export const JUDGE_CITE_PROMPT_TEMPLATE = TEMPLATE_LINES.join("\n");

/** sha256 of the fixed template bytes; seats pin it as identity.promptDigest. */
export function judgeCitePromptDigest(): string {
  return sha256Hex(JUDGE_CITE_PROMPT_TEMPLATE);
}

const SUPPORT_CODES: readonly JudgeReasonCode[] = ["verbatim-support", "paraphrase-support", "normalized-support"];
const REFUTE_CODES: readonly JudgeReasonCode[] = ["no-support", "contradicted", "wrong-source", "insufficient-context"];

/** Parse one model verdict text closed: verdict, abstention, or a failed outcome. */
export function verdictOutcomeOfText(text: string): SeatCallOutcome {
  let parsed: unknown;
  try {
    parsed = parseJsonFromLlmText(text);
  } catch {
    return { kind: "failed", subCause: "malformed_output" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { kind: "failed", subCause: "malformed_output" };
  }
  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 1 && keys[0] === "abstained" && record.abstained === true) {
    return { kind: "abstained" };
  }
  if (!keys.every((key) => key === "acceptable" || key === "reasonCode")) {
    return { kind: "failed", subCause: "malformed_output" };
  }
  if (typeof record.acceptable !== "boolean") {
    return { kind: "failed", subCause: "malformed_output" };
  }
  if (record.reasonCode === undefined) {
    return { kind: "verdict", acceptable: record.acceptable };
  }
  const allowed = record.acceptable ? SUPPORT_CODES : REFUTE_CODES;
  if (typeof record.reasonCode !== "string" || !allowed.includes(record.reasonCode as JudgeReasonCode)) {
    return { kind: "failed", subCause: "malformed_output" };
  }
  return { kind: "verdict", acceptable: record.acceptable, reasonCode: record.reasonCode as JudgeReasonCode };
}

/** Build the verdict-blind J-CITE prompt bytes from the fixed per-unit payload. */
export function buildJudgeCitePrompt(payload: JudgePromptPayload): string {
  return [
    ...TEMPLATE_LINES,
    `value: ${payload.value}`,
    `fieldPath: ${payload.fieldPath}`,
    `quote: ${payload.quote}`,
    `sourceSha256: ${payload.sourceSha256}`,
    `source excerpt: ${payload.quote}`,
  ].join("\n");
}
