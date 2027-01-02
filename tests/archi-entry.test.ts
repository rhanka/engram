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
      "archiSummaries0xy",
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
      "checkArchiCarrier0xy",
      "checkArchiDocumentInvariants",
      "checkArchiExecutor0xy",
      "checkArchiManifestShape",
      "checkArchiSourceTriple",
      "checkArchiView",
      "checkArchiView0xy",
      "checkArchiViewBindingShape",
      "checkArchiViewSpecShape",
      "createAtomicArchiWriter",
      "createGitReadAt",
      "createMemoryArchiWriter",
      "decodeArchiCarrier0xy",
      "encodeArchiCarrier0xy",
      "formatArchiMermaid0xy",
      "ingestArchitecture",
      "ingestArchitecture0xy",
      "parseArchiMermaid0xy",
      "parseStrictIJson",
      "printArchiMermaid0xy",
      "projectArchiCards",
      "projectArchiCards0xy",
      "toArchiDsDiagnostic",
      "verifyArchiBinding",
      "verifyArchiBinding0xy",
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
      "checkArchiCarrier0xy",
      "decodeArchiCarrier",
      "decodeArchiCarrier0xy",
      "encodeArchiCarrier",
      "encodeArchiCarrier0xy",
      "formatArchiMermaid",
      "formatArchiMermaid0xy",
      "parseArchiMermaid",
      "parseArchiMermaid0xy",
      "printArchiMermaid",
      "printArchiMermaid0xy",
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

it("refuses stale native pins before DS and passes the exact current declaration to a matching peer", async () => {
  const { checkArchiExecutor0xy, ARCHI_0_2_0, ARCHI_0_2_0_PIN, ARCHI_V1_PIN } = await import("../src/archi.js");
  const { ARCHI_CARDS_PIN_0_1_0 } = await import("../src/ontology-guardian/archi-cards-data.js");
  const { DIAGRAM_VIEW_SCHEMA_0_3_0 } = await import("../src/ontology-guardian/diagram-schemas.js");
  const document = {
    documentId: "document:invented", schemaVersion: "0.2.0", revision: 3, profileRefs: ["archi@0.2.0"],
    entities: {}, relations: {}, ports: {}, resources: {}, typeDefinitions: {}, extensions: [],
  } as const;
  const manifest = { language: "en", profilePins: [ARCHI_0_2_0_PIN],
    cardsPin: ARCHI_CARDS_PIN_0_1_0, viewSchemaPin: DIAGRAM_VIEW_SCHEMA_0_3_0.pin } as const;
  const checked: unknown[] = [];
  const peer = { validateProfile(declaration: unknown) { checked.push(declaration); return []; } };
  expect(checkArchiExecutor0xy(document, { ...manifest, profilePins: [ARCHI_V1_PIN] }, peer))
    .toMatchObject([{ code: "incompatible_version" }]);
  expect(checked).toHaveLength(0);
  expect(checkArchiExecutor0xy(document, manifest, peer)).toEqual([]);
  expect(checked).toEqual([ARCHI_0_2_0.declaration]);
  expect(checkArchiExecutor0xy(document, manifest, {
    validateProfile: () => [{ code: "incompatible_version", severity: "error", path: "/version", message: "Unsupported profile" }],
  })).toMatchObject([{ code: "incompatible_version" }]);
});
