import { types } from "node:util";
import { canonicalBytes as json, parseCanonicalJsonObject as parse } from "../ontology-guardian/canonical.js";
import { readExtJudgeVerdictsBytes as read } from "./judge-ext-bytes.js";
import { EXT_JUDGE_VERDICTS_SCHEMA as verdict } from "./judge-ext.js";
import { projectRegisteredSeat as project } from "./judge-ext-identity.js";
import { parseExtJudgeRunManifest } from "./judge-ext-manifest.js";
import { EXT_JUDGE_RUN_MANIFEST_SCHEMA as schema, type ExtJudgeRunManifest } from "./judge-ext-manifest-types.js";
import type { ExtJudgeVerdictRecord } from "./judge-ext-record.js";
import type { Digest } from "./judge-ext-types.js";
import { checkKeys } from "./judge-verify-closed-base.js";

type R<T> = { ok: true; value: T } | { ok: false; code: string; reason: string };
export type ExtScope = Readonly<{ partition: string; claimLevel: string; budgetScopeId: string; diagnostic: boolean }>;
export type ExtRecord = Readonly<{ record: ExtJudgeVerdictRecord; sourceManifestDigest: Digest }>;
export type ExtEvidence = Readonly<{
  manifest: ExtJudgeRunManifest;
  rows: readonly Readonly<{ scope: ExtScope; entry: ExtRecord; fileSha256: Digest }>[];
}>;
export const ExtIndex = Symbol("ExtIndex");
export interface ExtIndex {
  readonly [ExtIndex]: true;
  readonly lookup: (scope: ExtScope, key: Digest) => ExtRecord | null;
}

class Refusal {
  constructor(readonly code: string) {}
}
const fail = (reason: string) => Object.freeze({ ok: false as const, code: "INVALID_JUDGE_EXT_" + reason, reason });
function need(cond: unknown, code: string): asserts cond {
  if (!cond) {
    throw new Refusal(code);
  }
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(Object.freeze(v)).forEach(freeze);
  }
  return v;
}
function safe(v: unknown): boolean {
  if (!v || typeof v !== "object") {
    return true;
  }
  if (types.isProxy(v)) {
    return false;
  }
  return Reflect.ownKeys(v).every((k) => safe(Object.getOwnPropertyDescriptor(v, k)?.value));
}
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === "string");

export function bindExtEvidence(bundle: unknown, registered: unknown): R<ExtEvidence> {
  try {
    need(safe(bundle) && safe(registered), "ORIGIN");
    const input = parse(json({ bundle, registered }));
    need(input.ok, "ORIGIN");
    const { manifest, files } = checkKeys(input.value.bundle, ["manifest", "files"], [], "bundle");
    const { seats, currencies, roundLabels } = checkKeys(input.value.registered, ["seats", "currencies", "roundLabels"], [], "registry");
    need(Array.isArray(files) && Array.isArray(seats) && strings(currencies) && strings(roundLabels), "ORIGIN");
    const h = checkKeys(manifest, ["schema"], Object.keys(Object(manifest)), "manifest");
    need(h.schema === schema, "VERSION");
    need(h.partition !== "discovery" && h.claimLevel !== "discovery" && h.partition !== "test", "CUSTODY");
    const seat = checkKeys(h.tieBreakerSeat, ["identity"], ["provider", "maker", "seatId"], "third seat");
    need(json(h.tieBreaker) === json(seat.identity), "IDENTITY");
    const parsed = parseExtJudgeRunManifest(h);
    const projections = seats.map(project);
    if (!parsed.ok) {
      return fail(parsed.reason.includes("INVALID_JUDGE_EXT_IDENTITY") ? "IDENTITY" : "ORIGIN");
    }
    const m = parsed.manifest;
    const rows: ExtEvidence["rows"][number][] = [];
    const unique = (id: unknown) => projections.filter((p) => p.ok && json(p.identity) === json(id)).length === 1;
    need(!projections.some((p) => !p.ok) && [...m.primarySeats, m.tieBreakerSeat].every((s) => unique(s.identity)), "IDENTITY");
    const expected = new Set(m.obligationMappings.map((o) => json([o.population, o.judgeKey])));
    need(expected.size === m.obligationMappings.length, "ORIGIN");
    for (const { budgetScopeId, primaryJudges, tieBreaker, files: pins } of m.evidenceGroups) {
      need(primaryJudges.every(unique) && (!tieBreaker || unique(tieBreaker)), "IDENTITY");
      need(m.budgetScopes.some((s) => s.budgetScopeId === budgetScopeId), "ORIGIN");
      for (const { population, fileSha256, semanticDigest } of pins) {
        const raw: unknown = files.shift();
        need(typeof raw === "string" && raw.endsWith("\n"), "ORIGIN");
        const body = parse(raw.slice(0, -1));
        need(!body.ok || body.value.schema === verdict, "VERSION");
        const f = read(raw, { currencies: new Set(currencies), roundLabels: new Set(roundLabels) });
        need(f.ok && fileSha256 === f.fileSha256 && semanticDigest === f.file.judgeDigest, "ORIGIN");
        need(json([primaryJudges, tieBreaker ?? null]) === json([f.file.primaryJudges, f.file.tieBreaker ?? null]), "IDENTITY");
        need(f.file.records.length > 0, "ORIGIN");
        const scope = { partition: m.partition, claimLevel: m.claimLevel, budgetScopeId, diagnostic: population === "diagnostic" };
        for (const record of f.file.records) {
          need(expected.delete(json([population, record.judgeKey])), "ORIGIN");
          rows.push({ scope, fileSha256, entry: { record, sourceManifestDigest: m.manifestDigest } });
        }
      }
    }
    need(files.length === 0 && expected.size === 0, "ORIGIN");
    return Object.freeze({ ok: true as const, value: freeze({ manifest: m, rows }) });
  } catch (err) {
    return fail(err instanceof Refusal ? err.code : "ORIGIN");
  }
}

export function lookupExtEvidence(index: ExtIndex, scope: ExtScope, key: Digest): ExtRecord | null {
  try {
    if (index[ExtIndex] !== true) {
      return null;
    }
    return index.lookup(scope, key) ?? null;
  } catch {
    return null;
  }
}
