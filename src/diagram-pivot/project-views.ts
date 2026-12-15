// engram.diagram-pivot/0.1.0 — the view block of a projection (P2).
// One view per `viewDocument`: both refs on every item (the entity or relation
// key, and the drawn occurrence), and the nesting parent the view's groups
// declare. Nothing is read from geometry: it is presentation, not model (r2 F2).
import type { PivotView, PivotViewEdge, PivotViewEdgeEnd, PivotViewNode } from "./contract-fields.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import type { ProjectionInput } from "./project-input.js";
import { checkKey, nonBlankField, resolvedRef, sortedKeys } from "./project-shared.js";
import { checkNestingTree, resolveNestedBy, zonesOf } from "./project-nesting.js";
import type { TraceLog } from "./project-trace.js";
import type { TraceSegment } from "./project-leaves.js";

const VIEW: TraceSegment[] = ["viewDocument"];

function parentOf(
  input: ProjectionInput,
  record: Record<string, unknown>,
  path: string,
  at: readonly TraceSegment[],
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
  key: string,
): string | undefined {
  let grouped: string | undefined;
  const group = record.group;
  if (group !== undefined) {
    if (!nonBlankField(group, join(path, "group"), diagnostics)) return undefined;
    const holder = input.groups[group];
    if (!isRecord(holder)) { diagnostics.push(invalid(join("viewDocument.groups", group), "a group is an object")); return undefined; }
    if (!nonBlankField(holder.occurrence, join(join("viewDocument.groups", group), "occurrence"), diagnostics)) return undefined;
    grouped = log.copy(at, [...VIEW, "groups", group, "occurrence"], holder.occurrence);
  }
  if (record.parent === undefined) return grouped;
  if (!nonBlankField(record.parent, join(path, "parent"), diagnostics)) return undefined;
  if (grouped !== undefined) {
    if (grouped !== record.parent) diagnostics.push({ kind: "refused", code: "codec-nesting-invalid-tree", message: `occurrence declares two parents: ${grouped} and ${record.parent}`, path: join(path, "parent") });
    return grouped;
  }
  return log.copy(at, [...VIEW, "entityOccurrences", key, "parent"], record.parent);
}

/** Reads `groups[].collapsed` where a group binds this occurrence as its holder (r1 §4). */
function collapsedOf(input: ProjectionInput, log: TraceLog, diagnostics: CodecDiagnostic[], nodeAt: readonly TraceSegment[], key: string): true | undefined {
  let yes: string | undefined; let no = false;
  for (const gid of sortedKeys(input.groups)) {
    const holder = input.groups[gid]; if (!isRecord(holder) || holder.occurrence !== key) continue;
    if (holder.collapsed !== undefined && typeof holder.collapsed !== "boolean") { diagnostics.push(invalid(join(join("viewDocument.groups", gid), "collapsed"), "collapsed is a boolean when present")); continue; }
    if (holder.collapsed === true) yes ??= gid; else if (holder.collapsed === false) no = true;
  }
  if (yes !== undefined && no) { diagnostics.push(invalid(join("viewDocument.groups", yes), `groups binding ${key} disagree on collapsed`)); return undefined; }
  return yes === undefined ? undefined : log.copy([...nodeAt, "collapsed"], [...VIEW, "groups", yes, "collapsed"], true as const);
}

function nodesOf(
  input: ProjectionInput,
  at: readonly TraceSegment[],
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
): readonly PivotViewNode[] {
  const nodes: PivotViewNode[] = [];
  for (const key of sortedKeys(input.entityOccurrences)) {
    const record = input.entityOccurrences[key];
    const path = join("viewDocument.entityOccurrences", key);
    if (!isRecord(record)) {
      diagnostics.push(invalid(path, "an occurrence is an object"));
      continue;
    }
    if (!checkKey(key, record, path, diagnostics)) continue;
    if (!resolvedRef(record.entity, input.entities, join(path, "entity"), diagnostics)) continue;
    const nodeAt: TraceSegment[] = [...at, nodes.length];
    const from: TraceSegment[] = [...VIEW, "entityOccurrences", key];
    const parent = parentOf(input, record, path, [...nodeAt, "parent"], log, diagnostics, key);
    const nestedBy = parent === undefined ? undefined : resolveNestedBy(input, log, diagnostics, [...nodeAt, "nestedBy"], key, record, parent);
    const collapsed = collapsedOf(input, log, diagnostics, nodeAt, key);
    nodes.push({
      occurrence: log.copy([...nodeAt, "occurrence"], [...from, "id"], key),
      entity: log.copy([...nodeAt, "entity"], [...from, "entity"], record.entity),
      ...(parent === undefined ? {} : { parent }),
      ...(nestedBy === undefined ? {} : { nestedBy }),
      ...(collapsed === undefined ? {} : { collapsed }),
    });
  }
  if (nodes.length === 0) log.empty(at, [...VIEW, "entityOccurrences"]);
  return nodes;
}

function edgesOf(
  input: ProjectionInput,
  at: readonly TraceSegment[],
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
): readonly PivotViewEdge[] {
  const edges: PivotViewEdge[] = [];
  for (const key of sortedKeys(input.relationOccurrences)) {
    const record = input.relationOccurrences[key];
    const path = join("viewDocument.relationOccurrences", key);
    if (!isRecord(record)) {
      diagnostics.push(invalid(path, "a relation occurrence is an object"));
      continue;
    }
    if (!checkKey(key, record, path, diagnostics)) continue;
    if (Object.hasOwn(input.entityOccurrences, key)) {
      diagnostics.push({
        kind: "refused",
        code: "codec-key-collision",
        message: "node and edge occurrences must have distinct ids",
        path: join(path, "id"),
      });
      continue;
    }
    if (!resolvedRef(record.relation, input.relations, join(path, "relation"), diagnostics)) continue;
    const endpoints = record.endpoints;
    if (!Array.isArray(endpoints) || endpoints.length !== 2) {
      diagnostics.push(invalid(
        join(path, "endpoints"),
        `engram.diagram-pivot/0.1.0 holds a drawn relation with two ends; ${
          Array.isArray(endpoints) ? endpoints.length : "none"
        } are refused, never flattened`,
      ));
      continue;
    }
    const edgeAt: TraceSegment[] = [...at, edges.length];
    const from: TraceSegment[] = [...VIEW, "relationOccurrences", key];
    const ends = endpoints.map((end, position) => {
      const endPath = join(join(path, "endpoints"), String(position));
      if (!isRecord(end)) {
        diagnostics.push(invalid(endPath, "an occurrence end is an object"));
        return undefined;
      }
      if (!nonBlankField(end.role, join(endPath, "role"), diagnostics)) return undefined;
      if (!resolvedRef(end.occurrence, input.entityOccurrences, join(endPath, "occurrence"), diagnostics)) {
        return undefined;
      }
      return {
        role: log.copy([...edgeAt, "ends", position, "role"], [...from, "endpoints", position, "role"], end.role),
        occurrence: log.copy(
          [...edgeAt, "ends", position, "occurrence"], [...from, "endpoints", position, "occurrence"], end.occurrence,
        ),
      } as PivotViewEdgeEnd;
    });
    if (!ends[0] || !ends[1]) continue;
    edges.push({
      occurrence: log.copy([...edgeAt, "occurrence"], [...from, "id"], key),
      relation: log.copy([...edgeAt, "relation"], [...from, "relation"], record.relation),
      ends: [ends[0], ends[1]],
    });
  }
  if (edges.length === 0) log.empty(at, [...VIEW, "relationOccurrences"]);
  return edges;
}

export function projectViews(
  input: ProjectionInput,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
): readonly PivotView[] {
  const at: TraceSegment[] = ["views", 0];
  checkNestingTree(input, diagnostics);
  const nodes = nodesOf(input, [...at, "nodes"], log, diagnostics);
  const edges = edgesOf(input, [...at, "edges"], log, diagnostics);
  const zones = zonesOf(input, log, diagnostics, [...at, "zones"]);
  return [{
    view: log.copy([...at, "view"], [...VIEW, "viewId"], input.viewId),
    name: log.copy([...at, "name"], ["metadata", "label"], input.label),
    kind: log.copy([...at, "kind"], ["metadata", "kind"], input.kind),
    nodes,
    edges,
    ...(zones === undefined ? {} : { zones }),
  }];
}
