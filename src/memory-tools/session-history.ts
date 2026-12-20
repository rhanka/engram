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
import type { SessionContextWire, SessionHistoryMatchV1 } from '../session-front-contracts.js';
import { decideSessionDisclosure } from '../session-context/disclosure.js';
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
