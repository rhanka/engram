// EM-M2b4 RED->GREEN (SPEC section 7 deterministic audit; v6 4.3-3): four-stratum
// deterministic audit sample with per-stratum inclusion probabilities pi_i and
// Horvitz-Thompson weights 1/pi_i, HT-weighted judge-vs-deterministic agreement and
// weighted Cohen's kappa with design-adjusted intervals. Diagnostic only: no gate.
import { describe, expect, it } from "vitest";
import {
  AUDIT_SAMPLE_CAP, AUDIT_STRATA, auditAgreement, auditKappa, auditMetrics, auditSamplePlan,
  type AuditCellKey, type AuditFrame, type AuditSeed, type AuditStratumId, type AuditUnit,
} from "../src/eval/audit.js";

const SEED: AuditSeed = { cardDigest: "a".repeat(64), datasetManifestDigest: "b".repeat(64), runDigest: "c".repeat(64) };
const CELL_KEYS = ["agreement", "agreementInterval", "frameSum", "judgeType", "kappa", "kappaInterval", "n", "stratumId"];

// The design in scope: every stratum named, absent frames pinned to 0 (an empty frame).
const frames = (values: Partial<Record<AuditStratumId, number>>): AuditFrame[] =>
  AUDIT_STRATA.map((stratumId) => ({ stratumId, frameN: values[stratumId] ?? 0 }));

// Expand a homogeneous judge/deterministic cell into units whose duplicate groups
// cycle over `groups` documents, so the cluster bootstrap has a stable block size.
const many = (
  stratumId: AuditStratumId, judgeAccept: 0 | 1, deterministic: 0 | 1, count: number, start: number, groups: number,
): AuditUnit[] => Array.from({ length: count }, (_, i) => ({
  stratumId, groupId: `doc${(start + i) % groups}`, judgeType: "J-CITE" as const, judgeAccept, deterministic,
}));

const collide = (units: readonly AuditUnit[]): AuditUnit[] => units.map((u) => ({ ...u, groupId: "doc0" }));
const one = many("exact", 1, 1, 1, 0, 1)[0] as AuditUnit;
// A field a TypeScript caller cannot write: the closedness rules are runtime rules, so the
// tests hand the module what a JSON parser or an upstream seam would.
const withField = <T>(value: T, field: string, replacement: unknown): T => ({ ...value, [field]: replacement }) as T;

describe("eval deterministic audit (EM-M2b4, SPEC section 7)", () => {
  it("four_stratum_weighted_agreement_matches_hand_literal", () => {
    const design = frames({ exact: 100, tol_only: 40, recalled: 10, cross_entity: 25 });
    // n_h = min(20, N_h); pi_i = n_h / N_h; w_i = N_h / n_h, one weight per stratum.
    expect(AUDIT_SAMPLE_CAP).toBe(20);
    expect(auditSamplePlan(design).map((r) => [r.stratumId, r.frameN, r.n, r.pi, r.weight])).toEqual([
      ["exact", 100, 20, 0.2, 5], ["tol_only", 40, 20, 0.5, 2], ["recalled", 10, 10, 1, 1], ["cross_entity", 25, 20, 0.8, 1.25],
    ]);
    expect(auditSamplePlan(frames({})).map((r) => [r.n, r.pi, r.weight])).toEqual([[0, null, null], [0, null, null], [0, null, null], [0, null, null]]);
    // Hand: 18*5 + 15*2 + 10*1 + 5*1.25 = 136.25 over the frame sum 100+40+10+25 = 175.
    const units = [
      ...many("exact", 1, 1, 18, 0, 7), ...many("exact", 1, 0, 2, 18, 7),
      ...many("tol_only", 1, 1, 15, 20, 7), ...many("tol_only", 0, 1, 5, 35, 7),
      ...many("recalled", 1, 1, 10, 40, 7),
      // 10 of the 20 sampled cross-entity units are unobserved (judge failure): the frame keeps them.
      ...many("cross_entity", 1, 1, 5, 50, 7), ...many("cross_entity", 1, 0, 5, 55, 7),
    ];
    const overall = auditAgreement(units, design, SEED);
    expect(overall.n).toBe(60);
    expect(overall.estimate).toBeCloseTo(136.25 / 175, 12);
    // Not the observed-weight ratio: that would read 136.25/162.5 and hide the unobserved units.
    expect(overall.estimate).not.toBeCloseTo(136.25 / 162.5, 6);
    // Per stratum the design in scope is the stratum frame alone: 90/100 and 30/40, not the pooled sum.
    const exact = auditAgreement(units.filter((u) => u.stratumId === "exact"), frames({ exact: 100 }), SEED);
    expect(exact.estimate).toBeCloseTo(90 / 100, 12);
    expect(auditAgreement(units.filter((u) => u.stratumId === "tol_only"), frames({ tol_only: 40 }), SEED).estimate).toBeCloseTo(30 / 40, 12);
    // Design-adjusted interval: a seeded whole-duplicate-group bootstrap over the 7 groups which
    // divides every replicate by the same sum_h N_h as the estimate (M3: one estimand, so the
    // stand-alone interval cannot sit beside a point estimate it excludes). The drawn-weight
    // denominator this replaced read [0.78333, 0.88336] on the incomplete strike, estimate 0.77857.
    expect(overall.interval).toMatchObject({ estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled", valid: true });
    expect(overall.interval.low).toBeLessThanOrEqual(overall.interval.high as number);
    expect(overall.interval.low).not.toBeNull();
    expect(overall.interval.low).toBeLessThanOrEqual(overall.estimate as number);
    expect(overall.interval.high).toBeGreaterThanOrEqual(overall.estimate as number);
    const complete = auditAgreement(units, frames({ exact: 100, tol_only: 40, recalled: 10, cross_entity: 10 }), SEED);
    expect(complete.estimate).toBeCloseTo(135 / 160, 12);
    expect(complete.interval.low).toBeLessThanOrEqual(complete.estimate as number);
    expect(complete.interval.high).toBeGreaterThanOrEqual(complete.estimate as number);
    expect(exact.interval.low).toBeLessThanOrEqual(0.9);
    expect(exact.interval.high).toBeGreaterThanOrEqual(0.9);
    // Same seed and same content give the same interval, whatever the unit order.
    expect(auditAgreement(units, design, SEED).interval).toEqual(overall.interval);
    expect(auditAgreement([...units].reverse(), design, SEED).interval).toEqual(overall.interval);
    // One duplicate group cannot be resampled: L21's Korn-Graubard fallback takes over.
    expect(auditAgreement(collide(units.filter((u) => u.stratumId === "exact")), frames({ exact: 100 }), SEED).interval)
      .toMatchObject({ method: "clopper_pearson_95_one_sided", clustering: "group_resampled", valid: true });
    expect(auditAgreement([], design, SEED)).toMatchObject({ estimate: null, n: 0, interval: { method: "none", valid: false, low: null, high: null } });
    // Refusals: the four strata are the design, exactly once, with integer frames.
    expect(() => auditSamplePlan(design.slice(0, 3))).toThrow(RangeError);
    expect(() => auditSamplePlan([...design, { stratumId: "exact", frameN: 1 }])).toThrow(RangeError);
    expect(() => auditSamplePlan([{ stratumId: "unknown" as AuditStratumId, frameN: 1 }, ...design.slice(1)])).toThrow(RangeError);
    expect(() => auditSamplePlan([{ stratumId: "exact", frameN: -1 }, ...design.slice(1)])).toThrow(RangeError);
    expect(() => auditSamplePlan([{ stratumId: "exact", frameN: 2.5 }, ...design.slice(1)])).toThrow(RangeError);
    // A unit whose stratum frame is empty cannot be weighted.
    expect(() => auditAgreement(many("recalled", 1, 1, 1, 0, 1), frames({ exact: 10 }), SEED)).toThrow(RangeError);
    expect(() => auditAgreement([{ ...many("exact", 1, 1, 1, 0, 1)[0] as AuditUnit, groupId: "  " }], design, SEED)).toThrow(RangeError);
  });

  it("weighted_kappa_matches_hand_literal", () => {
    const design = frames({ exact: 10, tol_only: 40 });
    // 7 duplicate groups: enough replicate support for the seeded percentiles to move with
    // the digest (at 6 groups both digests land on the same order statistics).
    const units = [
      ...many("exact", 1, 1, 5, 0, 7), ...many("exact", 0, 0, 4, 5, 7), ...many("exact", 1, 0, 1, 9, 7),
      ...many("tol_only", 1, 1, 1, 10, 7), ...many("tol_only", 0, 0, 1, 11, 7), ...many("tol_only", 0, 1, 18, 12, 7),
    ];
    // Hand, weights 1 and 2: sum W = 50; agree 13; judge-accept 8; deterministic 43.
    // p_o = 0.26, p_a = 0.16, p_b = 0.86, p_e = 0.2552, kappa = 12/1862 = 6/931.
    const kappa = auditKappa(units, design, SEED);
    expect(kappa.n).toBe(30);
    expect(kappa.estimate).toBeCloseTo(6 / 931, 12);
    // Unweighted counts would read 11/30 over 30 units: kappa 0.0404040..., not 6/931.
    expect(kappa.estimate).not.toBeCloseTo(0.04040404040404041, 6);
    // Per stratum: exact p_o 0.9 / p_e 0.5 -> 0.8; tol_only p_o 0.1 / p_e 0.095 -> 1/181.
    expect(auditKappa(units.filter((u) => u.stratumId === "exact"), frames({ exact: 10 }), SEED).estimate).toBeCloseTo(0.8, 12);
    expect(auditKappa(units.filter((u) => u.stratumId === "tol_only"), frames({ tol_only: 40 }), SEED).estimate).toBeCloseTo(1 / 181, 12);
    // Design-adjusted interval: seeded cluster bootstrap over duplicate groups.
    expect(kappa.interval.valid).toBe(true);
    expect(kappa.interval.method).toBe("design_bootstrap_95");
    expect(kappa.interval.clustering).toBe("group_resampled");
    expect(kappa.interval.low).toBeLessThanOrEqual(kappa.estimate as number);
    expect(kappa.interval.high).toBeGreaterThanOrEqual(kappa.estimate as number);
    expect(auditKappa(units, design, SEED).interval).toEqual(kappa.interval);
    // The stream is content-derived: another run digest must move the bounds, not just stay valid.
    expect(auditKappa(units, design, { ...SEED, runDigest: "d".repeat(64) }).interval).not.toEqual(kappa.interval);
    // One duplicate group cannot be resampled: no interval rather than a fabricated one.
    expect(auditKappa(collide(units), design, SEED).interval).toMatchObject({ method: "none", valid: false, low: null, high: null });
    // Chance agreement 1 (every label identical): kappa is null, never clamped to 0 or 1.
    const unanimous = auditKappa(many("exact", 1, 1, 10, 0, 6), frames({ exact: 10 }), SEED);
    expect(unanimous.estimate).toBeNull();
    expect(unanimous.interval.method).toBe("none");
    expect(auditKappa([], design, SEED).estimate).toBeNull();
  });

  it("audit_metrics_never_enter_gates", () => {
    const design = frames({ exact: 10 });
    // Every audit verdict contradicts the authoritative deterministic label: agreement 0, kappa -1.
    const units = [...many("exact", 0, 1, 5, 0, 5), ...many("exact", 1, 0, 5, 5, 5)];
    const block = auditMetrics(units, design, SEED);
    expect(block.diagnosticOnly).toBe(true);
    expect(Object.keys(block).sort()).toEqual(["cells", "diagnosticOnly", "strata"]);
    const overall = block.cells.find((c) => c.judgeType === "J-CITE" && c.stratumId === "overall");
    if (!overall) throw new Error("missing overall J-CITE cell");
    expect(overall.n).toBe(10);
    expect(overall.frameSum).toBe(10);
    expect(overall.agreement).toBe(0);
    expect(overall.kappa).toBe(-1);
    expect(overall.kappaInterval.valid).toBe(true);
    expect(overall.kappaInterval.low).toBeGreaterThanOrEqual(-1);
    expect(overall.kappaInterval.high).toBeLessThanOrEqual(1);
    // The block is estimates only: no gate verdict, no gate vocabulary, no status field.
    expect(JSON.stringify(block)).not.toMatch(/"(pass|fail|indeterminate|unknown)"/);
    for (const cell of block.cells) {
      expect(Object.keys(cell).sort()).toEqual(CELL_KEYS);
      expect(cell).not.toHaveProperty("gateStatus");
      expect(cell).not.toHaveProperty("status");
    }
    // Per-cell scope: a stratum cell carries its own frame (10 / 40), never the pooled 50.
    const scoped = auditMetrics([...many("exact", 1, 1, 5, 0, 5), ...many("tol_only", 1, 1, 5, 5, 5)], frames({ exact: 10, tol_only: 40 }), SEED);
    const frameOf = (id: AuditCellKey): number | undefined => scoped.cells.find((c) => c.stratumId === id)?.frameSum;
    expect([frameOf("overall"), frameOf("exact"), frameOf("tol_only"), frameOf("cross_entity")]).toEqual([50, 10, 40, 0]);
    expect(scoped.cells.find((c) => c.stratumId === "exact")?.agreement).toBe(0.5);
    // Overall plus every stratum, per judge type: an unobserved stratum reads null, never "indeterminate".
    expect(block.cells.map((c) => `${c.judgeType}:${c.stratumId}`)).toEqual([
      "J-CITE:overall", "J-CITE:exact", "J-CITE:tol_only", "J-CITE:recalled", "J-CITE:cross_entity",
    ]);
    const empty = block.cells.find((c) => c.stratumId === "cross_entity");
    expect(empty?.agreement).toBeNull();
    expect(empty?.kappa).toBeNull();
    expect(empty?.agreementInterval).toMatchObject({ method: "none", valid: false });
    expect(empty?.kappaInterval).toMatchObject({ method: "none", valid: false });
    // A second judge type carries its own cells; audit verdicts never pool into one gate input.
    const pair = auditMetrics([...units, ...many("exact", 1, 1, 10, 0, 5).map((u) => ({ ...u, judgeType: "J-EQUIV" as const }))], design, SEED);
    expect(pair.cells.map((c) => `${c.judgeType}:${c.stratumId}`)).toEqual([
      "J-CITE:overall", "J-CITE:exact", "J-CITE:tol_only", "J-CITE:recalled", "J-CITE:cross_entity",
      "J-EQUIV:overall", "J-EQUIV:exact", "J-EQUIV:tol_only", "J-EQUIV:recalled", "J-EQUIV:cross_entity",
    ]);
    const equiv = pair.cells.find((c) => c.judgeType === "J-EQUIV" && c.stratumId === "overall");
    expect(equiv?.agreement).toBe(1);
    expect(equiv?.kappa).toBeNull();
    expect(pair.diagnosticOnly).toBe(true);
    // m2: cells are keyed by the judge types observed in `units` — a type with no observed unit has
    // no support to publish, so it gets no cell rather than a null one.
    expect(auditMetrics([], design, SEED).cells).toEqual([]);
  });

  it("audit_inputs_are_closed_capacity_bounded_and_frozen", () => {
    const design = frames({ exact: 100, tol_only: 40 });
    const nothing = auditAgreement([], design, SEED);
    // Closedness: a plain object with exactly the declared keys, or a refusal.
    expect(() => auditSamplePlan([withField(design[0] as AuditFrame, "tag", 1), ...design.slice(1)])).toThrow(RangeError);
    expect(() => auditSamplePlan([Object.assign(Object.create(null), design[0]), ...design.slice(1)])).toThrow(RangeError);
    expect(() => auditAgreement([withField(one, "tag", 1)], design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement([withField(one, "judgeType", "BOGUS")], design, SEED)).toThrow(RangeError);
    expect(() => auditMetrics([withField(one, "judgeType", "BOGUS")], design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement([withField(one, "judgeAccept", 2)], design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement([withField(one, "deterministic", true)], design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement([null as unknown as AuditUnit], design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement(null as unknown as readonly AuditUnit[], design, SEED)).toThrow(RangeError);
    expect(() => auditMetrics(null as unknown as readonly AuditUnit[], design, SEED)).toThrow(RangeError);
    // The seed is read before the empty-sample shortcut: a malformed digest never rides along.
    expect(() => auditAgreement([], design, withField(SEED, "tag", "x"))).toThrow(RangeError);
    expect(() => auditAgreement([], design, withField(SEED, "runDigest", "not-hex"))).toThrow(RangeError);
    expect(() => auditKappa([], design, withField(SEED, "cardDigest", "a".repeat(63)))).toThrow(RangeError);
    // The design draws n_h units per stratum: one more and sum_h w_i would exceed N_h.
    expect(() => auditAgreement(many("exact", 1, 1, 21, 0, 7), design, SEED)).toThrow(RangeError);
    expect(() => auditKappa(many("exact", 1, 1, 11, 0, 7), frames({ exact: 10 }), SEED)).toThrow(RangeError);
    // One weighted estimate, one judge type: pooling two types would spend the stratum twice.
    const mixed = [...many("exact", 1, 1, 2, 0, 3), withField(one, "judgeType", "J-EQUIV")];
    expect(() => auditAgreement(mixed, design, SEED)).toThrow(RangeError);
    expect(() => auditKappa(mixed, design, SEED)).toThrow(RangeError);
    // Nothing handed out is mutable: the shared no-interval fallback cannot be corrupted inside.
    expect([AUDIT_STRATA, auditSamplePlan(design), auditSamplePlan(design)[0], nothing, nothing.interval].map(Object.isFrozen))
      .toEqual([true, true, true, true, true]);
    expect(() => { (nothing.interval as { valid: boolean }).valid = true; }).toThrow(TypeError);
    expect(auditKappa([], design, SEED).interval.valid).toBe(false);
    const block = auditMetrics([one], design, SEED);
    expect([block, block.strata, block.cells, block.cells[0]].map(Object.isFrozen)).toEqual([true, true, true, true]);
  });
});
