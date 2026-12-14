// B2 (NOTE §6 row B2, amendment §2): the `occ` row → `layout.entities[k]` lift. `occ.geometry` becomes `box` in finite
// view units (positive dimensions, fractions kept, -0 normalized), `occ.legendText` carries canvas-space Points for the
// POPULATED legend slots only while an authored `{}` stays an empty map, so the lift is an exact inverse, and `presentation`
// keeps the pinned `{form,text,icon?,categoryRef?}` with byte-exact text (LF, blank lines, final LF, literal backslash-n). B5 owns parents; B3/B4 the other maps; no throw, closed codes.
import { isRecord } from "./metamodel-rows.js";
import type { LayoutKeyEntry } from "./layout-key.js";
/** Pinned slot bounds in code points (DS view shape `f6f3ba37`; a `legend-key` title caps at 120). */
export const LEGEND_TEXT_BOUNDS = Object.freeze({ title: 200, kicker: 80, body: 400, detail: 400, subtitle: 600, footer: 120 });
const ENTITY_FORMS = ["card", "container", "legend", "legend-key"] as const, SLOTS = Object.keys(LEGEND_TEXT_BOUNDS) as readonly LegendSlot[];
export type LegendSlot = keyof typeof LEGEND_TEXT_BOUNDS; export type EntityForm = (typeof ENTITY_FORMS)[number];
export interface Point { readonly x: number; readonly y: number } export interface Box extends Point { readonly width: number; readonly height: number }
export type LegendText = Readonly<Partial<Record<LegendSlot, Point>>>; export interface LayoutPresentation { readonly form: EntityForm; readonly text: Readonly<Partial<Record<LegendSlot, string>>>; readonly icon?: string; readonly categoryRef?: string }
/** One `layout.entities[key]`; `EntityCarrier` is the same fields in `occ` spelling (absent optionals omitted, an authored empty map kept empty). */
export interface LayoutEntity { readonly box: Box; readonly z?: number; readonly presentation?: LayoutPresentation; readonly legendText?: LegendText }
export interface EntityCarrier { readonly geometry: Box; readonly z?: number; readonly presentation?: LayoutPresentation; readonly legendText?: LegendText }
/** Closed refusals: an unreadable box, an unreadable z/Presentation/Point, a text slot that is unknown, non-string or
 * over its bound, a Point on text the occurrence never populated, and an entry list that is not a list. Never thrown. */
export type LayoutEntityRefusal = "invalid-entity-box" | "invalid-entity-value" | "invalid-entity-text" | "unknown-legend-slot" | "unpopulated-legend-slot";
export interface LayoutEntityEntry { readonly key: string; readonly id: string; readonly value: LayoutEntity } export type LayoutEntityAssembly = { readonly ok: true; readonly entities: readonly LayoutEntityEntry[]; readonly byKey: ReadonlyMap<string, LayoutEntityEntry> } | { readonly ok: false; readonly code: LayoutEntityRefusal; readonly subjectRef: string; readonly row: number };
type Lifted = { readonly ok: true; readonly value: LayoutEntity } | { readonly ok: false; readonly code: LayoutEntityRefusal }; const refuse = (code: LayoutEntityRefusal, subjectRef: string, row: number): LayoutEntityAssembly => Object.freeze({ ok: false, code, subjectRef, row }), bad = (code: LayoutEntityRefusal): Lifted => ({ ok: false, code });
const own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined), num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : undefined);
const slotOf = (key: string): LegendSlot | undefined => (SLOTS as readonly string[]).includes(key) ? (key as LegendSlot) : undefined; const point = (value: unknown): Point | undefined => { const x = num(own(value, "x")), y = num(own(value, "y")); return x === undefined || y === undefined ? undefined : Object.freeze({ x, y }); };
/** §2 box: `x`/`y` accept any finite view unit, `width`/`height` are strictly positive; a fraction stays a fraction. */
const boxOf = (value: unknown): Box | undefined => { const origin = point(value), width = num(own(value, "width")), height = num(own(value, "height")); return origin === undefined || width === undefined || height === undefined || width <= 0 || height <= 0 ? undefined : Object.freeze({ ...origin, width, height }); };
/** Text: a closed slot set, contents untouched (no trim, no line-ending rewrite), length counted in code points. */
const textOf = (value: unknown, form: unknown): Readonly<Partial<Record<LegendSlot, string>>> | LayoutEntityRefusal => {
  if (!isRecord(value)) return "invalid-entity-text"; const out: Partial<Record<LegendSlot, string>> = {};
  for (const [key, held] of Object.entries(value)) { const slot = slotOf(key), bound = slot === undefined ? 0 : slot === "title" && form === "legend-key" ? 120 : LEGEND_TEXT_BOUNDS[slot]; if (slot === undefined || typeof held !== "string" || [...held].length > bound) return "invalid-entity-text"; out[slot] = held; }
  return Object.freeze(out);
};
/** Presentation: a closed form, then text, then the two optional refs kept only as authored. */
const presentationOf = (value: unknown): LayoutPresentation | LayoutEntityRefusal => {
  const form = own(value, "form"), text = textOf(own(value, "text"), form), icon = own(value, "icon"), categoryRef = own(value, "categoryRef");
  if (!(ENTITY_FORMS as readonly unknown[]).includes(form)) return "invalid-entity-value"; if (typeof text === "string") return text;
  for (const ref of [icon, categoryRef]) if (ref !== undefined && (typeof ref !== "string" || ref === "")) return "invalid-entity-value";
  return Object.freeze({ form: form as EntityForm, text, ...(typeof icon === "string" ? { icon } : {}), ...(typeof categoryRef === "string" ? { categoryRef } : {}) });
};
/** §2 legend origins: a Point per legend slot, only where that slot's text is populated (M5, visual only); an authored `{}` stays `{}`. */
const pointsOf = (value: unknown, text: Readonly<Partial<Record<LegendSlot, string>>>): LegendText | LayoutEntityRefusal => {
  if (value === undefined) return {}; if (!isRecord(value)) return "invalid-entity-value";
  const out: Partial<Record<LegendSlot, Point>> = {};
  for (const [key, at] of Object.entries(value)) { const slot = slotOf(key), held = slot === undefined ? undefined : text[slot], read = point(at); if (slot === undefined) return "unknown-legend-slot"; if (typeof held !== "string" || held.trim() === "") return "unpopulated-legend-slot"; if (read === undefined) return "invalid-entity-value"; out[slot] = read; }
  return Object.freeze(out);
};
/** One `occ` value: the box is required, then `z`, then Presentation, then the legend Points it anchors. */
const lift = (value: unknown): Lifted => {
  const box = boxOf(own(value, "geometry")), z = own(value, "z"), authored = own(value, "presentation"), legendText = own(value, "legendText");
  if (box === undefined) return bad("invalid-entity-box"); if (z !== undefined && num(z) === undefined) return bad("invalid-entity-value");
  const shown = authored === undefined ? undefined : presentationOf(authored); if (typeof shown === "string") return bad(shown);
  const points = pointsOf(legendText, shown === undefined ? {} : shown.text); if (typeof points === "string") return bad(points);
  return { ok: true, value: Object.freeze({ box, ...(z === undefined ? {} : { z: num(z) }), ...(shown === undefined ? {} : { presentation: shown }), ...(legendText === undefined ? {} : { legendText: points }) }) };
};
/** §2 `entities`: one entry per B1 key in entry order, indexed by that key. */
export function assembleLayoutEntities(entries: readonly LayoutKeyEntry[]): LayoutEntityAssembly {
  if (!Array.isArray(entries)) return refuse("invalid-entity-box", "", 0);
  const out: LayoutEntityEntry[] = [], byKey = new Map<string, LayoutEntityEntry>();
  for (const entry of entries) { const lifted = typeof entry?.key === "string" && entry.key !== "" ? lift(entry.slice?.row?.value) : bad("invalid-entity-value"), at = typeof entry?.slice?.row?.row === "number" ? entry.slice.row.row : 0; if (!lifted.ok) return refuse(lifted.code, typeof entry?.id === "string" ? entry.id : "", at); const held: LayoutEntityEntry = Object.freeze({ key: entry.key, id: entry.id, value: lifted.value }); out.push(held); byKey.set(entry.key, held); }
  return { ok: true, entities: Object.freeze(out), byKey };
}
/** The inverse: the `occ` carrier this entry re-emits, absent optionals omitted, an authored empty map kept, every value a fresh copy. */
export function entityCarrier(value: LayoutEntity): EntityCarrier {
  const presentation = value.presentation === undefined ? {} : { presentation: Object.freeze({ ...value.presentation, text: Object.freeze({ ...value.presentation.text }) }) };
  const legendText = value.legendText === undefined ? {} : { legendText: Object.freeze(Object.fromEntries(SLOTS.filter((slot) => value.legendText?.[slot] !== undefined).map((slot) => [slot, Object.freeze({ ...value.legendText?.[slot] })]))) };
  return Object.freeze({ geometry: Object.freeze({ ...value.box }), ...(value.z === undefined ? {} : { z: value.z }), ...presentation, ...legendText });
}
