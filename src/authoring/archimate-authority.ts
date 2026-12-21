// Narrow ArchiMate@2 authority adapter for domain ontologies.
// Keeps diagram-matrix-data, diagram-profiles, diagram-registry, metamodel-pins,
// and notation-table.json behind the bounded ./authoring surface.
import notation from "../diagram-pivot/notation-table.json" with { type: "json" };
import {
  ARCHIMATE_CATALOGUE,
  expandMatrixTuples,
  matrixAllows,
  type MatrixTuple,
} from "../ontology-guardian/diagram-matrix-data.js";
import { ARCHIMATE_V2 } from "../ontology-guardian/diagram-profiles.js";
import { ARCHIMATE_V2_PIN } from "../ontology-guardian/diagram-registry.js";
import { NATIVE_EXACT_PINS } from "../sheet-ontology/metamodel-pins.js";

const PROFILE_ID = "archimate@2";
type Constraint = { kind: string; matrixId: string; tuples: MatrixTuple[] };

let cachedCoreTuples: MatrixTuple[] | undefined;
let cachedGovernedTuples: MatrixTuple[] | undefined;

function matrixAuthorities(): { core: MatrixTuple[]; governed: MatrixTuple[] } {
  if (cachedCoreTuples === undefined || cachedGovernedTuples === undefined) {
    cachedCoreTuples = expandMatrixTuples();
    const constraints = ARCHIMATE_V2.declaration.constraints as unknown as Constraint[];
    const matrices = new Map(constraints.map((c) => [`${c.kind}/${c.matrixId}`, c.tuples]));
    cachedGovernedTuples = matrices.get("relationship-matrix/archimate-3.2")!;
  }
  return { core: cachedCoreTuples, governed: cachedGovernedTuples };
}

const archimateRows = notation.rows.filter((r) => r.profile === PROFILE_ID);
const catalogueRows = ARCHIMATE_CATALOGUE.map(({ id, layer, aspect }) => ({ id, layer, aspect }));

/** Check whether the ArchiMate 3.2 core matrix (and optionally the governed matrix) allows a tuple. */
export function archimateMatrixAllows(
  relationType: string,
  sourceType: string,
  targetType: string,
  includeGoverned = false,
): boolean {
  const { core, governed } = matrixAuthorities();
  if (!matrixAllows(core, relationType, sourceType, targetType)) return false;
  return !includeGoverned || matrixAllows(governed, relationType, sourceType, targetType);
}

/** Read the live ArchiMate@2 notation, catalogue, pin, and exact-pin authority records. */
export function getArchimateAuthority() {
  const exactPins = NATIVE_EXACT_PINS
    .filter((p) => p.profileId === PROFILE_ID)
    .map(({ metamodel, profileId, ref, coordinate, contentDigest, artifactDigest }) =>
      ({ metamodel, profileId, ref, coordinate, contentDigest, artifactDigest }));
  return {
    notation: { pin: notation.pin, rows: archimateRows },
    catalogue: catalogueRows,
    native: {
      profileId: PROFILE_ID,
      coordinate: "0.2.0",
      ref: "2.0.0",
      contentDigest: ARCHIMATE_V2.contentDigest,
      artifactDigest: ARCHIMATE_V2.artifactDigest,
    },
    registryPin: ARCHIMATE_V2_PIN,
    exactPins,
  };
}
