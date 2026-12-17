// engram.sparx-bridge/0.1 — individual per-construct OEF import and export
// discriminators (lot O5 helper, plan §0, §3.1). One minimal targeted OEF
// document per closed inventory entry (independent discriminators, never
// substituted by one mega-fixture's seen set). Each entry executes its own
// import check (admitOef) and export round-trip check (projectOef ->
// writeOefProjection -> admitOef) and counts successful results only.
import type { CodecState } from "../port.js";
import { resolveSparxIds } from "../sparx-ids.js";
import { admitOef } from "./oef-admit.js";
import { OEF_NAMESPACE } from "./oef-detect.js";
import { OEF_INVENTORY, type OefInventoryEntry } from "./oef-inventory.js";
import { projectOef } from "./oef-map.js";
import { writeOefProjection } from "./oef-write.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance", EXT = "urn:sparx:ext:sheet", enc = new TextEncoder();
const doc = (body: string, extra = ""): Uint8Array => enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}"${extra} identifier="c-m" version="1"><name>M</name>${body}</model>`);
const el = (type = "Node", inner = "", id = "c-e0"): string => `<element identifier="${id}" xsi:type="${type}"><name>E</name>${inner}</element>`;
const els = (inner: string): string => `<elements>${inner}</elements>`;
const rel = (type: string, extra = ""): string => `${els(el("Node", "", "c-e0") + el("Node", "", "c-e1"))}<relationships><relationship identifier="c-r0" xsi:type="${type}" source="c-e0" target="c-e1"${extra}/></relationships>`;
const dia = (nodeInner = "", connInner = ""): string => `${rel("Serving")}<diagrams><diagram identifier="c-d0" viewpoint="Application"><name>D</name><node identifier="c-n0" elementRef="c-e0">${nodeInner}</node><node identifier="c-n1" elementRef="c-e1"/>${connInner}</diagram></diagrams>`;
const propDoc = (key: string, value: string): Uint8Array => doc(els(el("Node", `<properties><property key="${key}" value="${value}"/></properties>`)));
const defDoc = (): Uint8Array => doc(`<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name xml:lang="en">owner</name></propertyDefinition></propertyDefinitions>${els(el("Node", `<properties><property propertyDefinitionRef="p1"><value xml:lang="fr">a</value></property></properties>`))}`);

const META_PROP: Readonly<Record<string, readonly [string, string]>> = {
  "oef-alias": ["alias", "A"], "oef-stereotype": ["stereotype", "S"], "oef-status": ["status", "active"],
  "oef-version": ["version", "1"], "oef-phase": ["phase", "P"], "oef-author": ["author", "Ada"],
  "oef-created": ["created", "2024-01-02T03:04:05Z"], "oef-modified": ["modified", "2024-01-03T03:04:05Z"],
  "oef-keywords": ["keyword", "k"], "oef-documents": ["document", "https://example.invalid/d"],
  "oef-constraints": ["constraint", "c"], "oef-requirements": ["requirement", "r"],
};

function xmlForEntry(entry: OefInventoryEntry): Uint8Array {
  const id = entry.id;
  if (id === "oef-model-schema-location") return doc(els(el()), ` xsi:schemaLocation="${OEF_NAMESPACE} archimate3_Diagram.xsd"`);
  if (["oef-organizations", "oef-item", "oef-item-ref", "oef-label"].includes(id)) {
    const item = id === "oef-label" ? '<item><label>F</label><item identifierRef="c-e0"/></item>' : '<item identifierRef="c-e0"/>';
    return doc(els(el()) + `<organizations>${item}</organizations>`);
  }
  if (/^oef-(views?$|view-|node-(type|Element|x|y|w|h)$|connection-(type|Relationship)$|fillColor|lineColor)/.test(id)) {
    const color = id.startsWith("oef-fillColor") ? "fillColor" : id.startsWith("oef-lineColor") ? "lineColor" : undefined;
    const style = color ? `<style><${color} r="1" g="2" b="3"/></style>` : "";
    const edge = color || id.startsWith("oef-connection");
    const node = (i: number) => `<node identifier="n${i}" elementRef="c-e${i}" xsi:type="Element" x="0" y="1" w="40" h="20"/>`;
    const content = edge ? node(0) + node(1) + `<connection identifier="c" source="n0" target="n1" relationshipRef="c-r0" xsi:type="Relationship">${style}</connection>`
      : id.startsWith("oef-node") ? node(0) : "";
    return doc((edge ? rel("Serving") : els(el())) + `<views><diagrams><view identifier="d" xsi:type="Diagram"><name>D</name>${content}</view></diagrams></views>`);
  }
  if (id.startsWith("oef-element-type-")) return doc(els(el(entry.construct)));
  if (id.startsWith("oef-relationship-type-")) return doc(rel(entry.construct, entry.construct === "Access" ? ` accessType="Read"` : ""));
  if (Object.hasOwn(META_PROP, id)) { const [k, v] = META_PROP[id]!; return propDoc(k, v); }
  if (id === "oef-model" || id === "oef-model-identifier" || id === "oef-model-version" || id === "oef-name") return doc(els(el()));
  if (id === "oef-lang") return enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="c-m" version="1"><name xml:lang="fr">M</name>${els(el())}</model>`);
  if (id === "oef-documentation") return doc(els(el("Node", `<documentation xml:lang="en">Note</documentation>`)));
  if (id === "oef-properties" || id === "oef-property" || id === "oef-property-key" || id === "oef-property-inline") return propDoc("vendor", "v");
  if (id === "oef-property-ref" || id === "oef-value" || id.startsWith("oef-property-definition")) return defDoc();
  if (id === "oef-elements" || id === "oef-element" || id === "oef-element-identifier" || id === "oef-element-type") return doc(els(el()));
  if (id === "oef-relationships" || id === "oef-relationship" || id === "oef-relationship-identifier" || id === "oef-relationship-type" || id === "oef-relationship-source" || id === "oef-relationship-target") return doc(rel("Serving"));
  if (id === "oef-relationship-access") return doc(rel("Access", ` accessType="Read"`));
  if (id === "oef-extension") return doc(`${els(el())}<ext:sheet ext:row="1"/>`, ` xmlns:ext="${EXT}"`);
  if (id === "oef-style" || id === "oef-style-fill") return doc(dia(`<style fillColor="#000"/>`));
  if (id.startsWith("oef-bounds")) return doc(dia(`<bounds x="0" y="0" width="10" height="10"/>`));
  if (id.startsWith("oef-bendpoint")) return doc(dia("", `<connection identifier="c-c0" relationshipRef="c-r0" source="c-n0" target="c-n1"><bendpoint x="1" y="2"/></connection>`));
  if (id.startsWith("oef-connection")) return doc(dia("", `<connection identifier="c-c0" relationshipRef="c-r0" source="c-n0" target="c-n1"/>`));
  return doc(dia());
}

export interface OefConstructDiscriminator { readonly id: string; readonly xml: Uint8Array }

/** One minimal targeted discriminator per inventory entry (entries). */
export const OEF_CONSTRUCT_DISCRIMINATORS: readonly OefConstructDiscriminator[] = Object.freeze(
  OEF_INVENTORY.map((entry) => Object.freeze({ id: entry.id, xml: xmlForEntry(entry) })),
);

/** Executes one entry's import discriminator; returns true only if admitted with `entry.id` observed. */
export function runOefImportDiscriminator(entry: OefConstructDiscriminator): boolean {
  const admitted = admitOef(entry.xml);
  return admitted.status === "ok" && admitted.seen.includes(entry.id);
}

/** Executes one entry's export discriminator; returns true only if projected, exported, and re-admitted with `entry.id`. */
export function runOefExportDiscriminator(entry: OefConstructDiscriminator, state: CodecState): boolean {
  const proj = projectOef(entry.xml, { state });
  if (proj.status !== "ok") return false;
  const written = writeOefProjection(proj);
  if (written.status !== "ok") return false;
  const reAdmitted = admitOef(written.bytes);
  return reAdmitted.status === "ok" && reAdmitted.seen.includes(entry.id);
}

export interface OefPerConstructMeasurement {
  readonly importCases: readonly string[];
  readonly exportCases: readonly string[];
  readonly importExecuted: number;
  readonly exportExecuted: number;
}

/** Executes every per-entry import and export discriminator individually and counts successful results only. */
export function measureOefPerConstruct(
  importList: readonly OefConstructDiscriminator[] = OEF_CONSTRUCT_DISCRIMINATORS,
  exportList: readonly OefConstructDiscriminator[] = OEF_CONSTRUCT_DISCRIMINATORS,
): OefPerConstructMeasurement {
  const init = resolveSparxIds({ expect: { codec: "oef", version: "0.1.0" }, presented: [] });
  const importCases: string[] = [], exportCases: string[] = [];
  for (const entry of importList) if (runOefImportDiscriminator(entry)) importCases.push(entry.id);
  if (init.status === "ok") {
    for (const entry of exportList) if (runOefExportDiscriminator(entry, init.state)) exportCases.push(entry.id);
  }
  return Object.freeze({
    importCases: Object.freeze(importCases),
    exportCases: Object.freeze(exportCases),
    importExecuted: importList.length,
    exportExecuted: init.status === "ok" ? exportList.length : 0,
  });
}
