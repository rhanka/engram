// L13bd (SPEC §1.3-§1.4, §5.3-§5.5, §12.4, §13.2): closed extension file envelope — header
// cardinality and ordering, record membership, record-key ordering and the semantic file digest
// (the §5.4 preimages via digestOfPreimage, never the v1 judgeFileDigest helper). The canonical
// byte reader (trailing LF, duplicate members) is L13be; this parser consumes parsed JSON values.
// The codec inventories are caller-supplied registered inputs (D1 B); no tenant value is pinned.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { compareExtJudgeIdentity, parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { compareCodeUnitStrings } from "./judge-ext-order.js";
import { parseExtJudgeVerdictRecord, type ExtJudgeVerdictRecord } from "./judge-ext-record.js";
import type { FieldCodec } from "./judge-ext-value.js";
import type { Digest, ExtJudgeIdentity, PrimaryJudges } from "./judge-ext-types.js";
export const EXT_JUDGE_VERDICTS_SCHEMA = "engram.eval.judge-verdicts/v1.1";
export interface ExtJudgeVerdictsFile {
  readonly schema: "engram.eval.judge-verdicts/v1.1";
  readonly primaryJudges: PrimaryJudges;
  readonly tieBreaker?: ExtJudgeIdentity;
  readonly records: readonly ExtJudgeVerdictRecord[];
  readonly judgeDigest: Digest;
}
export type ExtJudgeVerdictsFileResult = { readonly ok: true; readonly file: ExtJudgeVerdictsFile } | { readonly ok: false; readonly reason: string };
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const ENV_KEYS = ["schema", "primaryJudges", "tieBreaker", "records", "judgeDigest"], ENV_REQ = ["schema", "primaryJudges", "records", "judgeDigest"], CODEC_KEYS = ["currencies", "roundLabels"];
const dataEnum = (v: object, k: string | symbol): boolean => { const d = Object.getOwnPropertyDescriptor(v, k); return d !== undefined && "value" in d && d.enumerable === true; };
const exactData = (value: unknown, allowed: readonly string[], required: readonly string[]): value is Record<string, unknown> =>
  isPlain(value) && required.every((k) => Object.hasOwn(value, k)) && Reflect.ownKeys(value).every((k) => typeof k === "string" && allowed.includes(k) && dataEnum(value, k));
const denseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype &&
  Reflect.ownKeys(value).every((k) => k === "length" || (typeof k === "string" && /^(0|[1-9]\d*)$/.test(k) && Number(k) < value.length && dataEnum(value, k))) &&
  Array.from({ length: value.length }, (_, i) => i).every((i) => Object.hasOwn(value, String(i)));
const fail = (reason: string): ExtJudgeVerdictsFileResult => ({ ok: false, reason: `eval-judge-ext: ${reason}` });
const ok = (file: ExtJudgeVerdictsFile): ExtJudgeVerdictsFileResult => ({ ok: true, file: Object.freeze(file) });
const sameIdentity = (x: ExtJudgeIdentity, y: ExtJudgeIdentity): boolean =>
  x.model === y.model && x.promptDigest === y.promptDigest && x.rubricVersion === y.rubricVersion && x.modelVersion === y.modelVersion;
const isCodec = (value: unknown): value is FieldCodec =>
  exactData(value, CODEC_KEYS, CODEC_KEYS) && value.currencies instanceof Set && value.roundLabels instanceof Set;
export function extJudgeFileDigest(primaryJudges: PrimaryJudges, tieBreaker: ExtJudgeIdentity | undefined,
  records: readonly ExtJudgeVerdictRecord[]): Digest {
  if (tieBreaker === undefined) { return digestOfPreimage({ primaryJudges: [...primaryJudges], records: [...records] }); }
  return digestOfPreimage({ primaryJudges: [...primaryJudges], tieBreaker, records: [...records] });
}
export function parseExtJudgeVerdictsFile(value: unknown, codec: FieldCodec): ExtJudgeVerdictsFileResult {
  try {
    if (!exactData(value, ENV_KEYS, ENV_REQ)) { return fail("file must be a closed envelope {schema, primaryJudges, tieBreaker?, records, judgeDigest}"); }
    if (value.schema !== EXT_JUDGE_VERDICTS_SCHEMA) { return fail("schema must be engram.eval.judge-verdicts/v1.1"); }
    const judgeDigest = value.judgeDigest;
    if (!isDigest(judgeDigest)) { return fail("judgeDigest must be 64 lowercase hexadecimal digits"); }
    if (!isCodec(codec)) { return fail("registered field codec {currencies, roundLabels} inventories are required"); }
    const rawPrimaries = value.primaryJudges;
    if (!denseArray(rawPrimaries) || rawPrimaries.length !== 2) { return fail("primaryJudges must hold exactly two identities"); }
    const parsed0 = parseExtJudgeIdentity(rawPrimaries[0]);
    if (!parsed0.ok) { return parsed0; }
    const parsed1 = parseExtJudgeIdentity(rawPrimaries[1]);
    if (!parsed1.ok) { return parsed1; }
    const primaries: PrimaryJudges = Object.freeze([parsed0.identity, parsed1.identity]);
    if (parsed0.identity.model === parsed1.identity.model) { return fail("primary judge models must differ"); }
    if (compareExtJudgeIdentity(parsed0.identity, parsed1.identity) >= 0) { return fail("primaryJudges must be strictly sorted and distinct"); }
    let tieBreaker: ExtJudgeIdentity | undefined;
    if (Object.hasOwn(value, "tieBreaker")) {
      const parsedTie = parseExtJudgeIdentity(value.tieBreaker);
      if (!parsedTie.ok) { return parsedTie; }
      if (parsedTie.identity.model === primaries[0].model || parsedTie.identity.model === primaries[1].model) {
        return fail("tieBreaker identity must be distinct from both primary identities");
      }
      tieBreaker = parsedTie.identity;
    }
    const rawRecords = value.records;
    if (!denseArray(rawRecords)) { return fail("records must be an array"); }
    const records: ExtJudgeVerdictRecord[] = [];
    for (let i = 0; i < rawRecords.length; i += 1) {
      const parsed = parseExtJudgeVerdictRecord(rawRecords[i], codec);
      if (!parsed.ok) { return parsed; }
      records.push(parsed.record);
    }
    const headers: readonly ExtJudgeIdentity[] = tieBreaker === undefined ? primaries : [...primaries, tieBreaker];
    for (let i = 0; i < records.length; i += 1) {
      if (i > 0 && compareCodeUnitStrings(records[i - 1]!.judgeKey, records[i]!.judgeKey) >= 0) { return fail("records must be strictly ascending by judgeKey"); }
      const matches = headers.filter((header) => sameIdentity(header, records[i]!.judge)).length;
      if (matches !== 1) { return fail("every record judge must match exactly one header identity"); }
    }
    const expected = extJudgeFileDigest(primaries, tieBreaker, records);
    if (expected !== judgeDigest) { return fail("judgeDigest does not recompute from the parsed envelope"); }
    const frozenRecords = Object.freeze(records);
    if (tieBreaker === undefined) { return ok({ schema: EXT_JUDGE_VERDICTS_SCHEMA, primaryJudges: primaries, records: frozenRecords, judgeDigest }); }
    return ok({ schema: EXT_JUDGE_VERDICTS_SCHEMA, primaryJudges: primaries, tieBreaker, records: frozenRecords, judgeDigest });
  } catch { return fail("malformed extension file envelope"); }
}
