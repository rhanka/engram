import { expect, it } from "vitest";
import { EXTRACTION_SEMANTICS_VERSION } from "../src/extraction-batch.js";

it("pins the extraction semantics version", () => {
  expect(EXTRACTION_SEMANTICS_VERSION).toBe("engram-extraction-semantics/1");
});
