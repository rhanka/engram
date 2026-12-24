import type { JsonValue } from "../../json-value.js";
import type { MetamodelPrivacyContext } from "../../metamodel/types.js";
import { computePresentationDigest, type ValidationSink } from "../../metamodel/validate-common.js";
import { validatePrivacyDenylist } from "../../metamodel/validate-privacy.js";
import { parseAndProjectInput, validateDigests } from "../../metamodel/validate-syntax.js";
import type { AdmissionVerdict } from "../../ontology-guardian/admission.js";
import { sha256Hex } from "../../ontology-guardian/canonical.js";
import type { Receipt } from "../../ontology-guardian/catalog.js";
import { fromInternalDigest, semanticProfileDigest } from "../../ontology-guardian/digests.js";
import { deepFreeze } from "../../ontology-profile.js";
import { isRecord } from "../../profile-validate.js";
import { DIGEST_KEYS, Refused, SYNTAX, checkProvenance, diag, readAdmissionRequest, snapshot, unknownKey, type Code, type ThirdPartyAdmissionDigests } from "./admit-input.js";
import { verifyThirdPartyMandate, type ThirdPartyAuthContext, type ThirdPartyAuthResult } from "./auth.js";
import { verifyMetamodelTagDigest } from "./bridge.js";
import { resolvePublisherCharter } from "./charter.js";
import { THIRD_PARTY_MAX_TEMPLATE_BYTES, type ThirdPartyCompositionPin, type ThirdPartyLineageId, type ThirdPartyProvenance, type ThirdPartyVisibility } from "./contracts.js";
import { admittingReceipt, deriveTemplate, gateTemplate, type RegistryTarget } from "./derivation.js";
import { createThirdPartyDiagnostic, type ThirdPartyDiagnostic } from "./diagnostics.js";
import { validateThirdPartyLineageId } from "./identity.js";

export type { ThirdPartyAdmissionDigests, ThirdPartyAdmissionRequest } from "./admit-input.js";

/** Trusted host ports; an omitted `registry` resolves no pin, so every composed pin refuses. */
export interface ThirdPartyAdmissionContext extends ThirdPartyAuthContext {
  readonly registry?: readonly RegistryTarget[];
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
  // Stages 4, 6, 7, 8.
  const { doc } = parsed;
  snapshot(doc, "template", 0, { size: 0 });
  const { id, version, pins } = gateTemplate(doc, lineage, sink, found, push, context.registry ?? [], visibility);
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
  const { self, columns } = deriveTemplate(text, doc, pins);
  const { pinsDigest, bundleDigest, nodeTypeIds } = columns;
  const digests: ThirdPartyAdmissionDigests = Object.freeze({ rawSha256, templateDigestSha256, presentationDigest, pinsDigest, bundleDigest });
  for (const name of DIGEST_KEYS) {
    const stated = expectedDigests[name];
    if (stated === undefined || stated === digests[name]) continue;
    const replay = name === "templateDigestSha256" ? verifyMetamodelTagDigest(doc, stated) : null;
    if (replay !== null && !replay.ok && replay.diagnostic.code === "MM_TP_TAG_MISMATCH") found.push(replay.diagnostic);
    else push("MM_DIGEST_MISMATCH", name, `stated ${name} disagrees with the recomputed digest`);
  }
  if (found.some((item) => item.severity === "error")) return refusal(unique());
  const receipt = admittingReceipt({ self, pinsDigest, provenance, visibility, corpusDigest: request.corpusDigest, resultEvidence: request.resultEvidence }, request.receipts);
  if (!("receiptKind" in receipt)) return refusal([], receipt);
  return Object.freeze({
    ok: true as const, family: "EXT" as const, lineage, templateId: id, templateVersion: version, visibility, template: deepFreeze(doc), templateBytes, digests,
    nodeTypeIds, composedLineagePins: pins, provenance, receipt, auth, warnings: Object.freeze(unique()),
  });
}

/**
 * Pure third-party admission gate (§4.1 stages 1 to 8, 10 and 11). Fail-closed: it repairs nothing, reads time
 * from `context.clock` alone, performs no I/O, loads no partner code (§4.2) and never throws. SemVer progression
 * against registered versions (stage 9) and persistence (stage 12) belong to `store.ts`.
 */
export function admitThirdPartyTemplate(request: unknown, context: ThirdPartyAdmissionContext): ThirdPartyAdmissionResult {
  try {
    return admit(request, context);
  } catch (error) {
    return refusal([error instanceof Refused ? diag(error.code, error.path, error.message) : diag(SYNTAX, "request", "admission failed closed on an unreadable input or port")]);
  }
}
