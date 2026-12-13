import { expect, it } from "vitest";

import {
  parseFragranceContext, serialiseFragranceContext, verifyFragranceContext,
  type FragranceContextDocument,
} from "../src/fragrance/context.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";

const profile = normalizeOntologyProfile({ id: "fragrance", version: "0.1.0", node_types: { Fragrance: {} } });
const mapping = { Fragrance: "urn:engram:fragrance:term:Fragrance" };
const valid = { "@version": 1.1, ...mapping };

it.each([
  ["missing version", { "@context": mapping }, "invalid_context"],
  ["wrong version", { "@context": { ...valid, "@version": 1.0 } }, "invalid_context"],
  ["string version", { "@context": { ...valid, "@version": "1.1" } }, "invalid_context"],
  ["extra top-level member", { "@context": valid, extra: true }, "invalid_context"],
  ["missing context", {}, "invalid_context"],
  ["array context", { "@context": [] }, "invalid_context"],
  ["null context", { "@context": null }, "invalid_context"],
  ["non-object document", [], "invalid_context"],
  ["non-string IRI", { "@context": { ...valid, Fragrance: 1 } }, "invalid_context"],
  ["remote reference", { "@context": "https://example.org/context" }, "remote_context_forbidden"],
  ["forbidden keyword", { "@context": { ...valid, "@base": "urn:test:" } }, "remote_context_forbidden"],
  ["remote IRI", { "@context": { ...valid, Fragrance: "https://example.org/term" } }, "remote_context_forbidden"],
])("refuses %s through both context inputs", (_label, source, code) => {
  expect(verifyFragranceContext(profile, JSON.stringify(source))).toMatchObject({ ok: false, code });
  expect(verifyFragranceContext(profile, source as FragranceContextDocument)).toMatchObject({ ok: false, code });
});

it.each([
  ["top-level", '{"@context":{}, "@context":{"@version":1.1}}'],
  ["context version", '{"@context":{"@version":1.1,"@version":1.1}}'],
  ["escaped term", '{"@context":{"@version":1.1,"Fragrance":"urn:test:","\\u0046ragrance":"urn:test:"}}'],
])("refuses duplicate JSON members at %s", (_label, raw) => {
  expect(parseFragranceContext(raw)).toMatchObject({ ok: false, code: "invalid_context" });
});

it("preserves valid text and object context verification", () => {
  const document = { "@context": valid };
  expect(verifyFragranceContext(profile, document)).toEqual(
    verifyFragranceContext(profile, serialiseFragranceContext(document)),
  );
  expect(verifyFragranceContext(profile, document)).toMatchObject({ ok: true, termIris: mapping });
});
