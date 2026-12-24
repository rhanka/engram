import type { JsonValue } from "../../json-value.js";
import type { LineageId } from "../../metamodel-contracts.js";
import { diffSemVerDocuments, type SemVerChangeClass } from "../../metamodel/semver-gate.js";
import type { DeclaredBreakingRename, RegisteredTemplateRecord } from "../../metamodel/types.js";
import { parseSemVer, type ValidationSink } from "../../metamodel/validate-common.js";
import { isMappingFileCoveringRenames, validateVersionProgression } from "../../metamodel/validate-versioning.js";
import { mappingDigestOf } from "../../ontology-guardian/digests.js";
import type { MappingFile } from "../../ontology-guardian/types.js";
import type { ThirdPartyAdmissionResult } from "./admit.js";
import { diag, type Code } from "./admit-input.js";
import { createThirdPartyDiagnostic, type ThirdPartyDiagnostic } from "./diagnostics.js";
import type { ThirdPartyLineageRecord } from "./row.js";

/** §5.1: a published release is exactly three numbers. `1`, `1.0`, a prerelease and build metadata all refuse. */
const RELEASE_RE = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;
export const isReleaseVersion = (version: string): boolean => RELEASE_RE.test(version);

export interface ProgressionSettings {
  readonly lifecycle: "draft" | "published";
  readonly mappingFile?: MappingFile;
  readonly declaredRenames?: readonly DeclaredBreakingRename[];
}
export interface ProgressionResult {
  readonly diagnostics: readonly ThirdPartyDiagnostic[];
  readonly changeClass: SemVerChangeClass;
  readonly twin: ThirdPartyLineageRecord | undefined;
}

/**
 * Stage 9 (§5.1). `evaluateSemVerGate` stays closed to ext.*, so its two reusable halves are called here: the version
 * rules over registered envelopes, then the whole-document diff against the pinned parent, held to the same bumps.
 */
export function checkProgression(admission: Extract<ThirdPartyAdmissionResult, { ok: true }>, settings: ProgressionSettings, records: readonly ThirdPartyLineageRecord[]): ProgressionResult {
  const { lineage, templateId, templateVersion, digests } = admission;
  const { mappingFile, declaredRenames = [] } = settings;
  const doc = admission.template as Record<string, JsonValue>;
  const found: ThirdPartyDiagnostic[] = [];
  const push = (code: Code, path: string, message: string): void => { found.push(diag(code, path, message, lineage, templateId)); };
  const stream = records.filter(({ row }) => row.lineage === lineage && row.templateId === templateId);
  const twin = stream.find(({ row }) => row.templateVersion === templateVersion);
  const finish = (changeClass: SemVerChangeClass): ProgressionResult => ({ diagnostics: found, changeClass, twin });

  if (settings.lifecycle === "published" && !isReleaseVersion(templateVersion)) push("MM_VERSION_NOT_EXACT_SEMVER", "version", "a published version is exactly MAJOR.MINOR.PATCH, without prerelease or build metadata");
  if (mappingFile !== undefined && mappingDigestOf(mappingFile) !== mappingFile.contentDigest) push("MM_DIGEST_MISMATCH", "mappingFile.contentDigest", "the mapping file does not hash to the digest it states");
  // Envelopes alone: the diff below is the finer one, and the only one that compares documents.
  const registry = stream.map(({ row }) => ({ lineage, templateId, templateVersion: row.templateVersion, templateDigestSha256: row.templateDigestSha256, presentationDigest: row.presentationDigest }) as unknown as RegisteredTemplateRecord);
  const sink: ValidationSink = { diagnostics: [], lineage: null, subject: templateId };
  validateVersionProgression(doc, lineage as unknown as LineageId, templateId, templateVersion, digests.templateDigestSha256, digests.presentationDigest, { registry }, sink);
  for (const item of sink.diagnostics) found.push(createThirdPartyDiagnostic({ ...item, lineage }));
  if (twin !== undefined) return finish("idempotent");

  const parentPin = doc.parent_pin as { readonly version: string } | undefined;
  const parent = stream.find(({ row }) => row.templateVersion === parentPin?.version);
  if (stream.length === 0 && parentPin !== undefined) push("MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH", "parent_pin", "parent_pin names a version that is not registered in this stream");
  const diff = parent === undefined || found.length > 0 ? null : diffSemVerDocuments(parent.document, doc);
  for (const item of diff?.refusals ?? []) found.push(createThirdPartyDiagnostic({ ...item, lineage }));
  const renames = [...(diff?.detectedRenames ?? []), ...declaredRenames];
  if (found.length === 0 && renames.length > 0 && (mappingFile === undefined || !isMappingFileCoveringRenames(doc.mapping_pin, mappingFile, renames))) {
    push("MM_VERSION_UNMAPPED_BREAKING_RENAME", "mapping_pin", "a rename requires the pinned MappingFile, covering every renamed subject");
  }
  if (diff === null || parent === undefined) return finish("initial");
  const [from, to] = [parseSemVer(parent.row.templateVersion)!, parseSemVer(templateVersion)!];
  const changeClass = to.major > from.major ? "major" : to.minor > from.minor ? "minor" : "patch";
  if (diff.breaking.length > 0 && changeClass !== "major") push("MM_VERSION_MAJOR_REQUIRED_FOR_BREAKING", "version", `breaking changes (${diff.breaking.join(", ")}) require a MAJOR increment`);
  else if (diff.additive.length > 0 && changeClass === "patch") push("MM_VERSION_MINOR_REQUIRED_FOR_ADDITIVE", "version", `additive changes (${diff.additive.join(", ")}) require a MINOR increment`);
  return finish(changeClass);
}
