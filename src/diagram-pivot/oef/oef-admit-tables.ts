// engram.sparx-bridge/0.1 — admission tables for the exchange dialect
// (lot O2, round 1): where each construct may appear, where a foreign
// extension point may be sealed, which constructs carry text, and the frozen
// metadata routes of erratum E3. Split from oef-admit.ts and
// oef-admit-metadata.ts at their counted-line ceilings.
import { METADATA_FIELDS, type PivotMetadataStatus } from "../metadata-fields.js";

/** Foreign markup is sealed only at a schema extension point of a
 * subject-bearing construct, never anywhere a writer puts it. */
export const EXTENSION_PARENTS: ReadonlySet<string> = new Set(["model", "element", "relationship", "diagram"]);
export const isExtensionParent = (parent: string): boolean => EXTENSION_PARENTS.has(parent);
/** The only constructs that carry character data; text anywhere else in the
 * admitted vocabulary would be silently dropped, so it refuses instead. */
export const TEXT_BEARING: ReadonlySet<string> = new Set(["name", "documentation", "value", "label"]);
export const isTextBearing = (name: string): boolean => TEXT_BEARING.has(name);

const CHILDREN = new Map<string, readonly string[]>([
  ["organizations", ["item"]], ["item", ["label", "item"]], ["views", ["diagrams"]],
  ["view", ["name", "documentation", "properties", "node", "connection"]],
  ["model", ["organizations", "views", "name", "documentation", "properties", "propertyDefinitions", "elements", "relationships", "diagrams", "element", "relationship", "diagram"]],
  ["elements", ["element"]], ["relationships", ["relationship"]], ["diagrams", ["diagram"]],
  ["element", ["name", "documentation", "properties"]], ["relationship", ["name", "documentation", "properties"]],
  ["diagram", ["name", "documentation", "properties", "node", "connection"]],
  ["node", ["node", "bounds", "style"]], ["connection", ["bendpoint", "style"]],
  ["properties", ["property"]], ["propertyDefinitions", ["propertyDefinition"]],
  ["propertyDefinition", ["name", "documentation", "properties"]], ["property", ["value"]],
]);
/** Contextual admission: a construct outside its parent's vocabulary is
 * content outside the closed inventory in that context, however lawful
 * the name is elsewhere. */
const VIEW_CHILDREN = new Map<string, readonly string[]>([
  ["model", ["name", "documentation", "properties", "propertyDefinitions", "organizations", "elements", "relationships", "views"]],
  ["diagrams", ["view"]], ["node", ["node", "style"]], ["style", ["fillColor", "lineColor"]],
]);
export function childAllowed(parent: string, name: string, views: boolean): boolean {
  return ((views ? VIEW_CHILDREN.get(parent) : undefined) ?? CHILDREN.get(parent) ?? []).includes(name);
}

// The older diagram vocabulary has optional bounds children and no occurrence type.
export function attributeAllowed(name: string, attr: string, views: boolean): boolean {
  if (name === "style" && attr === "fillColor") return !views;
  if (name === "node" && ["x", "y", "w", "h"].includes(attr)) return views;
  if ((name === "node" || name === "connection") && attr === "xsi:type") return views;
  return true;
}

/** The frozen route of one source key to one facet field (erratum E3). */
export const OEF_FIELD_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  alias: "alias", stereotype: "stereotype", status: "status", version: "version", phase: "phase",
  author: "author", created: "created", modified: "modified", keyword: "keywords",
  document: "documents", constraint: "constraints", requirement: "constraints",
});
/** The closed lifecycle enum of the facet: a tool status outside it is kept as
 * a tagged value under its original key, never coerced (§1). */
export const OEF_STATUSES: readonly PivotMetadataStatus[] = Object.freeze(["draft", "proposed", "approved", "active", "deprecated", "retired"]);
export const isMetadataField = (name: string): boolean => (METADATA_FIELDS as readonly string[]).includes(name);
