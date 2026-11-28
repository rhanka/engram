import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";
import type { PublicRuleSheetRef } from "../ontology-guardian/catalog.js";
import { contentDiagramDigest, pinsDigestOf } from "../ontology-guardian/digests.js";
import type { OntologyRecord, Pin } from "../ontology-guardian/types.js";
import { loadBpmnDescriptor } from "./descriptor.js";
import { generateProfile } from "./profile.js";
import classes from "./tables/classes.json" with { type: "json" };
import draftCorpus from "./tables/draft-corpus.json" with { type: "json" };
import excluded from "./tables/excluded-slots.json" with { type: "json" };
import requiredSlots from "./tables/required-slots.json" with { type: "json" };
import tiers from "./tables/tiers.json" with { type: "json" };

// The catalog owns these JSON objects. Freezing children keeps embedded declarations and stored digests in sync.
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const declaration = generateProfile(loadBpmnDescriptor(), { classes, excluded, requiredSlots, tiers });
const contentDigest = contentDiagramDigest({ ...declaration, profile: declaration.id });

export const BPMN_V2 = deepFreeze({
  declaration, contentDigest, artifactDigest: sha256Hex(canonicalBytes(declaration)),
});
export const BPMN_V2_PIN = deepFreeze({
  id: declaration.name, version: `${declaration.version}.0.0`, contentDigest,
} as const satisfies Pin);

const canonicalRef = `engram:${declaration.id}`;
const stack = [BPMN_V2_PIN] as const;
// L2e-5 supplies the unit sheet and its selections. Only existing sheets enter the draft pins digest.
const ruleSheets: readonly PublicRuleSheetRef[] = [];
const shared = {
  namespace: "diagram", owner: "engram", lifecycle: "draft", completeness: declaration.completeness,
  visibility: "public", profileShape: "diagram-profile", artifactKind: "base",
  // §6.7 pins the two neutral examples by raw SHA-256. L3a/L3b extend the corpus manifest.
  corpusRef: { ref: draftCorpus.corpus, digest: sha256Hex(canonicalBytes(draftCorpus)) },
  digests: { contentDigest, pinsDigest: pinsDigestOf({ layers: stack, ruleSheets: ruleSheets.map((s) => s.sheetPin) }),
    resultEvidence: { evidenceState: "unresolved" } },
  lineage: { parents: [], mappings: [], migrations: [] }, consumers: [],
} as const;

export const RECORD_BPMN_V2 = deepFreeze({
  ...shared, id: BPMN_V2_PIN.id, version: BPMN_V2_PIN.version, profileRef: { canonicalRef, contentDigest },
} as const satisfies OntologyRecord);
