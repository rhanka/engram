import { grades } from "./evidence.js";
import { text } from "./e2-validation.js";
import {
  need, type ArchiveEntity, type ArchiveLink, type FieldDeclaration,
  type InventoryPin, type MaterializedOntology, type PredicateDeclaration,
} from "./archive-types.js";
import { byId, byText, digestText, inventoryKey, rows, safeText, shape, unique } from "./archive-validation.js";

function declarations<T extends FieldDeclaration>(values: unknown, relations: boolean): Map<string, T> {
  const result = rows(values) as T[];
  for (const declaration of result) {
    shape(declaration, relations ? "id fields roles" : "id fields");
    need(safeText(declaration.id));
    const fields = rows(declaration.fields);
    need(fields.every(field => safeText(field) && !["__proto__", "constructor", "prototype"].includes(field)));
    unique(fields);
    fields.sort(byText);
    if (relations) {
      const roles = rows(declaration.roles);
      need(roles.length >= 2);
      need(roles.every(safeText));
      unique(roles);
    }
  }
  unique(result.map(row => row.id));
  return new Map(result.sort(byId).map(row => [row.id, row]));
}

function checkFields(value: unknown, declared: readonly string[]): void {
  need(typeof value === "object" && value !== null && !Array.isArray(value));
  for (const [key, scalar] of Object.entries(value)) {
    need(declared.includes(key));
    need(scalar === null || typeof scalar === "boolean" || typeof scalar === "number"
      || typeof scalar === "string" && (scalar === "" || text(scalar)));
  }
}

export function ontologyPayload(value: unknown, pins: readonly InventoryPin[], fromArchive: boolean): MaterializedOntology {
  shape(value, "profile classes predicates entities links" + (fromArchive ? " aliases linkAlignments" : ""));
  need(safeText(value.profile));
  const classes = declarations<FieldDeclaration>(value.classes, false);
  const predicates = declarations<PredicateDeclaration>(value.predicates, true);
  const entities = rows(value.entities) as ArchiveEntity[];
  for (const entity of entities) {
    shape(entity, "id type label fields");
    need(safeText(entity.id));
    need(text(entity.label));
    const declaration = classes.get(entity.type);
    need(declaration);
    checkFields(entity.fields, declaration.fields);
  }
  unique(entities.map(row => row.id));
  const entityIds = new Set(entities.map(row => row.id));
  const authorized = new Set(pins.map(pin => inventoryKey(pin.source, pin.revision)));
  const links = rows(value.links) as ArchiveLink[];
  for (const link of links) {
    shape(link, "id type ends qualifiers grade evidence");
    need(safeText(link.id));
    need(link.grade === null || grades.includes(link.grade));
    const declaration = predicates.get(link.type);
    need(declaration);
    checkFields(link.qualifiers, declaration.fields);
    const ends = rows(link.ends) as ArchiveLink["ends"][number][];
    need(ends.length === declaration.roles.length);
    for (const [i, end] of ends.entries()) {
      shape(end, "role entity");
      need(end.role === declaration.roles[i]);
      need(entityIds.has(end.entity));
    }
    const evidence = rows(link.evidence) as ArchiveLink["evidence"][number][];
    for (const row of evidence) {
      shape(row, "id source revision field digest locator");
      need(safeText(row.id) && safeText(row.locator) && digestText(row.digest));
      need(authorized.has(inventoryKey(row.source, row.revision)));
      need(row.field === "assertion" || declaration.fields.includes(row.field));
    }
    unique(evidence.map(row => row.id));
    evidence.sort(byId);
  }
  unique(links.map(row => row.id));
  return { profile: value.profile, classes: [...classes.values()], predicates: [...predicates.values()],
    entities: entities.sort(byId), links: links.sort(byId) };
}
