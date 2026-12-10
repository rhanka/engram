// EM-M1a1 shared closed-shape helpers for the full task-card parsers (task-card-blocks split).
import { isPlain, trimmed } from "./task-card.js";

export function placeholderProblem(value: unknown): string | null {
  if (typeof value === "string") {
    const text = value.trim();
    return text.length > 2 && text.startsWith("<") && text.endsWith(">") ? `placeholder value refused: ${text}` : null;
  }
  if (Array.isArray(value)) {
    for (const entry of value as readonly unknown[]) {
      const problem = placeholderProblem(entry);
      if (problem) return problem;
    }
    return null;
  }
  if (isPlain(value)) {
    for (const entry of Object.values(value)) {
      const problem = placeholderProblem(entry);
      if (problem) return problem;
    }
  }
  return null;
}

export function stringArray(value: unknown, label: string): readonly string[] | string {
  if (!Array.isArray(value)) return `${label} must be an array of trimmed strings`;
  if (value.length === 0) return `${label} must be a non-empty array`;
  const out: string[] = [];
  for (const entry of value as readonly unknown[]) {
    if (!trimmed(entry)) return `${label} entries must be trimmed non-empty strings`;
    if (out.includes(entry)) return `${label} entries must be distinct`;
    out.push(entry);
  }
  return Object.freeze(out);
}

export function openClosed(value: unknown, required: readonly string[], optional: readonly string[],
  label: string): Record<string, unknown> | string {
  const keys = [...required, ...optional];
  if (!isPlain(value) || Object.keys(value).some((key) => !keys.includes(key)))
    return `${label} must be a closed object {${keys.join(", ")}}`;
  const missing = required.find((key) => !Object.hasOwn(value, key));
  if (missing) return `${label} must include ${missing} (closed object {${keys.join(", ")}})`;
  return value;
}

export function intAtLeast(value: unknown, min: number, label: string): number | string {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min
    ? value : `${label} must be an integer >= ${min}`;
}
export function rate01(value: unknown, label: string): number | string {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
    ? value : `${label} must be a finite number in [0, 1]`;
}
