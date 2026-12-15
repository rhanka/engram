// engram.diagram-pivot/0.1.0 — `erdToPivot`, the ERD profile's projection (P4).
// Design: P4's RED (an admitted ERD keeps its composite key order through the pivot) on
// OD-3 (b), split from `erd-profile.ts` rather than exceed the file cap (r2 §6). The
// projection is one-way, like `toPivot`: one pivot element per entity (`parts` are its
// ordered columns, `attributes.keys` its ordered keys) and one pivot relation per foreign
// key, over ordered source-to-target column pairs. Provenance is copied from the ERD
// document, never invented; `views` stays empty, since engram governs no ERD visual.
import { digestOfPreimage, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze } from "./check-internal.js";
import { validatePivotDocument } from "./contract.js";
import { PIVOT_FORMAT } from "./contract-fields.js";
import type { PivotDocument, PivotElement, PivotRelation } from "./contract-fields.js";
import { ERD_PROFILE_ID, erdKeyId, readErdProfile } from "./erd-profile.js";
import type { ErdEntity, ErdForeignKey, ErdKey, ErdRefused } from "./erd-profile.js";

export const ERD_ENTITY_TYPE = "entity" as const;
export const ERD_FOREIGN_KEY_TYPE = "foreign-key" as const;
export interface ErdProjection { readonly status: "ok"; readonly pivot: PivotDocument; readonly bytes: string }
export type ErdPivotResult = ErdProjection | ErdRefused;

function element(entity: ErdEntity): PivotElement {
  return {
    entity: entity.entity, profile: ERD_PROFILE_ID, type: ERD_ENTITY_TYPE, name: entity.name,
    attributes: { keys: entity.keys.map((key) => ({ id: erdKeyId(entity.entity, key.columns), key: key.key, columns: [...key.columns], primary: key.primary === true })) },
    parts: entity.columns.map((column) => ({ id: column.column, name: column.name, attributes: { datatype: column.datatype, nullable: column.nullable } })),
  };
}

function relation(foreign: ErdForeignKey, target: ErdKey): PivotRelation {
  return {
    relation: foreign.foreignKey,
    ...(foreign.name === undefined ? {} : { name: foreign.name }),
    profile: ERD_PROFILE_ID, type: ERD_FOREIGN_KEY_TYPE,
    attributes: { pairs: foreign.from.columns.map((column, index) => [column, target.columns[index] as string]) },
    ends: [{ role: "source", entity: foreign.from.entity }, { role: "target", entity: foreign.to.entity }],
  };
}

function refuse(path: string, message: string): ErdRefused {
  return deepFreeze({ status: "refused", diagnostics: [{ kind: "refused", code: "erd-invalid", path, message }] });
}

/** Projects an admitted ERD into a validated `engram.diagram-pivot/0.1.0` document. */
export function erdToPivot(value: unknown): ErdPivotResult {
  try {
    const admission = readErdProfile(value);
    if (admission.status !== "ok") return admission;
    const erd = admission.erd;
    const declared = new Map(erd.entities.map((entity) => [entity.entity, entity] as const));
    const target = (foreign: ErdForeignKey): ErdKey => declared.get(foreign.to.entity)!.keys.find((key) => key.key === foreign.to.key)!;
    const pivot: PivotDocument = {
      format: PIVOT_FORMAT,
      source: { ...erd.source, references: [] },
      // The pin is the profile's own major, which the document format fixes (OD-3 b).
      profiles: [{ id: ERD_PROFILE_ID, pin: ERD_PROFILE_ID }],
      elements: erd.entities.map(element),
      relations: erd.foreignKeys.map((foreign) => relation(foreign, target(foreign))),
      views: [],
      digests: { document: digestOfPreimage(erd), projection: {} },
    };
    const validated = validatePivotDocument(pivot);
    if (validated.status === "refused") return refuse("", `the pivot refuses this projection: ${validated.diagnostics.map((one) => one.message).join("; ")}`);
    const bytes = tryCanonicalBytes(pivot);
    if (bytes === null) return refuse("", "the projection is not RFC 8785 JSON");
    return deepFreeze({ status: "ok", pivot, bytes });
  } catch {
    return refuse("", "the ERD projection failed");
  }
}
