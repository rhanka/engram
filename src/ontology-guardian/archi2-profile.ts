// archi@2 declaration + pin + corpus (PLAN P1). Frozen pre-pin: authored externalVendor stays; dataEntityRef bare text; §3.4 beyond D6+S2S out.
import { canonicalBytes, sha256Hex } from "./canonical.js";
import { contentDiagramDigest } from "./digests.js";
import type { GovernedProfile } from "./diagram-profiles.js";
import type { CorpusFixturePin } from "./diagram-registry.js";
import { ARCHI2_KINDS, ARCHI2_LIFECYCLE } from "./archi2-kinds.js";
import { ARCHI2_RELATIONS, ARCHI2_TUPLES } from "./archi2-relations.js";
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const c of Object.values(value)) {
    deepFreeze(c);
  }
  return value;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const role = (name: string, ts: readonly string[]) => ({ role: name, cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: [...ts] });
const commonRelation = [{ name: "lifecycle", kind: "enum" as const, values: [...ARCHI2_LIFECYCLE], required: true },
  { name: "evidence", kind: "collection" as const, required: true, item: { kind: "text" as const, maxLength: 200 }, minItems: 1, maxItems: 8 },
  { name: "label", kind: "text" as const, maxLength: 120 }];
export const ARCHI2_DECLARATION = deepFreeze({
  id: "archi@2", name: "archi", version: 2, completeness: "complete" as const, entityTypes: clone(ARCHI2_KINDS), portTypes: [], notes: [],
  relationTypes: ARCHI2_RELATIONS.map(([id, S, T, h, extra]) => ({
    id, label: id, direction: "directed", roles: [role("source", S), role("target", T)],
    attributes: [...commonRelation, ...extra.map((a) => clone(a))],
    ...(h ? { hierarchy: { id: h, shape: "tree", parentRole: "target", childRole: "source" } } : {}),
  })),
  constraints: [
    ...ARCHI2_RELATIONS.filter((r) => r[3] !== null).map(([id, , , h]) => ({
      kind: "hierarchy", relationType: id, hierarchyId: h!, parentRole: "target", childRole: "source" })),
    { kind: "acyclic-hierarchy", hierarchyId: "archi2-composition" },
    { kind: "required-parent", childTypes: ["component"], parentFamilyRoots: ["package"], hierarchyId: "archi2-composition" },
    { kind: "relationship-matrix", matrixId: "archi-2", sourceRole: "source", targetRole: "target", tuples: clone(ARCHI2_TUPLES) },
  ], limits: { maxEntities: 100000, maxRelations: 500000, maxEndpointsPerRelation: 2 },
});
export const ARCHI_V2: GovernedProfile = deepFreeze({ declaration: ARCHI2_DECLARATION,
  artifactDigest: sha256Hex(canonicalBytes(ARCHI2_DECLARATION)), contentDigest: contentDiagramDigest({
    profile: "archi@2", completeness: "complete", entityTypes: ARCHI2_KINDS, portTypes: [],
    relationTypes: ARCHI2_DECLARATION.relationTypes, constraints: ARCHI2_DECLARATION.constraints,
    limits: ARCHI2_DECLARATION.limits, notes: [] }) });
export const ARCHI_V2_PIN = deepFreeze({ id: "archi", version: "2.0.0", contentDigest: ARCHI_V2.contentDigest });
export const ARCHI2_CORPUS_REF = "engram:diagram-archi2-corpus/1" as const;
export const ARCHI2_CORPUS_FIXTURES: readonly CorpusFixturePin[] = deepFreeze([
  { path: "tests/fixtures/archi2/mandat-generic/document.json", sha256: "9f10d987fb39ac9b9b571b4873b3c2e6d0bee5179b5882de9f2cd2d22ddf6f97" },
  { path: "tests/fixtures/archi2/mandat-v2/document.json", sha256: "1427ceb3bf4b1a0a2663066df2a43775d82d9409d275870f2db4aa0e6644f96c" },
  { path: "tests/fixtures/archi2/usine-generic/document.json", sha256: "4dc782529e2ea51aec93ba9769f3b556cb953940e699a90530c9177dcf497954" },
]);
export const ARCHI2_CORPUS_DIGEST = sha256Hex(canonicalBytes({ corpus: ARCHI2_CORPUS_REF, fixtures: ARCHI2_CORPUS_FIXTURES }));
