import { expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { SPARX_CARRIER_NAME } from "../../src/diagram-pivot/sparx-carrier.js";
import type { SparxCarrierEnvelope, SparxSealInput } from "../../src/diagram-pivot/sparx-carrier.js";
import { sealSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-seal.js";
import {
  frameSparxCarrier, readSparxCarrier, recognisesSparxCarrier, verifySparxCarrier,
} from "../../src/diagram-pivot/sparx-carrier-read.js";

const hash = (seed: string): string => seed.repeat(64);
const HEADER = "engram-carrier/0.1 ";

function makeModel(): SparxSealInput {
  return {
    semanticSubgraph: {
      entities: [{ id: "el-1", name: "Alpha" }, { id: "el-2", name: "Beta" }],
      relations: [{ id: "cx-1", ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2" }] }],
    },
    rows: [
      { recordRef: "el-1", kind: "element", engram_hash: hash("a") },
      { recordRef: "cx-1", kind: "connector", engram_hash: hash("c") },
      { recordRef: "el-2", kind: "element", engram_hash: hash("b") },
    ],
  };
}

function seal(model: SparxSealInput = makeModel()): SparxCarrierEnvelope {
  const sealed = sealSparxCarrier(model);
  if (sealed.status !== "ok") throw new Error("the fixture did not seal");
  return sealed.envelope;
}

it("seals a two-element model and reads it back", () => {
  const envelope = seal();
  expect(envelope.format).toBe("engram.sparx-carrier/0.1");
  expect(envelope.carrier.viewId).toMatch(/^sparx-model\/[0-9a-f]{32}$/);
  expect(envelope.rows.map((row) => row.kind)).toEqual(["element", "element", "connector"]);
  expect(envelope.rows.every((row) => Object.keys(row).length === 3)).toBe(true);
  expect(envelope.rows.every((row) => row.engram_id.startsWith("k1"))).toBe(true);
  const read = readSparxCarrier(frameSparxCarrier(envelope));
  expect(read.status).toBe("ok");
  expect(read.status === "ok" ? read.envelope.rows : []).toEqual(envelope.rows);
  expect(verifySparxCarrier(envelope).status).toBe("ok");
});

it("seals one model to identical bytes twice, whatever the order of the input", () => {
  const model = makeModel();
  const once = frameSparxCarrier(seal(model));
  const reordered = seal({
    semanticSubgraph: { entities: [...model.semanticSubgraph.entities].reverse(), relations: model.semanticSubgraph.relations },
    rows: [...model.rows].reverse(),
  });
  expect(frameSparxCarrier(seal(model))).toBe(once);
  expect(frameSparxCarrier(reordered)).toBe(once);
  const [header, ...payload] = once.split("\n");
  expect(header).toMatch(/^engram-carrier\/0\.1 [0-9a-f]{64}$/);
  expect(payload.length).toBeGreaterThan(1);
  expect(payload.every((line) => line.length <= 76)).toBe(true);
});

it("unverifies one flipped payload byte, never reporting the carrier missing", () => {
  const [header, ...payload] = frameSparxCarrier(seal()).split("\n");
  const first = payload[0]!;
  payload[0] = `${first[0] === "A" ? "B" : "A"}${first.slice(1)}`;
  const read = readSparxCarrier([header, ...payload].join("\n"));
  expect(read.status).toBe("unverified");
});

it("unverifies an altered header digest", () => {
  const lines = frameSparxCarrier(seal()).split("\n");
  const digest = lines[0]!.slice(HEADER.length);
  lines[0] = `${HEADER}${digest[0] === "0" ? "1" : "0"}${digest.slice(1)}`;
  expect(readSparxCarrier(lines.join("\n")).status).toBe("unverified");
});

it("recognises the carrier by reserved name and header marker, never the name alone", () => {
  const framed = frameSparxCarrier(seal());
  expect(recognisesSparxCarrier(SPARX_CARRIER_NAME, framed)).toBe(true);
  expect(recognisesSparxCarrier("model notes", framed)).toBe(false);
  expect(recognisesSparxCarrier(SPARX_CARRIER_NAME, "human notes for the model")).toBe(false);
  expect(readSparxCarrier("human notes for the model")).toEqual({ status: "missing" });
});

it("refuses an element and a connector that share one id", () => {
  const shared: SparxSealInput = {
    semanticSubgraph: {
      entities: [{ id: "dup", name: "A" }],
      relations: [{ id: "dup", ends: [{ role: "source", entity: "dup" }, { role: "target", entity: "dup" }] }],
    },
    rows: [
      { recordRef: "dup", kind: "element", engram_hash: hash("a") },
      { recordRef: "dup", kind: "connector", engram_hash: hash("b") },
    ],
  };
  expect(sealSparxCarrier(shared)).toMatchObject({ status: "refused" });
});

it("refuses a seal whose rows leave a semantic record unclaimed or claim none", () => {
  const model = makeModel();
  expect(sealSparxCarrier({ ...model, rows: model.rows.slice(0, 2) })).toMatchObject({ status: "refused" });
  const surplus = [...model.rows, { recordRef: "el-9", kind: "element" as const, engram_hash: hash("d") }];
  expect(sealSparxCarrier({ ...model, rows: surplus })).toMatchObject({ status: "refused" });
  const swapped = model.rows.map((row) => ({ ...row, kind: "connector" as const }));
  expect(sealSparxCarrier({ ...model, rows: swapped })).toMatchObject({ status: "refused" });
});

it("unverifies a re-digested envelope whose rows no longer match one-to-one", () => {
  const envelope = seal();
  const reseal = (rows: SparxCarrierEnvelope["rows"]): unknown => ({
    ...envelope, rows,
    envelopeDigest: digestOfPreimage({ carrier: envelope.carrier, rows, notCovered: envelope.notCovered }),
  });
  expect(verifySparxCarrier(reseal(envelope.rows.slice(0, 2))).status).toBe("unverified");
  expect(verifySparxCarrier(reseal([...envelope.rows, envelope.rows[0]!])).status).toBe("unverified");
  expect(verifySparxCarrier(reseal(envelope.rows.map((row) => ({ ...row, kind: "element" as const })))).status)
    .toBe("unverified");
  expect(verifySparxCarrier({ ...envelope, notCovered: [] }).status).toBe("unverified");
});
