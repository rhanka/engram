// Hover derivation (NOTE-metadata-hover-r2 §4, erratum E6/E7, lot MH3): a pure derivation from view occurrence to element or relation to its facet entry, then promoted attributes. View bytes store nothing; no digest changes. Never throws.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { PivotDocument } from "./contract-fields.js";
import { descriptionProvenanceKey, keywordProvenanceKey, taggedValueProvenanceKey, type PivotDescriptionEntry, type PivotMetadataEntry, type PivotMetadataProvenance, type PivotTaggedValue } from "./metadata-fields.js";
import { compareCodePoints } from "./order.js";
export const HOVER_MAX_BYTES = 2048;
export interface HoverPropertyRow { readonly key: string; readonly value: string; }
export interface HoverPayload {
  readonly described: true; readonly title: string; readonly description?: string;
  readonly rows: readonly HoverPropertyRow[]; readonly keywords?: readonly string[];
  readonly taggedValues?: readonly HoverPropertyRow[]; readonly provenance?: string; readonly truncated: boolean;
}
export type HoverResult = HoverPayload | { readonly described: false };
type Prov = PivotMetadataProvenance; type Cut = { value: boolean };
interface ShownRow { key: string; value: string; prov?: Prov; }
interface State { title: string; description?: string; descProv?: Prov; rows: ShownRow[]; keywords: { value: string; prov?: Prov }[]; tagged: ShownRow[]; }
const UNDESCRIBED: HoverResult = Object.freeze({ described: false });
const DISPLAY = Object.freeze(["alias", "stereotype", "status", "version", "phase"] as const);
const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F");
const rank = (origin: string): number => origin === "manual" ? 3 : origin === "web-export" ? 2 : 1;
const clean = (v: string): string => Array.from(v).filter((cp) => { const c = cp.codePointAt(0) ?? 0; return c < 0xd800 || c > 0xdfff; }).join("");
const sliceCp = (v: string, n: number): string => Array.from(v).slice(0, n).join("");
const cpLen = (v: string): number => Array.from(v).length;
const blank = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const scalarText = (v: unknown): string | undefined => typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;
function provOf(entry: PivotMetadataEntry | undefined, key: string): Prov | undefined { const p = entry?.provenance?.[key]; const origin: unknown = p?.origin; return p && typeof origin === "string" && origin !== "" ? p : undefined; }
function makeRow(key: string, raw: string, prov: Prov | undefined, max: number, cut: Cut): ShownRow { const t = clean(raw); if (cpLen(t) > max) cut.value = true; return { key: clean(key), value: sliceCp(t, max), prov }; }
function resolveTarget(pivot: PivotDocument, viewKey: string, occurrenceKey: string): { title: string; subject: string; attributes: Readonly<Record<string, unknown>> } | undefined {
  const view = (pivot?.views ?? []).find((v) => v?.view === viewKey); if (!view) return undefined;
  const node = (view.nodes ?? []).find((n) => n?.occurrence === occurrenceKey);
  if (node?.entity) { const el = (pivot.elements ?? []).find((e) => e?.entity === node.entity); if (el) return { title: clean(blank(el.name) ? el.name : typeof el.type === "string" ? el.type : ""), subject: `entity/${encSeg(node.entity)}`, attributes: el.attributes ?? {} }; }
  const edge = (view.edges ?? []).find((e) => e?.occurrence === occurrenceKey);
  if (edge?.relation) { const rel = (pivot.relations ?? []).find((r) => r?.relation === edge.relation); if (rel) return { title: clean(typeof rel.name === "string" && rel.name.trim() !== "" ? rel.name : typeof rel.type === "string" ? rel.type : ""), subject: `relation/${encSeg(edge.relation)}`, attributes: rel.attributes ?? {} }; }
  return undefined;
}
function selectDescription(items: readonly PivotDescriptionEntry[], locale?: string): { item: PivotDescriptionEntry; seq: number } | undefined {
  const seqs = items.map((_, i) => items.slice(0, i).filter((o) => (o?.lang ?? "") === (items[i]?.lang ?? "")).length);
  const order = items.map((_, i) => i).sort((a, b) => ((items[a]?.lang === undefined ? 0 : 1) - (items[b]?.lang === undefined ? 0 : 1)) || compareCodePoints(items[a]?.lang ?? "", items[b]?.lang ?? "") || seqs[a]! - seqs[b]!);
  const primaryOf = (tag: string): string => tag.split(/[-_]/)[0]!.toLowerCase();
  if (typeof locale === "string" && locale.trim() !== "") { const wanted = locale.trim().toLowerCase();
    const exact = order.find((i) => items[i]?.lang?.toLowerCase() === wanted); if (exact !== undefined) return { item: items[exact]!, seq: seqs[exact]! };
    const byPrimary = order.find((i) => items[i]?.lang !== undefined && primaryOf(items[i].lang) === primaryOf(wanted)); if (byPrimary !== undefined) return { item: items[byPrimary]!, seq: seqs[byPrimary]! }; }
  const untagged = order.find((i) => items[i]?.lang === undefined); if (untagged !== undefined) return { item: items[untagged]!, seq: seqs[untagged]! };
  return order.length > 0 ? { item: items[order[0]!]!, seq: seqs[order[0]!]! } : undefined;
}
function provenanceLine(state: State): string | undefined {
  const cands: { prov: Prov; order: number }[] = []; let order = 0; const push = (prov?: Prov): void => { if (prov) cands.push({ prov, order }); order += 1; };
  if (state.description !== undefined) push(state.descProv);
  for (const r of state.rows) push(r.prov);
  for (const k of state.keywords) push(k.prov);
  for (const t of state.tagged) push(t.prov);
  cands.sort((a, b) => (Boolean(b.prov.at) ? 1 : 0) - (Boolean(a.prov.at) ? 1 : 0) || compareCodePoints(b.prov.at ?? "", a.prov.at ?? "") || rank(b.prov.origin) - rank(a.prov.origin) || a.order - b.order || compareCodePoints(a.prov.ref ?? "", b.prov.ref ?? "") || compareCodePoints(a.prov.origin, b.prov.origin));
  const winner = cands[0]?.prov; return winner ? (winner.at ? `${winner.origin} ${winner.at}` : winner.origin) : undefined;
}
function payloadOf(state: State, truncated: boolean, override?: string): HoverPayload {
  const line = override !== undefined ? override : provenanceLine(state);
  return Object.freeze({ described: true, title: state.title, ...(state.description !== undefined ? { description: state.description } : {}), rows: state.rows.map((r) => ({ key: r.key, value: r.value })), ...(state.keywords.length > 0 ? { keywords: state.keywords.map((k) => k.value) } : {}), ...(state.tagged.length > 0 ? { taggedValues: state.tagged.map((t) => ({ key: t.key, value: t.value })) } : {}), ...(line ? { provenance: line } : {}), truncated });
}
const byteLen = (v: unknown): number => new TextEncoder().encode(canonicalBytes(v)).length;
// Byte budget (§4): shorten description by whole code points, drop tagged rows then keywords then property rows from the tail, shorten title then the provenance line last; the truncated flag's own bytes are counted in every measurement. Entering description trimming removes at least one code point, so a mere flag flip (which saves its own byte) never reports truncation over an intact excerpt.
function trimToBudget(state: State, truncated: boolean): HoverPayload {
  let override: string | undefined; const over = (): number => byteLen(payloadOf(state, truncated, override)) - HOVER_MAX_BYTES;
  const fitPrefix = (get: () => string, set: (v: string) => void, atMost = Number.POSITIVE_INFINITY): void => { const cps = Array.from(get()); let lo = 0; let hi = Math.min(cps.length, atMost);
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); set(cps.slice(0, mid).join("")); if (over() <= 0) lo = mid; else hi = mid - 1; } set(cps.slice(0, lo).join("")); };
  if (state.description !== undefined && over() > 0) { truncated = true; const keep = Math.max(0, cpLen(state.description) - 1); fitPrefix(() => state.description ?? "", (v) => { state.description = v; }, keep); if (state.description === "") state.description = undefined; }
  while (state.tagged.length > 0 && over() > 0) { state.tagged.pop(); truncated = true; }
  while (state.keywords.length > 0 && over() > 0) { state.keywords.pop(); truncated = true; }
  while (state.rows.length > 0 && over() > 0) { state.rows.pop(); truncated = true; }
  if (over() > 0) { truncated = true; fitPrefix(() => state.title, (v) => { state.title = v; }); }
  if (over() > 0) { truncated = true; override = provenanceLine(state) ?? ""; fitPrefix(() => override ?? "", (v) => { override = v; }); }
  return payloadOf(state, truncated, override);
}
function derive(pivot: PivotDocument, viewKey: string, occurrenceKey: string, locale?: string): HoverResult {
  const target = resolveTarget(pivot, viewKey, occurrenceKey); if (!target) return UNDESCRIBED;
  const entry = (pivot?.metadata ?? []).find((m) => m?.subject === target.subject);
  const cut: Cut = { value: false }; const state: State = { title: target.title, rows: [], keywords: [], tagged: [] };
  const items = Array.isArray(entry?.fields?.description) && entry.fields.description.length > 0 ? entry.fields.description : undefined;
  if (items) { const sel = selectDescription(items, locale); const text = typeof sel?.item?.text === "string" ? clean(sel.item.text.trim()) : "";
    if (sel && text !== "") { if (cpLen(text) > 480) cut.value = true; state.description = sliceCp(text, 480); state.descProv = provOf(entry, descriptionProvenanceKey(sel.item.lang, sel.seq)); } }
  else { const prov = provOf(entry, "attributes.description"); const text = prov ? scalarText(target.attributes?.description) : undefined;
    if (prov && text !== undefined && text.trim() !== "") { const t = clean(text.trim()); if (cpLen(t) > 480) cut.value = true; state.description = sliceCp(t, 480); state.descProv = prov; } }
  for (const key of DISPLAY) { const facet = entry?.fields?.[key];
    if (blank(facet)) { state.rows.push(makeRow(key, facet, provOf(entry, key), 160, cut)); continue; }
    const prov = provOf(entry, `attributes.${key}`); const attrText = prov ? scalarText(target.attributes?.[key]) : undefined;
    if (prov && attrText !== undefined && attrText.trim() !== "") state.rows.push(makeRow(key, attrText, prov, 160, cut)); }
  if (state.rows.length > 6) { state.rows.length = 6; cut.value = true; }
  const keptKeywords = (Array.isArray(entry?.fields?.keywords) ? entry.fields.keywords : []).filter(blank);
  if (keptKeywords.length > 6) cut.value = true;
  state.keywords = keptKeywords.slice(0, 6).map((v) => ({ value: clean(v), prov: provOf(entry, keywordProvenanceKey(v)) }));
  const seq = new Map<string, number>(); const shownTagged: ShownRow[] = [];
  for (const item of (Array.isArray(entry?.fields?.taggedValues) ? entry.fields.taggedValues : []) as PivotTaggedValue[]) { const group = `${item?.definitionRef ?? item?.key ?? ""}\u0000${item?.lang ?? ""}`; const n = seq.get(group) ?? 0; seq.set(group, n + 1);
    if (blank(item?.key) && blank(item?.value)) shownTagged.push(makeRow(item.key, item.value, provOf(entry, taggedValueProvenanceKey(item, n)), 160, cut)); }
  if (shownTagged.length > 4) cut.value = true;
  state.tagged = shownTagged.slice(0, 4);
  if (state.description === undefined && state.rows.length === 0 && state.keywords.length === 0 && state.tagged.length === 0) return UNDESCRIBED;
  return trimToBudget(state, cut.value);
}
/** Pure hover derivation for one view occurrence (node or edge); facet first, then promoted attributes. */
export function hoverFor(pivot: PivotDocument, viewKey: string, occurrenceKey: string, locale?: string): HoverResult {
  try { return derive(pivot, viewKey, occurrenceKey, locale); } catch { return UNDESCRIBED; }
}
