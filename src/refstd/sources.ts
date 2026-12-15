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

type Check<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: SourcePermissionRefused };

const OPT_TEXT = ["acceptor", "licence", "holdDecider", "holdBasis", "processDecider", "processBasis", "publishDecider", "publishBasis", "termsDecider"] as const;
const SOURCE_FIELDS = new Set<string>(["locator", "sha256", "access", "termsDigest", "hold", "process", "publish", "decisionTermsDigest", ...OPT_TEXT]);
const OPTION_FIELDS = new Set<string>(["allowlistedLicences", "currentTermsDigest", "previous"]);
const HOLD_RANK: Record<HoldScope, number> = { nowhere: 0, tenant: 1, forge: 2 }; const PROCESS_RANK: Record<ProcessScope, number> = { no: 0, tenant: 1, forge: 2 };
const SHA256_RE = /^[0-9a-f]{64}$/; const LICENCE_DELIM_RE = /[\t\r\n]/;
const SET_FOR_EACH = Set.prototype.forEach; const SET_ADD = Set.prototype.add; const SET_HAS = Set.prototype.has; const ARRAY_INCLUDES = Array.prototype.includes;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isSha256 = (v: unknown): v is string => typeof v === "string" && SHA256_RE.test(v);
const isKnownText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";
const inList = <T extends string>(allowed: readonly T[], v: unknown): v is T => typeof v === "string" && ARRAY_INCLUDES.call(allowed, v);
const refuse = (code: SourceRefusalCode, field: string, message: string): SourcePermissionRefused => Object.freeze({ status: "refused", code, field, message });
const okVal = <T>(value: T): Check<T> => Object.assign(Object.create(null), { ok: true, value }); const errVal = (refusal: SourcePermissionRefused): Check<never> => Object.assign(Object.create(null), { ok: false, refusal });

function ownCopy(source: unknown, allowed: ReadonlySet<string>, label: string): Check<Record<string, unknown>> {
  if (!isRecord(source)) return errVal(refuse("refstd-source-invalid", label, `${label} must be a record`));
  if (Object.getOwnPropertySymbols(source).length > 0) return errVal(refuse("refstd-source-invalid", label, `${label} must not carry symbol properties`));
  const names = Object.getOwnPropertyNames(source);
  for (let i = 0; i < names.length; i += 1) if (!SET_HAS.call(allowed, names[i]!)) return errVal(refuse("refstd-source-invalid", names[i]!, `unknown ${label} field: ${names[i]!}`));
  const out = Object.create(null) as Record<string, unknown>;
  for (let i = 0; i < names.length; i += 1) {
    const key = names[i]!; const desc = Object.getOwnPropertyDescriptor(source, key);
    if (desc === undefined) continue;
    if (!Object.hasOwn(desc, "value")) return errVal(refuse("refstd-source-invalid", key, `${key} must be a data property`));
    if (!desc.enumerable) return errVal(refuse("refstd-source-invalid", key, `${key} must be enumerable`));
    out[key] = desc.value;
  }
  return okVal(out);
}

function validateShape(copy: Record<string, unknown>): Check<SourceRecord> {
  const s = copy as unknown as SourceRecord;
  if (!isKnownText(s.locator)) return errVal(refuse("refstd-source-invalid", "locator", "locator is required"));
  if (!isSha256(s.sha256)) return errVal(refuse("refstd-source-invalid", "sha256", "sha256 must be 64 lowercase hex digits"));
  if (!isSha256(s.termsDigest)) return errVal(refuse("refstd-source-invalid", "termsDigest", "termsDigest must be 64 lowercase hex digits"));
  if (!inList(SOURCE_ACCESS_VALUES, s.access)) return errVal(refuse("refstd-source-invalid", "access", "invalid access value"));
  if (!inList(HOLD_SCOPES, s.hold)) return errVal(refuse("refstd-source-invalid", "hold", "invalid hold scope"));
  if (!inList(PROCESS_SCOPES, s.process)) return errVal(refuse("refstd-source-invalid", "process", "invalid process scope"));
  if (!inList(PUBLISH_SCOPES, s.publish)) return errVal(refuse("refstd-source-invalid", "publish", "invalid publish scope"));
  for (let i = 0; i < OPT_TEXT.length; i += 1) { const field = OPT_TEXT[i]!; if (s[field] !== undefined && typeof s[field] !== "string") return errVal(refuse("refstd-source-invalid", field, `${field} must be a string`)); }
  if (typeof s.licence === "string" && LICENCE_DELIM_RE.test(s.licence)) return errVal(refuse("refstd-source-invalid", "licence", "licence must not contain tab or line-break characters"));
  if (s.decisionTermsDigest !== undefined && !isSha256(s.decisionTermsDigest)) return errVal(refuse("refstd-source-invalid", "decisionTermsDigest", "decisionTermsDigest must be 64 lowercase hex digits"));
  return okVal(Object.freeze(Object.assign(Object.create(null), copy)) as unknown as SourceRecord);
}

function toAllowSet(allow: unknown): Check<ReadonlySet<string> | undefined> {
  if (allow === undefined) return okVal(undefined);
  const bad = () => errVal(refuse("refstd-source-invalid", "allowlistedLicences", "allowlistedLicences must be a set or string array"));
  try {
    const out = new Set<string>();
    if (Array.isArray(allow)) {
      const len = allow.length;
      if (Object.getOwnPropertySymbols(allow).length > 0 || Object.getOwnPropertyNames(allow).length !== len + 1) return bad();
      for (let i = 0; i < len; i += 1) {
        const desc = Object.getOwnPropertyDescriptor(allow, String(i));
        if (!desc || !Object.hasOwn(desc, "value") || !desc.enumerable || typeof desc.value !== "string") return bad();
        SET_ADD.call(out, desc.value);
      }
      return okVal(out);
    }
    if (typeof allow === "object" && allow !== null) { SET_FOR_EACH.call(allow, (x: unknown) => { if (typeof x !== "string") throw new TypeError(); SET_ADD.call(out, x); }); return okVal(out); }
  } catch { /* fall through to the refusal below */ }
  return bad();
}

function validateRules(s: SourceRecord, allowSet?: ReadonlySet<string>): SourcePermissionRefused | undefined {
  if (s.hold !== "nowhere" && !isKnownText(s.holdDecider)) return refuse("refstd-source-invalid", "holdDecider", "holdDecider is required when permission is granted");
  if (s.process !== "no" && !isKnownText(s.processDecider)) return refuse("refstd-source-invalid", "processDecider", "processDecider is required when permission is granted");
  if (s.publish !== "no" && !isKnownText(s.publishDecider)) return refuse("refstd-source-invalid", "publishDecider", "publishDecider is required when permission is granted");
  if (PROCESS_RANK[s.process] > HOLD_RANK[s.hold]) return refuse("refstd-source-scope-widened", "process", "process cannot be wider than hold");
  if ((s.access === "member" || s.access === "licensed") && (s.hold === "forge" || s.process === "forge")) return refuse("refstd-source-scope-widened", s.hold === "forge" ? "hold" : "process", "member and licensed access cap at tenant");
  if (s.publish === "yes" && !(allowSet !== undefined && isKnownText(s.licence) && SET_HAS.call(allowSet, s.licence))) return refuse("refstd-source-invalid", "licence", "ledger publish = yes requires a listed licence");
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
  try { const { sha256, termsDigest, access, licence, hold, process } = s; return `${sha256}\t${termsDigest}\t${access}\t${licence ?? ""}\t${hold}\t${process}`; } catch { return ""; }
}

/** Validates a source ledger record and computes effective permissions, `pending`, and `open`. */
export function permissionOf(source: SourceRecord, options?: PermissionOptions): PermissionResult {
  try {
    const copied = ownCopy(source, SOURCE_FIELDS, "source"); if (!copied.ok) return copied.refusal;
    const shaped = validateShape(copied.value); if (!shaped.ok) return shaped.refusal;
    const valid = shaped.value;
    let opts: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    if (options !== undefined) { const oc = ownCopy(options, OPTION_FIELDS, "options"); if (!oc.ok) return oc.refusal; opts = oc.value; }
    let prevDigest: string | undefined;
    if (opts.previous !== undefined) {
      const pc = ownCopy(opts.previous, SOURCE_FIELDS, "previous");
      const ps = pc.ok ? validateShape(pc.value) : pc;
      if (!ps.ok) return refuse("refstd-source-invalid", "previous", "previous must be a valid source record");
      prevDigest = ps.value.termsDigest;
    }
    const allow = toAllowSet(opts.allowlistedLicences); if (!allow.ok) return allow.refusal;
    const allowSet = allow.value;
    const err = validateRules(valid, allowSet) ?? checkTermsChange(valid, opts.currentTermsDigest, prevDigest);
    if (err) return err;
    const licence = valid.licence ?? "";
    const pending = valid.hold === "nowhere" && valid.process === "no" && valid.publish === "no";
    const basisKnown = valid.holdBasis !== "unknown" && valid.processBasis !== "unknown" && valid.publishBasis !== "unknown";
    const open = allowSet !== undefined && isKnownText(licence) && SET_HAS.call(allowSet, licence) &&
      valid.hold !== "nowhere" && valid.process !== "no" && valid.publish === "yes" &&
      basisKnown && (valid.access !== "terms-accepted" || valid.acceptor !== "unknown");
    return Object.freeze({
      status: "ok", locator: valid.locator, sha256: valid.sha256, access: valid.access, termsDigest: valid.termsDigest,
      licence, hold: valid.hold, process: valid.process, publish: valid.publish, pending, open, manifestLine: sourceManifestLine(valid),
    });
  } catch { return refuse("refstd-source-invalid", "source", "source could not be read safely"); }
}
