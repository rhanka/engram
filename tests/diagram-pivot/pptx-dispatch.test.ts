import assert from "node:assert/strict";
import { expect, it, vi } from "vitest";
import * as port from "../../src/diagram-pivot/codecs.js";
import { repack } from "./pptx-gate-edits.js";
import { baselines } from "./pptx-gate-fixtures.js";
import { edit } from "./pptx-read-fixtures.js";
import { deck, mixed, pin, prose, unknownDeck } from "./pptx-request-decks.js";
import { section } from "./pptx-theme-fixture.js";

vi.mock("../../src/diagram-pivot/pptx/provider.js", () => import("./pptx-port-fixture.js"));
const A = section("A", "grouping"), B = section("B", "goal");
const request = { ...mixed, diagrams: { B, A } };
const alpha = "k1ptghim4klmqbrjd35esomf2rfm";
function exported(input: port.CodecRequest) {
  const result = port.exportFiles(input);
  assert(result.status === "ok", JSON.stringify(result.status === "refused" && result));
  return result;
}
function refusal(input: port.CodecRequest, code: string, path: string, extra = {}) {
  expect(port.exportFiles(input)).toStrictEqual({
    status: "refused", diagnostics: [{ kind: "refused", code, path, message: expect.any(String), ...extra }],
  });
}

it("registers the frozen candidate explicitly and exposes only approved triples", () => {
  expect(port.listCodecs()).toEqual([]);
  const descriptor = {
    id: "pptx", name: "PowerPoint", version: "0.1.0", contract: "engram.codec-port/0.1",
    directions: ["import", "export"], needsShapes: true, pivot: "full", graphical: "unverified", repeats: false,
  };
  expect(port.PPTX_ID).toBe("pptx");
  expect(port.PPTX_DESCRIPTOR).toStrictEqual(descriptor);
  expect(port.PPTX_ONTOLOGY).toEqual(["R06", "R11", "R27"]);
  expect(port.PPTX_THEME_PINS).toStrictEqual([pin, {
    ...pin, contentDigest: "16d5a4d0814a34037d0f6e2c0e15b470781ed3f676194b6942ce314ee3eb5e06",
  }]);
  for (const value of [port.PPTX_DESCRIPTOR, port.PPTX_DESCRIPTOR.directions, port.PPTX_ONTOLOGY,
    port.PPTX_THEME_PINS, ...port.PPTX_THEME_PINS]) expect(Object.isFrozen(value)).toBe(true);
  const local = port.createCodecRegistry();
  expect(local.register(port.PPTX_DESCRIPTOR)).toEqual({ status: "ok", descriptor });
  expect(local.list()).toEqual([descriptor]);
  expect(port.listCodecs()).toEqual([]);
});

it("uses the detached request for one deck and forwards strict loss and bad prior refusals", () => {
  const first = exported(new Proxy(request, { get() { throw Error("live read"); } }));
  expect(first.files).toStrictEqual([{
    name: "deck.pptx", bytes: expect.any(Uint8Array),
    mediaType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  }]);
  expect(first.report).toMatchObject({ formalPivot: "full", fit: "estimated" });
  expect(first.report.dispositions).toContainEqual({
    sectionId: "B", key: alpha, state: "verified", approximations: ["icon-dropped"],
  });
  refusal({ ...request, strict: true }, "codec-strict", "expected", { key: alpha });
  refusal({ ...request, state: { ...first.state, digest: "0".repeat(64) } }, "codec-state-invalid", "state.digest");
  expect(exported({ ...prose, strict: true }).report.dispositions).toEqual([]);
});

it("reserves retired IDs and reuses live ones even after replacement on the same slide", () => {
  const first = exported(request);
  const changed = { ...request, diagrams: { B, A: section("C", "grouping") } };
  const next = exported({ ...changed, state: first.state });
  const again = exported({ ...changed, state: next.state });
  const rows = (state: port.CodecState) => (JSON.parse(state.payload).bindings as port.LedgerEntry[])
    .map(r => [r.foreignId, r.viewId, r.recordRef, r.retired]);
  const live = [["61682650:4", "view-B", "r", false], ["61682650:5", "view-B", "Beta", false],
    ["61682650:6", "view-B", "Alpha", false]];
  const old = [["78335485:3", "view-A", "Beta"], ["78335485:5", "view-A", "r"], ["78335485:6", "view-A", "Alpha"]];
  expect(rows(first.state)).toEqual([...live, ...old.map(row => [...row, false])]);
  for (const { state } of [next, again]) expect(rows(state)).toEqual([...live, ...old.map(row => [...row, true]),
    ["78335485:7", "view-C", "r", false], ["78335485:8", "view-C", "Beta", false], ["78335485:9", "view-C", "Alpha", false]]);
  refusal({ ...request, state: again.state }, "codec-plan-invalid", "bindings");
});

it("qualifies the source candidate through the public request with a rename and three faults", () => {
  const changes = [{ sectionId: "B", key: alpha, ref: "Alpha", kind: "renamed", field: "name", before: "Alpha", after: "New" }] as const;
  const result = port.qualifyCodec({ descriptor: port.PPTX_DESCRIPTOR, codec: port, ontology: port.PPTX_ONTOLOGY }, {
    rows: ["R06", "R11", "R27"], request, baselines, tamper: (bytes, fault) => repack(bytes, () => {}, fault),
    script: { changes, bytes: bytes => edit(bytes, x => x.replace(">Alpha<", ">New<"), "ppt/slides/slide3.xml") },
  });
  expect(result).toMatchObject({ status: "ok", codec: { pivot: "full", directions: ["import", "export"], diagnostics: [],
    cases: [{ case: "G1", status: "passed", changes: [] }, { case: "G2", status: "passed", changes }, { case: "G3", status: "passed" }],
  } });
});

it("rejects accessors without invoking them, closes reader exceptions and handles exact IDs only", () => {
  const get = vi.fn(() => "pptx");
  refusal(Object.defineProperty({ ...request }, "codec", { get }), "codec-input-invalid", "");
  expect(get).not.toHaveBeenCalled();
  refusal({ ...deck, diagrams: { A: { ...A, shapes: null } } }, "codec-input-invalid", "");
  refusal({ ...request, locale: undefined }, "codec-input-missing", "locale");
  refusal(unknownDeck, "codec-contract-unsupported", "themePin.id");
  refusal({ codec: "PPTX", diagrams: { A } }, "codec-unknown", "codec");
});
