// C2 (NOTE §6 row C2, amendment §4): the declared view column CELLS. `view.via` claims `/presentation/via` as the whole string array;
// every other declared leaf is a typed scalar of the native presentation shape (camera x/y/zoom, canvas w/h, grid size/snap, theme,
// layoutMode). Absent projects blank, a present leaf renders RFC 8785 JSON (quoted strings and `[]` included), a blank claim is accepted
// anywhere and a nonblank one must match the assembled view and stay blank outside header part 1. Closed codes, no throw; the view shape
// itself stays B4's and exact native pins keep resolving with no metamodel tab (P4).
import { isRecord } from "./metamodel-rows.js";
import { canonicalJsonBytes } from "./yaml-cell.js";
import type { ViewColumnDecl } from "./view-column-decls.js";

export type ViewColumnLeafKind = "number" | "boolean" | "string" | "strings"; export type ViewColumnCellRefusal = "invalid-view-column-leaf" | "view-column-cell-mismatch";
export type ViewColumnCellFailure = { readonly ok: false; readonly code: ViewColumnCellRefusal; readonly subjectRef: string; readonly row: number };
/** One rendered declared cell; `value` is `""` for an absent leaf, never an invented rendering. */ export interface ViewColumnCell { readonly header: string; readonly yamlPath: string; readonly kind: ViewColumnLeafKind; readonly value: string }
export type ViewColumnCells = { readonly ok: true; readonly cells: readonly ViewColumnCell[] } | ViewColumnCellFailure;
/** The A1 `DecodedRow` fields a claim lives on: `cells` is the part-1 row, `continuations` the parts above it. */ export interface ViewColumnCellRow { readonly value: Readonly<Record<string, unknown>>; readonly cells?: readonly string[]; readonly row?: number; readonly continuations?: readonly { readonly row: number; readonly cells: readonly string[] }[] }
const fail = (code: ViewColumnCellRefusal, subjectRef: string, row: number): ViewColumnCellFailure => Object.freeze({ ok: false, code, subjectRef, row });
const segments = (yamlPath: string): readonly string[] => yamlPath.split("/").slice(1).map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
/** Amendment §4 leaves, typed by the native presentation shape; `via` alone is the whole string array. Matched by exact decoded segment under `/presentation` only, never by joining, so a decoded `~1` slash or an inherited name cannot alias a leaf. */ const LEAVES: readonly (readonly [readonly string[], ViewColumnLeafKind])[] = [[["camera", "x"], "number"], [["camera", "y"], "number"], [["camera", "zoom"], "number"], [["canvas", "width"], "number"], [["canvas", "height"], "number"], [["grid", "size"], "number"], [["grid", "snap"], "boolean"], [["theme"], "string"], [["layoutMode"], "string"], [["via"], "strings"]];
const shaped = (kind: ViewColumnLeafKind, leaf: unknown): boolean => (kind === "strings" ? Array.isArray(leaf) && leaf.every((item) => typeof item === "string") : kind === "number" ? typeof leaf === "number" && Number.isFinite(leaf) : kind === "boolean" ? typeof leaf === "boolean" : typeof leaf === "string");
const json = (leaf: unknown): string | undefined => { try { return canonicalJsonBytes(leaf); } catch { return undefined; } };
/** A leaf is absent, present, or blocked by a present non-mapping on its path; own properties only (M-12). */ type Leaf = { readonly state: "absent" } | { readonly state: "blocked" } | { readonly state: "present"; readonly leaf: unknown };
const leafAt = (value: unknown, path: readonly string[]): Leaf => path.reduce<Leaf>((found, segment) => (found.state !== "present" ? found : !isRecord(found.leaf) ? { state: "blocked" } : Object.hasOwn(found.leaf, segment) ? { state: "present", leaf: found.leaf[segment] } : { state: "absent" }), { state: "present", leaf: value });
/** One declared leaf rendered: absent blank, present RFC 8785 JSON, a blocked path or a wrong shape unrenderable. */
export function render(decl: unknown, value: unknown): ViewColumnCell | undefined {
  if (!isRecord(decl) || typeof decl.header !== "string" || typeof decl.yamlPath !== "string" || !decl.yamlPath.startsWith("/")) return undefined;
  const path = segments(decl.yamlPath), kind = path[0] === "presentation" ? LEAVES.find(([leaf]) => leaf.length === path.length - 1 && leaf.every((segment, index) => segment === path[index + 1]))?.[1] : undefined;
  if (kind === undefined) return undefined;
  const found = leafAt(value, path), text = found.state === "blocked" ? undefined : found.state === "absent" ? "" : shaped(kind, found.leaf) ? json(found.leaf) : undefined;
  return text === undefined ? undefined : { header: decl.header, yamlPath: decl.yamlPath, kind, value: text };
}
/** Emission: each declared column's cell in declaration order; nothing absent is invented and nothing throws. */
export function viewColumnCells(value: Readonly<Record<string, unknown>>, decls: readonly ViewColumnDecl[]): ViewColumnCells {
  if (!isRecord(value) || !Array.isArray(decls)) return fail("invalid-view-column-leaf", "", 0);
  const cells: ViewColumnCell[] = [];
  for (const decl of decls) {
    const rendered = render(decl, value);
    if (rendered === undefined) return fail("invalid-view-column-leaf", isRecord(decl) && typeof decl.header === "string" ? decl.header : "", 0);
    cells.push(Object.freeze(rendered));
  }
  return Object.freeze({ ok: true, cells: Object.freeze(cells) });
}
/** Read: a blank claim is accepted wherever it sits; a nonblank claim must match and sit on header part 1 only. */
export function reconcileViewColumnCells(row: ViewColumnCellRow, decls: readonly ViewColumnDecl[], head: readonly string[]): readonly ViewColumnCellFailure[] {
  if (!isRecord(row) || !isRecord(row.value) || !Array.isArray(decls) || !Array.isArray(head)) return Object.freeze([fail("invalid-view-column-leaf", "", 0)]);
  const at = typeof row.row === "number" && Number.isFinite(row.row) ? row.row : 0, failures: ViewColumnCellFailure[] = [], conts = Array.isArray(row.continuations) ? row.continuations : [];
  const claimOn = (cells: unknown, index: number): string => { const cell = Array.isArray(cells) && index >= 0 ? cells[index] : undefined; return typeof cell === "string" ? cell : ""; };
  for (const decl of decls) {
    const rendered = render(decl, row.value);
    if (rendered === undefined) { failures.push(fail("invalid-view-column-leaf", isRecord(decl) && typeof decl.header === "string" ? decl.header : "", at)); continue; }
    const index = head.indexOf(rendered.header), claim = claimOn(row.cells, index);
    if (claim !== "" && claim !== rendered.value) failures.push(fail("view-column-cell-mismatch", rendered.header, at));
    for (const cont of conts) if (claimOn(cont?.cells, index) !== "") failures.push(fail("view-column-cell-mismatch", rendered.header, isRecord(cont) && typeof cont.row === "number" ? cont.row : at));
  }
  return Object.freeze(failures);
}
