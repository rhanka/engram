import { types } from "node:util";
import { toJsonValue } from "../../json-value.js";
import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { MetamodelDiagnosticCode } from "../../metamodel/diagnostics.js";
import { canonicalizeConfinedPath } from "../../metamodel/validate-projections.js";
import { isExactVersion } from "../../ontology-guardian/admission.js";
import type { Receipt } from "../../ontology-guardian/catalog.js";
import { isDigest, type DigestEvidence } from "../../ontology-guardian/types.js";
import { isRecord } from "../../profile-validate.js";
import { isPinnedSourceRevision, type ThirdPartyAuthRequest } from "./auth.js";
import type { ThirdPartyLineageId, ThirdPartyProvenance, ThirdPartyPublisherCharter, ThirdPartyVisibility } from "./contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_SEVERITY, createThirdPartyDiagnostic, type ThirdPartyDiagnostic, type ThirdPartyDiagnosticCode } from "./diagnostics.js";

/** One third-party template submitted for admission; `admitThirdPartyTemplate` reads it as untrusted data. */
export interface ThirdPartyAdmissionRequest extends Omit<ThirdPartyAuthRequest, "rawSha256"> {
  readonly visibility: ThirdPartyVisibility;
  /** Exact authored bytes: always required to validate, whatever the row later stores (OD-4). */
  readonly templateBytes: Uint8Array;
  readonly corpusDigest: string;
  readonly resultEvidence: DigestEvidence;
  readonly receipts: readonly Receipt[];
  readonly expectedDigests?: Partial<ThirdPartyAdmissionDigests>;
}
export interface ThirdPartyAdmissionDigests {
  readonly rawSha256: Sha256Digest;
  readonly templateDigestSha256: Sha256Digest;
  readonly presentationDigest: Sha256Digest;
  readonly pinsDigest: Sha256Digest;
  readonly bundleDigest: Sha256Digest;
}

const MAX_DEPTH = 256;
const MAX_SIZE = 2 ** 23;
const MAX_TEXT = 2 ** 16;
/** The members read as bytes, and the one text a stored row may hold beyond MAX_TEXT. */
const RAW_BYTES: ReadonlySet<string> = new Set(["request.templateBytes", "storedEntry.row.pinnedRawBytes"]);
const RAW_TEXT = "storedEntry.row.pinnedBundleJson";
export const VISIBILITY_RE = /^(?:public|private:[a-z0-9][a-z0-9-]*)$/;
// The two writerMandate members stay known here so that the auth stage answers them with its own code.
const REQUEST_KEYS = ["lineage", "callerProvider", "wireEnvelope", "envelopeDigest", "provenance", "visibility", "templateBytes", "corpusDigest", "resultEvidence", "receipts", "expectedDigests", "writerMandate", "writerMandateId"];
const PROVENANCE_KEYS = ["sourceRepo", "sourcePath", "sourceRevision", "sourceTag", "validatorPin", "licenceClosure", "coverage"];
export const DIGEST_KEYS = ["rawSha256", "templateDigestSha256", "presentationDigest", "pinsDigest", "bundleDigest"] as const;
export const SYNTAX = "MM_SYNTAX_NON_PLAIN_OBJECT";

export type Code = ThirdPartyDiagnosticCode | MetamodelDiagnosticCode;
export class Refused extends Error {
  constructor(readonly code: Code, readonly path: string, message: string) { super(message); }
}
/** A stored entry, or a port, that does not answer what it must (stage 12). */
export class IntegrityRefused extends Refused {
  constructor(path: string, message: string) { super("MM_DIGEST_MISMATCH", path, message); }
}
export const diag = (code: Code, path: string, message: string, lineage: ThirdPartyLineageId | null = null, subject = "request"): ThirdPartyDiagnostic =>
  createThirdPartyDiagnostic({ code, severity: code in THIRD_PARTY_DIAGNOSTIC_SEVERITY ? THIRD_PARTY_DIAGNOSTIC_SEVERITY[code as ThirdPartyDiagnosticCode] : "error", path, lineage, subject, message });
const holdsExactly = (value: unknown, keys: string): value is Record<string, unknown> => isRecord(value) && Object.keys(value).sort().join() === keys;
export const unknownKey = (value: object, keys: readonly string[]): string | undefined => Object.keys(value).find((key) => !keys.includes(key));

/** Stage 1: one bounded frozen copy of plain data. A proxy is refused before any trap can run, an accessor is never run. */
export function snapshot(raw: unknown, path: string, depth: number, state: { size: number }): unknown {
  state.size += 8 + (typeof raw === "string" ? raw.length : 0);
  if (state.size > MAX_SIZE || depth > MAX_DEPTH) throw new Refused(SYNTAX, path, "value exceeds the size or depth bound");
  if (raw === undefined) return raw;
  if (typeof raw !== "object" || raw === null) {
    if (!toJsonValue(raw).ok || (typeof raw === "string" && raw.length > (path === RAW_TEXT ? MAX_SIZE : MAX_TEXT))) throw new Refused(SYNTAX, path, "value must be bounded plain data");
    return raw;
  }
  if (RAW_BYTES.has(path) && types.isUint8Array(raw)) return new Uint8Array(raw);
  const isArray = !types.isProxy(raw) && Array.isArray(raw);
  const prototype: unknown = types.isProxy(raw) ? undefined : Object.getPrototypeOf(raw);
  if (isArray ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw new Refused(SYNTAX, path, "value must be a plain object or array, never a proxy");
  const keys = Reflect.ownKeys(raw).filter((key) => !isArray || key !== "length");
  if (isArray && (keys.length !== raw.length || keys.some((key, index) => key !== String(index)))) throw new Refused(SYNTAX, path, "array must be dense and hold its elements alone");
  const copy: Record<string, unknown> = {};
  for (const key of keys) {
    if (typeof key !== "string" || key.length > MAX_TEXT || !toJsonValue(key).ok) throw new Refused(SYNTAX, path, "member names must be bounded well-formed strings");
    const at = isArray ? `${path}[${key}]` : `${path}.${key}`;
    if (key === "__proto__") throw new Refused("MM_SYNTAX_FORBIDDEN_PROTO_KEY", at, "__proto__ is no member name");
    const member = Object.getOwnPropertyDescriptor(raw, key)!;
    if (!("value" in member) || member.enumerable !== true) throw new Refused(SYNTAX, at, "member must be an enumerable data property");
    state.size += key.length;
    copy[key] = snapshot(member.value, at, depth + 1, state);
  }
  return Object.freeze(isArray ? keys.map((key) => copy[key as string]) : copy);
}

/** Closed provenance (§2.4) with its licence closure and coverage record (§4.8). */
export function checkProvenance(provenance: ThirdPartyProvenance, charter: ThirdPartyPublisherCharter, visibility: string, push: (code: Code, path: string, message: string) => void): void {
  const stray = unknownKey(provenance, PROVENANCE_KEYS);
  if (stray !== undefined) push(SYNTAX, `provenance.${stray}`, "provenance states a member outside its closed schema");
  if (typeof provenance.sourcePath !== "string" || provenance.sourcePath === "" || !canonicalizeConfinedPath(provenance.sourcePath).safe) push("MM_FILE_SHAPE_PATH_ESCAPE", "provenance.sourcePath", "sourcePath must be a confined POSIX relative path");
  if (provenance.sourceTag !== undefined && typeof provenance.sourceTag !== "string") push(SYNTAX, "provenance.sourceTag", "sourceTag must be a string");
  const { validatorPin: pin, licenceClosure: closure, coverage } = provenance as unknown as Record<string, unknown>;
  if (!holdsExactly(pin, "commitSha,packageName,version") || pin.packageName !== "@sentropic/engram" || !isExactVersion(pin.version) || !isPinnedSourceRevision(pin.commitSha)) push("MM_TP_PROVENANCE_COMMIT_NOT_PINNED", "provenance.validatorPin", "validatorPin must name @sentropic/engram at an exact version and commit");
  const allowed: readonly unknown[] = charter.licenceAllowlist;
  if (!holdsExactly(closure, "closureDigest,licences") || !isDigest(closure.closureDigest) || !Array.isArray(closure.licences) || closure.licences.length === 0 || !closure.licences.every((licence) => allowed.includes(licence))) {
    push("MM_TP_LICENCE_NOT_ALLOWED", "provenance.licenceClosure", `licenceClosure must hold chartered licences alone and a closure digest${visibility === "public" ? "" : " (refused fail-closed: the mandate on private entries is open question U10)"}`);
  }
  if (!holdsExactly(coverage, "coverageDigest,declaredLimits") || typeof coverage.declaredLimits !== "string" || coverage.declaredLimits.trim() === "" || !isDigest(coverage.coverageDigest)) push("MM_TP_COVERAGE_MISSING", "provenance.coverage", "coverage must state declaredLimits and a coverage digest");
}

/** Stage 1 entry: the closed, plain, frozen request. Throws `Refused`, which `admitThirdPartyTemplate` answers. */
export function readAdmissionRequest(raw: unknown): ThirdPartyAdmissionRequest {
  const request = snapshot(raw, "request", 0, { size: 0 }) as ThirdPartyAdmissionRequest;
  if (!isRecord(request)) throw new Refused(SYNTAX, "request", "request must be a plain object");
  const stray = unknownKey(request, REQUEST_KEYS);
  if (stray !== undefined) throw new Refused(SYNTAX, `request.${stray}`, "request states a member outside its closed schema");
  const { templateBytes, visibility, provenance, expectedDigests = {} } = request;
  if (!types.isUint8Array(templateBytes) || !Array.isArray(request.receipts) || !isRecord(provenance) || !isRecord(expectedDigests)) throw new Refused(SYNTAX, "request", "templateBytes, receipts, provenance and expectedDigests must have their declared shapes");
  if (typeof visibility !== "string" || !VISIBILITY_RE.test(visibility)) throw new Refused(SYNTAX, "request.visibility", "visibility must be public or private:<tenant>");
  return request;
}
