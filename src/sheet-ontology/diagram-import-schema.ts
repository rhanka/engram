// S7a stage-4 schema resolution (B-11/B-12): the one profile a row resolves to, promoted-column
// eligibility and boolean materialization against that profile only, and `/type` materialization.
// Split from ./diagram-import-columns.js to hold the per-file counted ceiling.
import { isRecord } from "./metamodel-rows.js";
import { attributeSchemasOf } from "./value-codec.js";
import { bucketOfRow } from "./diagram-import-rows.js";
import type { DecodedRow } from "./diagram-import-rows.js";
import type { ProfileMap, ResolvedMetamodel, SheetColumn } from "./types.js";

const UNESCAPE = (t: string): string => t.replace(/~1/g, "/").replace(/~0/g, "~");
const TYPED = new Set(["entity", "relation", "port"]), PROMOTED_KINDS = new Set(["text", "enum", "reference", "date", "boolean"]);

/** §3.3.1: the declared type id of a row and the attribute name a column pointer names (M-6: an invalid escape names nothing). */
function typeOf(row: DecodedRow): string { const v = row.value["type"]; return typeof v === "string" ? v : ""; }
export function attrOf(c: SheetColumn): string | null { const m = /^\/attributes\/([^/]+)$/.exec(c.yamlPath); return m === null || /~(?![01])/.test(m[1]!) ? null : UNESCAPE(m[1]!); }
/** §3.3.1: the declared type of a row, whether it is a profile `*Type` or a `typedef` definition. */
function findByType(meta: ResolvedMetamodel, rowType: string, id: string, defs: Readonly<Record<string, unknown>>): Record<string, unknown> | null {
  const proj = meta.projection, pool = (rowType === "entity" ? proj?.entityTypes : rowType === "relation" ? proj?.relationTypes : proj?.portTypes) ?? [];
  const hit = (pool as readonly unknown[]).find((x) => isRecord(x) && x["id"] === id) ?? (rowType === "entity" ? defs[id] : undefined);
  return isRecord(hit) ? hit : null;
}
/** B-12: the one profile a row resolves to — its own `profile` cell, else the primary; never a cross-profile scan. */
function metaOf(profiles: ProfileMap, primary: ResolvedMetamodel, row: DecodedRow): ResolvedMetamodel | null {
  const id = typeof row.value["profile"] === "string" ? (row.value["profile"] as string) : primary.profileId;
  return profiles.get(id) ?? null;
}
export type Eligible = (row: DecodedRow, column: SheetColumn) => boolean;
/** §3.3.2 stage 4 (B-12): eligible only when the row's own resolved profile declares that scalar attribute. */
export function eligibilityIn(profiles: ProfileMap, primary: ResolvedMetamodel, defs: Readonly<Record<string, unknown>>): Eligible {
  return (row, c) => {
    const bucket = bucketOfRow(row.type, row.key)?.bucket ?? "";
    if (!TYPED.has(bucket) || !(c.appliesTo as readonly string[]).includes(row.type)) return false;
    if (c.yamlPath === "/type") return true;
    const attr = attrOf(c);
    if (attr === null) return false;
    const meta = metaOf(profiles, primary, row), item = meta === null ? null : findByType(meta, bucket, typeOf(row), defs);
    return item !== null && attributeSchemasOf(item).some((s) => s.name === attr && PROMOTED_KINDS.has(s.kind));
  };
}
/** §1.1 (B-12): the schema `kind` in the row's resolved profile, so a `boolean` cell materializes as a boolean. */
export function booleanAttrOf(profiles: ProfileMap, primary: ResolvedMetamodel, defs: Readonly<Record<string, unknown>>): (row: DecodedRow, c: SheetColumn) => boolean {
  return (row, c) => {
    const attr = attrOf(c), bucket = bucketOfRow(row.type, row.key)?.bucket ?? "";
    if (attr === null || !TYPED.has(bucket)) return false;
    const meta = metaOf(profiles, primary, row), item = meta === null ? null : findByType(meta, bucket, typeOf(row), defs);
    return item !== null && attributeSchemasOf(item).some((s) => s.name === attr && s.kind === "boolean");
  };
}
/**
 * B-11: materialize a promoted `/type` cell before any other column is reconciled, so the schema
 * lookup can find the row's type. An inline `type` is left untouched — a differing cell then refuses
 * as `promoted-duplicate:` in `reconcileColumns` instead of being silently overwritten here.
 */
export function materializeType(row: DecodedRow, columns: readonly SheetColumn[], head: readonly string[]): DecodedRow {
  let value = row.value;
  for (const c of columns) {
    if (c.mode !== "promoted" || c.yamlPath !== "/type" || value["type"] !== undefined) continue;
    if (!(c.appliesTo as readonly string[]).includes(row.type)) continue;
    const bucket = bucketOfRow(row.type, row.key)?.bucket ?? "";
    if (!TYPED.has(bucket)) continue;
    const at = ["type", "key", "value", "part"].includes(c.header) ? "" : (row.cells[head.indexOf(c.header)] ?? "");
    if (at !== "") value = { ...value, type: at };
  }
  return value === row.value ? row : { ...row, value };
}
