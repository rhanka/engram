// engram.diagram-pivot/0.1.0 — relations and profile pins of a projection (P2).
// A relation keeps its two role-named ends and a wider one is refused, never
// flattened (r1 §1); the profile pin is a content pin over the declarations the
// document carries, since a §7.2 envelope carries no profile pin of its own.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { PivotProfile, PivotRelation, PivotRelationEnd } from "./contract-fields.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import type { ProjectionInput } from "./project-input.js";
import { attributesOf, checkKey, labelOf, nonBlankField, sortedKeys } from "./project-shared.js";
import type { TraceLog } from "./project-trace.js";
import type { TraceSegment } from "./project-leaves.js";
import type { ProfileSource } from "./project-elements.js";

/** A relation has two ends in this contract; any other count is refused by name. */
function endsOf(value: unknown, path: string, diagnostics: CodecDiagnostic[]): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) {
    diagnostics.push(invalid(path, `${path} is an array`));
    return undefined;
  }
  if (value.length !== 2) {
    diagnostics.push(invalid(
      path,
      `engram.diagram-pivot/0.1.0 holds two ends; ${value.length} are refused, never flattened`,
    ));
    return undefined;
  }
  if (!value.every((end) => isRecord(end))) {
    diagnostics.push(invalid(path, `${path} holds endpoint objects`));
    return undefined;
  }
  return value as Record<string, unknown>[];
}

function relationEnd(
  end: Record<string, unknown>,
  at: readonly TraceSegment[],
  from: readonly TraceSegment[],
  path: string,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
): PivotRelationEnd | undefined {
  if (!nonBlankField(end.role, join(path, "role"), diagnostics)) return undefined;
  if (!nonBlankField(end.target, join(path, "target"), diagnostics)) return undefined;
  return {
    role: log.copy([...at, "role"], [...from, "role"], end.role),
    entity: log.copy([...at, "entity"], [...from, "target"], end.target),
  };
}

function relation(
  input: ProjectionInput,
  ref: string,
  index: number,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
  profiles: ProfileSource,
): PivotRelation | undefined {
  const record = input.relations[ref];
  const path = join("semanticSubgraph.relations", ref);
  if (!isRecord(record)) {
    diagnostics.push(invalid(path, "a relation is an object"));
    return undefined;
  }
  checkKey(ref, record, path, diagnostics);
  if (!nonBlankField(record.profile, join(path, "profile"), diagnostics)) return undefined;
  if (!nonBlankField(record.type, join(path, "type"), diagnostics)) return undefined;
  const endpoints = endsOf(record.endpoints, join(path, "endpoints"), diagnostics);
  if (!endpoints) return undefined;
  const at: TraceSegment[] = ["relations", index];
  const from: TraceSegment[] = ["semanticSubgraph", "relations", ref];
  const ends = endpoints.map((end, position) => relationEnd(
    end,
    [...at, "ends", position],
    [...from, "endpoints", position],
    join(join(path, "endpoints"), String(position)),
    log,
    diagnostics,
  ));
  if (!ends[0] || !ends[1]) return undefined;
  const attributes = attributesOf(
    record, [...at, "attributes"], [...from, "attributes"], join(path, "attributes"), log, diagnostics,
  );
  const label = labelOf(attributes);
  if (!profiles.has(record.profile)) profiles.set(record.profile, [...from, "profile"]);
  return {
    relation: log.copy([...at, "relation"], [...from, "id"], ref),
    profile: log.copy([...at, "profile"], [...from, "profile"], record.profile),
    type: log.copy([...at, "type"], [...from, "type"], record.type),
    ...(label ? { name: log.text([...at, "name"], [...from, "attributes", label.key], label.value) } : {}),
    attributes,
    ends: [ends[0], ends[1]],
  };
}

/** One profile entry per profile a projected record names, pinned by content. */
export function projectProfiles(
  input: ProjectionInput,
  log: TraceLog,
  sources: ProfileSource,
): readonly PivotProfile[] {
  const declarations = Object.entries(input.typeDefinitions).filter(([, one]) => isRecord(one));
  const declared = (id: string): Record<string, unknown> => Object.fromEntries(
    declarations.filter(([, one]) => (one as Record<string, unknown>).profile === id),
  );
  return [...sources.keys()].sort(compareCodePoints).map((id, index) => ({
    id: log.copy(["profiles", index, "id"], sources.get(id)!, id),
    pin: log.profilePin(
      ["profiles", index, "pin"],
      ["semanticSubgraph", "typeDefinitions"],
      id,
      `sha256:${digestOfPreimage(declared(id))}`,
    ),
  }));
}

export function projectRelations(
  input: ProjectionInput,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
  profiles: ProfileSource,
): readonly PivotRelation[] {
  const relations = sortedKeys(input.relations)
    .map((ref, index) => relation(input, ref, index, log, diagnostics, profiles))
    .filter((one): one is PivotRelation => one !== undefined);
  if (relations.length === 0) log.empty(["relations"], ["semanticSubgraph", "relations"]);
  return relations;
}
