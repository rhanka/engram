import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { EndMapping, TableMapping, TableRule } from "./types.js";

export function requireInput(valid: boolean) {
  if (!valid) throw new LinkedRefusal("invalid_input");
}

export function isRecord(value: unknown) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function nonblank(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

type Attribute = NonNullable<TableRule["attributes"]>[string];
export interface CompiledRule {
  rule: TableRule;
  fields: [string, Attribute][];
  required: string[];
}

function compileRule(rule: TableRule): CompiledRule {
  requireInput(isRecord(rule) && (rule.kind === "entity" || rule.kind === "relation"));
  requireInput(nonblank(rule.domain) && nonblank(rule.type) && nonblank(rule.key));
  if (rule.nulls !== undefined) {
    requireInput(Array.isArray(rule.nulls));
    for (const token of rule.nulls) requireInput(typeof token === "string");
  }
  const required = [rule.key];
  const fields: CompiledRule["fields"] = [];
  if (rule.attributes !== undefined) {
    requireInput(isRecord(rule.attributes));
    // The same order chooses the first missing header and the first bad cell.
    for (const name of Object.keys(rule.attributes).sort()) {
      const field = rule.attributes[name]!;
      requireInput(isRecord(field) && (field.kind === "text" || field.kind === "boolean") && nonblank(field.column));
      fields.push([name, field]);
      required.push(field.column);
    }
  }
  if (rule.score !== undefined) {
    requireInput(nonblank(rule.score));
    required.push(rule.score);
  }
  if (rule.kind === "relation") {
    for (const end of [rule.source, rule.target]) {
      requireInput(isRecord(end) && [end.column, end.role, end.domain, end.type].every(nonblank));
      required.push(end.column);
    }
  }
  return { rule, fields, required };
}

/** Validate even absent tabs and forward references before inspecting the snapshot. */
export function compileMapping(mapping: TableMapping) {
  requireInput(isRecord(mapping));
  if (mapping.version !== 1) throw new LinkedRefusal("unsupported_version");
  requireInput(nonblank(mapping.namespace) && nonblank(mapping.profile) && isRecord(mapping.tabs));
  const rules = new Map<string, CompiledRule | "excluded">();
  const entities = new Set<string>();
  const ends: EndMapping[] = [];
  for (const [tab, rule] of Object.entries(mapping.tabs)) {
    requireInput(nonblank(tab));
    if (rule === "excluded") {
      rules.set(tab, rule);
      continue;
    }
    rules.set(tab, compileRule(rule));
    if (rule.kind === "entity") entities.add(JSON.stringify([rule.domain, rule.type]));
    else ends.push(rule.source, rule.target);
  }
  for (const end of ends) requireInput(entities.has(JSON.stringify([end.domain, end.type])));
  return rules;
}
