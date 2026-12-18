import { decode, type Claim } from "./read.js";
import { identity, register } from "./workbook.js";
import type { EndMapping, TableMapping, TableObservation, TableResult, TableRule, WorkbookSnapshot } from "./types.js";

export type * from "./types.js";
type Entity = TableResult["entities"][string];
type Relation = TableResult["relations"][string];

function resolveEnds(
  claim: Claim, rule: Extract<TableRule, { kind: "relation" }>, references: [string, string],
  cells: TableObservation["cells"], namespace: string, entities: Map<string, Entity>, counts: Map<string, number>,
) {
  const { tab, key, issues } = claim;
  const nativeId = key.value;
  const [from, to] = references;
  function lookup(end: EndMapping, reference: string) {
    const id = identity(namespace, end.domain, "entity", reference);
    const entity = entities.get(id);
    const code = (counts.get(id) ?? 0) > 1 ? "ambiguous-end"
      : !entity ? "dangling-end" : entity.type !== end.type ? "wrong-end-type" : null;
    return { id, code } as const;
  }
  const left = lookup(rule.source, from);
  const right = lookup(rule.target, to);
  if (!left.code && !right.code) {
    return [{ role: rule.source.role, target: left.id }, { role: rule.target.role, target: right.id }];
  }
  // Check the inverse signature only to diagnose a reversal. Never flip an assertion.
  if (!lookup(rule.source, to).code && !lookup(rule.target, from).code) {
    issues.push({ code: "reversed-ends", tab, nativeId, cells: [cells.source!, cells.target!] });
  } else {
    if (left.code) issues.push({ code: left.code, tab, nativeId, cell: cells.source!, reference: from });
    if (right.code) issues.push({ code: right.code, tab, nativeId, cell: cells.target!, reference: to });
  }
  return undefined;
}

/**
 * Convert a pinned cache into native semantic buckets and an independent source index.
 * A mapped tab with valid headers must have unique integer row numbers in [1, 1048576].
 * An invalid coordinate refuses the whole workbook because evidence needs an unambiguous
 * address. Skipped tabs contribute row counts only. Cell errors quarantine individual rows.
 * Diagnostics follow tab name, row number and field order, with attributes sorted by name.
 */
export function adaptTables(mapping: TableMapping, snapshot: WorkbookSnapshot): TableResult {
  const { claims, counts, findings, inventory } = register(mapping, snapshot);
  const entities = new Map<string, Entity>();
  const relations = new Map<string, Relation>();
  const observations = new Map<string, TableObservation>();
  const { profile, namespace } = mapping;
  const { revision, digest } = snapshot;
  for (const kind of ["entity", "relation"] as const) {
    for (const claim of claims) {
      const { rule, tab, key, id, data, issues } = claim;
      if (rule.kind !== kind) continue;
      const nativeId = key.value;
      if (counts.get(id)! > 1) {
        issues.push({ code: "duplicate-key", tab, nativeId, cell: key.cell });
        continue;
      }
      const decoded = decode(claim);
      if (!decoded) continue;
      const { attributes, cells, rawScore, ends } = decoded;
      const record = { id, profile, type: rule.type, attributes };
      if (rule.kind === "entity") {
        entities.set(id, record);
      } else {
        const endpoints = resolveEnds(claim, rule, ends!, cells, namespace, entities, counts);
        if (!endpoints) continue;
        relations.set(id, { ...record, endpoints });
      }
      observations.set(id, { tab, revision, digest, row: data.row, nativeId, cells, rawScore });
      inventory.get(tab)!.accepted++;
    }
  }
  return {
    entities: Object.fromEntries(entities), relations: Object.fromEntries(relations),
    observations: Object.fromEntries(observations), inventory: Object.fromEntries(inventory),
    diagnostics: findings.flat(),
  };
}
