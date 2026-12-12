import { describe, expect, it } from "vitest";
import {
  DESCRIPTOR_FIELDS,
  codecKindOf,
  createCodecRegistry,
  listCodecs,
  registerCodec,
  resolveCodec,
} from "../src/diagram-pivot/codecs.js";
import type { CodecDescriptor, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-registry` (NOTE-diagram-pivot.r5.md §8 E1 row, r4 §8): an unknown
// id and a duplicate id are refused by name; the published list is sorted by
// Unicode code point and frozen. Planted descriptors only: E1 ships no codec.

function planted(overrides: Partial<CodecDescriptor> = {}): CodecDescriptor {
  return {
    id: "planted-file",
    name: "Planted file codec",
    version: "0.1.0",
    contract: "engram.codec-port/0.1",
    directions: ["export", "import"],
    needsShapes: false,
    pivot: "full",
    graphical: "native",
    repeats: false,
    ...overrides,
  };
}

function refused(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function refusalCode(result: unknown): string {
  const diagnostic = refused(result).diagnostics[0];
  expect(diagnostic).toBeDefined();
  return diagnostic!.code;
}

describe("codec-registry: module registry", () => {
  it("holds no built-in codec in E1", () => {
    expect(listCodecs()).toEqual([]);
  });

  it("registers a planted descriptor under its id", () => {
    const descriptor = planted();
    expect(registerCodec(descriptor)).toMatchObject({ status: "ok" });
    expect(listCodecs().map((entry) => entry.id)).toEqual(["planted-file"]);
    expect(resolveCodec("planted-file")).toMatchObject({ status: "ok", descriptor: { id: "planted-file" } });
  });
});

describe("codec-registry: refusals", () => {
  it("refuses an unknown id by name, without throwing", () => {
    const registry = createCodecRegistry();
    const result = registry.resolve("unknown-codec");
    expect(refusalCode(result)).toBe("codec-unknown");
    expect(codecKindOf(refusalCode(result) as never)).toBe("refused");
    expect(refused(result).diagnostics[0]!.path).toBe("codec");
  });

  it("refuses a duplicate id and keeps the first descriptor", () => {
    const registry = createCodecRegistry();
    expect(registry.register(planted())).toMatchObject({ status: "ok" });
    const duplicate = registry.register(planted({ name: "Second name", version: "9.9.9" }));
    expect(refusalCode(duplicate)).toBe("codec-duplicate");
    expect(registry.list()).toHaveLength(1);
    expect(registry.list()[0]!.name).toBe("Planted file codec");
  });

  it("refuses a descriptor declaring another contract", () => {
    const registry = createCodecRegistry();
    expect(refusalCode(registry.register(planted({ contract: "engram.codec-port/9.9" }))))
      .toBe("codec-contract-unsupported");
    expect(registry.list()).toEqual([]);
  });

  it("refuses a descriptor with an invalid shape and names the path", () => {
    const registry = createCodecRegistry();
    const cases: Array<Partial<CodecDescriptor>> = [
      { id: "" },
      { id: "   " },
      { name: "" },
      { version: "" },
      { directions: [] },
      { directions: ["export", "export"] },
      { directions: ["render" as never] },
      { needsShapes: "no" as never },
      { repeats: "no" as never },
      { pivot: "some" as never },
      { graphical: "vector" as never },
      { create: "reconcile-only" as never },
      { rejects: [429] },
      { rejects: [503] },
      { rejects: [200] },
      { rejects: [418, 418] },
      { rejects: [418.5] },
    ];
    for (const overrides of cases) {
      const result = registry.register(planted(overrides));
      expect(refusalCode(result)).toBe("codec-input-invalid");
      expect(refused(result).diagnostics[0]!.path).toMatch(/^(id|name|version|directions|needsShapes|repeats|pivot|graphical|create|rejects)\b/);
    }
    expect(registry.list()).toEqual([]);
  });
});

describe("codec-registry: closed descriptor shape", () => {
  it("publishes the exact field set of a descriptor", () => {
    expect([...DESCRIPTOR_FIELDS].sort()).toEqual([
      "contract",
      "create",
      "directions",
      "graphical",
      "id",
      "name",
      "needsShapes",
      "pivot",
      "rejects",
      "repeats",
      "version",
    ]);
    expect(DESCRIPTOR_FIELDS).toHaveLength(new Set(DESCRIPTOR_FIELDS).size);
  });

  it("refuses a field the shape does not name, and keeps nothing", () => {
    const registry = createCodecRegistry();
    for (const extra of ["fidelity", "supportsRanks", "vendor"]) {
      const result = registry.register({ ...planted(), [extra]: true } as never);
      expect(refusalCode(result)).toBe("codec-input-invalid");
      expect(refused(result).diagnostics[0]!.path).toBe(extra);
      expect(refused(result).diagnostics[0]!.message).toBe(`unknown field: ${extra}`);
    }
    const nested = registry.register({ ...planted(), meta: { frozen: true } } as never);
    expect(refusalCode(nested)).toBe("codec-input-invalid");
    expect(registry.list()).toEqual([]);
  });

  it("refuses a value that is not a descriptor, without throwing", () => {
    const registry = createCodecRegistry();
    for (const value of [null, undefined, "planted", [], 42]) {
      const run = (): unknown => registry.register(value as never);
      expect(run, String(value)).not.toThrow();
      expect(refusalCode(run())).toBe("codec-input-invalid");
      expect(refused(run()).diagnostics[0]!.path).toBe("");
    }
    expect(registry.list()).toEqual([]);
  });
});

describe("codec-registry: frozen, sorted, isolated", () => {
  it("freezes every nested value it retains", () => {
    const registry = createCodecRegistry();
    const descriptor = planted({ rejects: [400, 404] });
    expect(registry.register(descriptor)).toMatchObject({ status: "ok" });
    const stored = registry.list()[0]!;
    expect(Object.isFrozen(stored.rejects)).toBe(true);
    expect(() => {
      (stored.rejects as number[]).push(500);
    }).toThrow(TypeError);
    expect(() => {
      (stored.directions as string[]).push("import");
    }).toThrow(TypeError);
    expect(stored.rejects).toEqual([400, 404]);
    expect(stored.directions).toEqual(["export", "import"]);
  });

  it("lists descriptors by Unicode code point, stable call after call", () => {
    const registry = createCodecRegistry();
    registry.register(planted({ id: "\u{1F600}-emoji" }));
    registry.register(planted({ id: "\uFFFD-replacement" }));
    registry.register(planted({ id: "aaa-first" }));
    expect(registry.list().map((entry) => entry.id)).toEqual([
      "aaa-first",
      "\uFFFD-replacement",
      "\u{1F600}-emoji",
    ]);
    expect(JSON.stringify(registry.list())).toBe(JSON.stringify(registry.list()));
  });

  it("freezes the descriptor, its directions and the published list", () => {
    const registry = createCodecRegistry();
    const descriptor = planted();
    expect(registry.register(descriptor)).toMatchObject({ status: "ok" });
    const stored = registry.list()[0]!;
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored.directions)).toBe(true);
    expect(Object.isFrozen(registry.list())).toBe(true);
    expect(() => {
      (stored as unknown as { pivot: string }).pivot = "partial";
    }).toThrow(TypeError);
  });

  it("isolates registries from one another", () => {
    const first = createCodecRegistry();
    const second = createCodecRegistry();
    first.register(planted({ id: "only-first" }));
    expect(first.list().map((entry) => entry.id)).toEqual(["only-first"]);
    expect(second.list()).toEqual([]);
    expect(refusalCode(second.resolve("only-first"))).toBe("codec-unknown");
  });

  it("resolves to a value-equal, frozen descriptor", () => {
    const registry = createCodecRegistry();
    const descriptor = planted({ rejects: [400, 404] });
    registry.register(descriptor);
    const resolved = registry.resolve("planted-file");
    expect(resolved).toMatchObject({ status: "ok" });
    if (resolved.status !== "ok") throw new Error("unreachable");
    expect(resolved.descriptor).toEqual(descriptor);
    expect(Object.isFrozen(resolved.descriptor)).toBe(true);
  });
});
