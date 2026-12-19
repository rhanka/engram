import { isDeepStrictEqual } from "node:util";
import { byText, safeText } from "./archive-validation.js";
import { record } from "./e2-validation.js";
import { evoShape } from "./evolution-state.js";
import { EvolutionRefusal, needEvo } from "./evolution-types.js";

function checkPatch(before: unknown, after: unknown, allowed: readonly string[]): string[] {
  needEvo(record(before) && record(after), "invalid_change");
  const bKeys = Object.keys(before as object).sort(byText);
  const aKeys = Object.keys(after as object).sort(byText);
  needEvo(bKeys.length > 0 && isDeepStrictEqual(bKeys, aKeys), "invalid_change");
  for (const key of bKeys) {
    needEvo(allowed.includes(key), "invalid_change");
    needEvo(!isDeepStrictEqual((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key]), "invalid_change");
  }
  return bKeys;
}

function sortedIds(value: unknown): string[] {
  needEvo(Array.isArray(value) && value.length >= 2, "invalid_change");
  const out = value as string[];
  for (let i = 1; i < out.length; i++) needEvo(byText(out[i - 1]!, out[i]!) < 0, "invalid_change");
  return out;
}

function recordWithId(value: unknown, expectedId?: string): Record<string, unknown> & { id: string } {
  needEvo(record(value), "invalid_change");
  const row = value as Record<string, unknown>;
  needEvo(safeText(row.id) && (expectedId === undefined || row.id === expectedId), "invalid_change");
  return row as Record<string, unknown> & { id: string };
}

export function applyCollection<T extends { id: string }>(
  items: readonly T[],
  changes: readonly Record<string, unknown>[],
  allowedKeys: readonly string[],
  allowLineage: boolean,
): T[] {
  const existing = new Map(items.map(item => [item.id, item]));
  const consumed = new Set<string>(), produced = new Map<string, T>();
  const consume = (id: string, expected: unknown) => {
    const current = existing.get(id);
    needEvo(current !== undefined && !consumed.has(id) && isDeepStrictEqual(current, expected), "replay_mismatch");
    consumed.add(id);
  };
  const produce = (id: string, value: unknown) => {
    needEvo(!produced.has(id), "replay_mismatch");
    produced.set(id, value as T);
  };

  for (const c of changes) {
    if (c.kind === "field_edit") {
      evoShape(c, "kind target id before after", "invalid_change");
      needEvo(safeText(c.id), "invalid_change");
      const keys = checkPatch(c.before, c.after, allowedKeys);
      const current = existing.get(c.id);
      needEvo(current !== undefined && !consumed.has(c.id), "replay_mismatch");
      const next = { ...(current as Record<string, unknown>) };
      for (const key of keys) {
        needEvo(isDeepStrictEqual(next[key], (c.before as Record<string, unknown>)[key]), "replay_mismatch");
        next[key] = (c.after as Record<string, unknown>)[key];
      }
      consumed.add(c.id);
      produce(c.id, next);
    } else if (c.kind === "add") {
      evoShape(c, "kind target after", "invalid_change");
      const after = recordWithId(c.after);
      produce(after.id, after);
    } else if (c.kind === "remove") {
      evoShape(c, "kind target before", "invalid_change");
      const before = recordWithId(c.before);
      consume(before.id, before);
    } else if (allowLineage && c.kind === "rename") {
      evoShape(c, "kind target lineageId from to before after", "invalid_change");
      needEvo(safeText(c.lineageId) && safeText(c.from) && safeText(c.to) && c.from !== c.to, "invalid_change");
      consume(c.from, recordWithId(c.before, c.from));
      produce(c.to, recordWithId(c.after, c.to));
    } else if (allowLineage && c.kind === "split") {
      evoShape(c, "kind target lineageId from to before after", "invalid_change");
      needEvo(safeText(c.lineageId) && safeText(c.from), "invalid_change");
      const to = sortedIds(c.to);
      needEvo(Array.isArray(c.after) && c.after.length === to.length, "invalid_change");
      const before = recordWithId(c.before, c.from);
      const afters = c.after.map((item, i) => recordWithId(item, to[i]));
      consume(c.from, before);
      for (const item of afters) produce(item.id, item);
    } else if (allowLineage && c.kind === "merge") {
      evoShape(c, "kind target lineageId from to before after", "invalid_change");
      needEvo(safeText(c.lineageId) && safeText(c.to), "invalid_change");
      const from = sortedIds(c.from);
      needEvo(Array.isArray(c.before) && c.before.length === from.length, "invalid_change");
      const befores = c.before.map((item, i) => recordWithId(item, from[i]));
      const after = recordWithId(c.after, c.to);
      for (const item of befores) consume(item.id, item);
      produce(c.to, after);
    } else throw new EvolutionRefusal("invalid_change");
  }
  for (const [id, item] of existing) if (!consumed.has(id)) produce(id, item);
  return [...produced.values()];
}
