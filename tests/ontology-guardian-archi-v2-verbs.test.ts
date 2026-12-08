import { describe, expect, it } from "vitest";
import { ARCHI2_VERBS, ARCHI2_VERB_KEYS, archi2VerbKey } from "../src/ontology-guardian/archi2-verbs.js";

// r4 §9.3 `verb` rows of the §3.4 relations 1-14, verbatim, in §3.4 table order.
const R4_VERB_KEYS = [
  "deployedAs", "documents", "realizesService", "calls", "routesTo", "invokes", "invokes.poll", "uses",
  "accesses.read", "accesses.append", "accesses.write", "accesses.read-write",
];
const LANGS = ["fr", "en"] as const;
const verbs = (lang: (typeof LANGS)[number]): Record<string, string> => ARCHI2_VERBS.labels[lang].verb;

describe("archi2 verb tables (V1a, r4 §9.3)", () => {
  it("exposes the closed §9.3 verb keys of relations 1-14 in §3.4 order", () => {
    expect([...ARCHI2_VERB_KEYS]).toEqual(R4_VERB_KEYS);
    for (const lang of LANGS) expect(Object.keys(verbs(lang)).sort()).toEqual([...R4_VERB_KEYS].sort());
  });

  it("gives every verb of relations 1-14 a non-empty fr and en string", () => {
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
