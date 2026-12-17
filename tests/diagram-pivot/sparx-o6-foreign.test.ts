import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { writeOefProjection } from "../../src/diagram-pivot/oef/oef-write.js";
import { createOefGateSubject, createOefSyntheticCorpus } from "../../src/diagram-pivot/oef/oef-gate.js";

const xml = readFileSync(new URL("./fixtures/oef/sparx-o6-foreign.oef", import.meta.url));
function ok<T extends { status: string }>(result: T): Extract<T, { status: "ok" }> {
  expect(result.status).toBe("ok");
  return result as Extract<T, { status: "ok" }>;
}
const { state } = ok(sealSparxState({ codec: "oef", version: "0.1.0", baselines: [], bindings: [] }));

it("sparx-o6-foreign admits the handwritten model and re-emits both occurrences with exact geometry", () => {
  ok(admitOef(xml));
  const source = ok(projectOef(xml, { state }));
  expect(source.fidelity).toBe("partial");
  expect(source.bindings).toEqual({ created: 10, reused: 0, derived: 0 });
  const written = ok(writeOefProjection(source));
  const after = ok(projectOef(written.bytes, { state: written.state }));
  expect(after.bindings).toEqual({ created: 0, reused: 10, derived: 0 });
  const emitted = new TextDecoder().decode(written.bytes);
  expect(emitted.match(/elementRef="id-00000000-0000-4000-8000-000000000002"/g)).toHaveLength(2);
  for (const { pivot, report, placements } of [source, after]) {
    expect(report).toMatchObject({ elements: 2, relationships: 1, views: 2, nodes: 3, connections: 1, boxes: 3, bendpoints: 2 });
    expect(pivot.elements.map(e => e.name).sort()).toEqual(["ALPHA", "BETA"]);
    expect(pivot.relations).toHaveLength(1);
    expect(pivot.views).toHaveLength(2);
    const alpha = pivot.elements.find(e => e.name === "ALPHA")!;
    const fields = pivot.metadata!.find(m => m.subject === "entity/" + alpha.entity)!.fields;
    expect(fields.taggedValues).toMatchObject([{ key: "GAMMA", value: "BETA", valueKind: "string", lang: "en" }]);
    const occurrences = pivot.views.map(v => v.nodes.filter(n => n.entity === alpha.entity));
    expect(occurrences.map(nodes => nodes.length)).toEqual([1, 1]);
    expect(new Set(occurrences.flat().map(n => n.occurrence)).size).toBe(2);
    const app = pivot.views.find(v => v.name === "ALPHA")!, business = pivot.views.find(v => v.name === "BETA")!;
    const node = (entity: string) => app.nodes.find(n => n.entity === entity)!.occurrence;
    const beta = pivot.elements.find(e => e.name === "BETA")!;
    expect(placements).toHaveLength(2);
    expect(placements.find(p => p.view === app.view)).toEqual({
      view: app.view, boxes: { [node(alpha.entity)]: [12, 24, 120, 56], [node(beta.entity)]: [312, 144, 144, 64] },
      routes: { [app.edges[0]!.occurrence]: [[216, 52], [216, 176]] },
    });
    expect(placements.find(p => p.view === business.view)).toEqual({
      view: business.view, boxes: { [business.nodes[0]!.occurrence]: [72, 96, 180, 88] }, routes: {},
    });
  }
});

it("sparx-o6-port runs the shared G1–G3 cases with the foreign bindings", () => {
  const { corpus } = ok(createOefSyntheticCorpus({ xml, state, boundForeignId: "id-00000000-0000-4000-8000-000000000002", rows: [] }));
  const subject = createOefGateSubject();
  const pivot = ok(projectOef(xml, { state })).fidelity;
  const gate = runGate({ ...subject, descriptor: { ...subject.descriptor, pivot }, ontology: [] }, corpus);
  expect(gate.status).toBe("ok");
  expect(gate.cases.map(c => [c.case, c.status])).toEqual([["G1", "passed"], ["G2", "passed"], ["G3", "passed"]]);
});
