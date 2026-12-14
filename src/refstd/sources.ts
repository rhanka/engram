// Sector reference-standard engine, lot N1: source ledger permissions (r3 §3, r4 §1, erratum r4.1 §2).

export const SOURCE_ACCESS_VALUES = Object.freeze(["anonymous", "terms-accepted", "member", "licensed"] as const);
export const HOLD_SCOPES = Object.freeze(["nowhere", "tenant", "forge"] as const);
export const PROCESS_SCOPES = Object.freeze(["no", "tenant", "forge"] as const);
export const PUBLISH_SCOPES = Object.freeze(["no", "yes"] as const);
export const SOURCE_REFUSAL_CODES = Object.freeze([
  "refstd-source-invalid",
  "refstd-source-scope-widened",
  "refstd-source-terms-changed",
] as const);

export type SourceAccess = (typeof SOURCE_ACCESS_VALUES)[number];
export type HoldScope = (typeof HOLD_SCOPES)[number];
export type ProcessScope = (typeof PROCESS_SCOPES)[number];
export type PublishScope = (typeof PUBLISH_SCOPES)[number];
export type SourceRefusalCode = (typeof SOURCE_REFUSAL_CODES)[number];

export interface SourceRecord {
  readonly locator: string;
  readonly sha256: string;
  readonly access: SourceAccess;
  readonly termsDigest: string;
  readonly acceptor?: string;
  readonly licence?: string;
  readonly hold: HoldScope;
  readonly holdDecider?: string;
  readonly holdBasis?: string;
  readonly process: ProcessScope;
  readonly processDecider?: string;
  readonly processBasis?: string;
  readonly publish: PublishScope;
  readonly publishDecider?: string;
  readonly publishBasis?: string;
}

export interface PermissionOptions {
  readonly allowlistedLicences?: ReadonlySet<string> | readonly string[];
  readonly currentTermsDigest?: string;
  readonly previous?: SourceRecord;
}

export interface SourcePermissionOk {
  readonly status: "ok";
  readonly locator: string;
  readonly sha256: string;
  readonly access: SourceAccess;
  readonly termsDigest: string;
  readonly licence: string;
  readonly hold: HoldScope;
  readonly process: ProcessScope;
  readonly publish: PublishScope;
  readonly pending: boolean;
  readonly open: boolean;
  readonly manifestLine: string;
}

export interface SourcePermissionRefused {
  readonly status: "refused";
  readonly code: SourceRefusalCode;
  readonly field: string;
  readonly message: string;
}

export type PermissionResult = SourcePermissionOk | SourcePermissionRefused;

const OPT_TEXT = ["acceptor", "licence", "holdDecider", "holdBasis", "processDecider", "processBasis", "publishDecider", "publishBasis"] as const;
const SOURCE_FIELDS = new Set<string>(["locator", "sha256", "access", "termsDigest", "hold", "process", "publish", ...OPT_TEXT]);
const HOLD_RANK: Record<HoldScope, number> = { nowhere: 0, tenant: 1, forge: 2 };
const PROCESS_RANK: Record<ProcessScope, number> = { no: 0, tenant: 1, forge: 2 };
const SHA256_RE = /^[0-9a-f]{64}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isSha256 = (v: unknown): v is string => typeof v === "string" && SHA256_RE.test(v);
const isKnownText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";
const inList = <T extends string>(allowed: readonly T[], v: unknown): v is T => typeof v === "string" && (allowed as readonly string[]).includes(v);
const refuse = (code: SourceRefusalCode, field: string, message: string): SourcePermissionRefused => Object.freeze({ status: "refused", code, field, message });

function validateShape(source: unknown): SourceRecord | SourcePermissionRefused {
  if (!isRecord(source)) return refuse("refstd-source-invalid", "source", "source must be a record");
  for (const key of Object.keys(source)) {
    if (!SOURCE_FIELDS.has(key)) return refuse("refstd-source-invalid", key, `unknown source field: ${key}`);
  }
  if (!isKnownText(source.locator)) return refuse("refstd-source-invalid", "locator", "locator is required");
  if (!isSha256(source.sha256)) return refuse("refstd-source-invalid", "sha256", "sha256 must be 64 lowercase hex digits");
  if (!isSha256(source.termsDigest)) return refuse("refstd-source-invalid", "termsDigest", "termsDigest must be 64 lowercase hex digits");
  if (!inList(SOURCE_ACCESS_VALUES, source.access)) return refuse("refstd-source-invalid", "access", "invalid access value");
  if (!inList(HOLD_SCOPES, source.hold)) return refuse("refstd-source-invalid", "hold", "invalid hold scope");
  if (!inList(PROCESS_SCOPES, source.process)) return refuse("refstd-source-invalid", "process", "invalid process scope");
  if (!inList(PUBLISH_SCOPES, source.publish)) return refuse("refstd-source-invalid", "publish", "invalid publish scope");
  for (const field of OPT_TEXT) {
    if (source[field] !== undefined && typeof source[field] !== "string") return refuse("refstd-source-invalid", field, `${field} must be a string`);
  }
  return source as unknown as SourceRecord;
}

function toAllowSet(allow: unknown): ReadonlySet<string> | undefined | SourcePermissionRefused {
  if (allow === undefined) return undefined;
  if (allow instanceof Set && [...allow].every((x) => typeof x === "string")) return allow as ReadonlySet<string>;
  if (Array.isArray(allow) && allow.every((x) => typeof x === "string")) return new Set(allow);
  return refuse("refstd-source-invalid", "allowlistedLicences", "allowlistedLicences must be a set or string array");
}

function validateRules(s: SourceRecord, allowSet?: ReadonlySet<string>): SourcePermissionRefused | undefined {
  const deciderChecks: readonly [string, string, string | undefined, string][] = [
    [s.hold, "nowhere", s.holdDecider, "holdDecider"],
    [s.process, "no", s.processDecider, "processDecider"],
    [s.publish, "no", s.publishDecider, "publishDecider"],
  ];
  for (const [scope, def, decider, field] of deciderChecks) {
    if (scope !== def && !isKnownText(decider)) return refuse("refstd-source-invalid", field, `${field} is required when permission is granted`);
  }
  if (PROCESS_RANK[s.process] > HOLD_RANK[s.hold]) return refuse("refstd-source-scope-widened", "process", "process cannot be wider than hold");
  if ((s.access === "member" || s.access === "licensed") && (s.hold === "forge" || s.process === "forge")) {
    return refuse("refstd-source-scope-widened", s.hold === "forge" ? "hold" : "process", "member and licensed access cap at tenant");
  }
  if (s.publish === "yes" && (!isKnownText(s.licence) || (allowSet !== undefined && !allowSet.has(s.licence)))) {
    return refuse("refstd-source-invalid", "licence", "ledger publish = yes requires a listed licence");
  }
  return undefined;
}

function checkTermsChange(s: SourceRecord, opts: PermissionOptions): SourcePermissionRefused | undefined {
  if (opts.currentTermsDigest !== undefined && !isSha256(opts.currentTermsDigest)) {
    return refuse("refstd-source-invalid", "currentTermsDigest", "currentTermsDigest must be 64 lowercase hex digits");
  }
  if (opts.previous !== undefined && (!isRecord(opts.previous) || !isSha256(opts.previous.termsDigest))) {
    return refuse("refstd-source-invalid", "previous", "previous must be a source record with a valid termsDigest");
  }
  const changed = (opts.currentTermsDigest !== undefined && opts.currentTermsDigest !== s.termsDigest) || (opts.previous !== undefined && opts.previous.termsDigest !== s.termsDigest);
  if (changed && (s.hold !== "nowhere" || s.process !== "no" || s.publish !== "no" || (s.licence ?? "").trim().length > 0)) {
    return refuse("refstd-source-terms-changed", "termsDigest", "terms changed: hold, process, publish and licence must reset");
  }
  return undefined;
}

/** Formats the sorted-closure manifest line for one source (r4 §1). */
export function sourceManifestLine(s: Pick<SourceRecord, "sha256" | "termsDigest" | "access" | "licence" | "hold" | "process">): string {
  return `${s.sha256}\t${s.termsDigest}\t${s.access}\t${s.licence ?? ""}\t${s.hold}\t${s.process}`;
}

/** Validates a source ledger record and computes effective permissions, `pending`, and `open`. */
export function permissionOf(source: SourceRecord, options?: PermissionOptions): PermissionResult {
  if (options !== undefined && !isRecord(options)) return refuse("refstd-source-invalid", "options", "options must be an object");
  const valid = validateShape(source);
  if ("status" in valid) return valid;
  const opts = (options ?? {}) as PermissionOptions;
  const allowSet = toAllowSet(opts.allowlistedLicences);
  if (allowSet !== undefined && "status" in allowSet) return allowSet;
  const err = validateRules(valid, allowSet) ?? checkTermsChange(valid, opts);
  if (err) return err;
  const licence = valid.licence ?? "";
  const pending = valid.hold === "nowhere" && valid.process === "no" && valid.publish === "no";
  const basisKnown = valid.holdBasis !== "unknown" && valid.processBasis !== "unknown" && valid.publishBasis !== "unknown";
  const open =
    allowSet !== undefined && isKnownText(licence) && allowSet.has(licence) &&
    valid.hold !== "nowhere" && valid.process !== "no" && valid.publish === "yes" &&
    basisKnown && (valid.access !== "terms-accepted" || valid.acceptor !== "unknown");
  return Object.freeze({
    status: "ok", locator: valid.locator, sha256: valid.sha256, access: valid.access, termsDigest: valid.termsDigest,
    licence, hold: valid.hold, process: valid.process, publish: valid.publish, pending, open, manifestLine: sourceManifestLine(valid),
  });
}
