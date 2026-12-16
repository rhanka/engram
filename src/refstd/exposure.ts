// Sector reference-standard engine, lot N2: exposure eligibility by actor, family and sector (r3 §3, r4 §3).

import { guarded, inList, isRecord, isText, ownFields } from "./provenance.js";
import { permissionOf, type SourcePermissionOk, type SourceRecord } from "./sources.js";

export const ACTOR_KINDS = Object.freeze(["human", "model-session"] as const);
export const EXPOSURE_CLASSES = Object.freeze(["interface", "restricted"] as const);
export const WORK_ROLES = Object.freeze([
  "core-writer", "core-reviewer", "interface-reader", "mapping-writer", "mapping-reviewer",
] as const);
export const EXPOSURE_CODES = Object.freeze([
  "refstd-exposure-invalid", "refstd-exposure-scope-unknown", "refstd-exposure-manifest-incomplete",
  "refstd-exposure-memory-on", "refstd-exposure-human-permanent", "refstd-exposure-blocked",
  "refstd-exposure-evidence-missing", "refstd-exposure-evidence-inconsistent", "refstd-exposure-evidence-disallowed",
] as const);

export type ActorKind = (typeof ACTOR_KINDS)[number];
export type ExposureClass = (typeof EXPOSURE_CLASSES)[number];
export type WorkRole = (typeof WORK_ROLES)[number];
export type ExposureCode = (typeof EXPOSURE_CODES)[number];

/** The exposure a role tolerates in its scope (r3 §3): core roles tolerate none, readers and mapping roles interface only. */
export interface RoleCondition { readonly scope: "sector" | "family"; readonly tolerates: readonly ExposureClass[] }
export const ROLE_CONDITIONS: Readonly<Record<WorkRole, RoleCondition>> = Object.freeze({
  "core-writer": { scope: "sector", tolerates: [] },
  "core-reviewer": { scope: "sector", tolerates: [] },
  "interface-reader": { scope: "family", tolerates: ["interface"] },
  "mapping-writer": { scope: "family", tolerates: ["interface"] },
  "mapping-reviewer": { scope: "family", tolerates: ["interface"] },
});

/** `families.csv`: one row per standard family, with the sectors it belongs to. */
export interface FamilyRow { readonly family: string; readonly sectors: readonly string[] }
/** `exposure.csv`: one row per actor, family and class, evidenced by a source of the ledger. */
export interface ExposureRow {
  readonly actor: string; readonly kind: ActorKind; readonly family: string;
  readonly class: ExposureClass; readonly evidence: string; readonly supersededBy?: string;
}
/** A clean session: memory off, and the manifest of every input, by digest. */
export interface SessionManifest {
  readonly session: string; readonly memory: "off" | "on"; readonly inputs: readonly { readonly digest: string }[];
}
export interface EligibilityRequest {
  readonly actor: string; readonly kind: ActorKind; readonly role: WorkRole;
  readonly scope: string; readonly session?: SessionManifest;
}
export interface ExposureLedger {
  readonly families: readonly FamilyRow[]; readonly ledger: readonly ExposureRow[]; readonly sources: readonly SourceRecord[];
}
export interface EligibilityOk {
  readonly status: "ok"; readonly actor: string; readonly role: WorkRole; readonly scope: string; readonly families: readonly string[];
}
export interface EligibilityRefused { readonly status: "refused"; readonly code: ExposureCode; readonly field: string; readonly message: string }
export type EligibilityResult = EligibilityOk | EligibilityRefused;

const FAMILY_FIELDS = new Set(["family", "sectors"]);
const ROW_FIELDS = new Set(["actor", "kind", "family", "class", "evidence", "supersededBy"]);
const SESSION_FIELDS = new Set(["session", "memory", "inputs"]);
const INPUT_FIELDS = new Set(["digest"]);
const isDigest = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const refuse = (code: ExposureCode, field: string, message: string): EligibilityRefused => Object.freeze({ status: "refused", code, field, message });
const invalid = (field: string, message: string): EligibilityRefused => refuse("refstd-exposure-invalid", field, message);
/** The class a source's permissions support (r3 §3): a member or licensed source, or a held copy, is restricted. */
const classOf = (source: SourcePermissionOk): ExposureClass =>
  source.access === "member" || source.access === "licensed" || source.hold !== "nowhere" ? "restricted" : "interface";

/** True for a clean session only: memory off and one digest per input (r3 §3). */
export function isCleanSession(session: unknown): session is SessionManifest {
  return guarded(false, () => {
    const fields = ownFields(session, SESSION_FIELDS);
    if (fields === null || !isText(fields.session) || fields.memory !== "off" || !Array.isArray(fields.inputs) || fields.inputs.length === 0) return false;
    return fields.inputs.every((input) => isDigest(ownFields(input, INPUT_FIELDS)?.digest));
  });
}

function familyIndex(rows: unknown): Map<string, FamilyRow> | EligibilityRefused {
  if (!Array.isArray(rows)) return invalid("families", "families must be an array");
  const index = new Map<string, FamilyRow>();
  for (const raw of rows) {
    const fields = ownFields(raw, FAMILY_FIELDS);
    if (fields === null || !isText(fields.family)) return invalid("families", "a family row is a closed object with a family");
    if (!Array.isArray(fields.sectors) || !fields.sectors.every(isText)) return invalid(fields.family, "sectors must be known text");
    if (index.has(fields.family)) return invalid(fields.family, `family ${fields.family} is repeated`);
    index.set(fields.family, fields as unknown as FamilyRow);
  }
  return index;
}

/** The authoritative permission record of every evidence an exposure row may name (r3 §3). */
function sourceIndex(rows: unknown): Map<string, SourcePermissionOk> | EligibilityRefused {
  if (!Array.isArray(rows)) return invalid("sources", "the exposure ledger carries the source records");
  const index = new Map<string, SourcePermissionOk>();
  for (const raw of rows) {
    const permission = permissionOf(raw as SourceRecord);
    if (permission.status === "refused") {
      const code: ExposureCode = permission.code === "refstd-source-invalid" ? "refstd-exposure-invalid" : "refstd-exposure-evidence-disallowed";
      return refuse(code, "sources", permission.message);
    }
    if (index.has(permission.locator)) return invalid(permission.locator, `source ${permission.locator} is repeated`);
    index.set(permission.locator, permission);
  }
  return index;
}

function scopeFamilies(index: Map<string, FamilyRow>, role: WorkRole, scope: string): string[] | null {
  if (ROLE_CONDITIONS[role].scope === "family") return index.has(scope) ? [scope] : null;
  const families = [...index.values()].filter((row) => row.sectors.includes(scope)).map((row) => row.family);
  return families.length === 0 ? null : families.sort();
}

function shapeOfRow(raw: unknown, families: Map<string, FamilyRow>, sources: Map<string, SourcePermissionOk>): ExposureRow | EligibilityRefused {
  const fields = ownFields(raw, ROW_FIELDS);
  if (fields === null) return invalid("ledger", "an exposure row is a closed object");
  if (!isText(fields.actor)) return invalid("ledger", "an exposure row names an actor");
  if (!inList(ACTOR_KINDS, fields.kind)) return invalid(fields.actor, "an actor is human or model-session");
  if (!inList(EXPOSURE_CLASSES, fields.class)) return invalid(fields.actor, "an exposure class is interface or restricted");
  if (!isText(fields.family) || !families.has(fields.family)) return invalid(fields.actor, "the exposure family is not in families.csv");
  if (!isText(fields.evidence)) return invalid(fields.actor, "an exposure row carries its evidence");
  if (fields.supersededBy !== undefined && !isText(fields.supersededBy)) return invalid(fields.actor, "supersededBy must be known text");
  const source = sources.get(fields.evidence);
  if (source === undefined) return refuse("refstd-exposure-evidence-missing", fields.actor, `source ${fields.evidence} is not in the source ledger`);
  const supported = classOf(source);
  if (supported !== fields.class) return refuse("refstd-exposure-evidence-inconsistent", fields.actor, `source ${fields.evidence} supports ${supported}, not ${fields.class}`);
  return fields as unknown as ExposureRow;
}

/** Eligibility of a role over a sector or a family (r3 §3, r4 §3). */
export function eligible(request: EligibilityRequest, input: ExposureLedger): EligibilityResult {
  return guarded<EligibilityResult>(invalid("request", "the exposure request cannot be read"), () => {
    if (!isRecord(request) || !isRecord(input)) return invalid("request", "request and ledger must be objects");
    if (!isText(request.actor)) return invalid("actor", "the actor is known text");
    if (!inList(ACTOR_KINDS, request.kind)) return invalid("kind", "an actor is human or model-session");
    if (!inList(WORK_ROLES, request.role)) return invalid("role", "the role is unknown");
    if (!isText(request.scope)) return invalid("scope", "the scope is known text");
    const families = familyIndex(input.families);
    if ("status" in families) return families;
    const scope = scopeFamilies(families, request.role, request.scope);
    if (scope === null) return refuse("refstd-exposure-scope-unknown", "scope", `no family or sector is named ${request.scope}`);
    if (request.kind === "human") {
      if (request.session !== undefined) return refuse("refstd-exposure-human-permanent", "session", "a human exposure is permanent: no session re-admits it");
    } else if (request.session === undefined) {
      return refuse("refstd-exposure-manifest-incomplete", "session", "a model session presents the manifest of every input");
    } else if (!isRecord(request.session) || request.session.memory !== "off") {
      return refuse("refstd-exposure-memory-on", "session", "a clean session has memory off");
    } else if (!isCleanSession(request.session)) {
      return refuse("refstd-exposure-manifest-incomplete", "session", "the session manifest is incomplete");
    }
    if (!Array.isArray(input.ledger)) return invalid("ledger", "ledger must be an array");
    const sources = sourceIndex(input.sources);
    if ("status" in sources) return sources;
    const rows: ExposureRow[] = [];
    for (const raw of input.ledger) {
      const shaped = shapeOfRow(raw, families, sources);
      if ("status" in shaped) return shaped;
      rows.push(shaped);
    }
    for (const row of rows) {
      if (row.kind === "human" && row.supersededBy !== undefined) {
        return refuse("refstd-exposure-human-permanent", "ledger", `the exposure of human ${row.actor} claims to be superseded`);
      }
    }
    for (const row of rows) {
      if (row.actor !== request.actor || !scope.includes(row.family)) continue;
      if (row.supersededBy !== undefined && row.supersededBy === request.session?.session) continue;
      if (!ROLE_CONDITIONS[request.role].tolerates.includes(row.class)) {
        return refuse("refstd-exposure-blocked", "ledger", `${row.actor} has ${row.class} exposure to ${row.family}`);
      }
    }
    return Object.freeze({ status: "ok", actor: request.actor, role: request.role, scope: request.scope, families: Object.freeze(scope) });
  });
}
