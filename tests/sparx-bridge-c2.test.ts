import { describe, expect, it } from "vitest";

import {
  canonicalIdentityName,
  createIdentityScope,
  documentNamespace,
  IdentityError,
} from "../src/sparx-bridge/identity.js";

// §6.1 fixes the derivation but leaves the permanent bridge root namespace to
// approval (TODO(G0)), so identity takes the root as input. The fixtures below
// reuse the two published RFC 4122 namespaces as neutral roots.
const ROOT_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const ALT_ROOT_NAMESPACE = "6ba7b811-9dad-11d1-80b4-00c04fd430c8";
const DOCUMENT_ID = "example-model";

const scope = () => createIdentityScope({ rootNamespace: ROOT_NAMESPACE, documentId: DOCUMENT_ID });

const errorOf = (run: () => unknown): IdentityError => {
  try {
    run();
  } catch (error) {
    return error as IdentityError;
  }
  throw new Error("expected an IdentityError");
};

describe("sparx bridge identity (§6.1 deterministic GUIDs)", () => {
  it("derives the pinned golden vectors from the canonical identity encoding", () => {
    const identity = scope();
    expect(identity.documentNamespace).toBe("414a1edb-0923-589e-be2f-7e33100efc47");
    expect(documentNamespace(ROOT_NAMESPACE, DOCUMENT_ID)).toBe(identity.documentNamespace);
    expect(identity.entityGuid("customer-1")).toBe("34500db0-93fb-534d-ba7b-938babf09df9");
    expect(identity.relationGuid("customer-1")).toBe("d54ae13b-e1d8-5eab-beee-8fcdc1259b14");
    expect(identity.viewGuid("customer-1")).toBe("3f7a2b81-d8f0-5693-90fb-36236d54b6f5");
    expect(identity.columnGuid("customer-1", "customer-key")).toBe("127dce0f-ae1c-5850-832a-2fca0566ba01");
    expect(identity.columnGuid("customer-1", "customer-role")).toBe("03c96782-ce12-50f5-b676-43bcad60b64e");
    expect(identity.columnGuid("role-1", "customer-key")).not.toBe(identity.columnGuid("customer-1", "customer-key"));
  });

  it("guid_stable_across_rename_and_distinct_kinds", () => {
    const identity = scope();
    // Same native identifiers, every other field changed: name, multiplicity, geometry.
    const renamed = {
      element: { id: "customer-1", name: "Customer (renamed)" },
      relation: { id: "customer-1-role-1", name: "plays", multiplicity: "0..*" },
      view: { id: "concept-view", name: "Renamed concept model", geometry: { x: 240, y: 320, width: 180, height: 90 } },
    };
    const after = {
      element: identity.entityGuid(renamed.element.id),
      relation: identity.relationGuid(renamed.relation.id),
      view: identity.viewGuid(renamed.view.id),
    };
    expect(after).toEqual({
      element: "34500db0-93fb-534d-ba7b-938babf09df9",
      relation: "01d8232a-435d-5659-b10b-c2f8309205ea",
      view: "f616891a-5002-5130-a80e-ab37801e9ab7",
    });
    // One native identifier, four kinds: identity is kind-scoped and never shared.
    const sameId = "customer-1";
    const perKind = [
      identity.entityGuid(sameId),
      identity.relationGuid(sameId),
      identity.viewGuid(sameId),
      identity.columnGuid(sameId, "customer-key"),
    ];
    expect(new Set(perKind).size).toBe(perKind.length);
    expect(identity.columnGuid(sameId, "customer-key")).not.toBe(after.element);
  });

  it("scopes identity to one root namespace and one document", () => {
    expect(documentNamespace(ALT_ROOT_NAMESPACE, DOCUMENT_ID)).toBe("59367796-701b-5459-867a-e19ff871042b");
    expect(documentNamespace(ROOT_NAMESPACE, "other-model")).toBe("02793c3e-58f9-5a9e-8427-97238f0a3456");
    const other = createIdentityScope({ rootNamespace: ROOT_NAMESPACE, documentId: "other-model" });
    expect(scope().entityGuid("customer-1")).not.toBe(other.entityGuid("customer-1"));
  });

  it("refuses empty identifiers and malformed namespaces instead of guessing", () => {
    const identity = scope();
    expect(() => identity.entityGuid("")).toThrow(IdentityError);
    expect(() => identity.entityGuid("   ")).toThrow(IdentityError);
    expect(() => identity.columnGuid("customer-1", "")).toThrow(IdentityError);
    expect(() => createIdentityScope({ rootNamespace: "not-a-uuid", documentId: DOCUMENT_ID })).toThrow(IdentityError);
    expect(() => createIdentityScope({ rootNamespace: ROOT_NAMESPACE, documentId: "" })).toThrow(IdentityError);
    const malformed = errorOf(() => createIdentityScope({ rootNamespace: "6ba7b810", documentId: DOCUMENT_ID }));
    expect(malformed.code).toBe("invalid_payload");
    expect(malformed.name).toBe("IdentityError");
  });

  it("keeps canonical array fields apart so no delimiter can collide", () => {
    expect(canonicalIdentityName(["entity", "a,b"])).not.toBe(canonicalIdentityName(["entity", "a", "b"]));
    expect(canonicalIdentityName(["entity", "customer-1"])).toBe('["entity","customer-1"]');
    expect(errorOf(() => canonicalIdentityName([])).code).toBe("invalid_payload");
  });
});
