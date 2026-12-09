// archi@2 ownership core D3: RepoKey/vendorRef, resolveRepoKey, effectiveRepoKey.
import { describe, expect, it } from "vitest";
import { ARCHI2_GRANULARITY_RANK, ARCHI2_REPO_KEY_PATTERN, ARCHI2_VENDOR_REF_PATTERN, effectiveRepoKey, granularityDefects, granularityOf, isRepoKey, isVendorRef, ownershipDefects, qualifiedPathDefects, resolveRepoKey } from "../src/ontology-guardian/archi2-ownership.js";
import type { NativeSemanticDocument } from "../src/ontology-guardian/diagram-native-types.js";
import witness from "./fixtures/archi2/mandat-v2/document.json";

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
  const pathOf = (document: NativeSemanticDocument) => qualifiedPathDefects(document).map((d) => [d.code, d.path]);
  const granOf = (document: NativeSemanticDocument) => granularityDefects(document).map((d) => [d.code, d.path]);
  it("derives granularity from (kind, form), the authored value winning on the 4 authored kinds (D4)", () => {
    expect(Object.fromEntries(Object.keys(DOC.entities).map((id) => [id, granularityOf(DOC, id)]))).toEqual({
      "entity:repo-h2a": "repo", "entity:pkg-guard": "lib", "entity:svc-signer": "package",
      "entity:fn-verify": "function", "entity:store-mem": "package", "entity:svc-oidc": "package" });
    expect(ARCHI2_GRANULARITY_RANK).toEqual({ system: 0, repo: 1, package: 2, lib: 3, module: 4, function: 5 });
    expect(granularityOf(write((a) => { a["entity:svc-signer"]!.granularity = { kind: "enum", value: "module" }; }), "entity:svc-signer")).toBe("module");
  });
  it("fails a rank-5 path under 3 segments and a segment-1 mismatch (D4-1/3)", () => {
    expect(pathOf(write((a) => { a["entity:fn-verify"]!.qualifiedPath = text("engram › verifyMandate"); })))
      .toEqual([["archi2-qualified-path-missing", "/entities/entity:fn-verify"]]);
    const d = write((a) => { a["entity:svc-signer"]!.qualifiedPath = text("engram › coffre-local"); }); cut(d, "entity:svc-signer");
    expect(pathOf(d)).toEqual([["archi2-qualified-path-missing", "/entities/entity:svc-signer"]]);
    expect(granularityOf(write((a) => { delete a["entity:store-mem"]!.granularity; }), "entity:store-mem")).toBeUndefined();
    expect(pathOf(DOC)).toEqual([]);
  });
  it("refuses an authored granularity that contradicts its (kind, form)", () => {
    expect(granOf(write((a) => { a["entity:pkg-guard"]!.granularity = { kind: "enum", value: "module" }; })))
      .toEqual([["archi2-granularity-mismatch", "/entities/entity:pkg-guard"]]);
    expect(granOf(DOC)).toEqual([]);
  });
  it("derives [seg1, ...ancestorLeafSegments] below a nested (rank >= 4) ancestor (D4-2)", () => {
    const at = (path: string): NativeSemanticDocument => {
      const document = write((a) => { a["entity:svc-signer"]!.granularity = { kind: "enum", value: "function" }; a["entity:svc-signer"]!.qualifiedPath = text(path); });
      cut(document, "entity:svc-signer");
      rel(document, "entity:svc-signer", "partOf", "entity:fn-verify");
      return document;
    };
    expect(pathOf(at("engram › memory-v2 › verifyMandate › coffre-local"))).toEqual([]);
    expect(pathOf(at("engram › memory-v2 › coffre-local"))).toEqual([["archi2-qualified-path-missing", "/entities/entity:svc-signer"]]);
  });
  it("treats a path as derivable only when its host's own path validates (D4-2)", () => {
    expect(pathOf(write(() => {}))).toEqual([]);
    const orphan = write((a) => { delete a["entity:fn-verify"]!.qualifiedPath; }); cut(orphan, "entity:fn-verify");
    expect(pathOf(orphan)).toEqual([["archi2-qualified-path-missing", "/entities/entity:fn-verify"]]);
    const flat = write((a) => { delete a["entity:fn-verify"]!.qualifiedPath; }); cut(flat, "entity:fn-verify");
    rel(flat, "entity:fn-verify", "managedIn", "entity:repo-h2a");
    expect(pathOf(flat)).toEqual([]);
    const broken = write((a) => { delete a["entity:pkg-guard"]!.qualifiedPath; }); cut(broken, "entity:pkg-guard");
    expect(pathOf(broken)).toContainEqual(["archi2-qualified-path-missing", "/entities/entity:pkg-guard"]);
  });
});
