/** SJ-5b: pagination, recall-request and page-comparison helpers of the search pipeline, extracted unchanged from `reads.ts`. */
import { receiptDigest } from '../../engram-memory/dist/digests.js';
import type { RecallPacketV3 } from '../../engram-memory/dist/contracts/index.js';
import { DEFAULT_RECALL_CAPABILITY_POLICY, type SearchInputV1 } from '../mcp/memory/contracts.js';
import { createToolSuccessEnvelope } from '../mcp/memory/errors.js';
import type { MemoryReadInvocationV1, MemoryReadPageStateV1 } from './reads.js';

export const PAGE_HANDLE = /^page_[0-9a-f]{48}$/;
export const IDENTITY_REFS = ['scope_ref', 'store_id', 'principal_namespace', 'principal_id', 'tenant_id', 'connector_instance_id', 'agent_id', 'session_id', 'policy_id', 'policy_version'] as const;
export const jsonSize = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');

export function pageBinding(ctx: MemoryReadInvocationV1, input: SearchInputV1): string {
  const identity = Object.fromEntries([...IDENTITY_REFS, 'generation', 'authorization_epoch'].map(k => [k, ctx[k as keyof MemoryReadInvocationV1]]));
  return receiptDigest('memory-page-binding', { identity, query_utf8: [...new TextEncoder().encode(input.query)], purpose_ref: input.purpose_ref, limit: input.limit ?? 10, max_packet_bytes: input.max_packet_bytes ?? 65536, capability_policy: input.capability_policy ?? DEFAULT_RECALL_CAPABILITY_POLICY });
}

export function recallRequest(ctx: MemoryReadInvocationV1, arg: SearchInputV1, state: MemoryReadPageStateV1 | undefined) {
  const limit = arg.limit ?? 10, max_packet_bytes = arg.max_packet_bytes ?? 65536;
  const envelopeOverhead = jsonSize(createToolSuccessEnvelope({}, ctx.auditId).structuredContent) - jsonSize({});
  return {
    query: arg.query, purpose_ref: arg.purpose_ref, authorization: ctx.authorization,
    capability_policy: arg.capability_policy ?? DEFAULT_RECALL_CAPABILITY_POLICY,
    // M2 lines 240/384: budget the whole envelope. response_digest adds
    // two bytes over packet_digest; the host handle is shorter than its cursor.
    budgets: { max_candidates: 2000, max_results: limit, max_packet_bytes: max_packet_bytes - envelopeOverhead - 2, deadline_at: ctx.deadline_at },
    page: { size: limit, ...(state ? { cursor: state.internal_engine_cursor } : {}) },
  };
}

/** The handle state of a first-page packet. */
export const pageState = (binding_digest: string, packet: RecallPacketV3): MemoryReadPageStateV1 => ({ binding_digest, internal_engine_cursor: packet.next_page_cursor!, selected_profile: packet.rank_receipt.profile, profile_version: packet.rank_receipt.profile_version, valid_as_of: packet.rank_receipt.valid_as_of, system_as_of: packet.rank_receipt.system_as_of });

/** A continued page must keep the pins of the page that issued its handle. */
export const keepsPins = (state: MemoryReadPageStateV1, packet: RecallPacketV3) =>
  packet.rank_receipt.profile === state.selected_profile && packet.rank_receipt.profile_version === state.profile_version && packet.rank_receipt.valid_as_of === state.valid_as_of && packet.rank_receipt.system_as_of === state.system_as_of;

/** The pinned re-recall must equal the first recall. */
export const samePage = (first: RecallPacketV3, final: RecallPacketV3) =>
  final.next_page_cursor === first.next_page_cursor && final.rank_receipt.snapshot_digest === first.rank_receipt.snapshot_digest && JSON.stringify(final.records) === JSON.stringify(first.records);
