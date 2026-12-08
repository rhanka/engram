// archi@2 relations + 151-triple matrix (r4 §3.4, D6, DEC-E5).
import { describe, expect, it } from "vitest";
import { ARCHI2_RELATIONS, ARCHI2_TUPLES } from "../src/ontology-guardian/archi2-relations.js";
const rel = (id: string) => ARCHI2_RELATIONS.find((r) => r[0] === id)!;
const tuplesOf = (id: string) => ARCHI2_TUPLES.filter((t) => t.relationType === id);
const has = (id: string, s: string, t: string) => tuplesOf(id).some((x) => x.sourceType === s && x.targetType === t);
const req = (id: string, name: string) => rel(id)[4].find((a) => a["name"] === name)?.["required"];
describe("archi@2 relations (R1)", () => {
  it("declares 30 ids in order with the 3 hierarchies", () => {
    expect(ARCHI2_RELATIONS.map((r) => r[0])).toEqual(["partOf", "managedIn", "ownedBy", "deployedAs", "documents", "executes", "realizesService", "loads", "exposesApi", "calls", "routesTo", "invokes", "uses", "accesses", "replicatesTo",
      "hostedOn", "backedByVolume", "connectedVia", "dependsOn", "operates", "governedBy", "realizesPlateau", "realizesMigration", "automatedBy", "performedBy", "persistsIn", "representsEntity", "syncsIdentity", "restoresFrom", "promotesTo"]);
    expect(ARCHI2_RELATIONS.filter((r) => r[3] !== null).map((r) => [r[0], r[3]])).toEqual([["partOf", "archi2-composition"], ["managedIn", "archi2-source"], ["ownedBy", "archi2-ownership"], ["hostedOn", "archi2-deployment"]]);
  });
  it("has 151 disjoint tuples matching the §3.4 counts", () => {
    expect(ARCHI2_TUPLES).toHaveLength(151);
    expect(new Set(ARCHI2_TUPLES.map((t) => `${t.relationType} ${t.sourceType} ${t.targetType}`)).size).toBe(151);
    const counts = "16 9 20 2 6 1 3 3 2 8 6 4 2 3 3 13 2 2 9 9 9 4 1 3 1 2 3 1 2 2".split(" ").map(Number);
    ARCHI2_RELATIONS.forEach((r, i) => expect(tuplesOf(r[0])).toHaveLength(counts[i]!));
  });
  it("matches boundary rows", () => {
    expect(has("partOf", "component", "package")).toBe(true);
    expect(has("partOf", "repo", "repo")).toBe(false);
    expect(tuplesOf("managedIn").some((t) => t.sourceType === "repo")).toBe(false);
  });
  it("single-emitters required flags", () => {
    for (const id of ["calls", "routesTo", "accesses", "replicatesTo", "syncsIdentity", "restoresFrom"]) {
      expect(req(id, "dataPayload")).toBe(true);
      expect(rel(id)[4].some((a) => a["name"] === "dataEntityRef")).toBe(true);
      expect(req(id, "dataEntityRef")).toBeUndefined();
    }
    expect(req("calls", "protocol")).toBe(true);
    expect(req("routesTo", "protocol")).toBe(true);
    for (const id of ["calls", "routesTo"]) for (const n of ["interactionMode", "criticality", "dataClass", "authAndTrust"]) expect(rel(id)[4].some((a) => a["name"] === n)).toBe(true);
    for (const id of ["calls", "routesTo"]) for (const n of ["interactionMode", "criticality", "dataClass", "authAndTrust"]) expect(req(id, n)).toBeUndefined();
    expect(ARCHI2_RELATIONS.filter((r) => r[4].some((a) => a["required"] === true)).map((r) => r[0])).toEqual(["calls", "routesTo", "accesses", "replicatesTo", "syncsIdentity", "restoresFrom"]);
  });
});
