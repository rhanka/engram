// engram.diagram-pivot/0.1.0 — the ERD profile `erd-ie@1` (P4).
// Design: OD-3 (b) (NOTE-diagram-pivot.md §7), on the Sparx bridge r3.2 §5.2 (`erd-ie@1`)
// and §5.3: an entity owns ordered column descriptors and ordered keys, a foreign key is a
// binary relation over ordered source-to-target column pairs and must target a declared key
// of a declared entity. `erd-ie@1`, not the design system's `erd@1`, which forbids composite
// keys. A foreign key cycle, a self-reference included, is legal: only the document's own
// inconsistency refuses. The port's code table is closed and frozen (`codes.ts`), so a
// profile names its own refusal reasons and never carries one in a `CodecDiagnostic`.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { deepFreeze, isRecord, join } from "./check-internal.js";
export const ERD_PROFILE_ID = "erd-ie@1" as const;
export const ERD_FORMAT = "engram.erd-profile/0.1.0" as const;
/** The closed refusal reasons of the profile, in table order. */
export const ERD_CODES = Object.freeze([
  "erd-format", "erd-invalid", "erd-duplicate", "erd-key-empty", "erd-column-undeclared", "erd-entity-undeclared", "erd-key-undeclared", "erd-arity-mismatch",
] as const);
export type ErdCode = (typeof ERD_CODES)[number];
export interface ErdDiagnostic { readonly kind: "refused"; readonly code: ErdCode; readonly path: string; readonly message: string }
export type ErdRefused = { readonly status: "refused"; readonly diagnostics: readonly ErdDiagnostic[] };
export interface ErdColumn { readonly column: string; readonly name: string; readonly datatype: string; readonly nullable: boolean }
export interface ErdKey { readonly key: string; readonly columns: readonly string[]; readonly primary?: boolean }
export interface ErdEntity { readonly entity: string; readonly name: string; readonly columns: readonly ErdColumn[]; readonly keys: readonly ErdKey[] }
export interface ErdForeignKey {
  readonly foreignKey: string; readonly name?: string; readonly from: { readonly entity: string; readonly columns: readonly string[] }; readonly to: { readonly entity: string; readonly key: string };
}
export interface ErdDocument {
  readonly format: typeof ERD_FORMAT; readonly source: { readonly entry: string; readonly fingerprint: string; readonly documentId: string; readonly revision: string };
  readonly entities: readonly ErdEntity[]; readonly foreignKeys: readonly ErdForeignKey[];
}
export type ErdAdmission = { readonly status: "ok"; readonly erd: ErdDocument } | ErdRefused;
/** A leaf is text, a boolean or a list of texts; a `?` suffix marks a field optional. */
type Leaf = "text" | "bool" | "texts"; interface Shape { readonly [field: string]: Leaf | Shape | readonly [Shape] }
const SHAPE: Shape = {
  format: "text",
  source: { documentId: "text", entry: "text", fingerprint: "text", revision: "text" },
  entities: [{ columns: [{ column: "text", datatype: "text", name: "text", nullable: "bool" }], entity: "text", keys: [{ columns: "texts", key: "text", "primary?": "bool" }], name: "text" }],
  foreignKeys: [{ foreignKey: "text", from: { columns: "texts", entity: "text" }, "name?": "text", to: { entity: "text", key: "text" } }],
};
function mk(path: string, message: string, code: ErdCode = "erd-invalid"): ErdDiagnostic { return { kind: "refused", code, path, message }; }
function nonBlank(value: unknown, path: string, out: ErdDiagnostic[]): value is string {
  if (typeof value === "string" && value.trim() !== "") return true;
  out.push(mk(path, `${path || "the document"} is a non-blank string`));
  return false;
}
/** The closed shape reader: an unknown field, an absent field and a wrong leaf refuse. */
function walk(value: unknown, shape: Shape, path: string, out: ErdDiagnostic[]): Record<string, unknown> | undefined {
  if (!isRecord(value)) { out.push(mk(path, "an object")); return undefined; }
  const built: Record<string, unknown> = {};
  const fields = Object.keys(shape).map((key) => key.replace(/\?$/, ""));
  for (const field of Object.keys(value)) if (!fields.includes(field)) out.push(mk(join(path, field), `unknown field: ${field}`));
  const before = out.length;
  for (const key of Object.keys(shape)) {
    const field = key.replace(/\?$/, "");
    const at = join(path, field);
    const rule = shape[key]!;
    const raw = value[field];
    if (raw === undefined) { if (!key.endsWith("?")) out.push(mk(at, "is required")); continue; }
    if (rule === "text") { if (nonBlank(raw, at, out)) built[field] = raw; }
    else if (rule === "bool") { if (typeof raw === "boolean") built[field] = raw; else out.push(mk(at, "a boolean")); }
    else if (rule === "texts") {
      if (!Array.isArray(raw)) out.push(mk(at, "an array of non-blank strings"));
      else if (raw.every((item, index) => nonBlank(item, `${at}[${index}]`, out))) built[field] = [...raw];
    } else if (Array.isArray(rule)) {
      if (!Array.isArray(raw)) out.push(mk(at, "an array"));
      else built[field] = raw.flatMap((item, index) => walk(item, rule[0] as Shape, `${at}[${index}]`, out) ?? []);
    } else {
      const nested = walk(raw, rule as Shape, at, out);
      if (nested) built[field] = nested;
    }
  }
  return out.length === before ? built : undefined;
}
/** The rules of the profile: unique ids, a key over declared columns, a target that
 * exists and keeps the source arity. A self-referencing or cyclic key is legal. */
function admit(erd: ErdDocument, out: ErdDiagnostic[]): void {
  const declared = new Map<string, ErdEntity>();
  erd.entities.forEach((entity, index) => {
    if (declared.has(entity.entity)) out.push(mk(`entities[${index}].entity`, `${entity.entity} is declared twice`, "erd-duplicate"));
    declared.set(entity.entity, entity);
    const columns = new Set(entity.columns.map((column) => column.column));
    const names = new Set<string>();
    entity.keys.forEach((key, n) => {
      const path = `entities[${index}].keys[${n}]`;
      if (names.has(key.key)) out.push(mk(`${path}.key`, `${key.key} is declared twice on ${entity.entity}`, "erd-duplicate"));
      names.add(key.key);
      if (key.columns.length === 0) out.push(mk(`${path}.columns`, "a key names at least one column", "erd-key-empty"));
      key.columns.forEach((ref, i) => {
        if (!columns.has(ref)) out.push(mk(`${path}.columns[${i}]`, `${ref} is not a column of ${entity.entity}`, "erd-column-undeclared"));
      });
    });
  });
  erd.foreignKeys.forEach((fk, index) => {
    const path = `foreignKeys[${index}]`;
    const from = declared.get(fk.from.entity);
    if (!from) out.push(mk(`${path}.from.entity`, `${fk.from.entity} is not a declared entity`, "erd-entity-undeclared"));
    else fk.from.columns.forEach((column, n) => {
      if (!from.columns.some((own) => own.column === column)) out.push(mk(`${path}.from.columns[${n}]`, `${column} is not a column of ${fk.from.entity}`, "erd-column-undeclared"));
    });
    const to = declared.get(fk.to.entity);
    if (!to) { out.push(mk(`${path}.to.entity`, `${fk.to.entity} is not a declared entity`, "erd-entity-undeclared")); return; }
    const key = to.keys.find((own) => own.key === fk.to.key);
    if (!key) { out.push(mk(`${path}.to.key`, `${fk.to.entity} declares no key ${fk.to.key}`, "erd-key-undeclared")); return; }
    if (key.columns.length !== fk.from.columns.length) out.push(mk(`${path}.from.columns`, `${fk.from.columns.length} columns for a key of ${key.columns.length}`, "erd-arity-mismatch"));
  });
}
/** A key's identity: its entity and its columns, in order — `ek1` + 26 hex of their digest. */
export function erdKeyId(entity: string, columns: readonly string[]): string {
  return `ek1${digestOfPreimage([entity, [...columns]]).slice(0, 26)}`;
}
/** Admits one `engram.erd-profile` document: its closed shape, then the profile's rules. */
export function readErdProfile(value: unknown): ErdAdmission {
  const out: ErdDiagnostic[] = [];
  const walked = walk(value, SHAPE, "", out);
  if (walked && out.length === 0 && walked.format !== ERD_FORMAT) out.push(mk("format", `format must be ${ERD_FORMAT}`, "erd-format"));
  if (!walked || out.length > 0) return { status: "refused", diagnostics: Object.freeze(out) };
  const erd = walked as unknown as ErdDocument;
  admit(erd, out);
  if (out.length > 0) return { status: "refused", diagnostics: Object.freeze(out) };
  return { status: "ok", erd: deepFreeze(erd) };
}
