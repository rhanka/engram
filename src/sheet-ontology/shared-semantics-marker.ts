// S7c §1.7 marker reading: the `meta | engram.diagram` marker of a diagram tab,
// read by normalized header and joined over its numbered parts, plus the trimmed
// raw header labels the merged header must preserve.
import { coreHeader, MARKER, normHeader, partIndex } from "./diagram-import-rows.js";
import { joinCellParts, parseYamlCell } from "./yaml-cell.js";
import type { SheetTab } from "./types.js";
export interface MarkerInfo {
  readonly row: number;
  readonly head: readonly string[];
  readonly raw: readonly string[];
  readonly value: Record<string, unknown>;
  readonly markerIndexes: ReadonlySet<number>;
}
type Cells = readonly unknown[];
const txt = (cell: unknown): string => (typeof cell === "string" ? cell : "");
const isBlankRow = (cells: Cells): boolean =>
  cells.every((c) => c === null || c === undefined || (typeof c === "string" && c.trim() === ""));
/** §1.7: the semantic rows a source tab owns — `meta` typedef/port/resource/extension, `entity`, `relation`. */
export const isSemantic = (type: string, key: string): boolean =>
  type === "entity" || type === "relation" ||
  (type === "meta" && /^(typedef|port|resource|extension):/.test(key));
export const typeKeyOf = (cells: Cells, head: readonly string[]): readonly [string, string] =>
  [txt(cells[head.indexOf("type")]).trim(), txt(cells[head.indexOf("key")]).trim()];
/** §1.2/§1.4: the marker of a diagram tab, read by normalized header and joined over its parts. */
export function markerOf(tab: SheetTab): MarkerInfo | null {
  const head = (tab.rows[0] ?? []).map((c) => (typeof c === "string" ? normHeader(c) : ""));
  const raw = (tab.rows[0] ?? []).map((c) => (typeof c === "string" ? c.trim() : ""));
  while (head.length > 0 && head[head.length - 1] === "") head.pop();
  while (raw.length > head.length) raw.pop();
  if (!coreHeader(head) || head.length !== new Set(head).size) return null;
  let first = -1;
  const markerIndexes = new Set<number>();
  tab.rows.forEach((cells, i) => {
    if (i === 0 || isBlankRow(cells)) return;
    if (first < 0) first = i;
    const [type, key] = typeKeyOf(cells, head);
    if (type === "meta" && key === MARKER) markerIndexes.add(i);
  });
  if (first < 0 || !markerIndexes.has(first)) return null;
  const vi = head.indexOf("value");
  const pi = partIndex(head);
  const markerRows = [...markerIndexes].map((i) => tab.rows[i]!);
  const parts = markerRows.map((c) => (pi < 0 ? "" : txt(c[pi]).trim()));
  const numbered = parts.filter((p) => p !== "");
  if (markerRows.length > 1 || numbered.length > 0) {
    const valid = pi >= 0 && numbered.length === parts.length
      && numbered.map(Number).sort((a, b) => a - b).every((n, i) => Number.isSafeInteger(n) && n === i + 1);
    if (!valid) return null;
  }
  const text = markerRows.length === 1 ? txt(markerRows[0]![vi])
    : joinCellParts([...markerRows].sort((a, b) => Number(txt(a[pi]).trim()) - Number(txt(b[pi]).trim()))
      .map((c) => txt(c[vi])));
  const parsed = parseYamlCell(text);
  return parsed.ok ? { row: first + 1, head, raw, value: parsed.value, markerIndexes } : null;
}
