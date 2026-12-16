// A-M3 RED — element, relation and view metadata from the XMI dialect reaches
// the metadata facet with per-item provenance (NOTE-metadata-hover-r2 §5 row
// A-M3, erratum r3 E1/E3/E4): notes in every language, alias, stereotype,
// mapped status, lifecycle fields, keywords, definition-typed tagged values,
// documents and constraints, with language, definitionRef and valueKind intact
// and no tool identifier in any provenance ref.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiMetadata } from "../../src/diagram-pivot/xmi/xmi-map-metadata.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

const BYTES = enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="Payments">` +
  `<ownedComment xmi:type="uml:Comment" xmi:id="GUID-COMMENT" body="Model note" xml:lang="en"/>` +
  `</packagedElement></uml:Model>` +
  `<xmi:Extension extender="ea"><elements><element xmi:idref="GUID-C1" name="Payments">` +
  `<properties stereotype="ArchiMate_ApplicationComponent" alias="Payment hub" status="active"` +
  ` version="2.1" phase="build" author="ada" created="2024-01-02" modified="2024-03-04T05:06:07Z"` +
  ` keywords="core, payments"/>` +
  `<notes value="Composant de paiement" xml:lang="fr"/>` +
  `<tags><tag name="owner" value="Core team"/>` +
  `<tag name="revenue" value="12" definitionRef="prop-revenue" valueKind="quantity"/>` +
  `<tag name="label" value="Paiements" xml:lang="fr"/></tags>` +
  `<documents><document title="Runbook" reference="https://example.org/runbook"/></documents>` +
  `<constraints><constraint kind="requirement" text="p95 under 50 ms"/></constraints>` +
  `</element></elements><diagrams><diagram xmi:id="GUID-D1" name="Landscape" type="ArchiMate">` +
  `<properties status="landscape" alias="Layer"/>` +
  `<tags><tag name="sheet" value="drawn"/></tags>` +
  `</diagram></diagrams></xmi:Extension></xmi:XMI>`,
);

const subject = (kind: string, key: string): string => `${kind}/${key.replaceAll("%", "%25").replaceAll("/", "%2F")}`;

function projected(result: XmiArchiResult) {
  if (result.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(result.diagnostics)}`);
  return result;
}

describe("Sparx XMI metadata projection (A-M3)", () => {
  const res = projected(projectXmiArchi(admitXmi(BYTES)));
  const entity = res.metadata.find((one) => one.subject === subject("entity", "model/packagedElement/1"));

  it("maps every element field with language, definitionRef and valueKind intact", () => {
    expect(entity?.kind).toBe("entity");
    expect(entity?.fields).toEqual({
      description: [{ lang: "en", text: "Model note" }, { lang: "fr", text: "Composant de paiement" }],
      alias: "Payment hub",
      stereotype: "ArchiMate_ApplicationComponent",
      status: "active",
      version: "2.1",
      phase: "build",
      author: "ada",
      created: "2024-01-02",
      modified: "2024-03-04T05:06:07Z",
      keywords: ["core", "payments"],
      taggedValues: [
        { key: "owner", value: "Core team" },
        { key: "revenue", value: "12", definitionRef: "prop-revenue", valueKind: "quantity" },
        { key: "label", value: "Paiements", lang: "fr" },
      ],
      documents: [{ title: "Runbook", reference: "https://example.org/runbook" }],
      constraints: [{ kind: "requirement", text: "p95 under 50 ms" }],
    });
  });

  it("records one tool-file provenance per present field and list item, never a tool identifier", () => {
    const provenance = entity?.provenance ?? {};
    expect(Object.keys(provenance).sort()).toEqual([
      "alias", "author", "constraints#requirement+p95 under 50 ms", "created", "description#en,0",
      "description#fr,0", "documents#Runbook+https://example.org/runbook", "keywords#core", "keywords#payments",
      "modified", "phase", "status", "stereotype", "taggedValues#label,fr,0", "taggedValues#owner,,0",
      "taggedValues#prop-revenue,,0", "version",
    ]);
    for (const record of Object.values(provenance)) {
      expect(record.origin).toBe("tool-file");
      expect(record.ref ?? "").not.toContain("GUID-");
    }
  });

  it("maps view metadata and keeps an unmapped status under its original key", () => {
    const view = res.metadata.find((one) => one.subject === subject("view", "view/0"));
    expect(view?.kind).toBe("view");
    expect(view?.fields).toEqual({
      alias: "Layer",
      taggedValues: [{ key: "status", value: "landscape" }, { key: "sheet", value: "drawn" }],
    });
    expect(Object.keys(view?.provenance ?? {}).sort())
      .toEqual(["alias", "taggedValues#sheet,,0", "taggedValues#status,,0"]);
  });

  const el = (name: string, attrs: Record<string, string>, children: XmlElement[] = []): XmlElement => ({
    name, namespaceURI: null, attributes: Object.entries(attrs).map(([k, v]) => ({ name: k, namespaceURI: null, value: v })), children,
  });

  it("r1_ handles scalar conflicts, rejects unnamed tags and incomplete documents, and fails closed in strict mode", () => {
    const conflict = projectXmiMetadata([{
      subject: "entity/e1", kind: "entity",
      parts: [
        { element: el("element", {}, [el("properties", { alias: "First" })]), ref: "ext[0]" },
        { element: el("element", {}, [el("properties", { alias: "Second" })]), ref: "ext[1]" },
      ],
    }]);
    expect(conflict.status).toBe("ok");
    if (conflict.status === "ok") {
      expect(conflict.entries).toEqual([]);
      expect((conflict as { diagnostics?: readonly { code: string }[] }).diagnostics?.some((d) => d.code === "codec-metadata-conflict")).toBe(true);
    }
    expect(projectXmiMetadata([{ subject: "entity/e1", kind: "entity", parts: [{ element: el("element", {}, [el("tags", {}, [el("tag", { value: "1" })])]), ref: "ext[0]" }] }]).status).toBe("refused");
    expect(projectXmiMetadata([{ subject: "entity/e1", kind: "entity", parts: [{ element: el("element", {}, [el("documents", {}, [el("document", { title: "Only" })])]), ref: "ext[0]" }] }]).status).toBe("refused");
    expect(projectXmiMetadata([{ subject: "entity/e1", kind: "entity", parts: [{ element: el("element", {}, [el("tags", {}, [el("tag", { name: "owner", value: "ops" })])]), ref: "ext[0]" }] }], { strict: true }).status).toBe("refused");
  });

  it("r1_ rejects invalid calendar dates into taggedValues", () => {
    const badDate = projected(projectXmiArchi(admitXmi(enc.encode(
      `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1"><xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
      `<uml:Model xmi:type="uml:Model" xmi:id="M" name="Root"><packagedElement xmi:type="uml:Class" xmi:id="C1" name="Pay"/></uml:Model>` +
      `<xmi:Extension extender="ea"><elements><element xmi:idref="C1"><properties stereotype="ArchiMate_ApplicationComponent" created="2024-02-31" modified="2023-02-29T10:00:00Z"/></element></elements></xmi:Extension></xmi:XMI>`,
    ))));
    expect(badDate.metadata[0]?.fields.created).toBeUndefined();
    expect(badDate.metadata[0]?.fields.modified).toBeUndefined();
    expect(badDate.metadata[0]?.fields.taggedValues).toEqual([
      { key: "created", value: "2024-02-31" },
      { key: "modified", value: "2023-02-29T10:00:00Z" },
    ]);
  });

  it("r3_ keeps a mappable scalar while preserving the candidate its own type rule rejects", () => {
    const mixed = projectXmiMetadata([{
      subject: "entity/e1", kind: "entity",
      parts: [
        { element: el("element", {}, [el("properties", { status: "active", created: "2024-01-02" })]), ref: "ext[0]" },
        { element: el("element", {}, [el("properties", { status: "landscape", created: "yesterday" })]), ref: "ext[1]" },
      ],
    }]);
    if (mixed.status !== "ok") throw new Error(JSON.stringify(mixed.diagnostics));
    expect(mixed.diagnostics).toEqual([]);
    expect(mixed.entries[0]?.fields).toEqual({ status: "active", created: "2024-01-02", taggedValues: [{ key: "status", value: "landscape" }, { key: "created", value: "yesterday" }] });
    expect(mixed.entries[0]?.provenance).toMatchObject({ status: { ref: "ext[0]/properties[0]/status" }, "taggedValues#status,,0": { ref: "ext[1]/properties[0]/status" } });
  });
});
