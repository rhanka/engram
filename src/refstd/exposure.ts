// Sector reference-standard engine, lot N2: exposure eligibility by actor, family and sector (r3 §3, r4 §3).

export const ACTOR_KINDS = Object.freeze(["human", "model-session"] as const);
export const EXPOSURE_CLASSES = Object.freeze(["interface", "restricted"] as const);
export const WORK_ROLES = Object.freeze([
  "core-writer", "core-reviewer", "interface-reader", "mapping-writer", "mapping-reviewer",
] as const);
export const EXPOSURE_CODES = Object.freeze([
  "refstd-exposure-invalid",
  "refstd-exposure-scope-unknown",
  "refstd-exposure-manifest-incomplete",
  "refstd-exposure-memory-on",
  "refstd-exposure-human-permanent",
  "refstd-exposure-blocked",
] as const);

export type ActorKind = (typeof ACTOR_KINDS)[number];
export type ExposureClass = (typeof EXPOSURE_CLASSES)[number];
export type WorkRole = (typeof WORK_ROLES)[number];
export type ExposureCode = (typeof EXPOSURE_CODES)[number];

/** `families.csv`: one row per standard family, with the sectors it belongs to. */
export interface FamilyRow {
  readonly family: string;
  readonly sectors: readonly string[];
}
/** `exposure.csv`: one row per actor, family and class. */
export interface ExposureRow {
  readonly actor: string;
  readonly kind: ActorKind;
  readonly family: string;
  readonly class: ExposureClass;
  readonly evidence: string;
  readonly supersededBy?: string;
}
/** A clean session: memory off, and the manifest of every input, by digest. */
export interface SessionManifest {
  readonly session: string;
  readonly memory: "off" | "on";
  readonly inputs: readonly { readonly digest: string }[];
}
export interface EligibilityRequest {
  readonly actor: string;
  readonly kind: ActorKind;
  readonly role: WorkRole;
  readonly scope: string;
  readonly session?: SessionManifest;
}
export interface ExposureLedger {
  readonly families: readonly FamilyRow[];
  readonly ledger: readonly ExposureRow[];
}
export interface EligibilityOk {
  readonly status: "ok";
  readonly actor: string;
  readonly role: WorkRole;
  readonly scope: string;
  readonly families: readonly string[];
}
export interface EligibilityRefused {
  readonly status: "refused";
  readonly code: ExposureCode;
  readonly field: string;
  readonly message: string;
}
export type EligibilityResult = EligibilityOk | EligibilityRefused;

const FAMILY_FIELDS = new Set(["family", "sectors"]);
const ROW_FIELDS = new Set(["actor", "kind", "family", "class", "evidence", "supersededBy"]);
const SESSION_FIELDS = new Set(["session", "memory", "inputs"]);
const SHA256_RE = /^[0-9a-f]{64}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const inList = <T extends string>(allowed: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";
const isDigest = (v: unknown): v is string => typeof v === "string" && SHA256_RE.test(v);
const refuse = (code: ExposureCode, field: string, message: string): EligibilityRefused =>
  Object.freeze({ status: "refused", code, field, message });
const invalid = (field: string, message: string): EligibilityRefused => refuse("refstd-exposure-invalid", field, message);

/** True for a clean session only: memory off and one digest per input (r3 §3). */
export function isCleanSession(session: unknown): boolean {
  if (!isRecord(session)) return false;
  if (Object.keys(session).some((key) => !SESSION_FIELDS.has(key))) return false;
  if (!isText(session.session) || session.memory !== "off" || !Array.isArray(session.inputs) || session.inputs.length === 0) return false;
  return session.inputs.every((input) => isRecord(input) && Object.keys(input).length === 1 && isDigest(input.digest));
}

function familyIndex(rows: unknown): Map<string, FamilyRow> | EligibilityRefused {
  if (!Array.isArray(rows)) return invalid("families", "families must be an array");
  const index = new Map<string, FamilyRow>();
  for (const raw of rows) {
    if (!isRecord(raw) || !isText(raw.family)) return invalid("families", "a family row is an object with a family");
    if (Object.keys(raw).some((key) => !FAMILY_FIELDS.has(key))) return invalid(raw.family, "a family row is a closed set");
    if (!Array.isArray(raw.sectors) || !raw.sectors.every(isText)) return invalid(raw.family, "sectors must be known text");
    if (index.has(raw.family)) return invalid(raw.family, `family ${raw.family} is repeated`);
    index.set(raw.family, raw as unknown as FamilyRow);
  }
  return index;
}

function scopeFamilies(index: Map<string, FamilyRow>, role: WorkRole, scope: string): string[] | null {
  if (!role.startsWith("core-")) return index.has(scope) ? [scope] : null;
  const families = [...index.values()].filter((row) => row.sectors.includes(scope)).map((row) => row.family);
  return families.length === 0 ? null : families.sort();
}

function shapeOfRow(raw: unknown, families: Map<string, FamilyRow>): ExposureRow | EligibilityRefused {
  if (!isRecord(raw)) return invalid("ledger", "an exposure row is an object");
  if (!isText(raw.actor)) return invalid("ledger", "an exposure row names an actor");
  if (!inList(ACTOR_KINDS, raw.kind)) return invalid(raw.actor, "an actor is human or model-session");
  if (!inList(EXPOSURE_CLASSES, raw.class)) return invalid(raw.actor, "an exposure class is interface or restricted");
  if (!isText(raw.family) || !families.has(raw.family)) return invalid(raw.actor, `exposure family ${String(raw.family)} is not in families.csv`);
  if (!isText(raw.evidence)) return invalid(raw.actor, "an exposure row carries its evidence");
  if (Object.keys(raw).some((key) => !ROW_FIELDS.has(key))) return invalid(raw.actor, "an exposure row is a closed set");
  if (raw.supersededBy !== undefined && !isText(raw.supersededBy)) return invalid(raw.actor, "supersededBy must be known text");
  return raw as unknown as ExposureRow;
}

/** Eligibility of a role over a sector or a family (r3 §3, r4 §3). */
export function eligible(request: EligibilityRequest, input: ExposureLedger): EligibilityResult {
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
  const rows: ExposureRow[] = [];
  for (const raw of input.ledger) {
    const shaped = shapeOfRow(raw, families);
    if ("status" in shaped) return shaped;
    rows.push(shaped);
  }
  for (const row of rows) {
    if (row.kind === "human" && row.supersededBy !== undefined) {
      return refuse("refstd-exposure-human-permanent", "ledger", `the exposure of human ${row.actor} claims to be superseded`);
    }
  }
  const coreRole = request.role.startsWith("core-");
  for (const row of rows) {
    if (row.actor !== request.actor || !scope.includes(row.family)) continue;
    if (row.supersededBy !== undefined && row.supersededBy === request.session?.session) continue;
    if (!coreRole && row.class !== "restricted") continue;
    return refuse("refstd-exposure-blocked", "ledger", `${row.actor} has ${row.class} exposure to ${row.family}`);
  }
  return Object.freeze({ status: "ok", actor: request.actor, role: request.role, scope: request.scope, families: Object.freeze(scope) });
}
