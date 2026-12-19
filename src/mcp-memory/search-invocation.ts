/**
 * SJ-5b: the provider's search prefix and the access, validation and dispatch
 * helpers it shares with get and the writes. Host auth → access decision →
 * `validate` → stop → `prepare` → stop → facade entry. Host auth refusals are
 * the trusted-context protocol refusal and any access refusal is
 * `UNAUTHORIZED`, whatever the abort signal or the deadline; the first stop
 * runs after `validate`, so its `INVALID_SCHEMA` wins over a pre-abort.
 */
import { MemoryTrustedContextError, type MemoryToolName, type SessionContextBindingV1, type StpConnectorContext } from '@sentropic/mcp-platform/memory';
import { MemoryDispatchRefusal, type CompiledMemoryDispatch } from '@sentropic/mcp-broker/memory';
import type { AuthorizationContextV1 } from '../../engram-memory/dist/contracts/index.js';
import type { H2AMandateEnvelope } from '../metamodel-contracts.js';
import type { MemoryAccessAuthenticationV1, PublicMemoryErrorCode, ToolFailureV1 } from '../mcp/memory/contracts.js';
import type { MemoryAccessBoundaryV1 } from './provider.js';
import { mapNeutralMemoryErrorToPublic } from '../mcp/memory/errors.js';
import { isValidOpaqueRef, isValidSha256Digest } from '../mcp/memory/schemas.js';
import type { MemoryReadHostV1, MemoryReadInvocationV1 } from '../memory-tools/reads.js';
import type { MemoryWriteInvocationV1 } from '../memory-tools/writes.js';
import { stopCode } from '../memory-tools/read-steps.js';
import type { SearchStep } from '../memory-tools/search-pipeline.js';

type Binding = NonNullable<StpConnectorContext['memory']>['binding'];
type Clock = MemoryReadHostV1['clock'];
export type SearchPrefix = (enter: (ctx: MemoryReadInvocationV1) => SearchStep) => SearchStep;
export type MemorySelectionV1 = ReturnType<CompiledMemoryDispatch['select']>;
/** A check between two validation steps (get and the writes re-read the abort signal there). */
export type Between = (auditId: string) => ToolFailureV1 | undefined;
const tool = 'engram_memory_search';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
export const toolFailure = (name: MemoryToolName, auditId: string, code: PublicMemoryErrorCode) =>
  mapNeutralMemoryErrorToPublic({ tool: name, auditId, code, invocationAuthorized: false }).structuredContent as ToolFailureV1;
const searchFailure = (auditId: string, code: PublicMemoryErrorCode) => toolFailure(tool, auditId, code);

export function mandateCoversBinding(mandate: H2AMandateEnvelope, binding: Binding, clock: Clock): boolean {
  if (!isRecord(mandate) || !isNonEmptyString(mandate.mandateId) || !isValidOpaqueRef(mandate.instance) ||
      (mandate.instance !== binding.agent_id && mandate.instance !== binding.connector_instance_ref) ||
      !isValidOpaqueRef(mandate.scope) || mandate.scope !== binding.scope_ref ||
      !Array.isArray(mandate.rights) || !Array.from(mandate.rights).every(isNonEmptyString) ||
      !isValidSha256Digest(mandate.envelopeDigest) ||
      !Array.isArray(mandate.signatures) || mandate.signatures.length === 0 ||
      !Array.from(mandate.signatures).every((signature) => isRecord(signature) &&
        isNonEmptyString(signature.by) && isNonEmptyString(signature.alg) && isNonEmptyString(signature.value))) {
    return false;
  }
  return mandate.expiresAt === undefined ||
    (isNonEmptyString(mandate.expiresAt) && Date.parse(mandate.expiresAt) > Date.parse(clock.now()));
}

/** One lazy `now()` sample shared by `mandateCoversBinding` and the first prefix stop; later stops sample afresh. */
export function mandateClock(clock: Clock): Clock {
  let sample: ReturnType<Clock['now']> | undefined;
  return { now: () => (sample ??= clock.now()) };
}

/** STEP 2's read authentication invocation, from the write-shaped one built from the verified binding only. */
export function readAuthInvocation(auth: MemoryWriteInvocationV1, policyEpoch: string, policyId: string): MemoryReadInvocationV1 {
  const { connector_instance_ref, transport_attachment_ref: _attachment, ...common } = auth;
  return { ...common, connector_instance_id: connector_instance_ref, policy_id: policyId, policy_version: policyEpoch, authorization_epoch: policyEpoch };
}

/** The boundary and the bound ids an access decision needs. */
export const accessReady = (boundary: MemoryAccessBoundaryV1 | undefined, ids: Binding): boundary is MemoryAccessBoundaryV1 =>
  boundary !== undefined && isValidOpaqueRef(ids.scope_ref) && isValidOpaqueRef(ids.agent_id) && isValidOpaqueRef(ids.connector_instance_ref);

/** The allow decision on an access authentication: `false`, or the verified mandate. Reads need the workspace or `memory:read`; a write needs `writeRight`. A throw is a refusal too. */
export function accessAllows(access: MemoryAccessAuthenticationV1 | undefined, ids: Binding, clock: Clock, writeRight?: string): false | { mandate: H2AMandateEnvelope | undefined } {
  if (access?.hasMemoryIdentity !== true || !isValidOpaqueRef(access.workspaceScopeRef)) return false;
  const mandate = access.verifiedMandate;
  if (mandate !== undefined && !mandateCoversBinding(mandate, ids, clock)) return false;
  const allowed = writeRight === undefined
    ? access.workspaceScopeRef === ids.scope_ref || mandate?.rights.includes('memory:read') === true
    : mandate?.rights.includes(writeRight) === true;
  return allowed && { mandate };
}


/** What dispatch selection and the read invocation need from one request. */
export interface MemorySelectionRequestV1 {
  readonly dispatch: CompiledMemoryDispatch; readonly verified: StpConnectorContext; readonly tool: MemoryToolName; readonly purposeRef: unknown;
  readonly key: string | undefined; readonly elicitationRef: string | undefined; readonly sourceId: string; readonly generation: string;
  readonly profileMode: 'v1' | 'v2'; readonly policyId: string;
}

/**
 * STEPS 3-4 in main's order: a missing purpose and a malformed envelope
 * idempotency key are argument failures on the verified audit id; every
 * other selection refusal throws. Then `between`, then the closed schema.
 */
export function validateInvocation(s: MemorySelectionRequestV1, closed: () => boolean, between?: Between): ToolFailureV1 | MemorySelectionV1 {
  if (!isNonEmptyString(s.purposeRef)) return toolFailure(s.tool, s.verified.auditId, 'INVALID_SCHEMA');
  let selected: MemorySelectionV1;
  try {
    selected = s.dispatch.select({
      toolName: s.tool, ctx: s.verified, purposeRef: s.purposeRef, ...(s.key !== undefined ? { idempotencyKey: s.key } : {}),
      ...(s.elicitationRef !== undefined ? { elicitationRef: s.elicitationRef } : {}),
      expectedPrincipalSub: s.verified.principal.sub, expectedTenantRef: s.verified.tenantRef, expectedSourceId: s.sourceId, expectedGeneration: s.generation,
    });
  } catch (error) {
    if (error instanceof MemoryDispatchRefusal && error.refusalCode === 'source_binding_mismatch' && /envelope idempotency key/i.test(error.message)) return toolFailure(s.tool, s.verified.auditId, 'INVALID_SCHEMA');
    throw error;
  }
  return between?.(selected.auditRef) ?? (closed() ? selected : toolFailure(s.tool, selected.auditRef, 'INVALID_SCHEMA'));
}

/**
 * STEPS 5-6 after the caller's purpose check: reads under a stronger gate are
 * refused closed, then `between`, then a conflicting envelope key; else the
 * read invocation, carrying the `v2` projection's session binding (SJ-5c t5).
 */
export function prepareInvocation(s: MemorySelectionRequestV1, selected: MemorySelectionV1, inputKey: string | undefined, read: boolean, between?: Between): ToolFailureV1 | MemoryReadInvocationV1 {
  const { projection, auditRef: auditId } = selected, boundKey = projection.envelope_bindings.idempotency_key;
  if (selected.selection.confirmationRequired && read) return toolFailure(s.tool, auditId, 'gate_failed');
  const failed = between?.(auditId) ?? (inputKey !== undefined && boundKey !== undefined && inputKey !== boundKey ? toolFailure(s.tool, auditId, 'DIGEST_CONFLICT') : undefined);
  if (failed) return failed;
  const session = s.profileMode === 'v2' ? (projection as { readonly session_binding?: SessionContextBindingV1 }).session_binding : undefined;
  return {
    auditId, authorization: projection.neutral_authorization as AuthorizationContextV1, scope_ref: projection.neutral_scope_ref, store_id: projection.trusted_context.store_id,
    principal_namespace: projection.neutral_principal.principal_namespace, principal_id: projection.neutral_principal.principal_id, tenant_id: projection.neutral_principal.tenant_id,
    connector_instance_id: projection.routing_provenance.connector_instance_ref, agent_id: projection.agent_id, session_id: projection.session_attachment.logical_session_ref,
    generation: projection.routing_provenance.active_generation, policy_id: s.policyId, policy_version: projection.routing_provenance.policy_epoch,
    authorization_epoch: projection.trusted_context.policy_epoch ?? projection.routing_provenance.policy_epoch, deadline_at: projection.lifecycle_binding.deadline_at,
    ...(session !== undefined ? { session_binding: session } : {}),
  };
}

/**
 * `validate`: missing purpose → dispatch selection (typed refusals throw) → key
 * mapping → schema, in main's order, giving a failure or the selection's audit
 * id. `prepare`: purpose mismatch (throws) → `gate_failed` → `DIGEST_CONFLICT` →
 * the read invocation.
 */
export function providerSearchPrefix(verified: StpConnectorContext, deps: {
  readonly readHost: MemoryReadHostV1; readonly accessBoundary: MemoryAccessBoundaryV1 | undefined; readonly authInvocation: () => MemoryReadInvocationV1;
}, signal: AbortSignal | undefined, validate: () => ToolFailureV1 | MemorySelectionV1, prepare: (selected: MemorySelectionV1) => MemoryReadInvocationV1 | ToolFailureV1): SearchPrefix {
  const { readHost, accessBoundary } = deps, ids = verified.memory!.binding, clock = mandateClock(readHost.clock);
  const refused = (): SearchStep => ({ done: searchFailure(verified.auditId, 'UNAUTHORIZED') });
  const untrusted = (): never => { throw new MemoryTrustedContextError(); };
  const stop = (auditId: string, from: Clock) => () => { const code = stopCode(signal, () => from.now(), ids.deadline_at ?? ''); return code && searchFailure(auditId, code); };
  return enter => {
    const allowed = (): SearchStep => {
      const valid = validate();
      if ('ok' in valid) return { done: valid };
      return { stop: stop(valid.auditRef, clock), then: () => {
        const ctx = prepare(valid);
        return 'ok' in ctx ? { done: ctx } : { stop: stop(valid.auditRef, readHost.clock), then: () => enter(ctx) };
      } };
    };
    const access = (boundary: MemoryAccessBoundaryV1): SearchStep => ({
      port: async () => boundary.authenticate(verified, tool), ok: (granted: MemoryAccessAuthenticationV1) => (accessAllows(granted, ids, clock) ? { then: allowed } : refused()), fail: refused,
    });
    return {
      port: () => readHost.authenticate(structuredClone(deps.authInvocation()), tool), fail: untrusted,
      ok: authenticated => (authenticated !== true ? untrusted() : accessReady(accessBoundary, ids) ? access(accessBoundary) : refused()),
    };
  };
}
