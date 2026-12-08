import { describe, expect, it } from "vitest";
import {
  attributeSchemasOf,
  decodeAttributes,
  decodeEndpoints,
  encodeAttributes,
  encodeEndpoints,
  forbiddenNumericSpelling,
  roleSchemasOf,
} from "../src/sheet-ontology/value-codec.js";
import type {
  NativeAttributeSchema,
  NativeAttributeValue,
} from "../src/ontology-guardian/diagram-native-types.js";

// S5 RED: profile + typeDefinitions NativeAttributeValue & endpoint
// bijection (SPEC §3.2, §3.3, §3.4 #22). Exercises concise vs explicit
// $kind forms, unknown-attr rule, no silent coercion, number exactness,
// struct typedef resolution, collection item schemas, and endpoint
// shorthand vs explicit forms.

const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const STATE: NativeAttributeSchema = { name: "state", kind: "enum", values: ["draft", "active", "retired"] };
const WEIGHT: NativeAttributeSchema = { name: "weight", kind: "quantity", units: ["unit"] };
const PINNED: NativeAttributeSchema = { name: "pinned", kind: "boolean" };
const CREATED: NativeAttributeSchema = { name: "createdAt", kind: "date" };
const TAGS: NativeAttributeSchema = { name: "tags", kind: "collection", item: { kind: "text", maxLength: 40 }, maxItems: 8 };
const OWNER: NativeAttributeSchema = { name: "owner", kind: "reference", refKind: "entity" };

const MULTI_FIELDS: readonly NativeAttributeSchema[] = [
  { name: "lower", kind: "quantity", units: ["unit"], integer: true, min: 0, max: 9007199254740991 },
  { name: "upper", kind: "quantity", units: ["unit"], integer: true, min: -1, max: 9007199254740991 },
  { name: "isOrdered", kind: "boolean" },
];
const MULTIPLICITY: NativeAttributeSchema = { name: "multiplicity", kind: "struct", targetTypes: ["multiplicity"] };
const resolveMulti = (id: string): readonly NativeAttributeSchema[] | null => (id === "multiplicity" ? MULTI_FIELDS : null);
const resolveNone = (): readonly NativeAttributeSchema[] | null => null;

describe("sheet-ontology S5 schema narrowing (projection unknowns)", () => {
  it("narrows attribute schemas from an entity-type item", () => {
    const item = { id: "node", attributes: [{ name: "name", kind: "text" }, { name: "weight", kind: "quantity" }] };
    expect(attributeSchemasOf(item).map((s) => s.name)).toEqual(["name", "weight"]);
  });

  it("narrows roles in declared order from a relation-type item", () => {
    const item = { id: "link", roles: [{ role: "source" }, { role: "target" }] };
    expect(roleSchemasOf(item).map((r) => r.role)).toEqual(["source", "target"]);
  });

  it("returns empty for missing attribute or role lists", () => {
    expect(attributeSchemasOf({ id: "node" })).toEqual([]);
    expect(roleSchemasOf({ id: "link" })).toEqual([]);
    expect(attributeSchemasOf(null)).toEqual([]);
    expect(roleSchemasOf(null)).toEqual([]);
  });
});

describe("sheet-ontology S5 attribute concise round-trip", () => {
  it("round-trips text, enum, reference, date as YAML strings", () => {
    const schemas = [TEXT, STATE, OWNER, CREATED];
    const native: Record<string, NativeAttributeValue> = {
      name: { kind: "text", value: "123" },
      state: { kind: "enum", value: "active" },
      owner: { kind: "reference", value: "entity:a" },
      createdAt: { kind: "date", value: "2026-12-07" },
    };
    const encoded = encodeAttributes(native, schemas);
    expect(encoded.ok).toBe(true);
    expect(encoded.ok && encoded.value).toEqual({ name: "123", state: "active", owner: "entity:a", createdAt: "2026-12-07" });
    const decoded = decodeAttributes(encoded.ok ? encoded.value : {}, schemas);
    expect(decoded.ok && decoded.value).toEqual(native);
  });

  it("round-trips boolean bare true/false", () => {
    const native: Record<string, NativeAttributeValue> = { pinned: { kind: "boolean", value: true } };
    const encoded = encodeAttributes(native, [PINNED]);
    expect(encoded.ok && encoded.value).toEqual({ pinned: true });
    expect(decodeAttributes({ pinned: false }, [PINNED]).ok && (decodeAttributes({ pinned: false }, [PINNED]) as { value: Record<string, NativeAttributeValue> }).value).toEqual({ pinned: { kind: "boolean", value: false } });
  });

  it("round-trips quantity as flow map { value, unit }", () => {
    const native: Record<string, NativeAttributeValue> = { weight: { kind: "quantity", value: 5, unit: "unit" } };
    const encoded = encodeAttributes(native, [WEIGHT]);
    expect(encoded.ok && encoded.value).toEqual({ weight: { value: 5, unit: "unit" } });
    const decoded = decodeAttributes({ weight: { value: 5, unit: "unit" } }, [WEIGHT]);
    expect(decoded.ok && decoded.value).toEqual(native);
  });

  it("round-trips struct concise { type, fields } and collection sequence", () => {
    const schemas = [MULTIPLICITY, TAGS];
    const native: Record<string, NativeAttributeValue> = {
      multiplicity: {
        kind: "struct",
        type: "multiplicity",
        fields: {
          lower: { kind: "quantity", value: 1, unit: "unit" },
          upper: { kind: "quantity", value: 8, unit: "unit" },
          isOrdered: { kind: "boolean", value: true },
        },
      },
      tags: { kind: "collection", items: [{ kind: "text", value: "a" }, { kind: "text", value: "b" }] },
    };
    const encoded = encodeAttributes(native, schemas, resolveMulti);
    expect(encoded.ok).toBe(true);
    expect(encoded.ok && encoded.value).toEqual({
      multiplicity: { type: "multiplicity", fields: { lower: { value: 1, unit: "unit" }, upper: { value: 8, unit: "unit" }, isOrdered: true } },
      tags: ["a", "b"],
    });
    const decoded = decodeAttributes(encoded.ok ? encoded.value : {}, schemas, resolveMulti);
    expect(decoded.ok && decoded.value).toEqual(native);
  });
});

describe("sheet-ontology S5 explicit $kind forms", () => {
  it("accepts explicit $kind when it equals schema.kind and exports concise", () => {
    const decoded = decodeAttributes({ name: { $kind: "text", value: "Auth" }, weight: { $kind: "quantity", value: 5, unit: "unit" } }, [TEXT, WEIGHT]);
    expect(decoded.ok).toBe(true);
    const encoded = encodeAttributes(decoded.ok ? decoded.value : {}, [TEXT, WEIGHT]);
    expect(encoded.ok && encoded.value).toEqual({ name: "Auth", weight: { value: 5, unit: "unit" } });
  });

  it("accepts explicit struct and collection $kind forms", () => {
    const decoded = decodeAttributes(
      { multiplicity: { $kind: "struct", type: "multiplicity", fields: { lower: { value: 1, unit: "unit" }, upper: { value: 8, unit: "unit" }, isOrdered: true } }, tags: { $kind: "collection", items: ["a"] } },
      [MULTIPLICITY, TAGS],
      resolveMulti,
    );
    expect(decoded.ok).toBe(true);
  });

  it("refuses $kind mismatch as sheet-attribute-codec-error", () => {
    const decoded = decodeAttributes({ name: { $kind: "boolean", value: true } }, [TEXT]);
    expect(decoded.ok).toBe(false);
    expect(!decoded.ok && decoded.code).toBe("sheet-attribute-codec-error");
    expect(!decoded.ok && decoded.message).toContain("$kind boolean");
  });

  it("refuses concrete $kind mismatch with kind-mismatch diagnostic", () => {
    const onQuantity = decodeAttributes({ weight: { $kind: "text", value: "zz" } }, [WEIGHT]);
    expect(onQuantity).toMatchObject({ ok: false, code: "sheet-attribute-codec-error", path: "/weight" });
    expect(!onQuantity.ok && onQuantity.message).toContain("$kind text");
    const onText = decodeAttributes({ name: { $kind: "struct", type: "x", fields: {} } }, [TEXT]);
    expect(onText).toMatchObject({ ok: false, path: "/name" });
    expect(!onText.ok && onText.message).toContain("$kind struct");
  });

  it("refuses non-$kind bare value for unknown attribute", () => {
    const decoded = decodeAttributes({ mystery: "bare" }, [TEXT]);
    expect(decoded.ok).toBe(false);
    expect(!decoded.ok && decoded.code).toBe("sheet-attribute-codec-error");
  });

  it("accepts explicit $kind for unknown attribute", () => {
    const decoded = decodeAttributes({ mystery: { $kind: "text", value: "bare" } }, [TEXT]);
    expect(decoded.ok).toBe(true);
    const encoded = encodeAttributes(decoded.ok ? decoded.value : {}, [TEXT]);
    expect(encoded.ok && encoded.value).toEqual({ mystery: { $kind: "text", value: "bare" } });
  });
});

describe("sheet-ontology S5 no silent scalar coercion", () => {
  it("refuses number, boolean and null AST nodes for text-like kinds", () => {
    for (const yamlValue of [123, true, null]) {
      const decoded = decodeAttributes({ name: yamlValue }, [TEXT]);
      expect(decoded.ok).toBe(false);
      expect(!decoded.ok && decoded.code).toBe("sheet-attribute-codec-error");
    }
    expect(decodeAttributes({ createdAt: 20261207 }, [CREATED]).ok).toBe(false);
  });

  it("refuses string for boolean and bare number for quantity", () => {
    expect(decodeAttributes({ pinned: "true" }, [PINNED]).ok).toBe(false);
    expect(decodeAttributes({ weight: 5 }, [WEIGHT]).ok).toBe(false);
    expect(decodeAttributes({ weight: { value: "5", unit: "unit" } }, [WEIGHT]).ok).toBe(false);
  });

  it("refuses non-finite quantity values", () => {
    expect(decodeAttributes({ weight: { value: Infinity, unit: "unit" } }, [WEIGHT]).ok).toBe(false);
    expect(decodeAttributes({ weight: { value: NaN, unit: "unit" } }, [WEIGHT]).ok).toBe(false);
  });
});

describe("sheet-ontology S5 number exactness", () => {
  it("renders -0 as 0 on encode and round-trips large ints", () => {
    const neg = encodeAttributes({ weight: { kind: "quantity", value: -0, unit: "unit" } }, [WEIGHT]);
    expect(neg.ok && neg.value).toEqual({ weight: { value: 0, unit: "unit" } });
    const big = encodeAttributes({ weight: { kind: "quantity", value: 9007199254740991, unit: "unit" } }, [WEIGHT]);
    expect(big.ok).toBe(true);
    expect(decodeAttributes(big.ok ? big.value : {}, [WEIGHT]).ok && (decodeAttributes(big.ok ? big.value : {}, [WEIGHT]) as { value: Record<string, NativeAttributeValue> }).value).toEqual({ weight: { kind: "quantity", value: 9007199254740991, unit: "unit" } });
  });

  it("flags hex, octal, inf and nan spellings; accepts decimal", () => {
    expect(forbiddenNumericSpelling("weight: 0x10\n")).toBe("0x10");
    expect(forbiddenNumericSpelling("weight: 0o7\n")).not.toBeNull();
    expect(forbiddenNumericSpelling("weight: .inf\n")).not.toBeNull();
    expect(forbiddenNumericSpelling("weight: -.inf\n")).toBe("-.inf");
    expect(forbiddenNumericSpelling("weight: +.inf\n")).toBe("+.inf");
    expect(forbiddenNumericSpelling("weight: .nan\n")).not.toBeNull();
    expect(forbiddenNumericSpelling("weight: 123\n")).toBeNull();
    expect(forbiddenNumericSpelling('x: "0x10"\n')).toBeNull();
    expect(forbiddenNumericSpelling("value: { 0x10: x }\n")).toBeNull();
    expect(forbiddenNumericSpelling("value: { k: 0x10 }\n")).toBe("0x10");
  });

  it("flags spellings inside flow, block and nested sequences", () => {
    expect(forbiddenNumericSpelling("a: [1, 0x1]\n")).toBe("0x1");
    expect(forbiddenNumericSpelling("- 0x10\n")).toBe("0x10");
    expect(forbiddenNumericSpelling("a:\n  - 0x10\n")).toBe("0x10");
    expect(forbiddenNumericSpelling("a: [0o7]\n")).toBe("0o7");
    expect(forbiddenNumericSpelling("[1, .inf]\n")).toBe(".inf");
    expect(forbiddenNumericSpelling("a:\n  - .nan\n")).toBe(".nan");
    expect(forbiddenNumericSpelling("a:\n  b: [ {c: 0x1} ]\n")).toBe("0x1");
    expect(forbiddenNumericSpelling("a:\n  - 1\n  - 2\n")).toBeNull();
    expect(forbiddenNumericSpelling("a: []\n")).toBeNull();
  });
});

describe("sheet-ontology S5 struct typedef resolution", () => {
  it("resolves struct fields through the typedef resolver", () => {
    const decoded = decodeAttributes({ multiplicity: { type: "multiplicity", fields: { lower: { value: 0, unit: "unit" }, upper: { value: 1, unit: "unit" }, isOrdered: false } } }, [MULTIPLICITY], resolveMulti);
    expect(decoded.ok && (decoded.value["multiplicity"] as { kind: string }).kind).toBe("struct");
  });

  it("requires explicit $kind per field when typedef is unresolvable", () => {
    const bare = decodeAttributes({ multiplicity: { type: "multiplicity", fields: { lower: { value: 1, unit: "unit" } } } }, [MULTIPLICITY], resolveNone);
    expect(bare.ok).toBe(false);
    expect(!bare.ok && bare.code).toBe("sheet-attribute-codec-error");
    const explicit = decodeAttributes({ multiplicity: { type: "multiplicity", fields: { lower: { $kind: "quantity", value: 1, unit: "unit" } } } }, [MULTIPLICITY], resolveNone);
    expect(explicit.ok).toBe(true);
  });

  it("requires explicit $kind for unknown fields inside a resolvable struct", () => {
    const bare = decodeAttributes({ multiplicity: { type: "multiplicity", fields: { lower: { value: 1, unit: "unit" }, upper: { value: 1, unit: "unit" }, isOrdered: true, extra: "raw" } } }, [MULTIPLICITY], resolveMulti);
    expect(bare.ok).toBe(false);
    const ok = decodeAttributes({ multiplicity: { type: "multiplicity", fields: { lower: { value: 1, unit: "unit" }, upper: { value: 1, unit: "unit" }, isOrdered: true, extra: { $kind: "text", value: "raw" } } } }, [MULTIPLICITY], resolveMulti);
    expect(ok.ok).toBe(true);
  });
});

describe("sheet-ontology S5 endpoint shorthand vs explicit", () => {
  const BINARY = roleSchemasOf({ id: "link", roles: [{ role: "source" }, { role: "target" }] });
  const RESERVED_ROLES = roleSchemasOf({ id: "x", roles: [{ role: "type" }, { role: "value" }] });
  const NARY = roleSchemasOf({ id: "association", roles: [{ role: "member" }] });

  it("round-trips distinct non-reserved binary roles in declared order", () => {
    const encoded = encodeEndpoints([{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }], BINARY);
    expect(encoded.ok && encoded.value).toEqual({ source: "entity:a", target: "entity:b" });
    const decoded = decodeEndpoints({ source: "entity:a", target: "entity:b" }, BINARY);
    expect(decoded.ok && decoded.value).toEqual([{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }]);
  });

  it("builds endpoints in declared order regardless of YAML key order", () => {
    const decoded = decodeEndpoints({ target: "entity:b", source: "entity:a" }, BINARY);
    expect(decoded.ok && decoded.value).toEqual([{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }]);
  });

  it("forces explicit endpoints for reserved roles", () => {
    const encoded = encodeEndpoints([{ role: "type", target: "entity:a" }, { role: "value", target: "entity:b" }], RESERVED_ROLES);
    expect(encoded.ok && encoded.value).toEqual({ endpoints: [{ role: "type", target: "entity:a" }, { role: "value", target: "entity:b" }] });
    const shorthand = decodeEndpoints({ type: "entity:a", value: "entity:b" }, RESERVED_ROLES);
    expect(shorthand).toMatchObject({ ok: false, path: "/type" });
    const explicit = decodeEndpoints({ endpoints: [{ role: "type", target: "entity:a" }, { role: "value", target: "entity:b" }] }, RESERVED_ROLES);
    expect(explicit.ok).toBe(true);
  });

  it("forces explicit endpoints for n-ary repeated roles and non-canonical order", () => {
    const nary = encodeEndpoints([{ role: "member", target: "entity:a" }, { role: "member", target: "entity:b" }], NARY);
    expect(nary.ok && "endpoints" in (nary.ok ? nary.value : {})).toBe(true);
    const swapped = encodeEndpoints([{ role: "target", target: "entity:b" }, { role: "source", target: "entity:a" }], BINARY);
    expect(swapped.ok && swapped.value).toEqual({ endpoints: [{ role: "target", target: "entity:b" }, { role: "source", target: "entity:a" }] });
  });

  it("prefers the offending role key and prefixes the caller path", () => {
    expect(decodeEndpoints({ type: "entity:a" }, RESERVED_ROLES)).toMatchObject({ ok: false, path: "/type" });
    expect(decodeEndpoints({}, RESERVED_ROLES)).toMatchObject({ ok: false, path: "/type" });
    expect(decodeEndpoints({ source: "entity:a" }, BINARY, "/r1")).toMatchObject({ ok: false, path: "/r1/target" });
    expect(decodeEndpoints({ endpoints: [{ role: "nope", target: "a" }] }, BINARY)).toMatchObject({ ok: false, path: "/endpoints" });
    expect(decodeEndpoints({ source: "entity:a", target: "entity:b", endpoints: [] }, BINARY, "/r1")).toMatchObject({ ok: false, path: "/r1/endpoints" });
    expect(decodeEndpoints({ endpoints: "nope" }, BINARY, "/r1")).toMatchObject({ ok: false, path: "/r1/endpoints" });
    expect(decodeEndpoints({ source: "entity:a", target: "entity:b", extra: "entity:c" }, BINARY, "/r1")).toMatchObject({ ok: false, path: "/r1/extra" });
    expect(encodeAttributes({ weight: { kind: "quantity", value: Infinity, unit: "u" } }, [WEIGHT])).toMatchObject({ ok: false, path: "/weight" });
  });

  it("refuses shorthand combined with endpoints and missing/extra role keys", () => {
    expect(decodeEndpoints({ source: "entity:a", target: "entity:b", endpoints: [{ role: "source", target: "entity:a" }] }, BINARY).ok).toBe(false);
    expect(decodeEndpoints({ source: "entity:a" }, BINARY).ok).toBe(false);
    expect(decodeEndpoints({ source: "entity:a", target: "entity:b", extra: "entity:c" }, BINARY).ok).toBe(false);
    const explicit = decodeEndpoints({ endpoints: [{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }] }, BINARY);
    expect(explicit.ok).toBe(true);
  });
});
