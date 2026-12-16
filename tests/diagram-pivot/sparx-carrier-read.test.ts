import { expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { SPARX_CARRIER_NAME } from "../../src/diagram-pivot/sparx-carrier.js";
import type { SparxCarrierEnvelope, SparxSealInput } from "../../src/diagram-pivot/sparx-carrier.js";
import { sealSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-seal.js";
import {
  frameSparxCarrier, readSparxCarrier, recognisesSparxCarrier, verifySparxCarrier,
} from "../../src/diagram-pivot/sparx-carrier-read.js";

const hash = (seed: string): string => seed.repeat(64);

function sealed(): SparxCarrierEnvelope {
  const input: SparxSealInput = {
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
  const outcome = sealSparxCarrier(input);
  if (outcome.status !== "ok") throw new Error("the fixture did not seal");
  return outcome.envelope;
}

function envelopeOf(format: string, carrier: unknown, rows: unknown, notCovered: unknown): unknown {
  return { format, carrier, rows, notCovered, envelopeDigest: digestOfPreimage({ carrier, rows, notCovered }) };
}

/** Re-mints every digest the seal fixes, then applies `patch`; then `last`, unsealed. B1's threat model. */
function redigested(envelope: SparxCarrierEnvelope, patch: Record<string, unknown> = {}, last: Record<string, unknown> = {}): unknown {
  const body: Record<string, unknown> = { ...envelope.carrier, ...patch };
  delete body.carrierDigest;
  body.semanticDigest = sha256Hex(body.semantic as string);
  body.viewDigest = digestOfPreimage([JSON.parse(body.view as string), body.ranks]);
  body.documentDigest = sha256Hex(canonicalBytes([body.semanticDigest, body.viewDigest]));
  body.projectionDigest = digestOfPreimage([body.viewId, body.viewDigest]);
  const sealedBody = { ...body, ...last };
  const carrier = { ...sealedBody, carrierDigest: digestOfPreimage(sealedBody) };
  return envelopeOf(envelope.format, carrier, envelope.rows, envelope.notCovered);
}

function rewrapped(envelope: SparxCarrierEnvelope, rows: unknown, notCovered: unknown): unknown {
  return envelopeOf(envelope.format, envelope.carrier, rows, notCovered);
}

function failedPaths(envelope: unknown): readonly string[] {
  const verdict = verifySparxCarrier(envelope);
  return verdict.status === "unverified" ? verdict.diagnostics.map((diagnostic) => diagnostic.path ?? "") : [];
}

it("reads a fully re-digested envelope as ok, so a failure below names the facet and not the fixture", () => {
  expect(verifySparxCarrier(redigested(sealed())).status).toBe("ok");
});

it("unverifies a re-digested carrier whose codec or frame is not the sparx one", () => {
  const envelope = sealed();
  expect(failedPaths(redigested(envelope, { codec: "drawio" }))).toContain("carrier.codec");
  expect(failedPaths(redigested(envelope, { frame: "drawio-page" }))).toContain("carrier.frame");
});

it("unverifies a re-digested carrier that carries ranks or placements", () => {
  const envelope = sealed();
  const ranks = [{ recordRef: "el-1", live: [], highWater: 0 }];
  expect(failedPaths(redigested(envelope, { ranks }))).toContain("carrier.ranks");
  const placements = { [envelope.rows[0]!.engram_id]: { box: [0, 0, 10, 10] } };
  const geometryDigest = digestOfPreimage(placements);
  const paths = failedPaths(redigested(envelope, { placements }, { geometryDigest }));
  expect(paths).toContain("carrier.placements");
  expect(paths).toContain("carrier.geometryDigest");
});

it("unverifies a re-digested carrier whose document or projection digest is foreign", () => {
  const envelope = sealed();
  expect(failedPaths(redigested(envelope, {}, { documentDigest: hash("d") }))).toContain("carrier.documentDigest");
  expect(failedPaths(redigested(envelope, {}, { projectionDigest: hash("e") }))).toContain("carrier.projectionDigest");
});

it("unverifies a re-digested carrier whose viewId is not the one recomputed from its records", () => {
  const envelope = sealed();
  const foreign = "sparx-model/00000000000000000000000000000000";
  expect(failedPaths(redigested(envelope, { viewId: foreign }))).toContain("carrier.viewId");
});

it("unverifies a re-digested envelope whose semantic entries are not sorted by id", () => {
  const envelope = sealed();
  const semantic = JSON.parse(envelope.carrier.semantic) as { entities: unknown[]; relations: unknown[] };
  const permuted = canonicalBytes({ entities: [...semantic.entities].reverse(), relations: semantic.relations });
  expect(failedPaths(redigested(envelope, { semantic: permuted }))).toContain("carrier.semantic");
});

it("unverifies a re-digested envelope whose rows are not sorted by engram_id", () => {
  const envelope = sealed();
  expect(failedPaths(rewrapped(envelope, [...envelope.rows].reverse(), envelope.notCovered))).toContain("rows");
});

it("unverifies a re-digested envelope whose notCovered is not the sealed sequence", () => {
  const envelope = sealed();
  const reversed = [...envelope.notCovered].reverse();
  expect(failedPaths(rewrapped(envelope, envelope.rows, reversed))).toContain("notCovered");
});

it("unverifies a re-digested carrier whose tuples or view occurrences are not in D2 order", () => {
  const envelope = sealed();
  const tuples = [...envelope.carrier.tuples].reverse();
  expect(verifySparxCarrier(redigested(envelope, { tuples })).status).toBe("unverified");
  const view = JSON.parse(envelope.carrier.view) as { nodes: string[] };
  const permuted = canonicalBytes({ ...view, nodes: [...view.nodes].reverse() });
  expect(verifySparxCarrier(redigested(envelope, { view: permuted })).status).toBe("unverified");
});

it("refuses a re-digested payload through readSparxCarrier too, not only verifySparxCarrier", () => {
  const envelope = sealed();
  const tampered = redigested(envelope, { codec: "drawio" }) as SparxCarrierEnvelope;
  expect(readSparxCarrier(frameSparxCarrier(tampered)).status).toBe("unverified");
});

it("reads a carrier text framed with a byte-order mark and CRLF endings, as D4 rule 2 leaves it", () => {
  const framed = frameSparxCarrier(sealed());
  const crlf = framed.replaceAll("\n", "\r\n");
  expect(readSparxCarrier(`\uFEFF${framed}`).status).toBe("ok");
  expect(readSparxCarrier(crlf).status).toBe("ok");
  expect(readSparxCarrier(`\uFEFF${crlf}`).status).toBe("ok");
  expect(recognisesSparxCarrier(SPARX_CARRIER_NAME, `\uFEFF${crlf}`)).toBe(true);
});
