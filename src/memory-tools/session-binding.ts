/**
 * Option B local session-binding shape (SJ-5c).
 *
 * Structural mirror of the platform `SessionContextBindingV1`
 * (`@sentropic/mcp-platform/memory`, `dist/memory/frozen-context.d.ts`):
 * the host-verified caller/reader facts carried on a `v2` read invocation.
 * It lives here — with zero imports — so the packed in-process entry
 * (`src/memory-tools/index.ts`) never names the MCP platform package, not
 * even in its bundled declarations (see
 * `tests/memory-mcp-l1-packed.test.ts`). The MCP side (`src/mcp-memory/…`)
 * keeps using the platform type; assigning it into `MemoryReadInvocationV1`
 * below fails the build if this mirror drifts.
 */
export type SessionBindingDigestV1 = `sha256:${string}`;

export interface SessionContextBindingV1 {
  readonly tenant_id: string;
  readonly workspace_id: string;
  readonly derived_worktree_id: string;
  readonly session_pseudo_id: string;
  readonly role_ref?: string;
  readonly mandate_digest?: SessionBindingDigestV1;
  readonly reader_model_ref?: string;
  readonly reader_is_local: boolean;
  readonly reader_content_authorized: boolean;
  readonly content_policy_digest?: SessionBindingDigestV1;
}
