import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import type { Diagnostic } from "../../src/togaf/diagnostics.js";
import { inspectEvidence } from "../../src/togaf/evidence.js";
import { createProjection } from "../../src/togaf/matrix.js";
import { resolveTogafRelease } from "../../src/togaf/release.js";
import { createTogafValidator } from "../../src/togaf/rows.js";
import { comparator, gap, run, sample, snapshot } from "../fixtures/togaf/states.js";
import { decisions, evidence, rows } from "../fixtures/togaf/reviews.json";
import { query } from "../fixtures/togaf/states.json";
const errors = [
  "togaf-pack-invalid", "togaf-shape-invalid", "togaf-identity-invalid", "togaf-evidence-invalid",
  "togaf-gap-endpoints-invalid", "togaf-ref-invalid", "togaf-realization-invalid", "togaf-ends-invalid",
  "togaf-placement-invalid", "togaf-level-inversion", "togaf-specialization-cycle", "togaf-gap-invalid",
  "togaf-carrier-invalid", "togaf-realization-pair-denied", "togaf-matrix-denied",
];
const warnings = ["togaf-realization-missing", "togaf-guidance-cross-level"], expected = [...errors, ...warnings];
const subjects = ["pack[0]", "nodes[4]", "nodes[5]", "snapshot", "nodes[7]", "edges[7]", "edges[14]", "edges[8]",
  "nodes[4]", "edges[7]", "edges[8]", "nodes[7]", "bindings[0]", "edges[0]", "edges[0]", "nodes[3]", "edges[7]"];
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
it("replays §6 operations and emits exactly the 0.1.0 errors and advisories", () => {
  const emitted = new Set<string>();
  function check(order: number, operation: () => Pick<ReturnType<typeof run>, "report" | "refusal">) {
    let result; try { result = operation(); } catch (refusal) { result = { refusal, report: undefined }; }
    const code = expected[order - 1]!, ok = warnings.includes(code);
    const subjectRef = subjects[order - 1]!, path = subjectRef === "snapshot" ? "review" : subjectRef.split("[")[0];
    const diagnostics = [{ code, severity: ok ? "warning" : "error", path, subjectRef }];
    if (result.report) expect(result.report).toStrictEqual({ ok, diagnostics });
    if (ok) expect(result.refusal).toBeUndefined();
    else {
      expect(result.refusal).toBeInstanceOf(LinkedRefusal);
      expect(result.refusal).toMatchObject({ code: "invalid_input", diagnostics });
    }
    for (const finding of result.report?.diagnostics ?? (result.refusal as { diagnostics: Diagnostic[] }).diagnostics) emitted.add(finding.code);
  }
  const dir = "profiles/togaf/0.1.0/", read = (name: string) => readFileSync(dir + name, "utf8");
  const m = JSON.parse(read("manifest.json")), nativeDigest = m.nativePin.contentDigest;
  const claim = { ref: "togaf@0.1.0", namespace: "engram", digest: nativeDigest };
  function load(profilesRoot: string, manifestDigest: string) {
    const model = { nativeDigest, manifestDigest, bundleDigest: m.bundleDigest };
    return resolveTogafRelease({ profilesRoot, indexDigest: manifestDigest, registryDigest: manifestDigest, model, snapshot: model }, claim);
  }
  const release = load("profiles", sha(read("manifest.json"))), validate = createTogafValidator(release);
  mkdirSync(".tmp", { recursive: true });
  const root = mkdtempSync(".tmp/drift-"), copy = root + "/togaf/0.1.0/";
  try {
    cpSync(dir, copy, { recursive: true });
    const strict = JSON.stringify({ ...release.semantics, policy: { guidancePolicy: "same-level-only" } });
    writeFileSync(copy + "semantics.json", strict); m.files[1].sha256 = sha(strict);
    writeFileSync(copy + "manifest.json", JSON.stringify(m));
    check(1, () => { load(root, sha(JSON.stringify(m))); return validate(sample()); });
  } finally { rmSync(root, { recursive: true }); }
  const edit = (order: number, change: (d: ReturnType<typeof sample>) => void) =>
    check(order, () => { const d = sample(); change(d); return validate(d); });
  edit(2, d => d.nodes[4]!.contract = null);
  edit(3, d => d.nodes[5]!.lineageId = "L3");
  const bad = structuredClone(evidence); Object.assign(bad.relations[0]!.observations[0]!, { confidence_score: Infinity });
  check(4, () => { inspectEvidence(bad, rows, 7); return validate(sample()); });
  const input = snapshot(sample()); input.header.evidenceDigest = "0".repeat(64);
  check(4, () => comparator()(input, query));
  for (const side of [{ beforeAbbId: "a0" }, { afterAbbId: "a1" }])
    check(5, () => { const d = sample(); gap(d, side); return run(d); });
  edit(6, d => d.edges[7]!.target = "absent");
  edit(7, d => d.edges.push({ ...d.edges[6]!, id: "wrong", target: "s1" }));
  edit(8, d => d.nodes[4]!.kind = "ApplicationService");
  edit(9, d => Object.assign(d.nodes[4]!, { kind: "BusinessProcess", layer: "data" }));
  edit(10, d => d.nodes[6]!.level = "industry");
  edit(11, d => d.edges[8]!.target = "a1");
  check(12, () => run(sample(), {}, []));
  check(12, () => run(sample(), {}, [...decisions, { ...decisions[0], verdict: "deny" }]));
  const project = createProjection(release.archimate);
  const from = { id: "s", role: "SBB", kind: "DataEntity", type: "data-object" };
  const to = { ...from, id: "a", role: "ABB" };
  const claimEdge = { type: "realization", directed: true, ends: [{ role: "source", entity: "s" }, { role: "target", entity: "a" }] };
  check(13, () => project("core", { ...to, type: "gap" }));
  check(14, () => project("core", { predicate: "realizes", from, to, claim: claimEdge }));
  check(15, () => project("sparx", { predicate: "realizes", claim: claimEdge,
    from: { ...from, kind: "TechnologyComponent", type: "system-software" },
    to: { ...to, kind: "TechnologyService", type: "technology-service" } }));
  edit(16, d => d.edges[5]!.status = "rejected");
  edit(17, d => d.nodes[5]!.level = "industry");
  expect(emitted).toEqual(new Set(expected));
});
