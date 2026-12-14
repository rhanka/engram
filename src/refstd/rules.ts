// Reference-standard@1 rule-sheet descriptor, pin, and closed relation/layer checks (lot R1).
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { Pin } from "../ontology-guardian/types.js";

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    if (!Object.isFrozen(value)) Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

const SAME_BASE_TYPES = [
  "GlossaryTerm", "Capability", "Process", "InformationClass", "DataEntity", "Component", "MessageObject",
] as const;

const LAYERED_TYPES = [
  "GlossaryTerm", "Capability", "Process", "InformationClass", "DataEntity", "ProductElement", "Component", "MessageObject",
] as const;

const samePairs = (types: readonly string[]): readonly (readonly [string, string])[] =>
  types.map((t) => [t, t] as const);

export const REFSTD_RULES_DESCRIPTOR = deepFreeze({
  id: "refstd-rules",
  version: "1.0.0",
  profile: "reference-standard@1",
  layerKinds: {
    none: ["Standard", "Layer"],
    glossary: ["GlossaryTerm"],
    capability: ["Capability"],
    process: ["Process"],
    information: ["InformationClass"],
    data: ["DataEntity", "DataAttribute"],
    product: ["ProductElement"],
    component: ["Component"],
    messaging: ["MessageObject", "DataAttribute"],
  },
  standardKinds: ["sector-core", "external"],
  licenseStatuses: ["open", "licensed", "interface", "unverified"],
  sourceAccessValues: ["public", "member", "subscriber", "licensed-copy"],
  evidenceValues: ["read", "snippet", "third-party", "not-found"],
  nodeColumns: ["standard", "version", "source_access", "license_status", "evidence", "source_ref", "definition"],
  relationMatrix: {
    has_layer: [["Standard", "Layer"]],
    in_layer: LAYERED_TYPES.map((t) => [t, "Layer"] as const),
    has_attribute: [["DataEntity", "DataAttribute"], ["MessageObject", "DataAttribute"]],
    composes: samePairs(LAYERED_TYPES),
    specializes: samePairs(SAME_BASE_TYPES),
    associates: samePairs(SAME_BASE_TYPES),
    defines: [...LAYERED_TYPES.filter((t) => t !== "GlossaryTerm"), "DataAttribute"].map((t) => ["GlossaryTerm", t] as const),
    realizes: [["DataEntity", "InformationClass"], ["MessageObject", "InformationClass"]],
    supports: [["Process", "Capability"], ["Component", "Capability"]],
    uses: [
      ["Process", "Component"], ["Process", "InformationClass"], ["Process", "DataEntity"], ["Process", "MessageObject"],
      ["Component", "InformationClass"], ["Component", "DataEntity"], ["Component", "MessageObject"],
      ["ProductElement", "Capability"], ["ProductElement", "Process"], ["ProductElement", "Component"],
      ["ProductElement", "InformationClass"], ["ProductElement", "DataEntity"], ["ProductElement", "MessageObject"],
    ],
  },
} as const);

/** Pinned digest for reference-standard@1 rule sheet. */
export const REFSTD_RULES_PIN: Pin = deepFreeze({
  id: REFSTD_RULES_DESCRIPTOR.id,
  version: REFSTD_RULES_DESCRIPTOR.version,
  contentDigest: digestOfPreimage(REFSTD_RULES_DESCRIPTOR),
});

export type RefstdLayerKind = keyof typeof REFSTD_RULES_DESCRIPTOR.layerKinds;
export type RefstdRelationType = keyof typeof REFSTD_RULES_DESCRIPTOR.relationMatrix;
export type RefstdNodeType = (typeof REFSTD_RULES_DESCRIPTOR.layerKinds)[RefstdLayerKind][number];
export type RefstdStandardKind = (typeof REFSTD_RULES_DESCRIPTOR.standardKinds)[number];
export type RefstdLicenseStatus = (typeof REFSTD_RULES_DESCRIPTOR.licenseStatuses)[number];
export type RefstdSourceAccess = (typeof REFSTD_RULES_DESCRIPTOR.sourceAccessValues)[number];
export type RefstdEvidence = (typeof REFSTD_RULES_DESCRIPTOR.evidenceValues)[number];
export type RefstdNodeColumn = (typeof REFSTD_RULES_DESCRIPTOR.nodeColumns)[number];

export type RelationAdmission =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly code: "refstd-input-invalid" | "refstd-relation-layer-disallowed";
      readonly reason: string;
    };

const KNOWN_NODES: ReadonlySet<string> = new Set(Object.values(REFSTD_RULES_DESCRIPTOR.layerKinds).flat());
const MATRIX = REFSTD_RULES_DESCRIPTOR.relationMatrix as Record<string, readonly (readonly [string, string])[]>;
const LAYERS = REFSTD_RULES_DESCRIPTOR.layerKinds as Record<string, readonly string[]>;

/** Closed check whether a node type is admitted in a given layer kind; never throws. */
export function nodeTypeAllowedInLayer(nodeType: string, layerKind: string): boolean {
  if (typeof nodeType !== "string" || typeof layerKind !== "string") return false;
  if (!Object.prototype.hasOwnProperty.call(LAYERS, layerKind)) return false;
  return LAYERS[layerKind]?.includes(nodeType) ?? false;
}

/** Closed check whether (relationType, sourceType, targetType) is admitted by reference-standard@1; never throws. */
export function checkRelationAllowed(
  relationType: string,
  sourceType: string,
  targetType: string,
): RelationAdmission {
  if (typeof relationType !== "string" || typeof sourceType !== "string" || typeof targetType !== "string") {
    return { allowed: false, code: "refstd-input-invalid", reason: "Relation type and endpoints must be strings." };
  }
  if (!Object.prototype.hasOwnProperty.call(MATRIX, relationType)) {
    return { allowed: false, code: "refstd-input-invalid", reason: `Unknown relation type "${relationType}".` };
  }
  if (!KNOWN_NODES.has(sourceType) || !KNOWN_NODES.has(targetType)) {
    return { allowed: false, code: "refstd-input-invalid", reason: `Unknown node type in "${sourceType}" -> "${targetType}".` };
  }
  const pairs = MATRIX[relationType] ?? [];
  const ok = pairs.some(([s, t]) => s === sourceType && t === targetType);
  return ok
    ? { allowed: true }
    : {
        allowed: false,
        code: "refstd-relation-layer-disallowed",
        reason: `Relation "${relationType}" disallows "${sourceType}" -> "${targetType}".`,
      };
}
