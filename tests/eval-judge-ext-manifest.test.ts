import { expect, expectTypeOf, it } from "vitest";
import { canonicalFileBytes } from "../src/eval/judge-bundle-write.js";
import { parseExtJudgeRunManifest as parse } from "../src/eval/judge-ext-manifest.js";
import type { ExtJudgeRunManifest } from "../src/eval/judge-ext-manifest-types.js";
import { d, manifest } from "./eval-judge-ext-manifest-groups.test.js";

const schema = "INVALID_JUDGE_EXT_SCHEMA", identity = "INVALID_JUDGE_EXT_IDENTITY", digest = "INVALID_JUDGE_EXT_DIGEST";
type Result = { readonly ok: true; readonly manifest: ExtJudgeRunManifest } | { readonly ok: false; readonly reason: string };
it.each([manifest(), Buffer.from(canonicalFileBytes(manifest()))])("manifest_accepts_valid_object_and_bytes %#", (input) => expect(parse(input).ok).toBe(true));
expectTypeOf(parse).toEqualTypeOf<(value: unknown, auditCounts?: readonly number[]) => Result>();
it.each([Buffer.from(canonicalFileBytes(manifest((m) => { m.claimLevel = "discovery"; }))),
  manifest((m) => Object.assign(m, { claimLevel: "discovery", stubDigest: d("1"), cardDigest: null, datasetDigest: null }))])(
  "manifest_discovery_bytes_or_object %#", (input) => expect(parse(input)).toEqual({ ok: false, reason: schema }));
it("manifest_stale_digest", () => expect(parse({ ...manifest(), judgeConfigId: "x" })).toEqual({ ok: false, reason: digest }));
it.each<[string, string, NonNullable<Parameters<typeof manifest>[0]>]>([
  ["unknown", schema, (m) => Object.assign(m, { extra: 0 })], ["removed", schema, (m) => Object.assign(m, { primaryJudgeFileDigest: d("a") })],
  ["schema", schema, (m) => { m.schema = "engram.eval.judge-run-manifest/v1"; }], ["count", schema, (m) => { m.booleanTieBreakKeyCount = 0.5; }],
  ["registry_digest", digest, (m) => { m.deterministicRegistry.deterministicUnresolvedDigest = "bad"; }],
  ["registry_sha256", digest, (m) => { m.deterministicRegistry.deterministicUnresolvedSha256 = "bad"; }],
  ["envelope_provenance", schema, (m) => Object.assign(m, { inputCacheProvenance: [{ primaryJudgeFileSha256: d("a") }] })],
  ["envelope_unresolved", schema, (m) => Object.assign(m.unresolvedLedger, { a: { stage: "primary", status: "action_abstained" } })],
  ["envelope_primary_seat", identity, (m) => { m.primarySeats[0]!.identity.rubricVersion = "other"; }],
  ["tie_seat_rubric", identity, (m) => { m.tieBreakerSeat.identity.rubricVersion = "other"; }],
])("%s", (_name, reason, change) => expect(parse(manifest(change))).toEqual({ ok: false, reason }));
it.each([false, true])("manifest_primary_pairs group=%s", (group) => {
  for (const extra of [false, true]) expect(parse(manifest((m) => Object.assign(group ? m.evidenceGroups[0]! : m, {
    primaryJudges: extra ? [...m.primaryJudges, m.tieBreaker] : { ...m.primaryJudges } })))).toEqual({ ok: false, reason: identity });
});
const trap = () => { throw new Error("trap"); };
it.each([null, 42, "x", [], {}, { get schema() { throw Object.defineProperty(new Error(), "message", { get: trap }); } },
  { get schema() { throw new Proxy({}, { getPrototypeOf: trap }); } }])("manifest_hostile %#", (v) => expect(parse(v)).toEqual({ ok: false, reason: schema }));
