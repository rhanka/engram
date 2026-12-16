// L13be (SPEC §1.1, §1.3, §5.3-§5.5, §12.4, §13.2): canonical byte reader and raw-file digest.
// Persisted bytes are RFC 8785 canonical JSON followed by one LF (LF enters only fileSha256).
// Both reader and raw-digest helper are never-throw and disjoint from the v1 citation schema.
import { canonicalBytes, parseCanonicalJsonObject, sha256Hex } from "../ontology-guardian/canonical.js";
import type { Digest } from "../ontology-guardian/types.js";
import { EXT_JUDGE_VERDICTS_SCHEMA, parseExtJudgeVerdictsFile, type ExtJudgeVerdictsFile } from "./judge-ext.js";
import type { FieldCodec } from "./judge-ext-value.js";
export const V1_JUDGE_VERDICTS_SCHEMA = "engram.citation-validator.judge-verdicts/v1";
export type ExtJudgeVerdictsBytesResult =
  | { readonly ok: true; readonly file: ExtJudgeVerdictsFile; readonly fileSha256: Digest }
  | { readonly ok: false; readonly reason: string };
export type ExtJudgeFileSha256Result = { readonly ok: true; readonly fileSha256: Digest } | { readonly ok: false; readonly reason: string };
const UTF8_FAIL = "persisted bytes must be well-formed UTF-8 text";
const fail = (reason: string): { readonly ok: false; readonly reason: string } => ({ ok: false, reason: `eval-judge-ext-bytes: ${reason}` });
const bomBytes = (b: Uint8Array): boolean => b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf;
const wellFormed = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) { return false; }
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) { return false; }
  }
  return true;
};
const decodeUtf8 = (input: unknown): string | null => {
  if (typeof input === "string") { return wellFormed(input) ? input : null; }
  if (input instanceof Uint8Array) { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input); }
  return null;
};
export function extJudgeFileSha256(input: string | Uint8Array): ExtJudgeFileSha256Result {
  try {
    const text = decodeUtf8(input);
    return text === null ? fail(UTF8_FAIL) : { ok: true, fileSha256: sha256Hex(text) };
  } catch { return fail(UTF8_FAIL); }
}
export function serializeExtJudgeVerdictsFile(file: ExtJudgeVerdictsFile): string { return `${canonicalBytes(file)}\n`; }
export function readExtJudgeVerdictsBytes(input: string | Uint8Array, codec: FieldCodec): ExtJudgeVerdictsBytesResult {
  try {
    if (input instanceof Uint8Array && bomBytes(input)) { return fail("UTF-8 BOM refused"); }
    const text = decodeUtf8(input);
    if (text === null) { return fail(UTF8_FAIL); }
    if (text.startsWith("\uFEFF")) { return fail("UTF-8 BOM refused"); }
    if (!text.endsWith("\n") || text.endsWith("\n\n")) { return fail("persisted bytes must end with exactly one LF"); }
    const parsed = parseCanonicalJsonObject(text.slice(0, -1));
    if (!parsed.ok) { return fail("bytes are not canonical JSON followed by exactly one LF"); }
    if (parsed.value.schema === V1_JUDGE_VERDICTS_SCHEMA) { return fail("v1 citation-verdicts schema refused: v1 and v1.1 schemas are disjoint"); }
    if (parsed.value.schema !== EXT_JUDGE_VERDICTS_SCHEMA) { return fail("schema must be engram.eval.judge-verdicts/v1.1"); }
    const result = parseExtJudgeVerdictsFile(parsed.value, codec);
    return result.ok ? { ok: true, file: result.file, fileSha256: sha256Hex(text) } : result;
  } catch { return fail(UTF8_FAIL); }
}
