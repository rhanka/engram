// RED A-O2: the exchange file's metadata rows reach their facet target at admission.
// Each row of the frozen source-by-subject inventory (erratum E3) is witnessed
// here from a synthetic exchange file: notes per language on an element, a
// relation and a view, relation alias, view status (mapped and unmapped) and
// view tagged values, definition-typed properties on all three kinds with their
// `definitionRef`, `valueKind`, `lang` and `seq`, and the scalar rows. Nothing
// is dropped and nothing is silently merged: a row either reaches its target or
// refuses by name, so a removed route is detected by name. Export proof is O4's
// (plan §0: no earlier lot requires behaviour a later lot implements).
import { describe, expect, it } from "vitest";
import { OEF_INVENTORY } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import { OEF_FIELD_ROUTES } from "../../src/diagram-pivot/oef/oef-admit-metadata.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const ENCODER = new TextEncoder();
const doc = (body: string): string =>
  `<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m1" version="1">${body}</model>`;
const admit = (body: string, strict = false) => admitOef(ENCODER.encode(doc(body)), { strict });
const observed = (body: string, strict = false) => {
  const admitted = admit(body, strict);
  if (admitted.status !== "ok") throw new Error(`refused: ${JSON.stringify(admitted.diagnostics)}`);
  return admitted.observations;
};
const rowsOf = (entry: string, body: string) => observed(body).filter((one) => one.entry === entry);
const textsOf = (entry: string, body: string) => rowsOf(entry, body).map((one) => [one.target, one.text] as const);
const DEFINITIONS = `<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name>owner</name></propertyDefinition><propertyDefinition identifier="p2" type="enum"><name>alias</name></propertyDefinition></propertyDefinitions>`;
const NOTES = `<documentation xml:lang="fr">Une note</documentation><documentation xml:lang="fr">Deux</documentation><documentation xml:lang="en">A note</documentation>`;
const HOSTS = [`<element identifier="e1" xsi:type="BusinessActor">${NOTES}</element>`, `<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2">${NOTES}</relationship>`, `<diagram identifier="d1">${NOTES}</diagram>`];
const SCALARS = [
  ["version", "oef-version", "version"],
  ["phase", "oef-phase", "phase"],
  ["author", "oef-author", "author"],
  ["created", "oef-created", "created"],
  ["modified", "oef-modified", "modified"],
  ["keyword", "oef-keywords", "keywords"],
  ["document", "oef-documents", "documents"],
  ["constraint", "oef-constraints", "constraints"],
  ["requirement", "oef-requirements", "constraints"],
] as const;

describe("oef metadata admission (A-O2)", () => {
  it("keeps one row per metadata field, each naming its own target", () => {
    for (const entry of OEF_INVENTORY.filter((one) => one.form === "property")) {
      expect(OEF_FIELD_ROUTES[entry.construct], entry.construct).toBe(entry.target);
    }
    expect(OEF_FIELD_ROUTES).toMatchObject({ alias: "alias", status: "status", keyword: "keywords", requirement: "constraints" });
  });

  it("keeps notes in every language, in source order, per subject kind", () => {
    for (const host of HOSTS) {
      const notes = rowsOf("oef-documentation", host);
      expect(notes.map((one) => one.text)).toEqual(["Une note", "Deux", "A note"]);
      expect(notes.map((one) => [one.lang, one.seq])).toEqual([["fr", 0], ["fr", 1], ["en", 0]]);
      expect(notes.every((one) => one.target === "description" && one.handling === "projected")).toBe(true);
    }
  });

  it("routes the relation alias, the view status and the view tagged values", () => {
    expect(textsOf("oef-alias", `<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2"><properties><property key="alias" value="Short"/></properties></relationship>`)).toEqual([["alias", "Short"]]);
    expect(textsOf("oef-status", `<diagram identifier="d1"><properties><property key="status" value="active"/></properties></diagram>`)).toEqual([["status", "active"]]);
    expect(textsOf("oef-property", `<diagram identifier="d1"><properties><property key="status" value="in-review"/><property key="vendor" value="acme"/></properties></diagram>`)).toEqual([
      ["taggedValues", "in-review"],
      ["taggedValues", "acme"],
    ]);
  });

  it("keeps a definition-typed property on all three kinds with its definition, kind, language and sequence", () => {
    const typed = `<properties><property propertyDefinitionRef="p1"><value xml:lang="fr">a</value><value xml:lang="fr">b</value></property></properties>`;
    const hosts = [`<element identifier="e1" xsi:type="BusinessActor">${typed}</element>`, `<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2">${typed}</relationship>`, `<diagram identifier="d1">${typed}</diagram>`];
    for (const host of hosts) {
      const rows = rowsOf("oef-property", `${DEFINITIONS}${host}`);
      expect(rows.map((one) => [one.target, one.definitionRef, one.valueKind, one.lang, one.seq])).toEqual([
        ["taggedValues", "p1", "string", "fr", 0],
        ["taggedValues", "p1", "string", "fr", 1],
      ]);
    }
    const promoted = rowsOf("oef-alias", `${DEFINITIONS}<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2"><properties><property propertyDefinitionRef="p2"><value>Short</value></property></properties></relationship>`);
    expect(promoted.map((one) => [one.target, one.text, one.valueKind])).toEqual([["alias", "Short", "enum"]]);
  });

  it("routes the scalar rows from properties on a relation", () => {
    const properties = SCALARS.map(([key]) => `<property key="${key}" value="${key}-value"/>`).join("");
    const body = `<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2"><properties>${properties}</properties></relationship>`;
    for (const [key, entry, field] of SCALARS) {
      expect(textsOf(entry, body), key).toEqual([[field, `${key}-value`]]);
    }
  });

  it("refuses every unmapped tagged key by name in strict mode and keeps it otherwise", () => {
    const body = `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" value="a"/><property key="vendor" value="b"/></properties></element>`;
    expect(rowsOf("oef-property", body).map((one) => [one.target, one.text])).toEqual([["taggedValues", "a"], ["taggedValues", "b"]]);
    const strict = admit(body, true);
    expect(strict.status).toBe("refused");
    if (strict.status !== "refused") return;
    expect(strict.diagnostics.map((one) => one.code)).toEqual(["codec-metadata-tagged-unmapped", "codec-metadata-tagged-unmapped"]);
    for (const key of ["owner", "vendor"]) expect(strict.diagnostics.map((one) => one.message).join(" ")).toContain(key);
  });
});
