// Proposed archi@2 verb tables (SPEC_EVOL_ARCHI_V2_ONTOLOGY.r4 §9.3 `verb` rows only).
// D-a: verb-only carriage; full archi-cards@2 labels/slots/pin are deferred (Lot 3).
// V1a scope: the verb rows of the §3.4 relations numbered 1-14 only.
import type { ArchiLanguage } from "./archi-check.js";

/** proposed: closed §9.3 verb keys of the §3.4 relations 1-14 (12: 7 relation keys + `invokes.poll` + 4 `accesses` modes). */
export const ARCHI2_VERB_KEYS = Object.freeze([
  "deployedAs", "documents", "realizesService", "calls", "routesTo", "invokes", "invokes.poll", "uses",
  "accesses.read", "accesses.append", "accesses.write", "accesses.read-write",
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
      }),
    }),
    en: Object.freeze({
      verb: Object.freeze<Record<Archi2VerbKey, string>>({
        deployedAs: "deployed as", documents: "documents", realizesService: "realizes",
        calls: "calls", routesTo: "routes to", invokes: "launches", "invokes.poll": "polls", uses: "uses",
        "accesses.read": "reads", "accesses.append": "appends to", "accesses.write": "writes", "accesses.read-write": "reads and writes",
      }),
    }),
  }),
});

/** proposed: instance verb key of an arrow relation, or `undefined` when the relation is not verb-carrying (archi@1 pattern). */
export function archi2VerbKey(relationType: string, attrs?: { readonly mode?: unknown; readonly trigger?: unknown }): Archi2VerbKey | undefined {
  const key = relationType === "accesses" && typeof attrs?.mode === "string"
    ? `accesses.${attrs.mode}`
    : relationType === "invokes" && attrs?.trigger === "poll" ? "invokes.poll" : relationType;
  return (ARCHI2_VERB_KEYS as readonly string[]).includes(key) ? (key as Archi2VerbKey) : undefined;
}
