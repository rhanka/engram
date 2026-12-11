import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { TaskCard } from "./task-card-card-types.js";
import type { BoundaryRuleRow } from "./task-card-catalog-types.js";
import { trimmed } from "./task-card.js";

const RULE_ID = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const ID_REQUIREMENT = "must be a kebab-case rule id of at most 64 ASCII characters";

export function ruleObject(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  label: string,
): Record<string, unknown> | string {
  const keys = [...required, ...optional];
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype ||
    Reflect.ownKeys(value).some((key) => typeof key !== "string" || !keys.includes(key))) {
    return `${label} must be a closed object {${keys.join(", ")}}`;
  }
  const missing = required.find((key) => !Object.hasOwn(value, key));
  if (missing !== undefined) {
    return `${label} must include ${missing}`;
  }
  return value as Record<string, unknown>;
}

function isRuleId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && RULE_ID.test(value);
}

function orderProblem(previous: string | undefined, id: string, label: string): string | undefined {
  if (previous === id) {
    return `${label} must contain distinct rule ids (${id})`;
  }
  if (previous !== undefined && previous > id) {
    return `${label} must be sorted by ruleId (${id})`;
  }
  return undefined;
}

export function parseRuleRows(value: unknown, label: string): readonly BoundaryRuleRow[] | string {
  if (!Array.isArray(value)) {
    return `${label} must be an array of rule rows`;
  }
  const rows: BoundaryRuleRow[] = [];
  for (const [index, entry] of (value as readonly unknown[]).entries()) {
    const rowLabel = `${label}[${index}]`;
    const row = ruleObject(entry, ["ruleId", "ruleText"], [], rowLabel);
    if (typeof row === "string") {
      return `${rowLabel} must be a closed object {ruleId, ruleText}`;
    }
    const { ruleId, ruleText } = row;
    if (!isRuleId(ruleId)) {
      return `${rowLabel}.ruleId ${ID_REQUIREMENT}`;
    }
    if (!trimmed(ruleText) || tryCanonicalBytes(ruleText) === null) {
      return `${rowLabel}.ruleText must be trimmed, non-empty and well-formed Unicode`;
    }
    const problem = orderProblem(rows.at(-1)?.ruleId, ruleId, label);
    if (problem !== undefined) {
      return problem;
    }
    rows.push(Object.freeze({ ruleId, ruleText }));
  }
  return Object.freeze(rows);
}

export function parseRuleIds(value: unknown, label: string): readonly string[] | string {
  if (!Array.isArray(value) || value.length === 0) {
    return `${label} must be a non-empty array of rule ids`;
  }
  const ids: string[] = [];
  for (const [index, id] of (value as readonly unknown[]).entries()) {
    if (!isRuleId(id)) {
      return `${label}[${index}] ${ID_REQUIREMENT}`;
    }
    const problem = orderProblem(ids.at(-1), id, label);
    if (problem !== undefined) {
      return problem;
    }
    ids.push(id);
  }
  return Object.freeze(ids);
}

export function cardRuleRows(card: TaskCard): readonly BoundaryRuleRow[] {
  const byId = new Map<string, BoundaryRuleRow>();
  for (const entry of card.classes) {
    for (const row of entry.boundaryRules) {
      if (!byId.has(row.ruleId)) {
        byId.set(row.ruleId, row);
      }
    }
  }
  return Object.freeze([...byId.keys()].sort().map((id) => byId.get(id)!));
}

export function renderRubricRuleBlock(card: TaskCard): string {
  return [
    "<<<engram.eval.rubric-rules/v1",
    ...cardRuleRows(card).map((row) => canonicalBytes(row)),
    ">>>engram.eval.rubric-rules/v1",
    "",
  ].join("\n");
}
