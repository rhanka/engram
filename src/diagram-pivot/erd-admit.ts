// engram.diagram-pivot/0.1.0 — profile rules and diagnostic helpers for `erd-ie@1` (P4).
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze } from "./check-internal.js";
import type { ErdCode, ErdDiagnostic, ErdDocument, ErdEntity, ErdRefused } from "./erd-profile.js";

export function erdDiag(path: string, message: string, code: ErdCode = "erd-invalid"): ErdDiagnostic {
  return { kind: "refused", code, path, message };
}

export function refuseErd(diagnostics: readonly ErdDiagnostic[]): ErdRefused {
  return deepFreeze({ status: "refused", diagnostics: [...diagnostics] });
}

export function nonBlank(value: unknown, path: string, out: ErdDiagnostic[]): value is string {
  if (typeof value === "string" && value.trim() !== "" && tryCanonicalBytes(value) !== null) return true;
  out.push(erdDiag(path, `${path || "the document"} is a non-blank string`));
  return false;
}

/** A dense array's length, read once; `undefined` for a sparse or dressed-up array. */
export function denseLength(value: unknown): number | undefined {
  if (!Array.isArray(value)) return undefined;
  const length = value.length;
  if (!Number.isInteger(length) || length < 0) return undefined;
  if (Object.keys(value).length !== length) return undefined;
  for (let i = 0; i < length; i++) if (!Object.hasOwn(value, i)) return undefined;
  return length;
}

function uniqueId(seen: Set<string>, id: string, path: string, label: string, out: ErdDiagnostic[]): void {
  if (seen.has(id)) out.push(erdDiag(path, `${label} is declared twice`, "erd-duplicate"));
  seen.add(id);
}

/** The rules of the profile: unique ids, a key over declared columns, a target that
 * exists and keeps the source arity. A self-referencing or cyclic key is legal. */
export function admitErd(erd: ErdDocument, out: ErdDiagnostic[]): void {
  const declared = new Map<string, ErdEntity>();
  erd.entities.forEach((entity, index) => {
    if (declared.has(entity.entity)) out.push(erdDiag(`entities[${index}].entity`, `${entity.entity} is declared twice`, "erd-duplicate"));
    declared.set(entity.entity, entity);
    const columns = new Set<string>();
    entity.columns.forEach((col, n) => uniqueId(columns, col.column, `entities[${index}].columns[${n}].column`, `${col.column} on ${entity.entity}`, out));
    const keys = new Set<string>();
    entity.keys.forEach((key, n) => {
      const path = `entities[${index}].keys[${n}]`;
      uniqueId(keys, key.key, `${path}.key`, `${key.key} on ${entity.entity}`, out);
      if (key.columns.length === 0) out.push(erdDiag(`${path}.columns`, "a key names at least one column", "erd-key-empty"));
      key.columns.forEach((ref, i) => {
        if (!columns.has(ref)) out.push(erdDiag(`${path}.columns[${i}]`, `${ref} is not a column of ${entity.entity}`, "erd-column-undeclared"));
      });
    });
  });
  const fks = new Set<string>();
  erd.foreignKeys.forEach((fk, index) => {
    const path = `foreignKeys[${index}]`;
    uniqueId(fks, fk.foreignKey, `${path}.foreignKey`, fk.foreignKey, out);
    const from = declared.get(fk.from.entity);
    if (!from) out.push(erdDiag(`${path}.from.entity`, `${fk.from.entity} is not a declared entity`, "erd-entity-undeclared"));
    else fk.from.columns.forEach((col, n) => {
      if (!from.columns.some((own) => own.column === col)) out.push(erdDiag(`${path}.from.columns[${n}]`, `${col} is not a column of ${fk.from.entity}`, "erd-column-undeclared"));
    });
    const to = declared.get(fk.to.entity);
    if (!to) { out.push(erdDiag(`${path}.to.entity`, `${fk.to.entity} is not a declared entity`, "erd-entity-undeclared")); return; }
    const key = to.keys.find((own) => own.key === fk.to.key);
    if (!key) { out.push(erdDiag(`${path}.to.key`, `${fk.to.entity} declares no key ${fk.to.key}`, "erd-key-undeclared")); return; }
    if (key.columns.length !== fk.from.columns.length) out.push(erdDiag(`${path}.from.columns`, `${fk.from.columns.length} columns for a key of ${key.columns.length}`, "erd-arity-mismatch"));
  });
}
