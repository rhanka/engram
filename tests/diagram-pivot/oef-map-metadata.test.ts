// RED A-O3: the exchange file's metadata rows reach their facet targets at
// projection (erratum E3 source-by-subject inventory, E1 per-language and
// per-definition identity): notes per language on element, relation and view,
// relation alias, view status mapped and unmapped, definition-typed properties
// on all three kinds keeping definitionRef/valueKind/lang/seq, scalar rows,
// documents and constraints. An unmapped tagged value kept as a typed property
// does not lower the fidelity class; a dropped one fails this lot. Promotion
// follows the pinned registry (NOTE section 1); conflicts follow MH2 (section 3).
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { PivotMetadataEntry } from "../../src/diagram-pivot/metadata-fields.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/", XSI = "http://www.w3.org/2001/XMLSchema-instance";
const enc = new TextEncoder(), EXPECT = { codec: "oef", version: "0.1.0" } as const;
const emptyState = (): CodecState => { const r = resolveSparxIds({ expect: EXPECT, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
const DEFS = `<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name>owner</name></propertyDefinition></propertyDefinitions>`;
const NOTES = `<documentation xml:lang="fr">Une note</documentation><documentation xml:lang="fr">Deux</documentation><documentation xml:lang="en">A note</documentation>`;
const TYPED = `<properties><property propertyDefinitionRef="p1"><value xml:lang="fr">a</value><value xml:lang="fr">b</value></property></properties>`;
const SCALARS = `<properties><property key="alias" value="Short"/><property key="version" value="1.0"/><property key="phase" value="p1"/><property key="author" value="Ada"/><property key="created" value="2024-01-02T03:04:05Z"/><property key="modified" value="2024-01-03T03:04:05Z"/><property key="keyword" value="alpha"/><property key="keyword" value="beta"/><property key="document" value="https://example.invalid/doc"/><property key="constraint" value="must"/><property key="requirement" value="shall"/></properties>`;
function body(vendor = true, extra = ""): string {
  return DEFS
    + `<element identifier="m-e1" xsi:type="BusinessActor"><name>Actor</name>${NOTES}${TYPED}<properties><property key="owner" value="acme-plain"/>${vendor ? `<property key="vendor" value="acme-vendor"/>` : ""}</properties></element>`
    + `<element identifier="m-e2" xsi:type="BusinessObject"><name>Object</name></element>`
    + `<relationship identifier="m-r1" xsi:type="Serving" source="m-e1" target="m-e2">${NOTES}${TYPED}${SCALARS}</relationship>`
    + `<diagram identifier="m-d1" viewpoint="Application"><name>Main</name>${NOTES}${TYPED}<properties><property key="status" value="active"/><property key="status" value="in-review"/><property key="stereotype" value="review-board"/></properties><node identifier="m-o1" elementRef="m-e1"/><node identifier="m-o2" elementRef="m-e2"/><connection identifier="m-c1" relationshipRef="m-r1" source="m-o1" target="m-o2"/></diagram>${extra}`;
}
const bytesOf = (text: string): Uint8Array => enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m-m1" version="1"><name>M</name>${text}</model>`);
const run = (text: string, options: Parameters<typeof projectOef>[1] = {}) => projectOef(bytesOf(text), { state: emptyState(), ...options });
const okRun = (text: string, options?: Parameters<typeof projectOef>[1]) => { const r = run(text, options); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
function entryOf(r: ReturnType<typeof okRun>, subject: string): PivotMetadataEntry {
  const found = (r.pivot.metadata ?? []).find((m) => m.subject === subject);
  if (!found) throw new Error(`no metadata entry for ${subject}: ${JSON.stringify(r.pivot.metadata)}`);
  return found;
}
const subjectsOf = (r: ReturnType<typeof okRun>) => ({
  entity: `entity/${r.pivot.elements[0]!.entity}`, relation: `relation/${r.pivot.relations[0]!.relation}`, view: `view/${r.pivot.views[0]!.view}`,
});

describe("oef metadata projection (A-O3)", () => {
  it("keeps notes in every language in source order on element, relation and view, with per-item provenance", () => {
    const text = body(), r = okRun(text), subs = subjectsOf(r), ref = digestOfPreimage(Array.from(bytesOf(text)));
    for (const subject of [subs.entity, subs.relation, subs.view]) {
      const entry = entryOf(r, subject);
      expect(entry.fields.description, subject).toEqual([{ lang: "en", text: "A note" }, { lang: "fr", text: "Une note" }, { lang: "fr", text: "Deux" }]); // E4 canonical order; per-language source order kept (fr seq 0,1)
      for (const key of ["description#fr,0", "description#fr,1", "description#en,0"]) expect(entry.provenance[key], key).toMatchObject({ origin: "tool-file", ref });
    }
  });

  it("keeps definition-typed properties on all three kinds with definition, kind, language and sequence", () => {
    const r = okRun(body()), subs = subjectsOf(r);
    for (const subject of [subs.entity, subs.relation, subs.view]) {
      const items = (entryOf(r, subject).fields.taggedValues ?? []).filter((t) => t.definitionRef === "p1");
      expect(items.map((t) => [t.key, t.valueKind, t.lang, t.value]), subject).toEqual([["owner", "string", "fr", "a"], ["owner", "string", "fr", "b"]]);
    }
    const view = entryOf(r, subs.view);
    expect(view.fields.status).toBe("active"); expect(view.fields.stereotype).toBe("review-board");
    expect((view.fields.taggedValues ?? []).filter((t) => t.key === "status")).toEqual([expect.objectContaining({ value: "in-review" })]);
  });

  it("routes the relation alias and scalar rows, documents and constraints to the facet", () => {
    const rel = entryOf(okRun(body()), subjectsOf(okRun(body())).relation);
    expect(rel.fields).toMatchObject({
      alias: "Short", version: "1.0", phase: "p1", author: "Ada", created: "2024-01-02T03:04:05Z", modified: "2024-01-03T03:04:05Z",
    });
    expect(rel.fields.keywords).toEqual(["alpha", "beta"]);
    expect(rel.fields.documents).toEqual([{ title: "", reference: "https://example.invalid/doc" }]);
    expect(rel.fields.constraints).toEqual([{ kind: "constraint", text: "must" }, { kind: "requirement", text: "shall" }]);
  });

  it("keeps an unmapped tagged value verbatim without lowering the class, and refuses it by name in strict mode", () => {
    const withVendor = okRun(body(true)), subs = subjectsOf(withVendor);
    expect(entryOf(withVendor, subs.entity).fields.taggedValues).toContainEqual(expect.objectContaining({ key: "vendor", value: "acme-vendor" }));
    expect(withVendor.fidelity).toBe(okRun(body(false)).fidelity);
    const strict = run(body(true), { strict: true });
    expect(strict.status).toBe("refused");
    if (strict.status !== "refused") return;
    expect(strict.diagnostics.map((d) => d.code)).toContain("codec-metadata-tagged-unmapped");
    expect(strict.diagnostics.map((d) => d.message).join(" ")).toContain("vendor");
  });

  it("promotes a registry-declared plain tagged value into attributes with attribute provenance", () => {
    const r = okRun(body(), { registry: [{ profile: "archimate@2", type: "business-actor", attributes: [{ name: "owner", kind: "text" }] }] });
    const actor = r.pivot.elements[0]!;
    expect(actor.attributes.owner).toBe("acme-plain");
    const entry = entryOf(r, `entity/${actor.entity}`);
    expect(entry.provenance["attributes.owner"]).toMatchObject({ origin: "tool-file" });
    expect((entry.fields.taggedValues ?? []).filter((t) => t.key === "owner" && t.definitionRef === undefined)).toEqual([]);
  });

  it("omits a tied scalar with exactly one conflict diagnostic instead of keeping either value", () => {
    const text = `<element identifier="m-e1" xsi:type="BusinessActor"><name>A</name><properties><property key="alias" value="One"/><property key="alias" value="Two"/></properties></element>`;
    const r = okRun(text);
    const entry = (r.pivot.metadata ?? []).find((m) => m.subject.startsWith("entity/"));
    expect(entry?.fields.alias).toBeUndefined();
    expect(r.diagnostics.filter((d) => d.code === "codec-metadata-conflict")).toHaveLength(1);
  });

  it("refuses a non-ISO date by name and model-level notes as subject-unresolved, never dropping either", () => {
    const badDate = run(`<relationship identifier="m-r1" xsi:type="Serving" source="m-e1" target="m-e2"><properties><property key="created" value="yesterday"/></properties></relationship><element identifier="m-e1" xsi:type="BusinessActor"/><element identifier="m-e2" xsi:type="BusinessObject"/>`);
    expect(badDate.status).toBe("refused");
    if (badDate.status === "refused") expect(badDate.diagnostics.map((d) => d.code)).toContain("codec-metadata-invalid-value");
    const atModel = run(`<documentation>orphan</documentation>`);
    expect(atModel.status).toBe("refused");
    if (atModel.status === "refused") expect(atModel.diagnostics.map((d) => d.code)).toContain("codec-metadata-subject-unresolved");
  });
});
