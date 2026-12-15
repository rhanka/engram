// Lot SC3: parent-edge validation of the status/confidence resolver (§SC3 parents.ts) — duplicate, multi-parent
// and cycle are refused before any child→parent index exists; malformed input never throws.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { buildParentIndex, type ParentEdge } from "../src/status-confidence/parents.js";

const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
const chain = fixture("F-chain.json");
const edges: readonly ParentEdge[] = chain.edges as readonly ParentEdge[];
const target = chain.target as string;

describe("buildParentIndex", () => {
  it("builds-the-child-parent-map", () => {
    const built = buildParentIndex(edges);
    if (!built.ok) throw new Error(codes(built).join(","));
    expect([...built.value.entries()]).toEqual([
      [target, "view/VIEW-1"],
      ["view/VIEW-1", "diagram/DIA-1"],
      ["diagram/DIA-1", "document/DOC-1"],
    ]);
    expect(buildParentIndex([])).toEqual({ ok: true, value: new Map() });
  });

  it("refuses-duplicate-edge", () => {
    const twice = [...edges, { child: "view/VIEW-1", parent: "diagram/DIA-1" }];
    expect(codes(buildParentIndex(twice))).toEqual(["SC_RES_DUPLICATE_EDGE"]);
  });

  it("refuses-multi-parent", () => {
    const fork = [...edges, { child: "view/VIEW-1", parent: "document/DOC-1" }];
    expect(codes(buildParentIndex(fork))).toEqual(["SC_RES_MULTI_PARENT"]);
  });

  it("refuses-cycle", () => {
    const loop = [
      { child: "view/VIEW-1", parent: "diagram/DIA-1" },
      { child: "diagram/DIA-1", parent: "document/DOC-1" },
      { child: "document/DOC-1", parent: "view/VIEW-1" },
    ];
    expect(codes(buildParentIndex(loop))).toEqual(["SC_RES_CYCLE"]);
    expect(codes(buildParentIndex([{ child: "entity/ENT-1", parent: "entity/ENT-1" }]))).toEqual(["SC_RES_CYCLE"]);
  });

  it.each([
    ["SC_RES_DUPLICATE_EDGE", "r1-child", "r1-parent"],
    ["SC_RES_MULTI_PARENT", "r1-child", "r1-other"],
    ["SC_RES_CYCLE", "r1-parent", "r1-child"],
  ])("r1_validates-before-indexing (%s)", (code, child, parent) => {
    const invalid = [{ child: "r1-child", parent: "r1-parent" }, { child, parent }];
    const set = vi.spyOn(Map.prototype, "set");
    const result = buildParentIndex(invalid);
    const indexed = set.mock.calls.some(([key, value]) => key === "r1-child" && value === "r1-parent");
    set.mockRestore();
    expect(codes(result)).toEqual([code]);
    expect(indexed).toBe(false);
  });

  it("parents-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const malformed: readonly unknown[] = [
      null, undefined, 42, "x", cyclic, [null], [42], [{}], [{ child: "view/VIEW-1" }], [{ child: 1, parent: "view/VIEW-1" }],
    ];
    for (const input of malformed) {
      let outcome: Result<unknown> | undefined;
      expect(() => {
        outcome = buildParentIndex(input as readonly ParentEdge[]);
      }).not.toThrow();
      expect(codes(outcome!)).toEqual(["SC_RES_MALFORMED"]);
    }
  });
});
