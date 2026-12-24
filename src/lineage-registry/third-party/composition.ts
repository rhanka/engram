import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { MetamodelDiagnosticCode } from "../../metamodel/diagnostics.js";
import { isRecord } from "../../profile-validate.js";
import type { AnyLineageId, TemplateLifecycleState, ThirdPartyCompositionPin, ThirdPartyVisibility } from "./contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_SEVERITY, createThirdPartyDiagnostic, type ThirdPartyDiagnostic, type ThirdPartyDiagnosticCode } from "./diagnostics.js";
import { checkImportAliasShadow, isBuiltinLineageId, isThirdPartyLineageGrammarId } from "./identity.js";

/** Most registered targets the composition walk may reach through the candidate pins (SS4.6 rule 4). */
export const THIRD_PARTY_MAX_COMPOSITION_TARGETS = 1024;

/** A registered composition target as this gate reads it: envelope, lifecycle, and its own pins. */
export interface CompositionTargetRecord {
  readonly lineage: AnyLineageId;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly templateDigestSha256: Sha256Digest;
  /** Absent lifecycle means published, matching locked built-in records (SS4.6 rule 2). */
  readonly lifecycle?: TemplateLifecycleState;
  readonly composedLineagePins?: readonly ThirdPartyCompositionPin[];
  /** Absent visibility means public, matching built-in records. */
  readonly visibility?: ThirdPartyVisibility;
}

export interface ThirdPartyCompositionOptions {
  /** Registered targets to resolve pins against; omit for shape-only validation (no registration, digest, or lifecycle check). */
  readonly registry?: readonly CompositionTargetRecord[];
  /** Candidate lifecycle; only an explicit draft lets a draft bridge pin draft targets (SS5.2). */
  readonly lifecycle?: TemplateLifecycleState;
  /** Candidate visibility, public when absent: a target that not every viewer of the candidate may see is not registered for it (SS4.8). */
  readonly visibility?: ThirdPartyVisibility;
}

export type ThirdPartyCompositionResult =
  | { readonly ok: true; readonly diagnostics: readonly ThirdPartyDiagnostic[]; readonly pins: readonly ThirdPartyCompositionPin[]; readonly pinnedLineages: readonly AnyLineageId[] }
  | { readonly ok: false; readonly diagnostics: readonly ThirdPartyDiagnostic[] };

const PIN_KEYS: ReadonlySet<string> = new Set(["importAlias", "lineage", "templateId", "templateVersion", "templateDigestSha256"]);
const OVERRIDE_KEYS = ["extends", "inherits", "override_node_types", "external_overrides"] as const;
// Grammar copies mirror src/metamodel/validate-common.ts:58-63,155-157 verbatim (SS4.6 rule 1 reuses its codes).
const IDENTIFIER_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const TEMPLATE_ID_RE = /^[A-Za-z][A-Za-z0-9._-]{0,127}$/;
const SHA256_RE = /^sha256:[0-9a-f]{64}$/;
const EXACT_SEMVER_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z]+([.-][0-9A-Za-z]+)*)?(\+[0-9A-Za-z]+([.-][0-9A-Za-z]+)*)?$/;

const isAnyLineage = (value: unknown): value is AnyLineageId => isBuiltinLineageId(value) || isThirdPartyLineageGrammarId(value);
const isExactSemVer = (value: unknown): value is string => typeof value === "string" && EXACT_SEMVER_RE.test(value);
// Registry/stream keys mirror src/metamodel/validate-common.ts:208-214 so both gates address the same rows.
const registryKeyOf = (l: string, t: string, v: string): string => `${l}\0${t}\0${v}`;
const streamKeyOf = (l: string, t: string): string => `${l}\0${t}`;

function diag(code: ThirdPartyDiagnosticCode | MetamodelDiagnosticCode, path: string, lineage: AnyLineageId | null, subject: string, message: string): ThirdPartyDiagnostic {
  const severity = code in THIRD_PARTY_DIAGNOSTIC_SEVERITY ? THIRD_PARTY_DIAGNOSTIC_SEVERITY[code as ThirdPartyDiagnosticCode] : "error";
  return createThirdPartyDiagnostic({ code, severity, path, lineage, subject, message });
}

function checkOverrideKeys(doc: Record<string, unknown>, push: (code: MetamodelDiagnosticCode, path: string, message: string) => void): void {
  for (const key of OVERRIDE_KEYS) if (Object.hasOwn(doc, key)) push("MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", key, `Template must not declare external override key ${key}`);
  if (!isRecord(doc.node_types)) return;
  for (const [nodeId, rawNode] of Object.entries(doc.node_types)) {
    if (!isRecord(rawNode)) continue;
    for (const key of OVERRIDE_KEYS) if (Object.hasOwn(rawNode, key)) push("MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", `node_types.${nodeId}.${key}`, `Template must not declare external override key ${key}`);
  }
}

/**
 * Widened `composed_lineage_pins` gate (SS4.6): target lineages accept any built-in or grammar-valid third-party
 * lineage (registration owns the reserved/spoof/charter checks), while every other closed gate keeps its codes. Pure and fail-closed:
 * pin shape reuses the metamodel composition codes, target lifecycle reuses the TP pin codes, a built-in
 * domain candidate pinning a third-party lineage refuses as a core dependency inversion, and the acyclic
 * walk over the unified pin graph is bounded by `THIRD_PARTY_MAX_COMPOSITION_TARGETS`. The candidate role
 * is read from the document itself: only a document declaring the bridge role may invert core-to-third-party.
 */
export function validateThirdPartyComposition(doc: unknown, options: ThirdPartyCompositionOptions = {}): ThirdPartyCompositionResult {
  if (!isRecord(doc)) return Object.freeze({ ok: false as const, diagnostics: Object.freeze([diag("MM_SYNTAX_NON_PLAIN_OBJECT", "template", null, "template", "Composition candidate must be a plain object")]) });
  const candidateLineage = isAnyLineage(doc.lineage) ? doc.lineage : null;
  const subject = typeof doc.id === "string" && doc.id.length > 0 ? doc.id : "template";
  const isBridge = doc.profile_role === "bridge";
  const diagnostics: ThirdPartyDiagnostic[] = [];
  const push = (code: ThirdPartyDiagnosticCode | MetamodelDiagnosticCode, path: string, message: string, lineage: AnyLineageId | null = candidateLineage): void => { diagnostics.push(diag(code, path, lineage, subject, message)); };
  checkOverrideKeys(doc, (code, path, message) => push(code, path, message));
  const finish = (pins: readonly ThirdPartyCompositionPin[]): ThirdPartyCompositionResult => {
    const frozen = Object.freeze([...diagnostics]);
    if (frozen.some((d) => d.severity === "error")) return Object.freeze({ ok: false as const, diagnostics: frozen });
    const pinnedLineages = Object.freeze([...new Set(pins.map((p) => p.lineage))]);
    return Object.freeze({ ok: true as const, diagnostics: frozen, pins: Object.freeze([...pins]), pinnedLineages });
  };
  if (doc.composed_lineage_pins === undefined) return finish([]);
  if (!Array.isArray(doc.composed_lineage_pins)) {
    push("MM_COMPOSE_FLOATING_VERSION", "composed_lineage_pins", "composed_lineage_pins must be an array");
    return finish([]);
  }
  const parsedPins: Array<{ readonly index: number; readonly pin: ThirdPartyCompositionPin }> = [];
  const acceptedAliases = new Set<string>();
  for (let i = 0; i < doc.composed_lineage_pins.length; i += 1) {
    const pinPath = `composed_lineage_pins[${i}]`;
    const rawPin: unknown = doc.composed_lineage_pins[i];
    if (!isRecord(rawPin)) { push("MM_COMPOSE_FLOATING_VERSION", pinPath, "Composition pin must be a plain object"); continue; }
    let valid = true;
    for (const key of Object.keys(rawPin)) {
      if (!PIN_KEYS.has(key)) { push("MM_COMPOSE_FLOATING_VERSION", `${pinPath}.${key}`, `Unknown composed_lineage_pins entry key ${key}`); valid = false; }
    }
    const alias: unknown = rawPin.importAlias;
    const pinLineage = isAnyLineage(rawPin.lineage) ? rawPin.lineage : null;
    if (typeof alias !== "string" || !IDENTIFIER_RE.test(alias)) { push("MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE", `${pinPath}.importAlias`, "Invalid composition importAlias"); valid = false; }
    else if (acceptedAliases.has(alias)) { push("MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE", `${pinPath}.importAlias`, `Duplicate composition importAlias ${alias}`); valid = false; }
    if (typeof alias === "string" && pinLineage !== null) {
      const shadow = checkImportAliasShadow(alias, pinLineage, i);
      if (shadow !== null) diagnostics.push(shadow);
    }
    if (pinLineage !== null && isThirdPartyLineageGrammarId(pinLineage) && candidateLineage !== null && isBuiltinLineageId(candidateLineage) && !isBridge) {
      push("MM_TP_CORE_DEPENDENCY_INVERSION", `${pinPath}.lineage`, `Built-in domain lineage ${candidateLineage} must not pin third-party lineage ${pinLineage}; use a bridge profile`, pinLineage);
    }
    if (pinLineage === null) { push("MM_COMPOSE_TARGET_NOT_REGISTERED", `${pinPath}.lineage`, "Invalid composition lineage"); valid = false; }
    if (typeof rawPin.templateId !== "string" || !TEMPLATE_ID_RE.test(rawPin.templateId)) { push("MM_COMPOSE_TARGET_NOT_REGISTERED", `${pinPath}.templateId`, "Invalid composition templateId"); valid = false; }
    if (!isExactSemVer(rawPin.templateVersion)) { push("MM_COMPOSE_FLOATING_VERSION", `${pinPath}.templateVersion`, `Composition pin version must be exact SemVer (got ${String(rawPin.templateVersion)})`); valid = false; }
    if (typeof rawPin.templateDigestSha256 !== "string" || !SHA256_RE.test(rawPin.templateDigestSha256)) { push("MM_COMPOSE_INVALID_DIGEST", `${pinPath}.templateDigestSha256`, "Composition pin templateDigestSha256 must match /^sha256:[0-9a-f]{64}$/"); valid = false; }
    if (!valid || pinLineage === null || typeof alias !== "string" || typeof rawPin.templateId !== "string" || typeof rawPin.templateVersion !== "string" || typeof rawPin.templateDigestSha256 !== "string") continue;
    const pin: ThirdPartyCompositionPin = Object.freeze({
      importAlias: alias, lineage: pinLineage, templateId: rawPin.templateId,
      templateVersion: rawPin.templateVersion, templateDigestSha256: rawPin.templateDigestSha256 as Sha256Digest,
    });
    acceptedAliases.add(alias);
    parsedPins.push({ index: i, pin });
  }
  const registryIndex = new Map<string, CompositionTargetRecord>();
  if (options.registry !== undefined) {
    for (const record of options.registry) if ((record.visibility ?? "public") === "public" || record.visibility === options.visibility) registryIndex.set(registryKeyOf(record.lineage, record.templateId, record.templateVersion), record);
    for (const { index, pin } of parsedPins) {
      const pinPath = `composed_lineage_pins[${index}]`;
      const target = registryIndex.get(registryKeyOf(pin.lineage, pin.templateId, pin.templateVersion));
      const targetRef = `${pin.lineage}:${pin.templateId}@${pin.templateVersion}`;
      if (target === undefined) { push("MM_COMPOSE_TARGET_NOT_REGISTERED", pinPath, `Composed target ${targetRef} is not registered`, pin.lineage); continue; }
      if (target.templateDigestSha256 !== pin.templateDigestSha256) push("MM_COMPOSE_DIGEST_MISMATCH", `${pinPath}.templateDigestSha256`, `Composed target ${targetRef} digest mismatch`, pin.lineage);
      const lifecycle = target.lifecycle === undefined ? "published" : target.lifecycle;
      if (lifecycle === "retired" || lifecycle === "suspended" || lifecycle === "revoked") push("MM_TP_PIN_TARGET_REVOKED", pinPath, `Composed target ${targetRef} is ${lifecycle} and cannot be pinned`, pin.lineage);
      else if (lifecycle === "deprecated" || lifecycle === "superseded") push("MM_TP_PIN_TARGET_DEPRECATED", pinPath, `Composed target ${targetRef} is ${lifecycle}`, pin.lineage);
      else if (lifecycle === "draft" && !(isBridge && options.lifecycle === "draft")) push("MM_COMPOSE_TARGET_NOT_REGISTERED", pinPath, `Composed target ${targetRef} is draft and cannot be pinned by a published candidate`, pin.lineage);
      else if (lifecycle !== "published" && lifecycle !== "draft") push("MM_COMPOSE_TARGET_NOT_REGISTERED", pinPath, `Composed target ${targetRef} has unknown lifecycle ${String(lifecycle)}`, pin.lineage);
    }
  }
  const selfStream = candidateLineage !== null && typeof doc.id === "string" && doc.id.length > 0 ? streamKeyOf(candidateLineage, doc.id) : null;
  const reached = new Set<string>();
  let overBound = false;
  const reachesCycle = (pin: ThirdPartyCompositionPin, active: Set<string>, visited: Set<string>): boolean => {
    if (overBound || typeof pin.lineage !== "string" || typeof pin.templateId !== "string" || typeof pin.templateVersion !== "string") return false;
    const stream = streamKeyOf(pin.lineage, pin.templateId);
    if (active.has(stream)) return true;
    const key = registryKeyOf(pin.lineage, pin.templateId, pin.templateVersion);
    if (visited.has(key)) return false;
    visited.add(key); reached.add(key);
    if (reached.size > THIRD_PARTY_MAX_COMPOSITION_TARGETS) { overBound = true; return false; }
    const nextPins = registryIndex.get(key)?.composedLineagePins ?? [];
    active.add(stream);
    for (const next of nextPins) if (isRecord(next) && reachesCycle(next as ThirdPartyCompositionPin, active, visited)) { active.delete(stream); return true; }
    active.delete(stream); return false;
  };
  for (const { index, pin } of parsedPins) {
    const pinPath = `composed_lineage_pins[${index}]`;
    if (selfStream !== null && streamKeyOf(pin.lineage, pin.templateId) === selfStream) {
      push("MM_COMPOSE_CYCLE_DETECTED", pinPath, `Self-referencing composition cycle detected on ${pin.lineage}:${pin.templateId}`, pin.lineage);
      continue;
    }
    if (!overBound && reachesCycle(pin, new Set(selfStream === null ? [] : [selfStream]), new Set())) {
      push("MM_COMPOSE_CYCLE_DETECTED", pinPath, `Cross-lineage composition cycle detected through ${pin.lineage}:${pin.templateId}@${pin.templateVersion}`, pin.lineage);
    }
  }
  if (overBound) push("MM_COMPOSE_TARGET_NOT_REGISTERED", "composed_lineage_pins", `Composition reaches more than ${THIRD_PARTY_MAX_COMPOSITION_TARGETS} registered targets`);
  return finish(parsedPins.map(({ pin }) => pin));
}

