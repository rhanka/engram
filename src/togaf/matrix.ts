import { isDeepStrictEqual } from "node:util";
import { expandMatrixTuples, matrixAllows, type MatrixTuple } from "../ontology-guardian/diagram-matrix-data.js";
import { ARCHIMATE_V2 } from "../ontology-guardian/diagram-profiles.js";
import { sparxAllows, sparxElement, type ArchimatePolicy } from "./carriers.js";
import { diagnose, issue } from "./diagnostics.js";

export interface Carrier { role: string; kind?: string; type: string; id: string }
interface Claim {
  type: string;
  ends: readonly { role: string; entity: string }[];
  directed: boolean;
}
interface Fact {
  predicate: keyof typeof mappings;
  from?: Carrier;
  to?: Carrier;
  claim: Claim;
  original?: { predicate: string; roles: readonly string[]; edge: Claim };
}
export type Projection = Carrier | Fact;
type Target = "core" | "sparx";

// Model roles are given in native order. Aggregation reverses that order in the diagram.
const mappings = {
  realizes: ["SBB", "ABB", "realization"], satisfies: ["ABB", "Requirement", "realization"],
  specializesAbb: ["ABB", "ABB", "specialization"], specializesSbb: ["SBB", "SBB", "specialization"],
  abbAt: ["ABB", "Plateau", "aggregation"], sbbAt: ["SBB", "Plateau", "aggregation"],
  guides: ["ABB", "SBB", "association"], supports: ["ABB", "Capability", "association"],
  governedBy: ["ABB", "Principle", "association"], constrains: ["Constraint", "ABB", "association"],
  baseline: ["Gap", "Plateau", "association"], target: ["Gap", "Plateau", "association"],
  beforeAbb: ["Gap", "ABB", "association"], afterAbb: ["Gap", "ABB", "association"],
  beforeSbb: ["Gap", "SBB", "association"], afterSbb: ["Gap", "SBB", "association"],
  addresses: ["WorkPackage", "Gap", "association"],
} as const;

const core = expandMatrixTuples();
type Constraint = { kind: string; matrixId: string; tuples: MatrixTuple[] };
const constraints = ARCHIMATE_V2.declaration.constraints as unknown as Constraint[];
const matrices = new Map(constraints.map(c => [c.kind + "/" + c.matrixId, c.tuples]));
const governed = matrices.get("relationship-matrix/archimate-3.2")!;

function permits(target: Target, fact: Fact, from: Carrier, to: Carrier) {
  const { predicate, claim, original } = fact;
  if (typeof predicate !== "string" || !Object.hasOwn(mappings, predicate)) return false;
  const [left, right, type] = mappings[predicate];
  if (from.role !== left || to.role !== right || from.id === to.id) return false;
  if (type === "specialization" && from.type !== to.type) return false;
  const [a, b] = type === "aggregation" ? [to, from] : [from, to];
  const ends = [{ role: "source", entity: a.id }, { role: "target", entity: b.id }];
  const directed = type === "association" ? claim.directed : true;
  if (!isDeepStrictEqual(claim, { type, ends, directed })) return false;
  if (type === "association" && !isDeepStrictEqual(original, { predicate, roles: [left, right], edge: claim })) return false;
  return matrixAllows(core, type, a.type, b.type) && matrixAllows(governed, type, a.type, b.type)
    && (target === "core" || sparxAllows(type, a.type, b.type));
}

/** One standalone element or one validated active fact. No assertion is inferred or changed. */
export function createProjection(policy: ArchimatePolicy) {
  const blocks = new Map(Object.entries(policy.blocks)), context = new Map(Object.entries(policy.context));
  function legal({ role, kind, type }: Carrier) {
    if (role === "ABB" || role === "SBB") return blocks.get(kind!)?.[role].includes(type);
    return context.get(role) === type;
  }
  function check(target: Target, input: Projection) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return issue("bindings", 0, "togaf-shape-invalid");
    if (!("predicate" in input)) {
      if (!legal(input) || (target === "sparx" && !sparxElement(input.type)))
        return issue("bindings", 0, "togaf-carrier-invalid");
      return undefined;
    }
    const { from, to } = input;
    if (!from || !to) return "omitted";
    if (!legal(from) || !legal(to)) return issue("edges", 0, "togaf-carrier-invalid");
    if (input.predicate === "realizes" && !policy.pairs.core[from.type]?.includes(to.type))
      return issue("edges", 0, "togaf-realization-pair-denied");
    if (!permits(target, input, from, to)) return issue("edges", 0, "togaf-matrix-denied");
    return undefined;
  }
  return (target: Target, input: Projection) => {
    const finding = check(target, input);
    return { ...diagnose(finding && finding !== "omitted" ? [finding] : []), omitted: finding === "omitted" };
  };
}
