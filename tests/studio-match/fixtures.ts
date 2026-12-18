import type { Candidate, Entity, Inventory, Link } from "../../src/studio-match/index.js";

export const policy = { scope: "inventory", partition: "P" };

export function entity(id: string, label?: string, type = "component", aliases?: string[]): Entity {
  return { id, label, type, aliases };
}
export function link(id: string, source_id: string, target_id: string, type = "uses"): Link {
  return { id, source_id, target_id, type };
}
export function side(source: string, entities: Entity[], links: Link[] = []): Inventory {
  return {
    source, domain: "assets", namespace: "keys", partition: "P", entities, links,
    classes: new Map([["component", "component"], ["module", "component"], ["service", "service"]]),
    predicates: new Map([["uses", "uses"], ["calls", "uses"], ["owns", "owns"]]),
  };
}

export function rows(pairs: Candidate[]) {
  return pairs.map(p => [p.left, p.right, ...p.reasons].join(" ")).sort();
}

export function parallel() {
  const a = side("A", [entity("B1", "Blue"), entity("S1", "Index", "service")],
    [link("R3", "B1", "S1"), link("R8", "B1", "S1")]);
  const b = side("B", [entity("B2", "Blue", "module"), entity("S2", "Index", "service")],
    [link("G7", "B2", "S2", "calls"), link("G9", "B2", "S2"),
      link("G1", "S2", "B2"), link("G2", "B2", "S2", "owns")]);
  return { a, b };
}
