// RED O5: ontology coverage R01-R28 for oef (plan §0, §3.3, O5).
// Claimed equals proven: every oef row marked claimed in coverage-oef.ts has a
// passing witness under tests/diagram-pivot/fixtures/oef/coverage/rNN/, and
// every other row is unclaimed. Unknown rows, missing rows, claimed rows
// without a witness, and foreign/cross-row witness paths are refused.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ONTOLOGY_ROWS } from "../../src/diagram-pivot/codec-registry.js";
import { validateSparxCoverage } from "../../src/diagram-pivot/sparx-coverage.js";
import {
  OEF_CLAIMED_ROWS,
  OEF_COVERAGE_ENTRIES,
  validateOefCoverage,
  verifyOefCoverageGate,
  verifyOefWitness,
} from "../../src/diagram-pivot/oef/coverage-oef.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const FIXTURE_DIR = resolve(HERE, "fixtures/oef/coverage");
const enc = new TextEncoder();

function loadWitnesses(): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const entry of OEF_COVERAGE_ENTRIES) {
    if (!entry.claimed || entry.witness === undefined) continue;
    const full = resolve(ROOT, entry.witness);
    if (existsSync(full)) out[entry.witness] = new Uint8Array(readFileSync(full));
  }
  return out;
}

describe("oef ontology coverage R01-R28 (O5)", () => {
  it("records all 28 rows in frozen order and passes closed validation", () => {
    expect(OEF_COVERAGE_ENTRIES).toHaveLength(28);
    expect(OEF_COVERAGE_ENTRIES.map((e) => e.row)).toEqual([...ONTOLOGY_ROWS]);
    expect(Object.isFrozen(OEF_COVERAGE_ENTRIES)).toBe(true);
    expect(OEF_COVERAGE_ENTRIES.every((e) => Object.isFrozen(e))).toBe(true);
    expect(validateSparxCoverage(OEF_COVERAGE_ENTRIES)).toMatchObject({ status: "ok" });
    const checked = validateOefCoverage(OEF_COVERAGE_ENTRIES);
    expect(checked.status).toBe("ok");
    if (checked.status === "ok") {
      expect(checked.claimed).toEqual([...OEF_CLAIMED_ROWS]);
      expect(checked.claimed.length + checked.unclaimed.length).toBe(28);
    }
  });

  it("claimed equals proven: every claimed row has a passing witness and every other row is unclaimed", () => {
    const witnesses = loadWitnesses();
    const claimed = OEF_COVERAGE_ENTRIES.filter((e) => e.claimed);
    const unclaimed = OEF_COVERAGE_ENTRIES.filter((e) => !e.claimed);

    expect(claimed.length).toBeGreaterThan(0);
    for (const entry of claimed) {
      expect(entry.witness, entry.row).toBe(`tests/diagram-pivot/fixtures/oef/coverage/${entry.row.toLowerCase()}/model.oef`);
      const bytes = witnesses[entry.witness!];
      expect(bytes, `missing witness file for ${entry.row}`).toBeInstanceOf(Uint8Array);
      expect(verifyOefWitness(entry.row, bytes!)).toEqual({ status: "ok", row: entry.row });
    }
    for (const entry of unclaimed) {
      expect(Object.hasOwn(entry, "witness"), entry.row).toBe(false);
      expect(existsSync(join(FIXTURE_DIR, entry.row.toLowerCase())), `unclaimed ${entry.row} has fixture dir`).toBe(false);
    }

    const dirs = readdirSync(FIXTURE_DIR).sort();
    expect(dirs).toEqual(claimed.map((e) => e.row.toLowerCase()).sort());

    const gate = verifyOefCoverageGate(OEF_COVERAGE_ENTRIES, witnesses);
    expect(gate).toEqual({
      status: "ok",
      claimed: claimed.map((e) => e.row),
      unclaimed: unclaimed.map((e) => e.row),
    });
  });

  it("refuses a claimed row without a witness, an unknown row, and a missing row", () => {
    const noWitness = OEF_COVERAGE_ENTRIES.map((e) => (e.row === "R01" ? { row: "R01", claimed: true } : e));
    expect(validateOefCoverage(noWitness).status).toBe("refused");

    const unknownRow = [...OEF_COVERAGE_ENTRIES, { row: "R29", claimed: false }];
    expect(validateOefCoverage(unknownRow).status).toBe("refused");

    const missingRow = OEF_COVERAGE_ENTRIES.filter((e) => e.row !== "R28");
    const missingRes = validateOefCoverage(missingRow);
    expect(missingRes.status).toBe("refused");
    if (missingRes.status === "refused") {
      expect(missingRes.diagnostics.map((d) => d.message).join(" ")).toContain("R28");
    }
  });

  it("refuses a witness borrowed from another codec or another row", () => {
    const wrongCodec = OEF_COVERAGE_ENTRIES.map((e) =>
      e.row === "R05" ? { row: "R05", claimed: true, witness: "tests/diagram-pivot/fixtures/xmi/archi/coverage/r05/model.xmi" } : e,
    );
    expect(validateOefCoverage(wrongCodec).status).toBe("refused");

    const wrongRow = OEF_COVERAGE_ENTRIES.map((e) =>
      e.row === "R06" ? { row: "R06", claimed: true, witness: "tests/diagram-pivot/fixtures/oef/coverage/r05/model.oef" } : e,
    );
    expect(validateOefCoverage(wrongRow).status).toBe("refused");
  });

  it("fails the coverage gate when a claimed witness is absent, malformed, or fails its row proof", () => {
    const witnesses = loadWitnesses();
    const first = OEF_COVERAGE_ENTRIES.find((e) => e.claimed)!;

    const missingFile = { ...witnesses };
    delete missingFile[first.witness!];
    const rMissing = verifyOefCoverageGate(OEF_COVERAGE_ENTRIES, missingFile);
    expect(rMissing.status).toBe("failed");
    if (rMissing.status === "failed") expect(rMissing.faults.some((f) => f.includes(first.row))).toBe(true);

    const badXml = { ...witnesses, [first.witness!]: enc.encode("<not-oef/>") };
    const rBad = verifyOefCoverageGate(OEF_COVERAGE_ENTRIES, badXml);
    expect(rBad.status).toBe("failed");

    const r14Entry = OEF_COVERAGE_ENTRIES.find((e) => e.row === "R14")!;
    const singleViewForR14 = { ...witnesses, [r14Entry.witness!]: witnesses[first.witness!]! };
    const rWrongProof = verifyOefCoverageGate(OEF_COVERAGE_ENTRIES, singleViewForR14);
    expect(rWrongProof.status).toBe("failed");
    if (rWrongProof.status === "failed") expect(rWrongProof.faults.some((f) => f.includes("R14"))).toBe(true);
  });
});
