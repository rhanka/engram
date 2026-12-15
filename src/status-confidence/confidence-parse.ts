// Lot SC5: engram.confidence-formula/v1 parser — pin check, component agreement, numeric domains, never throws (§SC5, §0).
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { scanJsonDuplicateKeys } from "./vocabulary-parse.js";

export const FORMULA_FORMAT = "engram.confidence-formula/v1" as const;
export type FormulaExpression = "G" | "C";
export interface FormulaPin { readonly id: string; readonly version: string }
export interface FormulaDoc {
  readonly format: typeof FORMULA_FORMAT; readonly id: string; readonly version: string;
  readonly components: readonly string[]; readonly expression: FormulaExpression;
  readonly points: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly weights: Readonly<Record<string, number>>;
}

const ROOT_KEYS = new Set(["format", "id", "version", "components", "points", "expression", "weights"]);
const PIN_KEYS = new Set(["id", "version"]);
const malformed = (path: string, detail: string): Result<never> => refusal("SC_FORMULA_MALFORMED", path, detail);
const setOwn = <V>(target: Record<string, V>, key: string, value: V): void => { Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true }); };

// Reads every own field of an untrusted object exactly once, so validation and the value that is later
// compared or returned cannot desynchronise behind a proxy or an accessor.
function plainFields(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || Object.getOwnPropertySymbols(value).length > 0) return undefined;
  const names = Object.getOwnPropertyNames(value);
  const descs = names.map((key) => Object.getOwnPropertyDescriptor(value, key));
  if (descs.some((desc) => desc === undefined || !desc.enumerable || !("value" in desc))) return undefined;
  return Object.fromEntries(names.map((key, index) => [key, descs[index]!.value]));
}

function readPin(pin: unknown): Result<FormulaPin> {
  if (pin === undefined || pin === null) return refusal("SC_FORMULA_UNPINNED", "pin", "formula pin is required");
  const fields = plainFields(pin);
  if (fields === undefined || Object.keys(fields).some((key) => !PIN_KEYS.has(key))) return malformed("pin", "formula pin must be a plain object with id and version");
  const { id, version } = fields;
  if (id === undefined || id === "" || version === undefined || version === "") return refusal("SC_FORMULA_UNPINNED", "pin", "formula pin requires non-empty id and version");
  if (typeof id !== "string" || typeof version !== "string") return malformed("pin", "pin fields must be strings");
  return ok({ id, version });
}

function parseComponents(raw: unknown): Result<readonly string[]> {
  if (!Array.isArray(raw) || !Number.isInteger(raw.length) || raw.length === 0 || raw.length > 0xffffffff) return malformed("components", "components must be a non-empty sorted unique array");
  // Own property names are the length field plus exactly one entry per index: extra properties (such as a
  // self reference) and holes are both refused before any index is read.
  if (Object.getOwnPropertySymbols(raw).length > 0 || Object.getOwnPropertyNames(raw).length !== raw.length + 1) return malformed("components", "components must carry nothing but its indices and length");
  const out: string[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const d = Object.getOwnPropertyDescriptor(raw, index);
    if (!d || !d.enumerable || !("value" in d) || typeof d.value !== "string" || d.value === "") return malformed("components", "every component name must be a non-empty string");
    if (index > 0 && out[index - 1]! >= d.value) return malformed("components", "components must be sorted and unique");
    out.push(d.value);
  }
  return ok(out);
}

function parseWeights(rawDoc: Record<string, unknown>, components: readonly string[], compSet: ReadonlySet<string>): Result<Record<string, number>> {
  if (!Object.hasOwn(rawDoc, "weights") || rawDoc.weights === undefined) return refusal("SC_FORMULA_WEIGHT_MISSING", "weights", "weights are mandatory for every declared component");
  const rawW = plainFields(rawDoc.weights);
  if (rawW === undefined) return malformed("weights", "weights must be a plain object");
  if (components.some((c) => !Object.hasOwn(rawW, c) || rawW[c] === undefined)) return refusal("SC_FORMULA_WEIGHT_MISSING", "weights", "every declared component requires a weight");
  if (Object.keys(rawW).some((k) => !compSet.has(k))) return refusal("SC_FORMULA_COMPONENT_MISMATCH", "weights", "weights keys must match components exactly");
  const out: Record<string, number> = {};
  for (const comp of components) {
    const w = rawW[comp];
    if (typeof w !== "number") return malformed("weights", "weights must be numbers");
    if (!Number.isFinite(w) || w <= 0 || w > 1000) return refusal("SC_FORMULA_NUMERIC_DOMAIN", "weights", "weights must be finite numbers in (0, 1000]");
    setOwn(out, comp, w);
  }
  return ok(out);
}

function parsePoints(rawPoints: unknown, components: readonly string[], compSet: ReadonlySet<string>): Result<Record<string, Record<string, number>>> {
  const fields = plainFields(rawPoints);
  if (fields === undefined) return malformed("points", "points must be a plain object");
  if (components.some((c) => !Object.hasOwn(fields, c) || fields[c] === undefined) || Object.keys(fields).some((k) => !compSet.has(k))) {
    return refusal("SC_FORMULA_COMPONENT_MISMATCH", "points", "points keys must match components exactly");
  }
  const out: Record<string, Record<string, number>> = {};
  for (const comp of components) {
    const table = plainFields(fields[comp]);
    if (table === undefined) return malformed("points", "each component points table must be a plain object");
    const keys = Object.keys(table);
    if (keys.length === 0) return malformed("points", "each component points table must declare at least one code");
    const entry: Record<string, number> = {};
    for (const code of keys) {
      const pts = table[code];
      if (code === "" || typeof pts !== "number") return malformed("points", "points entries map non-empty codes to numbers");
      if (!Number.isFinite(pts) || pts < 0 || pts > 100) return refusal("SC_FORMULA_NUMERIC_DOMAIN", "points", "points must be finite numbers in [0, 100]");
      setOwn(entry, code, Object.is(pts, -0) ? 0 : pts);
    }
    setOwn(out, comp, entry);
  }
  return ok(out);
}

function parseObject(input: unknown, pin: unknown): Result<FormulaDoc> {
  const checkedPin = readPin(pin);
  if (!checkedPin.ok) return refuse<FormulaDoc>(...checkedPin.diagnostics);
  const fields = plainFields(input);
  if (fields === undefined || Object.keys(fields).some((k) => !ROOT_KEYS.has(k))) return malformed("formula", "formula must be a plain object with format fields only");
  if (fields.format !== FORMULA_FORMAT) return malformed("format", "formula format must be engram.confidence-formula/v1");
  if (typeof fields.id !== "string" || fields.id === "" || typeof fields.version !== "string" || fields.version === "") return malformed("formula", "formula id and version must be non-empty strings");
  if (fields.id !== checkedPin.value.id || fields.version !== checkedPin.value.version) return refusal("SC_FORMULA_PIN_MISMATCH", "pin", "formula id and version must match the pin");
  if (fields.expression !== "G" && fields.expression !== "C") return malformed("expression", "formula expression must be G or C");
  const components = parseComponents(fields.components);
  if (!components.ok) return refuse<FormulaDoc>(...components.diagnostics);
  const compSet = new Set(components.value);
  const weights = parseWeights(fields, components.value, compSet);
  if (!weights.ok) return refuse<FormulaDoc>(...weights.diagnostics);
  const points = parsePoints(fields.points, components.value, compSet);
  if (!points.ok) return refuse<FormulaDoc>(...points.diagnostics);
  return ok(deepFreeze({ format: FORMULA_FORMAT, id: fields.id, version: fields.version, components: components.value, points: points.value, expression: fields.expression, weights: weights.value }));
}

/** §SC5: the object boundary — validates formula structure, pin agreement, component tables and numeric domains. */
export function parseFormula(i: unknown, pin: FormulaPin): Result<FormulaDoc> {
  try { return parseObject(i, pin); } catch { return malformed("formula", "formula input must be readable plain data"); }
}

/** §SC5/§0: the JSON-text boundary — runs SC1's duplicate-key scan before JSON.parse, then delegates to parseFormula. */
export function parseFormulaText(text: string, pin: FormulaPin): Result<FormulaDoc> {
  try {
    const checkedPin = readPin(pin);
    if (!checkedPin.ok) return refuse<FormulaDoc>(...checkedPin.diagnostics);
    const scanned = scanJsonDuplicateKeys(text);
    if (!scanned.ok) {
      const first = scanned.diagnostics[0]!;
      return refusal<FormulaDoc>(first.code === "SC_VOCAB_DUPLICATE_KEY" ? "SC_FORMULA_DUPLICATE_KEY" : "SC_FORMULA_MALFORMED", first.path, first.detail);
    }
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return malformed("formula", "not readable JSON text"); }
    return parseObject(parsed, checkedPin.value);
  } catch { return malformed("formula", "formula text must be readable JSON"); }
}
