// Sector reference-standard engine, lot N1: source ledger permissions (r3 §3, r4 §1, erratum r4.1 §2).

export const SOURCE_ACCESS_VALUES = Object.freeze(["anonymous", "terms-accepted", "member", "licensed"] as const);
export const HOLD_SCOPES = Object.freeze(["nowhere", "tenant", "forge"] as const); export const PROCESS_SCOPES = Object.freeze(["no", "tenant", "forge"] as const);
export const PUBLISH_SCOPES = Object.freeze(["no", "yes"] as const);
export const SOURCE_REFUSAL_CODES = Object.freeze(["refstd-source-invalid", "refstd-source-scope-widened", "refstd-source-terms-changed"] as const);

export type SourceAccess = (typeof SOURCE_ACCESS_VALUES)[number]; export type HoldScope = (typeof HOLD_SCOPES)[number];
export type ProcessScope = (typeof PROCESS_SCOPES)[number]; export type PublishScope = (typeof PUBLISH_SCOPES)[number];
export type SourceRefusalCode = (typeof SOURCE_REFUSAL_CODES)[number];

export interface SourceRecord {
  readonly locator: string; readonly sha256: string; readonly access: SourceAccess; readonly termsDigest: string;
  readonly acceptor?: string; readonly licence?: string; readonly hold: HoldScope; readonly holdDecider?: string;
  readonly holdBasis?: string; readonly process: ProcessScope; readonly processDecider?: string; readonly processBasis?: string;
  readonly publish: PublishScope; readonly publishDecider?: string; readonly publishBasis?: string;
  readonly decisionTermsDigest?: string; readonly termsDecider?: string;
}

export interface PermissionOptions {
  readonly allowlistedLicences?: ReadonlySet<string> | readonly string[];
  readonly currentTermsDigest?: string; readonly previous?: SourceRecord;
}

export interface SourcePermissionOk {
  readonly status: "ok"; readonly locator: string; readonly sha256: string; readonly access: SourceAccess;
  readonly termsDigest: string; readonly licence: string; readonly hold: HoldScope; readonly process: ProcessScope;
  readonly publish: PublishScope; readonly pending: boolean; readonly open: boolean; readonly manifestLine: string;
}

export interface SourcePermissionRefused {
  readonly status: "refused"; readonly code: SourceRefusalCode; readonly field: string; readonly message: string;
}

export type PermissionResult = SourcePermissionOk | SourcePermissionRefused;

const OPT_TEXT = ["acceptor", "licence", "holdDecider", "holdBasis", "processDecider", "processBasis", "publishDecider", "publishBasis", "termsDecider"] as const;
const SOURCE_FIELDS = new Set<string>(["locator", "sha256", "access", "termsDigest", "hold", "process", "publish", "decisionTermsDigest", ...OPT_TEXT]);
const OPTION_FIELDS = new Set<string>(["allowlistedLicences", "currentTermsDigest", "previous"]);
const HOLD_RANK: Record<HoldScope, number> = { nowhere: 0, tenant: 1, forge: 2 };
const PROCESS_RANK: Record<ProcessScope, number> = { no: 0, tenant: 1, forge: 2 };
const SHA256_RE = /^[0-9a-f]{64}$/; const LICENCE_DELIM_RE = /[\t\r\n]/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isSha256 = (v: unknown): v is string => typeof v === "string" && SHA256_RE.test(v);
const isKnownText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";
const inList = <T extends string>(allowed: readonly T[], v: unknown): v is T => typeof v === "string" && (allowed as readonly string[]).includes(v);
const refuse = (code: SourceRefusalCode, field: string, message: string): SourcePermissionRefused => Object.freeze({ status: "refused", code, field, message });

function ownCopy(source: unknown, allowed: ReadonlySet<string>, label: string): Record<string, unknown> | SourcePermissionRefused {
  if (!isRecord(source)) return refuse("refstd-source-invalid", label, `${label} must be a record`);
  if (Object.getOwnPropertySymbols(source).length > 0) return refuse("refstd-source-invalid", label, `${label} must not carry symbol properties`);
  for (const key of Object.getOwnPropertyNames(source)) if (!allowed.has(key)) return refuse("refstd-source-invalid", key, `unknown ${label} field: ${key}`);
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (desc === undefined) continue;
    if (!("value" in desc)) return refuse("refstd-source-invalid", key, `${key} must be a data property`);
    if (!desc.enumerable) return refuse("refstd-source-invalid", key, `${key} must be enumerable`);
    out[key] = desc.value;
  }
  return out;
}

function validateShape(copy: Record<string, unknown>): SourceRecord | SourcePermissionRefused {
  const s = copy as unknown as SourceRecord;
  if (!isKnownText(s.locator)) return refuse("refstd-source-invalid", "locator", "locator is required");
  if (!isSha256(s.sha256)) return refuse("refstd-source-invalid", "sha256", "sha256 must be 64 lowercase hex digits");
  if (!isSha256(s.termsDigest)) return refuse("refstd-source-invalid", "termsDigest", "termsDigest must be 64 lowercase hex digits");
  if (!inList(SOURCE_ACCESS_VALUES, s.access)) return refuse("refstd-source-invalid", "access", "invalid access value");
  if (!inList(HOLD_SCOPES, s.hold)) return refuse("refstd-source-invalid", "hold", "invalid hold scope");
  if (!inList(PROCESS_SCOPES, s.process)) return refuse("refstd-source-invalid", "process", "invalid process scope");
  if (!inList(PUBLISH_SCOPES, s.publish)) return refuse("refstd-source-invalid", "publish", "invalid publish scope");
  for (const field of OPT_TEXT) if (s[field] !== undefined && typeof s[field] !== "string") return refuse("refstd-source-invalid", field, `${field} must be a string`);
  if (typeof s.licence === "string" && LICENCE_DELIM_RE.test(s.licence)) return refuse("refstd-source-invalid", "licence", "licence must not contain tab or line-break characters");
  if (s.decisionTermsDigest !== undefined && !isSha256(s.decisionTermsDigest)) return refuse("refstd-source-invalid", "decisionTermsDigest", "decisionTermsDigest must be 64 lowercase hex digits");
  return Object.freeze({ ...copy }) as unknown as SourceRecord;
}

function toAllowSet(allow: unknown): ReadonlySet<string> | undefined | SourcePermissionRefused {
  if (allow === undefined) return undefined;
  try {
    const out = new Set<string>();
    if (allow instanceof Set) { for (const x of allow as ReadonlySet<unknown>) { if (typeof x !== "string") return refuse("refstd-source-invalid", "allowlistedLicences", "allowlistedLicences must be a set or string array"); out.add(x); } return out; }
    if (Array.isArray(allow)) { for (let i = 0; i < allow.length; i += 1) { const x: unknown = allow[i]; if (typeof x !== "string") return refuse("refstd-source-invalid", "allowlistedLicences", "allowlistedLicences must be a set or string array"); out.add(x); } return out; }
  } catch { /* fall through to the refusal below */ }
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
  const licence = s.licence;
  if (s.publish === "yes" && !(allowSet !== undefined && isKnownText(licence) && allowSet.has(licence))) {
    return refuse("refstd-source-invalid", "licence", "ledger publish = yes requires a listed licence");
  }
  return undefined;
}

function checkTermsChange(s: SourceRecord, current: unknown, prevDigest: string | undefined): SourcePermissionRefused | undefined {
  if (current !== undefined && !isSha256(current)) return refuse("refstd-source-invalid", "currentTermsDigest", "currentTermsDigest must be 64 lowercase hex digits");
  const changed = (current !== undefined && current !== s.termsDigest) || (prevDigest !== undefined && prevDigest !== s.termsDigest);
  if (!changed) return undefined;
  const grants = s.hold !== "nowhere" || s.process !== "no" || s.publish !== "no" || (s.licence ?? "").trim().length > 0;
  if (!grants) return undefined;
  const target = current !== undefined ? current : s.termsDigest;
  const renewed = s.decisionTermsDigest !== undefined && s.decisionTermsDigest === s.termsDigest && s.decisionTermsDigest === target && isKnownText(s.termsDecider);
  if (!renewed) return refuse("refstd-source-terms-changed", "termsDigest", "terms changed: kept grants require a decision bound to the new terms digest");
  return undefined;
}

/** Formats the sorted-closure manifest line for one source (r4 §1). */
export function sourceManifestLine(s: Pick<SourceRecord, "sha256" | "termsDigest" | "access" | "licence" | "hold" | "process">): string {
  try {
    const { sha256, termsDigest, access, licence, hold, process } = s;
    return `${sha256}\t${termsDigest}\t${access}\t${licence ?? ""}\t${hold}\t${process}`;
  } catch { return ""; }
}

/** Validates a source ledger record and computes effective permissions, `pending`, and `open`. */
export function permissionOf(source: SourceRecord, options?: PermissionOptions): PermissionResult {
  try {
    const copied = ownCopy(source, SOURCE_FIELDS, "source");
    if ("code" in copied) return copied as SourcePermissionRefused;
    const shaped = validateShape(copied);
    if ("code" in shaped) return shaped;
    const valid = shaped;
    let opts: Record<string, unknown> = {};
    if (options !== undefined) { const oc = ownCopy(options, OPTION_FIELDS, "options"); if ("code" in oc) return oc as SourcePermissionRefused; opts = oc; }
    let prevDigest: string | undefined;
    if (opts.previous !== undefined) {
      const pc = ownCopy(opts.previous, SOURCE_FIELDS, "previous");
      if ("code" in pc) return refuse("refstd-source-invalid", "previous", "previous must be a source record with a valid termsDigest");
      if (!isSha256(pc.termsDigest)) return refuse("refstd-source-invalid", "previous", "previous must be a source record with a valid termsDigest");
      prevDigest = pc.termsDigest;
    }
    const allowSet = toAllowSet(opts.allowlistedLicences);
    if (allowSet !== undefined && "code" in allowSet) return allowSet;
    const err = validateRules(valid, allowSet) ?? checkTermsChange(valid, opts.currentTermsDigest, prevDigest);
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
  } catch {
    return refuse("refstd-source-invalid", "source", "source could not be read safely");
  }
}
