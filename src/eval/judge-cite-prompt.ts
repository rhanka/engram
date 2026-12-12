// L08b fixr3 (SPEC s5.1 J-CITE inputs; REVIEW-L08b r3 B2; conductor ruling
// 12/12 01:29): the judge owns its system prompt and one complete fixed request
// template. `JUDGE_CITE_SYSTEM_PROMPT` is what the transport sends in its
// actual system slot, never folded into the user message, and
// `JUDGE_CITE_PROMPT_TEMPLATE` is the user message the seat reads — the rubric,
// then the closed input framing labels with their placeholders.
// `judgeCitePromptDigest()` sha256s the effective request: the actual system
// prompt, the schema framing and the complete user template.
// `buildJudgeCitePrompt()` renders through the same template, so a label edit, a
// label reorder or a new placeholder moves the digest and invalidates every
// pinned seat identity. The template is self-contained: it never reuses the
// scrap-extraction system prompt or its framing.
import { failCite } from "./judge-bundle-write.js";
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

/** The judge's own fixed system prompt: a judge role, never the extraction backend. */
export const JUDGE_CITE_SYSTEM_PROMPT = [
  "You are Engram's J-CITE citation judge.",
  "You judge one citation at a time: does the quote, read with its source excerpt, support the proposed value",
  "for the canonical fieldPath?",
  "Judge the citation only: never extract, propose, normalise or rewrite a value, and never judge anything",
  "outside the inputs below.",
  "Return only valid JSON matching the requested schema.",
].join(" ");

/** The closed input framing of one J-CITE request, in template order: label then payload member. */
export const JUDGE_CITE_INPUT_LABELS: readonly (readonly [string, keyof JudgePromptPayload])[] = [
  ["value", "value"],
  ["fieldPath", "fieldPath"],
  ["quote", "quote"],
  ["sourceSha256", "sourceSha256"],
  ["source excerpt", "excerpt"],
];

const RUBRIC_LINES: readonly string[] = [
  "You are a citation judge. Decide whether the citation quote, read with its source excerpt, supports the proposed value for the field.",
  "Judge type: J-CITE.",
  "Inputs: the proposed value, the canonical fieldPath, the citation quote verbatim, and the source excerpt taken from the frozen snapshot identified by sourceSha256.",
  "No card excerpt and no fifth input.",
  "Source excerpt policy: the frozen snapshot text identified by sourceSha256, its plainText when present, otherwise its jsonLdBlocks joined by newlines,"
    + " otherwise its sanitizedHtml projected to text;",
  ` when the quote occurs verbatim the excerpt is that occurrence widened by ${JUDGE_EXCERPT_RADIUS} characters each side,`
    + ` otherwise the first ${JUDGE_EXCERPT_FALLBACK_CHARS} characters; a snapshot that carries no text at all is refused before dispatch.`,
  "Reply with JSON only: {\"acceptable\": boolean, \"reasonCode\"?: string} or {\"abstained\": true}.",
  "reasonCode is optional. When present with acceptable true: verbatim-support, paraphrase-support, or normalized-support.",
  "When present with acceptable false: no-support, contradicted, wrong-source, or insufficient-context.",
  "Tolerance: quote plus excerpt supporting the value is acceptable as paraphrase, normalised form, elided quote or an assembled value; another value,"
    + " another source record, a contradiction, an unsupported added fact or missing context is not.",
];

/** The schema framing the mesh transport prepends to every judge user message (llm-mesh-core). */
const JUDGE_SCHEMA_FRAMING = `Schema: ${JUDGE_VERDICT_SCHEMA}`;

/**
 * The fixed user-message template the seat reads, placeholders included: the
 * rubric and the closed input framing, in order. The judge's own system prompt
 * is NOT folded in — it travels in the transport's system slot.
 */
export const JUDGE_CITE_PROMPT_TEMPLATE = [
  ...RUBRIC_LINES,
  "",
  ...JUDGE_CITE_INPUT_LABELS.map(([label]) => `${label}: {{${label}}}`),
].join("\n");

/**
 * The effective request the transport hands the seat: the actual system-slot
 * content, then the user slot's schema framing and message. The mesh transport
 * sends two message slots; the Claude projection collapses them with the same
 * blank line, so this one preimage is byte-identical to both.
 */
export function judgeCiteEffectiveRequest(systemPrompt: string, userMessage: string): string {
  return `${systemPrompt}\n\n${JUDGE_SCHEMA_FRAMING}\n\n${userMessage}`;
}

/**
 * The complete fixed request preimage: the actual system prompt the transport
 * sends, the transport's schema framing, then the full user template. Rendering
 * it with one unit's values yields exactly the bytes the seat receives, and
 * seats pin its sha256.
 */
export const JUDGE_CITE_PROMPT_CONTRACT = judgeCiteEffectiveRequest(JUDGE_CITE_SYSTEM_PROMPT, JUDGE_CITE_PROMPT_TEMPLATE);

const PLACEHOLDER_RE = /\{\{([^{}]+)\}\}/g;

/** sha256 of the effective request preimage; a framing edit cannot keep a pinned identity. */
export function judgeCitePromptDigest(): string {
  return sha256Hex(JUDGE_CITE_PROMPT_CONTRACT);
}

/** One source-context excerpt: a verbatim window of the frozen snapshot text (never the quote alone). */
export function judgeSourceExcerpt(text: string, quote: string): string {
  if (text.length === 0) {
    failCite("source_text_missing", "a source excerpt requires the frozen snapshot text of sourceSha256");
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

/**
 * Render the fixed user template for one unit. The transport puts this in the
 * user slot and `JUDGE_CITE_SYSTEM_PROMPT` in the system slot, so the effective
 * request is `judgeCiteEffectiveRequest(JUDGE_CITE_SYSTEM_PROMPT,
 * buildJudgeCitePrompt(payload))`: the digested contract rendered with the same
 * values. Substitution is single-pass: a payload value that looks like a
 * placeholder is never expanded.
 */
export function buildJudgeCitePrompt(payload: JudgePromptPayload): string {
  const values: Record<string, string> = {};
  for (const [label, member] of JUDGE_CITE_INPUT_LABELS) {
    values[label] = String(payload[member]);
  }
  return JUDGE_CITE_PROMPT_TEMPLATE.replace(PLACEHOLDER_RE, (whole: string, label: string) => {
    const value = values[label];
    return value === undefined ? failCite("prompt_template", `unknown input placeholder ${whole}`) : value;
  });
}
