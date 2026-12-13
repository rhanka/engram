// engram.diagram-pivot/0.1.0 — the element block of a projection (P2).
// One element per entity of `semanticSubgraph`, with the ports its record owns
// as parts; the semantic key is the map key, and a record whose id disagrees is
// refused by closure (r4 §3), never renamed.
import type { PivotElement, PivotPart } from "./contract-fields.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import type { ProjectionInput } from "./project-input.js";
import {
  attributesOf,
  checkKey,
  labelOf,
  nonBlankField,
  sortedKeys,
  stringField,
} from "./project-shared.js";
import type { TraceLog } from "./project-trace.js";
import type { TraceSegment } from "./project-leaves.js";

export type ProfileSource = Map<string, readonly TraceSegment[]>;

function partsOf(
  input: ProjectionInput,
  ref: string,
  at: readonly TraceSegment[],
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
): readonly PivotPart[] {
  const parts: PivotPart[] = [];
  for (const key of sortedKeys(input.ports)) {
    const record = input.ports[key];
    const path = join("semanticSubgraph.ports", key);
    if (!isRecord(record) || record.owner !== ref) continue;
    if (!nonBlankField(record.id, join(path, "id"), diagnostics)) continue;
    if (!stringField(record.name, join(path, "name"), diagnostics)) continue;
    const partAt: TraceSegment[] = [...at, parts.length];
    const from: TraceSegment[] = ["semanticSubgraph", "ports", key];
    parts.push({
      id: log.copy([...partAt, "id"], [...from, "id"], record.id),
      name: log.copy([...partAt, "name"], [...from, "name"], record.name),
      attributes: attributesOf(
        record, [...partAt, "attributes"], [...from, "attributes"], join(path, "attributes"), log, diagnostics,
      ),
    });
  }
  if (parts.length === 0) log.empty(at, ["semanticSubgraph", "ports"]);
  return parts;
}

function element(
  input: ProjectionInput,
  ref: string,
  index: number,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
  profiles: ProfileSource,
): PivotElement | undefined {
  const record = input.entities[ref];
  const path = join("semanticSubgraph.entities", ref);
  if (!isRecord(record)) {
    diagnostics.push(invalid(path, "an entity is an object"));
    return undefined;
  }
  checkKey(ref, record, path, diagnostics);
  if (!nonBlankField(record.profile, join(path, "profile"), diagnostics)) return undefined;
  if (!nonBlankField(record.type, join(path, "type"), diagnostics)) return undefined;
  const at: TraceSegment[] = ["elements", index];
  const from: TraceSegment[] = ["semanticSubgraph", "entities", ref];
  const attributes = attributesOf(
    record, [...at, "attributes"], [...from, "attributes"], join(path, "attributes"), log, diagnostics,
  );
  const label = labelOf(attributes);
  if (!profiles.has(record.profile)) profiles.set(record.profile, [...from, "profile"]);
  return {
    entity: log.copy([...at, "entity"], [...from, "id"], ref),
    profile: log.copy([...at, "profile"], [...from, "profile"], record.profile),
    type: log.copy([...at, "type"], [...from, "type"], record.type),
    name: label
      ? log.text([...at, "name"], [...from, "attributes", label.key], label.value)
      : log.absent([...at, "name"], [...from, "attributes", "name"], ""),
    attributes,
    parts: partsOf(input, ref, [...at, "parts"], log, diagnostics),
  };
}

export function projectElements(
  input: ProjectionInput,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
  profiles: ProfileSource,
): readonly PivotElement[] {
  const elements = sortedKeys(input.entities)
    .map((ref, index) => element(input, ref, index, log, diagnostics, profiles))
    .filter((one): one is PivotElement => one !== undefined);
  if (elements.length === 0) log.empty(["elements"], ["semanticSubgraph", "entities"]);
  return elements;
}
