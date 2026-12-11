// EM-M1a1 task, classes and sources blocks (SPEC §2; AMEND R53-2 §8.1 field entries).
import { openClosed, stringArray } from "./task-card-helpers.js";
import { parseRuleRows, ruleObject } from "./task-card-rules.js";
import type { ClassEntry, ClassFieldEntry, TaskCardSources, TaskCardTask } from "./task-card-catalog-types.js";
import { closed, trimmed } from "./task-card.js";
import type { FieldEquivalence } from "./task-card-types.js";

const CLASS_TEXT_KEYS = ["id", "definition", "inclusionRule", "exclusionRule",
  "nearestNeighbour", "positiveExample", "negativeExample", "absenceRule"] as const;
const CLASS_REQUIRED = [...CLASS_TEXT_KEYS, "boundaryCases", "allowedValues", "boundaryRules"] as const;
const TASK_KINDS: ReadonlySet<string> = new Set(["extraction", "detection", "classification", "structure"]);

function parseFieldEquivalence(value: unknown, label: string): FieldEquivalence | string {
  if (!closed(value, ["normaliserId", "transactionBindingCheck", "jEquivOnResidue"]))
    return `${label} fieldEquivalence must be a closed object {normaliserId, transactionBindingCheck, jEquivOnResidue}`;
  if (!trimmed(value.normaliserId)) return `${label}.fieldEquivalence.normaliserId must be a trimmed string`;
  if (!trimmed(value.transactionBindingCheck)) return `${label}.fieldEquivalence.transactionBindingCheck must be a trimmed string`;
  if (typeof value.jEquivOnResidue !== "boolean") return `${label}.fieldEquivalence.jEquivOnResidue must be a boolean`;
  return Object.freeze({
    normaliserId: value.normaliserId,
    transactionBindingCheck: value.transactionBindingCheck,
    jEquivOnResidue: value.jEquivOnResidue,
  });
}
function parseFieldEntry(value: unknown, label: string): ClassFieldEntry | string {
  const rec = openClosed(value, ["field", "requiredWhenCited"], ["fieldEquivalence"], label);
  if (typeof rec === "string") return rec;
  if (!trimmed(rec.field)) return `${label}.field must be a trimmed non-empty string`;
  if (typeof rec.requiredWhenCited !== "boolean") return `${label}.requiredWhenCited must be a boolean`;
  if (!Object.hasOwn(rec, "fieldEquivalence"))
    return Object.freeze({
      field: rec.field,
      requiredWhenCited: rec.requiredWhenCited,
    });
  const equivalence = parseFieldEquivalence(rec.fieldEquivalence, label);
  if (typeof equivalence === "string") return equivalence;
  return Object.freeze({
    field: rec.field,
    requiredWhenCited: rec.requiredWhenCited,
    fieldEquivalence: equivalence,
  });
}
function parseClassEntry(value: unknown, label: string): ClassEntry | string {
  const rec = ruleObject(value, CLASS_REQUIRED, ["fields"], label);
  if (typeof rec === "string") {
    return rec;
  }
  const boundaryRules = parseRuleRows(rec.boundaryRules, `${label}.boundaryRules`);
  if (typeof boundaryRules === "string") {
    return boundaryRules;
  }
  for (const key of CLASS_TEXT_KEYS) {
    if (!trimmed(rec[key])) return `${label}.${key} must be a trimmed non-empty string`;
  }
  const boundaryCases = stringArray(rec.boundaryCases, `${label}.boundaryCases`);
  if (typeof boundaryCases === "string") return boundaryCases;
  const allowedValues = stringArray(rec.allowedValues, `${label}.allowedValues`);
  if (typeof allowedValues === "string") return allowedValues;
  const base = {
    id: rec.id as string,
    definition: rec.definition as string,
    inclusionRule: rec.inclusionRule as string,
    exclusionRule: rec.exclusionRule as string,
    nearestNeighbour: rec.nearestNeighbour as string,
    positiveExample: rec.positiveExample as string,
    negativeExample: rec.negativeExample as string,
    boundaryCases,
    boundaryRules,
    allowedValues,
    absenceRule: rec.absenceRule as string,
  };
  if (!Object.hasOwn(rec, "fields")) return Object.freeze(base);
  if (!Array.isArray(rec.fields)) return `${label}.fields must be an array of field entries`;
  const fields: ClassFieldEntry[] = [];
  const seen = new Set<string>();
  for (const [index, field] of (rec.fields as readonly unknown[]).entries()) {
    const parsed = parseFieldEntry(field, `${label}.fields[${index}]`);
    if (typeof parsed === "string") return parsed;
    if (seen.has(parsed.field)) return `${label}.fields entries must be distinct`;
    seen.add(parsed.field);
    fields.push(parsed);
  }
  return Object.freeze({ ...base, fields: Object.freeze(fields) });
}
export function parseClasses(value: unknown): readonly ClassEntry[] | string {
  if (!Array.isArray(value) || value.length === 0) return "classes must be a non-empty array";
  const out: ClassEntry[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of (value as readonly unknown[]).entries()) {
    const parsed = parseClassEntry(entry, `classes[${index}]`);
    if (typeof parsed === "string") return parsed;
    if (seen.has(parsed.id)) return "classes entries must have distinct ids (duplicate class id)";
    seen.add(parsed.id);
    out.push(parsed);
  }
  if (!out.some((entry) => entry.boundaryRules.length > 0)) {
    return "classes must define at least one boundary rule";
  }
  return Object.freeze(out);
}
export function parseTask(value: unknown): TaskCardTask | string {
  const keys = ["taskId", "purpose", "taskKind", "unitOfScoring", "ownerRepo", "domainEligibility"];
  if (!closed(value, keys)) return `task must be a closed object {${keys.join(", ")}}`;
  for (const key of keys) {
    if (!trimmed(value[key])) return `task.${key} must be a trimmed non-empty string`;
  }
  if (!TASK_KINDS.has(value.taskKind as string)) return "task.taskKind must be extraction, detection, classification, or structure";
  return Object.freeze({
    taskId: value.taskId as string,
    purpose: value.purpose as string,
    taskKind: value.taskKind as string,
    unitOfScoring: value.unitOfScoring as string,
    ownerRepo: value.ownerRepo as string,
    domainEligibility: value.domainEligibility as string,
  });
}
export function parseSources(value: unknown): TaskCardSources | string {
  if (!closed(value, ["allowed", "citationRequirement", "forbidden"]))
    return "sources must be a closed object {allowed, citationRequirement, forbidden}";
  const allowed = stringArray(value.allowed, "sources.allowed");
  if (typeof allowed === "string") return allowed;
  const forbidden = stringArray(value.forbidden, "sources.forbidden");
  if (typeof forbidden === "string") return forbidden;
  if (!trimmed(value.citationRequirement)) return "sources.citationRequirement must be a trimmed non-empty string";
  return Object.freeze({
    allowed,
    citationRequirement: value.citationRequirement,
    forbidden,
  });
}
