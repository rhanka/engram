/**
 * Entry of the third-party lineage registration (lots TP-0 to TP-7). Closed re-export surface: it adds no predicate, and the
 * input readers, refusal classes, digest derivation and row sealing stay internal to their modules. It is not yet a package subpath.
 */
export { admitThirdPartyTemplate } from "./admit.js";
export type { ThirdPartyAdmissionContext, ThirdPartyAdmissionDigests, ThirdPartyAdmissionRequest, ThirdPartyAdmissionResult } from "./admit.js";
export { thirdPartyRegistrationRight, verifyThirdPartyMandate } from "./auth.js";
export type { ThirdPartyAuthContext, ThirdPartyAuthRequest, ThirdPartyAuthResult } from "./auth.js";
export { validateBridgeCoReview, validateBridgeProfile, verifyMetamodelTagDigest } from "./bridge.js";
export type { BridgeCoReviewOptions, BridgeValidationOptions, BridgeValidationResult, MetamodelTagDigestResult } from "./bridge.js";
export { createStaticPublisherCharterStore, validatePublisherCharter } from "./charter.js";
export type { PublisherCharterStorePort, PublisherCharterValidationResult } from "./charter.js";
export { THIRD_PARTY_MAX_COMPOSITION_TARGETS, validateThirdPartyComposition } from "./composition.js";
export type { CompositionTargetRecord, ThirdPartyCompositionOptions, ThirdPartyCompositionResult } from "./composition.js";
export {
  THIRD_PARTY_ALLOWED_LICENCES, THIRD_PARTY_CATALOG_DEFAULT_LIMIT, THIRD_PARTY_CATALOG_MAX_LIMIT, THIRD_PARTY_CHARTER_SCHEMA, THIRD_PARTY_LINEAGE_MAX_LENGTH,
  THIRD_PARTY_LINEAGE_RE, THIRD_PARTY_MAX_TEMPLATE_BYTES, THIRD_PARTY_PUBLISHER_MAX_LENGTH, THIRD_PARTY_REGISTRY_SCHEMA_VERSION,
} from "./contracts.js";
export type {
  AllowedThirdPartyLicence, AnyLineageId, BuiltinLineageId, CatalogViewerContext, CoReviewSignoff, LineageSummary, PublisherCharterStatus, TemplateLifecycleState,
  ThirdPartyCompositionPin, ThirdPartyLineageId, ThirdPartyLineageStoredRow, ThirdPartyMetamodelVersion, ThirdPartyProfileRole, ThirdPartyProvenance, ThirdPartyPublisherCharter, ThirdPartyVisibility,
} from "./contracts.js";
export { validateNoCrossEmissionExtraction, validateNoCrossEmissionProfile } from "./cross-emission.js";
export { THIRD_PARTY_DIAGNOSTIC_CODES, THIRD_PARTY_DIAGNOSTIC_SEVERITY, isThirdPartyDiagnosticCode } from "./diagnostics.js";
export type { ThirdPartyDiagnostic, ThirdPartyDiagnosticCode, ThirdPartyDiagnosticSeverity } from "./diagnostics.js";
export { BUILTIN_LINEAGE_IDS, checkImportAliasShadow, isBuiltinLineageId, isThirdPartyLineageId, validateThirdPartyLineageId } from "./identity.js";
export type { ThirdPartyIdentityOptions, ThirdPartyIdentityResult } from "./identity.js";
export { THIRD_PARTY_LIFECYCLE_TRANSITIONS, THIRD_PARTY_LIFECYCLE_USAGE, checkNewInstance } from "./lifecycle.js";
export type { LifecycleAct, LifecycleInitiator, ThirdPartyLifecycleEvent, ThirdPartyStoredEntry } from "./lifecycle.js";
export { createCrossLineageCatalog } from "./query.js";
export type {
  CatalogBridgeTarget, CatalogListResult, CatalogLookup, CatalogPaging, CatalogRefusal, CatalogResolveResult, CatalogTemplateKey, CatalogTemplateSummary, CrossLineageCatalogPorts,
  CrossLineageCatalogQueryPort, DependencyEdge, DependencyGraphQuery, DependencyGraphResult, DependencyNode, ListCatalogTemplatesFilter, ListLineagesFilter,
} from "./query.js";
export type { ThirdPartyLineageKey, ThirdPartyLineageRecord } from "./row.js";
export { createInMemoryThirdPartyStorage, createThirdPartyLineageStore } from "./store.js";
export type { ThirdPartyGovernancePort, ThirdPartyLineageStore, ThirdPartyStoragePort, ThirdPartyStoreOptions, ThirdPartyStoreRefusal } from "./store.js";
