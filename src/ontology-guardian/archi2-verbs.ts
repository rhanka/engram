// Proposed archi@2 verb tables (SPEC_EVOL_ARCHI_V2_ONTOLOGY.r4 §9.3 `verb` rows only).
// D-a: verb-only carriage; full archi-cards@2 labels/slots/pin are deferred (Lot 3).
// Scope: the verb rows of the §3.4 relations numbered 1-30 (V1a 1-14 + V1b 15-30).
import type { ArchiLanguage } from "./archi-check.js";

/** proposed: closed §9.3 verb keys of the §3.4 relations 1-30 (23: 12 of 1-14 + 11 of 15-30). */
export const ARCHI2_VERB_KEYS = Object.freeze([
  "deployedAs", "documents", "realizesService", "calls", "routesTo", "invokes", "invokes.poll", "uses",
  "accesses.read", "accesses.append", "accesses.write", "accesses.read-write",
  "replicatesTo", "backedByVolume", "connectedVia", "dependsOn",
  "realizesPlateau", "realizesMigration", "automatedBy", "persistsIn", "syncsIdentity", "restoresFrom", "promotesTo",
] as const);

/** proposed: one archi@2 verb key (§9.3). */
export type Archi2VerbKey = (typeof ARCHI2_VERB_KEYS)[number];

/** proposed: verb-only carriage of the closed archi@2 verb table (D-a), wider than archi@1 `ArchiVerbCards`. */
export interface Archi2VerbCards {
  readonly labels: Readonly<Record<ArchiLanguage, { readonly verb: Readonly<Record<Archi2VerbKey, string>> }>>;
}

/** proposed: r4 §9.3 `verb` rows, fr and en, byte-for-byte. */
export const ARCHI2_VERBS: Archi2VerbCards = Object.freeze({
  labels: Object.freeze({
    fr: Object.freeze({
      verb: Object.freeze<Record<Archi2VerbKey, string>>({
        deployedAs: "déployé comme", documents: "documente", realizesService: "réalise",
        calls: "appelle", routesTo: "route vers", invokes: "lance", "invokes.poll": "sonde", uses: "utilise",
        "accesses.read": "lit", "accesses.append": "ajoute à", "accesses.write": "écrit", "accesses.read-write": "lit et écrit",
        replicatesTo: "réplique vers", backedByVolume: "attaché à", connectedVia: "relie", dependsOn: "dépend de",
        realizesPlateau: "cible", realizesMigration: "réalise", automatedBy: "automatisé par",
        persistsIn: "persiste dans", syncsIdentity: "synchronise", restoresFrom: "restaure depuis", promotesTo: "promeut vers",
      }),
    }),
    en: Object.freeze({
      verb: Object.freeze<Record<Archi2VerbKey, string>>({
        deployedAs: "deployed as", documents: "documents", realizesService: "realizes",
        calls: "calls", routesTo: "routes to", invokes: "launches", "invokes.poll": "polls", uses: "uses",
        "accesses.read": "reads", "accesses.append": "appends to", "accesses.write": "writes", "accesses.read-write": "reads and writes",
        replicatesTo: "replicates to", backedByVolume: "attached to", connectedVia: "connects", dependsOn: "depends on",
        realizesPlateau: "targets", realizesMigration: "realizes", automatedBy: "automated by",
        persistsIn: "persists in", syncsIdentity: "syncs identity", restoresFrom: "restores from", promotesTo: "promotes to",
      }),
    }),
  }),
});

/** proposed: the 19 r4 §3.4 arrow relations (verb-carrying) in §3.4 order. */
export const ARCHI2_VERB_RELATIONS: readonly string[] = Object.freeze([
  "deployedAs", "documents", "realizesService", "calls", "routesTo", "invokes", "uses", "accesses",
  "replicatesTo", "backedByVolume", "connectedVia", "dependsOn", "realizesPlateau", "realizesMigration",
  "automatedBy", "persistsIn", "syncsIdentity", "restoresFrom", "promotesTo",
]);
/** proposed: the 11 r4 §3.4 structure relations (detail/tree/owner, no verb) in §3.4 order. */
export const ARCHI2_VERB_STRUCTURE_RELATIONS: readonly string[] = Object.freeze([
  "partOf", "managedIn", "ownedBy", "executes", "loads", "exposesApi", "hostedOn", "operates",
  "governedBy", "performedBy", "representsEntity",
]);

/** proposed: instance verb key of an arrow relation, or `undefined` when the relation is not verb-carrying (archi@1 pattern). */
export function archi2VerbKey(relationType: string, attrs?: { readonly mode?: unknown; readonly trigger?: unknown }): Archi2VerbKey | undefined {
  const key = relationType === "accesses" && typeof attrs?.mode === "string"
    ? `accesses.${attrs.mode}`
    : relationType === "invokes" && attrs?.trigger === "poll" ? "invokes.poll" : relationType;
  return (ARCHI2_VERB_KEYS as readonly string[]).includes(key) ? (key as Archi2VerbKey) : undefined;
}
