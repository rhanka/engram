// archi@2 ownership core D3: RepoKey/vendorRef, resolveRepoKey, effectiveRepoKey.
import { describe, expect, it } from "vitest";
import { ARCHI2_REPO_KEY_PATTERN, ARCHI2_VENDOR_REF_PATTERN, effectiveRepoKey, isRepoKey, isVendorRef, resolveRepoKey } from "../src/ontology-guardian/archi2-ownership.js";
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
  it("keeps the declared source ahead of the inline managingRepo", () => {
    const document = write((a) => { a["entity:svc-signer"]!.managingRepo = text("other"); });
    expect(resolveRepoKey(document, "entity:svc-signer")).toEqual({ repoKey: "h2a", via: "inherited" });
  });
  it("refuses a malformed repoKey or vendorRef, never resolving it", () => {
    const document = write((a) => { a["entity:store-mem"]!.managingRepo = text("Engram"); a["entity:repo-h2a"]!.repoKey = text("H2A");
      a["entity:svc-oidc"]!.vendorRef = text("acme-idp"); });
    expect(["entity:store-mem", "entity:repo-h2a", "entity:svc-signer", "entity:svc-oidc"].map((id) => effectiveRepoKey(document, id)))
      .toEqual([undefined, undefined, undefined, undefined]);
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
    rel(document, "entity:pkg-guard", "partOf", "entity:pkg-guard");
    expect(resolveRepoKey(document, "entity:pkg-guard")).toEqual({ repoKey: "engram", via: "inline" });
    rel(document, "entity:fn-verify", "partOf", "entity:pkg-guard");
    rel(document, "entity:pkg-guard", "partOf", "entity:fn-verify");
    expect(effectiveRepoKey(document, "entity:pkg-guard")).toBe("engram");
    expect(resolveRepoKey(document, "entity:fn-verify")).toEqual({ repoKey: "engram", via: "inherited" });
  });
  it("pins the RepoKey and vendorRef patterns and their closed prefixes", () => {
    expect(ARCHI2_REPO_KEY_PATTERN).toBe("^[a-z0-9._-]+(/[a-z0-9._-]+)?$");
    expect(ARCHI2_VENDOR_REF_PATTERN).toBe("^(github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100}$");
    expect([isRepoKey("h2a"), isRepoKey("sentropic/engram"), isRepoKey("a/b/c"), isRepoKey("H2A")]).toEqual([true, true, false, false]);
    expect([isVendorRef("vendor:acme-idp"), isVendorRef("acme-idp")]).toEqual([true, false]);
  });
});
