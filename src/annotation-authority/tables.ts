import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { readRegistryRows } from "../profile-registry.js";
import type { AnnotationAuthorityProfile } from "./profile.js";
import { areaAncestors, containsPeriod, coversList, day, type Area, type Grant, type Right,
  type RightsSnapshot, type SourceEdition } from "./scope.js";
import { cell, grantRow, required, rightRow, sourceRow, type Row } from "./table-rows.js";

type TableName = keyof AnnotationAuthorityProfile["tables"];
type TableRows = Partial<Record<TableName, readonly Row[]>>;
export type AuthorityTables = { snapshot: RightsSnapshot; sources: SourceEdition[]; grants: Grant[] };

function byId<T extends { id: string }>(items: T[]): T[] {
  items.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (items.some((item, index) => index > 0 && item.id === items[index - 1]?.id)) {
    throw new Error("Duplicate annotation authority table id");
  }
  return items;
}

function validateRight(areas: Area[], rights: Right[], right: Right): void {
  areaAncestors(areas, right.area);
  const visited = new Set([right.id]);
  let child = right;
  while (child.via !== null) {
    const parent = rights.find(candidate => candidate.id === child.via);
    if (!parent || visited.has(parent.id) || !child.basis
      || !areaAncestors(areas, child.area).includes(parent.area)
      || !containsPeriod(parent.period, child.period)
      || !coversList(parent.questions, child.questions) || !coversList(parent.about, child.about)) {
      throw new Error(`Invalid delegated right ${right.id}`);
    }
    visited.add(parent.id);
    child = parent;
  }
}

export function validRightsSnapshot(snapshot: RightsSnapshot): boolean {
  try {
    const { areas, rights } = snapshot;
    const root = rights.find(right => right.id === "root");
    if (!root || root.questions !== "all" || root.about !== "all" || root.via !== null || root.basis !== null
      || root.period.from !== null || root.period.to !== null
      || new Set(areas.map(area => area.id)).size !== areas.length
      || new Set(rights.map(right => right.id)).size !== rights.length) return false;
    for (const area of areas) {
      if (typeof area.id !== "string" || areaAncestors(areas, area.id).at(-1) !== root.area) return false;
    }
    const stringList = (value: unknown) => value === "all" || Array.isArray(value) && value.length > 0
      && value.every(item => typeof item === "string" && item.trim());
    for (const right of rights) {
      const { from, to } = right.period;
      if (typeof right.id !== "string" || typeof right.function !== "string" || !right.function.trim()
        || !stringList(right.questions) || !stringList(right.about)
        || from !== null && !day(from) || to !== null && !day(to) || from !== null && to !== null && from > to
        || right.via !== null && (!right.basis?.citation.source_file?.trim() || !right.basis.citation.quote?.trim()
          || !["stated", "interpreted"].includes(right.basis.reading))) return false;
      validateRight(areas, rights, right);
    }
    return digestOfPreimage({ areas, rights }) === snapshot.digest;
  } catch {
    return false;
  }
}

export function buildAuthorityTables(root: AnnotationAuthorityProfile["root"], rows: TableRows): AuthorityTables {
  const areas = (rows.areas ?? []).map(row => ({
    id: required(row, "id"), parent: cell(row, "parent"), name: cell(row, "name") ?? required(row, "id"),
  }));
  if (!areas.some(area => area.id === root.area)) areas.push({ id: root.area, parent: null, name: root.area });
  byId(areas);
  for (const area of areas) {
    if (areaAncestors(areas, area.id).at(-1) !== root.area) throw new Error(`Area outside root: ${area.id}`);
  }
  const rights = byId<Right>([
    { id: "root", function: root.function, questions: "all", about: "all", area: root.area,
      period: { from: null, to: null }, via: null, basis: null },
    ...(rows.rights ?? []).map(rightRow),
  ]);
  for (const right of rights) validateRight(areas, rights, right);
  const sources = byId((rows.sources ?? []).map(sourceRow));
  const grants = byId((rows.grants ?? []).map(grantRow));
  for (const source of sources) {
    if (source.area !== null) areaAncestors(areas, source.area);
    if (source.replaces && (!source.effective || !sources.some(other => other.id === source.replaces))) {
      throw new Error(`Invalid source replacement ${source.id}`);
    }
  }
  for (const grant of grants) areaAncestors(areas, grant.area);
  const snapshot = { areas, rights, digest: digestOfPreimage({ areas, rights }) };
  return { snapshot, sources, grants };
}

export function loadAuthorityTables(
  profile: AnnotationAuthorityProfile,
  registrySources: Readonly<Record<string, string>>,
): AuthorityTables {
  const rows: TableRows = {};
  for (const [key, name] of Object.entries(profile.tables) as [TableName, string][]) {
    const path = Object.hasOwn(registrySources, name) ? registrySources[name] : undefined;
    if (!path) throw new Error(`Annotation authority table ${name} is not configured in inputs.registries`);
    rows[key] = readRegistryRows(path).rows;
  }
  return buildAuthorityTables(profile.root, rows);
}
