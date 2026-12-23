import {
  THIRD_PARTY_DOMAIN_MAX_LENGTH,
  THIRD_PARTY_DOMAIN_MIN_LENGTH,
  THIRD_PARTY_LINEAGE_MAX_LENGTH,
  THIRD_PARTY_LINEAGE_RE,
  THIRD_PARTY_PUBLISHER_MAX_LENGTH,
  THIRD_PARTY_PUBLISHER_MIN_LENGTH,
  type AnyLineageId,
  type BuiltinLineageId,
  type ThirdPartyLineageId,
} from "./contracts.js";
import {
  THIRD_PARTY_DIAGNOSTIC_SEVERITY,
  createThirdPartyDiagnostic,
  type ThirdPartyDiagnostic,
  type ThirdPartyDiagnosticCode,
} from "./diagnostics.js";

/** Built-in lineages, in `VALID_LINEAGES` order; kept local so the identity stage loads no metamodel code. */
export const BUILTIN_LINEAGE_IDS: readonly BuiltinLineageId[] = Object.freeze(["archi", "h2a", "track", "engram"]);

/** Reserved `<publisher>` tokens (§1.3 item 2): built-ins/families, then governance/runtime names. */
export const THIRD_PARTY_RESERVED_PUBLISHER_TOKENS: readonly string[] = Object.freeze([
  "archi", "archimate", "h2a", "track", "trk", "engram", "eng", "graphify", "mem", "memory", "hrn", "rpk", "dia",
  "mech", "d2d", "system", "core", "meta", "metamodel", "bridge", "bridges", "internal", "builtin", "default",
  "global", "local", "root", "admin", "owner", "control", "mandate", "registry", "catalog", "catalogue", "public",
  "private", "ext", "self", "test", "tests", "example", "sample", "mock", "stub", "null", "undefined", "true",
  "false", "prototype", "constructor", "proto", "tostring", "valueof",
]);

/** Reserved `<domain>` tokens (§1.3 item 3), matched verbatim. */
export const THIRD_PARTY_RESERVED_DOMAIN_TOKENS: readonly string[] = Object.freeze([
  "internal", "admin", "bridge", "bridges", "registry", "catalog", "meta", "root", "default", "all", "latest",
]);

/** Spoof prefixes `archi-*`, `engram-*`, `track-*`, `h2a-*` refused unless the publisher is explicitly chartered. */
export const THIRD_PARTY_SPOOF_PUBLISHER_PREFIXES: readonly string[] = Object.freeze(["archi", "engram", "track", "h2a"]);

export interface ThirdPartyIdentityOptions {
  /** Publisher ids holding an explicit charter; waives only the spoof-prefix rule, never a reserved token. */
  readonly charteredPublisherIds?: readonly string[];
}

export type ThirdPartyIdentityResult =
  | { readonly ok: true; readonly lineage: ThirdPartyLineageId; readonly publisherId: string; readonly domain: string }
  | { readonly ok: false; readonly diagnostic: ThirdPartyDiagnostic };

const BUILTIN_SET: ReadonlySet<string> = new Set<string>(BUILTIN_LINEAGE_IDS);
const RESERVED_DOMAIN_SET: ReadonlySet<string> = new Set(THIRD_PARTY_RESERVED_DOMAIN_TOKENS);
const DIGIT_FOLD: Readonly<Record<string, string>> = Object.freeze({ "0": "o", "3": "e", "5": "s" });
const PREFIX = "ext.";

/** Returns true when `value` is exactly one of the four built-in lineage identifiers. */
export function isBuiltinLineageId(value: unknown): value is BuiltinLineageId {
  return typeof value === "string" && BUILTIN_SET.has(value);
}

function stripDigits(text: string): string {
  return text.replace(/[0-9]/g, "");
}

/**
 * Per-position confusable match: `candidate` is de-hyphenated, `0/3/5` fold to `o/e/s`, `1` matches `l` or `i`,
 * and every other digit is stripped. The reserved side is digit-stripped so `h2a`/`d2d` stay comparable.
 */
function foldMatches(candidate: string, reserved: string): boolean {
  let folded = "";
  for (const ch of candidate) {
    if (ch === "1") folded += ch;
    else if (DIGIT_FOLD[ch] !== undefined) folded += DIGIT_FOLD[ch];
    else if (ch < "0" || ch > "9") folded += ch;
  }
  if (folded.length !== reserved.length) return false;
  for (let i = 0; i < folded.length; i += 1) {
    const ch = folded[i];
    if (ch !== reserved[i] && !(ch === "1" && (reserved[i] === "l" || reserved[i] === "i"))) return false;
  }
  return true;
}

function matchesToken(token: string, reserved: readonly string[]): boolean {
  const dehyphen = token.replace(/-/g, "");
  const forms = new Set([token, dehyphen, stripDigits(dehyphen)]);
  return reserved.some((r) => forms.has(r) || forms.has(stripDigits(r)) || foldMatches(dehyphen, stripDigits(r)));
}

/** Reserved `<publisher>` check, verbatim and after stripping hyphens/digits and folding (§1.3 item 2). */
export function isReservedPublisherToken(publisher: string): boolean {
  return matchesToken(publisher, THIRD_PARTY_RESERVED_PUBLISHER_TOKENS);
}

function isSpoofPrefixed(publisher: string): boolean {
  for (let at = publisher.indexOf("-"); at > 0; at = publisher.indexOf("-", at + 1)) {
    if (matchesToken(publisher.slice(0, at), THIRD_PARTY_SPOOF_PUBLISHER_PREFIXES)) return true;
  }
  return false;
}

function refuse(code: ThirdPartyDiagnosticCode, raw: unknown, message: string): ThirdPartyIdentityResult {
  const subject = typeof raw === "string" ? raw.slice(0, THIRD_PARTY_LINEAGE_MAX_LENGTH) : typeof raw;
  const lineage: AnyLineageId | null = isBuiltinLineageId(raw) ? raw : null;
  const diagnostic = createThirdPartyDiagnostic({
    code, severity: THIRD_PARTY_DIAGNOSTIC_SEVERITY[code], path: "lineage", lineage, subject, message,
  });
  return Object.freeze({ ok: false, diagnostic });
}

/**
 * Namespace stage (§1.2-§1.3, §4.1 stage 2). Pure and fail-closed: never trims, lowercases, or normalizes input.
 * Built-in or non-`ext.` ids collide; grammar, NFC, and length bounds are syntax; reserved/spoof names are reserved.
 */
export function validateThirdPartyLineageId(
  raw: unknown,
  options: ThirdPartyIdentityOptions = {},
): ThirdPartyIdentityResult {
  if (typeof raw !== "string") return refuse("MM_TP_LINEAGE_INVALID_SYNTAX", raw, "lineage must be a string");
  if (!raw.startsWith(PREFIX)) {
    return refuse("MM_TP_LINEAGE_COLLISION_BUILTIN", raw, "lineage lacks the ext. prefix or targets a built-in lineage");
  }
  if (raw.length > THIRD_PARTY_LINEAGE_MAX_LENGTH) {
    return refuse("MM_TP_LINEAGE_INVALID_SYNTAX", raw, `lineage exceeds ${THIRD_PARTY_LINEAGE_MAX_LENGTH} characters`);
  }
  if (raw !== raw.normalize("NFC") || !THIRD_PARTY_LINEAGE_RE.test(raw)) {
    return refuse("MM_TP_LINEAGE_INVALID_SYNTAX", raw, "lineage is not NFC ext.<publisher>.<domain> lowercase ASCII");
  }
  const [publisherId, domain] = raw.slice(PREFIX.length).split(".") as [string, string];
  if (publisherId.length < THIRD_PARTY_PUBLISHER_MIN_LENGTH || publisherId.length > THIRD_PARTY_PUBLISHER_MAX_LENGTH) {
    const bounds = `${THIRD_PARTY_PUBLISHER_MIN_LENGTH}..${THIRD_PARTY_PUBLISHER_MAX_LENGTH}`;
    return refuse("MM_TP_LINEAGE_INVALID_SYNTAX", raw, `publisher length outside ${bounds}`);
  }
  if (domain.length < THIRD_PARTY_DOMAIN_MIN_LENGTH || domain.length > THIRD_PARTY_DOMAIN_MAX_LENGTH) {
    const bounds = `${THIRD_PARTY_DOMAIN_MIN_LENGTH}..${THIRD_PARTY_DOMAIN_MAX_LENGTH}`;
    return refuse("MM_TP_LINEAGE_INVALID_SYNTAX", raw, `domain length outside ${bounds}`);
  }
  if (isReservedPublisherToken(publisherId)) {
    return refuse("MM_TP_LINEAGE_RESERVED_NAME", raw, "publisher is a reserved or confusable token");
  }
  if (isSpoofPrefixed(publisherId) && !(options.charteredPublisherIds ?? []).includes(publisherId)) {
    return refuse("MM_TP_LINEAGE_RESERVED_NAME", raw, "publisher uses a built-in spoof prefix without a charter");
  }
  if (RESERVED_DOMAIN_SET.has(domain)) {
    return refuse("MM_TP_LINEAGE_RESERVED_NAME", raw, "domain is a reserved token");
  }
  return Object.freeze({ ok: true, lineage: raw as ThirdPartyLineageId, publisherId, domain });
}

/** Type guard over `validateThirdPartyLineageId`. */
export function isThirdPartyLineageId(raw: unknown, options?: ThirdPartyIdentityOptions): raw is ThirdPartyLineageId {
  return validateThirdPartyLineageId(raw, options).ok;
}

/** Syntax half of `validateThirdPartyLineageId` (§1.2 grammar, NFC, length bounds) without the reserved/spoof/charter checks: pin sites accept grammar-valid `ext.*` because registration already ran the full identity stage (§4.6 rule 1). */
export function isThirdPartyLineageGrammarId(raw: unknown): raw is ThirdPartyLineageId {
  if (typeof raw !== "string" || !raw.startsWith(PREFIX) || raw.length > THIRD_PARTY_LINEAGE_MAX_LENGTH) return false;
  if (raw !== raw.normalize("NFC") || !THIRD_PARTY_LINEAGE_RE.test(raw)) return false;
  const [publisherId, domain] = raw.slice(PREFIX.length).split(".") as [string, string];
  if (publisherId.length < THIRD_PARTY_PUBLISHER_MIN_LENGTH || publisherId.length > THIRD_PARTY_PUBLISHER_MAX_LENGTH) return false;
  return domain.length >= THIRD_PARTY_DOMAIN_MIN_LENGTH && domain.length <= THIRD_PARTY_DOMAIN_MAX_LENGTH;
}

/** `importAlias` anti-shadowing (§1.3 item 5): a built-in name may alias only that same built-in lineage. */
export function checkImportAliasShadow(
  importAlias: string,
  targetLineage: string,
  index: number,
): ThirdPartyDiagnostic | null {
  if (!isBuiltinLineageId(importAlias) || importAlias === targetLineage) return null;
  return createThirdPartyDiagnostic({
    code: "MM_TP_IMPORT_ALIAS_SHADOW",
    severity: THIRD_PARTY_DIAGNOSTIC_SEVERITY.MM_TP_IMPORT_ALIAS_SHADOW,
    path: `composed_lineage_pins[${index}].importAlias`,
    lineage: isBuiltinLineageId(targetLineage) || isThirdPartyLineageGrammarId(targetLineage) ? targetLineage : null,
    subject: importAlias,
    message: `importAlias "${importAlias}" shadows a built-in lineage while pinning ${targetLineage}`,
  });
}
