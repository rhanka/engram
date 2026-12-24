import { TEMPLATE_ID_RE, isExactSemVer } from "../../metamodel/validate-common.js";
import { isRecord } from "../../profile-validate.js";
import { Refused, SYNTAX, snapshot, unknownKey } from "./admit-input.js";
import type { ThirdPartyAuthRequest } from "./auth.js";
import { isBuiltinLineageId, isThirdPartyLineageGrammarId } from "./identity.js";
import { THIRD_PARTY_LIFECYCLE_TRANSITIONS, isNonBlank, type LifecycleAct } from "./lifecycle.js";
import type { ProgressionSettings } from "./progression.js";
import type { ThirdPartyLineageKey } from "./row.js";

export const KEY = ["lineage", "templateId", "templateVersion"] as const;

/** Reads a closed plain request holding a version key; `partial` admits a filter. */
export function read<T>(raw: unknown, root: string, others: readonly string[], partial = false): T & ThirdPartyLineageKey {
  const value = snapshot(raw, root, 0, { size: 0 }) as Record<string, unknown>;
  if (!isRecord(value)) throw new Refused(SYNTAX, root, "must be a plain object");
  const stray = unknownKey(value, [...KEY, ...others]);
  if (stray !== undefined) throw new Refused(SYNTAX, `${root}.${stray}`, "is outside the closed schema");
  const { lineage, templateId, templateVersion } = value;
  const absent = (member: unknown): boolean => partial && member === undefined;
  if (isBuiltinLineageId(lineage)) throw new Refused("MM_TP_LINEAGE_COLLISION_BUILTIN", `${root}.lineage`, "built-in lineages live in the v1 registry alone");
  if (!absent(lineage) && !isThirdPartyLineageGrammarId(lineage)) throw new Refused("MM_TP_LINEAGE_INVALID_SYNTAX", `${root}.lineage`, "must be a third-party lineage");
  if (!absent(templateId) && (typeof templateId !== "string" || !TEMPLATE_ID_RE.test(templateId))) throw new Refused("MM_IDENTITY_MISSING_REQUIRED", `${root}.templateId`, "must be a template id");
  if (!absent(templateVersion) && !isExactSemVer(templateVersion)) throw new Refused("MM_VERSION_NOT_EXACT_SEMVER", `${root}.templateVersion`, "must be an exact version, never a range or latest");
  return value as T & ThirdPartyLineageKey;
}

export function readSettings(raw: unknown): ProgressionSettings & { readonly originTxId: string } {
  const value = snapshot(raw, "settings", 0, { size: 0 }) as ProgressionSettings & { readonly originTxId: string };
  const stray = isRecord(value) ? unknownKey(value, ["lifecycle", "originTxId", "mappingFile", "declaredRenames"]) : "";
  if (stray !== undefined) throw new Refused(SYNTAX, "settings", "must be a plain object of the closed schema");
  if (value.lifecycle !== "draft" && value.lifecycle !== "published") throw new Refused(SYNTAX, "settings.lifecycle", "a version is registered as draft or published");
  if (!isNonBlank(value.originTxId)) throw new Refused(SYNTAX, "settings.originTxId", "must be a non-blank string");
  const { mappingFile: file, declaredRenames: renames = [] } = value;
  if (file !== undefined && !(isRecord(file) && Array.isArray(file.entries) && file.entries.every(isRecord))) throw new Refused(SYNTAX, "settings.mappingFile", "must be a MappingFile");
  if (!Array.isArray(renames) || !renames.every((item) => isRecord(item) && isNonBlank(item.from) && isNonBlank(item.to))) throw new Refused(SYNTAX, "settings.declaredRenames", "must list { from, to } pairs");
  return value;
}

export type TransitionRequest = ThirdPartyLineageKey & LifecycleAct & Partial<Pick<ThirdPartyAuthRequest, "callerProvider" | "wireEnvelope" | "envelopeDigest">> & { readonly governanceRef?: string };
export function readTransition(raw: unknown): TransitionRequest {
  const value = read<TransitionRequest>(raw, "request", ["to", "originTxId", "reason", "supersededBy", "migrationRef", "callerProvider", "wireEnvelope", "envelopeDigest", "governanceRef"]);
  if (typeof value.to !== "string" || !Object.hasOwn(THIRD_PARTY_LIFECYCLE_TRANSITIONS, value.to)) throw new Refused(SYNTAX, "request.to", "must be a lifecycle state");
  if (!isNonBlank(value.originTxId)) throw new Refused(SYNTAX, "request.originTxId", "must be a non-blank string");
  const governed = isNonBlank(value.governanceRef) && value.callerProvider === undefined && value.wireEnvelope === undefined && value.envelopeDigest === undefined;
  if (!governed && (value.governanceRef !== undefined || !isNonBlank(value.callerProvider) || !isRecord(value.wireEnvelope))) throw new Refused(SYNTAX, "request", "is made either by a publisher (callerProvider and wireEnvelope) or by governance (governanceRef)");
  return value;
}
