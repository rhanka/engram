import { describe, expect, it } from "vitest";
import { ARCHI2_VERBS, ARCHI2_VERB_KEYS, ARCHI2_VERB_RELATIONS, ARCHI2_VERB_STRUCTURE_RELATIONS, archi2VerbKey } from "../src/ontology-guardian/archi2-verbs.js";

// r4 §9.3 `verb` rows of the §3.4 relations 1-30, verbatim, in §3.4 table order (V1a 1-14 + V1b 15-30 = 23).
const R4_VERB_KEYS = [
  "deployedAs", "documents", "realizesService", "calls", "routesTo", "invokes", "invokes.poll", "uses",
  "accesses.read", "accesses.append", "accesses.write", "accesses.read-write",
  "replicatesTo", "backedByVolume", "connectedVia", "dependsOn",
  "realizesPlateau", "realizesMigration", "automatedBy", "persistsIn", "syncsIdentity", "restoresFrom", "promotesTo",
];
const V1B_KEYS = ["replicatesTo", "backedByVolume", "connectedVia", "dependsOn", "realizesPlateau", "realizesMigration", "automatedBy", "persistsIn", "syncsIdentity", "restoresFrom", "promotesTo"];
const ARROW_RELATIONS = ["accesses", "automatedBy", "backedByVolume", "calls", "connectedVia", "dependsOn", "deployedAs", "documents", "invokes", "persistsIn", "promotesTo", "realizesMigration", "realizesPlateau", "realizesService", "replicatesTo", "restoresFrom", "routesTo", "syncsIdentity", "uses"];
const STRUCTURE_RELATIONS = ["executes", "exposesApi", "governedBy", "hostedOn", "loads", "managedIn", "operates", "ownedBy", "partOf", "performedBy", "representsEntity"];
const D6 = ["calls", "routesTo", "invokes", "uses", "accesses", "replicatesTo"];
const LANGS = ["fr", "en"] as const;
const verbs = (lang: (typeof LANGS)[number]): Record<string, string> => ARCHI2_VERBS.labels[lang].verb;

describe("archi2 verb tables (V1a, r4 §9.3)", () => {
  it("exposes the closed §9.3 verb keys in §3.4 order", () => {
    expect([...ARCHI2_VERB_KEYS]).toEqual(R4_VERB_KEYS);
    for (const lang of LANGS) expect(Object.keys(verbs(lang)).sort()).toEqual([...R4_VERB_KEYS].sort());
  });

  it("gives every verb a non-empty fr and en string", () => {
    for (const lang of LANGS) for (const [key, verb] of Object.entries(verbs(lang))) expect(verb.length, key).toBeGreaterThan(0);
  });

  it("carries the mandat-v2 witness verbs verbatim (ENGRAM §3.3 df1-df4)", () => {
    expect(verbs("fr").calls).toBe("appelle");
    expect(verbs("fr")["accesses.write"]).toBe("écrit");
    expect(verbs("fr")["accesses.append"]).toBe("ajoute à");
    expect(verbs("fr")["accesses.read-write"]).toBe("lit et écrit");
    expect(verbs("fr")["accesses.read"]).toBe("lit");
    expect(verbs("en").calls).toBe("calls");
    expect(verbs("en")["accesses.write"]).toBe("writes");
    expect(verbs("en")["accesses.append"]).toBe("appends to");
    expect(verbs("en")["accesses.read-write"]).toBe("reads and writes");
    expect(verbs("en")["accesses.read"]).toBe("reads");
  });

  it("derives the instance verb key from accesses mode and invokes trigger", () => {
    expect(archi2VerbKey("calls")).toBe("calls");
    expect(archi2VerbKey("accesses", { mode: "write" })).toBe("accesses.write");
    expect(archi2VerbKey("accesses", { mode: "append" })).toBe("accesses.append");
    expect(archi2VerbKey("accesses", { mode: "read-write" })).toBe("accesses.read-write");
    expect(archi2VerbKey("invokes", { trigger: "poll" })).toBe("invokes.poll");
    expect(archi2VerbKey("invokes", { trigger: "hook" })).toBe("invokes");
    expect(archi2VerbKey("accesses", { mode: "unknown" })).toBeUndefined();
    expect(archi2VerbKey("partOf")).toBeUndefined();
  });

  it("is a closed, deep-frozen per-language table", () => {
    expect(Object.keys(ARCHI2_VERBS).sort()).toEqual(["labels"]);
    expect(Object.keys(ARCHI2_VERBS.labels).sort()).toEqual(["en", "fr"]);
    for (const lang of LANGS) expect(Object.keys(ARCHI2_VERBS.labels[lang])).toEqual(["verb"]);
    expect([ARCHI2_VERBS, ...LANGS.map((l) => ARCHI2_VERBS.labels[l].verb), ARCHI2_VERB_KEYS]
      .every((v) => Object.isFrozen(v))).toBe(true);
  });
});

describe("archi2 verb tables (V1b, r4 §9.3)", () => {
  it("closes to the 23 r4 §9.3 keys in §3.4 extension order", () => {
    expect([...ARCHI2_VERB_KEYS]).toEqual(R4_VERB_KEYS);
    expect(R4_VERB_KEYS.slice(-11)).toEqual(V1B_KEYS);
    for (const l of LANGS) expect(Object.keys(verbs(l)).sort()).toEqual([...R4_VERB_KEYS].sort());
    expect(new Set([...ARCHI2_VERB_KEYS]).size).toBe(23);
    expect([...ARCHI2_VERB_KEYS].slice(-11)).toEqual(V1B_KEYS);
  });
  it("gives every D6 data-flow verb of V1b a non-empty fr and en string", () => {
    for (const rel of D6) expect([...ARCHI2_VERB_KEYS].some((k) => k === rel || k.startsWith(rel + ".")), rel).toBe(true);
    for (const k of ["replicatesTo"]) for (const l of LANGS) expect(verbs(l)[k].length, k).toBeGreaterThan(0);
  });
  it("carries the V1b §9.3 rows verbatim, incl. connectedVia relie", () => {
    expect(verbs("fr")).toMatchObject({ replicatesTo: "réplique vers", backedByVolume: "attaché à", connectedVia: "relie", dependsOn: "dépend de", realizesPlateau: "cible", realizesMigration: "réalise", automatedBy: "automatisé par", persistsIn: "persiste dans", syncsIdentity: "synchronise", restoresFrom: "restaure depuis", promotesTo: "promeut vers" });
    expect(verbs("en")).toMatchObject({ replicatesTo: "replicates to", backedByVolume: "attached to", connectedVia: "connects", dependsOn: "depends on", realizesPlateau: "targets", realizesMigration: "realizes", automatedBy: "automated by", persistsIn: "persists in", syncsIdentity: "syncs identity", restoresFrom: "restores from", promotesTo: "promotes to" });
  });
  it("keeps every V1b verb key on an arrow relation, never on a structure one", () => {
    expect([...ARCHI2_VERB_RELATIONS].sort()).toEqual([...ARROW_RELATIONS].sort());
    expect([...ARCHI2_VERB_STRUCTURE_RELATIONS].sort()).toEqual([...STRUCTURE_RELATIONS].sort());
    expect(ARCHI2_VERB_RELATIONS.length + ARCHI2_VERB_STRUCTURE_RELATIONS.length).toBe(30);
    for (const k of V1B_KEYS) expect(ARROW_RELATIONS, k).toContain(k.split(".")[0]);
  });
  it("is a closed, deep-frozen per-language fragment", () => {
    expect(Object.keys(ARCHI2_VERBS).sort()).toEqual(["labels"]);
    expect(Object.keys(ARCHI2_VERBS.labels).sort()).toEqual(["en", "fr"]);
    expect([ARCHI2_VERBS, ...LANGS.map((l) => verbs(l)), ARCHI2_VERB_KEYS, ARCHI2_VERB_RELATIONS, ARCHI2_VERB_STRUCTURE_RELATIONS].every((v) => Object.isFrozen(v))).toBe(true);
  });
});
