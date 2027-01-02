import type { OntologyProfile } from "../../../src/types.js";
import type { OntologyRecord, Pin } from "../../../src/ontology-guardian/types.js";
import { OPENERP_RELATION_ENDPOINTS } from "../../../src/ontology-guardian/openerp-profile.js";

/**
 * §6(b) FX-OP-09 tier-N successor fixture: removes references/onDelete from
 * the quote_handoffs.opportunity_id column and its matching relation (145
 * relations), assigns version 2. Isolated mutation of cloned values, not a
 * change to the pinned source.
 */
export function buildOpenerpSuccessorV2(): OntologyProfile {
  const node_types: Record<string, Record<string, never>> = {};
  for (const e of OPENERP_SUCCESSOR_NODE_IDS) node_types[e] = {};
  const relation_types: Record<string, { source: string; target: string }> = {};
  for (const r of OPENERP_RELATION_ENDPOINTS) {
    if (r.key === "quote_handoffs.opportunity_id") continue;
    relation_types[r.key] = { source: r.from, target: r.to };
  }
  return { id: "openerp", version: "2", default_language: "en", node_types: node_types as never, relation_types: relation_types as never };
}

const OPENERP_SUCCESSOR_NODE_IDS: readonly string[] = [
  "organizations",
  "tenant_settings",
  "users",
  "teams",
  "roles",
  "permission_grants",
  "audit_events",
  "file_objects",
  "comments",
  "notifications",
  "domain_events",
  "user_identities",
  "organization_members",
  "fx_rate_snapshots",
  "timeline_entries",
  "approval_requests",
  "idempotency_records",
  "translation_keys",
  "jobs",
  "passkey_credentials",
  "passkey_challenges",
  "agent_definitions",
  "agent_runs",
  "policy_decisions",
  "tool_calls",
  "supervision_requests",
  "companies",
  "contacts",
  "pipeline_stages",
  "opportunities",
  "leads",
  "projects",
  "project_tasks",
  "time_entries",
  "rates",
  "assignments",
  "invoice_proposals",
  "invoice_proposal_lines",
  "invoices",
  "invoice_lines",
  "payments",
  "tax_categories",
  "tax_rate_versions",
  "accounts",
  "journal_entries",
  "journal_entry_lines",
  "quote_handoffs",
  "recurring_billing_schedules",
  "saved_views",
  "report_definitions",
  "report_runs",
  "dashboards",
  "dashboard_widgets",
  "scheduled_deliveries",
  "delivery_runs",
  "workflow_definitions",
  "workflow_runs",
  "webhook_endpoints",
  "webhook_deliveries",
  "openerp_sessions",
  "oidc_state",
  "email_sends",
  "bank_accounts",
  "bank_transactions",
  "reconciliation_links",
  "auth_email_verifications",
  "auth_pending_tenant_selections",
];

/** §6(b) expected successor triple (Node-computed, never adjusted to fit code). */
export const SUCCESSOR_V2_DIGESTS = {
  contentDigest: "da41330ae7318fc723982e7a0e855376cef742a2431259d00b9ec0b8c3b81837",
  pinsDigest: "2dd66ac77bca68a8bc12b49b45b9aba2ec64cc3121b3e9f1b729357ffa496166",
  resultDigest: "df3e2bdcfe945e725cd83ae838c4fd89ba7eb515058cd6e7022a38f412db8a09",
} as const;

/** §6(b) version-only control triple ([ONT] unchanged, N1 version + Pin at 2). */
export const VERSION_ONLY_V2_DIGESTS = {
  contentDigest: "5b8137063525c84e2662ec1e350233298e9fab7d0615c428bf24728d911228e0",
  pinsDigest: "cb4732603161a4a1b9c834790f9ea313d780a25c96f73903d9a85bd6e317e256",
  resultDigest: "2513c3dcfc0de54b968d5f602b103cd1f7a682de13669f9d744e78e202123a96",
} as const;

export const SUCCESSOR_V2_PIN: Pin = {
  id: "openerp",
  version: "2",
  contentDigest: SUCCESSOR_V2_DIGESTS.contentDigest,
};

/** Draft record for the tier-N successor (admission path §1.5, corpus still absent). */
export const RECORD_OPENERP_V2_SUCCESSOR: OntologyRecord = {
  namespace: "openerp",
  id: "openerp",
  version: "2",
  owner: "openerp",
  lifecycle: "draft",
  completeness: "complete",
  visibility: "public",
  profileShape: "engram-profile",
  artifactKind: "profile",
  profileRef: { canonicalRef: "openerp@2", contentDigest: SUCCESSOR_V2_DIGESTS.contentDigest },
  digests: {
    contentDigest: SUCCESSOR_V2_DIGESTS.contentDigest,
    pinsDigest: SUCCESSOR_V2_DIGESTS.pinsDigest,
    resultEvidence: { evidenceState: "resolved", digest: SUCCESSOR_V2_DIGESTS.resultDigest },
  },
  lineage: {
    parents: [],
    mappings: ["openerp-open-standards@1", "openerp-odoo@1", "openerp-sap@1"],
    migrations: [],
  },
  consumers: [],
};
