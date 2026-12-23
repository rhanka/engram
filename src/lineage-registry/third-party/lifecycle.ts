import type { Sha256Digest } from "../../metamodel-contracts.js";
import { isValidPinShape } from "../../metamodel/validate-common.js";
import { digestOfPreimage } from "../../ontology-guardian/canonical.js";
import { fromInternalDigest } from "../../ontology-guardian/digests.js";
import type { Pin } from "../../ontology-guardian/types.js";
import { IntegrityRefused, Refused, SYNTAX, diag, unknownKey, type Code } from "./admit-input.js";
import { isStrictInstant } from "./charter.js";
import type { TemplateLifecycleState, ThirdPartyLineageStoredRow } from "./contracts.js";
import type { ThirdPartyDiagnostic } from "./diagnostics.js";
import { isReleaseVersion } from "./progression.js";

type State = TemplateLifecycleState;
export type LifecycleInitiator = "publisher" | "governance";

/** One audited step of a version (§3.2). Events are only ever appended; the first one is the registration. */
export interface ThirdPartyLifecycleEvent {
  readonly from: State | null;
  readonly to: State;
  readonly atIso: string;
  readonly initiator: LifecycleInitiator;
  /** Digest of the signed mandate envelope of a publisher, or the governance reference the host confirmed. */
  readonly authorityRef: string;
  readonly originTxId: string;
  readonly reason?: string;
  readonly supersededBy?: Pin;
  readonly migrationRef?: string;
  /** `entryDigest` of the entry this event was appended to: it binds every column of the row as it then was. */
  readonly previousEntryDigest: Sha256Digest | null;
}
export interface ThirdPartyStoredEntry {
  readonly row: ThirdPartyLineageStoredRow;
  readonly events: readonly ThirdPartyLifecycleEvent[];
}

/** §5.2 state diagram; a registration enters it as `draft` or `published`. */
export const THIRD_PARTY_LIFECYCLE_TRANSITIONS: Readonly<Record<State, readonly State[]>> = Object.freeze({
  draft: ["published", "revoked"],
  published: ["deprecated", "superseded", "suspended", "revoked"],
  deprecated: ["superseded", "retired", "revoked"],
  superseded: ["retired", "revoked"],
  suspended: ["published", "revoked"],
  retired: [],
  revoked: [],
});
type Usage = { readonly newInstances: "yes" | "warning" | "no"; readonly newComposedPins: "yes" | "warning" | "no" | "draft-bridges-only" };
/** §5.2 usage table. Historical reads are always allowed: no row is ever deleted. */
export const THIRD_PARTY_LIFECYCLE_USAGE: Readonly<Record<State, Usage>> = Object.freeze({
  draft: { newInstances: "no", newComposedPins: "draft-bridges-only" },
  published: { newInstances: "yes", newComposedPins: "yes" },
  deprecated: { newInstances: "warning", newComposedPins: "warning" },
  superseded: { newInstances: "warning", newComposedPins: "warning" },
  retired: { newInstances: "no", newComposedPins: "no" },
  suspended: { newInstances: "no", newComposedPins: "no" },
  revoked: { newInstances: "no", newComposedPins: "no" },
});
const MEMBERS = ["reason", "supersededBy", "migrationRef"] as const;
const REQUIRED: Readonly<Partial<Record<State, readonly string[]>>> = { deprecated: ["reason"], suspended: ["reason"], revoked: ["reason"], superseded: ["supersededBy", "migrationRef"] };
const LIFECYCLE_COLUMNS: readonly string[] = ["lifecycle", "deprecatedReason", "deprecatedAtIso", "supersededBy", "migrationRef", "revocationReason"];
const EVENT_KEYS = ["from", "to", "atIso", "initiator", "authorityRef", "originTxId", ...MEMBERS, "previousEntryDigest"];
export const isNonBlank = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
export const isUnusable = (state: State): boolean => state === "retired" || state === "suspended" || state === "revoked";

/** Whether a new instance may be created under this version (§5.2): `null` when it may, else the refusal or warning. */
export function checkNewInstance(row: Pick<ThirdPartyLineageStoredRow, "lineage" | "templateId" | "lifecycle">): ThirdPartyDiagnostic | null {
  if (THIRD_PARTY_LIFECYCLE_USAGE[row.lifecycle].newInstances === "yes") return null;
  const code: Code = isUnusable(row.lifecycle) ? "MM_TP_VERSION_RETIRED" : row.lifecycle === "draft" ? "MM_COMPOSE_TARGET_NOT_REGISTERED" : "MM_TP_PIN_TARGET_DEPRECATED";
  return diag(code, "version", `version is ${row.lifecycle}`, row.lineage, row.templateId);
}

/** External digest of an entry (§3.1), over its row and its history; the bytes are covered by `rawSha256`. Never stored in the entry itself. */
export function entryDigestOf(entry: ThirdPartyStoredEntry): Sha256Digest {
  const { pinnedRawBytes: _bytes, ...row } = entry.row;
  return fromInternalDigest(digestOfPreimage({ row, events: entry.events }));
}

export function appendEvent(entry: ThirdPartyStoredEntry, event: ThirdPartyLifecycleEvent): ThirdPartyStoredEntry {
  const { to, reason, atIso, supersededBy, migrationRef } = event;
  const columns = to === "deprecated" ? { deprecatedReason: reason, deprecatedAtIso: atIso } : to === "superseded" ? { supersededBy, migrationRef } : to === "revoked" ? { revocationReason: reason } : {};
  return { row: { ...entry.row, ...columns, lifecycle: to }, events: [...entry.events, event] };
}

/** The rules one step obeys, whether it is being requested or read back. Throws `Refused`. */
function checkStep(event: ThirdPartyLifecycleEvent, last: ThirdPartyLifecycleEvent | undefined, version: string): void {
  const { from, to, initiator } = event;
  if (from === "retired" || from === "revoked") throw new Refused("MM_TP_VERSION_RETIRED", "version", `version is ${from}, which is final`);
  const allowed: readonly State[] = from === null ? ["draft", "published"] : THIRD_PARTY_LIFECYCLE_TRANSITIONS[from];
  if (!allowed.includes(to)) throw new Refused("MM_STATE_INVALID_MACHINE", "request.to", `no transition leads from ${from} to ${to}`);
  if (initiator === "governance" && to !== "suspended" && to !== "revoked" && from !== "suspended") throw new Refused("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION", "request.governanceRef", "governance may suspend, clear a suspension, or revoke; nothing else");
  if (initiator === "publisher" && from === "suspended" && to === "published" && last?.initiator === "governance") throw new Refused("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION", "request.to", "a suspension set by governance is cleared by governance");
  for (const name of MEMBERS) {
    const value = event[name];
    const fits = REQUIRED[to]?.includes(name) !== true ? value === undefined : name === "supersededBy" ? isValidPinShape(value, name) : isNonBlank(value);
    if (!fits) throw new Refused("MM_STATE_INVALID_MACHINE", `request.${name}`, `${name} does not match what ${to} requires`);
  }
  if (to === "published" && !isReleaseVersion(version)) throw new Refused("MM_VERSION_NOT_EXACT_SEMVER", "version", "a published version is exactly MAJOR.MINOR.PATCH, without prerelease or build metadata");
  if (!isStrictInstant(event.atIso) || (last !== undefined && event.atIso < last.atIso)) throw new Refused(SYNTAX, "clock", "the clock must answer a strict UTC instant, not earlier than the last event");
}

export type LifecycleAct = Pick<ThirdPartyLifecycleEvent, "to" | "initiator" | "authorityRef" | "originTxId" | (typeof MEMBERS)[number]>;

/** The next event of an entry, or a `Refused` naming the first rule the act breaks. */
export function planTransition(entry: ThirdPartyStoredEntry, act: LifecycleAct, atIso: string): ThirdPartyLifecycleEvent {
  const members = Object.fromEntries(MEMBERS.filter((name) => act[name] !== undefined).map((name) => [name, act[name]]));
  const { to, initiator, authorityRef, originTxId } = act;
  const event = { from: entry.row.lifecycle, to, atIso, initiator, authorityRef, originTxId, ...members, previousEntryDigest: entryDigestOf(entry) };
  checkStep(event, entry.events.at(-1), entry.row.templateVersion);
  return event;
}

/** Replays a stored history from the bare row: every step is legal, chained, and together they give the stored columns. */
export function replayHistory(entry: ThirdPartyStoredEntry): Sha256Digest {
  const bare = Object.fromEntries(Object.entries(entry.row).filter(([name]) => !LIFECYCLE_COLUMNS.includes(name))) as unknown as ThirdPartyLineageStoredRow;
  let replayed: ThirdPartyStoredEntry = { row: bare, events: [] };
  let digest: Sha256Digest | null = null;
  for (const [index, event] of entry.events.entries()) {
    const at = `storedEntry.events[${index}]`;
    const known = unknownKey(event, EVENT_KEYS) === undefined && isNonBlank(event.authorityRef) && isNonBlank(event.originTxId) && ["publisher", "governance"].includes(event.initiator);
    if (!known || event.from !== (replayed.events.at(-1)?.to ?? null) || event.previousEntryDigest !== digest) throw new IntegrityRefused(at, "event does not continue the history before it");
    checkStep(event, replayed.events.at(-1), entry.row.templateVersion);
    replayed = appendEvent(replayed, event);
    digest = entryDigestOf(replayed);
  }
  if (digest === null || digest !== entryDigestOf(entry)) throw new IntegrityRefused("storedEntry.row.lifecycle", "the lifecycle columns are not what the history gives");
  return digest;
}
