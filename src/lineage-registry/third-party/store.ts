import { compareSemVer, parseSemVer, type ValidationSink } from "../../metamodel/validate-common.js";
import { validatePrivacyDenylist } from "../../metamodel/validate-privacy.js";
import type { AdmissionVerdict } from "../../ontology-guardian/admission.js";
import { toInternalDigest } from "../../ontology-guardian/digests.js";
import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { SemVerChangeClass } from "../../metamodel/semver-gate.js";
import type { LineageRegistryStore } from "../ports.js";
import { admitThirdPartyTemplate, type ThirdPartyAdmissionContext } from "./admit.js";
import { IntegrityRefused, Refused, SYNTAX, diag, readAdmissionRequest } from "./admit-input.js";
import { verifyThirdPartyMandate } from "./auth.js";
import { isStrictInstant } from "./charter.js";
import { validateThirdPartyComposition } from "./composition.js";
import type { RegistryTarget } from "./derivation.js";
import { createThirdPartyDiagnostic, type ThirdPartyDiagnostic } from "./diagnostics.js";

import { appendEvent, isUnusable, planTransition, type LifecycleAct } from "./lifecycle.js";
import { checkProgression } from "./progression.js";
import { sealEntry, type ThirdPartyLineageKey, type ThirdPartyLineageRecord } from "./row.js";
import { createInMemoryThirdPartyStorage, openThirdPartyStorage, type ThirdPartyStoragePort } from "./storage.js";
import { KEY, read, readSettings, readTransition, type TransitionRequest } from "./store-input.js";

export { createInMemoryThirdPartyStorage, type ThirdPartyStoragePort } from "./storage.js";

/** Trusted host port confirming that governance took the act it is asked about (§5.2). Without it governance can do nothing. */
export interface ThirdPartyGovernancePort {
  authorizes(act: ThirdPartyLineageKey & LifecycleAct & { readonly governanceRef: string }): boolean;
}
export interface ThirdPartyStoreOptions extends Omit<ThirdPartyAdmissionContext, "registry"> {
  readonly storage?: ThirdPartyStoragePort;
  /** The v1 registry, only ever listed, so that built-in lineages can be pinned. */
  readonly builtins?: Pick<LineageRegistryStore, "listTemplates">;
  readonly governance?: ThirdPartyGovernancePort;
}
export interface ThirdPartyStoreRefusal {
  readonly ok: false;
  readonly status: "refused-metamodel-invalid" | "refused-integrity-mismatch" | "not-found";
  readonly diagnostics: readonly ThirdPartyDiagnostic[];
  readonly g0: Extract<AdmissionVerdict, { admitted: false }> | null;
}
type Outcome<T> = Promise<ThirdPartyStoreRefusal | ({ readonly ok: true } & T)>;
type Accepted = { readonly status: "accepted"; readonly record: ThirdPartyLineageRecord; readonly warnings: readonly ThirdPartyDiagnostic[] };
/** No method throws or rejects. Private rows are answered to the host as they are: tenant filtering belongs to the catalogue port (§6). */
export interface ThirdPartyLineageStore {
  /** `settings`: `{ lifecycle: "draft" | "published", originTxId, mappingFile?, declaredRenames? }`. */
  registerTemplateVersion(request: unknown, settings: unknown): Outcome<Accepted & { readonly idempotent: boolean; readonly changeClass: SemVerChangeClass }>;
  transitionLifecycle(request: unknown): Outcome<Accepted>;
  resolveTemplateVersion(lookup: unknown): Outcome<{ readonly status: "found"; readonly record: ThirdPartyLineageRecord }>;
  listTemplates(filter?: unknown): Outcome<{ readonly status: "ok"; readonly records: readonly ThirdPartyLineageRecord[] }>;
}

const refusal = (diagnostics: readonly ThirdPartyDiagnostic[], status: ThirdPartyStoreRefusal["status"] = "refused-metamodel-invalid", g0: ThirdPartyStoreRefusal["g0"] = null): ThirdPartyStoreRefusal => Object.freeze({ ok: false, status, diagnostics: Object.freeze([...diagnostics]), g0 });
const missing = (path: string): ThirdPartyStoreRefusal => refusal([diag("MM_COMPOSE_TARGET_NOT_REGISTERED", path, "names no registered third-party version")], "not-found");
const isError = (item: ThirdPartyDiagnostic): boolean => item.severity === "error";

/** The registry over one storage. Operations of a store run one at a time; two stores race on `putEntry` alone, where one loses. */
export function createThirdPartyLineageStore(options: ThirdPartyStoreOptions): ThirdPartyLineageStore {
  const { readEntry, load, persist } = openThirdPartyStorage(options?.storage ?? createInMemoryThirdPartyStorage());
  let last: Promise<unknown> = Promise.resolve();
  /** Reads the input when called, then queues the operation. Whatever is thrown past the input is a refusal of the storage or a port. */
  const operate = <I, T>(enter: () => I, run: (input: I) => Promise<ThirdPartyStoreRefusal | T>): Promise<ThirdPartyStoreRefusal | T> => {
    const refuse = (error: unknown, status?: ThirdPartyStoreRefusal["status"]): ThirdPartyStoreRefusal =>
      error instanceof Refused ? refusal([diag(error.code, error.path, error.message)], error instanceof IntegrityRefused ? "refused-integrity-mismatch" : undefined)
        : refusal([diag(SYNTAX, "registry", "an input, a port or the storage failed to answer")], status);
    let input: I;
    try { input = enter(); } catch (error) { return Promise.resolve(refuse(error)); }
    const turn = last.then(() => run(input)).catch((error: unknown) => refuse(error, "refused-integrity-mismatch"));
    last = turn;
    return turn;
  };
  const instant = (): string => {
    const now: unknown = options.clock.now();
    if (!isStrictInstant(now)) throw new Refused(SYNTAX, "clock", "the clock must answer a strict UTC instant");
    return now;
  };
  const targetsOf = async (records: readonly ThirdPartyLineageRecord[]): Promise<readonly RegistryTarget[]> => {
    const builtins = options.builtins === undefined ? { ok: true as const, records: [] } : await options.builtins.listTemplates();
    if (!builtins.ok) throw new IntegrityRefused("builtins", "the v1 registry refuses its own rows");
    return [...builtins.records, ...records.map(({ row }) => row)];
  };
  const screen = (members: Readonly<Record<string, string | undefined>>, root: string): readonly ThirdPartyDiagnostic[] => {
    const sink: ValidationSink = { diagnostics: [], lineage: null, subject: root };
    const stated = Object.fromEntries(Object.entries(members).filter((pair): pair is [string, string] => pair[1] !== undefined));
    validatePrivacyDenylist({ [root]: stated }, { privacy: options.privacy }, sink);
    return sink.diagnostics.map((item) => createThirdPartyDiagnostic(item));
  };
  /** The authority of an act, or its refusal: the lineage mandate of the publisher, or governance as the host confirms it. */
  const authorize = (request: TransitionRequest, { row }: ThirdPartyLineageRecord, now: string): LifecycleAct | ThirdPartyDiagnostic => {
    const { to, originTxId, reason, supersededBy, migrationRef, governanceRef, callerProvider, wireEnvelope, envelopeDigest } = request;
    const act = { to, originTxId, reason, supersededBy, migrationRef };
    if (governanceRef !== undefined) {
      const governed = { ...act, initiator: "governance" as const, authorityRef: governanceRef };
      const { lineage, templateId, templateVersion } = row;
      if (options.governance?.authorizes(Object.freeze({ ...governed, lineage, templateId, templateVersion, governanceRef })) === true) return governed;
      return diag("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION", "request.governanceRef", "governance did not confirm this act", row.lineage, row.templateId);
    }
    const auth = verifyThirdPartyMandate({ lineage: row.lineage, callerProvider: callerProvider!, wireEnvelope: wireEnvelope!, ...(envelopeDigest === undefined ? {} : { envelopeDigest }), provenance: row.provenance, rawSha256: row.rawSha256 }, { charterStore: options.charterStore, trustRoot: options.trustRoot, clock: { now: () => now } });
    return auth.ok ? { ...act, initiator: "publisher", authorityRef: auth.envelopeDigest } : auth.diagnostic;
  };
  /** What a target state requires of the rest of the registry: a published successor, or pins that may still be pinned. */
  const checkTarget = async (request: TransitionRequest, { row, document }: ThirdPartyLineageRecord): Promise<readonly ThirdPartyDiagnostic[]> => {
    if (request.to === "published") return validateThirdPartyComposition(document, { registry: await targetsOf(await load()), visibility: row.visibility }).diagnostics;
    if (request.to !== "superseded") return [];
    const pin = request.supersededBy!;
    const successor = (await load()).find((item) => item.row.lineage === row.lineage && item.row.templateId === row.templateId && item.row.templateId === pin.id && item.row.templateVersion === pin.version)?.row;
    const refuse = (code: Parameters<typeof diag>[0], message: string): readonly ThirdPartyDiagnostic[] => [diag(code, "request.supersededBy", message, row.lineage, row.templateId)];
    if (successor === undefined) return refuse("MM_COMPOSE_TARGET_NOT_REGISTERED", "names no registered version of this stream");
    if (toInternalDigest(successor.templateDigestSha256) !== pin.contentDigest) return refuse("MM_COMPOSE_DIGEST_MISMATCH", "is not the digest of the registered successor");
    if (compareSemVer(parseSemVer(pin.version)!, parseSemVer(row.templateVersion)!) <= 0) return refuse("MM_VERSION_REGRESSION", "must be a higher version");
    if (isUnusable(successor.lifecycle)) return refuse("MM_TP_PIN_TARGET_REVOKED", `is ${successor.lifecycle}`);
    return successor.lifecycle === "published" ? [] : refuse("MM_COMPOSE_TARGET_NOT_REGISTERED", `is ${successor.lifecycle}, not published`);
  };

  return Object.freeze<ThirdPartyLineageStore>({
    registerTemplateVersion: (raw, rawSettings) => operate(() => ({ request: readAdmissionRequest(raw), settings: readSettings(rawSettings) }), async ({ request, settings }) => {
      const now = instant();
      const records = await load();
      const registry = await targetsOf(records);
      const { charterStore, trustRoot, privacy } = options;
      const admission = admitThirdPartyTemplate(request, { charterStore, trustRoot, privacy, clock: { now: () => now }, registry });
      if (!admission.ok) return refusal(admission.diagnostics, undefined, admission.g0);
      const { diagnostics, changeClass, twin } = checkProgression(admission, settings, records);
      const refused = [...diagnostics, ...screen({ originTxId: settings.originTxId }, "settings")];
      if (refused.length === 0 && twin !== undefined && isUnusable(twin.row.lifecycle)) refused.push(diag("MM_TP_VERSION_RETIRED", "version", `version is ${twin.row.lifecycle}`, twin.row.lineage, twin.row.templateId));
      if (refused.length > 0) return refusal(refused);
      const record = twin ?? await persist(sealEntry(admission, settings, now), 0);
      return Object.freeze({ ok: true as const, status: "accepted" as const, record, idempotent: twin !== undefined, changeClass, warnings: admission.warnings });
    }),
    transitionLifecycle: (raw) => operate(() => readTransition(raw), async (request) => {
      const now = instant();
      const record = await readEntry(request);
      if (record === null) return missing("request");
      const act = authorize(request, record, now);
      // An unauthorized caller learns nothing of a private version, not even that it exists.
      if ("code" in act) return record.row.visibility === "public" ? refusal([act]) : missing("request");
      const event = planTransition(record, act, now);
      const { reason, migrationRef, originTxId, governanceRef } = request;
      const found = [...screen({ reason, migrationRef, originTxId, governanceRef }, "request"), ...await checkTarget(request, record)];
      if (found.some(isError)) return refusal(found);
      const kept = await persist(appendEvent(record, event), record.events.length);
      return Object.freeze({ ok: true as const, status: "accepted" as const, record: kept, warnings: Object.freeze(found) });
    }),
    resolveTemplateVersion: (raw) => operate(() => read<{ readonly templateDigestSha256?: Sha256Digest; readonly entryDigest?: Sha256Digest }>(raw, "lookup", ["templateDigestSha256", "entryDigest"]), async (lookup) => {
      const record = await readEntry(lookup);
      if (record === null) return missing("lookup");
      for (const [name, held] of [["templateDigestSha256", record.row.templateDigestSha256], ["entryDigest", record.entryDigest]] as const) if (lookup[name] !== undefined && lookup[name] !== held) throw new IntegrityRefused(`lookup.${name}`, "is not the digest of the registered version");
      return Object.freeze({ ok: true as const, status: "found" as const, record });
    }),
    listTemplates: (raw = {}) => operate(() => read<object>(raw, "filter", [], true), async (filter) => {
      const records = (await load()).filter(({ row }) => KEY.every((name) => filter[name] === undefined || filter[name] === row[name]));
      return Object.freeze({ ok: true as const, status: "ok" as const, records: Object.freeze(records) });
    }),
  });
}
