import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { deepFreeze } from "../ontology-profile.js";
import { scanJsonDuplicateKeys } from "../status-confidence/vocabulary-parse.js";
import { invalid } from "./annotations.js";
import { inspectEvidence, type ReviewRows } from "./evidence.js";

const id = z.string().min(1), digest = z.string().regex(/^[a-f0-9]{64}$/);
const scope = z.strictObject({
  tenant: id, dataset: id, model: id, ontologyEntry: id, revision: z.int().positive(), snapshot: id,
  nativeDigest: digest, manifestDigest: digest, bundleDigest: digest,
});
export type ReviewCoordinates = Readonly<z.infer<typeof scope>>;
export type ReviewHeader = Readonly<{ coordinates: ReviewCoordinates; decisionDigest: string; evidenceDigest: string }>;
export type ReviewReader = (coordinates: ReviewCoordinates, path: "review/decisions.json" | "review/evidence.json") =>
  { coordinates: ReviewCoordinates; bytes: Uint8Array } | undefined;

const decisionFile = z.array(z.strictObject({
  baselineId: id, targetId: id, beforeId: id.nullable(), afterId: id.nullable(),
  kind: z.enum(["add", "remove", "change", "replace"]), verdict: z.enum(["approve", "deny"]),
  status: z.enum(["active", "superseded"]),
}));
export type Decision = z.infer<typeof decisionFile>[number];
export type GapKey = Pick<Decision, "baselineId" | "targetId" | "beforeId" | "afterId">;

function decisionIndex(decisions: readonly Decision[]) {
  const key = (k: GapKey) => JSON.stringify([k.baselineId, k.targetId, k.beforeId, k.afterId]);
  const index = new Map<string, Set<string>>();
  for (const row of decisions) {
    if (row.status !== "active") continue;
    const k = key(row), pairs = index.get(k) ?? new Set<string>();
    pairs.add(row.kind + "/" + row.verdict);
    index.set(k, pairs);
  }
  return (subject: GapKey) => {
    const pairs = index.get(key(subject)) ?? new Set<string>();
    return { conflict: pairs.size > 1, replacementApproved: pairs.size === 1 && pairs.has("replace/approve") };
  };
}

function parse(bytes: Uint8Array): unknown {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return invalid(); }
  if (!scanJsonDuplicateKeys(text).ok) invalid();
  return JSON.parse(text);
}

/** The host authorizes this immutable header and verifies release equality before order 4. */
export function readReview(header: ReviewHeader, read: ReviewReader, rows: ReviewRows) {
  const parsed = scope.safeParse(header?.coordinates);
  if (!parsed.success) return invalid();
  const { decisionDigest, evidenceDigest } = header;
  const coordinates = Object.freeze(parsed.data);
  function pinned(path: Parameters<ReviewReader>[1], pin: string) {
    let asset: ReturnType<ReviewReader>;
    try { asset = read(coordinates, path); } catch { return invalid(); }
    if (!isDeepStrictEqual(asset?.coordinates, coordinates) || !(asset?.bytes instanceof Uint8Array)) return invalid();
    const bytes = Uint8Array.from(asset.bytes);
    if (createHash("sha256").update(bytes).digest("hex") !== pin) invalid();
    return bytes;
  }
  const left = pinned("review/decisions.json", decisionDigest);
  const right = pinned("review/evidence.json", evidenceDigest);
  const records = decisionFile.safeParse(parse(left));
  if (!records.success) return invalid();
  const decisions = deepFreeze(records.data);
  const evidence = inspectEvidence(parse(right), rows, coordinates.revision);
  return deepFreeze({ coordinates, decisionDigest, evidenceDigest, decisions, decisionFor: decisionIndex(decisions), ...evidence });
}
