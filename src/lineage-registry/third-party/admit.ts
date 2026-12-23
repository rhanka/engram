import type { JsonValue } from "../../json-value.js";
import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { MetamodelPrivacyContext, RegisteredTemplateRecord } from "../../metamodel/types.js";
import { computePresentationDigest, isValidPinShape, type ValidationSink } from "../../metamodel/validate-common.js";
import type { CompositionContext } from "../../metamodel/validate-composition.js";
import { validateDomainPolicies } from "../../metamodel/validate-domain-policies.js";
import { validateNodeTypes, validateRelationTypes } from "../../metamodel/validate-nodes.js";
import { validatePrivacyDenylist } from "../../metamodel/validate-privacy.js";
import { validateHardening } from "../../metamodel/validate-state-machines.js";
import { parseAndProjectInput, validateDigests, validateIdentity } from "../../metamodel/validate-syntax.js";
import { checkAdmission, type AdmissionEntry, type AdmissionVerdict } from "../../ontology-guardian/admission.js";
import { digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js";
import type { Receipt } from "../../ontology-guardian/catalog.js";
import { fromInternalDigest, pinsDigestOf, semanticProfileDigest, stableForHash, toInternalDigest } from "../../ontology-guardian/digests.js";
import type { Pin } from "../../ontology-guardian/types.js";
import { deepFreeze } from "../../ontology-profile.js";
import { PROFILE_BUNDLE_SCHEMA_V1, bundleProfile } from "../../profile-bundle.js";
import { isRecord } from "../../profile-validate.js";
import { DIGEST_KEYS, Refused, SYNTAX, checkProvenance, diag, readAdmissionRequest, snapshot, unknownKey, type Code, type ThirdPartyAdmissionDigests } from "./admit-input.js";
import { verifyThirdPartyMandate, type ThirdPartyAuthContext, type ThirdPartyAuthResult } from "./auth.js";
import { verifyMetamodelTagDigest } from "./bridge.js";
import { resolvePublisherCharter } from "./charter.js";
import { validateThirdPartyComposition, type CompositionTargetRecord } from "./composition.js";
import { THIRD_PARTY_MAX_TEMPLATE_BYTES, type ThirdPartyCompositionPin, type ThirdPartyLineageId, type ThirdPartyProvenance, type ThirdPartyVisibility } from "./contracts.js";
import { validateNoCrossEmissionProfile } from "./cross-emission.js";
import { createThirdPartyDiagnostic, type ThirdPartyDiagnostic } from "./diagnostics.js";
import { validateThirdPartyLineageId } from "./identity.js";

export type { ThirdPartyAdmissionDigests, ThirdPartyAdmissionRequest } from "./admit-input.js";

/** Trusted host ports; an omitted `registry` resolves no pin, so every composed pin refuses. */
export interface ThirdPartyAdmissionContext extends ThirdPartyAuthContext {
  readonly registry?: readonly (CompositionTargetRecord & { readonly nodeTypeIds?: readonly string[] })[];
  readonly privacy?: MetamodelPrivacyContext;
}
type Refusal = { readonly ok: false; readonly diagnostics: readonly ThirdPartyDiagnostic[]; readonly g0: Extract<AdmissionVerdict, { admitted: false }> | null };
export type ThirdPartyAdmissionResult = Refusal | {
  readonly ok: true; readonly family: "EXT"; readonly lineage: ThirdPartyLineageId; readonly templateId: string; readonly templateVersion: string;
  readonly visibility: ThirdPartyVisibility; readonly template: Readonly<Record<string, JsonValue>>; readonly templateBytes: Uint8Array;
  readonly digests: ThirdPartyAdmissionDigests; readonly nodeTypeIds: readonly string[]; readonly composedLineagePins: readonly ThirdPartyCompositionPin[];
  readonly provenance: ThirdPartyProvenance; readonly receipt: Receipt; readonly auth: Extract<ThirdPartyAuthResult, { ok: true }>; readonly warnings: readonly ThirdPartyDiagnostic[];
};

const refusal = (diagnostics: readonly ThirdPartyDiagnostic[], g0: Refusal["g0"] = null): Refusal => Object.freeze({ ok: false as const, diagnostics: Object.freeze([...diagnostics]), g0 });

/** Bundle digest as the v1 registry derives it: `bundleProfile` knows no external endpoint, so a composed template seals its own projection. */
function bundleDigestOf(text: string, doc: Record<string, JsonValue>, composed: boolean): Sha256Digest {
  if (!composed) {
    const bundled = bundleProfile(text);
    if (!bundled.ok) throw new Refused(SYNTAX, "template", `profile bundler refuses the template (${bundled.refusalCode})`);
    return fromInternalDigest(bundled.bundle.digest);
  }
  const { presentation_hash: _stated, ...authored } = doc;
  const document = stableForHash(authored) as { readonly registries?: Readonly<Record<string, unknown>> };
  const registries = Object.fromEntries(Object.entries(document.registries ?? {}).map(([id, binding]) => [id, { binding, recordCount: null, recordsDigest: "not_bundled" }]));
  return fromInternalDigest(digestOfPreimage({ schema: PROFILE_BUNDLE_SCHEMA_V1, document, registries, registriesMode: "bindings-only" }));
}

function admit(raw: unknown, context: ThirdPartyAdmissionContext): ThirdPartyAdmissionResult {
  const request = readAdmissionRequest(raw);
  const { templateBytes, visibility, provenance, expectedDigests = {} } = request;
  // Stages 2 and 3: the charter is read first only to let a chartered spoof-like publisher pass the namespace stage.
  const chartered = resolvePublisherCharter(context.charterStore, request.lineage);
  const identity = validateThirdPartyLineageId(request.lineage, { charteredPublisherIds: chartered.ok ? [chartered.charter.publisherId] : [] });
  if (!identity.ok) return refusal([identity.diagnostic]);
  if (!chartered.ok) return refusal([chartered.diagnostic]);
  const { lineage } = identity;
  if (templateBytes.byteLength > Math.min(chartered.charter.maxTemplateBytes, THIRD_PARTY_MAX_TEMPLATE_BYTES)) throw new Refused(SYNTAX, "templateBytes", "template exceeds the chartered byte bound");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(templateBytes); } catch { throw new Refused("MM_SYNTAX_PARSE_ERROR", "templateBytes", "template must be valid UTF-8"); }
  const rawSha256 = fromInternalDigest(sha256Hex(text));
  const auth = verifyThirdPartyMandate({ ...request, rawSha256 }, context);
  if (!auth.ok) return refusal([auth.diagnostic]);
  const sink: ValidationSink = { diagnostics: [], lineage: null, subject: "template" };
  const parsed = parseAndProjectInput(text, sink);
  const found: ThirdPartyDiagnostic[] = [];
  const push = (code: Code, path: string, message: string): void => { found.push(diag(code, path, message, lineage, sink.subject)); };
  const drain = (): void => { for (const item of sink.diagnostics.splice(0)) found.push(createThirdPartyDiagnostic({ ...item, lineage })); };
  if (parsed === null) { drain(); return refusal(found); }
  // Stages 4, 6, 7, 8: the metamodel sub-gates run under the widened composition, since the v1 entry gate stays closed to ext.* (§4.6 rule 1).
  const { doc } = parsed;
  snapshot(doc, "template", 0, { size: 0 });
  const { id, version } = validateIdentity(doc, sink);
  const closedGate = sink.diagnostics.findIndex((item) => item.path === "lineage");
  if (closedGate >= 0) sink.diagnostics.splice(closedGate, 1);
  if (doc.lineage !== lineage) push("MM_TP_PUBLISHER_SCOPE_VIOLATION", "lineage", "template names another lineage than the authorized one");
  if (doc.profile_role !== undefined && doc.profile_role !== "domain") push("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION", "profile_role", "only domain profiles are admitted in a third-party lineage; partner-authored bridges are an open point (§4.7 item 4)");
  const registry = context.registry ?? [];
  const composed = validateThirdPartyComposition(doc, { registry });
  found.push(...validateNoCrossEmissionProfile(doc), ...composed.diagnostics);
  const pins = composed.ok ? composed.pins : [];
  const targets = pins.map((pin) => [pin.importAlias, registry.find((row) => row.lineage === pin.lineage && row.templateId === pin.templateId && row.templateVersion === pin.templateVersion)] as const);
  if (composed.ok) {
    const composition = { pinByAlias: new Map(pins.map((pin) => [pin.importAlias, pin])), targetByAlias: new Map(targets) as unknown as Map<string, RegisteredTemplateRecord> } as unknown as CompositionContext;
    const states = new Set<string>();
    const known = validateNodeTypes(doc, composition, sink, states);
    validateHardening(doc.hardening, sink, states);
    validateRelationTypes(doc, known, composition, sink);
    validateDomainPolicies(doc.domain_policies, states, sink);
  }
  for (const [field, code] of [["parent_pin", "MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH"], ["mapping_pin", "MM_VERSION_UNMAPPED_BREAKING_RENAME"]] as const) if (doc[field] !== undefined && !isValidPinShape(doc[field], field)) push(code, field, `${field} must be a valid Pin`);
  // Stage 11, over the template and the provenance text a public row would expose.
  validatePrivacyDenylist(doc, { privacy: context.privacy }, sink);
  const { sourceRepo, sourcePath, sourceTag, coverage } = provenance as unknown as Record<string, JsonValue>;
  validatePrivacyDenylist({ provenance: { sourceRepo, sourcePath, sourceTag, coverage: { declaredLimits: isRecord(coverage) ? coverage.declaredLimits : null } } } as Record<string, JsonValue>, { privacy: context.privacy }, sink);
  checkProvenance(provenance, auth.charter, visibility, push);
  // Stage 5: every digest is recomputed; a stated one is only ever compared.
  const templateDigestSha256 = semanticProfileDigest(doc);
  const presentationDigest = computePresentationDigest(doc);
  validateDigests(doc, templateDigestSha256, presentationDigest, rawSha256, undefined, sink);
  drain();
  const strayDigest = unknownKey(expectedDigests, DIGEST_KEYS);
  if (strayDigest !== undefined) push(SYNTAX, `expectedDigests.${strayDigest}`, "expectedDigests states an unknown digest");
  const sites = new Set<string>();
  const unique = (): ThirdPartyDiagnostic[] => found.filter((item) => !sites.has(`${item.code}@${item.path}`) && sites.add(`${item.code}@${item.path}`));
  if (id === null || version === null || found.some((item) => item.severity === "error")) return refusal(unique());
  const self: Pin = { id, version, contentDigest: toInternalDigest(templateDigestSha256) };
  const layers = [self, ...pins.map((pin): Pin => ({ id: pin.templateId, version: pin.templateVersion, contentDigest: toInternalDigest(pin.templateDigestSha256) }))];
  const pinsDigest = pinsDigestOf({ layers, mappingDigest: (doc.mapping_pin as unknown as Pin | undefined)?.contentDigest });
  const digests: ThirdPartyAdmissionDigests = Object.freeze({ rawSha256, templateDigestSha256, presentationDigest, pinsDigest: fromInternalDigest(pinsDigest), bundleDigest: bundleDigestOf(text, doc, pins.length > 0) });
  for (const name of DIGEST_KEYS) {
    const stated = expectedDigests[name];
    if (stated === undefined || stated === digests[name]) continue;
    const replay = name === "templateDigestSha256" ? verifyMetamodelTagDigest(doc, stated) : null;
    if (replay !== null && !replay.ok && replay.diagnostic.code === "MM_TP_TAG_MISMATCH") found.push(replay.diagnostic);
    else push("MM_DIGEST_MISMATCH", name, `stated ${name} disagrees with the recomputed digest`);
  }
  if (found.some((item) => item.severity === "error")) return refusal(unique());
  // Stage 10: the implementing library is the pinned validator, never a caller-chosen scope; v1 EXT entries carry no rule sheet (§4.8).
  const entry: AdmissionEntry = {
    family: "EXT", artifactKind: "profile", profileShape: "engram-profile", generatedBpmn: false,
    qualificationScope: { libraries: [{ id: provenance.validatorPin.packageName, version: provenance.validatorPin.version }], proofSets: [], selections: [{ phase: "registration", readinessPolicy: "none" }] },
    ruleSheetRuleIds: [], ruleSheetPins: [], selections: [], stack: [self], pinsDigest, profilePin: self,
    resultEvidence: request.resultEvidence, corpusDigest: request.corpusDigest, visibility: visibility === "public" ? "public" : "private",
  };
  const retained = request.receipts.filter((item) => isRecord(item) && item.validatorRole === "retained-check" && (item as { severityPolicyDigest?: unknown }).severityPolicyDigest === null);
  const receipt = retained.find((item) => checkAdmission({ entry, receipts: [item] }).admitted);
  if (receipt === undefined) {
    const verdict = checkAdmission({ entry, receipts: retained });
    return refusal([], verdict.admitted ? { admitted: false, code: "missing-receipt", reason: "no single receipt admits the entry" } : verdict);
  }
  return Object.freeze({
    ok: true as const, family: "EXT" as const, lineage, templateId: id, templateVersion: version, visibility, template: deepFreeze(doc), templateBytes, digests,
    nodeTypeIds: Object.freeze(Object.keys(doc.node_types as object).sort()), composedLineagePins: pins, provenance, receipt, auth, warnings: Object.freeze(unique()),
  });
}

/**
 * Pure third-party admission gate (§4.1 stages 1 to 8, 10 and 11). Fail-closed: it repairs nothing, reads time
 * from `context.clock` alone, performs no I/O, loads no partner code (§4.2) and never throws. SemVer progression
 * against registered versions (stage 9) and persistence (stage 12) belong to the TP-6 store.
 */
export function admitThirdPartyTemplate(request: unknown, context: ThirdPartyAdmissionContext): ThirdPartyAdmissionResult {
  try {
    return admit(request, context);
  } catch (error) {
    return refusal([error instanceof Refused ? diag(error.code, error.path, error.message) : diag(SYNTAX, "request", "admission failed closed on an unreadable input or port")]);
  }
}
