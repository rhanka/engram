import { describe, expect, it } from "vitest";
import {
  H2A_ARTIFACT_KINDS,
  H2A_AUTHORITY_KEYS,
  H2A_AUTHORITY_MATRIX,
  H2A_CANONICAL_TEMPLATE_IDS,
  H2A_LINEAGE_ID,
  H2A_MANDATE_SIGNER_ROLES,
  H2A_METAMODEL_VERSION,
  H2A_REGISTRATION_RIGHT,
  H2A_ROLES,
  H2A_SOLE_AUTHOR_PROVIDER,
  canSignArtifactKind,
} from "../src/h2a-lineage/contracts.js";

describe("h2a lineage contracts and authority matrix", () => {
  it("pins sole-author constants, canonical streams, all 9 authority rows, and 6x8 canSignArtifactKind", () => {
    expect(H2A_LINEAGE_ID).toBe("h2a");
    expect(H2A_METAMODEL_VERSION).toBe("engram.metamodel/v1");
    expect(H2A_SOLE_AUTHOR_PROVIDER).toBe("sentropic.h2a");
    expect(H2A_REGISTRATION_RIGHT).toBe("engram:register-template:h2a");
    expect(H2A_CANONICAL_TEMPLATE_IDS).toEqual([
      "sentropic.h2a-roles-and-activities",
      "sentropic.h2a-harness-and-skills",
    ]);
    expect(H2A_ROLES).toEqual(["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"]);
    expect(H2A_MANDATE_SIGNER_ROLES).toEqual(["PRINCIPAL", "EXECUTIF"]);
    expect(H2A_ARTIFACT_KINDS).toEqual([
      "CONTRACT",
      "POLICY",
      "ENGAGEMENT",
      "AMENDMENT",
      "MANDATE",
      "AUTHORITY",
      "SIGNATURE",
      "ENFORCEMENT_PLAN",
    ]);
    expect(H2A_AUTHORITY_KEYS).toEqual([
      "CONTRACT",
      "POLICY",
      "ENGAGEMENT",
      "AMENDMENT",
      "MANDATE",
      "AUTHORITY",
      "SIGNATURE",
      "ENFORCEMENT_PLAN",
      "attester-comprehension",
    ]);
    expect(H2A_AUTHORITY_MATRIX).toEqual({
      CONTRACT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      POLICY: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
      ENGAGEMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      AMENDMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "CONTROL"],
      MANDATE: ["PRINCIPAL", "EXECUTIF"],
      AUTHORITY: ["PRINCIPAL", "EXECUTIF"],
      SIGNATURE: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"],
      ENFORCEMENT_PLAN: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
      "attester-comprehension": ["PRINCIPAL", "EXECUTIF", "MANDATAIRE", "AGENTS"],
    });
    const expectedGrid: Readonly<Record<string, readonly string[]>> = {
      CONTRACT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      POLICY: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
      ENGAGEMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      AMENDMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "CONTROL"],
      MANDATE: ["PRINCIPAL", "EXECUTIF"],
      AUTHORITY: ["PRINCIPAL", "EXECUTIF"],
      SIGNATURE: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"],
      ENFORCEMENT_PLAN: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
    };
    for (const kind of H2A_ARTIFACT_KINDS) {
      for (const role of H2A_ROLES) {
        expect(canSignArtifactKind(role, kind)).toBe(expectedGrid[kind]!.includes(role));
      }
    }
    for (const role of H2A_ROLES) {
      expect(canSignArtifactKind(role, "attester-comprehension")).toBe(false);
    }
    for (const badRole of ["unknown", "", null, undefined]) {
      expect(canSignArtifactKind(badRole, "MANDATE")).toBe(false);
    }
    for (const badKind of ["unknown", "toString", "__proto__", "", null, undefined]) {
      expect(canSignArtifactKind("PRINCIPAL", badKind)).toBe(false);
    }
  });
});
