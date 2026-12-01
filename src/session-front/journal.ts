import type { Result } from "../../engram-memory/dist/contracts/index.js";
import {
  admitExternalScreeningConfig,
  admitSessionBinding,
  decideSessionDisclosure,
  DisclosureEntryRefusal,
  disclosureFailure,
  enterDisclosure,
  readClosedObjectOnce,
  readDenseArrayOnce,
  readSha256Digest,
  screenAdmittedItemForExternalReader,
  sha256Text,
  type AdmittedExternalScreeningConfig,
  type AdmittedSessionBinding,
  type SessionExternalScreeningConfigV1,
} from "../session-context/disclosure.js";
import type { SessionContextEngineV1, SessionContextReaderV1 } from "../session-context/engine.js";
import {
  DEFAULT_BYTES_PER_TOKEN,
  resolveViewMaxTokens,
  SESSION_CONTEXT_SLICE_ORDER,
  type SessionContextSliceV1,
} from "../session-context/view.js";
import {
  validateRawSessionEventEnvelope,
  type EngramSessionIngestFrontPort,
  type EngramSessionJournalPortV1,
  type RawSessionEventEnvelope,
  type RawSessionEventReceipt,
  type SessionContextBindingV1,
  type SessionContextItemRefV1,
  type SessionJournalHostFactsV1,
  type SessionJournalOutcomeV1,
  type SessionReadOnlyDeliveryV1,
  type Sha256Digest,
} from "../session-front-contracts.js";
import { getIngestInternalHandle } from "./ingest.js";

declare const JOURNAL_ADMITTED: unique symbol;

type AdmittedJournal<Kind extends string, Shape> = Shape & {
  readonly [JOURNAL_ADMITTED]: Kind;
};

export interface EngramSessionJournalOptionsV1 {
  readonly ingest: EngramSessionIngestFrontPort;
  readonly contextEngine?: SessionContextEngineV1;
  readonly externalScreening?: SessionExternalScreeningConfigV1;
}

type ReadOnlySliceV1 = SessionReadOnlyDeliveryV1["allowedSlices"][number];

type AdmittedReadOnlyPolicy = AdmittedJournal<
  "readonly-policy",
  {
    readonly policyDigest: Sha256Digest;
    readonly allowedSlices: readonly ReadOnlySliceV1[];
  }
>;

type AdmittedHostFacts = AdmittedJournal<
  "host-facts",
  {
    readonly binding?: AdmittedSessionBinding;
    readonly readOnlyPolicy?: AdmittedReadOnlyPolicy;
  }
>;

type AdmittedEnvelope = AdmittedJournal<"envelope", RawSessionEventEnvelope>;

type AdmittedJournalConfig = AdmittedJournal<
  "journal-config",
  {
    readonly ingest: EngramSessionIngestFrontPort;
    readonly contextEngine?: SessionContextEngineV1;
    readonly externalScreening?: AdmittedExternalScreeningConfig;
  }
>;

const OPTIONS_KEYS: ReadonlySet<string> = new Set([
  "ingest",
  "contextEngine",
  "externalScreening",
]);
const OPTIONS_APART_KEYS: ReadonlySet<string> = new Set(["ingest", "contextEngine"]);
const HOST_FACTS_KEYS: ReadonlySet<string> = new Set(["binding", "readOnlyPolicy"]);
const READONLY_POLICY_KEYS: ReadonlySet<string> = new Set(["policyDigest", "allowedSlices"]);
const READONLY_SLICES: ReadonlySet<string> = new Set(
  SESSION_CONTEXT_SLICE_ORDER.filter((slice) => slice !== "memory"),
);

function admitReadOnlyPolicy(raw: unknown, label: string): AdmittedReadOnlyPolicy {
  const { fields } = readClosedObjectOnce(raw, label, READONLY_POLICY_KEYS);
  const policyDigest = readSha256Digest(fields.policyDigest, `${label}.policyDigest`);
  const items = readDenseArrayOnce(fields.allowedSlices, `${label}.allowedSlices`);
  const seen = new Set<ReadOnlySliceV1>();
  const allowedSlices: ReadOnlySliceV1[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const slice = items[index];
    if (typeof slice !== "string" || !READONLY_SLICES.has(slice)) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}.allowedSlices[${index}] must be a non-memory slice.`,
      );
    }
    const typed = slice as ReadOnlySliceV1;
    if (seen.has(typed)) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}.allowedSlices[${index}] is duplicated.`,
      );
    }
    seen.add(typed);
    allowedSlices.push(typed);
  }
  return Object.freeze({
    policyDigest,
    allowedSlices: Object.freeze(allowedSlices),
  }) as AdmittedReadOnlyPolicy;
}

function admitHostFacts(raw: unknown): Result<AdmittedHostFacts> {
  return enterDisclosure(() => {
    const { fields } = readClosedObjectOnce(raw, "host", HOST_FACTS_KEYS);
    const binding =
      fields.binding === undefined ? undefined : admitSessionBinding(fields.binding, "host.binding");
    const readOnlyPolicy =
      fields.readOnlyPolicy === undefined
        ? undefined
        : admitReadOnlyPolicy(fields.readOnlyPolicy, "host.readOnlyPolicy");
    return Object.freeze({
      ...(binding === undefined ? {} : { binding }),
      ...(readOnlyPolicy === undefined ? {} : { readOnlyPolicy }),
    }) as AdmittedHostFacts;
  });
}

function readDataPropertyOnChain(
  target: object,
  key: string,
): { readonly found: true; readonly value: unknown } | { readonly found: false } {
  let cursor: object | null = target;
  for (let hops = 0; cursor !== null && hops < 16; hops += 1) {
    const desc = Reflect.getOwnPropertyDescriptor(cursor, key);
    if (desc !== undefined) {
      return "value" in desc ? { found: true, value: desc.value } : { found: false };
    }
    cursor = Reflect.getPrototypeOf(cursor);
  }
  return { found: false };
}

function isValidIngestPort(raw: unknown): raw is EngramSessionIngestFrontPort {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return false;
  const version = readDataPropertyOnChain(raw, "version");
  const recordEvent = readDataPropertyOnChain(raw, "recordSessionEvent");
  const recordExt = readDataPropertyOnChain(raw, "recordExtraction");
  return (
    version.found &&
    version.value === 1 &&
    recordEvent.found &&
    typeof recordEvent.value === "function" &&
    recordExt.found &&
    typeof recordExt.value === "function"
  );
}

function isValidContextEngine(raw: unknown): raw is SessionContextEngineV1 {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return false;
  const recompute = readDataPropertyOnChain(raw, "recomputeDelivery");
  return recompute.found && typeof recompute.value === "function";
}

function admitJournalConfig(raw: unknown): Result<AdmittedJournalConfig> {
  return enterDisclosure(() => {
    const { fields, apart } = readClosedObjectOnce(
      raw,
      "journalOptions",
      OPTIONS_KEYS,
      OPTIONS_APART_KEYS,
    );
    const ingest = apart.get("ingest");
    if (!isValidIngestPort(ingest)) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", "journalOptions.ingest is invalid.");
    }
    const contextEngine = apart.get("contextEngine");
    if (contextEngine !== undefined && !isValidContextEngine(contextEngine)) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        "journalOptions.contextEngine is invalid.",
      );
    }
    const externalScreening =
      fields.externalScreening === undefined
        ? undefined
        : admitExternalScreeningConfig(
            fields.externalScreening,
            "journalOptions.externalScreening",
          );
    return Object.freeze({
      ingest,
      ...(contextEngine === undefined ? {} : { contextEngine }),
      ...(externalScreening === undefined ? {} : { externalScreening }),
    }) as AdmittedJournalConfig;
  });
}

function checkEnvelopeBindingAgreement(
  envelope: AdmittedEnvelope,
  binding: AdmittedSessionBinding,
): Result<never> | undefined {
  if (envelope.tenantId !== binding.tenant_id) {
    return disclosureFailure("UNAUTHORIZED", "Envelope and binding disagree on tenant.");
  }
  if (envelope.workspaceId !== binding.workspace_id) {
    return disclosureFailure("UNAUTHORIZED", "Envelope and binding disagree on workspace.");
  }
  if (envelope.derivedWorktreeId !== binding.derived_worktree_id) {
    return disclosureFailure("UNAUTHORIZED", "Envelope and binding disagree on worktree.");
  }
  if (envelope.sessionPseudoId !== binding.session_pseudo_id) {
    return disclosureFailure("UNAUTHORIZED", "Envelope and binding disagree on session.");
  }
  const envelopeMandateDigest =
    envelope.mandateRef === null ? undefined : envelope.mandateRef.envelopeDigest;
  if (envelopeMandateDigest !== binding.mandate_digest) {
    return disclosureFailure("UNAUTHORIZED", "Envelope and binding disagree on mandate digest.");
  }
  const envelopeRole =
    envelope.mandateRef === null ? undefined : (envelope.mandateRef.role ?? undefined);
  if (envelopeRole !== binding.role_ref) {
    return disclosureFailure("UNAUTHORIZED", "Envelope and binding disagree on mandate role.");
  }
  return undefined;
}

function formatDeliveryLine(item: SessionContextItemRefV1, text: string): string {
  if (item.change === "withdrawn") return `${item.ref}: [withdrawn] (${item.digest})`;
  if (item.disclosure === "reference") return `${item.ref}: [reference] (${item.digest})`;
  return `${item.ref}: ${text}`;
}

function extractSliceTexts(
  items: readonly SessionContextItemRefV1[],
  payload: string | undefined,
): readonly string[] | undefined {
  if (items.length === 0) return [];
  if (typeof payload !== "string") return undefined;
  const out: string[] = [];
  let pos = 0;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (item.change === "withdrawn" || item.disclosure === "reference") {
      const literal = formatDeliveryLine(item, "");
      if (!payload.startsWith(literal, pos)) return undefined;
      pos += literal.length;
      if (index + 1 < items.length) {
        if (payload[pos] !== "\n") return undefined;
        pos += 1;
      }
      out.push("");
      continue;
    }
    const prefix = `${item.ref}: `;
    if (!payload.startsWith(prefix, pos)) return undefined;
    const start = pos + prefix.length;
    if (index === items.length - 1) {
      out.push(payload.slice(start));
      pos = payload.length;
      continue;
    }
    const nextItem = items[index + 1]!;
    const sep = `\n${nextItem.ref}: `;
    const matches: number[] = [];
    for (let idx = payload.indexOf(sep, start); idx !== -1; idx = payload.indexOf(sep, idx + 1)) {
      matches.push(idx);
    }
    if (matches.length === 0) return undefined;
    const chosen =
      matches.length === 1
        ? matches[0]!
        : (matches.find((idx) => sha256Text(payload.slice(start, idx)) === item.digest) ??
            matches[0]!);
    out.push(payload.slice(start, chosen));
    pos = chosen + 1;
  }
  return pos === payload.length ? out : undefined;
}

async function resolveBaselineTextRefs(
  engine: SessionContextEngineV1 | undefined,
  scope: { readonly tenantId: string; readonly workspaceId: string },
  eventRecordId: string,
): Promise<ReadonlySet<string>> {
  if (engine === undefined) return new Set<string>();
  const baseline = await engine.recomputeDelivery({ scope, eventRecordId });
  if (!baseline.ok) return new Set<string>();
  const ownRefs = new Set<string>();
  for (const item of baseline.value.contextDelivery.items) {
    if (item.change === "added" && item.disclosure === "text") {
      ownRefs.add(item.ref);
    }
  }
  return ownRefs;
}

interface ExpandedScreenedItem {
  readonly slice: SessionContextSliceV1;
  readonly local: number;
  readonly globalIndex: number;
  readonly item: SessionContextItemRefV1;
  readonly newLineBytes: number;
}
