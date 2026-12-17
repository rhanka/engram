// engram.sparx-bridge/0.1 — the closed OEF inventory and its pins (lot O2).
// Design: PLAN-sparx-codec-lots-wonder.r2 §3.1 and ERRATUM-PLAN-sparx-r2.1 E2,
// with the metadata rows of NOTE-metadata-hover-r2 §5 row A-O2 and
// ERRATUM-metadata-hover-r3 E3. The inventory enumerates the exchange format's
// constructs and its concrete type vocabulary: one entry per `xsi:type` value
// the dialect admits (oef-types.ts), because a type outside the closed
// vocabulary is content outside the inventory, not a schema detail deferred
// to export validation (§3.1: every concrete type is in scope). Closure is
// two levels: every element name the codec reads is listed, and every
// attribute is listed for the element that carries it (`xml:lang` is the one
// attribute the format allows anywhere a language tag is allowed, so it is
// listed once). Pin faults, reconciliation and coverage live in
// oef-inventory-pins.ts (split at the counted-line ceiling, round 1).
//
// Handling is one of three for every construct — projected to the pivot, kept as
// a typed property, or kept as a hash-pinned document extension (§3.1). No entry
// is handling `refused`: refusal belongs to content the inventory does not name,
// never to a construct the inventory admits, and `coverageFaults` reports a
// refused in-scope construct as a fault.
//
// Pins, three of them (§3.1): the exact pinned version string, the digest of the
// schema as obtained, and the digest of the inventory itself. The inventory
// digest is a real SHA-256 over the table below, frozen as a literal, so a
// silent edit of the table fails `oef-inventory.test.ts` until the pin is
// re-recorded. The schema digest is an acquisition-time slot: this host holds
// neither the schema nor a network, so its value is null and the standing below
// can only be `draft` — an unmeasured, blank or placeholder pin never freezes
// the inventory and no completeness claim may rest on it. The reconciliation
// record is validated here and never authored here: a self-authored inventory
// proves nothing about itself (§0, no self-certification).
import { digestOfPreimage } from "../../ontology-guardian/canonical.js";
import { OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES } from "./oef-types.js";

export { coverageFaults, inventoryStanding } from "./oef-inventory-pins.js";
export type { InventoryStanding } from "./oef-inventory-pins.js";

export const OEF_INVENTORY_FORMAT = "engram.oef-inventory/0.1" as const;
/** The exchange dialect this inventory freezes (erratum E2 declared target). */
export const OEF_INVENTORY_NAMESPACE = "http://www.opengroup.org/xsd/archimate/3.0/" as const, OEF_INVENTORY_SCHEMA_VERSION = "3.1" as const;

export type OefPart = "model" | "view"; export type OefHandling = "projected" | "typed-property" | "extension"; export type OefForm = "element" | "attribute" | "property" | "extension" | "element-type" | "relationship-type" | "view-type";
export interface OefInventoryEntry { readonly id: string; readonly part: OefPart; readonly form: OefForm; readonly construct: string; readonly handling: OefHandling; readonly target: string; readonly repeats?: true; readonly required?: true; readonly onlyType?: string }
/** One admitted construct as observed in a file: its entry, its route and the
 * value the route carries. `seq` ranks repeated values of one definition or
 * language in source order (erratum E1), never across languages. */
export interface OefObservation { readonly entry: string; readonly target: string; readonly handling: OefHandling; readonly subject?: string; readonly key?: string; readonly text?: string; readonly lang?: string; readonly definitionRef?: string; readonly valueKind?: string; readonly seq?: number }
export interface OefInventoryPins { readonly format: typeof OEF_INVENTORY_FORMAT; readonly namespace: string; readonly schemaVersion: string; readonly schemaDigest: { readonly algorithm: "sha256"; readonly value: string | null }; readonly inventoryDigest: string }

type EntryFlags = { readonly repeats?: true; readonly required?: true; readonly onlyType?: string };
const REQ: EntryFlags = { required: true };
const E = (id: string, part: OefPart, form: OefForm, construct: string, handling: OefHandling, target: string, flags?: true | EntryFlags): OefInventoryEntry =>
  Object.freeze(flags === true ? { id, part, form, construct, handling, target, repeats: true } : flags ? { id, part, form, construct, handling, target, ...flags } : { id, part, form, construct, handling, target });

/** The closed inventory: every construct the codec reads, and its one route. */
export const OEF_INVENTORY: readonly OefInventoryEntry[] = Object.freeze([
  E("oef-model", "model", "element", "model", "projected", "document"),
  E("oef-model-identifier", "model", "attribute", "model/@identifier", "projected", "document.id", REQ),
  E("oef-model-version", "model", "attribute", "model/@version", "typed-property", "document.version"),
  E("oef-name", "model", "element", "name", "projected", "name"),
  E("oef-lang", "model", "attribute", "@xml:lang", "projected", "text.lang"),
  E("oef-documentation", "model", "element", "documentation", "projected", "description", true),
  E("oef-properties", "model", "element", "properties", "typed-property", "properties"),
  E("oef-property", "model", "element", "property", "typed-property", "taggedValues", true),
  E("oef-property-key", "model", "attribute", "property/@key", "typed-property", "taggedValues#key"),
  E("oef-property-ref", "model", "attribute", "property/@propertyDefinitionRef", "typed-property", "taggedValues#definitionRef"),
  E("oef-property-inline", "model", "attribute", "property/@value", "typed-property", "taggedValues#value"),
  E("oef-value", "model", "element", "value", "typed-property", "taggedValues#value", true),
  E("oef-property-definitions", "model", "element", "propertyDefinitions", "typed-property", "propertyDefinitions"),
  E("oef-property-definition", "model", "element", "propertyDefinition", "typed-property", "propertyDefinitions", true),
  E("oef-property-definition-id", "model", "attribute", "propertyDefinition/@identifier", "typed-property", "taggedValues#definitionRef", REQ),
  E("oef-property-definition-type", "model", "attribute", "propertyDefinition/@type", "typed-property", "taggedValues#valueKind", REQ),
  E("oef-elements", "model", "element", "elements", "projected", "elements"),
  E("oef-relationships", "model", "element", "relationships", "projected", "relations"),
  E("oef-element", "model", "element", "element", "projected", "elements", true),
  E("oef-element-identifier", "model", "attribute", "element/@identifier", "projected", "elements#id", REQ),
  E("oef-element-type", "model", "attribute", "element/@xsi:type", "projected", "elements#type", REQ),
  E("oef-relationship", "model", "element", "relationship", "projected", "relations", true),
  E("oef-relationship-identifier", "model", "attribute", "relationship/@identifier", "projected", "relations#id", REQ),
  E("oef-relationship-type", "model", "attribute", "relationship/@xsi:type", "projected", "relations#type", REQ),
  E("oef-relationship-source", "model", "attribute", "relationship/@source", "projected", "relations#from", REQ),
  E("oef-relationship-target", "model", "attribute", "relationship/@target", "projected", "relations#to", REQ),
  E("oef-relationship-access", "model", "attribute", "relationship/@accessType", "projected", "relations#accessType", { onlyType: "Access" }),
  E("oef-extension", "model", "extension", "extension", "extension", "document.extensions"),
  E("oef-alias", "model", "property", "alias", "projected", "alias"),
  E("oef-stereotype", "model", "property", "stereotype", "projected", "stereotype"),
  E("oef-status", "model", "property", "status", "projected", "status"),
  E("oef-version", "model", "property", "version", "projected", "version"),
  E("oef-phase", "model", "property", "phase", "projected", "phase"),
  E("oef-author", "model", "property", "author", "projected", "author"),
  E("oef-created", "model", "property", "created", "projected", "created"),
  E("oef-modified", "model", "property", "modified", "projected", "modified"),
  E("oef-keywords", "model", "property", "keyword", "projected", "keywords"),
  E("oef-documents", "model", "property", "document", "projected", "documents"),
  E("oef-constraints", "model", "property", "constraint", "projected", "constraints"),
  E("oef-requirements", "model", "property", "requirement", "projected", "constraints"),
  E("oef-model-schema-location", "model", "attribute", "model/@xsi:schemaLocation", "typed-property", "document.schemaLocation"),
  E("oef-organizations", "model", "element", "organizations", "typed-property", "document.organizations"),
  E("oef-item", "model", "element", "item", "typed-property", "document.organizations.items", true),
  E("oef-item-ref", "model", "attribute", "item/@identifierRef", "typed-property", "document.organizations.reference"),
  E("oef-label", "model", "element", "label", "typed-property", "document.organizations.label", true),
  E("oef-views", "view", "element", "views", "projected", "views"),
  E("oef-view", "view", "element", "view", "projected", "views", true),
  E("oef-view-identifier", "view", "attribute", "view/@identifier", "projected", "views#id", REQ),
  E("oef-view-type", "view", "attribute", "view/@xsi:type", "projected", "views", REQ),
  E("oef-node-type", "view", "attribute", "node/@xsi:type", "projected", "occurrences", REQ),
  E("oef-connection-type", "view", "attribute", "connection/@xsi:type", "projected", "edges", REQ),
  E("oef-view-Diagram", "view", "view-type", "view/Diagram", "projected", "views"),
  E("oef-node-Element", "view", "view-type", "node/Element", "projected", "occurrences"),
  E("oef-connection-Relationship", "view", "view-type", "connection/Relationship", "projected", "edges"),
  E("oef-node-x", "view", "attribute", "node/@x", "projected", "placement.box.x", REQ),
  E("oef-node-y", "view", "attribute", "node/@y", "projected", "placement.box.y", REQ),
  E("oef-node-w", "view", "attribute", "node/@w", "projected", "placement.box.width", REQ),
  E("oef-node-h", "view", "attribute", "node/@h", "projected", "placement.box.height", REQ),
  ...["fillColor", "lineColor"].flatMap(color => [
    E(`oef-${color}`, "view", "element", color, "typed-property", `geometry.style.${color}`),
    ...["r", "g", "b"].map(channel => E(`oef-${color}-${channel}`, "view", "attribute", `${color}/@${channel}`, "typed-property", `geometry.style.${color}.${channel}`, REQ)),
  ]),
  E("oef-diagrams", "view", "element", "diagrams", "projected", "views"),
  E("oef-diagram", "view", "element", "diagram", "projected", "views"),
  E("oef-diagram-identifier", "view", "attribute", "diagram/@identifier", "projected", "views#id", REQ),
  E("oef-diagram-viewpoint", "view", "attribute", "diagram/@viewpoint", "projected", "views#viewpoint"),
  E("oef-node", "view", "element", "node", "projected", "occurrences", true),
  E("oef-node-identifier", "view", "attribute", "node/@identifier", "projected", "occurrences#occurrence", REQ),
  E("oef-node-ref", "view", "attribute", "node/@elementRef", "projected", "occurrences#entity", REQ),
  E("oef-connection", "view", "element", "connection", "projected", "edges", true),
  E("oef-connection-identifier", "view", "attribute", "connection/@identifier", "projected", "edges#occurrence", REQ),
  E("oef-connection-ref", "view", "attribute", "connection/@relationshipRef", "projected", "edges#relation", REQ),
  E("oef-connection-source", "view", "attribute", "connection/@source", "projected", "edges#from", REQ),
  E("oef-connection-target", "view", "attribute", "connection/@target", "projected", "edges#to", REQ),
  E("oef-style", "view", "element", "style", "typed-property", "geometry.style"),
  E("oef-style-fill", "view", "attribute", "style/@fillColor", "typed-property", "geometry.style.fillColor"),
  E("oef-bounds", "view", "element", "bounds", "projected", "placement.box"),
  E("oef-bounds-x", "view", "attribute", "bounds/@x", "projected", "placement.box.x", REQ),
  E("oef-bounds-y", "view", "attribute", "bounds/@y", "projected", "placement.box.y", REQ),
  E("oef-bounds-width", "view", "attribute", "bounds/@width", "projected", "placement.box.width", REQ),
  E("oef-bounds-height", "view", "attribute", "bounds/@height", "projected", "placement.box.height", REQ),
  E("oef-bendpoint", "view", "element", "bendpoint", "projected", "placement.waypoints", true),
  E("oef-bendpoint-x", "view", "attribute", "bendpoint/@x", "projected", "placement.waypoints.x", REQ),
  E("oef-bendpoint-y", "view", "attribute", "bendpoint/@y", "projected", "placement.waypoints.y", REQ),
  ...OEF_ELEMENT_TYPES.map((name) => E(`oef-element-type-${name}`, "model", "element-type", name, "projected", "elements#type")),
  ...OEF_RELATIONSHIP_TYPES.map((name) => E(`oef-relationship-type-${name}`, "model", "relationship-type", name, "projected", "relations#type")),
]);

const BY_KEY = new Map(OEF_INVENTORY.map((one) => [`${one.form}:${one.construct}`, one] as const));
const REQUIRED_ATTRS = new Map<string, string[]>();
for (const one of OEF_INVENTORY) {
  if (one.form !== "attribute" || one.required !== true) continue;
  const cut = one.construct.indexOf("/@");
  if (cut < 0) continue;
  const el = one.construct.slice(0, cut), attr = one.construct.slice(cut + 2);
  const list = REQUIRED_ATTRS.get(el) ?? [];
  list.push(attr);
  REQUIRED_ATTRS.set(el, list);
}
/** The entry a construct names, or `undefined` for content outside the closed
 * inventory. Attributes are addressed as `<element>/@<attribute>`. */
export function entryFor(form: OefForm, construct: string): OefInventoryEntry | undefined { return BY_KEY.get(`${form}:${construct}`); }
/** Required attribute names declared in the frozen inventory for `element`. */
export function requiredAttributesOf(element: string): readonly string[] { return REQUIRED_ATTRS.get(element) ?? []; }
/** SHA-256 over the inventory table's RFC 8785 canonical bytes. */
export function inventoryDigestOf(entries: readonly OefInventoryEntry[]): string { return digestOfPreimage([OEF_INVENTORY_FORMAT, entries.map((one) => [one.id, one.part, one.form, one.construct, one.handling, one.target, one.repeats === true, one.required === true, one.onlyType ?? null])]); }
export const OEF_INVENTORY_PINS: OefInventoryPins = Object.freeze({
  format: OEF_INVENTORY_FORMAT, namespace: OEF_INVENTORY_NAMESPACE, schemaVersion: OEF_INVENTORY_SCHEMA_VERSION, schemaDigest: Object.freeze({ algorithm: "sha256", value: null }),
  inventoryDigest: "520c3a7b4342e23e6a04d8732c4327746440126c7d035e896ee6bd58288d6a99",
});
