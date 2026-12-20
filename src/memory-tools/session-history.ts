/**
 * SJ-5b (SJ §2.4, SJ:665): `session_context: "history"` on the search tool.
 * Reads the journal of this session and of earlier sessions of the same h2a
 * role in the same tenant, workspace and worktree; a binding with no role
 * reads its own session only; another session counts once the host's
 * lifecycle says it has closed. Each match goes through the one disclosure
 * function of SJ-2c: another session's match reaches a reader that may not
 * see its text, or that needs D7/D8 screening this facet does not carry,
 * as a reference (digest, locator, lines) only. Writes nothing.
 */
import { createHash } from 'node:crypto';
import type { SessionFrontCommitV1 } from '../../engram-memory/dist/session-front-engine.js';
import type {
  SessionContextAmendmentV1,
  SessionContextGateVerdictV1,
  SessionContextQueryV1,
  SessionContextSelectorMatchV1,
  SessionContextWire,
  SessionHistoryMatchV1,
  Sha256Digest,
} from '../session-front-contracts.js';
import { decideSessionDisclosure } from '../session-context/disclosure.js';
import {
  deriveSessionContextSelectorId,
  evaluateSessionContextAmendment,
  isValidSessionContextSelectorId,
  projectSelectorWithheld,
} from '../session-context/gate.js';
import type { SessionContextBindingV1 } from './session-binding.js';

/** One journal event with committed turn text, as the host's journal holds it. */
export interface SessionHistoryEventV1 {
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly worktreeId: string;
  readonly sessionRef: string;
  /** The h2a role of the session that wrote it; absent for an unassigned session. */
  readonly roleRef?: string;
  /** Host lifecycle fact: the session that wrote it has closed. */
  readonly sessionClosed: boolean;
  readonly eventRecordId: string;
  readonly locator: string;
  readonly text: string;
}

/** The binding's tenant and workspace: the scope of both journal ports. */
export type SessionHistoryScopeV1 = { readonly tenantId: string; readonly workspaceId: string };

/** The journal facet: read-only by construction, it carries no write method. */
export interface SessionHistoryJournalV1 {
  readonly version: 1;
  /** Whether the workspace opted in to the journal; only a literal `true` enables reads. */
  journalEnabled(scope: SessionHistoryScopeV1): Promise<boolean>;
  readHistory(scope: SessionHistoryScopeV1): Promise<readonly SessionHistoryEventV1[]>;
}

export type SessionHistoryMatchWireV1 = SessionContextWire<SessionHistoryMatchV1>;

/** What the read tool calls: the two journal ports, each a separate step, then a pure, synchronous projection. */
export interface SessionHistorySearchV1 {
  journalEnabled(scope: SessionHistoryScopeV1): Promise<boolean>;
  readHistory(scope: SessionHistoryScopeV1): Promise<readonly SessionHistoryEventV1[]>;
  project(binding: SessionContextBindingV1, events: readonly SessionHistoryEventV1[], query: string, limit: number): readonly SessionHistoryMatchWireV1[];
}

const sha256 = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}` as const;

function inRights(event: SessionHistoryEventV1, binding: SessionContextBindingV1): boolean {
  if (event.tenantId !== binding.tenant_id || event.workspaceId !== binding.workspace_id || event.worktreeId !== binding.derived_worktree_id) return false;
  if (event.sessionRef === binding.session_pseudo_id) return true;
  return event.sessionClosed === true && binding.role_ref !== undefined && event.roleRef === binding.role_ref;
}

/** Filtering and disclosure of matched lines; throws when the disclosure decision refuses. */
function project(binding: SessionContextBindingV1, events: readonly SessionHistoryEventV1[], query: string, limit: number): SessionHistoryMatchWireV1[] {
  const matches: SessionHistoryMatchWireV1[] = [];
  for (const event of events) {
    if (!inRights(event, binding)) continue;
    const lines = event.text.split('\n');
    for (let index = 0; index < lines.length && matches.length < limit; index += 1) {
      const line = lines[index]!;
      if (!line.includes(query)) continue;
      const decision = decideSessionDisclosure({ transport: 'mcp_search', currentSessionPseudoId: binding.session_pseudo_id, sourceSessionPseudoId: event.sessionRef, binding });
      if (!decision.ok) throw new Error('session disclosure refused');
      const base = { event_record_id: event.eventRecordId, digest: sha256(line), locator: event.locator, line_start: index + 1, line_end: index + 1 };
      const text = decision.value.disclosure === 'text' && !decision.value.requiresExternalScreening;
      matches.push(text ? { ...base, disclosure: 'text', text: line } : { ...base, disclosure: 'reference' });
    }
  }
  return matches;
}

export function createSessionHistorySearchV1(journal: SessionHistoryJournalV1): SessionHistorySearchV1 {
  return { journalEnabled: scope => journal.journalEnabled(scope), readHistory: scope => journal.readHistory(scope), project };
}

/** Project committed session-front events (turn text only) into history events; the host names each session's role and lifecycle. */
export function sessionHistoryEventsFromCommitsV1(commits: readonly SessionFrontCommitV1[], sessions: Readonly<Record<string, { readonly roleRef?: string; readonly closed: boolean }>>): SessionHistoryEventV1[] {
  const events: SessionHistoryEventV1[] = [];
  for (const commit of commits) {
    if (commit.kind !== 'event' || commit.turnText === undefined) continue;
    const facts = Object.hasOwn(sessions, commit.event.sessionRef) ? sessions[commit.event.sessionRef] : undefined, roleRef = facts?.roleRef;
    events.push({
      tenantId: commit.scope.tenantId, workspaceId: commit.scope.workspaceId, worktreeId: commit.event.worktreeId,
      sessionRef: commit.event.sessionRef, ...(roleRef === undefined ? {} : { roleRef }), sessionClosed: facts?.closed === true,
      eventRecordId: commit.receipt.eventRecordId, locator: `entry:${commit.turnText.citation.entryId}`, text: commit.turnText.text,
    });
  }
  return events;
}

const toWire = <T>(value: T): SessionContextWire<T> => {
  if (Array.isArray(value)) return value.map(toWire) as SessionContextWire<T>;
  if (value === null || typeof value !== 'object') return value as SessionContextWire<T>;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    out[key.replace(/[A-Z]/g, ch => `_${ch.toLowerCase()}`)] = toWire(entry);
  }
  return out as SessionContextWire<T>;
};

const emptyQueryForBinding = (b: SessionContextBindingV1): SessionContextQueryV1 => ({
  schemaVersion: 'engram.session-context-query/v1', queryId: 'query_pending', version: 1, digest: `sha256:${'0'.repeat(64)}` as Sha256Digest,
  tenantId: b.tenant_id, workspaceId: b.workspace_id, derivedWorktreeId: b.derived_worktree_id,
  ...(b.role_ref === undefined ? {} : { roleRef: b.role_ref }), ...(b.mandate_digest === undefined ? {} : { mandateDigest: b.mandate_digest }),
  trackScope: [], ontologies: [], pinnedEventRecordIds: [], selectors: [],
});

/** Project a session context query to snake_case wire form, withholding text selectors through SJ-2c disclosure. */
export function projectSessionContextQueryWireV1(
  binding: SessionContextBindingV1,
  query: SessionContextQueryV1,
  selectorSessions?: Readonly<Record<string, string>>,
): SessionContextWire<SessionContextQueryV1> {
  const selectors = query.selectors.map(selector => {
    if (selector.match.kind !== 'text') return selector;
    const source = selectorSessions !== undefined && Object.hasOwn(selectorSessions, selector.selectorId) ? selectorSessions[selector.selectorId] : undefined;
    const decision = decideSessionDisclosure({ transport: 'mcp_search', currentSessionPseudoId: binding.session_pseudo_id, ...(source === undefined ? {} : { sourceSessionPseudoId: source }), binding });
    if (!decision.ok) throw new Error('session disclosure refused');
    return decision.value.disclosure === 'text' && !decision.value.requiresExternalScreening ? selector : projectSelectorWithheld(selector);
  });
  return toWire({ ...query, selectors });
}

export interface SessionContextAskInputV1 {
  readonly binding: SessionContextBindingV1; readonly query?: SessionContextQueryV1; readonly journalEnabled: boolean;
  readonly op: 'keep' | 'drop'; readonly queryText: string; readonly match?: SessionContextSelectorMatchV1;
  readonly maxSelectors?: number; readonly selectorSessions?: Readonly<Record<string, string>>;
}

export interface SessionContextAskResultV1 {
  readonly session_context_query?: SessionContextWire<SessionContextQueryV1>;
  readonly session_context_amendment?: SessionContextWire<SessionContextAmendmentV1>;
  readonly session_context_verdict: SessionContextWire<SessionContextGateVerdictV1>;
}

/** Pure SJ-6b ask projection (SJ §2.4, SJ:667): evaluates the SJ-6a gate without writing to any store. */
export function askSessionContextV1(input: SessionContextAskInputV1): SessionContextAskResultV1 {
  if (input.op === 'drop' && input.match !== undefined) throw new Error('INVALID_SCHEMA: drop amendment must not carry a match');
  if (input.op === 'keep' && input.match !== undefined && input.match.kind === 'withheld') throw new Error('INVALID_SCHEMA: withheld match is not accepted as input');
  if (input.op !== 'keep' && input.op !== 'drop') throw new Error('INVALID_SCHEMA: invalid session context op');
  const basedOnVersion = input.query === undefined ? 0 : input.query.version;
  let amendment: SessionContextAmendmentV1;
  if (input.op === 'keep') {
    const match = (input.match ?? { kind: 'text', text: input.queryText }) as Exclude<SessionContextSelectorMatchV1, { readonly kind: 'withheld' }>;
    try { deriveSessionContextSelectorId(match); } catch { throw new Error('INVALID_SCHEMA: invalid selector match'); }
    amendment = { op: 'keep', by: 'agent', sourceEventRecordIds: [], basedOnVersion, match };
  } else {
    const selectorId = isValidSessionContextSelectorId(input.queryText) ? input.queryText : deriveSessionContextSelectorId({ kind: 'text', text: input.queryText });
    amendment = { op: 'drop', by: 'agent', sourceEventRecordIds: [], basedOnVersion, selectorId };
  }
  const { verdict } = evaluateSessionContextAmendment(input.query ?? emptyQueryForBinding(input.binding), amendment, {
    journalEnabled: input.journalEnabled === true,
    ...(input.maxSelectors === undefined ? {} : { maxSelectors: input.maxSelectors }),
  });
  if (input.journalEnabled !== true) return { session_context_verdict: toWire(verdict) };
  return {
    ...(input.query === undefined ? {} : { session_context_query: projectSessionContextQueryWireV1(input.binding, input.query, input.selectorSessions) }),
    session_context_amendment: toWire(amendment),
    session_context_verdict: toWire(verdict),
  };
}
