// archi@2 ownership core D3: RepoKey/vendorRef, effectiveRepoKey.
import { describe, expect, it } from "vitest";
import { ARCHI2_VENDOR_REF_PATTERN, effectiveRepoKey } from "../src/ontology-guardian/archi2-ownership.js";
import type { NativeSemanticDocument } from "../src/ontology-guardian/diagram-native-types.js";
import witness from "./fixtures/archi2/mandat-v2/document.json";

const DOC = witness as unknown as NativeSemanticDocument;

describe("archi@2 ownership core (O1a)", () => {
  it("resolves the three witness source arms", () => {
    expect(Object.fromEntries(Object.keys(DOC.entities).map((id) => [id, effectiveRepoKey(DOC, id)]))).toEqual({
      "entity:repo-h2a": "h2a", "entity:pkg-guard": "engram", "entity:svc-signer": "h2a",
      "entity:fn-verify": "engram", "entity:store-mem": "engram", "entity:svc-oidc": "vendor:acme-idp" });
  });
  it("resolves a malformed RepoKey to nothing, never to a resolved key", () => {
    const clone = JSON.parse(JSON.stringify(DOC)) as NativeSemanticDocument;
    const entities = { ...clone.entities } as Record<string, { attributes: Record<string, unknown> }>;
    entities["entity:store-mem"]!.attributes = { ...entities["entity:store-mem"]!.attributes, managingRepo: { kind: "text", value: "Engram" } };
    expect(effectiveRepoKey({ ...clone, entities } as NativeSemanticDocument, "entity:store-mem")).toBeUndefined();
  });
  it("keeps a parent cycle non-throwing", () => {
    const clone = JSON.parse(JSON.stringify(DOC)) as NativeSemanticDocument;
    const entities = { ...clone.entities } as Record<string, { attributes: Record<string, unknown> }>;
    const { managingRepo: _drop, ...kept } = entities["entity:pkg-guard"]!.attributes;
    entities["entity:pkg-guard"]!.attributes = kept;
    const relations = { ...clone.relations } as Record<string, unknown>;
    relations["relation:x"] = { id: "relation:x", profile: "archi@2", type: "partOf", attributes: {},
      endpoints: [{ role: "source", target: "entity:pkg-guard" }, { role: "target", target: "entity:pkg-guard" }] };
    const cyclic = { ...clone, entities, relations } as NativeSemanticDocument;
    expect(() => effectiveRepoKey(cyclic, "entity:pkg-guard")).not.toThrow();
    expect(effectiveRepoKey(cyclic, "entity:pkg-guard")).toBeUndefined();
  });
  it("pins the vendorRef pattern and its closed prefixes", () => {
    expect(ARCHI2_VENDOR_REF_PATTERN).toBe("^(github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100}$");
    expect(new RegExp(ARCHI2_VENDOR_REF_PATTERN).test("vendor:acme-idp")).toBe(true);
    expect(new RegExp(ARCHI2_VENDOR_REF_PATTERN).test("acme-idp")).toBe(false);
  });
});
