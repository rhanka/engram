// Occurrence parent and group-collapse resolution for a projection (N3.2):
// the parent a view group or an explicit occurrence parent declares, and the
// collapsed flag a binding group carries, each with its trace copy.
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import type { ProjectionInput } from "./project-input.js";
import { nonBlankField, sortedKeys } from "./project-shared.js";
import type { TraceLog } from "./project-trace.js";
import type { TraceSegment } from "./project-leaves.js";

const VIEW: TraceSegment[] = ["viewDocument"];

export function occurrenceParentOf(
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
export function occurrenceCollapsedOf(input: ProjectionInput, log: TraceLog, diagnostics: CodecDiagnostic[], nodeAt: readonly TraceSegment[], key: string): true | undefined {
  let yes: string | undefined; let no = false;
  for (const gid of sortedKeys(input.groups)) {
    const holder = input.groups[gid]; if (!isRecord(holder) || holder.occurrence !== key) continue;
    if (holder.collapsed !== undefined && typeof holder.collapsed !== "boolean") { diagnostics.push(invalid(join(join("viewDocument.groups", gid), "collapsed"), "collapsed is a boolean when present")); continue; }
    if (holder.collapsed === true) yes ??= gid; else if (holder.collapsed === false) no = true;
  }
  if (yes !== undefined && no) { diagnostics.push(invalid(join("viewDocument.groups", yes), `groups binding ${key} disagree on collapsed`)); return undefined; }
  return yes === undefined ? undefined : log.copy([...nodeAt, "collapsed"], [...VIEW, "groups", yes, "collapsed"], true as const);
}
