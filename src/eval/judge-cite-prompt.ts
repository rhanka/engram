// L08b fixr1 (SPEC s5.1 J-CITE inputs; REVIEW-L08b B1/B2, MINOR 1): the fixed
// J-CITE v1 prompt contract. Four inputs — proposed value, canonical
// fieldPath, citation quote verbatim and a real source-context excerpt taken
// from the verified bundle snapshot identified by sourceSha256 — plus the
// rubric and the closed reply schema. The excerpt policy is part of the
// template bytes. judgeCitePromptDigest() sha256s the EFFECTIVE fixed bytes
// (transport system message, the schema framing meshTextJsonClient applies,
// then the template), so a change to the system prompt, the schema or the
// framing invalidates every pinned seat identity, not only a template edit.
import { SCRAP_EXTRACT_SYSTEM_PROMPT, scrapExtractUserMessage } from "../llm-mesh-core.js";
import { parseJsonFromLlmText } from "../llm-json-port.js";
import { sha256Hex } from "../ontology-guardian/canonical.js";
import type { JudgePromptPayload, SeatCallOutcome } from "./judge-run-closed.js";
import type { JudgeReasonCode } from "./judge-types.js";

/** The closed verdict schema the seat model is asked to emit (`reasonCode` optional, SPEC s5.1). */
export const JUDGE_VERDICT_SCHEMA = "JSON object: {\"acceptable\": boolean, \"reasonCode\"?: string} or {\"abstained\": true}";

/** Excerpt window applied each side of one verbatim quote occurrence. */
export const JUDGE_EXCERPT_RADIUS = 300;
/** Excerpt length when the quote does not occur verbatim in the snapshot text. */
export const JUDGE_EXCERPT_FALLBACK_CHARS = 600;
/** Literal excerpt when the bundle carries no text for a citation snapshot. */
export const JUDGE_EXCERPT_UNAVAILABLE = "unavailable-in-bundle";

const TEMPLATE_LINES: readonly string[] = [
  "You are a citation judge. Decide whether the citation quote, read with its source excerpt, supports the proposed value for the field.",
  "Judge type: J-CITE.",
  "Inputs: the proposed value, the canonical fieldPath, the citation quote verbatim, and the source excerpt taken from the frozen snapshot identified by sourceSha256.",
  "No card excerpt and no fifth input.",
  "Source excerpt policy: the frozen snapshot text identified by sourceSha256, its plainText when present and otherwise its jsonLdBlocks joined by newlines;"
    + ` when the quote occurs verbatim the excerpt is that occurrence widened by ${JUDGE_EXCERPT_RADIUS} characters each side, otherwise the first`
    + ` ${JUDGE_EXCERPT_FALLBACK_CHARS} characters; the literal ${JUDGE_EXCERPT_UNAVAILABLE} when the bundle carries no text for that snapshot.`,
  "Reply with JSON only: {\"acceptable\": boolean, \"reasonCode\"?: string} or {\"abstained\": true}.",
  "reasonCode is optional. When present with acceptable true: verbatim-support, paraphrase-support, or normalized-support.",
  "When present with acceptable false: no-support, contradicted, wrong-source, or insufficient-context.",
  "Tolerance: quote plus excerpt supporting the value is acceptable as paraphrase, normalised form, elided quote or an assembled value; another value,"
    + " another source record, a contradiction, an unsupported added fact or missing context is not.",
];

/** The fixed template bytes every J-CITE seat must be pinned to. */
export const JUDGE_CITE_PROMPT_TEMPLATE = TEMPLATE_LINES.join("\n");

/** The exact fixed request bytes the mesh transport sends for every J-CITE seat. */
export const JUDGE_CITE_PROMPT_CONTRACT = [
  SCRAP_EXTRACT_SYSTEM_PROMPT,
  scrapExtractUserMessage(JUDGE_VERDICT_SCHEMA, JUDGE_CITE_PROMPT_TEMPLATE),
].join("\n");

/** sha256 of the effective fixed request bytes; seats pin it as identity.promptDigest. */
export function judgeCitePromptDigest(): string {
  return sha256Hex(JUDGE_CITE_PROMPT_CONTRACT);
}

/** One source-context excerpt: a verbatim window of the frozen snapshot text (never the quote alone). */
export function judgeSourceExcerpt(text: string | null, quote: string): string {
  if (text === null || text.length === 0) {
    return JUDGE_EXCERPT_UNAVAILABLE;
  }
  const at = text.indexOf(quote);
  if (at < 0) {
    return text.slice(0, JUDGE_EXCERPT_FALLBACK_CHARS);
  }
  const start = Math.max(0, at - JUDGE_EXCERPT_RADIUS);
  const end = Math.min(text.length, at + quote.length + JUDGE_EXCERPT_RADIUS);
  return text.slice(start, end);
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

/** Build the verdict-blind J-CITE user prompt from the fixed per-unit payload (appended after the template). */
export function buildJudgeCitePrompt(payload: JudgePromptPayload): string {
  return [
    ...TEMPLATE_LINES,
    `value: ${payload.value}`,
    `fieldPath: ${payload.fieldPath}`,
    `quote: ${payload.quote}`,
    `sourceSha256: ${payload.sourceSha256}`,
    `source excerpt: ${payload.excerpt}`,
  ].join("\n");
}
