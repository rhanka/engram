import type { RankRule, RanksRule } from "../../src/diagram-pivot/codecs.js";
import { type MutableDiagram, type MutableRequest, validRequest, diagramOf, validState } from "./port-helpers.js";

export interface Fixture {
  readonly name: string;
  readonly value: unknown;
  readonly path?: string;
  readonly missing?: true;
  readonly verdict: "ok" | "refused";
  /** A rule the schema cannot state: it accepts, the validator applies it. */
  readonly rankRule?: RankRule;
  readonly ranksRule?: RanksRule;
}

export function requestFixtures(): Fixture[] {
  const withField = (request: MutableRequest, field: string): MutableRequest =>
    ({ ...request, [field]: true }) as MutableRequest;
  const withDiagram = (patch: (diagram: MutableDiagram) => void): MutableRequest => {
    const request = validRequest();
    patch(diagramOf(request));
    return request;
  };
  const withRanks = (ranks: unknown): MutableRequest => withDiagram((diagram) => { diagram.ranks = ranks; });
  const withState = (state: unknown): MutableRequest => ({ ...validRequest(), state });
  const rank = (recordRef: string, live: unknown, highWater: unknown): unknown =>
    ({ recordRef, live, highWater });

  return [
    { name: "the valid request", value: validRequest(), verdict: "ok" },
    { name: "a valid prior state", value: withState(validState()), verdict: "ok" },
    { name: "explicit strict", value: { ...validRequest(), strict: true }, verdict: "ok" },
    { name: "a retired rank", value: withRanks([rank("ent-1", [0, 2], 2)]), verdict: "ok" },
    { name: "a second section", value: { ...validRequest(), diagrams: { ...(validRequest().diagrams as Record<string, MutableDiagram>), "section-b": { envelope: {}, frame: "f", ranks: [] } } }, verdict: "ok" },

    { name: "null", value: null, verdict: "refused", path: "" },
    { name: "an array", value: [], verdict: "refused", path: "" },
    { name: "no diagrams", value: { codec: "carrier-json" }, verdict: "refused", path: "diagrams", missing: true },
    { name: "empty diagrams", value: { codec: "carrier-json", diagrams: {} }, verdict: "refused", path: "diagrams", missing: true },
    { name: "a blank codec", value: { ...validRequest(), codec: "   " }, verdict: "refused", path: "codec" },
    { name: "an empty codec", value: { ...validRequest(), codec: "" }, verdict: "refused", path: "codec" },
    { name: "a numeric codec", value: { ...validRequest(), codec: 42 }, verdict: "refused", path: "codec" },
    { name: "a non-boolean strict", value: { ...validRequest(), strict: "yes" }, verdict: "refused", path: "strict" },
    { name: "strict set to undefined", value: { ...validRequest(), strict: undefined }, verdict: "refused", path: "strict" },
    { name: "an unknown request field", value: withField(validRequest(), "strictness"), verdict: "refused", path: "strictness" },
    { name: "a non-record diagrams", value: { ...validRequest(), diagrams: [] }, verdict: "refused", path: "diagrams" },
    { name: "a non-record diagram", value: { ...validRequest(), diagrams: { "section-a": "x" } }, verdict: "refused", path: "diagrams.section-a" },
    { name: "a diagram without envelope", value: withDiagram((d) => { delete d.envelope; }), verdict: "refused", path: "diagrams.section-a.envelope", missing: true },
    { name: "an envelope set to undefined", value: withDiagram((d) => { d.envelope = undefined; }), verdict: "refused", path: "diagrams.section-a.envelope", missing: true },
    { name: "a diagram without frame", value: withDiagram((d) => { delete d.frame; }), verdict: "refused", path: "diagrams.section-a.frame", missing: true },
    { name: "a diagram without ranks", value: withDiagram((d) => { delete d.ranks; }), verdict: "refused", path: "diagrams.section-a.ranks", missing: true },
    { name: "an empty frame", value: withDiagram((d) => { d.frame = ""; }), verdict: "refused", path: "diagrams.section-a.frame" },
    { name: "a numeric frame", value: withDiagram((d) => { (d as Record<string, unknown>).frame = 42; }), verdict: "refused", path: "diagrams.section-a.frame" },
    { name: "an unknown diagram field", value: withDiagram((d) => { (d as Record<string, unknown>).composition = {}; }), verdict: "refused", path: "diagrams.section-a.composition" },
    { name: "a non-array ranks", value: withRanks(42), verdict: "refused", path: "diagrams.section-a.ranks" },
    { name: "a non-record rank", value: withRanks(["ent-1"]), verdict: "refused", path: "diagrams.section-a.ranks[0]" },
    { name: "an unknown rank field", value: withRanks([{ recordRef: "ent-1", live: [0, 2], highWater: 2, retired: true }]), verdict: "refused", path: "diagrams.section-a.ranks[0].retired" },
    { name: "an empty recordRef", value: withRanks([rank("", [0, 2], 2)]), verdict: "refused", path: "diagrams.section-a.ranks[0].recordRef" },
    { name: "a numeric recordRef", value: withRanks([rank(42 as never, [0, 2], 2)]), verdict: "refused", path: "diagrams.section-a.ranks[0].recordRef" },
    { name: "a rank without live", value: withRanks([{ recordRef: "ent-1", highWater: 2 }]), verdict: "refused", path: "diagrams.section-a.ranks[0].live" },
    { name: "a rank without highWater", value: withRanks([{ recordRef: "ent-1", live: [0, 2] }]), verdict: "refused", path: "diagrams.section-a.ranks[0].highWater" },
    { name: "a non-array live", value: withRanks([rank("ent-1", 0, 2)]), verdict: "refused", path: "diagrams.section-a.ranks[0].live" },
    { name: "a negative live rank", value: withRanks([rank("ent-1", [-1, 0], 0)]), verdict: "refused", path: "diagrams.section-a.ranks[0].live" },
    { name: "a repeated live rank", value: withRanks([rank("ent-1", [0, 0], 0)]), verdict: "refused", path: "diagrams.section-a.ranks[0].live" },
    { name: "a fractional live rank", value: withRanks([rank("ent-1", [0, 1.5], 2)]), verdict: "refused", path: "diagrams.section-a.ranks[0].live" },
    { name: "a highWater below -1", value: withRanks([rank("ent-1", [], -2)]), verdict: "refused", path: "diagrams.section-a.ranks[0].highWater" },
    { name: "a fractional highWater", value: withRanks([rank("ent-1", [], 0.5)]), verdict: "refused", path: "diagrams.section-a.ranks[0].highWater" },
    { name: "a non-record state", value: withState([]), verdict: "refused", path: "state" },
    { name: "a prior state set to undefined", value: withState(undefined), verdict: "refused", path: "state" },
    { name: "a state without its digest", value: withState({ codec: "c", version: "1", payload: "{}" }), verdict: "refused", path: "state.digest", missing: true },
    { name: "a state with an unknown field", value: withState({ ...validState(), run: "r" }), verdict: "refused", path: "state.run" },
    { name: "a malformed state digest", value: withState({ ...validState(), digest: "zz" }), verdict: "refused", path: "state.digest" },
    { name: "a numeric state payload", value: withState({ ...validState(), payload: 42 }), verdict: "refused", path: "state.payload" },
    { name: "an empty state version", value: withState({ ...validState(), version: "" }), verdict: "refused", path: "state.version" },

    { name: "descending live ranks", value: withRanks([rank("ent-1", [1, 0], 1)]), verdict: "refused", path: "diagrams.section-a.ranks[0].live", rankRule: "ascending" },
    { name: "a highWater under a live rank", value: withRanks([rank("ent-1", [0, 1], 0)]), verdict: "refused", path: "diagrams.section-a.ranks[0].highWater", rankRule: "high-water-covers" },
    { name: "the default rank entry", value: withRanks([rank("ent-1", [0], 0)]), verdict: "refused", path: "diagrams.section-a.ranks[0].live", rankRule: "default-omitted" },
    { name: "ranks out of recordRef order", value: withRanks([rank("ent-2", [0, 1], 1), rank("ent-1", [0, 1], 1)]), verdict: "refused", path: "diagrams.section-a.ranks[1].recordRef", ranksRule: "ordered-by-record-ref" },
  ];
}
