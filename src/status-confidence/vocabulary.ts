// Lot SC1: the canonical axis/value/basis tables of the status/confidence plan (§0), the object loader and the
// change classification, which runs through the real SemVer gate and never through a local rule.
import { toJsonValue } from "../json-value.js";
import { evaluateSemVerGate, type SemVerChangeClass } from "../metamodel/semver-gate.js";
import type { MetamodelNodeTypeDecl, MetamodelTemplateDocument } from "../metamodel/types.js";
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";

export const VOCAB_FORMAT = "engram.annotation-vocab/v1" as const;

/** The closed axis set, in the plan's order: a document declares every one of them. */
export const AXIS_IDS = deepFreeze(["reality", "source-nature", "validation", "authority", "scope", "fidelity", "attribution"] as const);
export type AxisId = (typeof AXIS_IDS)[number];

/** The canonical tables: no document may declare a code, or a basis, outside them. */
export const CANONICAL = deepFreeze({
  reality: {
    values: ["existing", "in_design", "planned", "proposed", "retired", "abandoned", "unknown"],
    basis: {
      existing: ["observed", "production", "in_force"], in_design: ["design"], planned: ["roadmap", "in_force"],
      proposed: ["option", "design"], retired: ["withdrawal"], abandoned: ["cancellation", "withdrawal"],
      unknown: ["unknown"],
    },
  },
  "source-nature": { values: ["primary", "secondary", "derived", "testimony", "unknown"] },
  validation: { values: ["unvalidated", "checked", "corroborated", "certified", "unknown"] },
  authority: { values: ["normative", "authoritative", "advisory", "unknown"] },
  scope: { values: ["single", "bounded", "general", "unknown"] },
  fidelity: { values: ["read", "reconstructed", "inferred", "proposed", "unknown"] },
  attribution: { values: ["identified", "proposed-by-document", "proposed-by-AI", "unknown"] },
} as const);

type Values<Axis extends AxisId> = (typeof CANONICAL)[Axis]["values"][number];
type BasisOf<Code extends RealityCode> = (typeof CANONICAL)["reality"]["basis"][Code][number];
export type RealityCode = Values<"reality">;
export type RealityBasisCode = BasisOf<RealityCode>;

/** §0: the closed axis value union; `reality` is the only axis that carries a basis. */
export type AxisValue =
  | { readonly axis: "reality"; readonly value: RealityCode; readonly basis: RealityBasisCode }
  | { readonly axis: "source-nature"; readonly value: Values<"source-nature"> }
  | { readonly axis: "validation"; readonly value: Values<"validation"> }
  | { readonly axis: "authority"; readonly value: Values<"authority"> }
  | { readonly axis: "scope"; readonly value: Values<"scope"> }
  | { readonly axis: "fidelity"; readonly value: Values<"fidelity"> }
  | { readonly axis: "attribution"; readonly value: Values<"attribution"> };
export type AxesMap = { readonly [Axis in AxisId]?: Extract<AxisValue, { axis: Axis }> };

/** §0: the unknown value of each axis, which a missing subject resolves to. */
export const UNKNOWN_AXIS_VALUE: Readonly<Record<AxisId, AxisValue>> = deepFreeze({
  reality: { axis: "reality", value: "unknown", basis: "unknown" }, "source-nature": { axis: "source-nature", value: "unknown" },
  validation: { axis: "validation", value: "unknown" }, authority: { axis: "authority", value: "unknown" },
  scope: { axis: "scope", value: "unknown" }, fidelity: { axis: "fidelity", value: "unknown" },
  attribution: { axis: "attribution", value: "unknown" },
});

/** One declared axis: the codes it admits, and for `reality` the basis each of them admits. */
export interface VocabularyAxis {
  readonly values: readonly string[];
  readonly basis?: Readonly<Record<string, readonly string[]>>;
}

export interface VocabularyDoc {
  readonly format: typeof VOCAB_FORMAT; readonly version: string;
  readonly axes: Readonly<Record<AxisId, VocabularyAxis>>;
}

const ROOT_KEYS = new Set(["format", "version", "axes"]);
const BASIS_CODES = new Set<string>(Object.values(CANONICAL.reality.basis).flat());

function loadAxis(axis: AxisId, raw: unknown): Result<VocabularyAxis> {
  const at = `axes.${axis}`;
  if (!isRecord(raw)) return refusal("SC_VOCAB_MALFORMED", at, "an axis declaration must be a plain object");
  if (Object.keys(raw).some((key) => key !== "values" && key !== "basis")) {
    return refusal("SC_VOCAB_MALFORMED", at, "an axis declaration carries values and basis only");
  }
  if (!Array.isArray(raw.values)) return refusal("SC_VOCAB_MALFORMED", `${at}.values`, "values must be an array of codes");
  const known = new Set<string>(CANONICAL[axis].values);
  const declared: string[] = [];
  for (const [index, code] of raw.values.entries()) {
    if (typeof code !== "string") return refusal("SC_VOCAB_MALFORMED", `${at}.values[${index}]`, "a code must be a string");
    if (!known.has(code)) return refusal("SC_VOCAB_UNKNOWN_CODE", `${at}.values[${index}]`, "the canonical table of this axis has no such code");
    if (!declared.includes(code)) declared.push(code);
  }
  const values = Object.freeze([...declared].sort());
  if (axis !== "reality") {
    if (raw.basis !== undefined) return refusal("SC_VOCAB_BASIS_MISMATCH", `${at}.basis`, "only reality declares a basis pairing");
    return ok(deepFreeze({ values }));
  }
  if (!isRecord(raw.basis)) return refusal(raw.basis === undefined ? "SC_VOCAB_BASIS_MISMATCH" : "SC_VOCAB_MALFORMED", `${at}.basis`, "reality requires a basis plain object for every code");
  const admitted = CANONICAL.reality.basis as Readonly<Record<string, readonly string[]>>;
  const basis: Record<string, readonly string[]> = {};
  for (const [code, pairings] of Object.entries(raw.basis)) {
    const where = `${at}.basis.${code}`;
    if (!declared.includes(code)) return refusal("SC_VOCAB_BASIS_MISMATCH", where, "a basis names a code the document does not declare");
    if (!Array.isArray(pairings)) return refusal("SC_VOCAB_MALFORMED", where, "a basis must be an array of codes");
    if (pairings.length === 0) return refusal("SC_VOCAB_BASIS_MISMATCH", where, "a declared code admits at least one basis");
    for (const pairing of pairings) {
      if (typeof pairing !== "string") return refusal("SC_VOCAB_MALFORMED", where, "a basis code must be a string");
      if (!BASIS_CODES.has(pairing)) return refusal("SC_VOCAB_UNKNOWN_CODE", where, "the canonical table has no such basis code");
      if (!(admitted[code] ?? []).includes(pairing)) return refusal("SC_VOCAB_BASIS_MISMATCH", where, "this code does not admit that basis");
    }
    basis[code] = Object.freeze([...new Set(pairings as string[])].sort());
  }
  for (const code of declared) if (!Object.hasOwn(basis, code)) return refusal("SC_VOCAB_BASIS_MISMATCH", `${at}.basis`, "each declared code needs a basis");
  return ok(deepFreeze({ values, basis }));
}

/** §SC1: the object boundary. Every malformed input becomes a diagnostic, never a throw. */
export function loadVocabulary(input: unknown): Result<VocabularyDoc> {
  const projected = toJsonValue(input);
  if (!projected.ok) return refusal("SC_VOCAB_MALFORMED", "vocabulary", `not plain JSON (${projected.reason})`);
  const raw = projected.value;
  if (!isRecord(raw)) return refusal("SC_VOCAB_MALFORMED", "vocabulary", "a vocabulary must be a plain object");
  if (Object.keys(raw).some((key) => !ROOT_KEYS.has(key))) return refusal("SC_VOCAB_FORMAT", "vocabulary", "the format declares format, version and axes only");
  if (typeof raw.format !== "string") return refusal("SC_VOCAB_MALFORMED", "format", "format must be a string");
  if (raw.format !== VOCAB_FORMAT) return refusal("SC_VOCAB_FORMAT", "format", `format must be ${VOCAB_FORMAT}`);
  if (typeof raw.version !== "string") return refusal("SC_VOCAB_MALFORMED", "version", "version must be a string");
  if (raw.version !== raw.version.trim() || raw.version === "") return refusal("SC_VOCAB_FORMAT", "version", "version must be a non-empty trimmed string");
  if (!isRecord(raw.axes)) return refusal("SC_VOCAB_MALFORMED", "axes", "axes must be a plain object");
  const axes: Partial<Record<AxisId, VocabularyAxis>> = {};
  for (const key of Object.keys(raw.axes).sort()) {
    if (!(AXIS_IDS as readonly string[]).includes(key)) return refusal("SC_VOCAB_UNKNOWN_AXIS", "axes", "an axis outside the closed set is declared");
    const loaded = loadAxis(key as AxisId, raw.axes[key]);
    if (!loaded.ok) return refuse<VocabularyDoc>(...loaded.diagnostics);
    axes[key as AxisId] = loaded.value;
  }
  if (AXIS_IDS.some((axis) => axes[axis] === undefined)) return refusal("SC_VOCAB_FORMAT", "axes", "every axis of the closed set must be declared");
  return ok(deepFreeze({ format: VOCAB_FORMAT, version: raw.version, axes: axes as Readonly<Record<AxisId, VocabularyAxis>> }));
}

const TEMPLATE_ID = "status-confidence-vocabulary";
/** The gate's five change classes as §SC1 maps them: a patch, or a re-registration, changes no vocabulary shape. */
const CHANGE_CLASS: Readonly<Record<SemVerChangeClass, "minor" | "major" | "none">> = Object.freeze({
  initial: "major", major: "major", minor: "minor", patch: "none", idempotent: "none",
});

/** The gate's document for a vocabulary: one node type per declared code, and per reality code/basis pairing. */
function metamodelDocument(doc: VocabularyDoc, version: string): MetamodelTemplateDocument {
  const node_types: Record<string, MetamodelNodeTypeDecl> = {};
  for (const axis of AXIS_IDS) {
    const declared = doc.axes[axis];
    for (const code of declared.values) {
      node_types[`${axis}__${code}`] = {};
      for (const basis of declared.basis?.[code] ?? []) node_types[`${axis}__${code}__${basis}`] = {};
    }
  }
  return { metamodel_version: "engram.metamodel/v1", lineage: "engram", id: TEMPLATE_ID, version, node_types };
}

/** §SC1: the class of the change from `a` to `b`, decided by the real gate over the pair the two documents build. */
export function classifyVocabChange(a: VocabularyDoc, b: VocabularyDoc): Result<"minor" | "major" | "none"> {
  const parent = metamodelDocument(a, a.version);
  const registered = evaluateSemVerGate(parent);
  if (registered.status !== "accepted") return refusal("SC_VOCAB_FORMAT", "version", `the gate refused the parent vocabulary (${registered.diagnostics[0]?.code ?? "no diagnostic"})`);
  const digest = registered.templateDigestSha256;
  const pin = { id: TEMPLATE_ID, version: a.version, contentDigest: digest.slice("sha256:".length) };
  const candidate = { ...metamodelDocument(b, b.version), ...(b.version === a.version ? {} : { parent_pin: pin }) };
  const registry = [{ lineage: "engram" as const, templateId: TEMPLATE_ID, templateVersion: a.version, templateDigestSha256: digest, document: parent }];
  const verdict = evaluateSemVerGate(candidate, { registry });
  if (verdict.status !== "accepted") return refusal("SC_VOCAB_FORMAT", "version", `the gate refused the version progression (${verdict.diagnostics[0]?.code ?? "no diagnostic"})`);
  return ok(CHANGE_CLASS[verdict.changeClass]);
}
