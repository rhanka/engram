// L13be (SPEC §1.1, §1.3, §5.3-§5.5, §12.4, §13.2): canonical byte reader and raw-file digest.
// Persisted bytes are RFC 8785 canonical JSON followed by exactly one LF. Duplicate members,
// BOM, pretty-printing and every other noncanonical form refuse because the canonical
// re-serialization of the parsed value differs from the persisted body. The terminating LF
// enters only the raw fileSha256, never the semantic judgeDigest (L13bd). The v1 citation
// schema is disjoint: this reader refuses it and never rewrites v1 bytes.
import { canonicalBytes, parseCanonicalJsonObject, sha256Hex } from "../ontology-guardian/canonical.js";
import type { Digest } from "../ontology-guardian/types.js";
import { EXT_JUDGE_VERDICTS_SCHEMA, parseExtJudgeVerdictsFile, type ExtJudgeVerdictsFile } from "./judge-ext.js";
import type { FieldCodec } from "./judge-ext-value.js";
export const V1_JUDGE_VERDICTS_SCHEMA = "engram.citation-validator.judge-verdicts/v1";
export type ExtJudgeVerdictsBytesResult =
  | { readonly ok: true; readonly file: ExtJudgeVerdictsFile; readonly fileSha256: Digest }
  | { readonly ok: false; readonly reason: string };
const fail = (reason: string): ExtJudgeVerdictsBytesResult => ({ ok: false, reason: `eval-judge-ext-bytes: ${reason}` });
const bomBytes = (bytes: Uint8Array): boolean =>
  bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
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
const decodeBytes = (input: string | Uint8Array): string => {
  if (typeof input === "string" && !wellFormed(input)) { throw new Error("invalid-unicode:lone-surrogate"); }
  if (typeof input === "string") { return input; }
  if (input instanceof Uint8Array) { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input); }
  throw new Error("persisted bytes must be a string or Uint8Array");
};
export function extJudgeFileSha256(input: string | Uint8Array): Digest { return sha256Hex(decodeBytes(input)); }
export function serializeExtJudgeVerdictsFile(file: ExtJudgeVerdictsFile): string { return `${canonicalBytes(file)}\n`; }
export function readExtJudgeVerdictsBytes(input: string | Uint8Array, codec: FieldCodec): ExtJudgeVerdictsBytesResult {
  if (input instanceof Uint8Array && bomBytes(input)) { return fail("UTF-8 BOM refused"); }
  let text: string;
  try { text = decodeBytes(input); } catch { return fail("persisted bytes must be well-formed UTF-8 text"); }
  if (text.startsWith("\uFEFF")) { return fail("UTF-8 BOM refused"); }
  if (!text.endsWith("\n") || text.endsWith("\n\n")) { return fail("persisted bytes must end with exactly one LF"); }
  const parsed = parseCanonicalJsonObject(text.slice(0, -1));
  if (!parsed.ok) { return fail(`bytes are not canonical JSON followed by exactly one LF: ${parsed.reason}`); }
  if (parsed.value.schema === V1_JUDGE_VERDICTS_SCHEMA) { return fail("v1 citation-verdicts schema refused: v1 and v1.1 schemas are disjoint"); }
  if (parsed.value.schema !== EXT_JUDGE_VERDICTS_SCHEMA) { return fail("schema must be engram.eval.judge-verdicts/v1.1"); }
  const result = parseExtJudgeVerdictsFile(parsed.value, codec);
  if (!result.ok) { return result; }
  return { ok: true, file: result.file, fileSha256: sha256Hex(text) };
}
