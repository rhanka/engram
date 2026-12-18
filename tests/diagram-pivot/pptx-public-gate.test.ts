import { afterAll, beforeAll, expect, it } from "vitest";
import type { SectionRecord } from "../../src/diagram-pivot/pptx/contracts.js";
import { archiveOf } from "./pptx-gate-fixtures.js";
import { consume, pack, typeCheck } from "./pptx-pack.mjs";
import { changes, edits, unbound, faults } from "./pptx-public-edits.js";
import { request, baselines, ledger, scratch, cleanUp } from "./pptx-packed-mixed.js";

import slide from "./slide-16x9.v1.json";
import { deck } from "./pptx-request-decks.js";
import { acceptsJson } from "./port-schema-evaluator.js";

const dir = scratch();
beforeAll(() => pack(dir, true), 120_000);
afterAll(() => cleanUp(dir));

it("type-checks only the packed public declarations under strict NodeNext", () => typeCheck(dir), 60_000);

it("pptx-packed-mixed qualifies full import and export on the public candidate", () => {
  const { bytes, state, report, reads } = consume(dir, { request });
  const original = Uint8Array.from(Buffer.from(bytes, "base64"));
  const list = { format: "engram.diagram-change-list/0.2.0", codec: "pptx", baselines, changes: [] };
  const clean = { status: "clean", diagnostics: [], changeList: list };
  expect(reads).toStrictEqual([clean, clean]);
  const graph = archiveOf(original);
  const part = graph.parts.get("customXml/item1.xml")!.root!;
  const { body } = JSON.parse(part.children.join(""));
  expect(body.records.map((r: SectionRecord) => [r.sectionId, r.slideId, r.original, r.carrier.ranks, r.carrier.ledger]))
    .toStrictEqual(["A", "B"].map((id, i) => [id, i ? 61682650 : 78335485, baselines[i],
      [{ recordRef: "entity:Other", highWater: -1, live: [] }], ledger.filter(row => row.viewId === "view-" + id)]));
  expect(state).toMatchObject({ codec: "pptx", version: "0.1.0", digest: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(JSON.parse(state.payload).bindings).toStrictEqual([...ledger.slice(3), ...ledger.slice(0, 3)]);
  expect(report).toStrictEqual({
    formalPivot: "full", fit: "estimated", dispositions: ledger.map(({ viewId, key, recordRef }) => ({
      sectionId: viewId.slice(-1), key, state: "verified",
      approximations: viewId === "view-B" && recordRef === "entity:Alpha" ? ["icon-dropped"] : [],
    })),
  });

  const encoded = (data: Uint8Array) => Buffer.from(data).toString("base64");
  const tampered = Object.fromEntries(Object.entries(faults).map(([name, fault]) => {
    const data = fault.plant(original);
    expect(archiveOf(data).slides).toHaveLength(7);
    return [name, encoded(data)];
  }));
  const result = consume(dir, {
    request, bytes, baselines, changes, edited: encoded(edits(original)), extra: encoded(unbound(original)), tampered,
  });
  expect(result.edited).toStrictEqual({ status: "changed", diagnostics: [], changeList: { ...list, changes } });
  expect(result.extra).toStrictEqual({ status: "changed", diagnostics: [], changeList: { ...list, changes: [{
    sectionId: "B", key: "local:61682650:94", kind: "unsupported", reason: "the object names no record ref",
  }] } });
  for (const [name, { code, path }] of Object.entries(faults)) {
    expect(result.tampered[name]).toStrictEqual({ status: "unverified", changeList: null,
      diagnostics: [{ kind: "unverified", code, path, message: expect.any(String) }] });
  }
  expect(result.qualification).toStrictEqual({
    status: "ok", codec: {
      id: "pptx", contract: "engram.codec-port/0.1", ontology: ["R06", "R11", "R27"],
      directions: ["import", "export"], pivot: "full", diagnostics: [], cases: [
        { case: "G1", status: "passed", diagnostics: [], changes: [] },
        { case: "G2", status: "passed", diagnostics: [], changes },
        { case: "G3", status: "passed", diagnostics: [] },
      ],
    },
  });
}, 30_000);

it("replays Canvas's published envelope through the packed entry in both locales", () => {
  for (const [locale, caption] of [["fr", "Acteur métier"], ["en", "BusinessActor"]] as const) {
    const data = { ...deck, diagrams: { A: slide.input }, themePin: request.themePin, locale };
    expect(acceptsJson(data)).toBe(true);
    const { bytes, reads } = consume(dir, { request: data, single: true });
    const graph = archiveOf(Uint8Array.from(Buffer.from(bytes, "base64")));
    expect(graph.slides).toHaveLength(1);
    const xml = graph.parts.get(graph.slides[0]!.name)!.bytes;
    expect(new TextDecoder().decode(xml)).toContain(">" + caption + "</a:t>");
    for (const read of reads) expect(read).toMatchObject({
      status: "clean", diagnostics: [], changeList: { changes: [], baselines: [{
        sectionId: "A", viewId: "view:layout",
        documentDigest: "2cf21ff634aad7880fea063169d0477d6f2fa6e575c08487bb9098d7c7c85ff7",
        projectionDigest: "f88d6d42b63affdc7361a19801aee8b17865ca1cbec7b35d3d3bbc54baf542bc",
      }] },
    });
  }
}, 30_000);
