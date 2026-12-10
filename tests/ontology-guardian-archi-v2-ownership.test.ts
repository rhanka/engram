// archi@2 ownership core D3: RepoKey/vendorRef, resolveRepoKey, effectiveRepoKey.
import { describe, expect, it } from "vitest";
import { ARCHI2_GRANULARITY_RANK, ARCHI2_REPO_KEY_PATTERN, ARCHI2_VENDOR_REF_PATTERN, effectiveRepoKey, granularityDefects, granularityOf, isRepoKey, isVendorRef, ownershipDefects, qualifiedPathDefects, resolveRepoKey } from "../src/ontology-guardian/archi2-ownership.js";
import type { NativeSemanticDocument } from "../src/ontology-guardian/diagram-native-types.js";
import witness from "./fixtures/archi2/mandat-v2/document.json";
import { canonicalKey, footerDerivable } from "../src/ontology-guardian/archi2-ownership.js";

const DOC = witness as unknown as NativeSemanticDocument;
const text = (value: string) => ({ kind: "text", value });
const write = (change: (attributes: Record<string, Record<string, unknown>>) => void): NativeSemanticDocument => {
  const document = JSON.parse(JSON.stringify(DOC)) as unknown as { entities: Record<string, { id: string; profile: string; attributes: Record<string, unknown> }> };
  change(Object.fromEntries(Object.entries(document.entities).map(([id, e]) => [id, (e.attributes ??= {})])));
  return document as unknown as NativeSemanticDocument;
};
const rel = (document: NativeSemanticDocument, id: string, type: string, target: string): void => {
  (document.relations as unknown as Record<string, unknown>)[`relation:${id}`] = { id: `relation:${id}`, profile: "archi@2", type,
    attributes: {}, endpoints: [{ role: "source", target: id }, { role: "target", target }] };
};
/** Drop every relation whose `source` is `id`: `parentOf` matches on source alone, so a residual edge would win. */
const cut = (document: NativeSemanticDocument, id: string): void => {
  for (const [key, relation] of Object.entries(document.relations))
    if (relation.endpoints.some((endpoint) => endpoint.role === "source" && endpoint.target === id)) delete (document.relations as unknown as Record<string, unknown>)[key];
};
const codesOf = (document: NativeSemanticDocument, id: string) => ownershipDefects(document, { subjectRepos: ["engram"] }).filter((d) => d.subjectRef === id).map((d) => d.code);
const codes = (document: NativeSemanticDocument) => ownershipDefects(document, { subjectRepos: ["engram"] }).map((d) => d.code);
describe("archi@2 ownership core (O1a)", () => {
  it("resolves the three witness source arms", () => {
    expect(Object.fromEntries(Object.keys(DOC.entities).map((id) => [id, effectiveRepoKey(DOC, id)]))).toEqual({
      "entity:repo-h2a": "h2a", "entity:pkg-guard": "engram", "entity:svc-signer": "h2a",
      "entity:fn-verify": "engram", "entity:store-mem": "engram", "entity:svc-oidc": "vendor:acme-idp" });
  });
  it("names the arm that supplied the key", () => {
    expect(["entity:repo-h2a", "entity:svc-oidc"].map((id) => resolveRepoKey(DOC, id).via)).toEqual(["self", "self"]);
    expect(resolveRepoKey(DOC, "entity:svc-signer").via).toBe("inherited");
    expect(resolveRepoKey(DOC, "entity:pkg-guard")).toEqual({ repoKey: "engram", via: "inline" });
    expect(resolveRepoKey(DOC, "entity:missing")).toEqual({ repoKey: undefined, via: undefined });
  });
  it("keeps managedIn ahead of partOf and inline managingRepo", () => {
    const d = write((a) => { a["entity:svc-signer"]!.managingRepo = text("other"); }); rel(d, "entity:fn-verify", "managedIn", "entity:repo-h2a");
    expect([resolveRepoKey(d, "entity:svc-signer"), resolveRepoKey(d, "entity:fn-verify")]).toEqual([{ repoKey: "h2a", via: "inherited" }, { repoKey: "h2a", via: "inherited" }]);
    cut(d, "entity:svc-signer"); rel(d, "entity:svc-signer", "partOf", "entity:repo-h2a");
    (d.entities as Record<string, unknown>)["entity:actor-ops"] = { id: "entity:actor-ops", profile: "archi@2", type: "actor", attributes: {} };
    rel(d, "entity:actor-ops", "partOf", "entity:repo-h2a");
    expect([resolveRepoKey(d, "entity:svc-signer"), resolveRepoKey(d, "entity:actor-ops")]).toEqual([{ repoKey: "h2a", via: "inherited" }, { repoKey: undefined, via: undefined }]);
  });
  it("refuses a malformed repoKey or vendorRef, never resolving it", () => {
    const document = write((a) => { a["entity:store-mem"]!.managingRepo = text("Engram"); a["entity:repo-h2a"]!.repoKey = text("H2A");
      a["entity:svc-oidc"]!.vendorRef = text("acme-idp"); });
    expect(["entity:store-mem", "entity:repo-h2a", "entity:svc-signer", "entity:svc-oidc"].map((id) => effectiveRepoKey(document, id)))
      .toEqual([undefined, undefined, undefined, undefined]);
    (document.entities["entity:pkg-guard"] as { profile: string }).profile = "archi@1";
    expect(resolveRepoKey(document, "entity:pkg-guard")).toEqual({ repoKey: undefined, via: undefined });
  });
  it("resolves a multi-repo system to no key, whatever it carries", () => {
    const document = write((a) => { a["entity:repo-h2a"]!.repoKey = text("h2a"); });
    const entities = document.entities as Record<string, unknown>;
    entities["entity:sys"] = { id: "entity:sys", profile: "archi@2", type: "system",
      attributes: { ownershipScope: { kind: "enum", value: "multi-repo" }, managingRepo: text("h2a") } };
    expect(resolveRepoKey(document, "entity:sys")).toEqual({ repoKey: undefined, via: undefined });
  });
  it("keeps a parent cycle non-throwing, with or without an inline managingRepo", () => {
    const document = write(() => {});
    cut(document, "entity:pkg-guard"); delete (document.relations as unknown as Record<string, unknown>)["relation:p1"];
    rel(document, "entity:pkg-guard", "partOf", "entity:pkg-guard");
    expect(resolveRepoKey(document, "entity:pkg-guard")).toEqual({ repoKey: "engram", via: "inline" });
    rel(document, "entity:fn-verify", "partOf", "entity:pkg-guard");
    rel(document, "entity:pkg-guard", "partOf", "entity:fn-verify");
    expect([effectiveRepoKey(document, "entity:pkg-guard"), resolveRepoKey(document, "entity:fn-verify")])
      .toEqual(["engram", { repoKey: "engram", via: "inherited" }]);
    delete (document.entities["entity:pkg-guard"]!.attributes as Record<string, unknown>).managingRepo;
    delete (document.entities["entity:fn-verify"]!.attributes as Record<string, unknown>).managingRepo;
    expect(resolveRepoKey(document, "entity:fn-verify")).toEqual({ repoKey: undefined, via: undefined });
  });
  it("pins the RepoKey and vendorRef patterns and their closed prefixes", () => {
    expect(ARCHI2_REPO_KEY_PATTERN).toBe("^[a-z0-9._-]+(/[a-z0-9._-]+)?$");
    expect(ARCHI2_VENDOR_REF_PATTERN).toBe("^(github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100}$");
    expect([isRepoKey("h2a"), isRepoKey("sentropic/engram"), isRepoKey("a/b/c"), isRepoKey("H2A")]).toEqual([true, true, false, false]);
    expect([isVendorRef("vendor:acme-idp"), isVendorRef("acme-idp")]).toEqual([true, false]);
  });
  it("names the defect RFC 6901 path on the offending entity", () => {
    expect(codes(DOC)).toEqual([]);
    const doc = write((e) => { e["entity:svc-oidc"]!["vendorRef"] = text("acme-idp"); });
    expect(ownershipDefects(doc, { subjectRepos: ["engram"] }).map((d) => [d.code, d.path, d.subjectRef])).toEqual([["archi2-ownership-missing", "/entities/entity:svc-oidc", "entity:svc-oidc"]]);
  });
  it("refuses a third-party entity that also carries a managingRepo", () => {
    const doc = write((e) => { e["entity:svc-oidc"]!["managingRepo"] = text("engram"); });
    expect(ownershipDefects(doc, { subjectRepos: ["engram"] }).map((d) => [d.code, d.path])).toEqual([["archi2-ownership-scope-conflict", "/entities/entity:svc-oidc"]]);
  });
  it("refuses a third-party entity carrying both raw repo sources", () => {
    const doc = write((e) => { e["entity:svc-oidc"]!["managingRepo"] = text("engram"); });
    rel(doc, "entity:svc-oidc", "managedIn", "entity:repo-h2a");
    expect(codesOf(doc, "entity:svc-oidc")).toEqual(["archi2-ownership-scope-conflict"]);
  });
  it("refuses a multi-repo system carrying a repo source, inline or managedIn", () => {
    const doc = write((e) => { e["entity:repo-h2a"]!["ownershipScope"] = text("multi-repo"); e["entity:repo-h2a"]!["managingRepo"] = text("h2a"); });
    (doc.entities["entity:repo-h2a"] as { type: string }).type = "system";
    expect(codesOf(doc, "entity:repo-h2a")).toEqual(["archi2-ownership-scope-conflict"]);
    const via = write((e) => { e["entity:repo-h2a"]!["ownershipScope"] = text("multi-repo"); });
    (via.entities["entity:repo-h2a"] as { type: string }).type = "system";
    rel(via, "entity:repo-h2a", "managedIn", "entity:repo-rival");
    expect(codesOf(via, "entity:repo-h2a")).toEqual(["archi2-ownership-scope-conflict"]);
  });
  it("refuses a this-repo scope resolved outside subjectRepos", () => {
    expect(codes(write((e) => { e["entity:store-mem"]!["managingRepo"] = text("other"); }))).toEqual(["archi2-ownership-scope-conflict"]);
  });
  it("refuses a malformed RepoKey as missing, never as conflict", () => {
    expect(codes(write((e) => { e["entity:store-mem"]!["managingRepo"] = text("Engram"); }))).toEqual(["archi2-ownership-missing"]);
  });  it("refuses a dropped or an invalid ownershipScope as missing", () => {
    expect(codesOf(write((e) => { delete e["entity:store-mem"]!.ownershipScope; }), "entity:store-mem")).toEqual(["archi2-ownership-missing"]);
    expect(codesOf(write((e) => { e["entity:store-mem"]!.ownershipScope = text("bogus"); }), "entity:store-mem")).toEqual(["archi2-ownership-missing"]);
  });
  it("leaves a non-8-kind entity untouched by the ownership rules", () => {
    const document = write((e) => { e["entity:svc-oidc"]!["ownershipScope"] = text("bogus"); });
    expect(codesOf(document, "entity:svc-oidc")).toEqual(["archi2-ownership-missing"]);
    const entities = document.entities as Record<string, unknown>;
    entities["entity:actor-ops"] = { id: "entity:actor-ops", profile: "archi@2", type: "actor", attributes: { ownershipScope: text("bogus") } };
    expect(codesOf(document, "entity:actor-ops")).toEqual([]);
  });
  // O1c: `cut` and the three discriminating cases below moved out of O1b (§12 08/12 10:51).
  /** Drop every relation whose `source` is `id`: `parentOf` matches on source alone, so a residual edge would win. */
  const cut = (document: NativeSemanticDocument, id: string): void => {
    for (const [key, relation] of Object.entries(document.relations))
      if (relation.endpoints.some((endpoint) => endpoint.role === "source" && endpoint.target === id)) delete (document.relations as unknown as Record<string, unknown>)[key];
  };
  it("escapes a `~` and `/` in the defect path segment", () => {
    const doc = write((e) => { delete e["entity:svc-oidc"]!.vendorRef; });
    (doc.entities as Record<string, unknown>)["entity:a~b/c"] = doc.entities["entity:svc-oidc"];
    delete (doc.entities as Record<string, unknown>)["entity:svc-oidc"];
    expect(ownershipDefects(doc, { subjectRepos: ["engram"] }).map((d) => d.path)).toEqual(["/entities/entity:a~0b~1c"]);
  });
  it("refuses a third-party entity that only carries a managedIn", () => {
    const doc = write((e) => { delete e["entity:svc-oidc"]!.vendorRef; }); cut(doc, "entity:svc-oidc");
    rel(doc, "entity:svc-oidc", "managedIn", "entity:repo-h2a");
    expect(codesOf(doc, "entity:svc-oidc")).toEqual(["archi2-ownership-missing", "archi2-ownership-scope-conflict"]);
  });
  it("refuses an other-repo scope whose RepoKey is a subject repo", () => {
    expect(codes(write((e) => { e["entity:store-mem"]!["ownershipScope"] = text("other-repo"); }))).toEqual(["archi2-ownership-scope-conflict"]);
  });
});
describe("archi@2 granularity and qualifiedPath (O2a)", () => {
  const pathOf = (d: NativeSemanticDocument) => qualifiedPathDefects(d).map((x) => [x.code, x.path]);
  const granOf = (d: NativeSemanticDocument) => granularityDefects(d).map((x) => [x.code, x.path]);
  const Q = (id: string) => ["archi2-qualified-path-missing", `/entities/${id}`];
  const G = (id: string) => ["archi2-granularity-mismatch", `/entities/${id}`];
  const E = (id: string, type: string, attrs: Record<string, unknown> = {}) => ({ id, profile: "archi@2", type, attributes: { name: text(id.slice(7)), ownershipScope: text("this-repo"), managingRepo: text("engram"), ...attrs } });
  const D = (entities: Record<string, unknown>, rels: readonly [string, string, string][] = []): NativeSemanticDocument => ({ documentId: "document:t", schemaVersion: { major: 1, minor: 1 }, revision: 0, profileRefs: ["archi@2"], typeDefinitions: {}, entities, relations: Object.fromEntries(rels.map(([s, t, g], i) => [`relation:${i}`, { id: `relation:${i}`, profile: "archi@2", type: t, endpoints: [{ role: "source", target: s }, { role: "target", target: g }], attributes: {} }])), ports: {}, resources: {}, extensions: [] }) as unknown as NativeSemanticDocument;
  const R = (key = "engram") => E("entity:r", "repo", { repoKey: text(key) }); const P = (attrs: Record<string, unknown> = {}) => E("entity:p", "package", { form: text("library"), ...attrs });
  const F = (attrs: Record<string, unknown> = {}) => E("entity:f", "component", { form: text("function"), ...attrs }); const S = (attrs: Record<string, unknown> = {}) => E("entity:s", "service", { granularity: text("package"), ...attrs }); const PKG = (id: string, attrs: Record<string, unknown> = {}) => E(id, "package", { form: text("library"), ...attrs });
  it("derives granularity from (kind, form), the authored value winning on the 4 authored kinds (D4)", () => {
    expect(Object.fromEntries(Object.keys(DOC.entities).map((id) => [id, granularityOf(DOC, id)]))).toEqual({ "entity:repo-h2a": "repo", "entity:pkg-guard": "lib", "entity:svc-signer": "package", "entity:fn-verify": "function", "entity:store-mem": "package", "entity:svc-oidc": "package" });
    expect(ARCHI2_GRANULARITY_RANK).toEqual({ system: 0, repo: 1, package: 2, lib: 3, module: 4, function: 5 }); expect(granularityOf(write((a) => { a["entity:svc-signer"]!.granularity = { kind: "enum", value: "module" }; }), "entity:svc-signer")).toBe("module"); });
  it("fails a rank-5 path under 3 segments and a segment-1 mismatch (D4-1/3)", () => {
    expect(pathOf(write((a) => { a["entity:fn-verify"]!.qualifiedPath = text("engram › verifyMandate"); }))).toEqual([["archi2-qualified-path-missing", "/entities/entity:fn-verify"]]); const d = write((a) => { a["entity:svc-signer"]!.qualifiedPath = text("engram › coffre-local"); }); cut(d, "entity:svc-signer"); expect(pathOf(d)).toEqual([["archi2-qualified-path-missing", "/entities/entity:svc-signer"]]);
    expect(granularityOf(write((a) => { delete a["entity:store-mem"]!.granularity; }), "entity:store-mem")).toBeUndefined(); expect(pathOf(DOC)).toEqual([]); });
  it("refuses an authored granularity that contradicts its (kind, form)", () => {
    expect(granOf(write((a) => { a["entity:pkg-guard"]!.granularity = { kind: "enum", value: "module" }; }))).toEqual([["archi2-granularity-mismatch", "/entities/entity:pkg-guard"]]); expect(granOf(DOC)).toEqual([]); });
  it("derives [seg1, ...ancestorLeafSegments] below a nested (rank >= 4) ancestor (D4-2)", () => {
    const at = (path: string): NativeSemanticDocument => { const document = write((a) => { a["entity:svc-signer"]!.granularity = { kind: "enum", value: "function" }; a["entity:svc-signer"]!.qualifiedPath = text(path); }); cut(document, "entity:svc-signer"); rel(document, "entity:svc-signer", "partOf", "entity:fn-verify"); return document; };
    expect(pathOf(at("engram › memory-v2 › verifyMandate › coffre-local"))).toEqual([]); expect(pathOf(at("engram › memory-v2 › coffre-local"))).toEqual([["archi2-qualified-path-missing", "/entities/entity:svc-signer"]]); });
  for (const [name, doc, expected] of [
    ["derives through an unauthored ancestor", D({ "entity:r": R(), "entity:p": P(), "entity:f": F() }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"]]), []],
    ["refuses dependent child of non-derivable host", D({ "entity:p": P(), "entity:f": F() }, [["entity:f", "partOf", "entity:p"]]), [Q("entity:p"), Q("entity:f")]],
    ["authored child cannot conceal absent host path", D({ "entity:p": P(), "entity:f": F({ qualifiedPath: text("engram › p › f") }) }, [["entity:f", "partOf", "entity:p"]]), [Q("entity:p"), Q("entity:f")]],
    ["validates higher ancestors through unauthored intermediate", D({ "entity:a": PKG("entity:a", { qualifiedPath: text("engram › bad! › a") }), "entity:b": PKG("entity:b"), "entity:f": F({ qualifiedPath: text("engram › a › b › f") }) }, [["entity:f", "partOf", "entity:b"], ["entity:b", "partOf", "entity:a"]]), [Q("entity:a"), Q("entity:b"), Q("entity:f")]],
    ["uses ancestor leaves rather than entire ancestor paths", D({ "entity:a": PKG("entity:a", { qualifiedPath: text("engram › extra › a") }), "entity:b": PKG("entity:b"), "entity:f": F({ qualifiedPath: text("engram › a › b › f") }) }, [["entity:f", "partOf", "entity:b"], ["entity:b", "partOf", "entity:a"]]), []],
    ["refuses broken nonterminal managedIn host", D({ "entity:p": P(), "entity:s": S() }, [["entity:s", "managedIn", "entity:p"]]), [Q("entity:p"), Q("entity:s")]],
    ["refuses cross-owner ancestor binding", D({ "entity:r": R(), "entity:p": P(), "entity:r2": E("entity:r2", "repo", { repoKey: text("other") }), "entity:f": F({ qualifiedPath: text("other › p › f") }) }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"], ["entity:f", "managedIn", "entity:r2"]]), [Q("entity:f")]],
  ] as const) it(name, () => expect(pathOf(doc)).toEqual(expected));
  it("refuses invalid managedIn targets despite inline ownership", () => {
    for (const doc of [D({ "entity:s": S() }, [["entity:s", "managedIn", "entity:missing"]]), D({ "entity:s": S(), "entity:r": { ...R(), profile: "archi@1" } }, [["entity:s", "managedIn", "entity:r"]]), D({ "entity:s": S(), "entity:r": E("entity:r", "repo") }, [["entity:s", "managedIn", "entity:r"]])]) expect(pathOf(doc)).toEqual([Q("entity:s")]); });
  it("refuses invalid derived leaf", () => {
    for (const doc of [D({ "entity:r": R(), "entity:p": P(), "entity:f": F({ name: undefined }) }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"]]), D({ "entity:r": R(), "entity:p": P(), "entity:f": F({ name: text("") }) }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"]]), D({ "entity:r": R(), "entity:p": P(), "entity:f": F({ name: text("bad!") }) }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"]]), D({ "entity:r": E("entity:r", "repo", { repoKey: text("engram"), name: text("bad!") }), "entity:f": F() }, [["entity:f", "partOf", "entity:r"]])]) expect(pathOf(doc)).toEqual([Q("entity:f")]); });
  it("never repairs malformed authored path by derivation", () => {
    for (const path of [text(""), { kind: "boolean", value: true }, { kind: "enum", value: "engram › p › f" }, { kind: "reference", value: "engram › p › f" }]) expect(pathOf(D({ "entity:r": R(), "entity:p": P(), "entity:f": F({ qualifiedPath: path }) }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"]]))).toEqual([Q("entity:f")]); });
  it("refuses flat rank5 below minimum", () => expect(pathOf(D({ "entity:r": R(), "entity:f": F({ qualifiedPath: text("engram › f") }) }, [["entity:f", "managedIn", "entity:r"]]))).toEqual([Q("entity:f")]));
  it("accepts authored three-segment flat rank5", () => expect(pathOf(D({ "entity:r": R(), "entity:f": F({ qualifiedPath: text("engram › area › f") }) }, [["entity:f", "managedIn", "entity:r"]]))).toEqual([]));
  it("refuses under-length derived rank5", () => expect(pathOf(D({ "entity:r": R(), "entity:f": F() }, [["entity:f", "managedIn", "entity:r"]]))).toEqual([Q("entity:f")]));
  it("accepts two-segment derived rank2", () => expect(pathOf(D({ "entity:r": R(), "entity:s": S() }, [["entity:s", "managedIn", "entity:r"]]))).toEqual([]));
  it("isolates full ancestor prefix binding", () => {
    const doc = D({ "entity:a": PKG("entity:a", { qualifiedPath: text("engram › a") }), "entity:b": PKG("entity:b"), "entity:f": F({ qualifiedPath: text("engram › a › b › f") }) }, [["entity:f", "partOf", "entity:b"], ["entity:b", "partOf", "entity:a"]]); expect(pathOf(doc)).toEqual([]);
    (doc.entities["entity:f"]!.attributes as Record<string, unknown>)["qualifiedPath"] = text("engram › a › wrong › f"); expect(pathOf(doc)).toEqual([Q("entity:f")]); });
  const chain = (n: number): NativeSemanticDocument => { const entities: Record<string, unknown> = { "entity:r": R() }; for (let i = 1; i <= n; i++) entities[`entity:a${i}`] = PKG(`entity:a${i}`); entities["entity:f"] = F(); const rels: [string, string, string][] = [["entity:a1", "managedIn", "entity:r"]]; for (let i = 2; i <= n; i++) rels.push([`entity:a${i}`, "partOf", `entity:a${i - 1}`]); rels.push(["entity:f", "partOf", `entity:a${n}`]); return D(entities, rels); };
  it("enforces derived five-segment maximum", () => { expect(pathOf(chain(3))).toEqual([]); expect(pathOf(chain(4))).toEqual([Q("entity:f")]); });
  it("enforces authored five-segment maximum", () => {
    const doc = D({ "entity:r": R(), "entity:f": F({ qualifiedPath: text("engram › a › b › c › f") }) }, [["entity:f", "managedIn", "entity:r"]]); expect(pathOf(doc)).toEqual([]); (doc.entities["entity:f"]!.attributes as Record<string, unknown>)["qualifiedPath"] = text("engram › a › b › c › d › f"); expect(pathOf(doc)).toEqual([Q("entity:f")]); });
  for (const [name, doc, expected] of [
    ["rejects partOf self-cycle despite inline ownership", D({ "entity:p": P({ qualifiedPath: text("engram › p") }) }, [["entity:p", "partOf", "entity:p"]]), [Q("entity:p")]],
    ["rejects mixed ancestry cycle and its dependent", D({ "entity:a": PKG("entity:a"), "entity:b": PKG("entity:b"), "entity:f": F() }, [["entity:a", "partOf", "entity:b"], ["entity:b", "managedIn", "entity:a"], ["entity:f", "partOf", "entity:a"]]), [Q("entity:a"), Q("entity:b"), Q("entity:f")]],
    ["rejects cycle without a path-required rank", D({ "entity:r": R() }, [["entity:r", "managedIn", "entity:r"]]), [Q("entity:r")]],
  ] as const) it(name, () => expect(pathOf(doc)).toEqual(expected));
  it("does not order unknown child against known parent", () => { const doc = D({ "entity:s": E("entity:s", "service"), "entity:p": P() }, [["entity:s", "partOf", "entity:p"]]); expect(granularityOf(doc, "entity:s")).toBeUndefined(); expect(granOf(doc)).toEqual([]); });
  it("does not order known child against unknown parent", () => expect(granOf(D({ "entity:s": E("entity:s", "service"), "entity:f": F() }, [["entity:f", "partOf", "entity:s"]]))).toEqual([]));
  it("does not compare two unknown ranks across kinds", () => expect(granOf(D({ "entity:s": E("entity:s", "service"), "entity:t": E("entity:t", "store") }, [["entity:t", "partOf", "entity:s"]]))).toEqual([]));
  it("rejects unrecognized authored rank without fallback", () => { const doc = D({ "entity:s": E("entity:s", "service", { granularity: text("constructor") }), "entity:f": F() }, [["entity:f", "partOf", "entity:s"]]); expect(granularityOf(doc, "entity:s")).toBeUndefined(); expect(granOf(doc)).toEqual([G("entity:s")]); });
  it("retains known-rank ordering rejection", () => expect(granOf(D({ "entity:p": P(), "entity:s": S() }, [["entity:s", "partOf", "entity:p"]]))).toEqual([G("entity:s")]));
  it("does not certify an unproved ancestor minimum", () => expect(pathOf(D({ "entity:r": R(), "entity:s": E("entity:s", "service", { qualifiedPath: text("engram › s") }), "entity:f": F() }, [["entity:s", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:s"]]))).toEqual([Q("entity:f")]));
  it("refuses a selected relation with an extra endpoint", () => { const doc = D({ "entity:r": R(), "entity:p": P(), "entity:f": F() }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"]]); (doc.relations["relation:1"]!.endpoints as unknown as { role: string; target: string }[]).push({ role: "host", target: "entity:r" }); expect(pathOf(doc)).toEqual([Q("entity:f")]); });
  it("refuses duplicate selected relations", () => expect(pathOf(D({ "entity:r": R(), "entity:p": P(), "entity:f": F() }, [["entity:p", "managedIn", "entity:r"], ["entity:f", "partOf", "entity:p"], ["entity:f", "partOf", "entity:p"]]))).toEqual([Q("entity:f")]));
  it("refuses a malformed partOf alongside a valid managedIn", () => { const doc = D({ "entity:r": R(), "entity:p": P(), "entity:s": S() }, [["entity:p", "managedIn", "entity:r"], ["entity:s", "partOf", "entity:p"], ["entity:s", "managedIn", "entity:r"]]); (doc.relations["relation:1"]!.endpoints as unknown as { role: string; target: string }[]).push({ role: "host", target: "entity:r" }); expect(pathOf(doc)).toEqual([Q("entity:s")]); });
  it("derives the six witness canonicalKeys verbatim (O2b)", () => {
    expect(Object.keys(DOC.entities).map((id) => canonicalKey(DOC, id))).toEqual([
      "other-repo|h2a|repo|repo|h2a|*", "this-repo|engram|package|lib|engram › memory-v2|*",
      "other-repo|h2a|service|package|h2a › coffre-local|*", "this-repo|engram|component|function|engram › memory-v2 › verifyMandate|*",
      "this-repo|engram|store|package|engram › memory-store|*", "third-party|vendor:acme-idp|service|package|vendor:acme-idp › jwks|*",
    ]);
  });
  it("preserves rank>=4 leaf case, folds rank<=3, and defaults environment (O2b)", () => {
    const leaf = write((a) => { a["entity:fn-verify"]!.qualifiedPath = text("engram › memory-v2 › verifymandate"); });
    const folded = write((a) => { a["entity:pkg-guard"]!.qualifiedPath = text("engram › Memory-V2"); });
    const env = write((a) => { a["entity:pkg-guard"]!.environment = text("PreProd"); });
    expect(canonicalKey(leaf, "entity:fn-verify")).not.toBe(canonicalKey(DOC, "entity:fn-verify"));
    expect(canonicalKey(folded, "entity:pkg-guard")).toBe(canonicalKey(DOC, "entity:pkg-guard"));
    expect(canonicalKey(env, "entity:pkg-guard")?.endsWith("|preprod")).toBe(true);
    const derived = write((a) => { delete a["entity:fn-verify"]!.qualifiedPath; });
    expect(canonicalKey(derived, "entity:fn-verify")).toBe(canonicalKey(DOC, "entity:fn-verify"));
    const intermediate = write((a) => {
      a["entity:pkg-guard"]!.qualifiedPath = text("engram › Memory-V2");
      a["entity:fn-verify"]!.qualifiedPath = text("engram › Memory-V2 › verifyMandate");
    });
    expect(canonicalKey(intermediate, "entity:fn-verify")).toContain(" › Memory-V2 › ");
  });
  it("refuses canonicalKey for unresolved scope, key, granularity or invalid path (O2b)", () => {
    const noGranularity = D({ "entity:s": E("entity:s", "service", { qualifiedPath: text("engram › s") }) });
    const badPath = D({ "entity:f": F({ qualifiedPath: text("engram › bad! › f") }) });
    const noScope = D({ "entity:p": E("entity:p", "package", { form: text("library"), ownershipScope: undefined, qualifiedPath: text("engram › p") }) });
    const noKey = D({ "entity:p": E("entity:p", "package", { form: text("library"), managingRepo: undefined, qualifiedPath: text("engram › p") }) });
    const found = [canonicalKey(noGranularity, "entity:s"), canonicalKey(badPath, "entity:f")];
    const also = [canonicalKey(noScope, "entity:p"), canonicalKey(noKey, "entity:p"), canonicalKey(DOC, "entity:missing")];
    expect([...found, ...also]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
  it("derives a footer for every witness entity (O2b)", () => {
    expect(Object.keys(DOC.entities).map((id) => footerDerivable(DOC, id))).toEqual([true, true, true, true, true, true]);
  });
  it("derives footers from flat, multi-repo and ownedBy arms (O2b)", () => {
    const flatComponent = D({ "entity:f": F({ qualifiedPath: text("engram › area › f") }) });
    const bareComponent = D({ "entity:f": F() });
    const flatService = D({ "entity:s": S() });
    const bareService = D({ "entity:s": S({ managingRepo: undefined }) });
    const multiSystem = D({ "entity:sys": E("entity:sys", "system", { ownershipScope: text("multi-repo"), managingRepo: undefined }) });
    const owned = D({ "entity:s": S({ managingRepo: undefined }), "entity:actor": E("entity:actor", "actor") }, [["entity:s", "ownedBy", "entity:actor"]]);
    const depPkg = D({ "entity:p": P({ managingRepo: undefined }), "entity:s": S() }, [["entity:p", "deployedAs", "entity:s"]]);
    const depBare = D({ "entity:p": P({ managingRepo: undefined }), "entity:s": S({ managingRepo: undefined }) }, [["entity:p", "deployedAs", "entity:s"]]);
    const exposedApi = D({ "entity:a": E("entity:a", "api", { managingRepo: undefined }), "entity:s": S() }, [["entity:s", "exposesApi", "entity:a"]]);
    const noVendor = write((a) => { delete a["entity:svc-oidc"]!.vendorRef; });
    const core = [footerDerivable(flatComponent, "entity:f"), footerDerivable(bareComponent, "entity:f")];
    const rest = [footerDerivable(flatService, "entity:s"), footerDerivable(bareService, "entity:s")];
    expect([...core, ...rest]).toEqual([true, false, true, false]);
    expect([footerDerivable(multiSystem, "entity:sys"), footerDerivable(owned, "entity:s")]).toEqual([true, true]);
    expect(footerDerivable(owned, "entity:actor")).toBe(true);
    expect([footerDerivable(depPkg, "entity:p"), footerDerivable(depBare, "entity:p")]).toEqual([true, false]);
    expect(footerDerivable(exposedApi, "entity:a")).toBe(true);
    expect(footerDerivable(noVendor, "entity:svc-oidc")).toBe(true);
  });
  it("derives a store footer from its writer arm alone (O2b)", () => {
    const withWriter = write((a) => {
      delete a["entity:store-mem"]!.managingRepo;
      delete a["entity:store-mem"]!.qualifiedPath;
    });
    expect(footerDerivable(withWriter, "entity:store-mem")).toBe(true);
    (withWriter.relations["relation:df3"]!.attributes["mode"] as unknown as { value: unknown }).value = "read-write";
    expect(footerDerivable(withWriter, "entity:store-mem")).toBe(true);
    delete (withWriter.relations as unknown as Record<string, unknown>)["relation:df3"];
    expect(footerDerivable(withWriter, "entity:store-mem")).toBe(false);
  });
  it("refuses equal-rank partOf across kinds (O2b M2)", () => {
    const doc = D({ "entity:s": S(), "entity:p": E("entity:p", "package", { form: text("app") }) }, [["entity:s", "partOf", "entity:p"]]);
    expect(granOf(doc)).toEqual([G("entity:s")]);
  });
  it("accepts equal-rank partOf within one kind (O2b M2)", () => {
    const doc = D({ "entity:s": S(), "entity:s2": E("entity:s2", "service", { granularity: text("package") }) }, [["entity:s", "partOf", "entity:s2"]]);
    expect(granOf(doc)).toEqual([]);
  });
});
