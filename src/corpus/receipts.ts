// Corpus producer receipts: the closed v1 build/verify bodies and their digest domain (plan/11 P17; GC:232-238; PD-10).
// Construction only; the closed-body and cross-field rules live in receipt-rules.ts.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { digestFor } from "./identity.js";
export const BUILD_DOMAIN = "engram-corpus/build-receipt/v1", VERIFY_DOMAIN = "engram-corpus/verify-receipt/v1";
export const BUILD_SCHEMA = "engram_corpus_build_receipt_v1", VERIFY_SCHEMA = "engram_corpus_verify_receipt_v1";
export const TABLE_ROLES = ["sources", "renditions", "entities", "entity_mappings", "mentions", "assertions", "evidence",
  "assertion_evidence", "hyperedges", "hyperedge_members", "fragments", "coverage"] as const;
export const CHECK_KEYS = ["integrity", "joins", "authority", "coverage", "split", "rights"] as const;
export const SPLITS = ["train", "validation", "test"] as const;
export const SPLIT_COMPONENT_DOMAIN = "engram-corpus/split-component/v1";
export type ReceiptBody = Record<string, unknown> & { disposition: string; diagnostics: string[] };
export interface SealedReceipt { body: ReceiptBody; receipt_digest: string; }
export class ReceiptError extends Error { constructor(readonly code: string, readonly field: string, detail: string) { super(`${field}: ${detail} [${code}]`); this.name = "ReceiptError"; } }
/** The versioned boilerplate policy belongs to the contract owner and arrives as its own input, never as a source-plan
 * field (RULINGS §6.1): the receipt carries the identity read from the file and the sha256 of its exact bytes. Engram
 * holds no default identity and no content of its own for it, so a missing --policy is a refusal, never a pass. */
export const POLICY_SCHEMA = "graphlm_boilerplate_policy_v1";
export interface BoilerplatePolicy { policyId: string; version: number; sha256: string; }
export const coverageDigestOf = (rows: readonly Record<string, unknown>[]): string =>
  digestFor("engram-corpus/coverage/v1", [...rows].sort((a, b) => Buffer.compare(Buffer.from(canonicalBytes([a["source_ref"], a["fragment_id"]])), Buffer.from(canonicalBytes([b["source_ref"], b["fragment_id"]])))));
export const tableCountsOf = (tables: Readonly<Record<string, readonly unknown[]>>): Record<string, string> =>
  Object.fromEntries(TABLE_ROLES.map((r) => [r, String((tables[r] ?? []).length)]));
/** The closed build body: every field required, unobserved digests and counts null (GC:236). */
export function buildBody(build: string, patch: Partial<ReceiptBody>): ReceiptBody {
  return { schema: BUILD_SCHEMA, producer_build: build, scope_ref: null, purpose_ref: null, input_schema: null,
    policy_digest: null, field_view_digest: null, source_plan_digest: null, split_digest: null, input_sha256: null,
    fragment_catalog_digest: null, coverage_digest: null, release_id: null, template_pins: [], mapping_pins: [],
    table_counts: null, disposition: "refused", diagnostics: [], ...patch } as ReceiptBody;
}
/** The closed verify body; verify-split adds the contract owner's fields on top (RULINGS §6). */
export function verifyBody(build: string, patch: Partial<ReceiptBody>): ReceiptBody {
  const checks = Object.fromEntries(CHECK_KEYS.map((k) => [k, "unevaluated"]));
  return { schema: VERIFY_SCHEMA, verifier_build: build, scope_ref: null, purpose_ref: null, input_schema: null,
    plan_digest: null, input_sha256: null, fragment_catalog_digest: null, coverage_digest: null, template_pins: [],
    mapping_pins: [], expected_release_id: null, observed_release_id: null, profile_digest: null,
    logical_state_digest: null, checks, disposition: "refused", diagnostics: [], ...patch } as ReceiptBody;
}
export const receiptText = (r: SealedReceipt): string => JSON.stringify(r);
