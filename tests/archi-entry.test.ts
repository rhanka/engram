import { describe, expect, it } from "vitest";

describe("Archi public entries", () => {
  it("pins the Archi runtime exports", async () => {
    const archi = (await import("../src/archi.js")) as Record<string, unknown>;
    expect(Object.keys(archi).sort()).toEqual([
      "ARCHI_0_2_0",
      "ARCHI_0_2_0_PIN",
      "ARCHI_ARCHIMATE_DIAGNOSTIC_CODES",
      "ARCHI_ARCHIMATE_ELEMENT_TABLE",
      "ARCHI_ARCHIMATE_PROPERTIES",
      "ARCHI_ARCHIMATE_RELATIONSHIP_TABLE",
      "ARCHI_CARDS_CONTENT",
      "ARCHI_CARDS_PIN",
      "ARCHI_DIAGNOSTIC_CODES",
      "ARCHI_MANIFEST_PATH",
      "ARCHI_MMD_PATH",
      "ARCHI_V1",
      "ARCHI_V1_PIN",
      "CONTRACT_PIN",
      "GENERIC_V2",
      "REQUIRED_ACCEPTANCE_KEYS",
      "VIEW_SCHEMA_V2_PIN",
      "archiAttributesOfArchimate",
      "archiEntityTypeOfArchimate",
      "archiRefOfArchimateId",
      "archiRelationTypeOfArchimate",
      "archiSummaries",
      "archiViewOfArchimateId",
      "archimateElementOf",
      "archimateIdOf",
      "archimatePropertiesOf",
      "archimateRelationshipOf",
      "archimateViewIdOf",
      "assertValidArchiDiagnosticEnvelope",
      "buildArchiSourceView",
      "buildArchiSourceView0xy",
      "canonicalBytes",
      "checkArchi",
      "checkArchi0xy",
      "checkArchiAcceptanceShape",
      "checkArchiDocumentInvariants",
      "checkArchiExecutor0xy",
      "checkArchiManifestShape",
      "checkArchiSourceTriple",
      "checkArchiView",
      "checkArchiViewBindingShape",
      "checkArchiViewSpecShape",
      "createAtomicArchiWriter",
      "createGitReadAt",
      "createMemoryArchiWriter",
      "decodeArchiCarrier0xy",
      "encodeArchiCarrier0xy",
      "ingestArchitecture",
      "parseArchiMermaid0xy",
      "parseStrictIJson",
      "printArchiMermaid0xy",
      "projectArchiCards",
      "projectArchiCards0xy",
      "toArchiDsDiagnostic",
      "verifyArchiBinding",
      "verifyArchiViewBinding",
    ]);
    expect(typeof archi["checkArchi"]).toBe("function");
    expect(typeof archi["projectArchiCards"]).toBe("function");
    expect(typeof archi["archiSummaries"]).toBe("function");
    expect(typeof archi["buildArchiSourceView"]).toBe("function");
    expect(typeof archi["checkArchiView"]).toBe("function");
    expect(typeof archi["canonicalBytes"]).toBe("function");
    expect(archi["ARCHI_V1_PIN"]).toBeDefined();
    expect(archi["ARCHI_CARDS_PIN"]).toBeDefined();
    expect(archi["CONTRACT_PIN"]).toBeDefined();
    expect(archi["VIEW_SCHEMA_V2_PIN"]).toBeDefined();
    expect(archi["ARCHI_V1"]).toBeDefined();
    expect(archi["GENERIC_V2"]).toBeDefined();
    expect(archi["ARCHI_CARDS_CONTENT"]).toBeDefined();
  });

  it("pins the Archi Mermaid runtime exports", async () => {
    const archiMermaid = (await import("../src/archi-mermaid/index.js")) as Record<string, unknown>;
    expect(Object.keys(archiMermaid).sort()).toEqual([
      "ARCHI_CARRIER_DIAGNOSTIC_CODES",
      "ARCHI_MERMAID_DIAGNOSTIC_CODES",
      "checkArchiCarrier",
      "decodeArchiCarrier",
      "encodeArchiCarrier",
      "formatArchiMermaid",
      "parseArchiMermaid",
      "printArchiMermaid",
    ]);
    expect(typeof archiMermaid["parseArchiMermaid"]).toBe("function");
    expect(typeof archiMermaid["printArchiMermaid"]).toBe("function");
    expect(typeof archiMermaid["formatArchiMermaid"]).toBe("function");
    expect(typeof archiMermaid["encodeArchiCarrier"]).toBe("function");
    expect(typeof archiMermaid["decodeArchiCarrier"]).toBe("function");
    expect(typeof archiMermaid["checkArchiCarrier"]).toBe("function");
    expect(archiMermaid["ARCHI_MERMAID_DIAGNOSTIC_CODES"]).toBeDefined();
    expect(archiMermaid["ARCHI_CARRIER_DIAGNOSTIC_CODES"]).toBeDefined();
  });
});
