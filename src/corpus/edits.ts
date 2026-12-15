// Edit projection (plan/11 C01; GC:134, GC:140-146, GC:153, GC:386): the pinned backend template authority and single-valued slot replacement over assertion rows.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { semanticProfileDigest } from "../ontology-guardian/digests.js";
import type { Sha256Digest } from "../metamodel-contracts.js";
import { parseStrictJson, slotKeyFor } from "./identity.js";
export const BACKEND_LINEAGE = "engram" as const;
export const BACKEND_TEMPLATE_ID = "engram.corpus-backend" as const;
export const BACKEND_TEMPLATE_VERSION = "1.0.0" as const;
export const BACKEND_PREDICATE = "default_backend" as const;
export const BACKEND_TEMPLATE_DIGEST = "sha256:53c669317012318f5a2dcb590dafdd1984620273786a60f472a978e4f100ab2d" as const;
export const BACKEND_TEMPLATE_PREIMAGE = '{"id":"engram.corpus-backend","lineage":"engram","metamodel_version":"engram.metamodel/v1","node_types":{"Function":{}},"relation_types":{"default_backend":{"cardinality":{"out":{"max":1,"min":0}},"requires_evidence":true,"source_types":["Function"],"target_types":["Function"]}},"version":"1.0.0"}' as const;
export class EditError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "EditError"; }
}
function refuse(code: string, detail: string): never { throw new EditError(`corpus-edit-${code}`, detail); }
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exactKeys = (v: Record<string, unknown>, keys: readonly string[]): boolean =>
  Reflect.ownKeys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
/** The boundary is plain data: every member is read once, and hidden, symbol, exotic or cyclic members are refused before any field is validated. */
function snapshot(code: string, value: unknown, depth = 0): unknown {
  if (depth > 32) refuse(code, "input is nested too deeply or cyclic");
  if (!Array.isArray(value)) {
    if (!record(value)) return value;
    if (Reflect.ownKeys(value).length !== Object.keys(value).length || ![null, Object.prototype].includes(Object.getPrototypeOf(value)))
      refuse(code, "expected a plain record of its own enumerable members");
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshot(code, item, depth + 1)]));
  }
  if (Object.keys(value).length !== value.length || Object.keys(value).some((key, index) => key !== `${index}`) ||
    Reflect.ownKeys(value).length !== Object.keys(value).length + 1) refuse(code, "arrays must be dense without extra members");
  return value.map((item) => snapshot(code, item, depth + 1));
}
export interface BackendTemplatePin { readonly lineage: typeof BACKEND_LINEAGE; readonly templateId: typeof BACKEND_TEMPLATE_ID;
  readonly templateVersion: typeof BACKEND_TEMPLATE_VERSION; readonly templateDigestSha256: Sha256Digest; readonly singleValued: readonly [typeof BACKEND_PREDICATE]; }
const freezePin = (): BackendTemplatePin => Object.freeze({
  lineage: BACKEND_LINEAGE, templateId: BACKEND_TEMPLATE_ID, templateVersion: BACKEND_TEMPLATE_VERSION, templateDigestSha256: BACKEND_TEMPLATE_DIGEST,
  singleValued: Object.freeze([BACKEND_PREDICATE] as const) });
/** The pin is data at a trust boundary: only the exact GC:140 pin validates, whatever the caller claims. */
export function validateBackendPin(pin: unknown): BackendTemplatePin {
  const own = snapshot("bad-pin", pin);
  if (!record(own) || !exactKeys(own, ["lineage", "templateId", "templateVersion", "templateDigestSha256", "singleValued"]))
    refuse("bad-pin", "expected the exact backend template pin");
  const single = own["singleValued"], pinned = own["lineage"] !== BACKEND_LINEAGE || own["templateId"] !== BACKEND_TEMPLATE_ID ||
    own["templateVersion"] !== BACKEND_TEMPLATE_VERSION || own["templateDigestSha256"] !== BACKEND_TEMPLATE_DIGEST;
  if (pinned || !Array.isArray(single) || single.length !== 1 || single[0] !== BACKEND_PREDICATE)
    refuse("bad-pin", "the pin does not name engram/engram.corpus-backend@1.0.0 at its pinned digest");
  return freezePin();
}
function templateShape(doc: Record<string, unknown>): void {
  const bad = (detail: string): never => refuse("bad-template", detail);
  if (!exactKeys(doc, ["id", "lineage", "metamodel_version", "node_types", "relation_types", "version"]))
    bad("template carries unexpected or missing members");
  for (const key of ["id", "lineage", "metamodel_version", "version"]) if (!text(doc[key])) bad(`${key} must be a nonempty string`);
  if (doc["id"] !== BACKEND_TEMPLATE_ID || doc["lineage"] !== BACKEND_LINEAGE ||
    doc["metamodel_version"] !== "engram.metamodel/v1" || doc["version"] !== BACKEND_TEMPLATE_VERSION)
    bad("template does not name engram/engram.corpus-backend@1.0.0");
  const nodes = doc["node_types"], relations = doc["relation_types"],
    rel = (record(relations) ? relations[BACKEND_PREDICATE] : null) as Record<string, unknown> | null;
  const cardinality = rel === null ? null : rel["cardinality"], out = record(cardinality) ? cardinality["out"] : null;
  if (!record(nodes) || !exactKeys(nodes, ["Function"]) || !record(nodes["Function"])) bad("node_types must declare exactly the Function type");
  if (!record(rel) || !exactKeys(rel, ["cardinality", "requires_evidence", "source_types", "target_types"]))
    bad("default_backend carries unexpected or missing members");
  if (!record(out) || !exactKeys(out, ["max", "min"]) || out["max"] !== 1 || out["min"] !== 0) bad("default_backend must declare outgoing cardinality min 0 and max 1");
  if (rel === null || rel["requires_evidence"] !== true) bad("default_backend must require evidence");
  for (const key of ["source_types", "target_types"]) { const endpoints = rel === null ? null : rel[key];
    if (!Array.isArray(endpoints) || endpoints.length !== 1 || endpoints[0] !== "Function") bad(`${key} must name exactly the declared Function type`); }
}
/** Validate the authored template document (text or value) at the pinned semantic digest (GC:140, GC:143). */
export function validateBackendTemplate(input: unknown): BackendTemplatePin {
  let authored: unknown = input;
  if (typeof input === "string") try { authored = parseStrictJson(input); } catch { refuse("bad-template", "template is not strict JSON"); }
  const doc = snapshot("bad-template", authored);
  if (!record(doc)) refuse("bad-template", "template must be a JSON object");
  templateShape(doc);
  let digest: string;
  try { digest = semanticProfileDigest(doc); } catch { return refuse("bad-template", "template is not JSON data"); }
  if (digest !== BACKEND_TEMPLATE_DIGEST) refuse("template-digest", "semantic digest differs from the pinned GC:143 digest");
  if (canonicalBytes(doc) !== BACKEND_TEMPLATE_PREIMAGE) refuse("template-preimage", "canonical bytes differ from the exact GC:143 preimage");
  return freezePin();
}
export interface SlotAssertionRow { assertion_id: string; fact_key: string; slot_key: string | null; scope_ref: string;
  subject_id: string; predicate: string; [member: string]: unknown; }
export interface SlotReplacement {
  assertion_id: string; expected_predecessor_assertion_id: string | null; withdraw_assertion_ids?: readonly string[];
}
export interface EditDirective { withdraw_assertion_ids?: readonly string[]; replacements?: readonly SlotReplacement[] }
export interface EditProjection { eligible: SlotAssertionRow[]; withdrawn_assertion_ids: string[]; applied_replacement_assertion_ids: string[]; }
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const idsOk = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every((id) => text(id)));
const itemOk = (v: unknown): boolean => record(v) && text(v["assertion_id"]) && (v["expected_predecessor_assertion_id"] === null || text(v["expected_predecessor_assertion_id"])) && idsOk(v["withdraw_assertion_ids"]);
const directiveOk = (v: unknown): boolean => record(v) && idsOk(v["withdraw_assertion_ids"]) && (v["replacements"] === undefined || (Array.isArray(v["replacements"]) && v["replacements"].every(itemOk)));
/** Eligible rows after express withdrawals and slot replacements (GC:153). A slot carries one fact; a replacement needs its expected predecessor in the same slot, expressly withdrawn. Additive predicates (null slot) are never replaced and always coexist. */
export function projectEdits(inputRows: readonly SlotAssertionRow[], pin: BackendTemplatePin, inputDirective: EditDirective = {}): EditProjection {
  const validPin = validateBackendPin(pin), rows = snapshot("bad-row", inputRows) as readonly SlotAssertionRow[],
    directive = snapshot("bad-directive", inputDirective) as EditDirective, byId = new Map<string, SlotAssertionRow>();
  if (!Array.isArray(inputRows)) refuse("bad-row", "the projected rows must be a dense list");
  if (!directiveOk(directive)) refuse("bad-directive", "the edit directive must carry a withdrawal list and well-formed replacements");
  for (const row of rows) {
    if (!record(row) || !text(row.assertion_id) || !text(row.fact_key) || !text(row.scope_ref) ||
      !text(row.subject_id) || !text(row.predicate) || !(row.slot_key === null || text(row.slot_key)))
      refuse("bad-row", "an assertion row lacks its identity fields");
    if (validPin.singleValued.includes(row.predicate as typeof BACKEND_PREDICATE) !== (row.slot_key !== null))
      refuse("slot-predicate", `${row.assertion_id} carries a slot the pin does not declare, or lacks its declared slot`);
    if (row.slot_key !== null && row.slot_key !== slotKeyFor(row.predicate, [...validPin.singleValued], row.scope_ref, row.subject_id,
      Array.isArray(row["qualifiers"]) ? row["qualifiers"] : []))
      refuse("slot-identity", `${row.assertion_id} does not carry the canonical slot of ${row.subject_id}/${row.predicate}`);
    const held = byId.get(row.assertion_id);
    if (held !== undefined) {
      let same = false;
      try { same = canonicalBytes(held) === canonicalBytes(row); } catch { same = false; }
      if (!same) refuse("duplicate-key", `${row.assertion_id} is projected with different content`);
    } else byId.set(row.assertion_id, row);
  }
  const withdrawn = new Set<string>(directive.withdraw_assertion_ids ?? []), applied: string[] = [], replaced = new Set<string>();
  for (const replacement of directive.replacements ?? []) {
    const row = byId.get(replacement.assertion_id);
    if (row === undefined) refuse("unknown-row", `replacement ${replacement.assertion_id} is not projected`);
    if (replaced.has(row.assertion_id)) refuse("duplicate-replacement", `${row.assertion_id} is replaced twice`);
    if (row.slot_key === null) refuse("replacement-slot", `${row.assertion_id} is additive and cannot replace a slot`);
    if (withdrawn.has(row.assertion_id)) refuse("replacement-withdrawn", `${row.assertion_id} is both replaced and withdrawn`);
    const predecessorId = replacement.expected_predecessor_assertion_id;
    if (predecessorId === null) refuse("predecessor-missing", `${row.assertion_id} names no expected predecessor`);
    const predecessor = byId.get(predecessorId);
    if (predecessor === undefined) refuse("predecessor-missing", `expected predecessor ${predecessorId} is not projected`);
    if (predecessor.slot_key !== row.slot_key || predecessor.assertion_id === row.assertion_id || predecessor.fact_key === row.fact_key)
      refuse("predecessor-mismatch", `${predecessorId} does not hold the slot ${row.assertion_id} replaces`);
    const named = replacement.withdraw_assertion_ids ?? [];
    if (!named.includes(predecessorId) && !withdrawn.has(predecessorId)) refuse("predecessor-not-withdrawn", `predecessor ${predecessorId} is not expressly withdrawn`);
    for (const id of named) withdrawn.add(id);
    replaced.add(row.assertion_id); applied.push(row.assertion_id);
  }
  for (const id of withdrawn) if (!byId.has(id)) refuse("unknown-withdrawal", `${id} is withdrawn but not projected`);
  for (const id of applied) if (withdrawn.has(id)) refuse("replacement-withdrawn", `${id} is both replaced and withdrawn`);
  const eligible = [...byId.values()].filter((row) => !withdrawn.has(row.assertion_id)), factsBySlot = new Map<string, Set<string>>();
  for (const row of eligible) {
    if (row.slot_key === null) continue;
    const facts = factsBySlot.get(row.slot_key) ?? new Set<string>();
    facts.add(row.fact_key); factsBySlot.set(row.slot_key, facts);
  }
  for (const [slot, facts] of factsBySlot)
    if (facts.size > 1) refuse("slot-conflict", `slot ${slot} carries ${facts.size} facts without an authorized replacement`);
  eligible.sort((a, b) => byText(a.assertion_id, b.assertion_id));
  return { eligible, withdrawn_assertion_ids: [...withdrawn].sort(byText), applied_replacement_assertion_ids: [...applied].sort(byText) };
}
