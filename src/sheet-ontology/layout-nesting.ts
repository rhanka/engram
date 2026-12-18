// B5 (NOTE §6 row B5, amendment §2): `occ.parentOccurrence?,positionSpace?` over the B2 entities lifts into a same-view
// entity forest. B2 guarantees no single-view list, so each entry's scope is read from its occ row key and a parent
// resolves only within that scope; `parent` space adds the parent's resolved top-left, canvas is the canonical omission,
// a `parent` space requires that parent, and a visual parent creates no folds — a B4 view's folds pass through untouched.
import { isRecord } from "./metamodel-rows.js";
import { assembleLayoutEntities, entityCarrier, type Box, type EntityCarrier, type LayoutEntity, type LayoutEntityEntry, type LayoutEntityRefusal } from "./layout-entity.js";
import type { LayoutKeyEntry } from "./layout-key.js"; import type { LayoutView } from "./layout-view.js"; import { decodeViewKey } from "./view-key.js";
/** Closed refusals: a malformed parent/space shape or entry scope, a parent that is no entity occurrence of this view, and a parent cycle. */
export type LayoutNestingRefusal = "invalid-nesting-value" | "foreign-parent" | "cyclic-parent";
/** One B2 entity nested: the stored `box`, its canvas-resolved box, its forest depth, and `parent` space only when authored. */
export interface LayoutNestedEntity extends LayoutEntity { readonly parentOccurrence?: string; readonly positionSpace?: "parent"; readonly resolvedBox: Box; readonly depth: number }
export interface LayoutNestedEntry { readonly key: string; readonly id: string; readonly value: LayoutNestedEntity }
export type LayoutNestingAssembly =
  | { readonly ok: true; readonly entities: readonly LayoutNestedEntry[]; readonly byId: ReadonlyMap<string, LayoutNestedEntry>; readonly byKey: ReadonlyMap<string, LayoutNestedEntry>; readonly folds?: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly code: LayoutNestingRefusal | LayoutEntityRefusal; readonly subjectRef: string; readonly row: number };
type Parsed = { readonly entry: LayoutEntityEntry; readonly id: string; readonly at: number; readonly scope: string; readonly parent?: string; readonly parentSpace: boolean };
const refuse = (code: LayoutNestingRefusal, subjectRef: string, row: number): LayoutNestingAssembly => Object.freeze({ ok: false, code, subjectRef, row });
const own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined);
const atOf = (entry: LayoutKeyEntry): number => (typeof entry?.slice?.row?.row === "number" && Number.isFinite(entry.slice.row.row) ? entry.slice.row.row : 0), nz = (n: number): number => (n === 0 ? 0 : n), scopedKey = (scope: string, id: string): string => scope + "\0" + id;
/** §2 forest: every `parentOccurrence` names an entity occurrence of this same view (scope decoded from the occ row key;
 * a mixed-scope list, or one at odds with a supplied view, refuses), the chains are acyclic, and `parent` space (only)
 * translates the stored box by the parent's resolved top-left. Canvas/absent space keeps the stored box. */
export function assembleLayoutNesting(entries: readonly LayoutKeyEntry[], view?: LayoutView): LayoutNestingAssembly {
  if (!Array.isArray(entries) || (view !== undefined && (!isRecord(view) || (view.folds !== undefined && !isRecord(view.folds))))) return refuse("invalid-nesting-value", "", 0);
  const lifted = assembleLayoutEntities(entries); if (!lifted.ok) return Object.freeze({ ok: false, code: lifted.code, subjectRef: lifted.subjectRef, row: lifted.row });
  const parsed: Parsed[] = [], byParsed = new Map<string, Parsed>(), seenKeys = new Set<string>();
  for (const [index, entry] of lifted.entities.entries()) {
    const id = typeof entry?.id === "string" ? entry.id : "", key = typeof entry?.key === "string" ? entry.key : "", at = atOf(entries[index] as LayoutKeyEntry), read = decodeViewKey(entries[index]?.slice?.row?.key as string), scope = read.ok && read.parts.bucket === "occ" && read.parts.id === id ? read.parts.viewId : "";
    if (id === "" || key === "" || scope === "" || seenKeys.has(key) || byParsed.has(scopedKey(scope, id)) || !isRecord(entry?.value) || !isRecord(entry.value.box)) return refuse("invalid-nesting-value", id, at);
    const rawParent = own(entries[index]?.slice?.row?.value, "parentOccurrence"), rawSpace = own(entries[index]?.slice?.row?.value, "positionSpace");
    if ((rawParent !== undefined && (typeof rawParent !== "string" || rawParent === "")) || (rawSpace !== undefined && rawSpace !== "canvas" && rawSpace !== "parent") || (rawSpace === "parent" && rawParent === undefined)) return refuse("invalid-nesting-value", id, at);
    const held: Parsed = Object.freeze({ entry, id, at, scope, ...(typeof rawParent === "string" ? { parent: rawParent } : {}), parentSpace: rawSpace === "parent" });
    parsed.push(held); byParsed.set(scopedKey(scope, id), held); seenKeys.add(key);
  }
  for (const node of parsed) if (node.parent !== undefined && !byParsed.has(scopedKey(node.scope, node.parent))) return refuse("foreign-parent", node.id, node.at);
  const wanted = typeof view?.viewId === "string" && view.viewId !== "" ? view.viewId : parsed[0]?.scope, stray = parsed.find((node) => node.scope !== wanted); if (stray !== undefined) return refuse("invalid-nesting-value", stray.id, stray.at); const settled = new Map<string, { readonly box: Box; readonly depth: number }>();
  const resolve = (start: Parsed): { readonly box: Box; readonly depth: number } | null => {
    const chain: Parsed[] = [], seen = new Set<string>();
    let cur: Parsed | undefined = start;
    while (cur !== undefined && !settled.has(cur.id)) { if (seen.has(cur.id)) return null; seen.add(cur.id); chain.push(cur); cur = cur.parent === undefined ? undefined : byParsed.get(scopedKey(cur.scope, cur.parent)); }
    for (const node of chain.reverse()) {
      const above = node.parent === undefined ? undefined : settled.get(node.parent), box = node.entry.value.box;
      const resolved = node.parentSpace && above !== undefined ? Object.freeze({ x: nz(above.box.x + box.x), y: nz(above.box.y + box.y), width: box.width, height: box.height }) : box;
      settled.set(node.id, Object.freeze({ box: resolved, depth: above === undefined ? 0 : above.depth + 1 }));
    }
    return settled.get(start.id) ?? null;
  };
  const out: LayoutNestedEntry[] = [], byId = new Map<string, LayoutNestedEntry>(), byKey = new Map<string, LayoutNestedEntry>();
  for (const node of parsed) {
    const done = resolve(node); if (done === null) return refuse("cyclic-parent", node.id, node.at);
    const held: LayoutNestedEntry = Object.freeze({ key: node.entry.key, id: node.id, value: Object.freeze({ ...node.entry.value, ...(node.parent === undefined ? {} : { parentOccurrence: node.parent }), ...(node.parentSpace ? { positionSpace: "parent" as const } : {}), resolvedBox: done.box, depth: done.depth }) });
    out.push(held); byId.set(node.id, held); byKey.set(node.entry.key, held);
  }
  return { ok: true, entities: Object.freeze(out), byId, byKey, ...(view?.folds === undefined ? {} : { folds: view.folds }) };
}
/** The inverse: the B2 `occ` carrier plus the parent fields, `canvas` omitted and the stored (not resolved) box kept. */
export function nestingCarrier(value: LayoutNestedEntity): EntityCarrier & { readonly parentOccurrence?: string; readonly positionSpace?: "parent" } {
  return Object.freeze({ ...entityCarrier(value), ...(value.parentOccurrence === undefined ? {} : { parentOccurrence: value.parentOccurrence }), ...(value.positionSpace === "parent" ? { positionSpace: "parent" as const } : {}) });
}
