// EM-M2b4 RED->GREEN (SPEC section 7 deterministic audit; v6 4.3-3): four-stratum
// deterministic audit sample with per-stratum inclusion probabilities pi_i and
// Horvitz-Thompson weights 1/pi_i, HT-weighted judge-vs-deterministic agreement and
// weighted Cohen's kappa with design-adjusted intervals. Diagnostic only: no gate.
import { describe, expect, it } from "vitest";
import {
  AUDIT_SAMPLE_CAP, AUDIT_STRATA, auditAgreement, auditKappa, auditMetrics, auditSamplePlan,
  type AuditCellKey, type AuditFrame, type AuditSeed, type AuditStratumId, type AuditUnit,
} from "../src/eval/audit.js";
import { agreementInterval } from "../src/eval/audit-bootstrap.js";

const SEED: AuditSeed = { cardDigest: "a".repeat(64), datasetManifestDigest: "b".repeat(64), runDigest: "c".repeat(64) };
const CELL_KEYS = ["agreement", "agreementInterval", "frameSum", "judgeType", "kappa", "kappaInterval", "n", "stratumId"];

// The design in scope: every stratum named, absent frames pinned to 0 (an empty frame).
const frames = (values: Partial<Record<AuditStratumId, number>>): AuditFrame[] =>
  AUDIT_STRATA.map((stratumId) => ({ stratumId, frameN: values[stratumId] ?? 0 }));

// Expand a homogeneous judge/deterministic cell into units whose duplicate groups
// cycle over `groups` documents, so the cluster bootstrap has a stable block size.
// Group ids are namespaced by stratum: a duplicate group is nested in one stratum (D-GRP).
const many = (
  stratumId: AuditStratumId, judgeAccept: 0 | 1, deterministic: 0 | 1, count: number, start: number, groups: number,
): AuditUnit[] => Array.from({ length: count }, (_, i) => ({
  stratumId, groupId: `${stratumId}:doc${(start + i) % groups}`, judgeType: "J-CITE" as const, judgeAccept, deterministic,
}));

// One duplicate group holding `count` units with the same verdict: the M3 fixtures need exact
// group sizes, which the round-robin helper above cannot express.
const inGroup = (stratumId: AuditStratumId, groupId: string, judgeAccept: 0 | 1, deterministic: 0 | 1,
  count: number): AuditUnit[] => Array.from({ length: count }, () => ({ stratumId, groupId, judgeType: "J-CITE" as const,
  judgeAccept, deterministic }));

const collide = (units: readonly AuditUnit[]): AuditUnit[] => units.map((u) => ({ ...u, groupId: `${u.stratumId}:doc0` }));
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
    // Hand: agreement mass 18*5 + 15*2 + 10*1 + 5*1.25 = 136.25, observed weight mass 162.5.
    const units = [
      ...many("exact", 1, 1, 18, 0, 7), ...many("exact", 1, 0, 2, 18, 7),
      ...many("tol_only", 1, 1, 15, 20, 7), ...many("tol_only", 0, 1, 5, 35, 7),
      ...many("recalled", 1, 1, 10, 40, 7),
      // 10 of the 20 sampled cross-entity units are unobserved (judge failure): out of the
      // estimator's support (§7:1167), still part of the frame the cell reports.
      ...many("cross_entity", 1, 1, 5, 50, 7), ...many("cross_entity", 1, 0, 5, 55, 7),
    ];
    const overall = auditAgreement(units, design, SEED);
    expect(overall.n).toBe(60);
    // SPEC §7:1167 — agreement is reported on the completed audit support, so the denominator is
    // the observed weight mass 20*5 + 20*2 + 10*1 + 10*1.25 = 162.5, the same mass kappa divides by.
    expect(overall.estimate).toBeCloseTo(136.25 / 162.5, 12);
    // The frame sum would read 136.25/175 = 0.77857: it charges the 10 unjudged units as misses.
    expect(overall.estimate).not.toBeCloseTo(136.25 / 175, 6);
    // Per stratum the design in scope is the stratum frame alone: 90/100 and 30/40, not the pooled sum.
    const exact = auditAgreement(units.filter((u) => u.stratumId === "exact"), frames({ exact: 100 }), SEED);
    expect(exact.estimate).toBeCloseTo(90 / 100, 12);
    expect(auditAgreement(units.filter((u) => u.stratumId === "tol_only"), frames({ tol_only: 40 }), SEED).estimate).toBeCloseTo(30 / 40, 12);
    // Design-adjusted interval: a seeded whole-duplicate-group bootstrap in which each drawn group
    // is re-calibrated to the observed mass of its stratum, so a replicate is a ratio over the same
    // observed mass the estimate divides by and can never leave [0, 1]. The drawn-weight
    // denominator this replaced read [0.78333, 0.88336] on the incomplete strike; the fixed-frame
    // one published the 1.5-tailed bounds M3-1 reports.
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
    // One cluster triggers L21F and leaves the Kish n at (20*5)^2 / (20*5^2) = 20.
    // With 18 effective successes, the two-sided limits are Beta(18, 3) at .025 and Beta(19, 2) at .975.
    const collapsed = auditAgreement(collide(units.filter((u) => u.stratumId === "exact")), frames({ exact: 100 }), SEED);
    expect(collapsed.interval).toMatchObject({ method: "korn_graubard_95", clustering: "group_resampled", valid: true });
    expect(collapsed.interval.low).toBeCloseTo(0.68301728598, 10);
    expect(collapsed.interval.high).toBeCloseTo(0.98765147283, 10);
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

  it("agreement_bootstrap_stays_inside_the_unit_interval", () => {
    // Ten agreeing units have zero failure clusters, so L21F uses Kish n = 10 at the boundary.
    // The two-sided limits are Beta(10, 1) at .025, which is .025^(1/10), and 1.
    const unanimous = [...inGroup("exact", "doc0", 1, 1, 6), ...inGroup("exact", "doc1", 1, 1, 1),
      ...inGroup("exact", "doc2", 1, 1, 1), ...inGroup("exact", "doc3", 1, 1, 1), ...inGroup("exact", "doc4", 1, 1, 1)];
    const flat = auditAgreement(unanimous, frames({ exact: 10 }), SEED);
    expect(flat.estimate).toBe(1);
    expect(flat.interval.method).toBe("korn_graubard_95");
    expect(flat.interval.low).toBeCloseTo(0.025 ** (1 / 10), 10);
    expect(flat.interval.high).toBe(1);
    // M3-1: five mixed clusters put both outcome counts at five. Drawing the large group
    // three times gives an uncalibrated 29/18, while calibrated replicates stay strictly below 1.
    const spreadUnits = [
      ...many("exact", 1, 1, 5, 0, 5), ...many("exact", 0, 1, 5, 0, 5),
      ...inGroup("exact", "exact:doc0", 1, 1, 8),
    ];
    const spread = auditAgreement(spreadUnits, frames({ exact: 18 }), SEED);
    expect(spread.estimate).toBeCloseTo(13 / 18, 12);
    expect(spread.interval.method).toBe("design_bootstrap_95");
    expect(spread.interval.low).toBeGreaterThanOrEqual(0);
    expect(spread.interval.high).toBeLessThan(1);
    expect(spread.interval.low).toBeLessThanOrEqual(spread.estimate as number);
    expect(spread.interval.high).toBeGreaterThanOrEqual(spread.estimate as number);
    // Exact has one cluster, so L21F uses the fallback even though five or more clusters hold each outcome.
    const skewed = [...many("exact", 1, 1, 10, 0, 2), ...many("exact", 0, 1, 10, 0, 2),
      ...many("tol_only", 1, 1, 10, 0, 10), ...many("tol_only", 0, 1, 10, 0, 10)];
    const design = frames({ exact: 20, tol_only: 20 });
    const thin = skewed.map((unit) => unit.stratumId === "exact" ? { ...unit, groupId: "exact:doc0" } : unit);
    expect(auditAgreement(thin, design, SEED).interval.method).toBe("korn_graubard_95");
    // Two exact clusters permit bootstrapping. A draw can still omit both, so only its observed
    // strata contribute mass. Every cluster has equal agreement and disagreement weight.
    const skewedDraw = auditAgreement(skewed, design, SEED);
    expect(skewedDraw.estimate).toBeCloseTo(0.5, 12);
    expect(skewedDraw.interval.method).toBe("design_bootstrap_95");
    expect(skewedDraw.interval.low).toBeCloseTo(0.5, 12);
    expect(skewedDraw.interval.high).toBeCloseTo(0.5, 12);
    expect(Number.isFinite(skewedDraw.interval.low as number)).toBe(true);
    expect(skewedDraw.interval.low).toBeGreaterThanOrEqual(0);
    expect(skewedDraw.interval.high).toBeLessThanOrEqual(1);
    expect(skewedDraw.interval.low).toBeLessThanOrEqual(skewedDraw.estimate as number);
    expect(skewedDraw.interval.high).toBeGreaterThanOrEqual(skewedDraw.estimate as number);
  });

  it("duplicate_group_spanning_strata_is_refused", () => {
    // D-GRP: a duplicate group is a cluster nested in exactly one stratum.
    // The same groupId in two strata is refused, never split into per-stratum
    // cells and never resampled whole across strata.
    const design = frames({ exact: 10, tol_only: 10 });
    const spanning = [...inGroup("exact", "docA", 1, 1, 2), ...inGroup("tol_only", "docA", 1, 1, 2)];
    expect(() => auditAgreement(spanning, design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement(spanning, design, SEED)).toThrow("groupId docA cannot span multiple strata");
    expect(() => auditKappa(spanning, design, SEED)).toThrow("groupId docA cannot span multiple strata");
    expect(() => auditMetrics(spanning, design, SEED)).toThrow("groupId docA cannot span multiple strata");
    const weightedSpanning = spanning.map((unit) => ({ unit, weight: 1 }));
    expect(() => agreementInterval(weightedSpanning, 1, "a".repeat(64))).toThrow("groupId docA cannot span multiple strata");
    // The same data with a distinct groupId per stratum is accepted.
    const nested = [...inGroup("exact", "docA", 1, 1, 2), ...inGroup("tol_only", "docB", 1, 1, 2)];
    expect(auditAgreement(nested, design, SEED).estimate).toBe(1);
    expect(auditAgreement(nested, design, SEED).interval.valid).toBe(true);
    expect(auditKappa(nested, design, SEED).n).toBe(4);
    const weightedNested = nested.map((unit) => ({ unit, weight: 1 }));
    expect(agreementInterval(weightedNested, 1, "a".repeat(64)).valid).toBe(true);
  });

  it("missing_audit_judgements_leave_both_estimators", () => {
    // M3-2, SPEC §7:1167: both estimators report on the completed audit support (n = N_audit,prim).
    // Design exact 10 (n 10, w 1) and tol_only 40 (n 20, w 2); 10 of the 20 drawn tol_only units
    // were never judged, so the support is 1 (1,1), 1 (0,0) and 8 (0,1) there.
    const design = frames({ exact: 10, tol_only: 40 });
    const units = [
      ...many("exact", 1, 1, 5, 0, 6), ...many("exact", 0, 0, 4, 5, 6), ...many("exact", 1, 0, 1, 9, 6),
      ...many("tol_only", 1, 1, 1, 10, 6), ...many("tol_only", 0, 0, 1, 11, 6), ...many("tol_only", 0, 1, 8, 12, 6),
    ];
    // Hand: sum W = 10*1 + 10*2 = 30; agree 9*1 + 2*2 = 13; judge-accept 6*1 + 1*2 = 8;
    // deterministic 5*1 + 9*2 = 23. p_o = 13/30, p_e = (8*23 + 22*7)/900, kappa = 52/562 = 26/281.
    const kappa = auditKappa(units, design, SEED);
    expect(kappa.n).toBe(20);
    expect(kappa.estimate).toBeCloseTo(26 / 281, 12);
    // The same observed mass is the agreement denominator: one rule, p_o = 13/30 in both estimators.
    const agreement = auditAgreement(units, design, SEED);
    expect(agreement.n).toBe(20);
    expect(agreement.estimate).toBeCloseTo(13 / 30, 12);
    // The frame denominator would charge the 10 unjudged units as misses: 13/50 = 0.26.
    expect(agreement.estimate).not.toBeCloseTo(13 / 50, 6);
    // The complete sample of the same design reads 6/931, so the missing 10 units move kappa.
    expect(kappa.estimate).not.toBeCloseTo(6 / 931, 6);
    expect(kappa.interval.low).toBeLessThanOrEqual(kappa.estimate as number);
    expect(kappa.interval.high).toBeGreaterThanOrEqual(kappa.estimate as number);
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
    // Collapsing within strata leaves two groups, below the five-group kappa bootstrap minimum.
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
    // SPEC §7:1167 scopes the cell to its own completed support: the 5 unjudged exact units are out
    // of it, so they are not charged as misses (a frame denominator would read 5*1/10 = 0.5).
    expect(scoped.cells.find((c) => c.stratumId === "exact")?.agreement).toBe(1);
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
    // m1: freezing covers the valid intervals too, not just the shared no-interval fallback —
    // both the bootstrapped agreement/kappa envelope and the Korn-Graubard fallback.
    // Five mixed clusters meet both L21F outcome minima and keep the agreement bootstrap covered.
    const valid = auditAgreement([...many("exact", 1, 1, 5, 0, 5), ...many("exact", 0, 1, 5, 0, 5)], design, SEED);
    expect(valid.interval).toMatchObject({ method: "design_bootstrap_95", valid: true });
    expect(Object.isFrozen(valid.interval)).toBe(true);
    expect(() => { (valid.interval as { low: number | null }).low = 0; }).toThrow(TypeError);
    const validKappa = auditKappa([...many("exact", 1, 1, 5, 0, 6), ...many("exact", 0, 0, 4, 5, 6),
      ...many("exact", 1, 0, 1, 9, 6)], design, SEED);
    expect(validKappa.interval).toMatchObject({ method: "design_bootstrap_95", valid: true });
    expect(Object.isFrozen(validKappa.interval)).toBe(true);
    const fallback = auditAgreement(collide(many("exact", 1, 1, 10, 0, 6)), design, SEED);
    // The single agreeing cluster uses the L21F boundary rule: Kish n = 10 and Beta(10, 1) at .025.
    expect(fallback.interval).toMatchObject({ method: "korn_graubard_95", valid: true, high: 1 });
    expect(fallback.interval.low).toBeCloseTo(0.025 ** (1 / 10), 10);
    expect(Object.isFrozen(fallback.interval)).toBe(true);
    expect(() => { (fallback.interval as { high: number | null }).high = 1; }).toThrow(TypeError);
    // M1: an unvalidated enum value never reaches a diagnostic through String() — a null-prototype
    // object throws TypeError before the contract's RangeError.
    const opaque = Object.create(null) as unknown;
    expect(() => auditSamplePlan([withField(design[0] as AuditFrame, "stratumId", opaque), ...design.slice(1)])).toThrow(RangeError);
    expect(() => auditAgreement([withField(one, "stratumId", opaque)], design, SEED)).toThrow(RangeError);
    expect(() => auditAgreement([withField(one, "judgeType", opaque)], design, SEED)).toThrow(RangeError);
    // M1/M4: closedness is over every own key, not just the enumerable string ones.
    const symbolUnit = { ...one, [Symbol("tag")]: 1 };
    expect(() => auditAgreement([symbolUnit], design, SEED)).toThrow(RangeError);
    expect(() => auditMetrics([symbolUnit], design, SEED)).toThrow(RangeError);
    const symbolFrame = { ...(design[0] as AuditFrame), [Symbol("tag")]: 1 };
    expect(() => auditSamplePlan([symbolFrame, ...design.slice(1)])).toThrow(RangeError);
    const hidden = Object.defineProperty({ ...one }, "tag", { value: 1, enumerable: false });
    expect(() => auditAgreement([hidden], design, SEED)).toThrow(RangeError);
    // M1/M4: every frame is visited, so a hole is a refused frame and never a TypeError from Map.
    const holed = frames({ exact: 10 });
    Reflect.deleteProperty(holed, 2);
    expect(() => auditSamplePlan(holed)).toThrow(RangeError);
    expect(() => auditSamplePlan(new Array(4) as unknown as AuditFrame[])).toThrow(RangeError);
    const holedUnits = many("exact", 1, 1, 3, 0, 3);
    Reflect.deleteProperty(holedUnits, 1);
    expect(() => auditAgreement(holedUnits, design, SEED)).toThrow(RangeError);
    // M4: the seed is read on a degenerate (chance agreement 1) kappa sample and on a
    // populated non-degenerate one whose kappa is a finite number (0.8 here).
    expect(() => auditKappa(many("exact", 1, 1, 10, 0, 6), design, withField(SEED, "runDigest", "not-hex"))).toThrow(RangeError);
    expect(() => auditKappa(many("exact", 1, 1, 10, 0, 6), design, withField(SEED, "cardDigest", "a".repeat(63)))).toThrow(RangeError);
    expect(auditKappa(many("exact", 1, 1, 10, 0, 6), design, SEED).estimate).toBeNull();
    const populated = [...many("exact", 1, 1, 5, 0, 6), ...many("exact", 0, 0, 4, 5, 6), ...many("exact", 1, 0, 1, 9, 6)];
    expect(auditKappa(populated, design, SEED).estimate).toBeCloseTo(0.8, 12);
    expect(() => auditKappa(populated, design, withField(SEED, "runDigest", "not-hex"))).toThrow(RangeError);
    expect(() => auditKappa(populated, design, withField(SEED, "cardDigest", "a".repeat(63)))).toThrow(RangeError);
    // M4: a non-plain unit object is refused, exactly like a non-plain frame.
    expect(() => auditAgreement([Object.assign(Object.create(null), one)], design, SEED)).toThrow(RangeError);
    const cellBlock = auditMetrics([one], design, SEED);
    expect([cellBlock, cellBlock.strata, cellBlock.cells, cellBlock.cells[0]].map(Object.isFrozen)).toEqual([true, true, true, true]);
  });
});
