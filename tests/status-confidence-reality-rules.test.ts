import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { ScDiagCode } from "../src/status-confidence/diagnostics.js";
import { evaluateReality, type Evidence, type RealityVerdict } from "../src/status-confidence/reality-rules.js";
import type { AxisValue, RealityBasisCode, RealityCode } from "../src/status-confidence/vocabulary.js";

const f = JSON.parse(readFileSync(new URL("./fixtures/status-confidence/F-evidence.json", import.meta.url), "utf8")) as {
  [K in "observed" | "production" | "designInDesign" | "designProposed" | "roadmap" | "inForceExisting" |
    "inForcePlanned" | "withdrawal" | "cancellation" | "designExisting" | "roadmapExisting" | "target" |
    "proposal" | "plannedDeployment" | "certification" | "fileExistence" | "otherSubject" | "otherPeriod"]: Evidence;
};
const reality = (value: RealityCode, basis: RealityBasisCode): AxisValue => ({ axis: "reality", value, basis });
const existing = reality("existing", "observed");
const planned = reality("planned", "roadmap");
const proposed = reality("proposed", "design");
const inDesign = reality("in_design", "design");
const unknown = reality("unknown", "unknown");
const insufficient = [f.certification, f.fileExistence, f.target];
const incompatible = "SC_REALITY_INCOMPATIBLE"; const contrary = "SC_REALITY_CONTRARY";
const conflict = "SC_REALITY_CONFLICT";
const candidate = (value: AxisValue) => ({ value, subjectKey: f.observed.subjectKey, period: f.observed.period });

function verdict(value: AxisValue, evidence: readonly Evidence[]): RealityVerdict {
  const result = evaluateReality(candidate(value), evidence);
  if (!result.ok) throw new Error(result.diagnostics.map(({ code }) => code).join(", "));
  return result.value;
}

function expectVerdict(
  result: RealityVerdict, value: AxisValue, considered: number, ignored = 0,
  refused = false, arbitration = false, notices: readonly ScDiagCode[] = [],
): void {
  expect({ ...result, notices: result.notices.map(({ code }) => code) })
    .toEqual({ value, considered, ignored, refused, arbitration, notices });
}

it.each([
  ["accepts-observed", existing, f.observed],
  ["design-supports-in-design-ok", inDesign, f.designInDesign],
  ["design-supports-proposed-ok", proposed, f.designProposed],
  ["in-force-supports-existing-ok", reality("existing", "in_force"), f.inForceExisting],
  ["in-force-supports-planned-ok", reality("planned", "in_force"), f.inForcePlanned],
  ["withdrawal-supports-retired-ok", reality("retired", "withdrawal"), f.withdrawal],
  ["cancellation-supports-abandoned-ok", reality("abandoned", "cancellation"), f.cancellation],
] as const)("%s", (_name, value, evidence) => {
  expectVerdict(verdict(value, [evidence]), value, 1);
});

it.each([
  ["refuses-target-only", planned, [f.target]],
  ["refuses-planned-deployment-only", planned, [f.plannedDeployment]],
  ["refuses-certification-only", existing, [f.certification]],
  ["refuses-mixed-insufficient", existing, insufficient],
  ["insufficient-only-for-planned-refused", planned, [f.target, f.plannedDeployment]],
  ["insufficient-only-for-proposed-refused", proposed, [f.proposal]],
  ["insufficient-only-for-in-design-refused", inDesign, [f.target]],
] as const)("%s", (_name, value, evidence) => {
  expectVerdict(verdict(value, evidence), unknown, evidence.length, 0, true, false, ["SC_REALITY_INSUFFICIENT_ONLY"]);
});

it("insufficient-only-unknown-candidate-not-refused", () => {
  expectVerdict(verdict(unknown, insufficient), unknown, insufficient.length);
});

it("conflict-unknown-plus-arbitration", () => {
  const evidence = [f.observed, f.roadmap];
  expectVerdict(verdict(existing, evidence), unknown, 2, 0, true, true, [conflict]);
  expectVerdict(verdict(unknown, evidence), unknown, 2, 0, false, true, [conflict]);
});

it("majority-resisted", () => {
  expectVerdict(verdict(existing, [f.observed, f.production, f.roadmap]), unknown, 3, 0, true, true, [conflict]);
  expectVerdict(verdict(existing, [...insufficient, f.observed]), existing, 4);
});

it("contrary-unknown-plus-arbitration", () => {
  expectVerdict(verdict(planned, [f.observed, f.production]), unknown, 2, 0, true, true, [contrary]);
});

it("contrary-does-not-adopt-evidence-value", () => {
  expect(verdict(planned, [f.observed, f.production]).value).toEqual(unknown);
  expectVerdict(verdict(unknown, [f.observed, f.production]), unknown, 2);
});

it("contrary-with-insufficient-mixed", () => {
  expectVerdict(verdict(planned, [f.observed, ...insufficient]), unknown, 4, 0, true, true, [contrary]);
});

it.each([
  ["design-cannot-support-existing", f.designExisting],
  ["roadmap-cannot-support-existing", f.roadmapExisting],
] as const)("%s", (_name, evidence) => {
  expectVerdict(verdict(existing, [evidence]), unknown, 0, 1, false, false, [incompatible]);
});

it("incompatible-does-not-create-contradiction", () => {
  expectVerdict(verdict(existing, [f.observed, f.designExisting]), existing, 1, 1, false, false, [incompatible]);
  expectVerdict(verdict(planned, [f.roadmap, f.designExisting]), planned, 1, 1, false, false, [incompatible]);
});

it("incompatible-counted-ignored-with-notice", () => {
  const evidence = [f.observed, f.designExisting, f.roadmapExisting, f.otherSubject];
  expectVerdict(verdict(existing, evidence), existing, 1, 3, false, false, [incompatible, incompatible]);
});

it.each([
  ["cross-subject-ignored", f.otherSubject],
  ["cross-period-ignored", f.otherPeriod],
] as const)("%s", (_name, evidence) => {
  const incompatibleOutOfScope = { ...evidence, kind: "design" as const };
  expectVerdict(verdict(existing, [f.observed, evidence, incompatibleOutOfScope]), existing, 1, 2);
});

it("ignores-timestamps", () => {
  const older = { ...f.observed, timestamp: "2000-01-01" };
  const newer = { ...f.roadmap, timestamp: "2001-01-01" };
  for (const evidence of [[older, newer], [newer, older]]) {
    expectVerdict(verdict(existing, evidence), unknown, 2, 0, true, true, [conflict]);
  }
});

it("no-evidence-unknown", () => {
  expectVerdict(verdict(existing, []), unknown, 0);
});

it("sc4-never-throws-malformed", () => {
  const cyclic: { value?: unknown } = {};
  cyclic.value = cyclic;
  const check = (c: unknown, e: unknown) => {
    const result = evaluateReality(c as Parameters<typeof evaluateReality>[0], e as readonly Evidence[]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics.map(({ code }) => code)).toEqual(["SC_REALITY_MALFORMED"]);
  };
  for (const input of [null, undefined, 42, "x", [], cyclic]) {
    check(input, []);
    check(candidate(existing), [input]);
    if (input !== undefined && !Array.isArray(input)) check(candidate(existing), input);
  }
  check(candidate(existing), undefined);
  check(candidate(existing), Array(1));
  check(candidate({ axis: "validation", value: "checked" }), []);
  check({ ...candidate(existing), value: { ...existing, value: "bogus" } }, []);
  check(candidate(reality("existing", "design")), []);
  check({ ...candidate(existing), period: 42 }, []);
  check(candidate(existing), [{ ...f.observed, subjectKey: 42 }]);
  check(candidate(existing), [{ ...f.otherSubject, kind: "bogus" }]);
  check(candidate(existing), [{ ...f.otherPeriod, supports: "bogus" }]);
});

const malformed = (c: unknown, e: unknown) => {
  const r = evaluateReality(c as Parameters<typeof evaluateReality>[0], e as readonly Evidence[]);
  expect(r.ok ? [] : r.diagnostics.map(({ code }) => code)).toEqual(["SC_REALITY_MALFORMED"]); };

it("r1_inherited-mandatory-fields-refused", () => {
  malformed(candidate(existing), [Object.create(f.observed)]); malformed(Object.create(candidate(existing)), [f.observed]);
  malformed({ ...candidate(existing), value: Object.create(existing) }, [f.observed]);
});

it("r1_sparse-prototype-array-refused", () => {
  const sparse = Array(1); Object.setPrototypeOf(sparse, { 0: f.observed });
  malformed(candidate(existing), sparse); malformed(candidate(existing), Array(1));
  const counted = [f.observed]; let calls = 0; Object.defineProperty(counted, "0", { get() { calls++; return f.observed; } });
  malformed(candidate(existing), counted); expect(calls).toBe(0);
});

it("r1_throwing-getter-yields-malformed", () => {
  let calls = 0; const boom = () => { calls++; throw new Error("boom"); };
  malformed(candidate(existing), [{ get kind(): string { return boom(); } }]);
  malformed({ get subjectKey(): string { return boom(); } }, [f.observed]); expect(calls).toBe(0);
});

it("r3_throwing-descriptor-trap-yields-malformed", () => {
  const trap = new Proxy(f.observed, { getOwnPropertyDescriptor() { throw new Error("boom"); } });
  malformed(candidate(existing), [trap]);
});
