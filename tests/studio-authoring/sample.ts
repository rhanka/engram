import { expect } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/index.js";
import type { CandidateState, PlanContext } from "../../src/studio-authoring/mirror.js";

export const ext = "engram.ontology-authoring@1";
export const a = "entity:a", b = "entity:b", r = "relation:r";
export const add = { op: "addEntity" as const, id: a, type: "Person", attributes: { name: "Ada", description: "A" } };
export const connect = { op: "connect" as const, id: r, type: "Reports", source: a, target: b,
  sourceRole: "staff", targetRole: "lead", attributes: { note: "direct" } };
export const set = { op: "setAttribute" as const, id: a, field: "description", value: "new" };
export const origin = { sourceKey: "draft", evidence: ["e1"], partition: "p", trust: "local", status: "active" };
export const fact = { type: "Person", fields: { description: "A" }, provenance: { name: ["e1"], description: ["e1"] },
  ...origin, sourceKey: "one" };
export const node = { type: "node", attributes: { name: { kind: "text", value: "Ada" } } };
export const rule = { native: "link", source: "Person", target: "Person", sourceRole: "staff",
  targetRole: "lead", fields: { note: "string" }, maxOutgoing: 1, acyclic: true } as const;
export const end = { source: a, target: b, sourceRole: "staff", targetRole: "lead" };
export const edge = { type: "Reports", fields: {}, provenance: {}, ...origin, ...end };
export const link = { type: "link", attributes: {}, source: a, target: b };

export function context(): PlanContext {
  const staged: CandidateState = {
    views: {}, semantic: { [a]: node, [b]: node, [r]: link },
    companion: { version: 1, facts: { [a]: structuredClone(fact), [b]: { ...fact, sourceKey: "two" }, [r]: edge },
      types: { Person: { native: "node", fields: { description: "string", age: "number" } },
        Team: { native: "container", fields: {} }, Reports: rule },
      bindings: [], decisions: [] },
    complete: true, exportable: true, crowded: []
  };
  return { opIndex: 2, extensions: [ext], profile: "generic@2", staged, origin, evidence: ["e1"],
    // Development double for the injected closed profile. Never ship it in the pack.
    native(type, field, value) {
      if (field === "name" || (field === "description" && type === "container"))
        return typeof value === "string" && value.length > 0 && value.length <= 200 ? { kind: "text", value } : null;
      if (field === "pinned" && type === "node") return typeof value === "boolean" ? { kind: "boolean", value } : null;
      return undefined;
    },
    allowed: (f) => f.trust === "local" && f.status === "active",
    current: (item) => item.revision === "v1",
  };
}
export function fresh(id = a) {
  const c = context();
  delete c.staged.semantic[id];
  delete c.staged.companion.facts[id];
  return c;
}
export function refused(result: any, code: string, path: string, refs: string[] = [a]) {
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ code: "invalid_input", kind: "refused" });
  expect(result.diagnostics).toEqual([{ code, path, refs, opIndex: 2, severity: "error",
    message: expect.any(String), recovery: expect.stringMatching(/\S/) }]);
}
