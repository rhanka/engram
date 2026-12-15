import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import schemaJson from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };
import { PIVOT_FORMAT, PIVOT_SCHEMA, validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { clonePivot, makeValidPivot } from "./fixtures.js";

const ajv = new Ajv2020({ strict: true, allErrors: true });
const schemaValidate = ajv.compile(schemaJson);

interface ParityCase {
  readonly name: string;
  readonly value: unknown;
  readonly valid: boolean;
}

function parityCorpus(): ParityCase[] {
  const valid = makeValidPivot();
  const withoutGeo = clonePivot((d) => { delete d.geometry; });
  return [
    { name: "valid full pivot", value: valid, valid: true },
    { name: "valid pivot without geometry", value: withoutGeo, valid: true },
    { name: "null root", value: null, valid: false },
    { name: "array root", value: [], valid: false },
    { name: "v1 format rejected", value: clonePivot((d) => { d.format = "engram.diagram-pivot/1"; }), valid: false },
    { name: "missing source", value: clonePivot((d) => { delete d.source; }), valid: false },
    { name: "blank entry", value: clonePivot((d) => { (d.source as Record<string, unknown>).entry = "  "; }), valid: false },
    { name: "bad document digest", value: clonePivot((d) => { (d.digests as Record<string, unknown>).document = "ABC"; }), valid: false },
    { name: "bad projection digest", value: clonePivot((d) => { ((d.digests as Record<string, unknown>).projection as Record<string, unknown>)["view-main"] = "zz"; }), valid: false },
    { name: "one-ended relation", value: clonePivot((d) => { ((d.relations as Record<string, unknown>[])[0]!.ends as unknown[]).pop(); }), valid: false },
    { name: "three-ended relation", value: clonePivot((d) => { ((d.relations as Record<string, unknown>[])[0]!.ends as unknown[]).push({ role: "extra", entity: "ent-2" }); }), valid: false },
    { name: "three-ended view edge", value: clonePivot((d) => { (((d.views as Record<string, unknown>[])[0]!.edges as Record<string, unknown>[])[0]!.ends as unknown[]).push({ role: "extra", occurrence: "occ-2" }); }), valid: false },
    { name: "invalid geometry origin", value: clonePivot((d) => { (d.geometry as Record<string, unknown>[])[0]!.origin = "native-view"; }), valid: false },
    { name: "negative box width", value: clonePivot((d) => { (((d.geometry as Record<string, unknown>[])[0]!.boxes as Record<string, Record<string, unknown>>)["occ-1"]!).width = -1; }), valid: false },
    { name: "unknown root field", value: clonePivot((d) => { d.extra = 1; }), valid: false },
    { name: "unknown source field", value: clonePivot((d) => { (d.source as Record<string, unknown>).extra = 1; }), valid: false },
    { name: "unknown reference field", value: clonePivot((d) => { ((d.source as Record<string, unknown>).references as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown profile field", value: clonePivot((d) => { (d.profiles as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown element field", value: clonePivot((d) => { (d.elements as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown part field", value: clonePivot((d) => { ((d.elements as Record<string, unknown>[])[0]!.parts as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown relation field", value: clonePivot((d) => { (d.relations as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown relation end field", value: clonePivot((d) => { ((d.relations as Record<string, unknown>[])[0]!.ends as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown view field", value: clonePivot((d) => { (d.views as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown view node field", value: clonePivot((d) => { ((d.views as Record<string, unknown>[])[0]!.nodes as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown view edge field", value: clonePivot((d) => { ((d.views as Record<string, unknown>[])[0]!.edges as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown view edge end field", value: clonePivot((d) => { (((d.views as Record<string, unknown>[])[0]!.edges as Record<string, unknown>[])[0]!.ends as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown digests field", value: clonePivot((d) => { (d.digests as Record<string, unknown>).layout = "0".repeat(64); }), valid: false },
    { name: "unknown geometry field", value: clonePivot((d) => { (d.geometry as Record<string, unknown>[])[0]!.extra = 1; }), valid: false },
    { name: "unknown box field", value: clonePivot((d) => { (((d.geometry as Record<string, unknown>[])[0]!.boxes as Record<string, Record<string, unknown>>)["occ-1"]!).extra = 1; }), valid: false },
    { name: "unknown route point field", value: clonePivot((d) => { (((d.geometry as Record<string, unknown>[])[0]!.routes as Record<string, Record<string, unknown>[]>)["occ-e1"]!)[0]!.extra = 1; }), valid: false },
  ];
}

describe("pivot contract and schema parity (P1)", () => {
  it("uses full restricted semver 0.1.0 for schema $id and 0.2.0 for the writer format", () => {
    expect(PIVOT_FORMAT).toBe("engram.diagram-pivot/0.2.0");
    expect(schemaJson.$id).toBe("engram.diagram-pivot/0.1.0");
    expect(PIVOT_SCHEMA.$id).toBe("engram.diagram-pivot/0.1.0");
    expect(PIVOT_FORMAT).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+\.\d+$/);
  });

  it("matches JSON Schema and runtime validator on every corpus case", () => {
    for (const item of parityCorpus()) {
      const ajvOk = schemaValidate(item.value);
      const runtime = validatePivotDocument(item.value);
      expect(ajvOk, `schema verdict for ${item.name}`).toBe(item.valid);
      expect(runtime.status === "ok", `runtime verdict for ${item.name}`).toBe(item.valid);
      expect(ajvOk, `parity for ${item.name}`).toBe(runtime.status === "ok");
    }
  });

  it("reports deterministic refusal diagnostics across repeated runs", () => {
    const bad = clonePivot((d) => {
      d.extra = 1;
      (d.source as Record<string, unknown>).entry = "";
    });
    const first = validatePivotDocument(bad);
    const second = validatePivotDocument(bad);
    expect(first.status).toBe("refused");
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
