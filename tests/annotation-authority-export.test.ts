import { expect, it } from "vitest";
import { exportAuthorityFact } from "../src/annotation-authority/export.js";
import type { readAnnotationFact } from "../src/annotation-authority/facts.js";

it("exports a fact and cited positions with declared JSON-LD prefixes", () => {
  const result = {
    subject: "permit", kind: "days", area: "harbour", date: "2026-04-01", state: "uncontested",
    values: ["30 days"], positions: [{ id: "p1", value: "30 days", area: "harbour",
      period: { from: "2026-03-01", to: null }, claims: [{ citations: [{ source_file: "register.md", quote: "30 days" }] }] }],
    conflicts: [], ranks: {}, incomplete: [], omitted: [], withdrawn: [],
  } as unknown as ReturnType<typeof readAnnotationFact>;
  expect(exportAuthorityFact(result)).toEqual({
    "@context": {
      dcterms: "http://purl.org/dc/terms/", prov: "http://www.w3.org/ns/prov#",
      owl: "http://www.w3.org/2002/07/owl#", "@vocab": "urn:engram:annotation-authority:",
    },
    "@type": "Fact", subject: "permit", claimKind: "days", state: "uncontested", value: ["30 days"],
    "dcterms:coverage": { "@id": "urn:engram:area:harbour", "@type": "dcterms:Jurisdiction" },
    "dcterms:valid": "2026-04-01",
    positions: [{
      "@id": "urn:engram:position:p1", "@type": "Position", value: "30 days",
      "dcterms:coverage": { "@id": "urn:engram:area:harbour", "@type": "dcterms:Jurisdiction" },
      "dcterms:valid": { from: "2026-03-01", to: null },
      citations: [{ source_file: "register.md", quote: "30 days" }],
    }],
    questions: [],
  });
});
