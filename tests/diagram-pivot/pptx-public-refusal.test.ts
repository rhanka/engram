import { afterEach, expect, it, vi } from "vitest";
import * as planner from "../../src/diagram-pivot/pptx/plan-composition.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { aptos, encode, port, registry } from "./pptx-port-fixture.js";
import { block, deck, page, pin, second, unknownDeck } from "./pptx-request-decks.js";
import { invalid, missing, section, unsupported } from "./pptx-theme-fixture.js";

afterEach(() => { vi.restoreAllMocks(); });
const A = section(), B = section("application", "application-component");
const request = { ...deck, diagrams: { A }, themePin: aptos };
const frameCode = "codec-frame-unsupported";
type Result = ReturnType<ReturnType<typeof port>>;
function rejected(result: Result, path: string, code = invalid, extra = {}) {
  expect(result.status).toBe("refused");
  expect(result).toStrictEqual({
    status: "refused", diagnostics: [{ kind: "refused", code, path, message: expect.any(String), ...extra }],
  });
}

it("checks approval, including the digest, before planning and projecting", () => {
  const plan = vi.spyOn(planner, "plan"), project = vi.fn(toPivot), write = vi.fn(encode);
  const send = port({ project, encode: write });
  rejected(send({ codec: "extension", diagrams: { A } }), "codec", "codec-unknown");
  rejected(send(unknownDeck), "themePin.id", unsupported);
  rejected(port({ registry: [], encode: write, project })(request), "themePin.id", unsupported);
  rejected(send({ ...request, themePin: { ...aptos, contentDigest: "0".repeat(64) } }), "themePin.contentDigest", unsupported);
  const body = { ...registry[1].body, faces: { "--st-font-display": "Aptos", "--st-font-sans": "Aptos Display" } };
  rejected(port({ registry: [{ pin: aptos, body }], project, encode: write })(request), "theme.body");
  expect([plan.mock.calls.length, project.mock.calls.length, write.mock.calls.length]).toEqual([0, 0, 0]);
});

it.each([false, true])("stops before encode on either section's evidence, reverse=%s", reverse => {
  const write = vi.fn(encode), send = port({ encode: write });
  const pages = reverse ? [second, page] : [page, second];
  for (const [id, input] of [["A", A], ["B", B]] as const) {
    for (const evidence of [
      { themePin: pin },
      { claims: [{ path: "shapes.face", kind: "value", group: "fonts", role: "majorFont", value: "Aptos" }] },
      { claims: [{ path: "shapes.fill", kind: "value", group: "layers", role: "business", value: "FFFFFF" }] },
    ]) {
      const diagrams = reverse ? { B, A } : { A, B };
      diagrams[id] = { ...input, shapes: { ...input.shapes, ...evidence } };
      const path = evidence.claims?.[0]!.path ?? "shapes.themePin";
      rejected(send({ ...request, diagrams, composition: { pages } }), "diagrams." + id + "." + path);
    }
  }
  expect(write).toHaveBeenCalledTimes(0);
});

it("preserves projection, rank and reader diagnostics, prefixing once in code-point order", () => {
  const write = vi.fn(encode), send = port({ encode: write });
  const change = (patch: object) => send({ ...request, diagrams: { A: { ...A, ...patch } } });
  rejected(change({ envelope: null }), "diagrams.A");
  rejected(change({ ranks: [{ recordRef: "Alpha", live: [], highWater: 0 }] }),
    "diagrams.A.ranks[Alpha]", "codec-occurrence-unresolved");
  rejected(change({ shapes: { ...A.shapes, frame: "wide" } }), "diagrams.A.frame", frameCode);
  const pages = ["🚀", "\uE000"].map(sectionId => ({ ...page, id: sectionId, blocks: [{ ...block, sectionId }] }));
  const read = port({ encode: write, readVariantShapes: () => ({ status: "refused", diagnostics: [
    { kind: "refused", code: unsupported, message: "pin", path: "shapes.pin", key: "k" },
  ] }) });
  rejected(read({ ...request, diagrams: { "🚀": B, "\uE000": A }, composition: { pages } }),
    "diagrams.\uE000.shapes.pin", unsupported, { key: "k" });
  expect(write).toHaveBeenCalledTimes(0);
});

it("rejects narrative frame collisions before plan, and reports missing own metrics and uncut overflow", () => {
  const plan = vi.spyOn(planner, "plan"), write = vi.fn(encode), project = vi.fn(toPivot);
  const send = port({ project, encode: write });
  const framed = (frame: string) => send({ ...request, diagrams: { A: { ...A, frame } },
    composition: { pages: [{ ...page, blocks: [{ ...block, frame }] }] } });
  for (const kind of ["heading", "paragraph", "list", "table", "references"]) {
    rejected(framed(kind), "diagrams.A.frame", frameCode);
  }
  const collision = { ...second, blocks: [{ ...block, sectionId: "B", frame: "list" }] };
  rejected(send({ ...request, diagrams: { A, B: { ...B, frame: "list" } }, composition: { pages: [page, collision] } }),
    "diagrams.B.frame", frameCode);
  expect(plan).toHaveBeenCalledTimes(0);
  for (const frame of ["wide", "constructor"]) rejected(framed(frame), "metricsByRoleAndFrame.diagram." + frame, missing);
  const long = { sectionId: "intro", kind: "paragraph", runs: [{ kind: "plain", text: "X".repeat(111) }] };
  rejected(send({ ...request, composition: { pages: [{ ...page, blocks: [long, block] }] } }), "intro", "codec-content-unfit");
  expect([write.mock.calls.length, project.mock.calls.length]).toEqual([0, 0]);
  const split = { ...long, splitPoints: [55] };
  const legal = send({ ...request, composition: { pages: [{ ...page, blocks: [split, block] }] } });
  expect(legal.status).toBe("ok");
  expect(write.mock.calls[0]![0]).toMatchObject([
    { slideKey: '["one",0]', fragments: [{ kind: "paragraph", range: [0, 55] }] },
    { slideKey: '["one",1]', fragments: [{ kind: "paragraph", range: [55, 111] }, { kind: "diagram", sectionId: "A" }] },
  ]);
});

it("distinguishes wire mismatches from invalid planned slots", () => {
  const write = vi.fn(encode), send = port({ encode: write });
  rejected(send({ ...request, diagrams: {} }), "diagrams.A", missing);
  rejected(send({ ...request, diagrams: { A, B } }), "diagrams.B");
  rejected(send({ ...request, diagrams: { A: { ...A, frame: "other" } } }), "diagrams.A.frame", frameCode);
  rejected(send({ ...request, composition: { pages: [page, page] } }), "composition.pages[1].blocks[0].sectionId");
  expect(write).toHaveBeenCalledTimes(0);
  const plan = planner.plan;
  for (const [patch, path] of [[{ sectionId: "C" }, "A"], [{ frame: "wide" }, "bindings"]] as const) {
    vi.spyOn(planner, "plan").mockImplementationOnce((composition, metrics) => {
      const slides = plan(composition, metrics);
      if ("status" in slides) throw Error("fixture must plan");
      return slides.map(s => ({ ...s, fragments: s.fragments.map(f => ({ ...f, ...patch })) }));
    });
    rejected(send(request), path, "codec-plan-invalid");
  }
  expect(write).toHaveBeenCalledTimes(2);
});
