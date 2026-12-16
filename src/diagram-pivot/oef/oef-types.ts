// engram.sparx-bridge/0.1 — the closed `xsi:type` vocabulary of the exchange
// dialect (lot O2, round 1). Element type names are the repository's frozen
// ArchiMate catalogue (diagram-matrix-data.ts, sanctioned pure data); the
// erratum target (OEF 3.1 exchange covering ArchiMate 3.2 models) is why the
// 3.2 catalogue is the domain. Relationship type names are that catalogue's
// eleven relationship keys, capitalised as the exchange format spells them.
// A type outside this vocabulary is content outside the inventory.
import { ARCHIMATE_CATALOGUE, RELATION_KEY } from "../../ontology-guardian/diagram-matrix-data.js";

export const OEF_ELEMENT_TYPES: readonly string[] = Object.freeze(ARCHIMATE_CATALOGUE.map((row) => row.name));
export const OEF_RELATIONSHIP_TYPES: readonly string[] = Object.freeze(Object.values(RELATION_KEY).map((name) => name.charAt(0).toUpperCase() + name.slice(1)).sort());
