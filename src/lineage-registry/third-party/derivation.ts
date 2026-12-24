import type { JsonValue } from "../../json-value.js";
import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { RegisteredTemplateRecord } from "../../metamodel/types.js";
import { computePresentationDigest, isValidPinShape, type ValidationSink } from "../../metamodel/validate-common.js";
import type { CompositionContext } from "../../metamodel/validate-composition.js";
import { validateDomainPolicies } from "../../metamodel/validate-domain-policies.js";
import { validateNodeTypes, validateRelationTypes } from "../../metamodel/validate-nodes.js";
import { validateHardening } from "../../metamodel/validate-state-machines.js";
import { validateIdentity } from "../../metamodel/validate-syntax.js";
import { checkAdmission, type AdmissionEntry, type AdmissionVerdict } from "../../ontology-guardian/admission.js";
import { canonicalBytes, digestOfPreimage } from "../../ontology-guardian/canonical.js";
import type { Receipt } from "../../ontology-guardian/catalog.js";
import { fromInternalDigest, pinsDigestOf, semanticProfileDigest, stableForHash, toInternalDigest } from "../../ontology-guardian/digests.js";
import type { DigestEvidence, Pin } from "../../ontology-guardian/types.js";
import { PROFILE_BUNDLE_SCHEMA_V1, bundleProfile } from "../../profile-bundle.js";
import { isRecord } from "../../profile-validate.js";
import { Refused, SYNTAX, type Code } from "./admit-input.js";
import { validateThirdPartyComposition, type CompositionTargetRecord } from "./composition.js";
import type { ThirdPartyCompositionPin, ThirdPartyLineageId, ThirdPartyLineageStoredRow, ThirdPartyProvenance, ThirdPartyVisibility } from "./contracts.js";
import { validateNoCrossEmissionProfile } from "./cross-emission.js";
import type { ThirdPartyDiagnostic } from "./diagnostics.js";

/*
 * The one derivation of a third-party template. Admission computes digests through it and a stored row is
 * recomputed through it, so a row can never be refused on read-back for a formula that differs from admission's.
 */

export type TemplateDocument = Record<string, JsonValue>;
export type RegistryTarget = CompositionTargetRecord & { readonly nodeTypeIds?: readonly string[] };
export type Push = (code: Code, path: string, message: string) => void;
export interface TemplateBundle { readonly json: string; readonly digest: Sha256Digest }

/**
 * Bundle contract (§3.1 `bundleDigest`), decided by the document alone:
 * - no composed pin: the `ProfileBundleV1` that `bundleProfile` builds, and its digest;
 * - composed pins: `bundleProfile` knows no external endpoint, so the digest is the SHA-256 of the RFC 8785 bytes of
 *   `{ schema, document, registries, registriesMode: "bindings-only" }`, where `document` is the portable projection
 *   (`stableForHash`) without `presentation_hash`, and each registry is `{ binding, recordCount: null, recordsDigest:
 *   "not_bundled" }`. This is the preimage of `composedBundle` in the v1 registry (`../store.ts`), which exports
 *   nothing; the TP-6 suite holds both to the same bytes. Changing it invalidates every stored composed row.
 */
export function bundleOfTemplate(text: string, doc: TemplateDocument, composed: boolean): TemplateBundle {
  if (!composed) {
    const bundled = bundleProfile(text);
    if (!bundled.ok) throw new Refused(SYNTAX, "template", `profile bundler refuses the template (${bundled.refusalCode})`);
    return { json: canonicalBytes(bundled.bundle), digest: fromInternalDigest(bundled.bundle.digest) };
  }
  const { presentation_hash: _stated, ...authored } = doc;
  const document = stableForHash(authored) as { readonly registries?: Readonly<Record<string, unknown>> };
  const bindings = Object.entries(document.registries ?? {});
  const sealed = { schema: PROFILE_BUNDLE_SCHEMA_V1, registriesMode: "bindings-only" };
  const digest = digestOfPreimage({ ...sealed, document, registries: Object.fromEntries(bindings.map(([id, binding]) => [id, { binding, recordCount: null, recordsDigest: "not_bundled" }])) });
  const json = canonicalBytes({
    ...sealed, digest, profileId: doc.id, profileVersion: doc.version,
    profileHash: toInternalDigest(semanticProfileDigest(doc)), presentationHash: toInternalDigest(computePresentationDigest(doc)),
    documentProjection: document, composedLineagePins: doc.composed_lineage_pins,
    registries: Object.fromEntries(bindings.map(([id, binding]) => [id, { registryId: id, binding, recordCount: null, recordsDigest: null }])),
  });
  return { json, digest: fromInternalDigest(digest) };
}

/** The row columns that are a function of the template alone (`rawSha256` depends on its exact bytes). */
export type DerivedColumns = Pick<ThirdPartyLineageStoredRow, "templateId" | "templateVersion" | "metamodelVersion" | "profileRole" | "templateDigestSha256" | "presentationDigest"
  | "pinsDigest" | "bundleDigest" | "mappingDigestSha256" | "parentPin" | "mappingPin" | "composedLineagePins" | "nodeTypeIds" | "pinnedBundleJson">;

export function deriveTemplate(text: string, doc: TemplateDocument, pins: readonly ThirdPartyCompositionPin[]): { readonly self: Pin; readonly columns: DerivedColumns } {
  const templateDigestSha256 = semanticProfileDigest(doc);
  const self: Pin = { id: String(doc.id), version: String(doc.version), contentDigest: toInternalDigest(templateDigestSha256) };
  const layers = [self, ...pins.map((pin): Pin => ({ id: pin.templateId, version: pin.templateVersion, contentDigest: toInternalDigest(pin.templateDigestSha256) }))];
  const mappingPin = (doc.mapping_pin as unknown as Pin | undefined) ?? null;
  const bundle = bundleOfTemplate(text, doc, pins.length > 0);
  return {
    self,
    columns: {
      templateId: self.id, templateVersion: self.version, metamodelVersion: doc.metamodel_version as DerivedColumns["metamodelVersion"], profileRole: "domain",
      templateDigestSha256, presentationDigest: computePresentationDigest(doc), pinsDigest: fromInternalDigest(pinsDigestOf({ layers, mappingDigest: mappingPin?.contentDigest })),
      bundleDigest: bundle.digest, mappingDigestSha256: mappingPin === null ? null : fromInternalDigest(mappingPin.contentDigest),
      parentPin: (doc.parent_pin as unknown as Pin | undefined) ?? null, mappingPin, composedLineagePins: pins,
      nodeTypeIds: Object.freeze(Object.keys(doc.node_types as object).sort()), pinnedBundleJson: bundle.json,
    },
  };
}

/**
 * Stages 4, 6, 7 and 8: the metamodel sub-gates run under the widened composition, since the v1 entry gate stays closed
 * to ext.* (§4.6 rule 1). Without a `registry` (a stored row read back) pins are checked for shape alone, so that a
 * row stays readable whatever later happens to its targets (§5.2).
 */
export function gateTemplate(doc: TemplateDocument, lineage: ThirdPartyLineageId, sink: ValidationSink, found: ThirdPartyDiagnostic[], push: Push, registry?: readonly RegistryTarget[], visibility?: ThirdPartyVisibility): { readonly id: string | null; readonly version: string | null; readonly pins: readonly ThirdPartyCompositionPin[] } {
  const { id, version } = validateIdentity(doc, sink);
  const closedGate = sink.diagnostics.findIndex((item) => item.path === "lineage");
  if (closedGate >= 0) sink.diagnostics.splice(closedGate, 1);
  if (doc.lineage !== lineage) push("MM_TP_PUBLISHER_SCOPE_VIOLATION", "lineage", "template names another lineage than the authorized one");
  if (doc.profile_role !== undefined && doc.profile_role !== "domain") push("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION", "profile_role", "only domain profiles are admitted in a third-party lineage; partner-authored bridges are an open point (§4.7 item 4)");
  const composed = validateThirdPartyComposition(doc, { registry, visibility });
  found.push(...validateNoCrossEmissionProfile(doc), ...composed.diagnostics);
  const pins = composed.ok ? composed.pins : [];
  const targets = pins.map((pin) => [pin.importAlias, registry?.find((row) => row.lineage === pin.lineage && row.templateId === pin.templateId && row.templateVersion === pin.templateVersion)] as const);
  if (composed.ok) {
    const composition = { pinByAlias: new Map(pins.map((pin) => [pin.importAlias, pin])), targetByAlias: new Map(targets) as unknown as Map<string, RegisteredTemplateRecord> } as unknown as CompositionContext;
    const states = new Set<string>();
    const known = validateNodeTypes(doc, composition, sink, states);
    validateHardening(doc.hardening, sink, states);
    validateRelationTypes(doc, known, composition, sink);
    validateDomainPolicies(doc.domain_policies, states, sink);
  }
  for (const [field, code] of [["parent_pin", "MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH"], ["mapping_pin", "MM_VERSION_UNMAPPED_BREAKING_RENAME"]] as const) if (doc[field] !== undefined && !isValidPinShape(doc[field], field)) push(code, field, `${field} must be a valid Pin`);
  return { id, version, pins };
}

export interface ReceiptSubject {
  readonly self: Pin;
  readonly pinsDigest: Sha256Digest;
  readonly provenance: ThirdPartyProvenance;
  readonly visibility: string;
  readonly corpusDigest: string;
  readonly resultEvidence: DigestEvidence;
}

/** Stage 10: the implementing library is the pinned validator, never a caller-chosen scope; v1 EXT entries carry no rule sheet (§4.8). */
export function admittingReceipt(subject: ReceiptSubject, receipts: readonly Receipt[]): Receipt | Extract<AdmissionVerdict, { admitted: false }> {
  const { self, provenance, corpusDigest, resultEvidence } = subject;
  const entry: AdmissionEntry = {
    family: "EXT", artifactKind: "profile", profileShape: "engram-profile", generatedBpmn: false,
    qualificationScope: { libraries: [{ id: provenance.validatorPin.packageName, version: provenance.validatorPin.version }], proofSets: [], selections: [{ phase: "registration", readinessPolicy: "none" }] },
    ruleSheetRuleIds: [], ruleSheetPins: [], selections: [], stack: [self], pinsDigest: toInternalDigest(subject.pinsDigest), profilePin: self,
    resultEvidence, corpusDigest, visibility: subject.visibility === "public" ? "public" : "private",
  };
  const retained = receipts.filter((item) => isRecord(item) && item.validatorRole === "retained-check" && (item as { severityPolicyDigest?: unknown }).severityPolicyDigest === null);
  const receipt = retained.find((item) => checkAdmission({ entry, receipts: [item] }).admitted);
  if (receipt !== undefined) return receipt;
  const verdict = checkAdmission({ entry, receipts: retained });
  return verdict.admitted ? { admitted: false, code: "missing-receipt", reason: "no single receipt admits the entry" } : verdict;
}
