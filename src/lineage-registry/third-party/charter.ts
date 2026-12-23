import { THIRD_PARTY_ALLOWED_LICENCES, THIRD_PARTY_CHARTER_SCHEMA, THIRD_PARTY_MAX_TEMPLATE_BYTES, type PublisherCharterStatus, type ThirdPartyLineageId, type ThirdPartyPublisherCharter, type ThirdPartyVisibility } from "./contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_SEVERITY, createThirdPartyDiagnostic, type ThirdPartyDiagnostic } from "./diagnostics.js";
import { validateThirdPartyLineageId } from "./identity.js";

/**
 * Read port for publisher charters (OD-2 Option A): Git-reviewed static records are
 * loaded offline and handed to this port; nothing here performs network I/O. A private
 * charter is served through the same port from installation-private configuration and
 * is never committed to the public repository.
 */
export interface PublisherCharterStorePort {
  resolveCharter(lineage: ThirdPartyLineageId): ThirdPartyPublisherCharter | null;
}

export type PublisherCharterValidationResult =
  | { readonly ok: true; readonly charter: ThirdPartyPublisherCharter }
  | { readonly ok: false; readonly diagnostic: ThirdPartyDiagnostic };

const CHARTER_MEMBERS: ReadonlySet<string> = new Set(["schema", "publisherId", "callerProvider", "actorInstance", "allowedLineages", "allowedSourceRepos", "trustedKeyIds", "licenceAllowlist", "defaultVisibility", "maxTemplateBytes", "status", "charteredAtIso", "governanceRef", "revocationReason"]);
const CHARTER_STATUSES: ReadonlySet<string> = new Set(["active", "suspended", "revoked", "retired"]);
const LICENCE_SET: ReadonlySet<string> = new Set(THIRD_PARTY_ALLOWED_LICENCES);
const REPO_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const VISIBILITY_RE = /^private:[a-z0-9][a-z0-9-]*$/;
const INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;

type Loose = Record<string, unknown>;
const ambiguousLineagesByStore = new WeakMap<PublisherCharterStorePort, ReadonlySet<string>>();

function refuse(code: "MM_TP_PUBLISHER_NOT_CHARTERED" | "MM_TP_PUBLISHER_SCOPE_VIOLATION", subject: string, message: string, lineage: ThirdPartyLineageId | null = null, path = "auth.charter"): PublisherCharterValidationResult {
  const diagnostic = createThirdPartyDiagnostic({ code, severity: THIRD_PARTY_DIAGNOSTIC_SEVERITY[code], path, lineage, subject, message });
  return Object.freeze({ ok: false, diagnostic });
}

const scope = (message: string): PublisherCharterValidationResult => refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "charter", message);
const isRecord = (value: unknown): value is Loose => typeof value === "object" && value !== null && !Array.isArray(value);
const isNonBlank = (value: unknown): value is string => typeof value === "string" && /\S/.test(value);

const stringList = (value: unknown): string[] | null =>
  !Array.isArray(value) || value.some((entry) => !isNonBlank(entry)) ? null : (value as string[]);
const hasDuplicates = (entries: readonly string[]): boolean => new Set(entries).size !== entries.length;
const isCanonicalRepo = (value: string): boolean => REPO_RE.test(value) && !value.endsWith(".git") && !value.includes("..");

export function isStrictInstant(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = INSTANT_RE.exec(value);
  if (match === null) return false;
  const [year, month, day, hour, minute, second] = [match[1], match[2], match[3], match[4], match[5], match[6]].map(Number) as [number, number, number, number, number, number];
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day >= 1 && day <= days;
}

const isVisibility = (value: unknown): value is ThirdPartyVisibility =>
  value === "public" || (typeof value === "string" && VISIBILITY_RE.test(value));

function copyCharter(raw: Loose): ThirdPartyPublisherCharter {
  const charter: ThirdPartyPublisherCharter = {
    schema: raw.schema as ThirdPartyPublisherCharter["schema"], publisherId: raw.publisherId as string,
    callerProvider: raw.callerProvider as string, actorInstance: raw.actorInstance as string,
    allowedLineages: Object.freeze([...(raw.allowedLineages as ThirdPartyLineageId[])]),
    allowedSourceRepos: Object.freeze([...(raw.allowedSourceRepos as string[])]),
    trustedKeyIds: Object.freeze([...(raw.trustedKeyIds as string[])]),
    licenceAllowlist: Object.freeze([...(raw.licenceAllowlist as ThirdPartyPublisherCharter["licenceAllowlist"])]),
    defaultVisibility: raw.defaultVisibility as ThirdPartyVisibility, maxTemplateBytes: raw.maxTemplateBytes as number,
    status: raw.status as PublisherCharterStatus, charteredAtIso: raw.charteredAtIso as string,
    governanceRef: raw.governanceRef as string,
    ...(raw.revocationReason === undefined ? {} : { revocationReason: raw.revocationReason as string }),
  };
  return Object.freeze(charter);
}

/**
 * Structural charter validation (§2.2): closed member set, exact schema, publisher bound to
 * every allowed lineage, canonical source repos, licence allowlist within the closed set,
 * byte bound, strict chartered instant, and status coherence (an active charter names trusted
 * keys; a revoked or retired charter states why). Returns a frozen defensive copy; never throws.
 * Plain-data hardening (proxies, accessors) is the admission boundary stage's duty (§4.1 stage 1).
 */
export function validatePublisherCharter(raw: unknown): PublisherCharterValidationResult {
  if (!isRecord(raw)) return refuse("MM_TP_PUBLISHER_NOT_CHARTERED", "charter", "charter must be a plain object record");
  if (Object.keys(raw).some((name) => !CHARTER_MEMBERS.has(name))) return scope("charter states a member outside the closed charter schema");
  if (raw.schema !== THIRD_PARTY_CHARTER_SCHEMA) return scope("charter schema is not engram.third-party-publisher-charter/v1");
  if (!isNonBlank(raw.publisherId) || !isNonBlank(raw.callerProvider) || !isNonBlank(raw.actorInstance) || !isNonBlank(raw.governanceRef)) return scope("publisherId, callerProvider, actorInstance and governanceRef must be non-blank strings");
  const publisherId = raw.publisherId as string;
  const probe = validateThirdPartyLineageId(`ext.${publisherId}.x`, { charteredPublisherIds: [publisherId] });
  if (!probe.ok) return scope("publisherId is not a registrable publisher segment");
  const allowedLineages = stringList(raw.allowedLineages);
  if (allowedLineages === null || allowedLineages.length === 0 || hasDuplicates(allowedLineages)) return scope("allowedLineages must be a non-empty duplicate-free list");
  for (const lineage of allowedLineages) {
    const parsed = validateThirdPartyLineageId(lineage, { charteredPublisherIds: [publisherId] });
    if (!parsed.ok || parsed.publisherId !== publisherId) return scope("every allowed lineage must belong to publisherId");
  }
  const repos = stringList(raw.allowedSourceRepos);
  if (repos === null || repos.length === 0 || hasDuplicates(repos) || repos.some((repo) => !isCanonicalRepo(repo))) return scope("allowedSourceRepos must be canonical host/org/repo entries without scheme, credentials or .git");
  const keyIds = stringList(raw.trustedKeyIds);
  if (keyIds === null || hasDuplicates(keyIds)) return scope("trustedKeyIds must be a duplicate-free list of key ids");
  const licences = stringList(raw.licenceAllowlist);
  if (licences === null || licences.length === 0 || hasDuplicates(licences) || licences.some((licence) => !LICENCE_SET.has(licence))) return scope("licenceAllowlist must be a non-empty subset of MIT, Apache-2.0, CC0");
  if (!isVisibility(raw.defaultVisibility)) return scope("defaultVisibility must be public or private:<tenant>");
  if (typeof raw.maxTemplateBytes !== "number" || !Number.isInteger(raw.maxTemplateBytes) || raw.maxTemplateBytes < 1 || raw.maxTemplateBytes > THIRD_PARTY_MAX_TEMPLATE_BYTES) return scope(`maxTemplateBytes must be an integer within 1..${THIRD_PARTY_MAX_TEMPLATE_BYTES}`);
  if (typeof raw.status !== "string" || !CHARTER_STATUSES.has(raw.status)) return scope("status is not active, suspended, revoked or retired");
  if (!isStrictInstant(raw.charteredAtIso)) return scope("charteredAtIso must be a strict YYYY-MM-DDTHH:mm:ss.sssZ instant");
  const ended = raw.status === "revoked" || raw.status === "retired";
  if (ended && !isNonBlank(raw.revocationReason)) return scope("a revoked or retired charter states revocationReason");
  if (!ended && raw.revocationReason !== undefined) return scope("revocationReason is stated only for a revoked or retired charter");
  if (raw.status === "active" && keyIds.length === 0) return scope("an active charter names at least one trusted key id");
  return Object.freeze({ ok: true, charter: copyCharter(raw) });
}

/**
 * Resolves and re-validates the charter for `lineage` (§2.3 step 1): the store is trusted with
 * nothing it returns, so a missing or malformed stored charter refuses here, never downstream.
 * A lineage claimed by more than one static-store record is ambiguous and refuses here with
 * `MM_TP_PUBLISHER_SCOPE_VIOLATION` at `auth.charter`, never to any one of the claiming records.
 */
export function resolvePublisherCharter(store: PublisherCharterStorePort | null | undefined, lineage: ThirdPartyLineageId): PublisherCharterValidationResult {
  const subject = typeof lineage === "string" ? lineage.slice(0, 96) : typeof lineage;
  const absent = (): PublisherCharterValidationResult => refuse("MM_TP_PUBLISHER_NOT_CHARTERED", subject, "no publisher charter covers this lineage", lineage, "lineage");
  if (store === null || store === undefined || typeof store.resolveCharter !== "function") return absent();
  if (ambiguousLineagesByStore.get(store)?.has(lineage)) return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", subject, "more than one publisher charter claims this lineage", lineage, "auth.charter");
  let raw: unknown = null;
  try {
    raw = store.resolveCharter(lineage);
  } catch {
    return absent();
  }
  if (raw === null || raw === undefined) return absent();
  const validated = validatePublisherCharter(raw);
  if (!validated.ok) {
    const diagnostic = createThirdPartyDiagnostic({ ...validated.diagnostic, lineage });
    return Object.freeze({ ok: false, diagnostic });
  }
  if (!validated.charter.allowedLineages.includes(lineage)) return absent();
  return validated;
}

/**
 * In-memory static charter store (OD-2 Option A): defensive copies keyed by each allowed lineage.
 * A lineage claimed by more than one record resolves to no record, and `resolvePublisherCharter`
 * refuses it (`MM_TP_PUBLISHER_SCOPE_VIOLATION` at `auth.charter`) in either load order; the
 * factory does not throw, and lineages claimed by a single record are unaffected.
 */
export function createStaticPublisherCharterStore(charters: readonly ThirdPartyPublisherCharter[]): PublisherCharterStorePort {
  const byLineage = new Map<string, ThirdPartyPublisherCharter>();
  const ambiguous = new Set<string>();
  for (const charter of charters ?? []) {
    let copy: ThirdPartyPublisherCharter;
    try {
      copy = copyCharter(charter as unknown as Loose);
    } catch {
      continue;
    }
    for (const lineage of copy.allowedLineages) {
      if (byLineage.delete(lineage)) ambiguous.add(lineage);
      else if (!ambiguous.has(lineage)) byLineage.set(lineage, copy);
    }
  }
  const store: PublisherCharterStorePort = Object.freeze({
    resolveCharter: (lineage: ThirdPartyLineageId): ThirdPartyPublisherCharter | null => byLineage.get(lineage) ?? null,
  });
  ambiguousLineagesByStore.set(store, ambiguous);
  return store;
}

