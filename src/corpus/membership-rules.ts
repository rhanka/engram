// Corpus membership rules: the closed vocabularies, the string discipline and the plan bindings of RULINGS-P11 §1-§4.
import { canonicalBytes } from "../ontology-guardian/canonical.js";

export class MembershipRowsError extends Error {
  constructor(readonly code: string, detail: string) {
    super(`${detail} [${code}]`);
    this.name = "MembershipRowsError";
  }
}

/** Closed for schema major 1 (RULINGS-P11 §2-§4): a new value needs a new contract revision from GraphLM. */
export const REVIEW_BASIS = ["deterministic", "llm-dual-judged", "human-reviewed", "unreviewed", "synthetic-fixture"] as const;
export const COVERAGE_STATUS = ["included", "excluded"] as const;
export const EXCLUSION_REASONS = ["plan-exclusion", "withdrawn", "parse-failure", "duplicate", "license", "out-of-scope"] as const;
/** RULINGS-P11 §2 allows synthetic-fixture in a fixture release only: the class of the release is carried, never inferred. */
export const RELEASE_CLASSES = ["fixture", "independent"] as const;
export type ReleaseClass = (typeof RELEASE_CLASSES)[number];
export type Row = Record<string, unknown>;
/** A membership whose (hyperedge_id, member_id) carries irreducible roles: reported, never thrown (spec GC:165). */
export type Unrepresentable = { hyperedge_id: string; member_id: string; roles: (string | null)[]; ordinals: (number | null)[] };
/** The fragment columns these projectors read: a P08 admitted fragment is structurally one of these. */
export interface FragmentInput {
  fragment_id: string; mode: string; producer: string; derivation_version: string; input_digest: string;
  pins: { grammar: string | null; prompt: string | null; config: string; profile: string }; payload: { extensions?: Record<string, unknown> };
  covered_ranges: readonly { sourceRef: string; startUtf8: number; endUtf8: number }[];
}
export interface HyperedgeInput {
  hyperedge_id: unknown; scope_ref: unknown; kind: unknown; membership_semantics: unknown; fragment_id: unknown; producer_hyperedge_id?: unknown;
  members: readonly { member_id: unknown; role?: unknown; ordinal?: unknown; evidence_id?: unknown }[];
}
/** The plan facts these projectors read: the family, the release class, the admitted digests and the plan's exclusions. */
export interface MembershipPlan {
  familyId: string; release: ReleaseClass; inputs: readonly { source_ref: string; raw_sha256: string }[]; exclusions?: readonly string[];
}
/** The P09 and P10 rows coverage joins by fragment: no count is declared here, every one is measured. */
export interface MembershipInputs {
  hyperedges?: readonly HyperedgeInput[]; review?: Readonly<Record<string, string>>; exclusionReasons?: Readonly<Record<string, string>>;
  assertions?: readonly Row[]; mentions?: readonly Row[]; entity_mappings?: readonly Row[];
}

export const fail = (code: string, detail: string): never => { throw new MembershipRowsError(`corpus-membership-${code}`, detail); };
const DIGEST = /^sha256:[0-9a-f]{64}$/, CONTROL = /\p{Cc}/u;
const STATUSES = new Set<string>(COVERAGE_STATUS), REASONS = new Set<string>(EXCLUSION_REASONS), REVIEWS = new Set<string>(REVIEW_BASIS), RELEASES = new Set<string>(RELEASE_CLASSES);
export const isDigest = (value: unknown): value is string => typeof value === "string" && DIGEST.test(value);
const bare = (value: unknown): value is string => typeof value === "string" && value !== "" && value.trim() === value && !CONTROL.test(value);
/** Every string is non-empty UTF-8 in NFC with no surrounding whitespace and no control character (RULINGS-P11, common rule). */
export const text = (value: unknown, field: string): string => (bare(value) && Buffer.from(value, "utf8").toString("utf8") === value
  && value === value.normalize("NFC") ? value : fail("invalid", `${field} is not a bare NFC string`));
export const optionalText = (value: unknown, field: string): string | null => (value === undefined || value === null ? null : text(value, field));
/** RULINGS-P11 §2 needs an ordinal only as declared evidence: absent stays null, present must be UInt32. */
export const ordinalOf = (value: unknown): number | null => (value === undefined || value === null ? null
  : typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 4294967295 ? value : fail("ordinal", `${String(value)} is not UInt32`));
export const pin = (value: unknown, field: string): string => (isDigest(value) ? value : fail("pin", `${field} is not a sha256 digest`));
export const optionalPin = (value: unknown, field: string): string | null => (value === undefined || value === null ? null : pin(value, field));
export const canonical = (value: unknown, field: string): string => {
  try { return canonicalBytes(value); } catch (cause) { return fail("extension", `${field}: ${String(cause)}`); }
};
/** Sort by the UTF-8 bytes of the canonical primary-key array, so a projection never inherits a declaration order. */
export const sorted = (rows: readonly Row[], primaryKey: readonly string[]): Row[] => {
  const key = (row: Row) => canonicalBytes(primaryKey.map((name) => row[name] ?? null)), bytes = (value: string) => Buffer.from(value, "utf8");
  return [...rows].sort((a, b) => Buffer.compare(bytes(key(a)), bytes(key(b))));
};

/** RULINGS-P11 §2: the class is a fact of the release being built, and the common string rule judges it before the set. */
export const releaseOf = (declared: unknown): ReleaseClass => {
  const value = text(declared, "release_class");
  return RELEASES.has(value) ? (value as ReleaseClass) : fail("release", `${value} is not a release classification`);
};
/** RULINGS-P11 §2: the basis is declared, checked against its companions, never NULL; an absent review is `unreviewed`.
 * `synthetic-fixture` needs the fixture release class, whatever else the release carries; no other basis is restricted by it. */
export function reviewBasisFor(declared: unknown, companions: { grammar: boolean; prompt: boolean }, release: ReleaseClass): (typeof REVIEW_BASIS)[number] {
  const basis = declared === undefined || declared === null ? "unreviewed" : text(declared, "review_basis");
  if (!REVIEWS.has(basis)) { fail("review-basis", `${basis} is not a review basis of contract 1`); }
  if (basis === "synthetic-fixture" && release !== "fixture") { fail("review-basis", "synthetic-fixture is a fixture-only basis"); }
  if (basis === "deterministic" && (!companions.grammar || companions.prompt)) { fail("review-basis", "deterministic needs grammar, not prompt"); }
  if (basis === "llm-dual-judged" && !companions.prompt) { fail("review-basis", "llm-dual-judged needs a prompt digest"); }
  return basis as (typeof REVIEW_BASIS)[number];
}
/** RULINGS-P11 §3: a plan admits a source under one measured digest, so a repeated source_ref must agree with every copy of it. */
export function checkPlanBindings(plan: MembershipPlan): void {
  const bound = new Map<string, string>();
  for (const { source_ref, raw_sha256 } of plan.inputs) {
    const known = bound.get(source_ref);
    if (known !== undefined && known !== raw_sha256) { fail("input-mismatch", `the plan binds ${source_ref} to ${known} and to ${raw_sha256}`); }
    bound.set(source_ref, raw_sha256);
  }
}
/** RULINGS-P11 §3: a fragment is admitted only for a source the plan admits, and its digest is that source's measured one.
 * The lookup is single-valued because `checkPlanBindings` refuses a plan that binds one source to two digests. */
export const planDigestOf = (plan: MembershipPlan, source_ref: string, fragment_id: string): string => {
  const input = plan.inputs.find((candidate) => candidate.source_ref === source_ref);
  return input === undefined ? fail("input-mismatch", `${fragment_id} names ${source_ref}, which the plan does not admit`) : input.raw_sha256;
};
/** RULINGS-P11 §4: plan-exclusion is the provenance of a listed source, so it is refused for every other source. */
export const exclusionReasonOf = (exclusions: readonly string[], declared: unknown, source_ref: string): string | null => {
  const listed = exclusions.includes(source_ref), reason = declared === undefined ? (listed ? "plan-exclusion" : null) : text(declared, "exclusion_reason");
  if (reason === "plan-exclusion" && !listed) { fail("exclusion-reason", `${source_ref} is not listed in the plan's exclusions`); }
  return reason === null || REASONS.has(reason) ? reason : fail("exclusion-reason", `${reason} is not an exclusion reason of contract 1`);
};
/** RULINGS-P11 §3-§4: the statuses are closed, and exclusion_reason is NULL if and only if the status is included. */
export function checkCoverageRows(rows: readonly Row[]): void {
  for (const row of rows) {
    const reason = row["exclusion_reason"], status = row["status"];
    const ok = typeof status === "string" && STATUSES.has(status) && (reason === null || (typeof reason === "string" && REASONS.has(reason)));
    if (!ok || (status === "included") !== (reason === null)) { fail("coverage", `${String(row["source_ref"])} mispairs its status`); }
  }
}
