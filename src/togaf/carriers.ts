import { isDeepStrictEqual } from "node:util";
import sparx from "./sparx-relations.json" with { type: "json" };
import {
  archimateMatrixAllows,
  deepFreeze,
  getArchimateAuthority,
  type Pin,
} from "../authoring/index.js";
import { issue, TogafRefusal } from "./diagnostics.js";

const profileId = "archimate@2";
const { notation, catalogue: catalogueRows } = getArchimateAuthority();
const rows = notation.rows;
const types = new Map(rows.map(r => [r.label.en, r.type]));
const names = new Map(rows.map(r => [r.type, r.label.en]));
const allowed: Record<string, Record<string, string[]>> = sparx.allowed;
// Index only rows and columns named by the Sparx element vocabulary.
const supported = new Map(sparx.elements.map(a => [
  types.get(a)!, new Map(sparx.elements.map(b => [types.get(b)!, allowed[a]![b]])),
]));
export const sparxElement = (type: string) => supported.has(type);
export function sparxAllows(relation: string, from: string, to: string) {
  return Boolean(supported.get(from)?.get(to)?.includes(names.get(relation)!));
}

function carriers(abb: string[], sbb = abb) {
  return { ABB: abb.map(name => types.get(name)!), SBB: sbb.map(name => types.get(name)!) };
}
const blocks = {
  BusinessService: carriers(["BusinessService"]),
  BusinessProcess: carriers(["BusinessProcess"]),
  DataEntity: carriers(["BusinessObject", "DataObject"], ["DataObject", "Artifact"]),
  ApplicationService: carriers(["ApplicationService"]),
  ApplicationComponent: carriers(["ApplicationComponent"]),
  ApplicationFunction: carriers(["ApplicationFunction"]),
  ApplicationInterface: carriers(["ApplicationInterface"]),
  TechnologyService: carriers(["TechnologyService"]),
  TechnologyComponent: carriers(["Node", "SystemSoftware"], ["Node", "SystemSoftware", "Device"]),
};
const contexts = ["Capability", "Requirement", "Principle", "Constraint", "Plateau", "Gap", "WorkPackage"];
const context = Object.fromEntries(contexts.map(role => [role, types.get(role)!]));
const sources = Object.values(blocks).flatMap(b => b.SBB);
const targets = Object.values(blocks).flatMap(b => b.ABB);
const catalogue = Object.fromEntries([...new Set([...sources, ...targets, ...Object.values(context)])].map(type => {
  const { layer, aspect } = catalogueRows.find(c => c.id === type)!;
  return [type, { layer, aspect }];
}));

/** Reconstruct the complete companion from the native pin and the local notation authorities. */
export function archimatePolicy(profilePin: Pin) {
  const table = (allows: (from: string, to: string) => boolean): Record<string, string[]> =>
    Object.fromEntries(sources.map(from => [from, targets.filter(to => allows(from, to))]));
  const { native } = getArchimateAuthority();
  return deepFreeze({
    schema: "engram.togaf-archimate/0.1.0", profilePin: { ...profilePin }, native,
    notation: notation.pin, edition: "3.2", blocks, context, catalogue,
    pairs: {
      core: table((a, b) => archimateMatrixAllows("realization", a, b, false)),
      sparx: table((a, b) => sparxAllows("realization", a, b)),
    },
  });
}
export type ArchimatePolicy = ReturnType<typeof archimatePolicy>;

export function verifyArchimate(input: unknown, pin: Pin): ArchimatePolicy {
  const policy = archimatePolicy(pin);
  const { ref, contentDigest } = policy.native;
  const { registryPin, exactPins } = getArchimateAuthority();
  const registry = { id: "archimate", version: ref, contentDigest };
  if (!isDeepStrictEqual(registryPin, registry)
    || !isDeepStrictEqual(exactPins, [{ metamodel: "archimate", ...policy.native }])
    || !isDeepStrictEqual(input, policy)) throw new TogafRefusal([issue("bindings", 0, "togaf-pack-invalid")]);
  return policy;
}
