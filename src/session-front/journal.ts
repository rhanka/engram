import type { Result } from "../../engram-memory/dist/contracts/index.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import {
  admitExternalScreeningConfig, admitSessionBinding, decideSessionDisclosure, DisclosureEntryRefusal, disclosureFailure,
  enterDisclosure, readClosedObjectOnce, readDenseArrayOnce, readSha256Digest, screenAdmittedItemForExternalReader, sha256Text,
  type AdmittedExternalScreeningConfig, type AdmittedSessionBinding, type SessionExternalScreeningConfigV1,
} from "../session-context/disclosure.js";
import { withSessionContextNoteV1, type SessionContextEngineV1, type SessionContextReaderV1 } from "../session-context/engine.js";
import { DEFAULT_BYTES_PER_TOKEN, diffSessionContextViews, resolveViewMaxTokens, SESSION_CONTEXT_SLICE_ORDER, type SessionContextSliceV1 } from "../session-context/view.js";
import {
  fromSessionContextWire, validateRawSessionEventEnvelope,
  type EngramSessionIngestFrontPort, type EngramSessionJournalPortV1, type RawSessionEventEnvelope, type RawSessionEventReceipt,
  type SessionContextAmendmentV1, type SessionContextBindingV1, type SessionContextDeliveryV1, type SessionContextGateVerdictV1,
  type SessionContextItemRefV1, type SessionContextQueryV1, type SessionJournalHostFactsV1, type SessionJournalOutcomeV1,
  type SessionReadOnlyDeliveryV1, type Sha256Digest,
} from "../session-front-contracts.js";
import type { SessionFrontStoreV1 } from "../../engram-memory/dist/session-front-engine.js";

// Internal frame adapter entry point for pre-authorized journal operations.
export {
  commitSessionFrontFrameV1 as commitSessionJournalFrameV1,
  commitSessionFrontFrameForWireV1 as commitSessionJournalFrameForWireV1,
} from "../../engram-memory/dist/session-front-engine.js";
export { createSqliteSessionFrontJournalV1 } from "../../engram-memory/dist/sqlite.js";

const FACTS_SLOT_KEY = "__engram_sj2c_facts_v1__";

interface JournalFactsV1 {
  readonly eventRecordId: string;
  readonly sessionPseudoId: string;
  readonly store: SessionFrontStoreV1;
  readonly contextEngine?: SessionContextEngineV1;
  readonly viewMaxTokens?: number;
  readonly maxTokensOverride?: number;
  readonly countTokens?: (text: string) => number;
}

function journalFactsSlotKey(tenantId: string, workspaceId: string, idempotencyKey: string): string {
  return JSON.stringify([tenantId, workspaceId, idempotencyKey]);
}

function openJournalFactsSlot(tenantId: string, workspaceId: string, idempotencyKey: string): void {
  try {
    const g = globalThis as unknown as Record<string, unknown>;
    const existing = g[FACTS_SLOT_KEY];
    const map =
      existing instanceof Map ? (existing as Map<string, unknown>) : new Map<string, unknown>();
    if (!(existing instanceof Map)) g[FACTS_SLOT_KEY] = map;
    const slotKey = journalFactsSlotKey(tenantId, workspaceId, idempotencyKey);
    if (!map.has(slotKey)) map.set(slotKey, undefined);
  } catch {
    return;
  }
}

function takeJournalFacts(
  tenantId: string,
  workspaceId: string,
  idempotencyKey: string,
): JournalFactsV1 | undefined {
  try {
    const g = globalThis as unknown as Record<string, unknown>;
    const existing = g[FACTS_SLOT_KEY];
    if (!(existing instanceof Map)) return undefined;
    const map = existing as Map<string, unknown>;
    const slotKey = journalFactsSlotKey(tenantId, workspaceId, idempotencyKey);
    const found = map.get(slotKey) as JournalFactsV1 | undefined;
    map.delete(slotKey);
    if (
      found === undefined ||
      typeof found.eventRecordId !== "string" ||
      typeof found.sessionPseudoId !== "string" ||
      found.store === undefined
    ) {
      return undefined;
    }
    return found;
  } catch {
    return undefined;
  }
}

declare const JOURNAL_ADMITTED: unique symbol;

type AdmittedJournal<Kind extends string, Shape> = Shape & { readonly [JOURNAL_ADMITTED]: Kind };

export interface EngramSessionJournalOptionsV1 { readonly ingest: EngramSessionIngestFrontPort; readonly contextEngine?: SessionContextEngineV1; readonly externalScreening?: SessionExternalScreeningConfigV1; }

type ReadOnlySliceV1 = SessionReadOnlyDeliveryV1["allowedSlices"][number];
type AdmittedReadOnlyPolicy = AdmittedJournal<"readonly-policy", { readonly policyDigest: Sha256Digest; readonly allowedSlices: readonly ReadOnlySliceV1[] }>;
type AdmittedHostFacts = AdmittedJournal<"host-facts", { readonly binding?: AdmittedSessionBinding; readonly readOnlyPolicy?: AdmittedReadOnlyPolicy }>;
type AdmittedEnvelope = AdmittedJournal<"envelope", RawSessionEventEnvelope>;
type AdmittedJournalConfig = AdmittedJournal<"journal-config", { readonly ingest: EngramSessionIngestFrontPort; readonly contextEngine?: SessionContextEngineV1; readonly externalScreening?: AdmittedExternalScreeningConfig }>;

const OPTIONS_KEYS: ReadonlySet<string> = new Set(["ingest", "contextEngine", "externalScreening"]);
const OPTIONS_APART_KEYS: ReadonlySet<string> = new Set(["ingest", "contextEngine"]);
const HOST_FACTS_KEYS: ReadonlySet<string> = new Set(["binding", "readOnlyPolicy"]);
const READONLY_POLICY_KEYS: ReadonlySet<string> = new Set(["policyDigest", "allowedSlices"]);
const READONLY_SLICES: ReadonlySet<string> = new Set(SESSION_CONTEXT_SLICE_ORDER.filter((slice) => slice !== "memory"));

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

const POINTER_COUNT_RE = /^[1-9][0-9]{0,15}$/;

function canonicalDecisionPointerText(n: number): string {
  return `${n} more decisions in scope: search with \`session_context: "history"\``;
}

function canonicalOmittedPointerText(n: number): string {
  return `${n} more items did not fit: search with \`session_context: "history"\``;
}

function parseStrictPointerCount(ref: string, prefix: string): number {
  if (!ref.startsWith(prefix)) return 0;
  const tail = ref.slice(prefix.length);
  if (!POINTER_COUNT_RE.test(tail)) return 0;
  const n = Number(tail);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

async function lookupDecisionProducers(
  store: SessionFrontStoreV1,
  scope: { readonly tenantId: string; readonly workspaceId: string },
  watermarkCursor: string,
  refs: readonly string[],
): Promise<Map<string, string | undefined>> {
  const out = new Map<string, string | undefined>();
  for (const ref of refs) out.set(ref, undefined);
  if (refs.length === 0) return out;
  try {
    const resolved = await store.transact<Map<string, string | undefined>>(
      scope,
      async (tx) => {
        const found = new Map<string, string | undefined>();
        for (const ref of refs) {
          let session: string | undefined;
          for (const key of [`sj1c:${ref}`, `sj1a:${ref}`]) {
            try {
              const replay = await tx.readReplay("event", key);
              if (replay === undefined || replay.kind !== "event") continue;
              try {
                if (BigInt(replay.receipt.cursor) > BigInt(watermarkCursor)) continue;
              } catch {
                continue;
              }
              const evt = await tx.readEvent(replay.receipt.eventRecordId);
              if (evt === undefined) continue;
              if (
                evt.scope.tenantId !== scope.tenantId ||
                evt.scope.workspaceId !== scope.workspaceId
              ) {
                continue;
              }
              if (typeof evt.sessionRef !== "string" || evt.sessionRef.length === 0) continue;
              session = evt.sessionRef;
              break;
            } catch {
              continue;
            }
          }
          found.set(ref, session);
        }
        return { ok: true as const, value: found };
      },
    );
    if (!resolved.ok) return out;
    return resolved.value;
  } catch {
    return out;
  }
}

interface ExpandedScreenedItem {
  readonly slice: SessionContextSliceV1;
  readonly local: number;
  readonly globalIndex: number;
  readonly item: SessionContextItemRefV1;
  readonly newLineBytes: number;
  readonly newLineTokens?: number;
}

interface ScreenedPackInput {
  readonly recorded: RawSessionEventReceipt;
  readonly renderedA: {
    readonly readySlices: readonly SessionContextSliceV1[];
    readonly readySlicePayloads?: Partial<Record<SessionContextSliceV1, string>>;
    readonly contextDelivery: SessionContextDeliveryV1;
  };
  readonly renderedR: {
    readonly contextDelivery: SessionContextDeliveryV1;
  };
  readonly query: SessionContextQueryV1;
  readonly envelopeSessionPseudoId: string;
  readonly binding: AdmittedSessionBinding;
  readonly screening: AdmittedExternalScreeningConfig;
  readonly facts: JournalFactsV1;
  readonly decisionSessions: Map<string, string | undefined>;
}

async function applyExternalDeliveryScreening(input: ScreenedPackInput): Promise<RawSessionEventReceipt | undefined> {
  const { recorded, renderedA, renderedR, query, envelopeSessionPseudoId, binding, screening, facts } = input;
  const { decisionSessions } = input;
  const delivery = renderedA.contextDelivery;
  const rDelivery = renderedR.contextDelivery;
  if (delivery.items.length === 0) {
    const { readySlicePayloads: _prevPayloads, ...restReceipt } = recorded;
    const { overflow: _prevOverflow, ...restDelivery } = delivery;
    return {
      ...restReceipt,
      readySlices: [],
      contextDelivery: {
        ...restDelivery,
        byteLength: 0,
        items: [],
      } as SessionContextDeliveryV1,
    };
  }
  const bySlice = new Map<SessionContextSliceV1, number[]>();
  for (let index = 0; index < delivery.items.length; index += 1) {
    const item = delivery.items[index]!;
    const bucket = bySlice.get(item.slice) ?? [];
    bucket.push(index);
    bySlice.set(item.slice, bucket);
  }
  const rByRef = new Map<string, SessionContextItemRefV1>();
  for (const rItem of rDelivery.items) {
    if (!rByRef.has(rItem.ref)) rByRef.set(rItem.ref, rItem);
  }
  const tier1Set = new Set<string>(query.pinnedEventRecordIds);
  const updatedItems: SessionContextItemRefV1[] = [];
  const readySlices: SessionContextSliceV1[] = [];
  const sliceLines = new Map<SessionContextSliceV1, string[]>();
  const rawTexts = new Map<string, string>();
  const expanded: ExpandedScreenedItem[] = [];
  const effectiveMaxTokens = resolveViewMaxTokens(facts.viewMaxTokens, facts.maxTokensOverride);
  const ceilingBytes = effectiveMaxTokens * DEFAULT_BYTES_PER_TOKEN;
  const countTokens = facts.countTokens;
  const tokensForText = (text: string): number =>
    countTokens === undefined ? Math.ceil(Buffer.byteLength(text, "utf8") / 3) : countTokens(text);
  let genuineDecN = 0;
  let genuineOmN = 0;
  let seenDecPointer = false;
  let seenOmPointer = false;
  let unattestedDec = 0;
  let unattestedOm = 0;
  const isGenuinePointer = (
    item: SessionContextItemRefV1,
    body: string,
    kind: "decisions" | "omitted",
    n: number,
  ): boolean => {
    if (item.slice !== "memory") return false;
    if (item.change !== "added") return false;
    if (item.disclosure !== "text") return false;
    if ((item.authoredBy ?? "code") !== "code") return false;
    if (item.authorModelRef !== undefined) return false;
    if ((item.sourceEventRecordIds?.length ?? 0) !== 0) return false;
    const canonical =
      kind === "decisions" ? canonicalDecisionPointerText(n) : canonicalOmittedPointerText(n);
    if (body !== canonical) return false;
    if (item.digest !== sha256Text(body)) return false;
    if (kind === "decisions" ? seenDecPointer : seenOmPointer) return false;
    const rItem = rByRef.get(item.ref);
    if (rItem !== undefined && rItem.disclosure === "reference") return false;
    return true;
  };
  for (const slice of SESSION_CONTEXT_SLICE_ORDER) {
    const indices = bySlice.get(slice);
    if (indices === undefined || indices.length === 0) continue;
    const sliceItems = indices.map((index) => delivery.items[index]!);
    const extracted = extractSliceTexts(sliceItems, renderedA.readySlicePayloads?.[slice]);
    if (extracted === undefined) return undefined;
    const lines: string[] = [];
    let screenedLocal = 0;
    let sliceHasScreened = false;
    for (let local = 0; local < sliceItems.length; local += 1) {
      const item = sliceItems[local]!;
      const deliveryIndex = indices[local]!;
      if (item.change === "withdrawn") {
        const globalIndex = updatedItems.length;
        updatedItems.push(item);
        lines.push(formatDeliveryLine(item, ""));
        rawTexts.set(item.ref, "");
        sliceHasScreened = true;
        screenedLocal += 1;
        void deliveryIndex;
        void globalIndex;
        continue;
      }
      if (item.disclosure === "reference") {
        const globalIndex = updatedItems.length;
        updatedItems.push(item);
        lines.push(formatDeliveryLine(item, ""));
        rawTexts.set(item.ref, "");
        sliceHasScreened = true;
        screenedLocal += 1;
        void deliveryIndex;
        void globalIndex;
        continue;
      }
      const origText = extracted[local]!;
      const decN = parseStrictPointerCount(item.ref, "pointer:decisions:");
      const omN = parseStrictPointerCount(item.ref, "pointer:omitted:");
      if (decN > 0 || omN > 0) {
        const kind = decN > 0 ? ("decisions" as const) : ("omitted" as const);
        const n = decN > 0 ? decN : omN;
        if (isGenuinePointer(item, origText, kind, n)) {
          if (kind === "decisions") {
            genuineDecN = n;
            seenDecPointer = true;
          } else {
            genuineOmN = n;
            seenOmPointer = true;
          }
          continue;
        }
      }
      if (item.ref.startsWith("pointer:")) {
        const rPtr = rByRef.get(item.ref);
        if (rPtr !== undefined && rPtr.digest === item.digest && rPtr.disclosure === "text") {
          updatedItems.push(item);
          lines.push(formatDeliveryLine(item, origText));
          rawTexts.set(item.ref, origText);
          sliceHasScreened = true;
          screenedLocal += 1;
          continue;
        }
        if (
          rPtr !== undefined &&
          rPtr.digest === item.digest &&
          rPtr.disclosure === "reference"
        ) {
          const downgraded: SessionContextItemRefV1 = { ...item, disclosure: "reference" };
          updatedItems.push(downgraded);
          lines.push(formatDeliveryLine(downgraded, ""));
          rawTexts.set(item.ref, "");
          sliceHasScreened = true;
          screenedLocal += 1;
          continue;
        }
      }
      const rItem = rByRef.get(item.ref);
      let own = false;
      let foreign = false;
      let unattested = false;
      let d2Source: string | undefined;
      if (rItem !== undefined && rItem.digest === item.digest) {
        if (rItem.disclosure === "text") own = true;
        else if (rItem.disclosure === "reference") foreign = true;
        else return undefined;
      } else if (rItem !== undefined && rItem.digest !== item.digest) {
        return undefined;
      } else if (tier1Set.has(item.ref)) {
        return undefined;
      } else if (item.ref.startsWith("decision:")) {
        const found = decisionSessions.get(item.ref);
        if (found !== undefined) {
          d2Source = found;
          if (found === envelopeSessionPseudoId) own = true;
          else foreign = true;
        } else {
          unattested = true;
        }
      } else {
        unattested = true;
      }
      if (unattested) {
        if (item.ref.startsWith("decision:")) unattestedDec += 1;
        else unattestedOm += 1;
        continue;
      }
      const decided = decideSessionDisclosure({
        transport: "journal_ingest",
        currentSessionPseudoId: envelopeSessionPseudoId,
        ...(own
          ? { sourceSessionPseudoId: envelopeSessionPseudoId }
          : d2Source !== undefined
            ? { sourceSessionPseudoId: d2Source }
            : {}),
        authoredBy: item.authoredBy ?? "code",
        readerKind: "main_model",
        binding: binding as never,
      });
      if (!decided.ok) {
        const downgraded: SessionContextItemRefV1 = { ...item, disclosure: "reference" };
        updatedItems.push(downgraded);
        lines.push(formatDeliveryLine(downgraded, ""));
        rawTexts.set(item.ref, "");
        sliceHasScreened = true;
        screenedLocal += 1;
        continue;
      }
      if (!decided.value.requiresExternalScreening) {
        updatedItems.push(item);
        lines.push(formatDeliveryLine(item, origText));
        rawTexts.set(item.ref, origText);
        sliceHasScreened = true;
        screenedLocal += 1;
        continue;
      }
      const outcome = await screenAdmittedItemForExternalReader({
        ref: item.ref,
        text: origText,
        digest: item.digest,
        slice,
        binding,
        screening,
      });
      if (outcome.disclosure === "text") {
        const newLine = formatDeliveryLine(item, outcome.text);
        const origLineBytes = Buffer.byteLength(formatDeliveryLine(item, origText), "utf8");
        const newLineBytes = Buffer.byteLength(newLine, "utf8");
        const globalIndex = updatedItems.length;
        updatedItems.push(item);
        lines.push(newLine);
        rawTexts.set(item.ref, outcome.text);
        sliceHasScreened = true;
        if (newLineBytes > origLineBytes) {
          expanded.push({
            slice,
            local: screenedLocal,
            globalIndex,
            item,
            newLineBytes,
            newLineTokens: tokensForText(newLine),
          });
        }
        screenedLocal += 1;
      } else {
        const downgraded: SessionContextItemRefV1 = { ...item, disclosure: "reference" };
        updatedItems.push(downgraded);
        lines.push(formatDeliveryLine(downgraded, ""));
        rawTexts.set(item.ref, "");
        sliceHasScreened = true;
        screenedLocal += 1;
      }
    }
    if (sliceHasScreened) {
      readySlices.push(slice);
      sliceLines.set(slice, lines);
    }
  }
  const payloadOf = (slice: SessionContextSliceV1): string => sliceLines.get(slice)!.join("\n");
  const totalBytes = (): number =>
    readySlices.reduce((sum, slice) => sum + Buffer.byteLength(payloadOf(slice), "utf8"), 0);
  const totalTokens = (): number =>
    readySlices.reduce((sum, slice) => sum + tokensForText(payloadOf(slice)), 0);
  let byteLength = totalBytes();
  const overCeiling = (): boolean =>
    countTokens === undefined ? byteLength > ceilingBytes : totalTokens() > effectiveMaxTokens;
  if (overCeiling() && expanded.length > 0) {
    expanded.sort((a, b) => b.globalIndex - a.globalIndex);
    for (const candidate of expanded) {
      if (!overCeiling()) break;
      const downgraded: SessionContextItemRefV1 = { ...candidate.item, disclosure: "reference" };
      const refLine = formatDeliveryLine(downgraded, "");
      const saves =
        countTokens === undefined
          ? Buffer.byteLength(refLine, "utf8") < candidate.newLineBytes
          : tokensForText(refLine) < (candidate.newLineTokens ?? tokensForText(refLine));
      if (saves) {
        updatedItems[candidate.globalIndex] = downgraded;
        sliceLines.get(candidate.slice)![candidate.local] = refLine;
        rawTexts.set(candidate.item.ref, "");
        byteLength = totalBytes();
      }
    }
  }
  const nowItems: SessionContextItemRefV1[] = [];
  const rawTextByRef = new Map<string, string>();
  const tierByRef = new Map<string, 1 | 2 | 3 | 5 | 6>();
  const heldRefs = new Set<string>();
  const withdrawnEntries: {
    readonly ref: string;
    readonly text: string;
    readonly digest: Sha256Digest;
    readonly slice: SessionContextSliceV1;
  }[] = [];
  for (const item of updatedItems) {
    if (item.change === "withdrawn") {
      heldRefs.add(item.ref);
      withdrawnEntries.push({ ref: item.ref, text: "", digest: item.digest, slice: item.slice });
      continue;
    }
    nowItems.push(item);
    if (tier1Set.has(item.ref)) {
      tierByRef.set(item.ref, 1);
    } else if (item.ref.startsWith("decision:")) {
      tierByRef.set(item.ref, 2);
    } else {
      tierByRef.set(item.ref, 3);
    }
    if (item.disclosure === "text") {
      rawTextByRef.set(item.ref, rawTexts.get(item.ref) ?? "");
    } else {
      rawTextByRef.set(item.ref, "");
    }
  }
  const totalDec = genuineDecN + unattestedDec;
  const totalOm = genuineOmN + unattestedOm;
  if (totalDec > 0) {
    const ref = `pointer:decisions:${totalDec}`;
    const body = canonicalDecisionPointerText(totalDec);
    const pointerItem: SessionContextItemRefV1 = {
      ref,
      digest: sha256Text(body),
      slice: "memory",
      change: "added",
      disclosure: "text",
      authoredBy: "code",
      sourceEventRecordIds: [],
    };
    if (!tierByRef.has(ref)) {
      nowItems.push(pointerItem);
      tierByRef.set(ref, 6);
      rawTextByRef.set(ref, "");
    }
  }
  if (totalOm > 0) {
    const ref = `pointer:omitted:${totalOm}`;
    const body = canonicalOmittedPointerText(totalOm);
    const pointerItem: SessionContextItemRefV1 = {
      ref,
      digest: sha256Text(body),
      slice: "memory",
      change: "added",
      disclosure: "text",
      authoredBy: "code",
      sourceEventRecordIds: [],
    };
    if (!tierByRef.has(ref)) {
      nowItems.push(pointerItem);
      tierByRef.set(ref, 6);
      rawTextByRef.set(ref, "");
    }
  }
  const packOnce = (
    tiers: Map<string, 1 | 2 | 3 | 5 | 6>,
  ): ReturnType<typeof diffSessionContextViews> =>
    diffSessionContextViews({
      nowView: {
        items: nowItems,
        readySlices: [],
        readySlicePayloads: {},
        byteLength: 0,
        tokenCount: 0,
        rawTextByRef,
        tierByRef: tiers,
        omittedDecisionCount: 0,
        omittedItemCount: 0,
      },
      heldRefs,
      ...(withdrawnEntries.length === 0 ? {} : { withdrawnEntries }),
      viewMaxTokens: effectiveMaxTokens,
      ...(countTokens === undefined ? {} : { countTokens }),
    });
  let repacked = packOnce(tierByRef);
  if (repacked.overflow === "pinned_request_over_ceiling") {
    const moved = new Map(tierByRef);
    for (const item of repacked.items) {
      if (tierByRef.get(item.ref) === 1 && item.disclosure === "reference") {
        moved.set(item.ref, 3);
      }
    }
    repacked = packOnce(moved);
  }
  if (delivery.overflow !== undefined && repacked.overflow === undefined) return undefined;
  if (repacked.items.length === 0) {
    const { readySlicePayloads: _prevPayloads, ...restReceipt } = recorded;
    const { overflow: _prevOverflow, ...restDelivery } = delivery;
    void restDelivery;
    return {
      ...restReceipt,
      readySlices: [],
      contextDelivery: {
        mode: delivery.mode,
        watermark: { ...delivery.watermark },
        queryDigest: delivery.queryDigest,
        byteLength: 0,
        items: [],
        ...(delivery.annotatedThroughOrdinal === undefined
          ? {}
          : { annotatedThroughOrdinal: delivery.annotatedThroughOrdinal }),
        ...(repacked.overflow === undefined ? {} : { overflow: repacked.overflow }),
      } as SessionContextDeliveryV1,
    };
  }
  const { readySlicePayloads: _prevPayloads2, ...restReceipt2 } = recorded;
  void _prevPayloads2;
  return {
    ...restReceipt2,
    readySlices: [...repacked.readySlices],
    ...(repacked.readySlices.length > 0 ? { readySlicePayloads: { ...repacked.readySlicePayloads } } : {}),
    contextDelivery: {
      mode: delivery.mode,
      watermark: { ...delivery.watermark },
      queryDigest: delivery.queryDigest,
      byteLength: repacked.byteLength,
      items: [...repacked.items],
      ...(delivery.annotatedThroughOrdinal === undefined
        ? {}
        : { annotatedThroughOrdinal: delivery.annotatedThroughOrdinal }),
      ...(repacked.overflow === undefined ? {} : { overflow: repacked.overflow }),
    } as SessionContextDeliveryV1,
  };
}

interface JournalDeliveryPlan {
  readonly reader?: SessionContextReaderV1;
  readonly screenExternal: boolean;
}

function resolveDeliveryPlan(
  envelope: AdmittedEnvelope,
  host: AdmittedHostFacts,
  config: AdmittedJournalConfig,
): JournalDeliveryPlan {
  const decision = decideSessionDisclosure({
    transport: "journal_ingest",
    currentSessionPseudoId: envelope.sessionPseudoId,
    ...(host.binding === undefined ? {} : { binding: host.binding }),
  });
  if (!decision.ok) return { screenExternal: false };
  if (decision.value.readerClass === "local") {
    return { reader: { isLocal: true, contentAuthorized: false }, screenExternal: false };
  }
  if (decision.value.readerClass === "external_authorized") {
    return config.externalScreening === undefined
      ? { screenExternal: false }
      : { reader: { isLocal: false, contentAuthorized: true }, screenExternal: true };
  }
  return { screenExternal: false };
}

function readOnlyDeliveryOrRefusal(
  config: AdmittedJournalConfig,
  envelope: AdmittedEnvelope,
  host: AdmittedHostFacts,
  recorded: Result<RawSessionEventReceipt>,
): SessionJournalOutcomeV1 {
  try {
    if (envelope.contextRequest === undefined) return { recorded };
    const policy = host.readOnlyPolicy;
    if (policy === undefined) return { recorded };
    if (recorded.ok || recorded.error.code !== "UNAUTHORIZED") return { recorded };
    const engine = config.contextEngine;
    if (engine === undefined) return { recorded };
    const method = readDataPropertyOnChain(engine, "computeReadOnlyDelivery");
    if (!method.found || typeof method.value !== "function") return { recorded };
    let computedResult: unknown;
    try {
      computedResult = Reflect.apply(method.value, engine, [
        {
          key: {
            tenantId: envelope.tenantId,
            workspaceId: envelope.workspaceId,
            derivedWorktreeId: envelope.derivedWorktreeId,
            sessionId: envelope.sessionPseudoId,
          },
          allowedSlices: [...policy.allowedSlices],
          request: envelope.contextRequest,
        },
      ]);
    } catch {
      return { recorded };
    }
    const resultKeys: ReadonlySet<string> = new Set(["ok", "value", "error"]);
    const { fields: resultFields } = readClosedObjectOnce(
      computedResult,
      "computedResult",
      resultKeys,
    );
    if (resultFields.ok !== true || resultFields.value === undefined) return { recorded };
    const valueKeys: ReadonlySet<string> = new Set([
      "queryId", "queryDigest", "mode", "watermark",
      "items", "readySlicePayloads", "byteLength",
    ]);
    const { fields: rawValue } = readClosedObjectOnce(resultFields.value, "computed", valueKeys);
    const queryId = rawValue.queryId;
    if (typeof queryId !== "string" || queryId.length === 0) return { recorded };
    const queryDigest = rawValue.queryDigest;
    if (typeof queryDigest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(queryDigest)) {
      return { recorded };
    }
    const mode = rawValue.mode;
    if (mode !== "diff" && mode !== "full") return { recorded };
    const watermarkKeys: ReadonlySet<string> = new Set(["queryId", "queryVersion", "cursor"]);
    const { fields: rawWatermark } = readClosedObjectOnce(
      rawValue.watermark,
      "computed.watermark",
      watermarkKeys,
    );
    const wmQueryId = rawWatermark.queryId;
    if (typeof wmQueryId !== "string" || wmQueryId.length === 0) return { recorded };
    if (wmQueryId !== queryId) return { recorded };
    const wmVersion = rawWatermark.queryVersion;
    if (typeof wmVersion !== "number" || !Number.isSafeInteger(wmVersion) || wmVersion < 1) {
      return { recorded };
    }
    const wmCursor = rawWatermark.cursor;
    if (typeof wmCursor !== "string" || wmCursor.length === 0) return { recorded };
    const rawItems = readDenseArrayOnce(rawValue.items, "computed.items");
    const itemKeys: ReadonlySet<string> = new Set([
      "ref", "digest", "slice", "change", "disclosure",
      "authoredBy", "authorModelRef", "sourceEventRecordIds", "disagreement",
    ]);
    const rebuiltItems: SessionContextItemRefV1[] = [];
    for (const rawItem of rawItems) {
      const { fields } = readClosedObjectOnce(rawItem, "computed.items[]", itemKeys);
      const ref = fields.ref;
      if (typeof ref !== "string" || ref.length === 0) return { recorded };
      const digest = fields.digest;
      if (typeof digest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(digest)) {
        return { recorded };
      }
      const slice = fields.slice;
      if (
        slice !== "track" && slice !== "git" && slice !== "architecture" &&
        slice !== "rules" && slice !== "memory"
      ) {
        return { recorded };
      }
      const change = fields.change;
      if (change !== "added" && change !== "withdrawn") return { recorded };
      const disclosure = fields.disclosure;
      if (disclosure !== "text" && disclosure !== "reference") return { recorded };
      const authoredBy = fields.authoredBy;
      if (
        authoredBy !== "code" && authoredBy !== "shadow" &&
        authoredBy !== "main_model" && authoredBy !== "dreaming"
      ) {
        return { recorded };
      }
      const sourceIds = readDenseArrayOnce(
        fields.sourceEventRecordIds,
        "computed.items[].sourceEventRecordIds",
      );
      const sourceEventRecordIds: string[] = [];
      for (const id of sourceIds) {
        if (typeof id !== "string") return { recorded };
        sourceEventRecordIds.push(id);
      }
      const hasModel = Object.hasOwn(fields, "authorModelRef");
      const authorModelRef = fields.authorModelRef;
      if (hasModel && (typeof authorModelRef !== "string" || authorModelRef.length === 0)) {
        return { recorded };
      }
      const hasDisagreement = Object.hasOwn(fields, "disagreement");
      if (hasDisagreement && fields.disagreement !== true) return { recorded };
      rebuiltItems.push({
        ref,
        digest: digest as Sha256Digest,
        slice: slice as SessionContextItemRefV1["slice"],
        change,
        disclosure,
        authoredBy,
        ...(hasModel ? { authorModelRef: authorModelRef as string } : {}),
        sourceEventRecordIds,
        ...(hasDisagreement ? { disagreement: true as const } : {}),
      });
    }
    const payloadSnapshot: Record<string, unknown> = {};
    {
      const rawPayloads = rawValue.readySlicePayloads;
      if (rawPayloads === null || typeof rawPayloads !== "object" || Array.isArray(rawPayloads)) {
        return { recorded };
      }
      const proto = Object.getPrototypeOf(rawPayloads);
      if (proto !== Object.prototype && proto !== null) return { recorded };
      if (Object.getOwnPropertySymbols(rawPayloads).length !== 0) return { recorded };
      for (const key of Object.keys(rawPayloads)) {
        const desc = Object.getOwnPropertyDescriptor(rawPayloads, key);
        if (desc === undefined || !("value" in desc)) return { recorded };
        payloadSnapshot[key] = desc.value;
      }
    }
    const computed: {
      readonly queryId: string;
      readonly queryDigest: Sha256Digest;
      readonly mode: "diff" | "full";
      readonly watermark: { readonly queryId: string; readonly queryVersion: number; readonly cursor: string };
      readonly items: readonly SessionContextItemRefV1[];
      readonly readySlicePayloads: Partial<Record<string, string>>;
      readonly byteLength: number;
    } = {
      queryId,
      queryDigest: queryDigest as Sha256Digest,
      mode,
      watermark: { queryId: wmQueryId, queryVersion: wmVersion, cursor: wmCursor },
      items: rebuiltItems,
      readySlicePayloads: payloadSnapshot as Partial<Record<string, string>>,
      byteLength: typeof rawValue.byteLength === "number" ? rawValue.byteLength : 0,
    };
    const allowed = new Set<string>(policy.allowedSlices as readonly string[]);
    const items = (Array.isArray(computed.items) ? computed.items : []).filter(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        (item as SessionContextItemRefV1).slice !== "memory" &&
        allowed.has((item as SessionContextItemRefV1).slice as string) &&
        ((item as SessionContextItemRefV1).authoredBy ?? "code") === "code",
    ) as SessionContextItemRefV1[];
    const keptRefsBySlice = new Map<string, Set<string>>();
    for (const item of items) {
      const bucket = keptRefsBySlice.get(item.slice) ?? new Set<string>();
      bucket.add(item.ref);
      keptRefsBySlice.set(item.slice, bucket);
    }
    const payloads: Partial<Record<string, string>> = {};
    for (const [slice, text] of Object.entries(computed.readySlicePayloads)) {
      if (slice === "memory" || !allowed.has(slice)) continue;
      if (slice !== "track" && slice !== "git" && slice !== "architecture" && slice !== "rules") continue;
      if (typeof text !== "string") continue;
      const keptRefs = keptRefsBySlice.get(slice);
      if (keptRefs === undefined || keptRefs.size === 0) continue;
      const lines = text
        .split("\n")
        .filter((line) => {
          for (const ref of keptRefs) {
            if (line.startsWith(`${ref}: `)) return true;
          }
          return false;
        });
      if (lines.length === 0) continue;
      payloads[slice] = lines.join("\n");
    }
    const byteLength = Object.values(payloads).reduce(
      (sum, text) => sum + Buffer.byteLength(text as string, "utf8"),
      0,
    );
    return {
      recorded,
      readOnlyDelivery: {
        policyDigest: policy.policyDigest,
        allowedSlices: [...policy.allowedSlices],
        readySlicePayloads: { ...payloads } as SessionReadOnlyDeliveryV1["readySlicePayloads"],
        contextDelivery: {
          mode: computed.mode,
          watermark: { ...computed.watermark },
          queryDigest: computed.queryDigest,
          byteLength,
          items: [...items],
        },
      },
    };
  } catch {
    return { recorded };
  }
}

async function applyNoteAmendments(
  config: AdmittedJournalConfig,
  envelope: AdmittedEnvelope,
  host: AdmittedHostFacts,
  facts: JournalFactsV1 | undefined,
  receipt: RawSessionEventReceipt,
  verdictCache: Map<string, readonly SessionContextGateVerdictV1[]>,
): Promise<Result<RawSessionEventReceipt>> {
  const wire = envelope.contextAmendments;
  if (wire === undefined) return { ok: true, value: receipt };
  if (wire.length === 0) return { ok: true, value: { ...receipt, contextAmendmentVerdicts: [] } };
  const cacheKey = JSON.stringify([envelope.tenantId, envelope.workspaceId, receipt.eventRecordId]);
  if (receipt.status === "duplicate_exact") {
    const cached = verdictCache.get(cacheKey);
    return { ok: true, value: cached === undefined ? receipt : { ...receipt, contextAmendmentVerdicts: cached.map((v) => ({ ...v })) } };
  }
  const engine = config.contextEngine ?? facts?.contextEngine;
  const applyProp = engine !== undefined && typeof engine === "object" ? readDataPropertyOnChain(engine, "applyContextAmendments") : { found: false as const };
  if (!applyProp.found || typeof applyProp.value !== "function") return disclosureFailure("CAPABILITY_UNAVAILABLE", "Session context engine is required for contextAmendments.");
  const roleRef = host.binding?.role_ref ?? envelope.mandateRef?.role ?? undefined;
  const key = { tenantId: envelope.tenantId, workspaceId: envelope.workspaceId, derivedWorktreeId: envelope.derivedWorktreeId, ...(roleRef === undefined ? {} : { roleRef }), sessionId: envelope.sessionPseudoId };
  const amendments = fromSessionContextWire<readonly SessionContextAmendmentV1[]>(wire).map((a) => ({
    ...a,
    sourceEventRecordIds: a.sourceEventRecordIds.includes(receipt.eventRecordId) ? [...a.sourceEventRecordIds] : [...a.sourceEventRecordIds, receipt.eventRecordId],
  }));
  const applied = (await Reflect.apply(applyProp.value, engine, [{ key, amendments }])) as Result<{ readonly verdicts: readonly SessionContextGateVerdictV1[] }>;
  if (!applied.ok) return applied;
  const verdicts = applied.value.verdicts.map((v) => ({ ...v }));
  verdictCache.set(cacheKey, verdicts);
  return { ok: true, value: { ...receipt, contextAmendmentVerdicts: verdicts } };
}

async function executeNoteSessionEvent(
  config: AdmittedJournalConfig,
  envelope: AdmittedEnvelope,
  host: AdmittedHostFacts,
  verdictCache: Map<string, readonly SessionContextGateVerdictV1[]>,
): Promise<SessionJournalOutcomeV1> {
  if (host.binding !== undefined) {
    const disagreement = checkEnvelopeBindingAgreement(envelope, host.binding);
    if (disagreement !== undefined) return { recorded: disagreement };
  } else if (envelope.contextAmendments !== undefined) {
    return readOnlyDeliveryOrRefusal(config, envelope, host, disclosureFailure("UNAUTHORIZED", "contextAmendments requires a verified session binding."));
  }
  const plan = resolveDeliveryPlan(envelope, host, config);
  const hasReader = plan.reader !== undefined;
  if (hasReader) {
    openJournalFactsSlot(envelope.tenantId, envelope.workspaceId, envelope.idempotencyKey);
  }
  let recorded: Result<RawSessionEventReceipt>;
  try {
    const binding = host.binding;
    recorded = await withSessionContextNoteV1({
      key: {
        tenantId: envelope.tenantId,
        workspaceId: envelope.workspaceId,
        derivedWorktreeId: envelope.derivedWorktreeId,
        sessionId: envelope.sessionPseudoId,
        roleRef: binding?.role_ref ?? envelope.mandateRef?.role ?? undefined,
      },
      idempotencyKey: envelope.idempotencyKey,
      binding,
      request: envelope.contextRequest,
    }, () => config.ingest.recordSessionEvent(envelope));
  } catch (error) {
    if (hasReader) {
      takeJournalFacts(envelope.tenantId, envelope.workspaceId, envelope.idempotencyKey);
    }
    if (error instanceof LinkedRefusal && error.code === "integrity_failure") {
      return {
        recorded: { ok: false, error: {
          operation: "capture",
          code: "JOURNAL_CORRUPT",
          message: "Session context registry failed integrity verification.",
          retryable: false,
        } },
      };
    }
    return {
      recorded: {
        ok: false,
        error: {
          operation: "capture",
          code: "STORE_UNAVAILABLE",
          message: "Session journal could not complete the write.",
          retryable: true,
        },
      },
    };
  }
  let facts: JournalFactsV1 | undefined;
  if (hasReader) {
    facts = takeJournalFacts(envelope.tenantId, envelope.workspaceId, envelope.idempotencyKey);
  }
  if (!recorded.ok) return readOnlyDeliveryOrRefusal(config, envelope, host, recorded);
  if (envelope.contextAmendments !== undefined) {
    const amended = await applyNoteAmendments(config, envelope, host, facts, recorded.value, verdictCache);
    if (!amended.ok) return { recorded: amended };
    recorded = amended;
  }
  try {
    if (!hasReader || facts === undefined) return { recorded };
    if (recorded.value.contextDelivery === undefined) return { recorded };
    if (facts.eventRecordId !== recorded.value.eventRecordId) return { recorded };
    if (facts.sessionPseudoId !== envelope.sessionPseudoId) return { recorded };
    const engine = config.contextEngine ?? facts.contextEngine;
    if (engine === null || typeof engine !== "object") return { recorded };
    const recomputeProp = readDataPropertyOnChain(engine, "recomputeDelivery");
    const getQueryProp = readDataPropertyOnChain(engine, "getQuery");
    if (!recomputeProp.found || typeof recomputeProp.value !== "function") return { recorded };
    if (!getQueryProp.found || typeof getQueryProp.value !== "function") return { recorded };
    const recomputeFn = recomputeProp.value;
    const getQueryFn = getQueryProp.value;
    const recomputeDelivery: SessionContextEngineV1["recomputeDelivery"] = (input) =>
      Reflect.apply(recomputeFn, engine, [input]);
    const getQuery: SessionContextEngineV1["getQuery"] = (queryId, version) =>
      Reflect.apply(getQueryFn, engine, [queryId, version]);
    if (envelope.contextRequest === undefined && plan.screenExternal) {
      return { recorded };
    }
    if (!plan.screenExternal) {
      const renderedLocal = await recomputeDelivery({
        scope: { tenantId: envelope.tenantId, workspaceId: envelope.workspaceId },
        eventRecordId: facts.eventRecordId,
        reader: plan.reader,
      });
      if (!renderedLocal.ok) return { recorded: renderedLocal };
      const { readySlicePayloads: _prevLocal, ...restLocal } = recorded.value;
      void _prevLocal;
      recorded = {
        ok: true,
        value: {
          ...restLocal,
          readySlices: [...renderedLocal.value.readySlices],
          ...(renderedLocal.value.readySlicePayloads
            ? { readySlicePayloads: { ...renderedLocal.value.readySlicePayloads } }
            : {}),
          contextDelivery: renderedLocal.value.contextDelivery,
        },
      };
      return { recorded };
    }
    if (host.binding === undefined || config.externalScreening === undefined) {
      return { recorded };
    }
    const scope = { tenantId: envelope.tenantId, workspaceId: envelope.workspaceId };
    let renderedR;
    try {
      renderedR = await recomputeDelivery({
        scope,
        eventRecordId: facts.eventRecordId,
      });
    } catch {
      return { recorded };
    }
    if (!renderedR.ok) return { recorded };
    if (renderedR.value.contextDelivery === undefined) return { recorded };
    let renderedA;
    try {
      renderedA = await recomputeDelivery({
        scope,
        eventRecordId: facts.eventRecordId,
        reader: { isLocal: false, contentAuthorized: true },
      });
    } catch {
      return { recorded };
    }
    if (!renderedA.ok) return { recorded };
    if (renderedA.value.contextDelivery === undefined) return { recorded };
    const rDel = renderedR.value.contextDelivery;
    const aDel = renderedA.value.contextDelivery;
    if (
      rDel.watermark.queryId !== aDel.watermark.queryId ||
      rDel.watermark.queryVersion !== aDel.watermark.queryVersion ||
      rDel.watermark.cursor !== aDel.watermark.cursor ||
      rDel.queryDigest !== aDel.queryDigest
    ) {
      return { recorded };
    }
    const seenA = new Map<string, Sha256Digest>();
    for (const item of aDel.items) {
      const prev = seenA.get(item.ref);
      if (prev !== undefined) return { recorded };
      seenA.set(item.ref, item.digest);
    }
    for (const rItem of rDel.items) {
      const aDigest = seenA.get(rItem.ref);
      if (aDigest !== undefined && aDigest !== rItem.digest) return { recorded };
    }
    const query = getQuery(aDel.watermark.queryId, aDel.watermark.queryVersion);
    if (query === undefined) return { recorded };
    const rRefs = new Set(rDel.items.map((i) => i.ref));
    for (const item of aDel.items) {
      if (query.pinnedEventRecordIds.includes(item.ref) && !rRefs.has(item.ref)) {
        return { recorded };
      }
    }
    const decisionRefs: string[] = [];
    for (const item of aDel.items) {
      if (
        item.change === "added" &&
        item.disclosure === "text" &&
        item.ref.startsWith("decision:") &&
        !rRefs.has(item.ref) &&
        !decisionRefs.includes(item.ref)
      ) {
        decisionRefs.push(item.ref);
      }
    }
    const decisionSessions = await lookupDecisionProducers(
      facts.store,
      scope,
      aDel.watermark.cursor,
      decisionRefs,
    );
    const screened = await applyExternalDeliveryScreening({
      recorded: recorded.value,
      renderedA: {
        readySlices: [...renderedA.value.readySlices],
        ...(renderedA.value.readySlicePayloads
          ? { readySlicePayloads: { ...renderedA.value.readySlicePayloads } }
          : {}),
        contextDelivery: aDel,
      },
      renderedR: { contextDelivery: rDel },
      query,
      envelopeSessionPseudoId: envelope.sessionPseudoId,
      binding: host.binding,
      screening: config.externalScreening,
      facts,
      decisionSessions,
    });
    if (screened === undefined) return { recorded };
    return { recorded: { ok: true, value: screened } };
  } catch {
    return { recorded };
  }
}

/** Creates the one journal wrapper around the frozen Spec 1 ingest front (SJ-2c). */
export function createEngramSessionJournalPort(
  options: EngramSessionJournalOptionsV1,
): EngramSessionJournalPortV1 {
  const config = admitJournalConfig(options);
  if (!config.ok) {
    const refusedIngest: EngramSessionIngestFrontPort = Object.freeze({
      version: 1 as const,
      recordSessionEvent: async () => config,
      recordExtraction: async () => config,
    });
    return Object.freeze({
      version: 1 as const,
      ingest: refusedIngest,
      noteSessionEvent: async () => ({ recorded: config }),
    });
  }
  const verdictCache = new Map<string, readonly SessionContextGateVerdictV1[]>();
  return Object.freeze({
    version: 1 as const,
    ingest: config.value.ingest,
    async noteSessionEvent(
      envelope: RawSessionEventEnvelope,
      host: SessionJournalHostFactsV1,
    ): Promise<SessionJournalOutcomeV1> {
      const admittedHost = admitHostFacts(host);
      if (!admittedHost.ok) return { recorded: admittedHost };
      const admittedEnvelope = validateRawSessionEventEnvelope(envelope);
      if (!admittedEnvelope.ok) return { recorded: admittedEnvelope };
      return executeNoteSessionEvent(config.value, admittedEnvelope.value as AdmittedEnvelope, admittedHost.value, verdictCache);
    },
  });
}

function journalBrandsAreRequired(
  rawOptions: EngramSessionJournalOptionsV1,
  rawEnvelope: RawSessionEventEnvelope,
  rawHost: SessionJournalHostFactsV1,
  rawBinding: SessionContextBindingV1,
  admittedConfig: AdmittedJournalConfig,
  admittedEnvelope: AdmittedEnvelope,
  admittedHost: AdmittedHostFacts,
  admittedBinding: AdmittedSessionBinding,
  recordedFailure: Result<RawSessionEventReceipt>,
): void {
  const cache = new Map<string, readonly SessionContextGateVerdictV1[]>();
  // @ts-expect-error raw options must cross admitJournalConfig first
  void executeNoteSessionEvent(rawOptions, admittedEnvelope, admittedHost, cache);
  // @ts-expect-error raw envelope must cross validateRawSessionEventEnvelope first
  void executeNoteSessionEvent(admittedConfig, rawEnvelope, admittedHost, cache);
  // @ts-expect-error raw host facts must cross admitHostFacts first
  void executeNoteSessionEvent(admittedConfig, admittedEnvelope, rawHost, cache);
  // @ts-expect-error raw binding must cross admitSessionBinding first
  checkEnvelopeBindingAgreement(admittedEnvelope, rawBinding);
  // @ts-expect-error raw envelope must not reach checkEnvelopeBindingAgreement
  checkEnvelopeBindingAgreement(rawEnvelope, admittedBinding);
  // @ts-expect-error raw host facts must cross admitHostFacts first
  void readOnlyDeliveryOrRefusal(admittedConfig, admittedEnvelope, rawHost, recordedFailure);
  // @ts-expect-error raw envelope must cross validateRawSessionEventEnvelope first
  void readOnlyDeliveryOrRefusal(admittedConfig, rawEnvelope, admittedHost, recordedFailure);
}
void journalBrandsAreRequired;
