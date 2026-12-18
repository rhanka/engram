import type { NativeAttributeValue } from "../ontology-guardian/diagram-native-types.js";
import type { TableDiagnostic, TableObservation, TableRow, TableRule } from "./types.js";

export interface InputRow {
  tab: string;
  rule: TableRule;
  data: TableRow;
  columns: Map<string, number>;
  issues: TableDiagnostic[];
}

function address(index: number, row: number) {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + (n - 1) % 26) + letters;
  }
  return letters + row;
}

function read(input: InputRow, column: string) {
  const index = input.columns.get(column)!;
  const cell = address(index, input.data.row);
  const raw = input.data.values[index];
  const blank = raw === "" || input.rule.nulls?.some(token => token === raw);
  return { cell, value: blank ? null : raw };
}

export function readKey(input: InputRow, column: string) {
  const { cell, value } = read(input, column);
  const tab = input.tab;
  if (value === undefined) input.issues.push({ code: "missing-cache", tab, cell });
  else if (value === null) input.issues.push({ code: "missing-key", tab, cell });
  else if (typeof value !== "string") input.issues.push({ code: "lossy-key", tab, cell });
  else if (!value.trim()) input.issues.push({ code: "missing-key", tab, cell });
  else return { cell, value };
  return undefined;
}

export type Key = NonNullable<ReturnType<typeof readKey>>;
export interface Claim extends InputRow { id: string; key: Key }

/** Decode after counting keys so even a malformed duplicate blocks a join. */
export function decode(input: Claim) {
  const { tab, rule, key, issues } = input;
  const cells: TableObservation["cells"] = { key: key.cell, attributes: {} };
  let ends: [string, string] | undefined;
  if (rule.kind === "relation") {
    const from = readKey(input, rule.source.column);
    if (!from) return;
    const to = readKey(input, rule.target.column);
    if (!to) return;
    cells.source = from.cell;
    cells.target = to.cell;
    ends = [from.value, to.value];
  }
  let rawScore: number | null = null;
  if (rule.score !== undefined) {
    const { value, cell } = read(input, rule.score);
    cells.score = cell;
    if (value === undefined) { issues.push({ code: "missing-cache", tab, cell }); return; }
    if (value !== null && !Number.isFinite(value)) { issues.push({ code: "invalid-field", tab, cell }); return; }
    rawScore = value as number | null;
  }
  const fields = new Map<string, NativeAttributeValue>();
  const locations = new Map<string, string>();
  for (const [name, field] of Object.entries(rule.attributes ?? {})) {
    const { value, cell } = read(input, field.column);
    locations.set(name, cell);
    if (value === undefined) { issues.push({ code: "missing-cache", tab, cell }); return; }
    if (value === null) continue;
    if (field.kind === "text" && typeof value === "string") fields.set(name, { kind: "text", value });
    else if (field.kind === "boolean" && typeof value === "boolean") fields.set(name, { kind: "boolean", value });
    else { issues.push({ code: "invalid-field", tab, cell }); return; }
  }
  cells.attributes = Object.fromEntries(locations);
  return { attributes: Object.fromEntries(fields), cells, rawScore, ends };
}
