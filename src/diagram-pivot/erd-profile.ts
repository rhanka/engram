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
import { admitErd, denseLength, erdDiag, nonBlank, refuseErd } from "./erd-admit.js";
export const ERD_PROFILE_ID = "erd-ie@1" as const;
export const ERD_PROFILE_ID_0_1_0 = "erd-ie@0.1.0" as const;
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
type Leaf = "text" | "bool" | "texts";
interface Shape { readonly [field: string]: Leaf | Shape | readonly [Shape] }
const SHAPE: Shape = {
  format: "text",
  source: { documentId: "text", entry: "text", fingerprint: "text", revision: "text" },
  entities: [{ columns: [{ column: "text", datatype: "text", name: "text", nullable: "bool" }], entity: "text", keys: [{ columns: "texts", key: "text", "primary?": "bool" }], name: "text" }],
  foreignKeys: [{ foreignKey: "text", from: { columns: "texts", entity: "text" }, "name?": "text", to: { entity: "text", key: "text" } }],
};
/** The closed shape reader: an unknown field, an absent field, a sparse array and a wrong leaf refuse. */
function walk(value: unknown, shape: Shape, path: string, out: ErdDiagnostic[]): Record<string, unknown> | undefined {
  if (!isRecord(value)) { out.push(erdDiag(path, "an object")); return undefined; }
  const built: Record<string, unknown> = {};
  const fields = Object.keys(shape).map((key) => key.replace(/\?$/, ""));
  for (const field of Object.keys(value)) if (!fields.includes(field)) out.push(erdDiag(join(path, field), `unknown field: ${field}`));
  const before = out.length;
  for (const key of Object.keys(shape)) {
    const field = key.replace(/\?$/, "");
    const at = join(path, field);
    const rule = shape[key]!;
    const raw = Object.hasOwn(value, field) ? value[field] : undefined;
    if (raw === undefined) { if (!key.endsWith("?")) out.push(erdDiag(at, "is required")); continue; }
    if (rule === "text") { if (nonBlank(raw, at, out)) built[field] = raw; }
    else if (rule === "bool") { if (typeof raw === "boolean") built[field] = raw; else out.push(erdDiag(at, "a boolean")); }
    else if (rule === "texts") {
      // Indexed single reads only: an input array's own methods and iterator are never invoked.
      const length = denseLength(raw);
      if (length === undefined) out.push(erdDiag(at, "an array of non-blank strings"));
      else {
        const items = raw as unknown[];
        const copies: string[] = [];
        let valid = true;
        for (let i = 0; i < length; i++) {
          const item: unknown = items[i];
          if (!nonBlank(item, `${at}[${i}]`, out)) { valid = false; break; }
          copies[i] = item;
        }
        if (valid) built[field] = copies;
      }
    } else if (Array.isArray(rule)) {
      const length = denseLength(raw);
      if (length === undefined) out.push(erdDiag(at, "an array"));
      else {
        const items = raw as unknown[];
        const copies: Record<string, unknown>[] = [];
        for (let i = 0; i < length; i++) {
          const walkedItem = walk(items[i], rule[0] as Shape, `${at}[${i}]`, out);
          if (walkedItem) copies[i] = walkedItem;
        }
        built[field] = copies;
      }
    } else {
      const nested = walk(raw, rule as Shape, at, out);
      if (nested) built[field] = nested;
    }
  }
  return out.length === before ? built : undefined;
}
/** A key's identity: its entity and its columns, in order — `ek1` + 26 hex of their digest. */
export function erdKeyId(entity: string, columns: readonly string[]): string {
  const copied: string[] = [];
  const length = columns.length;
  for (let i = 0; i < length; i++) copied[i] = columns[i]!;
  return `ek1${digestOfPreimage([entity, copied]).slice(0, 26)}`;
}
/** Admits one `engram.erd-profile` document: its closed shape, then the profile's rules. */
export function readErdProfile(value: unknown): ErdAdmission {
  try {
    const out: ErdDiagnostic[] = [];
    const walked = walk(value, SHAPE, "", out);
    if (walked && out.length === 0 && walked.format !== ERD_FORMAT) out.push(erdDiag("format", `format must be ${ERD_FORMAT}`, "erd-format"));
    if (!walked || out.length > 0) return refuseErd(out);
    const erd = walked as unknown as ErdDocument;
    admitErd(erd, out);
    if (out.length > 0) return refuseErd(out);
    return deepFreeze({ status: "ok", erd });
  } catch {
    return refuseErd([erdDiag("", "the ERD input could not be read")]);
  }
}
