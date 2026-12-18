/**
 * Best-effort privacy and shape validation for offline archive inputs.
 * `safeText` checks locator, provenance-handle and identifier fields for anchored host-path
 * tokens (absolute POSIX paths, `~/`, `../`, `./`, Windows drive letters `C:\` or `C:/`,
 * UNC `\\host` and `file:` URIs) after whitespace or delimiter anchors (including `@` and
 * backtick, while intentionally keeping `-` out so dates and ranges stay valid). Remaining
 * best-effort gaps: unanchored relative segments (`a/home/u/x`) and other punctuation
 * prefixes (`-`, `+`, `!`, `#`, `$`, `&`, `*`, `?`) remain allowed. Locator/handle fields
 * may refuse separator patterns such as `a,/b` or `x;./y`; ordinary labels and declared
 * scalar fields bypass this heuristic and are unaffected.
 */
import { isProxy } from "node:util/types";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { record, text } from "./e2-validation.js";
import { need, type ArchiveEvolution, type InventoryPin } from "./archive-types.js";

export function shape(value: unknown, fields: string): asserts value is Record<string, unknown> {
  need(record(value));
  const keys = Object.keys(value as object);
  // Field validators enforce presence and types. This check closes the key set.
  const allowed = fields.split(" ");
  need(Reflect.ownKeys(value as object).length === keys.length);
  need(keys.every(key => allowed.includes(key)));
}

/** Inspect descriptors before using the shared canonical writer on untrusted host values. */
export function snapshot<T>(value: T): T {
  const pending: unknown[] = [value];
  const seen = new WeakSet<object>();
  while (pending.length) {
    const next = pending.pop();
    if (typeof next !== "object" || next === null || seen.has(next)) continue;
    need(!isProxy(next));
    seen.add(next);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(next))) pending.push(descriptor.value);
  }
  const canonical = tryCanonicalBytes(value);
  need(canonical !== null);
  return JSON.parse(canonical) as T;
}

const hostPath = /(?:^|[\s"'=(,;|[\]{}<>\\@`]|:(?!\/\/))(?:\/[^\s]|~[\\/]|\.\.?[\\/]|[a-z]:[\\/]|\\\\[^\s\\]|file:)/iu;
export const safeText = (value: unknown): value is string => text(value) && !hostPath.test(value);
export const digestText = (value: unknown): boolean => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
export const versionText = (value: unknown): boolean =>
  typeof value === "string" && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.test(value);

export function rows(value: unknown): unknown[] {
  need(Array.isArray(value));
  return value;
}

export function unique(values: readonly unknown[]): void {
  need(new Set(values).size === values.length);
}

export const byText = (a: string, b: string): number => a < b ? -1 : Number(a > b);
export const byId = <T extends { id: string }>(a: T, b: T): number => byText(a.id, b.id);
export const inventoryKey = (source: unknown, revision: unknown): string => JSON.stringify([source, revision]);

export function inventories(value: unknown): InventoryPin[] {
  const pins = rows(value) as InventoryPin[];
  for (const pin of pins) {
    shape(pin, "source revision digest");
    need(safeText(pin.source) && safeText(pin.revision) && digestText(pin.digest));
  }
  unique(pins.map(pin => inventoryKey(pin.source, pin.revision)));
  return pins.sort((a, b) => byText(a.source, b.source) || byText(a.revision, b.revision));
}

export function evolutionPayload(value: unknown): ArchiveEvolution {
  shape(value, "comparisonId snapshots graph");
  need(safeText(value.comparisonId));
  const snapshots = rows(value.snapshots) as ArchiveEvolution["snapshots"][number][];
  need(snapshots.length > 0);
  for (const row of snapshots) {
    shape(row, "id digest");
    need(safeText(row.id) && digestText(row.digest));
  }
  unique(snapshots.map(row => row.id));
  const sorted = snapshots.sort(byId);
  return value.graph === undefined
    ? { comparisonId: value.comparisonId, snapshots: sorted }
    : { comparisonId: value.comparisonId, snapshots: sorted, graph: value.graph as ArchiveEvolution["graph"] };
}
