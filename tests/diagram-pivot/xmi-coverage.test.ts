// RED M6: ontology coverage R01-R28 for xmi, per profile (plan §0, §3.3, M6).
// Claimed equals proven: every row marked claimed for a profile in
// coverage-xmi.ts has a passing witness under
// tests/diagram-pivot/fixtures/xmi/<profile>/coverage/rNN/, and every other
// row is unclaimed. Unknown rows, missing rows, claimed rows without a
// witness, and foreign/cross-row/cross-profile witness paths are refused.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ONTOLOGY_ROWS } from "../../src/diagram-pivot/codec-registry.js";
import { validateSparxCoverage } from "../../src/diagram-pivot/sparx-coverage.js";
import {
  XMI_ARCHI_CLAIMED_ROWS,
  XMI_ARCHI_COVERAGE_ENTRIES,
  XMI_ERD_CLAIMED_ROWS,
  XMI_ERD_COVERAGE_ENTRIES,
  validateXmiCoverage,
  verifyXmiCoverageGate,
  verifyXmiWitness,
} from "../../src/diagram-pivot/xmi/coverage-xmi.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const enc = new TextEncoder();
const ENTRIES = { archimate: XMI_ARCHI_COVERAGE_ENTRIES, erd: XMI_ERD_COVERAGE_ENTRIES } as const;
const CLAIMED = { archimate: XMI_ARCHI_CLAIMED_ROWS, erd: XMI_ERD_CLAIMED_ROWS } as const;
const PROFILES: readonly XmiGateProfile[] = ["archimate", "erd"];
const witnessPath = (profile: XmiGateProfile, row: string): string => `tests/diagram-pivot/fixtures/xmi/${profile}/coverage/${row.toLowerCase()}/model.xmi`;

function loadWitnesses(profile: XmiGateProfile): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const entry of ENTRIES[profile]) {
    if (!entry.claimed || entry.witness === undefined) continue;
    const full = resolve(ROOT, entry.witness);
    if (existsSync(full)) out[entry.witness] = new Uint8Array(readFileSync(full));
  }
  return out;
}

describe("xmi ontology coverage R01-R28 per profile (M6)", () => {
  it("records all 28 rows per profile in frozen order and passes closed validation", () => {
    for (const profile of PROFILES) {
      const entries = ENTRIES[profile];
      expect(entries, profile).toHaveLength(28);
      expect(entries.map((e) => e.row), profile).toEqual([...ONTOLOGY_ROWS]);
      expect(Object.isFrozen(entries), profile).toBe(true);
      expect(entries.every((e) => Object.isFrozen(e)), profile).toBe(true);
      expect(validateSparxCoverage(entries), profile).toMatchObject({ status: "ok" });
      const checked = validateXmiCoverage(profile, entries);
      expect(checked.status, profile).toBe("ok");
      if (checked.status === "ok") {
        expect(checked.claimed, profile).toEqual([...CLAIMED[profile]]);
        expect(checked.claimed.length + checked.unclaimed.length, profile).toBe(28);
      }
    }
  });

  it("claimed equals proven per profile: every claimed row has a passing witness and every other row is unclaimed", () => {
    for (const profile of PROFILES) {
      const entries = ENTRIES[profile], witnesses = loadWitnesses(profile);
      const claimed = entries.filter((e) => e.claimed), unclaimed = entries.filter((e) => !e.claimed);
      expect(claimed.length, profile).toBeGreaterThan(0);
      for (const entry of claimed) {
        expect(entry.witness, `${profile}:${entry.row}`).toBe(witnessPath(profile, entry.row));
        const bytes = witnesses[entry.witness!];
        expect(bytes, `missing witness file for ${profile}:${entry.row}`).toBeInstanceOf(Uint8Array);
        expect(verifyXmiWitness(profile, entry.row, bytes!), `${profile}:${entry.row}`).toEqual({ status: "ok", row: entry.row });
      }
      for (const entry of unclaimed) {
        expect(Object.hasOwn(entry, "witness"), `${profile}:${entry.row}`).toBe(false);
        expect(existsSync(join(HERE, "fixtures/xmi", profile, "coverage", entry.row.toLowerCase())), `unclaimed ${profile}:${entry.row} has fixture dir`).toBe(false);
      }
      const dirs = readdirSync(join(HERE, "fixtures/xmi", profile, "coverage")).sort();
      expect(dirs, profile).toEqual(claimed.map((e) => e.row.toLowerCase()).sort());
      expect(verifyXmiCoverageGate(profile, entries, witnesses), profile).toEqual({
        status: "ok", claimed: claimed.map((e) => e.row), unclaimed: unclaimed.map((e) => e.row),
      });
    }
  });

  it("refuses a claimed row without a witness, an unknown row, and a missing row, per profile", () => {
    for (const profile of PROFILES) {
      const entries = ENTRIES[profile];
      const noWitness = entries.map((e) => (e.row === "R01" ? { row: "R01", claimed: true } : e));
      expect(validateXmiCoverage(profile, noWitness).status, profile).toBe("refused");
      expect(validateXmiCoverage(profile, [...entries, { row: "R29", claimed: false }]).status, profile).toBe("refused");
      const missingRes = validateXmiCoverage(profile, entries.filter((e) => e.row !== "R28"));
      expect(missingRes.status, profile).toBe("refused");
      if (missingRes.status === "refused") expect(missingRes.diagnostics.map((d) => d.message).join(" "), profile).toContain("R28");
    }
  });

  it("refuses a witness borrowed from another profile or another row", () => {
    const wrongProfile = XMI_ARCHI_COVERAGE_ENTRIES.map((e) => (e.row === "R27" ? { row: "R27", claimed: true, witness: witnessPath("erd", "R27") } : e));
    expect(validateXmiCoverage("archimate", wrongProfile).status).toBe("refused");
    const wrongRow = XMI_ERD_COVERAGE_ENTRIES.map((e) => (e.row === "R27" ? { row: "R27", claimed: true, witness: witnessPath("erd", "R06") } : e));
    expect(validateXmiCoverage("erd", wrongRow).status).toBe("refused");
  });

  it("fails the coverage gate when a claimed witness is absent, malformed, or fails its row proof", () => {
    for (const profile of PROFILES) {
      const entries = ENTRIES[profile], witnesses = loadWitnesses(profile);
      const first = entries.find((e) => e.claimed)!;
      const missingFile = { ...witnesses };
      delete missingFile[first.witness!];
      const rMissing = verifyXmiCoverageGate(profile, entries, missingFile);
      expect(rMissing.status, profile).toBe("failed");
      if (rMissing.status === "failed") expect(rMissing.faults.some((f) => f.includes(first.row)), profile).toBe(true);
      const badXml = { ...witnesses, [first.witness!]: enc.encode("<not-xmi/>") };
      expect(verifyXmiCoverageGate(profile, entries, badXml).status, profile).toBe("failed");
      const r14 = entries.find((e) => e.row === "R14")!, other = entries.find((e) => e.claimed && e.row !== "R14")!;
      const wrongProof = { ...witnesses, [r14.witness!]: witnesses[other.witness!]! };
      const rWrong = verifyXmiCoverageGate(profile, entries, wrongProof);
      expect(rWrong.status, profile).toBe("failed");
      if (rWrong.status === "failed") expect(rWrong.faults.some((f) => f.includes("R14")), profile).toBe(true);
    }
  });
});
