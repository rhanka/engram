import { isRecord } from "../profile-validate.js";
import { ok, refusal, type Result, type ScDiagCode, type ScDiagnostic } from "./diagnostics.js";
import { CANONICAL, UNKNOWN_AXIS_VALUE, type AxisValue, type RealityBasisCode, type RealityCode } from "./vocabulary.js";

const compatibility = {
  observed: ["existing"],
  production: ["existing"],
  in_force: ["existing", "planned"],
  design: ["in_design", "proposed"],
  roadmap: ["planned"],
  option: ["proposed"],
  withdrawal: ["retired", "abandoned"],
  cancellation: ["abandoned"],
  target: ["planned", "proposed"],
  proposal: ["proposed"],
  certification: ["existing"],
  file_existence: ["existing"],
  planned_deployment: ["planned"],
} as const satisfies Record<string, readonly RealityCode[]>;

export type EvidenceKind = keyof typeof compatibility;
const insufficient = new Set<EvidenceKind>(["target", "proposal", "certification", "file_existence", "planned_deployment"]);
const realityCodes = new Set<unknown>(CANONICAL.reality.values);

export interface Evidence {
  readonly kind: EvidenceKind;
  readonly subjectKey: string;
  readonly period: string;
  readonly supports: RealityCode;
}

interface RealityCandidate {
  readonly value: AxisValue;
  readonly subjectKey: string;
  readonly period: string;
}
type ValidatedCandidate = RealityCandidate & { readonly value: Extract<AxisValue, { axis: "reality" }> };

export interface RealityVerdict {
  readonly value: AxisValue;
  readonly arbitration: boolean;
  readonly refused: boolean;
  readonly considered: number;
  readonly ignored: number;
  readonly notices: readonly ScDiagnostic[];
}

function own(input: object, key: string): unknown {
  if (!Object.hasOwn(input, key)) return undefined;
  return Object.getOwnPropertyDescriptor(input, key)?.value;
}

function readCandidate(input: unknown): ValidatedCandidate | undefined {
  if (!isRecord(input)) return undefined;
  const axisValue: unknown = own(input, "value");
  const subjectKey: unknown = own(input, "subjectKey");
  const period: unknown = own(input, "period");
  if (typeof subjectKey !== "string" || typeof period !== "string" || !isRecord(axisValue)) return undefined;
  const axis: unknown = own(axisValue, "axis");
  const value: unknown = own(axisValue, "value");
  const basis: unknown = own(axisValue, "basis");
  if (axis !== "reality" || !realityCodes.has(value)) return undefined;
  const allowedBasis: readonly string[] = CANONICAL.reality.basis[value as RealityCode];
  if (typeof basis !== "string" || !allowedBasis.includes(basis)) return undefined;
  return { subjectKey, period, value: { axis, value: value as RealityCode, basis: basis as RealityBasisCode } };
}

function readEvidence(input: unknown): Evidence | undefined {
  if (!isRecord(input)) return undefined;
  const kind: unknown = own(input, "kind");
  const supports: unknown = own(input, "supports");
  const subjectKey: unknown = own(input, "subjectKey");
  const period: unknown = own(input, "period");
  if (typeof kind !== "string" || !Object.hasOwn(compatibility, kind) || !realityCodes.has(supports) ||
      typeof subjectKey !== "string" || typeof period !== "string") return undefined;
  return { kind: kind as EvidenceKind, supports: supports as RealityCode, subjectKey, period };
}

function classify(candidate: ValidatedCandidate, evidence: readonly Evidence[]): Result<RealityVerdict> {
  const notices: ScDiagnostic[] = [];
  function notice(code: ScDiagCode, path: string, detail: string): void {
    const result = refusal<never>(code, path, detail);
    if (!result.ok) notices.push(...result.diagnostics);
  }

  const supported = new Set<RealityCode>();
  let considered = 0;
  for (const [index, item] of evidence.entries()) {
    if (item.subjectKey !== candidate.subjectKey || item.period !== candidate.period) continue;
    const compatible: readonly RealityCode[] = compatibility[item.kind];
    if (!compatible.includes(item.supports)) {
      notice("SC_REALITY_INCOMPATIBLE", `evidence[${index}].supports`, "reality code is incompatible with the evidence kind");
      continue;
    }
    considered++;
    if (!insufficient.has(item.kind)) supported.add(item.supports);
  }

  const counts = { considered, ignored: evidence.length - considered };
  const unknown = UNKNOWN_AXIS_VALUE.reality;
  const asserted = candidate.value.value !== "unknown";
  let refused = false;
  let arbitration = false;
  let value = unknown;

  if (supported.size >= 2) {
    refused = asserted;
    arbitration = true;
    notice("SC_REALITY_CONFLICT", "evidence", "sufficient evidence supports conflicting reality codes");
  } else if (supported.has(candidate.value.value)) {
    value = candidate.value;
  } else if (asserted && considered > 0) {
    refused = true;
    arbitration = supported.size === 1;
    if (arbitration) {
      notice("SC_REALITY_CONTRARY", "evidence", "sufficient evidence supports a different reality code");
    } else {
      notice("SC_REALITY_INSUFFICIENT_ONLY", "evidence", "considered evidence is insufficient to assert a reality code");
    }
  }

  return ok({ value, arbitration, refused, ...counts, notices });
}

export function evaluateReality(c: RealityCandidate, e: readonly Evidence[]): Result<RealityVerdict> {
  try {
    const candidate = readCandidate(c);
    if (!candidate) return refusal("SC_REALITY_MALFORMED", "candidate", "expected a scoped reality value with a valid basis");
    if (!Array.isArray(e)) return refusal("SC_REALITY_MALFORMED", "evidence", "expected an evidence array");

    const evidence: Evidence[] = [];
    const length: unknown = own(e, "length");
    if (typeof length !== "number" || !Number.isInteger(length) || length < 0 || length > 0xffffffff) {
      return refusal("SC_REALITY_MALFORMED", "evidence", "expected a valid evidence array length");
    }
    for (let index = 0; index < length; index++) {
      const item = readEvidence(own(e, String(index)));
      if (!item) return refusal("SC_REALITY_MALFORMED", `evidence[${index}]`, "expected scoped evidence with valid codes");
      evidence.push(item);
    }
    return classify(candidate, evidence);
  } catch {
    return refusal("SC_REALITY_MALFORMED", "reality", "candidate and evidence must be readable");
  }
}
