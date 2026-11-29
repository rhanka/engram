import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import {
  createConfidentialityDenyListV1,
  hashConfidentialTermV1,
  PII_CATEGORY_RULES_V1,
} from "../engram-memory/dist/privacy/deny-list.js";
import {
  OWNER_VISIBLE_FIELD_NAMES,
  serializeH2aHarnessOverlay,
  serializeProjectPrSlice,
  type GenericAutonomyPolicyOverlay,
  type H2aTemplateRef,
  type LiveRegistryTrackRecord,
  type SnapshotReportRow,
} from "../src/lineage-registry/projection.js";
import {
  LINEAGE_REGISTRATION_RIGHTS,
  openLineageRegistryStore,
  type H2AWireMandateEnvelope,
  type LineageRegistryStore,
} from "../src/lineage-registry/store.js";
import {
  createVerdictLedger,
  MAX_DEPTH,
  MAX_SIZE,
  MAX_TEXT,
  TRACK_VERDICT_REVIEW_STATUS_BIJECTION,
  VERDICT_LEDGER_DIAGNOSTIC_CODES,
  type TrackTemplateRef,
  type VerdictLedger,
} from "../src/lineage-registry/verdict-ledger.js";
import type { Sha256Digest } from "../src/metamodel-contracts.js";
import type { MetamodelTemplateDocument } from "../src/metamodel/types.js";

const NOW = "2026-05-01T10:00:00.000Z";
const EXPIRES = "2026-06-01T10:00:00.000Z";
const WORKTREE_ID = `wt:${"1".repeat(64)}`;
const BASE_SHA = "1111111111111111111111111111111111111111";
const HEAD_SHA = "2222222222222222222222222222222222222222";
const ULID_1 = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const ULID_2 = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
const ULID_3 = "01ARZ3NDEKTSV4RRFFQ69G5FAX";
const ULID_4 = "01ARZ3NDEKTSV4RRFFQ69G5FAY";
const ULID_5 = "01ARZ3NDEKTSV4RRFFQ69G5FAZ";

// Deterministic Ed25519 key from fixed 32-byte seed (zero random bytes).
const SIGNER_PRIV = createPrivateKey({
  key: Buffer.from(
    "302e020100300506032b657004220420000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "hex",
  ),
  format: "der",
  type: "pkcs8",
});
const SIGNER_PUB_PEM = createPublicKey(SIGNER_PRIV).export({ type: "spki", format: "pem" }).toString();

const tempDirs: string[] = [];
function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "engram-lot05-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
}, 60_000);

function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${jcs(v)}`).join(",")}}`;
}

const sha256HexRaw = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const sha256 = (bytes: string): Sha256Digest => `sha256:${sha256HexRaw(bytes)}`;
const diagSites = (
  res: { readonly diagnostics?: ReadonlyArray<{ readonly code: string; readonly path: string }> },
): string[] => (res.diagnostics ?? []).map((d) => `${d.code}@${d.path}`);

function makeSignedMandate(right: string): {
  readonly wireEnvelope: H2AWireMandateEnvelope;
  readonly envelopeDigest: Sha256Digest;
} {
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: `env:${right}`,
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: "h2a:principal", role: "PRINCIPAL", scope: "scope:ws" },
    body: {
      kind: "MANDATE",
      id: `mandate:${right}`,
      instance: "publisher:1",
      role: "AGENTS",
      scope: "scope:ws",
      rights: [right],
      expiresAt: EXPIRES,
    },
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), SIGNER_PRIV).toString("base64");
  return {
    wireEnvelope: {
      ...unsigned,
      signatures: [{ by: "key:principal", alg: "ed25519", value: sig }],
    } as unknown as H2AWireMandateEnvelope,
    envelopeDigest: sha256(bytes),
  };
}

async function openTestRegistry(): Promise<LineageRegistryStore> {
  const res = await openLineageRegistryStore({
    clock: { now: () => NOW },
    trustRoot: { resolvePublicKey: (id: string) => (id === "key:principal" ? { publicKeyPem: SIGNER_PUB_PEM } : null) },
  });
  if (!res.ok) throw new Error("Failed to open test registry");
  return res.store;
}

function writeOntologyYaml(dir: string, ref: TrackTemplateRef): void {
  const yaml = [
    "profile:",
    `  lineage: ${ref.lineage}`,
    `  templateId: ${ref.templateId}`,
    `  templateVersion: "${ref.templateVersion}"`,
    `  templateDigestSha256: "${ref.templateDigestSha256}"`,
    "",
  ].join("\n");
  writeFileSync(join(dir, "track.ontology.yaml"), yaml, "utf8");
}

const REQUIRED_REPORT_SECTIONS = [
  "baseline",
  "report.buckets",
  "report.decisions",
  "report.wpTree",
  "wpTotals",
  "coverage",
  "directives",
  "directivesProjection",
  "recentEvents",
  "recentEventsProjection",
] as const;
const ALL_REPORT_SECTIONS = [
  ...REQUIRED_REPORT_SECTIONS.slice(0, 4),
  "report.outsideRollup",
  ...REQUIRED_REPORT_SECTIONS.slice(4),
] as const;

function makeTrackTemplateV1(options?: {
  readonly id?: string;
  readonly singleProjection?: boolean;
  readonly reportSections?: readonly string[];
  readonly collidingPaths?: boolean;
  readonly eventTypes?: readonly string[];
}): MetamodelTemplateDocument {
  const envelope = {
    core_fields: ["id", "type", "aggregate", "aggregateId", "at", "by", "payload"] as const,
    optional_core_fields: ["prov", "clientToken", "cmdId", "cmd"] as const,
    frame_fields: ["seq", "prevHash", "contentHash"] as const,
  };
  const journal = {
    relative_path_template: ".track/events.jsonl",
    format: "track-events-jsonl/v1" as const,
    forbid_header_lines: true as const,
    aggregates: ["workspace", "item", "decision"],
    event_types: options?.eventTypes ?? ["workspace.ontology-bound", "item.created", "decision.recorded"],
    order_by: ["stream_seq"] as const,
    frame_integrity: "positional-prevhash-and-aggregate-seq" as const,
    envelope_contract: envelope,
  };
  const ownerInputs = {
    required_folded_collections: ["items", "decisions"],
    required_event_stream_lookbacks: ["item.created"],
    options_fields: ["baselineCommit", "workspace", "now", "policy"],
    confidentiality_policy_contract: "track-owner-table-policy/v1" as const,
  };
  const stateSlice = {
    kind: "track-pr-slice" as const,
    content_mode: "both" as const,
    root_dir: ".track" as const,
    event_journal: journal,
    head_anchor: { relative_path_template: ".track/head.json", format: "track-head/v1" as const },
    state_snapshot: {
      relative_path_template: options?.collidingPaths ? ".track/head.json" : ".track/state.snapshot.json",
      schema: "track.state-snapshot/v1" as const,
      include_collections: ["items", "decisions"],
      status_vocabulary: ["on-track", "waiting", "done"],
      stage_vocabulary: ["scoped", "in-implementation", "closed"],
      remaining_work_realizations: ["to-do", "in-progress"],
    },
    owner_table_inputs: ownerInputs,
    link_fingerprint_sidecar: {
      relative_path_template: ".track/engram-link.json",
      schema: "engram.track-pr-link-fingerprint/v1" as const,
      hash_algorithm: "sha256-rfc8785" as const,
    },
  };
  const reportSlice = {
    ...stateSlice,
    state_snapshot: {
      ...stateSlice.state_snapshot,
      relative_path_template: ".track/report.snapshot.json",
      schema: "track.snapshot/v1" as const,
      ...(options?.reportSections === undefined ? {} : { report_sections: options.reportSections }),
    },
    link_fingerprint_sidecar: {
      ...stateSlice.link_fingerprint_sidecar,
      relative_path_template: ".track/report-link.json",
    },
  };
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "track",
    id: options?.id ?? "synth.track-domain",
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      WorkItem: {
        definition: "Synthetic tracked work item.",
        attributes: { title: { kind: "string", required: true } },
      },
    },
    file_projections: options?.singleProjection
      ? { state_slice: stateSlice }
      : {
          state_slice: stateSlice,
          report_slice: {
            ...reportSlice,
            state_snapshot: {
              ...reportSlice.state_snapshot,
              report_sections: options?.reportSections ?? [...ALL_REPORT_SECTIONS],
            },
          },
          report_required_only: {
            ...reportSlice,
            state_snapshot: {
              ...reportSlice.state_snapshot,
              relative_path_template: ".track/report.required.json",
              report_sections: [...REQUIRED_REPORT_SECTIONS],
            },
            link_fingerprint_sidecar: {
              ...stateSlice.link_fingerprint_sidecar,
              relative_path_template: ".track/report-required-link.json",
            },
          },
          report_default_sections: {
            ...reportSlice,
            state_snapshot: {
              ...reportSlice.state_snapshot,
              relative_path_template: ".track/report.default.json",
            },
            link_fingerprint_sidecar: {
              ...stateSlice.link_fingerprint_sidecar,
              relative_path_template: ".track/report-default-link.json",
            },
          },
          report_minimal: {
            ...reportSlice,
            state_snapshot: {
              ...reportSlice.state_snapshot,
              relative_path_template: ".track/report.minimal.json",
              report_sections: ["baseline", "report.buckets", "wpTotals", "coverage", "directives", "recentEvents"],
            },
            link_fingerprint_sidecar: {
              ...stateSlice.link_fingerprint_sidecar,
              relative_path_template: ".track/report-minimal-link.json",
            },
          },
        },
  };
}

function makeTrackTemplateV2(v1Digest: Sha256Digest): MetamodelTemplateDocument {
  const v1 = makeTrackTemplateV1();
  const stateV1 = v1.file_projections!.state_slice as Extract<
    NonNullable<MetamodelTemplateDocument["file_projections"]>[string],
    { readonly kind: "track-pr-slice" }
  >;
  const reportV1 = v1.file_projections!.report_slice as typeof stateV1;
  const journalV2 = {
    ...stateV1.event_journal,
    aggregates: [...stateV1.event_journal.aggregates, "milestone"],
    event_types: [...stateV1.event_journal.event_types, "milestone.created"],
  };
  return {
    ...v1,
    version: "2.0.0",
    parent_pin: { id: v1.id, version: v1.version, contentDigest: v1Digest.slice("sha256:".length) },
    node_types: {
      ...v1.node_types,
      Milestone: {
        definition: "Synthetic release milestone.",
        attributes: { label: { kind: "string", required: true } },
      },
    },
    file_projections: {
      state_slice: {
        ...stateV1,
        event_journal: journalV2,
        state_snapshot: {
          ...stateV1.state_snapshot,
          include_collections: ["items", "decisions", "milestones"],
          remaining_work_realizations: ["to-do", "in-progress", "in-verification"],
        },
      },
      report_slice: {
        ...reportV1,
        event_journal: journalV2,
        state_snapshot: {
          ...reportV1.state_snapshot,
          include_collections: ["items", "decisions", "milestones"],
          remaining_work_realizations: ["to-do", "in-progress", "in-verification"],
        },
      },
    },
  };
}

function makeH2aTemplate(options?: {
  readonly id?: string;
  readonly format?: "json" | "yaml";
  readonly collideLink?: boolean;
  readonly collideTiers?: boolean;
  readonly omitProofSources?: boolean;
  readonly omitCreateLevel?: boolean;
  readonly omitOverlayPrecedence?: boolean;
  readonly cyclicStages?: boolean;
}): MetamodelTemplateDocument {
  const format = options?.format ?? "json";
  const ext = format === "yaml" ? "yaml" : "json";
  const repoTpl = options?.collideLink
    ? ".h2a/engram-harness-link.json"
    : `.h2a/overlays/repo/harness-overlay.${ext}`;
  const wsTpl = options?.collideTiers ? repoTpl : `.h2a/overlays/workspaces/{workspaceId}/{memberId}.${ext}`;
  const sm = options?.cyclicStages
    ? {
        states: ["s1", "s2", "closed"],
        initial_state: "s1",
        terminal_states: ["closed"],
        transitions: [
          { from: ["s1"], to: ["s2"] },
          { from: ["s2"], to: ["s1"] },
          { from: ["s2"], to: ["closed"] },
        ],
      }
    : {
        states: ["scoped", "in-implementation", "verified", "closed"],
        initial_state: "scoped",
        terminal_states: ["closed"],
        transitions: [
          { from: ["scoped"], to: ["in-implementation"] },
          { from: ["in-implementation"], to: ["verified"] },
          { from: ["verified"], to: ["closed"] },
        ],
      };
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "h2a",
    id: options?.id ?? "synth.h2a-harness",
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      H2aOverlayRule: {
        definition: "Synthetic generic harness rule.",
        attributes: { summary: { kind: "string", required: true } },
        state_machine: sm,
      },
    },
    domain_policies: {
      levels: [
        { id: "task", rank: 1 },
        { id: "story", rank: 2 },
        { id: "epic", rank: 3 },
      ],
      autonomy_policy: {
        actor_classes: ["human", "agent", "automation"],
        max_autonomous_create_rank: 3,
        ...(options?.omitCreateLevel ? {} : { max_autonomous_create_level: "epic" }),
        autonomous_stage_ceiling_by_level: options?.cyclicStages
          ? { task: "s1", story: "s1" }
          : { task: "verified", story: "in-implementation" },
        mandated_act_operations: ["register-template"],
        ...(options?.omitProofSources ? {} : { mandated_act_proof_sources: ["ed25519-envelope", "signed-receipt"] }),
        own_act_human_operations: ["accept-release"],
        ...(options?.omitOverlayPrecedence ? {} : { overlay_precedence: "tighten-only" as const }),
      },
    },
    file_projections: {
      default_harness_overlay: {
        kind: "h2a-harness-overlay",
        root_dir: ".h2a",
        relative_path_template: repoTpl,
        relative_path_templates: {
          repo: repoTpl,
          workspace: wsTpl,
          worktree: `.h2a/overlays/worktrees/{worktreeSlug}.${ext}`,
        },
        precedence: "tighten-only",
        format,
        include_node_types: ["H2aOverlayRule"],
        order_by: ["entity_id"],
        projected_fields: ["entityId", "nodeType", "ruleKind", "summary"],
      },
    },
  };
}

async function registerDoc(
  store: LineageRegistryStore,
  doc: MetamodelTemplateDocument,
  txId: string,
): Promise<Sha256Digest> {
  const isTrack = doc.lineage === "track";
  const mandate = makeSignedMandate(isTrack ? LINEAGE_REGISTRATION_RIGHTS.track : LINEAGE_REGISTRATION_RIGHTS.h2a);
  const res = await store.registerTemplateVersion({
    template: doc,
    callerProvider: isTrack ? "sentropic.track" : "sentropic.h2a",
    provenance: { sourceRepo: "h2a", sourcePath: `templates/${doc.id}.yaml`, sourceRevision: "rev-1" },
    originTxId: txId,
    wireEnvelope: mandate.wireEnvelope,
    envelopeDigest: mandate.envelopeDigest,
  });
  if (res.status !== "accepted") throw new Error(`Registration failed: ${JSON.stringify(res.diagnostics)}`);
  return res.templateDigestSha256;
}

function acceptInLedger(ledger: VerdictLedger, recordId: string, ref: TrackTemplateRef, verdictId: string): void {
  const res = ledger.recordVerdict({
    verdictId,
    targetRecordId: recordId,
    gateScope: "project-domain",
    verdictAuthority: "track",
    origin: "track-analyst",
    engineKind: "rules-decision-engine",
    verdict: "allow",
    proposalDisposition: "accepted",
    appliedRuleIds: ["d1-bounded"],
    rationale: "accepted by track control",
    templateRef: ref,
  });
  if (!res.ok) throw new Error(`Verdict failed: ${JSON.stringify(res.diagnostics)}`);
}

function makeReportRow(
  id: string,
  title: string,
  bucket: SnapshotReportRow["bucket"],
  realization: string,
): SnapshotReportRow {
  return {
    id,
    title,
    kind: "task",
    workspace: "ws1",
    bucket,
    realization,
    acceptance: bucket === "DONE" ? "pass" : "unknown",
    detail: { acceptanceLabel: bucket === "DONE" ? "recette OK" : "recette non évaluée" },
  };
}

describe("Lot 0.5 template-driven projection and verdict ledger", () => {
  it("enforces Track bijection, order-independent Track/engram verdicts, Track rules and replay non-repair", () => {
    expect(TRACK_VERDICT_REVIEW_STATUS_BIJECTION).toEqual([
      { verdict: null, proposalDisposition: "stays-proposed", reviewStatus: "proposed", acceptedForProjection: false },
      {
        verdict: "allow",
        proposalDisposition: "accepted",
        reviewStatus: "recorded-bounded-type",
        acceptedForProjection: true,
      },
      {
        verdict: "flag-for-borne-review",
        proposalDisposition: "stays-proposed",
        reviewStatus: "promotion-draft-awaiting-third-party",
        acceptedForProjection: false,
      },
      {
        verdict: "flag-for-borne-review",
        proposalDisposition: "accepted",
        reviewStatus: "approved",
        acceptedForProjection: true,
      },
      { verdict: "block", proposalDisposition: "refused", reviewStatus: "rejected", acceptedForProjection: false },
    ]);
    expect(VERDICT_LEDGER_DIAGNOSTIC_CODES).toEqual([
      "MM_SYNTAX_NON_PLAIN_OBJECT",
      "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
      "MM_IDENTITY_MISSING_REQUIRED",
      "MM_VERSION_NOT_EXACT_SEMVER",
      "MM_DIGEST_MISMATCH",
      "VL_AUTHORITY_SCOPE_MISMATCH",
      "VL_INVALID_VERDICT_DISPOSITION_PAIR",
      "VL_TRACK_VERDICT_IMMUTABLE",
      "VL_DUPLICATE_VERDICT_ID_CONFLICT",
      "VL_CLOCK_INVALID",
    ]);

    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    const ref: TrackTemplateRef = {
      lineage: "track",
      templateId: "synth.track-domain",
      templateVersion: "1.0.0",
      templateDigestSha256: `sha256:${"b".repeat(64)}`,
    };
    const trackBase = {
      verdictId: "vt-1",
      targetRecordId: "r-1",
      gateScope: "project-domain" as const,
      verdictAuthority: "track" as const,
      origin: "track-analyst" as const,
      engineKind: "rules-decision-engine" as const,
      verdict: "allow" as const,
      proposalDisposition: "accepted" as const,
      appliedRuleIds: ["r1"],
      rationale: "ok",
      templateRef: ref,
    };
    const engBase = {
      verdictId: "ve-1",
      targetRecordId: "r-eng",
      gateScope: "metamodel-and-privacy" as const,
      verdictAuthority: "engram" as const,
      origin: "engram-front" as const,
      engineKind: "rules-decision-engine" as const,
      verdict: "allow" as const,
      proposalDisposition: "stays-proposed" as const,
      appliedRuleIds: ["d7"],
      rationale: "clean",
      metamodelVersion: "engram.metamodel/v1" as const,
    };

    // Unverified write stays proposed.
    expect(ledger.getEffectiveTrackStatus("r-unseen")).toEqual({
      ok: true,
      targetRecordId: "r-unseen",
      reviewStatus: "proposed",
      engramBlocked: false,
      acceptedForProjection: false,
      authoritativeTrackVerdict: null,
      engramVerdict: null,
      history: [],
    });

    // Symmetric authority/scope/field/bijection guards and closed schema (M6: no D1-only extra fields).
    const invalidVerdicts: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [{ ...trackBase, verdictAuthority: "engram" }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.verdictAuthority"],
      [{ ...engBase, verdictAuthority: "track" }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.verdictAuthority"],
      [{ ...trackBase, templateRef: undefined }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.templateRef"],
      [
        { ...trackBase, metamodelVersion: "engram.metamodel/v1" },
        "VL_AUTHORITY_SCOPE_MISMATCH@verdict.metamodelVersion",
      ],
      [{ ...engBase, metamodelVersion: undefined }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.metamodelVersion"],
      [{ ...engBase, templateRef: ref }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.templateRef"],
      [{ ...engBase, proposalDisposition: "accepted" }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@verdict"],
      [{ ...trackBase, proposalDisposition: "stays-proposed" }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@verdict"],
      [{ ...trackBase, authorId: "alice" }, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.authorId"],
      [{ ...trackBase, thirdPartyReviewerId: "bob" }, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.thirdPartyReviewerId"],
      [{ ...trackBase, supersedesVerdictId: "v-0" }, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.supersedesVerdictId"],
    ];
    for (const [payload, expectedSite] of invalidVerdicts) {
      const r = ledger.recordVerdict(payload);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual([expectedSite]);
    }

    // M6 & m-5 & N36: literal record expectations per verdict kind (never self-referential *.record).
    const draftIn = {
      ...trackBase,
      verdictId: "v-draft",
      targetRecordId: "r-promo",
      verdict: "flag-for-borne-review" as const,
      proposalDisposition: "stays-proposed" as const,
    };
    const litDraft = {
      ...draftIn,
      reviewStatus: "promotion-draft-awaiting-third-party",
      acceptedForProjection: false,
      recordedAtIso: NOW,
      verdictDigest: sha256(jcs(draftIn)),
    };
    expect(ledger.recordVerdict(draftIn)).toEqual({ ok: true, status: "recorded", record: litDraft });
    expect(ledger.recordVerdict(draftIn)).toEqual({ ok: true, status: "idempotent", record: litDraft });
    const dupConflict = ledger.recordVerdict({ ...draftIn, rationale: "tampered" });
    expect(dupConflict.ok).toBe(false);
    if (!dupConflict.ok) expect(diagSites(dupConflict)).toEqual(["VL_DUPLICATE_VERDICT_ID_CONFLICT@verdict.verdictId"]);

    const appIn = {
      ...trackBase,
      verdictId: "v-app",
      targetRecordId: "r-promo",
      verdict: "flag-for-borne-review" as const,
      proposalDisposition: "accepted" as const,
    };
    const litApp = {
      ...appIn,
      reviewStatus: "approved",
      acceptedForProjection: true,
      recordedAtIso: NOW,
      verdictDigest: sha256(jcs(appIn)),
    };
    expect(ledger.recordVerdict(appIn)).toEqual({ ok: true, status: "recorded", record: litApp });
    expect(ledger.getEffectiveTrackStatus("r-promo")).toEqual({
      ok: true,
      targetRecordId: "r-promo",
      reviewStatus: "approved",
      engramBlocked: false,
      acceptedForProjection: true,
      authoritativeTrackVerdict: litApp,
      engramVerdict: null,
      history: [litDraft, litApp],
    });
    const revIn = {
      ...trackBase,
      verdictId: "v-rev",
      targetRecordId: "r-promo",
      verdict: "block" as const,
      proposalDisposition: "refused" as const,
    };
    const litRev = {
      ...revIn,
      reviewStatus: "rejected",
      acceptedForProjection: false,
      recordedAtIso: NOW,
      verdictDigest: sha256(jcs(revIn)),
    };
    expect(ledger.recordVerdict(revIn)).toEqual({ ok: true, status: "recorded", record: litRev });
    expect(ledger.getEffectiveTrackStatus("r-promo")).toEqual({
      ok: true,
      targetRecordId: "r-promo",
      reviewStatus: "rejected",
      engramBlocked: false,
      acceptedForProjection: false,
      authoritativeTrackVerdict: litRev,
      engramVerdict: null,
      history: [litDraft, litApp, litRev],
    });

    // M5: arrival order of engram block vs Track allow gives identical eligibility & literal records.
    const engBlkAIn = {
      ...engBase,
      verdictId: "ve-a",
      targetRecordId: "r-ord-a",
      verdict: "block" as const,
      proposalDisposition: "refused" as const,
    };
    const trkAlwAIn = { ...trackBase, verdictId: "vt-a", targetRecordId: "r-ord-a" };
    const trkAlwBIn = { ...trackBase, verdictId: "vt-b", targetRecordId: "r-ord-b" };
    const engBlkBIn = {
      ...engBase,
      verdictId: "ve-b",
      targetRecordId: "r-ord-b",
      verdict: "block" as const,
      proposalDisposition: "refused" as const,
    };
    const litEngBlkA = {
      ...engBlkAIn, reviewStatus: "rejected", acceptedForProjection: false,
      recordedAtIso: NOW, verdictDigest: sha256(jcs(engBlkAIn)),
    };
    const litTrkAlwA = {
      ...trkAlwAIn, reviewStatus: "recorded-bounded-type", acceptedForProjection: true,
      recordedAtIso: NOW, verdictDigest: sha256(jcs(trkAlwAIn)),
    };
    const litTrkAlwB = {
      ...trkAlwBIn, reviewStatus: "recorded-bounded-type", acceptedForProjection: true,
      recordedAtIso: NOW, verdictDigest: sha256(jcs(trkAlwBIn)),
    };
    const litEngBlkB = {
      ...engBlkBIn, reviewStatus: "rejected", acceptedForProjection: false,
      recordedAtIso: NOW, verdictDigest: sha256(jcs(engBlkBIn)),
    };
    expect(ledger.recordVerdict(engBlkAIn)).toEqual({ ok: true, status: "recorded", record: litEngBlkA });
    expect(ledger.recordVerdict(trkAlwAIn)).toEqual({ ok: true, status: "recorded", record: litTrkAlwA });
    expect(ledger.recordVerdict(trkAlwBIn)).toEqual({ ok: true, status: "recorded", record: litTrkAlwB });
    expect(ledger.recordVerdict(engBlkBIn)).toEqual({ ok: true, status: "recorded", record: litEngBlkB });
    expect(ledger.getEffectiveTrackStatus("r-ord-a")).toEqual({
      ok: true,
      targetRecordId: "r-ord-a",
      reviewStatus: "recorded-bounded-type",
      engramBlocked: true,
      acceptedForProjection: false,
      authoritativeTrackVerdict: litTrkAlwA,
      engramVerdict: litEngBlkA,
      history: [litEngBlkA, litTrkAlwA],
    });
    expect(ledger.getEffectiveTrackStatus("r-ord-b")).toEqual({
      ok: true,
      targetRecordId: "r-ord-b",
      reviewStatus: "recorded-bounded-type",
      engramBlocked: true,
      acceptedForProjection: false,
      authoritativeTrackVerdict: litTrkAlwB,
      engramVerdict: litEngBlkB,
      history: [litTrkAlwB, litEngBlkB],
    });

    // VL13 & VL11: engram block alone stays proposed with engramBlocked:true; second engram verdict appends cleanly.
    const engAlwOnlyIn = { ...engBase, verdictId: "ve-o1", targetRecordId: "r-only-eng" };
    const litEngAlwOnly = {
      ...engAlwOnlyIn, reviewStatus: "proposed", acceptedForProjection: false,
      recordedAtIso: NOW, verdictDigest: sha256(jcs(engAlwOnlyIn)),
    };
    expect(ledger.recordVerdict(engAlwOnlyIn)).toEqual({ ok: true, status: "recorded", record: litEngAlwOnly });
    expect(ledger.getEffectiveTrackStatus("r-only-eng")).toEqual({
      ok: true,
      targetRecordId: "r-only-eng",
      reviewStatus: "proposed",
      engramBlocked: false,
      acceptedForProjection: false,
      authoritativeTrackVerdict: null,
      engramVerdict: litEngAlwOnly,
      history: [litEngAlwOnly],
    });
    const engBlkSecIn = {
      ...engBase,
      verdictId: "ve-o2",
      targetRecordId: "r-only-eng",
      verdict: "block" as const,
      proposalDisposition: "refused" as const,
    };
    const litEngBlkSec = {
      ...engBlkSecIn, reviewStatus: "rejected", acceptedForProjection: false,
      recordedAtIso: NOW, verdictDigest: sha256(jcs(engBlkSecIn)),
    };
    expect(ledger.recordVerdict(engBlkSecIn)).toEqual({ ok: true, status: "recorded", record: litEngBlkSec });
    expect(ledger.getEffectiveTrackStatus("r-only-eng")).toEqual({
      ok: true,
      targetRecordId: "r-only-eng",
      reviewStatus: "proposed",
      engramBlocked: true,
      acceptedForProjection: false,
      authoritativeTrackVerdict: null,
      engramVerdict: litEngBlkSec,
      history: [litEngAlwOnly, litEngBlkSec],
    });

    // Pre-merge replay verdicts: literal record, non-repair immutability and exact query.
    const fp: Sha256Digest = `sha256:${"c".repeat(64)}`;
    const repOk = {
      prBranchName: "feat/x",
      linkFingerprint: fp,
      verdictAuthority: "track" as const,
      templateConformant: true,
      verdict: "match" as const,
      acceptance: "accepted" as const,
      mismatches: [] as string[],
    };
    const badReplays: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [{ ...repOk, verdictAuthority: "engram" }, "VL_AUTHORITY_SCOPE_MISMATCH@replay.verdictAuthority"],
      [{ ...repOk, acceptance: "refused" }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@replay.acceptance"],
      [{ ...repOk, templateConformant: false }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@replay.templateConformant"],
      [{ ...repOk, mismatches: ["x"] }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@replay.mismatches"],
      [
        { ...repOk, verdict: "mismatch", acceptance: "refused" },
        "VL_INVALID_VERDICT_DISPOSITION_PAIR@replay.mismatches",
      ],
      [
        { ...repOk, verdict: "mismatch", acceptance: "accepted", mismatches: ["x"] },
        "VL_INVALID_VERDICT_DISPOSITION_PAIR@replay.acceptance",
      ],
    ];
    for (const [payload, expectedSite] of badReplays) {
      const r = ledger.recordReplayVerdict(payload);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual([expectedSite]);
    }
    const refusalPayload = {
      ...repOk, templateConformant: false, verdict: "mismatch" as const, acceptance: "refused" as const,
      mismatches: ["truncation"],
    };
    const litRefusal = { ...refusalPayload, recordedAtIso: NOW, replayDigest: sha256(jcs(refusalPayload)) };
    expect(ledger.recordReplayVerdict(refusalPayload)).toEqual({ ok: true, status: "recorded", record: litRefusal });
    expect(ledger.recordReplayVerdict(refusalPayload)).toEqual({ ok: true, status: "idempotent", record: litRefusal });
    const repairAttempt = ledger.recordReplayVerdict(repOk);
    expect(repairAttempt.ok).toBe(false);
    if (!repairAttempt.ok) {
      expect(diagSites(repairAttempt)).toEqual(["VL_TRACK_VERDICT_IMMUTABLE@replay.linkFingerprint"]);
    }
    expect(ledger.getReplayVerdict({ prBranchName: "feat/x", linkFingerprint: fp })).toEqual({
      ok: true, record: litRefusal,
    });
    expect(ledger.getReplayVerdict({ prBranchName: "feat/none", linkFingerprint: fp })).toEqual({
      ok: true, record: null,
    });

    // Injected clock guards (absent, null, undefined, unknown, throwing, rollover).
    for (const badOpt of [{}, { clock: null }, { clock: undefined }, { clock: "unknown" }]) {
      const r = createVerdictLedger(badOpt).recordVerdict(engBase);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual(["VL_CLOCK_INVALID@options.clock"]);
    }
    for (const badIso of ["2026-02-30T00:00:00.000Z", "2026-05-01T10:00:00Z", "unknown"]) {
      const r = createVerdictLedger({ clock: { now: () => badIso } }).recordVerdict(engBase);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual(["VL_CLOCK_INVALID@options.clock.now"]);
    }
    const throwClock = createVerdictLedger({ clock: { now: () => { throw new Error("clock-down"); } } });
    const rThrow = throwClock.recordVerdict(engBase);
    expect(rThrow.ok).toBe(false);
    if (!rThrow.ok) expect(diagSites(rThrow)).toEqual(["VL_CLOCK_INVALID@options.clock.now"]);
  });

  const RED1_TITLE =
    "a synthetic Track template gives framed events, the head, both snapshots and the link file, " +
    "without proposed writes or harness decisions, under the owner-table policy and the deny-list, " +
    "and regenerates over a tampered file";

  it(RED1_TITLE, async () => {
    const repoDir = makeTempRepo();
    const store = await openTestRegistry();
    const v1Doc = makeTrackTemplateV1();
    const v1Digest = await registerDoc(store, v1Doc, "tx-v1");
    const ref: TrackTemplateRef = {
      lineage: "track", templateId: v1Doc.id, templateVersion: v1Doc.version, templateDigestSha256: v1Digest,
    };
    writeOntologyYaml(repoDir, ref);
    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    for (const [recId, vId] of [
      ["ev-bound", "v-1"],
      ["ev-item", "v-2"],
      ["ent-item", "v-3"],
      ["row-todo", "v-4"],
      ["row-done", "v-5"],
      ["row-drop", "v-6"],
      ["row-wait", "v-7"],
      ["sum-1", "v-8"],
      ["dir-1", "v-9"],
    ] as const) {
      acceptInLedger(ledger, recId, ref, vId);
    }

    const rowTodo = makeReportRow(ULID_2, "Deliver onboarding guide", "TO-DO", "in-progress");
    const rowDone = makeReportRow(ULID_3, "Bootstrap repository", "DONE", "done");
    const rowDrop = makeReportRow(ULID_4, "Legacy export", "DROPPED", "cancelled");
    const rowWait = makeReportRow(ULID_5, "Security sign-off", "AWAITED", "to-do");
    const decisionRow = {
      id: ULID_3,
      title: "Select onboarding format",
      workspace: "ws1",
      decisionKind: "architecture",
      realization: "done",
      outcome: "approved",
      structure: "structured" as const,
      structured: true,
      optionCount: 2,
      openQuestionCount: 0,
      hasRecommendation: true,
    };
    const wpNode = {
      id: ULID_1,
      title: "Onboarding package",
      label: "WP1",
      done: 1,
      active: 3,
      dropped: 1,
      pct: 33,
      leaves: [
        {
          id: ULID_2,
          title: "Deliver onboarding guide",
          bucket: "TO-DO" as const,
          kind: "task",
          workspace: "ws1",
          realization: "in-progress",
          acceptance: "unknown",
          specStatus: "specified",
          openBlockers: [],
        },
      ],
      children: [],
    };
    const wpTotals = { done: 1, active: 3, dropped: 1, pct: 33 };
    const coverage = {
      projected: 4,
      rendered: 4,
      omitted: [{ label: "Legacy export", reason: "dropped" }],
      aggregated: [],
    };
    const directive = {
      id: "dir-clarity",
      source: "rule-derived" as const,
      kind: "review-guide",
      aggregateId: ULID_2,
      text: "Verify onboarding guide clarity",
    };

    // Replay-consistent fixture (m8): entity and TO-DO row share ULID_2 created by item.created.
    const records: LiveRegistryTrackRecord[] = [
      {
        recordId: "ev-bound", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 1,
        event: {
          id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
          at: NOW, by: "human:lead", payload: { profile: { ...ref } },
        },
      },
      {
        recordId: "ev-item", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 2,
        event: {
          id: ULID_2, type: "item.created", aggregate: "item", aggregateId: ULID_2,
          at: NOW, by: "human:lead", payload: { ownerSummary: "Deliver onboarding guide" },
        },
      },
      {
        recordId: "ev-proposed", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 3,
        event: {
          id: ULID_3, type: "item.created", aggregate: "item", aggregateId: ULID_3,
          at: NOW, by: "agent:a1", payload: { ownerSummary: "Unapproved draft" },
        },
      },
      {
        recordId: "ev-harness", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "harness", templateRef: ref, kind: "event", streamSeq: 4,
        event: {
          id: ULID_4, type: "decision.recorded", aggregate: "decision", aggregateId: ULID_4,
          at: NOW, by: "human:lead", payload: { ownerSummary: "Harness rule decision" },
        },
      },
      {
        recordId: "ent-item", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: ULID_2,
        entity: { status: "on-track", stage: "scoped", realization: "in-progress", ownerSummary: "Onboarding" },
      },
      {
        recordId: "row-todo", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "report-row", row: rowTodo, outsideRollup: true,
      },
      {
        recordId: "row-done", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "report-row", row: rowDone,
      },
      {
        recordId: "row-drop", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "report-row", row: rowDrop,
      },
      {
        recordId: "row-wait", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "report-row", row: rowWait,
      },
      {
        recordId: "sum-1", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "report-summary",
        baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
        wpTotals, coverage, decisions: [decisionRow], wpTree: [wpNode],
      },
      {
        recordId: "dir-1", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "directive", directive,
      },
    ];

    const ownerTablePolicy = { salt: "s", privateTermHashes: [sha256HexRaw("s:helios")] };
    const baseReq = {
      targetRootDir: repoDir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/guide", baseCommitSha: BASE_SHA,
      headCommitSha: HEAD_SHA, mandateId: "m-1", templateRef: ref, records, ownerTablePolicy,
    };

    const stateRes = await serializeProjectPrSlice({ ...baseReq, projectionId: "state_slice" });
    const reportRes = await serializeProjectPrSlice({ ...baseReq, projectionId: "report_slice" });
    // B-2: omitting report.outsideRollup when any admitted row carries outsideRollup:true refuses cleanly.
    const reqOnlyRefused = await serializeProjectPrSlice({ ...baseReq, projectionId: "report_required_only" });
    const defSecRefused = await serializeProjectPrSlice({ ...baseReq, projectionId: "report_default_sections" });
    const minimalRes = await serializeProjectPrSlice({ ...baseReq, projectionId: "report_minimal" });
    expect(stateRes.ok).toBe(true);
    expect(reportRes.ok).toBe(true);
    expect(reqOnlyRefused.ok).toBe(false);
    if (!reqOnlyRefused.ok) {
      expect(diagSites(reqOnlyRefused)).toEqual([
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@" +
          "template.file_projections.report_required_only.state_snapshot.report_sections",
      ]);
    }
    expect(defSecRefused.ok).toBe(false);
    if (!defSecRefused.ok) {
      expect(diagSites(defSecRefused)).toEqual([
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@" +
          "template.file_projections.report_default_sections.state_snapshot.report_sections",
      ]);
    }
    // M2': partial report_sections under track.snapshot/v1 is refused at selection.
    expect(minimalRes.ok).toBe(false);
    if (!minimalRes.ok) {
      expect(diagSites(minimalRes)).toEqual([
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@template.file_projections.report_minimal.state_snapshot.report_sections",
      ]);
    }
    // B-2: with no outsideRollup row, all three full declarations omit report.outsideRollup (Track's rule).
    const recordsNoOutside: LiveRegistryTrackRecord[] = records.map((rec) =>
      rec.recordId === "row-todo"
        ? {
            recordId: "row-todo", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: ref, kind: "report-row", row: rowTodo,
          }
        : rec,
    );
    const reportNoOutRes = await serializeProjectPrSlice({
      ...baseReq, projectionId: "report_slice", records: recordsNoOutside, writeToDisk: false,
    });
    const reqOnlyRes = await serializeProjectPrSlice({
      ...baseReq, projectionId: "report_required_only", records: recordsNoOutside,
    });
    const defSecRes = await serializeProjectPrSlice({
      ...baseReq, projectionId: "report_default_sections", records: recordsNoOutside,
    });
    expect(reportNoOutRes.ok).toBe(true);
    expect(reqOnlyRes.ok).toBe(true);
    expect(defSecRes.ok).toBe(true);
    if (!stateRes.ok || !reportRes.ok || !reportNoOutRes.ok || !reqOnlyRes.ok || !defSecRes.ok) return;

    expect(stateRes.excludedRecordIds).toEqual(["ev-proposed", "ev-harness"]);
    expect(stateRes.wroteToDisk).toBe(true);

    const ev1Core = (records[0] as Extract<LiveRegistryTrackRecord, { readonly kind: "event" }>).event;
    const ev2Core = (records[1] as Extract<LiveRegistryTrackRecord, { readonly kind: "event" }>).event;
    const h1 = sha256(jcs(ev1Core));
    const h2 = sha256(jcs(ev2Core));
    const expectedJsonl =
      `${jcs({ ...ev1Core, seq: 1, prevHash: null, contentHash: h1 })}\n` +
      `${jcs({ ...ev2Core, seq: 1, prevHash: h1, contentHash: h2 })}\n`;
    const expectedHead = `${jcs({ streamLength: 2, lastContentHash: h2 })}\n`;
    const expectedStateSnap = `${jcs({
      streamLength: 2,
      state: {
        decisions: [],
        items: [{
          id: ULID_2, ownerSummary: "Onboarding", realization: "in-progress", stage: "scoped", status: "on-track",
        }],
      },
    })}\n`;
    const expectedReportSnapObj = {
      schema: "track.snapshot/v1",
      baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
      report: {
        buckets: {
          AWAITED: [rowWait],
          DONE: [rowDone],
          DROPPED: [rowDrop],
          "TO-DO": [rowTodo],
        },
        decisions: [decisionRow],
        wpTree: [wpNode],
        outsideRollup: [rowTodo],
      },
      wpTotals,
      coverage,
      directives: [directive],
      directivesProjection: { kind: "rule-derived-facts", order: "aggregate-id-then-id" },
      recentEvents: [
        { aggregateId: ULID_1, eventId: ULID_1, kind: "workspace.ontology-bound", position: 1 },
        { aggregateId: ULID_2, eventId: ULID_2, kind: "item.created", position: 2 },
      ],
      recentEventsProjection: { content: "position-event-id-kind-aggregate-id", limit: 200, order: "append-order" },
    };
    const expectedReportSnap = `${jcs(expectedReportSnapObj)}\n`;
    const expectedNoOutsideSnap = `${jcs({
      ...expectedReportSnapObj,
      report: {
        buckets: expectedReportSnapObj.report.buckets,
        decisions: expectedReportSnapObj.report.decisions,
        wpTree: expectedReportSnapObj.report.wpTree,
      },
    })}\n`;
    const expectedStateFp = sha256(jcs({
      templateRef: ref,
      eventJournalSha256: sha256(expectedJsonl),
      stateSnapshotSha256: sha256(expectedStateSnap),
      head: { streamLength: 2, lastContentHash: h2 },
    }));
    const expectedStateLink = `${jcs({
      schema: "engram.track-pr-link-fingerprint/v1",
      producer: "engram",
      acceptor: "track-control",
      registryAuthority: "engram",
      contentMode: "both",
      templateRef: ref,
      eventJournalPath: ".track/events.jsonl",
      eventJournalSha256: sha256(expectedJsonl),
      stateSnapshotPath: ".track/state.snapshot.json",
      stateSnapshotSchema: "track.state-snapshot/v1",
      stateSnapshotSha256: sha256(expectedStateSnap),
      headPath: ".track/head.json",
      head: { streamLength: 2, lastContentHash: h2 },
      linkFingerprint: expectedStateFp,
    })}\n`;
    const expectedReportFp = sha256(jcs({
      templateRef: ref,
      eventJournalSha256: sha256(expectedJsonl),
      stateSnapshotSha256: sha256(expectedReportSnap),
      head: { streamLength: 2, lastContentHash: h2 },
    }));
    const expectedReportLink = `${jcs({
      schema: "engram.track-pr-link-fingerprint/v1",
      producer: "engram",
      acceptor: "track-control",
      registryAuthority: "engram",
      contentMode: "both",
      templateRef: ref,
      eventJournalPath: ".track/events.jsonl",
      eventJournalSha256: sha256(expectedJsonl),
      stateSnapshotPath: ".track/report.snapshot.json",
      stateSnapshotSchema: "track.snapshot/v1",
      stateSnapshotSha256: sha256(expectedReportSnap),
      headPath: ".track/head.json",
      head: { streamLength: 2, lastContentHash: h2 },
      linkFingerprint: expectedReportFp,
    })}\n`;

    expect(readFileSync(join(repoDir, ".track/events.jsonl"), "utf8")).toBe(expectedJsonl);
    expect(readFileSync(join(repoDir, ".track/head.json"), "utf8")).toBe(expectedHead);
    expect(readFileSync(join(repoDir, ".track/state.snapshot.json"), "utf8")).toBe(expectedStateSnap);
    expect(readFileSync(join(repoDir, ".track/report.snapshot.json"), "utf8")).toBe(expectedReportSnap);
    expect(reportNoOutRes.files[".track/report.snapshot.json"]).toBe(expectedNoOutsideSnap);
    expect(readFileSync(join(repoDir, ".track/report.required.json"), "utf8")).toBe(expectedNoOutsideSnap);
    expect(readFileSync(join(repoDir, ".track/report.default.json"), "utf8")).toBe(expectedNoOutsideSnap);
    expect(existsSync(join(repoDir, ".track/report.minimal.json"))).toBe(false);
    expect(readFileSync(join(repoDir, ".track/engram-link.json"), "utf8")).toBe(expectedStateLink);
    expect(readFileSync(join(repoDir, ".track/report-link.json"), "utf8")).toBe(expectedReportLink);
    expect(stateRes.linkFingerprint).toBe(expectedStateFp);
    expect(reportRes.linkFingerprint).toBe(expectedReportFp);

    // m-7 (R-M2c, R-M2d): duplicate and unknown report_sections names are refused cleanly.
    for (const [tplId, badSections] of [
      ["synth.track-dup-sec", [...REQUIRED_REPORT_SECTIONS, "baseline"]],
      ["synth.track-unk-sec", [...REQUIRED_REPORT_SECTIONS, "report.bogus"]],
    ] as const) {
      const badDoc = makeTrackTemplateV1({ id: tplId, reportSections: badSections });
      const badDig = await registerDoc(store, badDoc, `tx-${tplId}`);
      const badRef: TrackTemplateRef = {
        lineage: "track", templateId: badDoc.id, templateVersion: badDoc.version, templateDigestSha256: badDig,
      };
      const badDir = makeTempRepo();
      writeOntologyYaml(badDir, badRef);
      const rBadSec = await serializeProjectPrSlice({
        ...baseReq, targetRootDir: badDir, templateRef: badRef, projectionId: "report_slice",
        writeToDisk: false, records: [],
      });
      expect(rBadSec.ok).toBe(false);
      if (!rBadSec.ok) {
        expect(diagSites(rBadSec)).toEqual([
          "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@template.file_projections.report_slice.state_snapshot.report_sections",
        ]);
      }
    }

    // M3', B-2 & m-2: verbatim Track CLI `track snapshot --require-accepted --format json` fixture.
    // Produced by `@sentropic/track` on a 5-event log (WP1 + specified/done leaf with unverified acceptance).
    const cliDoc = makeTrackTemplateV1({
      id: "synth.track-cli-req-acc",
      eventTypes: ["item.created", "spec.transition", "realization.transition"],
    });
    const cliDigest = await registerDoc(store, cliDoc, "tx-cli-req-acc");
    const cliRef: TrackTemplateRef = {
      lineage: "track", templateId: cliDoc.id, templateVersion: cliDoc.version, templateDigestSha256: cliDigest,
    };
    const cliDir = makeTempRepo();
    writeOntologyYaml(cliDir, cliRef);
    const cliCommit = "eda7ae4e787c5d97d72da25560363a4b7c2dcb46";
    const cliWpId = "01M8M88MHZE5VCTS7YWHB8EYAW";
    const cliLeafId = "01M8M88MP92Y15HKZEKYKASPBE";
    const cliProv = { auth: "local-user", proposed: false, transport: "cli" };
    const cliEventCores = [
      {
        id: "01M8M88MJ1ZVZ2SYHGWG4XMC4V", type: "item.created", aggregate: "item", aggregateId: cliWpId,
        at: "2026-11-29T18:14:50.177Z", by: "human:lead",
        payload: { kind: "feature", role: "workpackage", title: "Onboarding package", workspace: "ws1" },
        prov: cliProv,
      },
      {
        id: "01M8M88MPAAJ3ZQYQB0M8Z98MH", type: "item.created", aggregate: "item", aggregateId: cliLeafId,
        at: "2026-11-29T18:14:50.314Z", by: "human:lead",
        payload: { kind: "feature", parentId: cliWpId, title: "Done awaiting formal acceptance", workspace: "ws1" },
        prov: cliProv,
      },
      {
        id: "01M8M88MTR61Y2D9VSVXCBPBM0", type: "spec.transition", aggregate: "item", aggregateId: cliLeafId,
        at: "2026-11-29T18:14:50.456Z", by: "human:lead", payload: { to: "specified" }, prov: cliProv,
      },
      {
        id: "01M8M88MYWQ5JM1Y0T5EFXTDDS", type: "realization.transition", aggregate: "item", aggregateId: cliLeafId,
        at: "2026-11-29T18:14:50.588Z", by: "human:lead", payload: { to: "in-progress" }, prov: cliProv,
      },
      {
        id: "01M8M88N3FFXATTKXZB5MBR72D", type: "realization.transition", aggregate: "item", aggregateId: cliLeafId,
        at: "2026-11-29T18:14:50.734Z", by: "human:lead", payload: { to: "done" }, prov: cliProv,
      },
    ] as const;
    const cliRow: SnapshotReportRow = {
      id: cliLeafId, title: "Done awaiting formal acceptance", kind: "feature", workspace: "ws1",
      bucket: "TO-DO", realization: "done", acceptance: "unknown", wpId: cliWpId, wpLabel: "WP1",
      detail: { acceptanceLabel: "recette non évaluée" },
    };
    const cliRecords: LiveRegistryTrackRecord[] = [
      ...cliEventCores.map((event, idx): LiveRegistryTrackRecord => ({
        recordId: `cli-ev-${idx + 1}`, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: cliRef, kind: "event", streamSeq: idx + 1, event,
      })),
      {
        recordId: "cli-row-1", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: cliRef, kind: "report-row", row: cliRow,
      },
      {
        recordId: "cli-dir-1", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: cliRef, kind: "directive",
        directive: {
          id: `item:${cliLeafId}`, source: "rule-derived", kind: "inspect-fallback",
          aggregateId: cliLeafId, text: "action (subagent): Inspecter l’état puis décider la suite",
        },
      },
      {
        recordId: "cli-sum-1", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: cliRef, kind: "report-summary",
        baseline: { input: cliCommit, resolvedCommit: cliCommit },
        wpTotals: { active: 1, done: 0, dropped: 0, pct: 0 },
        coverage: { aggregated: [], omitted: [], projected: 1, rendered: 1 },
        decisions: [],
        wpTree: [{
          id: cliWpId, title: "Onboarding package", label: "WP1", active: 1, done: 0, dropped: 0, pct: 0,
          leaves: [{
            id: cliLeafId, title: "Done awaiting formal acceptance", bucket: "TO-DO", kind: "feature",
            workspace: "ws1", realization: "done", acceptance: "unknown", specStatus: "specified", openBlockers: [],
          }],
          children: [],
        }],
      },
    ];
    for (const r of cliRecords) acceptInLedger(ledger, r.recordId, cliRef, `v-${r.recordId}`);
    const reqAccRes = await serializeProjectPrSlice({
      ...baseReq, targetRootDir: cliDir, templateRef: cliRef, projectionId: "report_slice",
      writeToDisk: false, records: cliRecords,
    });
    const verbatimTrackCliSnapshot = [
      `{"baseline":{"input":"${cliCommit}","resolvedCommit":"${cliCommit}"},`,
      `"coverage":{"aggregated":[],"omitted":[],"projected":1,"rendered":1},`,
      `"directives":[{"aggregateId":"${cliLeafId}","id":"item:${cliLeafId}",`,
      `"kind":"inspect-fallback","source":"rule-derived",`,
      `"text":"action (subagent): Inspecter l’état puis décider la suite"}],`,
      `"directivesProjection":{"kind":"rule-derived-facts","order":"aggregate-id-then-id"},`,
      `"recentEvents":[`,
      `{"aggregateId":"${cliWpId}","eventId":"01M8M88MJ1ZVZ2SYHGWG4XMC4V","kind":"item.created","position":1},`,
      `{"aggregateId":"${cliLeafId}","eventId":"01M8M88MPAAJ3ZQYQB0M8Z98MH","kind":"item.created","position":2},`,
      `{"aggregateId":"${cliLeafId}","eventId":"01M8M88MTR61Y2D9VSVXCBPBM0","kind":"spec.transition","position":3},`,
      `{"aggregateId":"${cliLeafId}","eventId":"01M8M88MYWQ5JM1Y0T5EFXTDDS",`,
      `"kind":"realization.transition","position":4},`,
      `{"aggregateId":"${cliLeafId}","eventId":"01M8M88N3FFXATTKXZB5MBR72D",`,
      `"kind":"realization.transition","position":5}],`,
      `"recentEventsProjection":{"content":"position-event-id-kind-aggregate-id","limit":200,"order":"append-order"},`,
      `"report":{"buckets":{"AWAITED":[],"DONE":[],"DROPPED":[],`,
      `"TO-DO":[{"acceptance":"unknown","bucket":"TO-DO",`,
      `"detail":{"acceptanceLabel":"recette non évaluée"},"id":"${cliLeafId}","kind":"feature",`,
      `"realization":"done","title":"Done awaiting formal acceptance","workspace":"ws1",`,
      `"wpId":"${cliWpId}","wpLabel":"WP1"}]},"decisions":[],`,
      `"wpTree":[{"active":1,"children":[],"done":0,"dropped":0,"id":"${cliWpId}","label":"WP1",`,
      `"leaves":[{"acceptance":"unknown","bucket":"TO-DO","id":"${cliLeafId}","kind":"feature",`,
      `"openBlockers":[],"realization":"done","specStatus":"specified",`,
      `"title":"Done awaiting formal acceptance","workspace":"ws1"}],"pct":0,"title":"Onboarding package"}]},`,
      `"schema":"track.snapshot/v1","wpTotals":{"active":1,"done":0,"dropped":0,"pct":0}}\n`,
    ].join("");
    const verbatimTrackCliHead =
      `{"lastContentHash":"sha256:f72a63458b59bfd7b6f4ca4bd1aca871f498e1c3ba4463d5617ce6e5844576a4",` +
      `"streamLength":5}\n`;
    expect(reqAccRes.ok).toBe(true);
    if (reqAccRes.ok) {
      expect(reqAccRes.files[".track/head.json"]).toBe(verbatimTrackCliHead);
      expect(reqAccRes.files[".track/report.snapshot.json"]).toBe(verbatimTrackCliSnapshot);
    }

    // M-1: under track.snapshot/v1, unaccepted in-scope report-row/report-summary/directive refuse the slice;
    // out-of-scope report records stay excluded, and track.state-snapshot/v1 excludes unaccepted report records.
    const unaccRowRec: LiveRegistryTrackRecord = {
      recordId: "row-unacc", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: ref, kind: "report-row", row: rowTodo,
    };
    const unaccSumRec: LiveRegistryTrackRecord = {
      recordId: "sum-unacc", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: ref, kind: "report-summary",
      baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
      wpTotals, coverage, decisions: [decisionRow], wpTree: [wpNode],
    };
    const unaccDirRec: LiveRegistryTrackRecord = {
      recordId: "dir-unacc", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: ref, kind: "directive", directive,
    };
    for (const [m1Recs, expSite] of [
      [[records[0]!, unaccRowRec, records[9]!], "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@input.records[1]"],
      [[records[0]!, unaccSumRec], "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@input.records[1]"],
      [[records[0]!, records[9]!, unaccDirRec], "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@input.records[2]"],
    ] as const) {
      const rM1 = await serializeProjectPrSlice({
        ...baseReq, projectionId: "report_slice", writeToDisk: false, records: m1Recs,
      });
      expect(rM1.ok).toBe(false);
      if (!rM1.ok) expect(diagSites(rM1)).toEqual([expSite]);
    }
    const rM1State = await serializeProjectPrSlice({
      ...baseReq, projectionId: "state_slice", writeToDisk: false,
      records: [records[0]!, records[1]!, records[4]!, unaccRowRec],
    });
    expect(rM1State.ok).toBe(true);
    if (rM1State.ok) {
      expect(rM1State.excludedRecordIds).toEqual(["row-unacc"]);
      expect(rM1State.files[".track/state.snapshot.json"]).toBe(expectedStateSnap);
    }
    const rM1Oos = await serializeProjectPrSlice({
      ...baseReq, projectionId: "report_slice", writeToDisk: false,
      records: [
        ...records,
        { ...unaccRowRec, recordId: "oos-row", tenantId: "t2" },
        { ...unaccSumRec, recordId: "oos-sum", workspaceId: "ws2" },
        { ...unaccDirRec, recordId: "oos-dir", domain: "harness" },
      ],
    });
    expect(rM1Oos.ok).toBe(true);
    if (rM1Oos.ok) {
      expect(rM1Oos.excludedRecordIds).toEqual(["ev-proposed", "ev-harness", "oos-row", "oos-sum", "oos-dir"]);
      expect(rM1Oos.files[".track/report.snapshot.json"]).toBe(expectedReportSnap);
    }

    // B3', N20, N21 & Design Note #2: missing, duplicate or incomplete Track report-summary refuses cleanly.
    acceptInLedger(ledger, "sum-2", ref, "v-sum2");
    const sumRec = records[9]! as Extract<LiveRegistryTrackRecord, { readonly kind: "report-summary" }>;
    const summaryCases: ReadonlyArray<readonly [readonly LiveRegistryTrackRecord[], string]> = [
      [[records[0]!], "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@reportSummary"],
      [[records[0]!, sumRec, { ...sumRec, recordId: "sum-2" }], "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@reportSummary"],
      [
        [records[0]!, { ...sumRec, baseline: undefined }],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@reportSummary.baseline",
      ],
      [
        [records[0]!, { ...sumRec, decisions: undefined }],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@reportSummary.decisions",
      ],
      [
        [records[0]!, { ...sumRec, wpTree: undefined }],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@reportSummary.wpTree",
      ],
    ];
    for (const [sumRecs, expSite] of summaryCases) {
      const rSum = await serializeProjectPrSlice({
        ...baseReq, projectionId: "report_slice", writeToDisk: false, records: sumRecs,
      });
      expect(rSum.ok).toBe(false);
      if (!rSum.ok) expect(diagSites(rSum)).toEqual([expSite]);
    }

    // Inside RED 1 (M7): OwnerTablePolicy refusal, D7 refusal, and track.ontology.yaml mismatch fail closed.
    const gateDir = makeTempRepo();
    writeOntologyYaml(gateDir, ref);
    const badOwnerRecs: LiveRegistryTrackRecord[] = [
      records[0]!,
      {
        recordId: "ev-item", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 2,
        event: {
          id: ULID_2, type: "item.created", aggregate: "item", aggregateId: ULID_2,
          at: NOW, by: "human:lead", payload: { ownerSummary: "Ship the helios feature" },
        },
      },
    ];
    const rPriv = await serializeProjectPrSlice({
      ...baseReq, targetRootDir: gateDir, projectionId: "state_slice", records: badOwnerRecs,
    });
    expect(rPriv.ok).toBe(false);
    if (!rPriv.ok) expect(diagSites(rPriv)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@events[1].payload.ownerSummary"]);
    expect(existsSync(join(gateDir, ".track"))).toBe(false);

    const badD7Recs: LiveRegistryTrackRecord[] = [
      records[0]!,
      {
        recordId: "ev-item", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 2,
        event: {
          id: ULID_2, type: "item.created", aggregate: "item", aggregateId: ULID_2,
          at: NOW, by: "human:lead", payload: { note: "Email alice@example.com now" },
        },
      },
    ];
    const rD7 = await serializeProjectPrSlice({
      ...baseReq, targetRootDir: gateDir, projectionId: "state_slice", records: badD7Recs,
    });
    expect(rD7.ok).toBe(false);
    if (!rD7.ok) expect(diagSites(rD7)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@events[1].payload.note"]);
    expect(existsSync(join(gateDir, ".track"))).toBe(false);

    // PR08: fail closed when track.ontology.yaml disagrees with input.templateRef.
    const mismatchDir = makeTempRepo();
    writeOntologyYaml(mismatchDir, { ...ref, templateVersion: "9.9.9" });
    const rMismatch = await serializeProjectPrSlice({
      ...baseReq, targetRootDir: mismatchDir, projectionId: "state_slice",
    });
    expect(rMismatch.ok).toBe(false);
    if (!rMismatch.ok) expect(diagSites(rMismatch)).toEqual(["MM_DIGEST_MISMATCH@track.ontology.yaml.profile"]);
    expect(existsSync(join(mismatchDir, ".track"))).toBe(false);

    // D28 tamper and clean regeneration from live registry (literal bytes asserted).
    const tamperedBytes = "{\"tampered\":true}\n";
    writeFileSync(join(repoDir, ".track/events.jsonl"), tamperedBytes, "utf8");
    expect(readFileSync(join(repoDir, ".track/events.jsonl"), "utf8")).toBe(tamperedBytes);
    const regen = await serializeProjectPrSlice({ ...baseReq, projectionId: "state_slice" });
    expect(regen.ok).toBe(true);
    expect(readFileSync(join(repoDir, ".track/events.jsonl"), "utf8")).toBe(expectedJsonl);
    expect(readFileSync(join(repoDir, ".track/head.json"), "utf8")).toBe(expectedHead);
    expect(readFileSync(join(repoDir, ".track/state.snapshot.json"), "utf8")).toBe(expectedStateSnap);
    expect(readFileSync(join(repoDir, ".track/engram-link.json"), "utf8")).toBe(expectedStateLink);
  });

  it("the unmodified serializer produces the projection of a v2 template", async () => {
    const repoDir = makeTempRepo();
    const store = await openTestRegistry();
    const v1Doc = makeTrackTemplateV1();
    const v1Digest = await registerDoc(store, v1Doc, "tx-v1");
    const v1Ref: TrackTemplateRef = {
      lineage: "track", templateId: v1Doc.id, templateVersion: v1Doc.version, templateDigestSha256: v1Digest,
    };
    const v2Doc = makeTrackTemplateV2(v1Digest);
    const v2Digest = await registerDoc(store, v2Doc, "tx-v2");
    const v2Ref: TrackTemplateRef = {
      lineage: "track", templateId: v2Doc.id, templateVersion: v2Doc.version, templateDigestSha256: v2Digest,
    };
    expect(v2Ref.templateVersion).toBe("2.0.0");

    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    for (const [id, v] of [
      ["v1-b", "v1a"], ["v1-bad-agg", "v1b"], ["v1-bad-type", "v1c"],
      ["v1-bad-col", "v1d"], ["v1-bad-st", "v1e"], ["v1-bad-stg", "v1f"],
      ["v2-bound", "vv-1"], ["v2-ms-ev", "vv-2"], ["v2-ms-ent", "vv-3"], ["v2-item-ent", "vv-4"],
      ["v2-row", "vv-5"], ["v2-sum", "vv-6"],
    ] as const) {
      acceptInLedger(ledger, id, id.startsWith("v1-") ? v1Ref : v2Ref, v);
    }

    // M3' & M4' (N22-N26): template-driven contrast — v1 refuses v2 aggregate/event_type/collection & bad vocab.
    const v1Dir = makeTempRepo();
    writeOntologyYaml(v1Dir, v1Ref);
    const v1Bound: LiveRegistryTrackRecord = {
      recordId: "v1-b", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: v1Ref, kind: "event", streamSeq: 1,
      event: {
        id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
        at: NOW, by: "human:lead", payload: { profile: { ...v1Ref } },
      },
    };
    const v1ContrastCases: ReadonlyArray<readonly [readonly LiveRegistryTrackRecord[], string]> = [
      [
        [
          v1Bound,
          {
            recordId: "v1-bad-agg", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: v1Ref, kind: "event", streamSeq: 2,
            event: {
              id: ULID_2, type: "item.created", aggregate: "milestone", aggregateId: ULID_2,
              at: NOW, by: "human:lead", payload: {},
            },
          },
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[1].aggregate",
      ],
      [
        [
          v1Bound,
          {
            recordId: "v1-bad-type", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: v1Ref, kind: "event", streamSeq: 2,
            event: {
              id: ULID_2, type: "milestone.created", aggregate: "item", aggregateId: ULID_2,
              at: NOW, by: "human:lead", payload: {},
            },
          },
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[1].type",
      ],
      [
        [
          v1Bound,
          {
            recordId: "v1-bad-col", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: v1Ref, kind: "state-entity", collection: "milestones", entityId: ULID_2,
            entity: { status: "on-track", stage: "scoped" },
          },
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@entities[0].collection",
      ],
      [
        [
          v1Bound,
          {
            recordId: "v1-bad-st", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: v1Ref, kind: "state-entity", collection: "items", entityId: ULID_2,
            entity: { status: "archived", stage: "scoped" },
          },
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@entities[0].entity.status",
      ],
      [
        [
          v1Bound,
          {
            recordId: "v1-bad-stg", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: v1Ref, kind: "state-entity", collection: "items", entityId: ULID_2,
            entity: { status: "on-track", stage: "deployed" },
          },
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@entities[0].entity.stage",
      ],
    ];
    for (const [recs, expSite] of v1ContrastCases) {
      const rV1 = await serializeProjectPrSlice({
        targetRootDir: v1Dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
        derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/v1-chk", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
        mandateId: "m-v1", templateRef: v1Ref, projectionId: "state_slice", writeToDisk: false, records: recs,
      });
      expect(rV1.ok).toBe(false);
      if (!rV1.ok) expect(diagSites(rV1)).toEqual([expSite]);
    }

    // Now project v2 with the unmodified serializer and assert EVERY artifact's literal bytes (M7).
    const inVerRow = makeReportRow(ULID_3, "Audit milestone", "TO-DO", "in-verification");
    const v2Summary = {
      baseline: { input: HEAD_SHA, resolvedCommit: HEAD_SHA },
      wpTotals: { done: 0, active: 1, dropped: 0, pct: 0 },
      coverage: { projected: 1, rendered: 1, omitted: [], aggregated: [] },
      decisions: [],
      wpTree: [],
    };
    writeOntologyYaml(repoDir, v2Ref);
    const v2Ev1 = {
      id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
      at: NOW, by: "human:lead", payload: { profile: { ...v2Ref } },
    };
    const v2Ev2 = {
      id: ULID_2, type: "milestone.created", aggregate: "milestone", aggregateId: ULID_2,
      at: NOW, by: "human:lead", payload: { ownerSummary: "Public launch milestone" },
    };
    const records: LiveRegistryTrackRecord[] = [
      {
        recordId: "v2-bound", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: v2Ref, kind: "event", streamSeq: 1, event: v2Ev1,
      },
      {
        recordId: "v2-ms-ev", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: v2Ref, kind: "event", streamSeq: 2, event: v2Ev2,
      },
      {
        recordId: "v2-ms-ent", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: v2Ref, kind: "state-entity", collection: "milestones", entityId: ULID_2,
        entity: { status: "on-track", stage: "in-implementation", label: "Launch" },
      },
      {
        recordId: "v2-item-ent", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: v2Ref, kind: "state-entity", collection: "items", entityId: ULID_3,
        entity: { status: "waiting", stage: "in-implementation", realization: "in-verification", title: "Audit" },
      },
      {
        recordId: "v2-row", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: v2Ref, kind: "report-row", row: inVerRow,
      },
      {
        recordId: "v2-sum", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: v2Ref, kind: "report-summary", ...v2Summary,
      },
    ];
    const reqBase = {
      targetRootDir: repoDir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/v2", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-v2", templateRef: v2Ref, baseTemplateRef: v1Ref, mappingRef: "map:v1-v2", records,
    };
    const st = await serializeProjectPrSlice({ ...reqBase, projectionId: "state_slice" });
    const rp = await serializeProjectPrSlice({ ...reqBase, projectionId: "report_slice" });
    expect(st.ok).toBe(true);
    expect(rp.ok).toBe(true);
    if (!st.ok || !rp.ok) return;

    const h1 = sha256(jcs(v2Ev1));
    const h2 = sha256(jcs(v2Ev2));
    const expV2Jsonl =
      `${jcs({ ...v2Ev1, seq: 1, prevHash: null, contentHash: h1 })}\n` +
      `${jcs({ ...v2Ev2, seq: 1, prevHash: h1, contentHash: h2 })}\n`;
    const expV2Head = `${jcs({ streamLength: 2, lastContentHash: h2 })}\n`;
    const expV2State = `${jcs({
      streamLength: 2,
      state: {
        decisions: [],
        items: [{
          id: ULID_3, realization: "in-verification", stage: "in-implementation", status: "waiting", title: "Audit",
        }],
        milestones: [{ id: ULID_2, label: "Launch", stage: "in-implementation", status: "on-track" }],
      },
    })}\n`;
    const expV2Report = `${jcs({
      schema: "track.snapshot/v1",
      baseline: { input: HEAD_SHA, resolvedCommit: HEAD_SHA },
      report: {
        buckets: { AWAITED: [], DONE: [], DROPPED: [], "TO-DO": [inVerRow] },
        decisions: [],
        wpTree: [],
      },
      wpTotals: v2Summary.wpTotals,
      coverage: v2Summary.coverage,
      directives: [],
      directivesProjection: { kind: "rule-derived-facts", order: "aggregate-id-then-id" },
      recentEvents: [
        { aggregateId: ULID_1, eventId: ULID_1, kind: "workspace.ontology-bound", position: 1 },
        { aggregateId: ULID_2, eventId: ULID_2, kind: "milestone.created", position: 2 },
      ],
      recentEventsProjection: { content: "position-event-id-kind-aggregate-id", limit: 200, order: "append-order" },
    })}\n`;
    const expV2Fp = sha256(jcs({
      templateRef: v2Ref,
      eventJournalSha256: sha256(expV2Jsonl),
      stateSnapshotSha256: sha256(expV2State),
      head: { streamLength: 2, lastContentHash: h2 },
    }));
    const expV2Link = `${jcs({
      schema: "engram.track-pr-link-fingerprint/v1",
      producer: "engram",
      acceptor: "track-control",
      registryAuthority: "engram",
      contentMode: "both",
      templateRef: v2Ref,
      baseTemplateRef: v1Ref,
      mappingRef: "map:v1-v2",
      eventJournalPath: ".track/events.jsonl",
      eventJournalSha256: sha256(expV2Jsonl),
      stateSnapshotPath: ".track/state.snapshot.json",
      stateSnapshotSchema: "track.state-snapshot/v1",
      stateSnapshotSha256: sha256(expV2State),
      headPath: ".track/head.json",
      head: { streamLength: 2, lastContentHash: h2 },
      linkFingerprint: expV2Fp,
    })}\n`;

    expect(readFileSync(join(repoDir, ".track/events.jsonl"), "utf8")).toBe(expV2Jsonl);
    expect(readFileSync(join(repoDir, ".track/head.json"), "utf8")).toBe(expV2Head);
    expect(readFileSync(join(repoDir, ".track/state.snapshot.json"), "utf8")).toBe(expV2State);
    expect(readFileSync(join(repoDir, ".track/report.snapshot.json"), "utf8")).toBe(expV2Report);
    expect(readFileSync(join(repoDir, ".track/engram-link.json"), "utf8")).toBe(expV2Link);

    // Symmetric migration guards + PR09 (unregistered baseTemplateRef).
    const noBase = await serializeProjectPrSlice({
      ...reqBase, baseTemplateRef: undefined, projectionId: "state_slice", writeToDisk: false,
    });
    expect(noBase.ok).toBe(false);
    if (!noBase.ok) expect(diagSites(noBase)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.mappingRef"]);
    const sameBase = await serializeProjectPrSlice({
      ...reqBase, baseTemplateRef: v2Ref, projectionId: "state_slice", writeToDisk: false,
    });
    expect(sameBase.ok).toBe(false);
    if (!sameBase.ok) expect(diagSites(sameBase)).toEqual(["MM_DIGEST_MISMATCH@input.baseTemplateRef"]);
    const ghostBase = await serializeProjectPrSlice({
      ...reqBase,
      baseTemplateRef: { ...v1Ref, templateVersion: "0.9.0" },
      projectionId: "state_slice",
      writeToDisk: false,
    });
    expect(ghostBase.ok).toBe(false);
    if (!ghostBase.ok) expect(diagSites(ghostBase)).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@input.baseTemplateRef"]);
  });

  const RED3_TITLE =
    "the .h2a overlay projection is tighten-only, refuses a delta that touches .track or a " +
    "Track template reference, and never replaces a recorded Track verdict";

  it(RED3_TITLE, async () => {
    const repoDir = makeTempRepo();
    const store = await openTestRegistry();
    const h2aDoc = makeH2aTemplate({ format: "json" });
    const h2aDigest = await registerDoc(store, h2aDoc, "tx-h2a");
    const h2aRef: H2aTemplateRef = {
      lineage: "h2a", templateId: h2aDoc.id, templateVersion: h2aDoc.version, templateDigestSha256: h2aDigest,
    };
    const trackRef: TrackTemplateRef = {
      lineage: "track", templateId: "synth.track-domain", templateVersion: "1.0.0",
      templateDigestSha256: `sha256:${"a".repeat(64)}`,
    };
    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    acceptInLedger(ledger, "track-rec-1", trackRef, "vt-1");
    const statusBefore = ledger.getEffectiveTrackStatus("track-rec-1");

    // Master ceiling comes from registered h2a template (B1):
    // actors:[human,agent,automation], max_rank:3, max_level:epic, stages:{task:verified,story:in-implementation},
    // mandated:[register-template], proofs:[ed25519-envelope,signed-receipt], own_human:[accept-release]
    const repoPolicy: GenericAutonomyPolicyOverlay = {
      actor_classes: ["human", "agent"],
      max_autonomous_create_rank: 2,
      max_autonomous_create_level: "story",
      autonomous_stage_ceiling_by_level: { task: "in-implementation", story: "scoped" },
      mandated_act_operations: ["register-template", "publish-overlay"],
      mandated_act_proof_sources: ["ed25519-envelope"],
      own_act_human_operations: ["accept-release", "approve-budget"],
      overlay_precedence: "tighten-only",
    };
    const wsPolicy: GenericAutonomyPolicyOverlay = {
      actor_classes: ["human"],
      max_autonomous_create_rank: 2,
      autonomous_stage_ceiling_by_level: { task: "scoped" },
      mandated_act_operations: ["register-template", "publish-overlay", "modify-ci"],
    };
    const wtPolicy: GenericAutonomyPolicyOverlay = {
      max_autonomous_create_rank: 1,
      max_autonomous_create_level: "task",
      own_act_human_operations: ["accept-release", "approve-budget", "merge-main"],
    };

    const mkDec = (entityId: string, targetRecordId?: string) => ({
      entityId,
      nodeType: "H2aOverlayRule",
      fields: { ruleKind: "autonomy-cap", summary: `Rule ${entityId}`, ignoredExtra: "dropped" },
      ...(targetRecordId === undefined ? {} : { targetRecordId }),
    });

    const fullReq = {
      targetRootDir: repoDir,
      registry: store,
      verdictLedger: ledger,
      harnessTemplateEnvelope: h2aRef,
      overlays: {
        repo: { policy: repoPolicy, decisions: [mkDec("dec-b"), mkDec("dec-a")] },
        workspace: {
          policy: wsPolicy,
          decisions: [mkDec("dec-ws")],
          pathVars: { workspaceId: "main-ws", memberId: "dev-01" },
        },
        worktree: {
          policy: wtPolicy,
          decisions: [mkDec("dec-wt")],
          pathVars: { worktreeSlug: "wt-feat" },
        },
      },
    };
    const res = await serializeH2aHarnessOverlay(fullReq);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const expRepoPolicy = {
      actor_classes: ["agent", "human"],
      autonomous_stage_ceiling_by_level: { story: "scoped", task: "in-implementation" },
      mandated_act_operations: ["publish-overlay", "register-template"],
      mandated_act_proof_sources: ["ed25519-envelope"],
      max_autonomous_create_level: "story",
      max_autonomous_create_rank: 2,
      overlay_precedence: "tighten-only",
      own_act_human_operations: ["accept-release", "approve-budget"],
    };
    const expWsPolicy = {
      ...expRepoPolicy,
      actor_classes: ["human"],
      autonomous_stage_ceiling_by_level: { task: "scoped" },
      mandated_act_operations: ["modify-ci", "publish-overlay", "register-template"],
    };
    const expWtPolicy = {
      ...expWsPolicy,
      max_autonomous_create_level: "task",
      max_autonomous_create_rank: 1,
      own_act_human_operations: ["accept-release", "approve-budget", "merge-main"],
    };
    const expRepoBytes = `${jcs({
      schema: "h2a.harness-overlay/v1",
      tier: "repo",
      precedence: "tighten-only",
      harnessTemplateEnvelope: h2aRef,
      effectiveAutonomyPolicy: expRepoPolicy,
      decisions: [
        { entityId: "dec-a", nodeType: "H2aOverlayRule", ruleKind: "autonomy-cap", summary: "Rule dec-a" },
        { entityId: "dec-b", nodeType: "H2aOverlayRule", ruleKind: "autonomy-cap", summary: "Rule dec-b" },
      ],
    })}\n`;
    const expWsBytes = `${jcs({
      schema: "h2a.harness-overlay/v1",
      tier: "workspace",
      precedence: "tighten-only",
      harnessTemplateEnvelope: h2aRef,
      effectiveAutonomyPolicy: expWsPolicy,
      decisions: [
        { entityId: "dec-ws", nodeType: "H2aOverlayRule", ruleKind: "autonomy-cap", summary: "Rule dec-ws" },
      ],
    })}\n`;
    const expWtBytes = `${jcs({
      schema: "h2a.harness-overlay/v1",
      tier: "worktree",
      precedence: "tighten-only",
      harnessTemplateEnvelope: h2aRef,
      effectiveAutonomyPolicy: expWtPolicy,
      decisions: [
        { entityId: "dec-wt", nodeType: "H2aOverlayRule", ruleKind: "autonomy-cap", summary: "Rule dec-wt" },
      ],
    })}\n`;
    const expLinkEntries = [
      {
        tier: "repo",
        relativePath: ".h2a/overlays/repo/harness-overlay.json",
        contentSha256: sha256(expRepoBytes),
        decisionCount: 2,
      },
      {
        tier: "workspace",
        relativePath: ".h2a/overlays/workspaces/main-ws/dev-01.json",
        contentSha256: sha256(expWsBytes),
        decisionCount: 1,
      },
      {
        tier: "worktree",
        relativePath: ".h2a/overlays/worktrees/wt-feat.json",
        contentSha256: sha256(expWtBytes),
        decisionCount: 1,
      },
    ];
    const expLinkFp = sha256(jcs({ harnessTemplateEnvelope: h2aRef, overlays: expLinkEntries }));
    const expLinkBytes = `${jcs({
      schema: "engram.h2a-harness-link-fingerprint/v1",
      harnessTemplateEnvelope: h2aRef,
      overlays: expLinkEntries,
      linkFingerprint: expLinkFp,
    })}\n`;

    // M7: literal byte expectations for every overlay artifact and the link file.
    expect(readFileSync(join(repoDir, ".h2a/overlays/repo/harness-overlay.json"), "utf8")).toBe(expRepoBytes);
    expect(readFileSync(join(repoDir, ".h2a/overlays/workspaces/main-ws/dev-01.json"), "utf8")).toBe(expWsBytes);
    expect(readFileSync(join(repoDir, ".h2a/overlays/worktrees/wt-feat.json"), "utf8")).toBe(expWtBytes);
    expect(readFileSync(join(repoDir, ".h2a/engram-harness-link.json"), "utf8")).toBe(expLinkBytes);
    expect(res.linkFingerprint).toBe(expLinkFp);

    // M3: tampered on-disk link file with forged worktree entry is OVERWRITTEN, never merged.
    const forgedEntries = [
      ...expLinkEntries,
      {
        tier: "worktree",
        relativePath: ".h2a/overlays/worktrees/forged.json",
        contentSha256: `sha256:${"f".repeat(64)}`,
        decisionCount: 99,
      },
    ];
    const forgedLink = `${jcs({
      schema: "engram.h2a-harness-link-fingerprint/v1",
      harnessTemplateEnvelope: h2aRef,
      overlays: forgedEntries,
      linkFingerprint: sha256(jcs({ harnessTemplateEnvelope: h2aRef, overlays: forgedEntries })),
    })}\n`;
    writeFileSync(join(repoDir, ".h2a/engram-harness-link.json"), forgedLink, "utf8");
    const repoOnlyRes = await serializeH2aHarnessOverlay({
      ...fullReq,
      overlays: { repo: fullReq.overlays.repo },
    });
    const expRepoOnlyEntries = [expLinkEntries[0]!];
    const expRepoOnlyFp = sha256(jcs({ harnessTemplateEnvelope: h2aRef, overlays: expRepoOnlyEntries }));
    const expRepoOnlyLink = `${jcs({
      schema: "engram.h2a-harness-link-fingerprint/v1",
      harnessTemplateEnvelope: h2aRef,
      overlays: expRepoOnlyEntries,
      linkFingerprint: expRepoOnlyFp,
    })}\n`;
    expect(repoOnlyRes).toEqual({
      ok: true,
      overlays: [{
        tier: "repo",
        relativePath: ".h2a/overlays/repo/harness-overlay.json",
        bytes: expRepoBytes,
        contentSha256: sha256(expRepoBytes),
        decisionCount: 2,
        effectiveAutonomyPolicy: expRepoPolicy,
      }],
      effectiveAutonomyPolicy: expRepoPolicy,
      linkSidecarPath: ".h2a/engram-harness-link.json",
      linkSidecarBytes: expRepoOnlyLink,
      linkFingerprint: expRepoOnlyFp,
      files: {
        ".h2a/overlays/repo/harness-overlay.json": expRepoBytes,
        ".h2a/engram-harness-link.json": expRepoOnlyLink,
      },
      wroteToDisk: true,
    });
    expect(readFileSync(join(repoDir, ".h2a/engram-harness-link.json"), "utf8")).toBe(expRepoOnlyLink);

    // B1: caller cannot supply masterBaseline; omitted repo or workspace parent is refused.
    const CROSS = "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN";
    const rSuppliedBase = await serializeH2aHarnessOverlay({
      ...fullReq, masterBaseline: repoPolicy, writeToDisk: false,
    });
    expect(rSuppliedBase.ok).toBe(false);
    if (!rSuppliedBase.ok) {
      expect(diagSites(rSuppliedBase)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.masterBaseline"]);
    }

    const rNoRepo = await serializeH2aHarnessOverlay({
      ...fullReq, overlays: { workspace: fullReq.overlays.workspace }, writeToDisk: false,
    });
    expect(rNoRepo.ok).toBe(false);
    if (!rNoRepo.ok) expect(diagSites(rNoRepo)).toEqual([`${CROSS}@input.overlays.repo`]);

    const rNoWs = await serializeH2aHarnessOverlay({
      ...fullReq,
      overlays: { repo: fullReq.overlays.repo, worktree: fullReq.overlays.worktree },
      writeToDisk: false,
    });
    expect(rNoWs.ok).toBe(false);
    if (!rNoWs.ok) expect(diagSites(rNoWs)).toEqual([`${CROSS}@input.overlays.workspace`]);

    // B1 & B1' & HM04b: worktree looser than repo (across workspace inheriting repo) refused via lot 0.2 order.
    const relaxCases: ReadonlyArray<readonly [GenericAutonomyPolicyOverlay, string]> = [
      [{ actor_classes: ["human", "agent"] }, `${CROSS}@input.overlays.worktree.policy.actor_classes`],
      [{ max_autonomous_create_rank: 3 }, `${CROSS}@input.overlays.worktree.policy.max_autonomous_create_rank`],
      [{ max_autonomous_create_level: "epic" }, `${CROSS}@input.overlays.worktree.policy.max_autonomous_create_level`],
      [
        { autonomous_stage_ceiling_by_level: { task: "verified" } },
        `${CROSS}@input.overlays.worktree.policy.autonomous_stage_ceiling_by_level.task`,
      ],
      [
        { mandated_act_operations: ["register-template"] },
        `${CROSS}@input.overlays.worktree.policy.mandated_act_operations`,
      ],
      [
        { mandated_act_operations: ["register-template", "other-op"] },
        `${CROSS}@input.overlays.worktree.policy.mandated_act_operations`,
      ],
      [
        { mandated_act_proof_sources: ["ed25519-envelope", "signed-receipt"] },
        `${CROSS}@input.overlays.worktree.policy.mandated_act_proof_sources`,
      ],
      [
        { own_act_human_operations: ["accept-release"] },
        `${CROSS}@input.overlays.worktree.policy.own_act_human_operations`,
      ],
    ];
    for (const [badWtPolicy, expectedSite] of relaxCases) {
      const bad = await serializeH2aHarnessOverlay({
        ...fullReq,
        overlays: {
          repo: fullReq.overlays.repo,
          workspace: {
            policy: { actor_classes: ["human"] },
            decisions: [],
            pathVars: { workspaceId: "w", memberId: "m" },
          },
          worktree: { policy: badWtPolicy, decisions: [], pathVars: { worktreeSlug: "wt" } },
        },
        writeToDisk: false,
      });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(diagSites(bad)).toEqual([expectedSite]);
    }
    // B1' Probes R1 & R2 + N07, N08, N31: lot 0.2 single-order refusals on repo tier against master.
    const repoBadCases: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [{ max_autonomous_create_rank: 4 }, `${CROSS}@input.overlays.repo.policy.max_autonomous_create_rank`],
      [
        { autonomous_stage_ceiling_by_level: { epic: "closed" } },
        `${CROSS}@input.overlays.repo.policy.autonomous_stage_ceiling_by_level.epic`,
      ],
      [
        { autonomous_stage_ceiling_by_level: { saga: "scoped" } },
        `${CROSS}@input.overlays.repo.policy.autonomous_stage_ceiling_by_level.saga`,
      ],
      [
        { max_autonomous_create_level: "undeclared" },
        `${CROSS}@input.overlays.repo.policy.max_autonomous_create_level`,
      ],
      [
        { max_autonomous_create_rank: 1, max_autonomous_create_level: "story" },
        `${CROSS}@input.overlays.repo.policy.max_autonomous_create_level`,
      ],
      [{ actor_classes: ["human", "rogue-bot"] }, `${CROSS}@input.overlays.repo.policy.actor_classes`],
      [{ actor_classes: [] }, `${CROSS}@input.overlays.repo.policy.actor_classes`],
      [{ actor_classes: ["human", "human"] }, `${CROSS}@input.overlays.repo.policy.actor_classes`],
      [{ unknown_policy_key: 1 }, `${CROSS}@input.overlays.repo.policy.unknown_policy_key`],
    ];
    for (const [badRepoPolicy, expectedSite] of repoBadCases) {
      const rBad = await serializeH2aHarnessOverlay({
        ...fullReq,
        overlays: { repo: { policy: badRepoPolicy, decisions: [] } },
        writeToDisk: false,
      });
      expect(rBad.ok).toBe(false);
      if (!rBad.ok) expect(diagSites(rBad)).toEqual([expectedSite]);
    }
    // B1' Probe R2 axis 2: adding mandated_act_proof_sources when master states none is a lot 0.2 widening -> refused.
    const npDoc = makeH2aTemplate({ id: "synth.h2a-noproofs", omitProofSources: true });
    const npDigest = await registerDoc(store, npDoc, "tx-h2a-np");
    const rAddProof = await serializeH2aHarnessOverlay({
      ...fullReq,
      harnessTemplateEnvelope: {
        lineage: "h2a", templateId: npDoc.id, templateVersion: npDoc.version, templateDigestSha256: npDigest,
      },
      overlays: { repo: { policy: { mandated_act_proof_sources: ["any-proof"] }, decisions: [] } },
      writeToDisk: false,
    });
    expect(rAddProof.ok).toBe(false);
    if (!rAddProof.ok) {
      expect(diagSites(rAddProof)).toEqual([`${CROSS}@input.overlays.repo.policy.mandated_act_proof_sources`]);
    }
    // N06: cyclic state machine (s1 <-> s2) refuses non-strict stage jump s1 -> s2.
    const cycDoc = makeH2aTemplate({ id: "synth.h2a-cyclic", cyclicStages: true });
    const cycDigest = await registerDoc(store, cycDoc, "tx-h2a-cyc");
    const rCycStage = await serializeH2aHarnessOverlay({
      ...fullReq,
      harnessTemplateEnvelope: {
        lineage: "h2a", templateId: cycDoc.id, templateVersion: cycDoc.version, templateDigestSha256: cycDigest,
      },
      overlays: { repo: { policy: { autonomous_stage_ceiling_by_level: { task: "s2" } }, decisions: [] } },
      writeToDisk: false,
    });
    expect(rCycStage.ok).toBe(false);
    if (!rCycStage.ok) {
      expect(diagSites(rCycStage)).toEqual([
        `${CROSS}@input.overlays.repo.policy.autonomous_stage_ceiling_by_level.task`,
      ]);
    }
    // m-1 & m-7 (R-B1d): adding max_autonomous_create_level or overlay_precedence when parent omits it succeeds.
    const expSingleH2aRes = (
      envRef: H2aTemplateRef,
      effPol: GenericAutonomyPolicyOverlay,
      decisions: readonly Record<string, unknown>[] = [],
      wroteToDisk = false,
    ) => {
      const bytes = `${jcs({
        schema: "h2a.harness-overlay/v1",
        tier: "repo",
        precedence: "tighten-only",
        harnessTemplateEnvelope: envRef,
        effectiveAutonomyPolicy: effPol,
        decisions,
      })}\n`;
      const contentSha256 = sha256(bytes);
      const entries = [{
        tier: "repo", relativePath: ".h2a/overlays/repo/harness-overlay.json",
        contentSha256, decisionCount: decisions.length,
      }];
      const linkFingerprint = sha256(jcs({ harnessTemplateEnvelope: envRef, overlays: entries }));
      const linkSidecarBytes = `${jcs({
        schema: "engram.h2a-harness-link-fingerprint/v1",
        harnessTemplateEnvelope: envRef,
        overlays: entries,
        linkFingerprint,
      })}\n`;
      return {
        ok: true,
        overlays: [{
          tier: "repo", relativePath: ".h2a/overlays/repo/harness-overlay.json",
          bytes, contentSha256, decisionCount: decisions.length, effectiveAutonomyPolicy: effPol,
        }],
        effectiveAutonomyPolicy: effPol,
        linkSidecarPath: ".h2a/engram-harness-link.json",
        linkSidecarBytes,
        linkFingerprint,
        files: {
          ".h2a/overlays/repo/harness-overlay.json": bytes,
          ".h2a/engram-harness-link.json": linkSidecarBytes,
        },
        wroteToDisk,
      };
    };
    const expFullMasterPolicy: GenericAutonomyPolicyOverlay = {
      actor_classes: ["agent", "automation", "human"],
      autonomous_stage_ceiling_by_level: { story: "in-implementation", task: "verified" },
      mandated_act_operations: ["register-template"],
      mandated_act_proof_sources: ["ed25519-envelope", "signed-receipt"],
      max_autonomous_create_level: "epic",
      max_autonomous_create_rank: 3,
      overlay_precedence: "tighten-only",
      own_act_human_operations: ["accept-release"],
    };
    const noLvlDoc = makeH2aTemplate({ id: "synth.h2a-nolvl", omitCreateLevel: true });
    const noLvlDigest = await registerDoc(store, noLvlDoc, "tx-h2a-nolvl");
    const noLvlRef: H2aTemplateRef = {
      lineage: "h2a", templateId: noLvlDoc.id, templateVersion: noLvlDoc.version, templateDigestSha256: noLvlDigest,
    };
    const rAddLvl = await serializeH2aHarnessOverlay({
      ...fullReq, harnessTemplateEnvelope: noLvlRef,
      overlays: { repo: { policy: { max_autonomous_create_level: "epic" }, decisions: [] } },
      writeToDisk: false,
    });
    expect(rAddLvl).toEqual(expSingleH2aRes(noLvlRef, expFullMasterPolicy));

    const noPrecDoc = makeH2aTemplate({ id: "synth.h2a-noprec", omitOverlayPrecedence: true });
    const noPrecDigest = await registerDoc(store, noPrecDoc, "tx-h2a-noprec");
    const noPrecRef: H2aTemplateRef = {
      lineage: "h2a", templateId: noPrecDoc.id, templateVersion: noPrecDoc.version, templateDigestSha256: noPrecDigest,
    };
    const rAddPrec = await serializeH2aHarnessOverlay({
      ...fullReq, harnessTemplateEnvelope: noPrecRef,
      overlays: { repo: { policy: { overlay_precedence: "tighten-only" }, decisions: [] } },
      writeToDisk: false,
    });
    expect(rAddPrec).toEqual(expSingleH2aRes(noPrecRef, expFullMasterPolicy));

    // m-7 (T10): duplicate operations allowed by lot 0.2 are deduplicated and sorted in projected overlay.
    const rDupOps = await serializeH2aHarnessOverlay({
      ...fullReq,
      overlays: {
        repo: {
          policy: {
            mandated_act_operations: ["register-template", "publish-overlay", "publish-overlay"],
            own_act_human_operations: ["accept-release", "accept-release"],
          },
          decisions: [],
        },
      },
      writeToDisk: false,
    });
    expect(rDupOps).toEqual(expSingleH2aRes(h2aRef, {
      ...expFullMasterPolicy,
      mandated_act_operations: ["publish-overlay", "register-template"],
    }));

    // m-7 (R-B1g, R-B1h): invalid or missing master autonomy_policy refuses with MM_DOMAIN_POLICY_INVALID.
    const badMasterApDoc = structuredClone(h2aDoc) as unknown as Record<string, unknown>;
    (
      (badMasterApDoc.domain_policies as Record<string, Record<string, unknown>>).autonomy_policy!
    ).actor_classes = [];
    const rBadMasterAp = await serializeH2aHarnessOverlay({
      ...fullReq,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: true, status: "found", record: { templateEnvelope: h2aRef, document: badMasterApDoc },
        }),
      } as unknown as LineageRegistryStore,
      overlays: { repo: { policy: {}, decisions: [] } },
      writeToDisk: false,
    });
    expect(rBadMasterAp.ok).toBe(false);
    if (!rBadMasterAp.ok) {
      expect(diagSites(rBadMasterAp)).toEqual([
        "MM_DOMAIN_POLICY_INVALID@template.domain_policies.autonomy_policy.actor_classes",
      ]);
    }
    const noMasterApDoc = structuredClone(h2aDoc) as unknown as Record<string, unknown>;
    delete (noMasterApDoc.domain_policies as Record<string, unknown>).autonomy_policy;
    const rNoMasterAp = await serializeH2aHarnessOverlay({
      ...fullReq,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: true, status: "found", record: { templateEnvelope: h2aRef, document: noMasterApDoc },
        }),
      } as unknown as LineageRegistryStore,
      overlays: { repo: { policy: {}, decisions: [] } },
      writeToDisk: false,
    });
    expect(rNoMasterAp.ok).toBe(false);
    if (!rNoMasterAp.ok) {
      expect(diagSites(rNoMasterAp)).toEqual(["MM_DOMAIN_POLICY_INVALID@template.domain_policies.autonomy_policy"]);
    }

    // HM14: invalid h2a declaration precedence is refused via lot 0.2 validateFileProjectionsAndOverlay.
    const badPrecDoc = structuredClone(h2aDoc) as unknown as Record<string, unknown>;
    const badProjs = badPrecDoc.file_projections as Record<string, Record<string, unknown>>;
    badProjs.default_harness_overlay!.precedence = "loosen";
    const rBadDeclPrec = await serializeH2aHarnessOverlay({
      ...fullReq,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: true, status: "found", record: { templateEnvelope: h2aRef, document: badPrecDoc },
        }),
      } as unknown as LineageRegistryStore,
      overlays: { repo: { policy: { actor_classes: ["human"] }, decisions: [] } },
      writeToDisk: false,
    });
    expect(rBadDeclPrec.ok).toBe(false);
    if (!rBadDeclPrec.ok) {
      expect(diagSites(rBadDeclPrec)).toEqual([
        `${CROSS}@template.file_projections.default_harness_overlay.precedence`,
      ]);
    }
    // Undeclared nodeType reports the original decision index (not sorted index).
    const rBadNodeType = await serializeH2aHarnessOverlay({
      ...fullReq,
      overlays: {
        repo: {
          policy: repoPolicy,
          decisions: [
            { entityId: "z-ok", nodeType: "H2aOverlayRule", fields: { summary: "ok" } },
            { entityId: "a-bad", nodeType: "UnknownNode", fields: { summary: "bad" } },
          ],
        },
      },
      writeToDisk: false,
    });
    expect(rBadNodeType.ok).toBe(false);
    if (!rBadNodeType.ok) {
      expect(diagSites(rBadNodeType)).toEqual([
        "MM_FILE_SHAPE_LINEAGE_FORBIDDEN@input.overlays.repo.decisions[1].nodeType",
      ]);
    }

    // M2 & m-7: all 4 forms (absent, stated undefined, null, "unknown") of verdictLedger are refused.
    const badLedgers: ReadonlyArray<Record<string, unknown>> = [
      {
        targetRootDir: repoDir, registry: store,
        harnessTemplateEnvelope: h2aRef, overlays: { repo: fullReq.overlays.repo },
      },
      { ...fullReq, verdictLedger: undefined },
      { ...fullReq, verdictLedger: null },
      { ...fullReq, verdictLedger: "unknown" },
    ];
    for (const reqNoLedger of badLedgers) {
      const r = await serializeH2aHarnessOverlay(reqNoLedger);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.verdictLedger"]);
    }

    // Cross-lineage .track refusals (m-6: policy and decisions only, overlayDelta deleted):
    // keys (HM01), prose (HM02/03), encoded path (HM02/03), policy (HM08), decisions (HM09).
    const mkCrossDec = (fields: Record<string, unknown>) => ({
      decisions: [{ entityId: "d-x", nodeType: "H2aOverlayRule", fields }],
    });
    const crossCases: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [
        mkCrossDec({ targetPath: ".track/events.jsonl" }),
        `${CROSS}@input.overlays.repo.decisions[0].fields.targetPath`,
      ],
      [mkCrossDec({ manifest: "track.ontology.yaml" }), `${CROSS}@input.overlays.repo.decisions[0].fields.manifest`],
      [
        mkCrossDec({ ref: { lineage: "track", templateId: "synth.track-domain" } }),
        `${CROSS}@input.overlays.repo.decisions[0].fields.ref.lineage`,
      ],
      [
        mkCrossDec({ override: { verdictAuthority: "track" } }),
        `${CROSS}@input.overlays.repo.decisions[0].fields.override.verdictAuthority`,
      ],
      [mkCrossDec({ trackTemplateRef: "x" }), `${CROSS}@input.overlays.repo.decisions[0].fields.trackTemplateRef`],
      [mkCrossDec({ ".track/x": "ok" }), `${CROSS}@input.overlays.repo.decisions[0].fields..track/x`],
      [mkCrossDec({ summary: "see .track/x for details" }), `${CROSS}@input.overlays.repo.decisions[0].fields.summary`],
      [mkCrossDec({ summary: "%2etrack/events.jsonl" }), `${CROSS}@input.overlays.repo.decisions[0].fields.summary`],
      [
        { policy: { mandated_act_operations: ["register-template", ".track/write"] } },
        `${CROSS}@input.overlays.repo.policy.mandated_act_operations[1]`,
      ],
      [
        mkCrossDec({ summary: "edit .track/head.json" }),
        `${CROSS}@input.overlays.repo.decisions[0].fields.summary`,
      ],
    ];
    for (const [repoOverride, expectedSite] of crossCases) {
      const bad = await serializeH2aHarnessOverlay({
        ...fullReq,
        overlays: { repo: { ...fullReq.overlays.repo, ...repoOverride } },
        writeToDisk: false,
      });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(diagSites(bad)).toEqual([expectedSite]);
    }
    const rClosedDelta = await serializeH2aHarnessOverlay({
      ...fullReq,
      overlays: { repo: { ...fullReq.overlays.repo, overlayDelta: { note: "rejected" } } },
      writeToDisk: false,
    });
    expect(rClosedDelta.ok).toBe(false);
    if (!rClosedDelta.ok) {
      expect(diagSites(rClosedDelta)).toEqual([`${CROSS}@input.overlays.repo.overlayDelta`]);
    }

    // Never replace or target a recorded Track verdict (including blocked Track verdict: Probe R8 / N14).
    const blkTrackRes = ledger.recordVerdict({
      verdictId: "vt-blk-1", targetRecordId: "track-blk-1", gateScope: "project-domain",
      verdictAuthority: "track", origin: "track-analyst", engineKind: "rules-decision-engine",
      verdict: "block", proposalDisposition: "refused", appliedRuleIds: ["d1"],
      rationale: "blocked by track", templateRef: trackRef,
    });
    expect(blkTrackRes.ok).toBe(true);
    for (const targetRec of ["track-rec-1", "track-blk-1"]) {
      const touchVerdict = await serializeH2aHarnessOverlay({
        ...fullReq,
        overlays: { repo: { policy: repoPolicy, decisions: [mkDec("dec-v", targetRec)] } },
        writeToDisk: false,
      });
      expect(touchVerdict.ok).toBe(false);
      if (!touchVerdict.ok) {
        expect(diagSites(touchVerdict)).toEqual([`${CROSS}@input.overlays.repo.decisions[0].targetRecordId`]);
      }
    }
    expect(ledger.getEffectiveTrackStatus("track-rec-1")).toEqual(statusBefore);
    expect(existsSync(join(repoDir, ".track"))).toBe(false);

    // HM13: overlay path colliding with .h2a/engram-harness-link.json refuses.
    const colDoc = makeH2aTemplate({ id: "synth.h2a-collide", collideLink: true });
    const colDigest = await registerDoc(store, colDoc, "tx-col");
    const rCol = await serializeH2aHarnessOverlay({
      ...fullReq,
      harnessTemplateEnvelope: {
        lineage: "h2a", templateId: colDoc.id, templateVersion: colDoc.version, templateDigestSha256: colDigest,
      },
      overlays: { repo: { policy: repoPolicy, decisions: [] } },
      writeToDisk: false,
    });
    expect(rCol.ok).toBe(false);
    if (!rCol.ok) {
      expect(diagSites(rCol)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@file_projections.default_harness_overlay"]);
    }

    // HM14: distinct tier paths enforced when repo and workspace resolve to the same path.
    const dupTierDoc = makeH2aTemplate({ id: "synth.h2a-duptier", collideTiers: true });
    const dupTierDigest = await registerDoc(store, dupTierDoc, "tx-dupt");
    const rDupTier = await serializeH2aHarnessOverlay({
      ...fullReq,
      harnessTemplateEnvelope: {
        lineage: "h2a",
        templateId: dupTierDoc.id,
        templateVersion: dupTierDoc.version,
        templateDigestSha256: dupTierDigest,
      },
      overlays: {
        repo: { policy: repoPolicy, decisions: [] },
        workspace: { policy: { actor_classes: ["human"] }, decisions: [] },
      },
      writeToDisk: false,
    });
    expect(rDupTier.ok).toBe(false);
    if (!rDupTier.ok) {
      expect(diagSites(rDupTier)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@file_projections.default_harness_overlay"]);
    }

    // HM17: D7 privacy deny-list screens h2a overlay decisions.
    const rH2aD7 = await serializeH2aHarnessOverlay({
      ...fullReq,
      overlays: {
        repo: {
          policy: repoPolicy,
          decisions: [{ entityId: "d-pii", nodeType: "H2aOverlayRule", fields: { summary: "Email dave@example.com" } }],
        },
      },
      writeToDisk: false,
    });
    expect(rH2aD7.ok).toBe(false);
    if (!rH2aD7.ok) {
      expect(diagSites(rH2aD7)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@overlays[0].decisions[0].summary"]);
    }

    // YAML format produces exact literal YAML bytes (not compared to own output) and regenerates over tamper.
    const yamlDir = makeTempRepo();
    const yamlDoc = makeH2aTemplate({ id: "synth.h2a-yaml", format: "yaml" });
    const yamlDigest = await registerDoc(store, yamlDoc, "tx-yaml");
    const yamlRef: H2aTemplateRef = {
      lineage: "h2a", templateId: yamlDoc.id, templateVersion: yamlDoc.version, templateDigestSha256: yamlDigest,
    };
    const yamlReq = {
      targetRootDir: yamlDir, registry: store, verdictLedger: ledger, harnessTemplateEnvelope: yamlRef,
      overlays: { repo: { policy: { actor_classes: ["human"] }, decisions: [] } },
    };
    const yRes = await serializeH2aHarnessOverlay(yamlReq);
    expect(yRes.ok).toBe(true);
    const expectedYaml = [
      "decisions: []",
      "effectiveAutonomyPolicy:",
      "  actor_classes:",
      "    - human",
      "  autonomous_stage_ceiling_by_level:",
      "    story: in-implementation",
      "    task: verified",
      "  mandated_act_operations:",
      "    - register-template",
      "  mandated_act_proof_sources:",
      "    - ed25519-envelope",
      "    - signed-receipt",
      "  max_autonomous_create_level: epic",
      "  max_autonomous_create_rank: 3",
      "  overlay_precedence: tighten-only",
      "  own_act_human_operations:",
      "    - accept-release",
      "harnessTemplateEnvelope:",
      "  lineage: h2a",
      `  templateDigestSha256: ${yamlDigest}`,
      "  templateId: synth.h2a-yaml",
      "  templateVersion: 1.0.0",
      "precedence: tighten-only",
      "schema: h2a.harness-overlay/v1",
      "tier: repo",
      "",
    ].join("\n");
    const yamlPath = join(yamlDir, ".h2a/overlays/repo/harness-overlay.yaml");
    expect(readFileSync(yamlPath, "utf8")).toBe(expectedYaml);
    writeFileSync(yamlPath, "tampered: true\n", "utf8");
    expect(readFileSync(yamlPath, "utf8")).toBe("tampered: true\n");
    const yRegen = await serializeH2aHarnessOverlay(yamlReq);
    expect(yRegen.ok).toBe(true);
    expect(readFileSync(yamlPath, "utf8")).toBe(expectedYaml);
  });

  it("matches Track track-owner-table-policy/v1 exactly and screens snapshots with owner-table and D7", async () => {
    expect([...OWNER_VISIBLE_FIELD_NAMES].sort()).toEqual(["facts", "nextAction", "ownerRequest", "ownerSummary"]);
    const store = await openTestRegistry();
    const v1Doc = makeTrackTemplateV1();
    const v1Digest = await registerDoc(store, v1Doc, "tx-ot");
    const ref: TrackTemplateRef = {
      lineage: "track", templateId: v1Doc.id, templateVersion: v1Doc.version, templateDigestSha256: v1Digest,
    };
    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    acceptInLedger(ledger, "p-b", ref, "vp-1");
    acceptInLedger(ledger, "p-e", ref, "vp-2");
    acceptInLedger(ledger, "p-ent", ref, "vp-3");
    acceptInLedger(ledger, "p-row", ref, "vp-4");
    acceptInLedger(ledger, "p-sum", ref, "vp-5");

    const policy = {
      salt: "s",
      privateTermHashes: [
        sha256HexRaw("s:helios"),
        sha256HexRaw("scobalt"),
        `alt:${sha256HexRaw("alt:orion")}`,
        { salt: "obj", hash: sha256HexRaw("obj:vega") },
        { hash: sha256HexRaw("s:altair") },
      ],
    };
    const unsaltedPolicy = { privateTermHashes: [sha256HexRaw("polaris"), { hash: sha256HexRaw("sirius") }] };
    const emptySaltPolicy = { salt: "", privateTermHashes: [sha256HexRaw("helios")] };
    const entryEmptySaltPolicy = { salt: "top", privateTermHashes: [{ salt: "", hash: sha256HexRaw("helios") }] };
    const spaceSaltPolicy = { privateTermHashes: [` :${sha256HexRaw(" :helios")}`] };
    // M5' & N04: build the banned stems from byte arrays so no source line spells them in clear.
    const stem1 = Buffer.from([0x68, 0x6f, 0x6e, 0x6e, 0xc3, 0xaa, 0x74]).toString("utf8");
    const stem2 = Buffer.from([0x68, 0x6f, 0x6e, 0x6e, 0x65, 0x74]).toString("utf8");
    const stem3 = Buffer.from([0x68, 0x6f, 0x6e, 0x65, 0x73, 0x74, 0x6c, 0x79]).toString("utf8");
    const stemNfd = Buffer.from([0x68, 0x6f, 0x6e, 0x6e, 0x65, 0xcc, 0x81, 0x74]).toString("utf8");
    const boundRec: LiveRegistryTrackRecord = {
      recordId: "p-b", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: ref, kind: "event", streamSeq: 1,
      event: {
        id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
        at: NOW, by: "human:lead", payload: { profile: { ...ref } },
      },
    };
    const runWith = async (
      payload: Record<string, unknown>,
      otPolicy: unknown,
      extraRecs: readonly LiveRegistryTrackRecord[] = [],
      projectionId = "state_slice",
    ) => {
      const dir = makeTempRepo();
      writeOntologyYaml(dir, ref);
      const res = await serializeProjectPrSlice({
        targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
        derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/ot", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
        mandateId: "m-ot", templateRef: ref, projectionId, ownerTablePolicy: otPolicy,
        records: [
          boundRec,
          {
            recordId: "p-e", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
            domain: "project", templateRef: ref, kind: "event", streamSeq: 2,
            event: {
              id: ULID_2, type: "item.created", aggregate: "item", aggregateId: ULID_2,
              at: NOW, by: "human:lead", payload: payload as Record<string, never>,
            },
          },
          ...extraRecs,
        ],
      });
      return { res, hasTrack: existsSync(join(dir, ".track")) };
    };

    const violations: ReadonlyArray<readonly [string, Record<string, unknown>, unknown, string]> = [
      [
        "sha256 colon digest",
        { ownerSummary: `Hash sha256:${"a".repeat(16)}` },
        policy,
        "events[1].payload.ownerSummary",
      ],
      [
        "sha256 equals digest",
        { ownerSummary: `Hash sha256=${"b".repeat(16)}` },
        policy,
        "events[1].payload.ownerSummary",
      ],
      ["ULID", { ownerRequest: `Linked to ${ULID_1}` }, policy, "events[1].payload.ownerRequest"],
      ["commit hash", { nextAction: "Check revision a1b2c3d" }, policy, "events[1].payload.nextAction"],
      ["jargon aggregateId", { facts: "Inspect aggregateId value" }, policy, "events[1].payload.facts"],
      ["jargon tmux", { facts: "Restart tmux pane" }, policy, "events[1].payload.facts"],
      ["jargon claude:", { facts: "Run claude:opus now" }, policy, "events[1].payload.facts"],
      // m-1: WP token check applies to facts and nextAction (as Track's Fait / A faire columns).
      ["WP internal token in facts", { facts: "Finish WP-12 today" }, policy, "events[1].payload.facts"],
      ["WP internal token in nextAction", { nextAction: "Close WP-7 now" }, policy, "events[1].payload.nextAction"],
      ["private path /home", { facts: "See /home/alice/secret.txt" }, policy, "events[1].payload.facts"],
      ["private path /Users", { facts: "See /Users/alice/secret.txt" }, policy, "events[1].payload.facts"],
      ["private path /var/folders", { facts: "See /var/folders/x/y" }, policy, "events[1].payload.facts"],
      ["banned stem 1 NFC", { ownerSummary: `Soyons ${stem1}es ici` }, policy, "events[1].payload.ownerSummary"],
      ["banned stem 2", { ownerSummary: `Avec ${stem2}ete totale` }, policy, "events[1].payload.ownerSummary"],
      ["banned stem 3", { ownerSummary: `${stem3} it ships` }, policy, "events[1].payload.ownerSummary"],
      ["banned stem NFD (N04)", { ownerSummary: `Restons ${stemNfd}es` }, policy, "events[1].payload.ownerSummary"],
      ["salted s:tok", { ownerSummary: "Ship the Helios feature" }, policy, "events[1].payload.ownerSummary"],
      ["salted s+tok (N01)", { ownerSummary: "Ship cobalt release" }, policy, "events[1].payload.ownerSummary"],
      ["NFD mark-stripped (N02)", { ownerSummary: "Livrer hélios demain" }, policy, "events[1].payload.ownerSummary"],
      ["hyphen split token (N03)", { ownerSummary: "Module projet-helios" }, policy, "events[1].payload.ownerSummary"],
      ["inline salt:hex", { ownerSummary: "Launch orion pilot" }, policy, "events[1].payload.ownerSummary"],
      ["object {salt,hash}", { ownerSummary: "Launch vega pilot" }, policy, "events[1].payload.ownerSummary"],
      [
        "object inherits top salt (N05)",
        { ownerSummary: "Launch altair pilot" },
        policy,
        "events[1].payload.ownerSummary",
      ],
      [
        "unsalted string hash",
        { ownerSummary: "Launch polaris pilot" },
        unsaltedPolicy,
        "events[1].payload.ownerSummary",
      ],
      [
        "unsalted object hash",
        { ownerSummary: "Launch sirius pilot" },
        unsaltedPolicy,
        "events[1].payload.ownerSummary",
      ],
      // m-2: empty top salt, empty entry salt overriding top salt, and untrimmed whitespace inline salt.
      ["m-2 empty top salt", { ownerSummary: "Ship helios" }, emptySaltPolicy, "events[1].payload.ownerSummary"],
      ["m-2 empty entry salt", { ownerSummary: "Ship helios" }, entryEmptySaltPolicy, "events[1].payload.ownerSummary"],
      ["m-2 untrimmed salt", { ownerSummary: "Ship helios" }, spaceSaltPolicy, "events[1].payload.ownerSummary"],
      // PR10: nested owner field inheritance (facts WP token + ownerSummary private term).
      [
        "nested facts WP field",
        { facts: { detail: ["Check WP-99 status"] } },
        policy,
        "events[1].payload.facts.detail[0]",
      ],
      [
        "nested ownerSummary field",
        { ownerSummary: { detail: ["Ship helios now"] } },
        policy,
        "events[1].payload.ownerSummary.detail[0]",
      ],
    ];
    for (const [label, payload, otPol, expPath] of violations) {
      const { res, hasTrack } = await runWith(payload, otPol);
      expect(res.ok, label).toBe(false);
      if (!res.ok) expect(diagSites(res), label).toEqual([`MM_PRIVACY_DENYLIST_VIOLATION@${expPath}`]);
      expect(hasTrack, label).toBe(false);
    }

    // Track negative conformance (B2 Probe P5 + m-1 Probe R5 + m-5 full literal result):
    // 40-digit number, LOT-3, WP in ownerRequest/ownerSummary, and non-owner field are ACCEPTED.
    const okNonMatchPayload = {
      ownerRequest: "Finish WP-12 today",
      ownerSummary: `Ticket ${"1".repeat(40)}, LOT-3 and WP-12 ready`,
      title: `Internal WP-12 ${ULID_1} tmux`,
    };
    const { res: okNonMatch } = await runWith(okNonMatchPayload, policy);
    const nmEv1 = {
      id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
      at: NOW, by: "human:lead", payload: { profile: { ...ref } },
    };
    const nmEv2 = {
      id: ULID_2, type: "item.created", aggregate: "item", aggregateId: ULID_2,
      at: NOW, by: "human:lead", payload: okNonMatchPayload,
    };
    const nmH1 = sha256(jcs(nmEv1));
    const nmH2 = sha256(jcs(nmEv2));
    const nmJsonl =
      `${jcs({ ...nmEv1, seq: 1, prevHash: null, contentHash: nmH1 })}\n` +
      `${jcs({ ...nmEv2, seq: 1, prevHash: nmH1, contentHash: nmH2 })}\n`;
    const nmHeadObj = { streamLength: 2, lastContentHash: nmH2 };
    const nmHead = `${jcs(nmHeadObj)}\n`;
    const nmState = `${jcs({ streamLength: 2, state: { decisions: [], items: [] } })}\n`;
    const nmFp = sha256(jcs({
      templateRef: ref, eventJournalSha256: sha256(nmJsonl),
      stateSnapshotSha256: sha256(nmState), head: nmHeadObj,
    }));
    const nmLink = `${jcs({
      schema: "engram.track-pr-link-fingerprint/v1", producer: "engram", acceptor: "track-control",
      registryAuthority: "engram", contentMode: "both", templateRef: ref,
      eventJournalPath: ".track/events.jsonl", eventJournalSha256: sha256(nmJsonl),
      stateSnapshotPath: ".track/state.snapshot.json", stateSnapshotSchema: "track.state-snapshot/v1",
      stateSnapshotSha256: sha256(nmState), headPath: ".track/head.json", head: nmHeadObj, linkFingerprint: nmFp,
    })}\n`;
    expect(okNonMatch).toEqual({
      ok: true, producer: "engram", acceptor: "track-control", registryAuthority: "engram", contentMode: "both",
      templateRef: ref, eventJournalPath: ".track/events.jsonl", eventJournalSha256: sha256(nmJsonl),
      stateSnapshotPath: ".track/state.snapshot.json", stateSnapshotSchema: "track.state-snapshot/v1",
      stateSnapshotSha256: sha256(nmState), headPath: ".track/head.json", head: nmHeadObj,
      linkSidecarPath: ".track/engram-link.json", linkFingerprint: nmFp, contentDigestSha256: sha256(nmLink),
      files: {
        ".track/events.jsonl": nmJsonl, ".track/head.json": nmHead,
        ".track/state.snapshot.json": nmState, ".track/engram-link.json": nmLink,
      },
      wroteToDisk: true, excludedRecordIds: [],
    });

    // PR12: owner-table violation inside state snapshot entity.
    const { res: rSnapOwner } = await runWith({ note: "clean" }, policy, [
      {
        recordId: "p-ent", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: ULID_2,
        entity: { status: "on-track", stage: "scoped", ownerSummary: "Deploy helios now" },
      },
    ]);
    expect(rSnapOwner.ok).toBe(false);
    if (!rSnapOwner.ok) {
      expect(diagSites(rSnapOwner)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@snapshot.state.items[0].ownerSummary"]);
    }

    // PR13: D7 PII in state-entity and in report-row, plus custom D7 salted deny-list.
    const { res: rSnapD7 } = await runWith({ note: "clean" }, policy, [
      {
        recordId: "p-ent", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: ULID_2,
        entity: { status: "on-track", stage: "scoped", note: "Contact bob@example.com" },
      },
    ]);
    expect(rSnapD7.ok).toBe(false);
    if (!rSnapD7.ok) expect(diagSites(rSnapD7)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@snapshot.state.items[0].note"]);

    const { res: rRepD7 } = await runWith(
      { note: "clean" },
      policy,
      [
        {
          recordId: "p-row", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "report-row",
          row: makeReportRow(ULID_2, "Notify carol@example.com", "TO-DO", "in-progress"),
        },
        {
          recordId: "p-sum", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "report-summary",
          baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
          wpTotals: { done: 0, active: 1, dropped: 0, pct: 0 },
          coverage: { projected: 1, rendered: 1, omitted: [], aggregated: [] },
          decisions: [], wpTree: [],
        },
      ],
      "report_slice",
    );
    expect(rRepD7.ok).toBe(false);
    if (!rRepD7.ok) {
      expect(diagSites(rRepD7)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@snapshot.report.buckets.TO-DO[0].title"]);
    }

    const d7Hash = hashConfidentialTermV1({ term: "zephyr", salt: "d7-salt" });
    expect(d7Hash.ok).toBe(true);
    if (!d7Hash.ok) return;
    const customList = createConfidentialityDenyListV1({
      version: "custom-d7/v1",
      saltedTermHashes: [d7Hash.value],
      deterministicPatterns: [],
      piiCategoryRules: [...PII_CATEGORY_RULES_V1],
    });
    expect(customList.ok).toBe(true);
    if (!customList.ok) return;
    const customDir = makeTempRepo();
    writeOntologyYaml(customDir, ref);
    const rCustomD7 = await serializeProjectPrSlice({
      targetRootDir: customDir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/d7", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-d7", templateRef: ref, projectionId: "state_slice",
      privacy: { denyList: customList.value, termSalt: "d7-salt" },
      records: [
        boundRec,
        {
          recordId: "p-e", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "event", streamSeq: 2,
          event: {
            id: ULID_2, type: "item.created", aggregate: "item", aggregateId: ULID_2,
            at: NOW, by: "human:lead", payload: { note: "Launch zephyr soon" },
          },
        },
      ],
    });
    expect(rCustomD7.ok).toBe(false);
    if (!rCustomD7.ok) expect(diagSites(rCustomD7)).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@events[1].payload.note"]);

    // Invalid OwnerTablePolicy entry shapes fail closed.
    const badPolRes = await runWith({ note: "clean" }, { privateTermHashes: ["not-64-hex"] });
    expect(badPolRes.res.ok).toBe(false);
    if (!badPolRes.res.ok) {
      expect(diagSites(badPolRes.res)).toEqual([
        "MM_PRIVACY_DENYLIST_VIOLATION@input.ownerTablePolicy.privateTermHashes[0]",
      ]);
    }
    const badObjPol = await runWith({ note: "clean" }, { privateTermHashes: [{ hash: sha256HexRaw("x"), extra: 1 }] });
    expect(badObjPol.res.ok).toBe(false);
    if (!badObjPol.res.ok) {
      expect(diagSites(badObjPol.res)).toEqual([
        "MM_PRIVACY_DENYLIST_VIOLATION@input.ownerTablePolicy.privateTermHashes[0].extra",
      ]);
    }
  });

  it("closes scope filtering, (aggregate,aggregateId) seq, sorting, 200-event window, cmdId and paths", async () => {
    const store = await openTestRegistry();
    const v1Doc = makeTrackTemplateV1();
    const v1Digest = await registerDoc(store, v1Doc, "tx-f");
    const ref: TrackTemplateRef = {
      lineage: "track", templateId: v1Doc.id, templateVersion: v1Doc.version, templateDigestSha256: v1Digest,
    };
    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    const dir = makeTempRepo();
    writeOntologyYaml(dir, ref);

    // PR01-PR04 + PR04b: out-of-scope (including accepted harness-domain) records excluded with literal ids.
    for (const id of [
      "ok-b", "bad-t", "bad-w", "bad-wt", "bad-ref", "bad-dom", "e-i1a", "e-d1", "e-i1b", "e-i2",
      "ent-z", "ent-a", "row-z", "row-a", "dir-z", "dir-a", "sum-sort",
    ]) {
      acceptInLedger(ledger, id, ref, `v-${id}`);
    }
    const altRef: TrackTemplateRef = { ...ref, templateVersion: "9.9.9" };
    const altWt = `wt:${"9".repeat(64)}`;
    const mkEv = (
      recordId: string, streamSeq: number, id: string, aggregate: string, aggregateId: string,
      override: Record<string, unknown> = {},
    ): LiveRegistryTrackRecord => ({
      recordId, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: ref, kind: "event", streamSeq,
      event: {
        id,
        type: aggregate === "workspace"
          ? "workspace.ontology-bound"
          : aggregate === "decision"
            ? "decision.recorded"
            : "item.created",
        aggregate, aggregateId, at: NOW, by: "human:lead",
        payload: aggregate === "workspace" ? { profile: { ...ref } } : { note: recordId },
      },
      ...override,
    } as LiveRegistryTrackRecord);

    // PR05/PR06 (seq keyed by aggregate+aggregateId) + PR25 (out-of-order streamSeq) + PR24 (reverse entities).
    const res = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/sort", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-sort", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [
        mkEv("e-i2", 5, ULID_5, "item", ULID_3),
        mkEv("e-i1b", 4, ULID_4, "item", ULID_2),
        mkEv("e-d1", 3, ULID_3, "decision", ULID_2),
        mkEv("e-i1a", 2, ULID_2, "item", ULID_2),
        mkEv("ok-b", 1, ULID_1, "workspace", ULID_1),
        mkEv("bad-t", 6, ULID_1, "item", ULID_2, { tenantId: "t2" }),
        mkEv("bad-w", 7, ULID_1, "item", ULID_2, { workspaceId: "ws2" }),
        mkEv("bad-wt", 8, ULID_1, "item", ULID_2, { derivedWorktreeId: altWt }),
        mkEv("bad-ref", 9, ULID_1, "item", ULID_2, { templateRef: altRef }),
        mkEv("bad-dom", 10, ULID_1, "item", ULID_2, { domain: "harness" }),
        {
          recordId: "ent-z", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: "z-item",
          entity: { status: "on-track", stage: "scoped" },
        },
        {
          recordId: "ent-a", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: "a-item",
          entity: { status: "on-track", stage: "scoped" },
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.excludedRecordIds).toEqual(["bad-t", "bad-w", "bad-wt", "bad-ref", "bad-dom"]);
    const parsedEvents = res.files[".track/events.jsonl"]!.trimEnd().split("\n").map((l) => JSON.parse(l) as {
      readonly aggregate: string; readonly aggregateId: string; readonly seq: number;
    });
    expect(parsedEvents.map((e) => [e.aggregate, e.aggregateId, e.seq])).toEqual([
      ["workspace", ULID_1, 1],
      ["item", ULID_2, 1],
      ["decision", ULID_2, 1],
      ["item", ULID_2, 2],
      ["item", ULID_3, 1],
    ]);
    expect(res.files[".track/state.snapshot.json"]).toBe(`${jcs({
      streamLength: 5,
      state: {
        decisions: [],
        items: [
          { id: "a-item", stage: "scoped", status: "on-track" },
          { id: "z-item", stage: "scoped", status: "on-track" },
        ],
      },
    })}\n`);

    // PR24 + N09-N12 + m-5: report_slice sorting (buckets, outsideRollup, decisions, wpTree nodes/leaves, directives
    // sorted by aggregateId then id) asserted as exact literal snapshot bytes.
    const rowZ = makeReportRow("z-row", "Z", "TO-DO", "to-do");
    const rowA = makeReportRow("a-row", "A", "TO-DO", "to-do");
    const decZ = {
      id: "dec-z", title: "Z dec", workspace: "ws1", decisionKind: "arch", realization: "done", outcome: "approved",
      structure: "structured" as const,
    };
    const decA = {
      id: "dec-a", title: "A dec", workspace: "ws1", decisionKind: "arch", realization: "done", outcome: "approved",
      structure: "structured" as const,
    };
    const mkLeaf = (id: string) => ({
      id, title: `Leaf ${id}`, kind: "task", workspace: "ws1", bucket: "TO-DO" as const,
      realization: "to-do", acceptance: "unknown", specStatus: "specified", openBlockers: [],
    });
    const leafZ = mkLeaf("leaf-z");
    const leafA = mkLeaf("leaf-a");
    const wpChildZ = {
      id: "wp-child-z", title: "Child Z", label: "WPZ.2", done: 0, active: 0, dropped: 0, pct: "n/a" as const,
      leaves: [], children: [],
    };
    const wpChildA = {
      id: "wp-child-a", title: "Child A", label: "WPZ.1", done: 0, active: 0, dropped: 0, pct: "n/a" as const,
      leaves: [], children: [],
    };
    const wpNodeZ = {
      id: "wp-z", title: "WP Z", label: "WPZ", done: 0, active: 2, dropped: 0, pct: 0,
      leaves: [leafZ, leafA], children: [wpChildZ, wpChildA],
    };
    const wpNodeA = {
      id: "wp-a", title: "WP A", label: "WPA", done: 0, active: 0, dropped: 0, pct: "n/a" as const,
      leaves: [], children: [],
    };
    // N09: id order ("d-1" < "d-9") is OPPOSITE to aggregateId order ("a-agg" < "b-agg").
    const dirB = { id: "d-1", source: "rule-derived" as const, kind: "k", aggregateId: "b-agg", text: "Second" };
    const dirA = { id: "d-9", source: "rule-derived" as const, kind: "k", aggregateId: "a-agg", text: "First" };
    const repSort = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/sort", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-sort", templateRef: ref, projectionId: "report_slice", writeToDisk: false,
      records: [
        {
          recordId: "row-z", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "report-row", row: rowZ, outsideRollup: true,
        },
        {
          recordId: "row-a", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "report-row", row: rowA, outsideRollup: true,
        },
        {
          recordId: "dir-z", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "directive", directive: dirB,
        },
        {
          recordId: "dir-a", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "directive", directive: dirA,
        },
        {
          recordId: "sum-sort", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
          domain: "project", templateRef: ref, kind: "report-summary",
          baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
          wpTotals: { done: 0, active: 2, dropped: 0, pct: 0 },
          coverage: { projected: 2, rendered: 2, omitted: [], aggregated: [] },
          decisions: [decZ, decA],
          wpTree: [wpNodeZ, wpNodeA],
        },
      ],
    });
    expect(repSort.ok).toBe(true);
    if (!repSort.ok) return;
    expect(repSort.files[".track/report.snapshot.json"]).toBe(`${jcs({
      schema: "track.snapshot/v1",
      baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
      report: {
        buckets: { AWAITED: [], DONE: [], DROPPED: [], "TO-DO": [rowA, rowZ] },
        decisions: [decA, decZ],
        wpTree: [wpNodeA, { ...wpNodeZ, leaves: [leafA, leafZ], children: [wpChildA, wpChildZ] }],
        outsideRollup: [rowA, rowZ],
      },
      wpTotals: { done: 0, active: 2, dropped: 0, pct: 0 },
      coverage: { projected: 2, rendered: 2, omitted: [], aggregated: [] },
      directives: [dirA, dirB],
      directivesProjection: { kind: "rule-derived-facts", order: "aggregate-id-then-id" },
      recentEvents: [],
      recentEventsProjection: { content: "position-event-id-kind-aggregate-id", limit: 200, order: "append-order" },
    })}\n`);

    // M4' Probe R4 (N13): Track block, Track flag-for-borne-review, and engram block are excluded from the slice.
    const exclLedger = createVerdictLedger({ clock: { now: () => NOW } });
    acceptInLedger(exclLedger, "ok-b", ref, "ex-b");
    const trkEx = {
      gateScope: "project-domain" as const, verdictAuthority: "track" as const, origin: "track-analyst" as const,
      engineKind: "rules-decision-engine" as const, appliedRuleIds: ["r1"], rationale: "r", templateRef: ref,
    };
    exclLedger.recordVerdict({
      ...trkEx, verdictId: "ex-rej", targetRecordId: "rev-rej", verdict: "block", proposalDisposition: "refused",
    });
    exclLedger.recordVerdict({
      ...trkEx, verdictId: "ex-flg", targetRecordId: "rev-flag",
      verdict: "flag-for-borne-review", proposalDisposition: "stays-proposed",
    });
    acceptInLedger(exclLedger, "rev-engblk", ref, "ex-eb1");
    exclLedger.recordVerdict({
      verdictId: "ex-eb2", targetRecordId: "rev-engblk", gateScope: "metamodel-and-privacy",
      verdictAuthority: "engram", origin: "engram-front", engineKind: "rules-decision-engine",
      verdict: "block", proposalDisposition: "refused", appliedRuleIds: ["d7"], rationale: "pii",
      metamodelVersion: "engram.metamodel/v1",
    });
    const okBoundRec = mkEv("ok-b", 1, ULID_1, "workspace", ULID_1);
    const rExcl = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: exclLedger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/excl", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-excl", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [
        okBoundRec,
        mkEv("rev-rej", 2, ULID_2, "item", ULID_2),
        mkEv("rev-flag", 3, ULID_3, "item", ULID_3),
        mkEv("rev-engblk", 4, ULID_4, "item", ULID_4),
      ],
    });
    expect(rExcl.ok).toBe(true);
    if (rExcl.ok) {
      const bEv = (okBoundRec as Extract<LiveRegistryTrackRecord, { readonly kind: "event" }>).event;
      const bHash = sha256(jcs(bEv));
      expect(rExcl.excludedRecordIds).toEqual(["rev-rej", "rev-flag", "rev-engblk"]);
      expect(rExcl.head).toEqual({ streamLength: 1, lastContentHash: bHash });
      expect(rExcl.files[".track/events.jsonl"]).toBe(
        `${jcs({ ...bEv, seq: 1, prevHash: null, contentHash: bHash })}\n`,
      );
    }

    // PR07 & N30 (concordant flat payload without .profile wrapper accepted; mismatched refused), PR22, PR23.
    acceptInLedger(ledger, "flat-bound", ref, "vb-flat");
    const flatBoundEv = {
      id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
      at: NOW, by: "human:lead", payload: { ...ref },
    };
    const rFlatBound = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/flat", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-flat", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [{
        recordId: "flat-bound", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 1, event: flatBoundEv,
      }],
    });
    expect(rFlatBound.ok).toBe(true);
    if (rFlatBound.ok) {
      const fHash = sha256(jcs(flatBoundEv));
      expect(rFlatBound.head).toEqual({ streamLength: 1, lastContentHash: fHash });
      expect(rFlatBound.files[".track/events.jsonl"]).toBe(
        `${jcs({ ...flatBoundEv, seq: 1, prevHash: null, contentHash: fHash })}\n`,
      );
    }

    acceptInLedger(ledger, "bad-bound", ref, "vb-bad");
    const rBadBound = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/b", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-b", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [{
        recordId: "bad-bound", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 1,
        event: {
          id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
          at: NOW, by: "human:lead", payload: { profile: { ...altRef } },
        },
      }],
    });
    expect(rBadBound.ok).toBe(false);
    if (!rBadBound.ok) expect(diagSites(rBadBound)).toEqual(["MM_DIGEST_MISMATCH@events[0].payload"]);

    const rSeqZero = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/b", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-b", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [mkEv("ok-b", 0, ULID_1, "workspace", ULID_1)],
    });
    expect(rSeqZero.ok).toBe(false);
    if (!rSeqZero.ok) expect(diagSites(rSeqZero)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.records[0].streamSeq"]);

    const rDupSeq = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/b", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-b", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [mkEv("ok-b", 1, ULID_1, "workspace", ULID_1), mkEv("e-i1a", 1, ULID_2, "item", ULID_2)],
    });
    expect(rDupSeq.ok).toBe(false);
    if (!rDupSeq.ok) expect(diagSites(rDupSeq)).toEqual(["MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[1].streamSeq"]);

    const rNoBound = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/b", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-b", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [mkEv("e-i1a", 1, ULID_2, "item", ULID_2)],
    });
    expect(rNoBound.ok).toBe(false);
    if (!rNoBound.ok) expect(diagSites(rNoBound)).toEqual(["MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events"]);

    // PR14: 201 events -> recentEvents holds exactly 200 items with 1-based positions 2..201.
    const recs201: LiveRegistryTrackRecord[] = [mkEv("ok-b", 1, ULID_1, "workspace", ULID_1)];
    for (let i = 2; i <= 201; i += 1) {
      const recId = `ev201-${i}`;
      acceptInLedger(ledger, recId, ref, `v201-${i}`);
      recs201.push(mkEv(recId, i, `ev-${String(i).padStart(4, "0")}`, "item", ULID_2));
    }
    recs201.push({
      recordId: "sum-sort", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project", templateRef: ref, kind: "report-summary",
      baseline: { input: "HEAD", resolvedCommit: HEAD_SHA },
      wpTotals: { done: 0, active: 0, dropped: 0, pct: "n/a" },
      coverage: { projected: 0, rendered: 0, omitted: [], aggregated: [] },
      decisions: [], wpTree: [],
    });
    const res201 = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/201", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-201", templateRef: ref, projectionId: "report_slice", writeToDisk: false, records: recs201,
    });
    expect(res201.ok).toBe(true);
    if (!res201.ok) return;
    const snap201 = JSON.parse(res201.files[".track/report.snapshot.json"]!) as {
      readonly recentEvents: ReadonlyArray<{
        readonly position: number; readonly eventId: string; readonly kind: string; readonly aggregateId: string;
      }>;
    };
    const expectedRecent200 = Array.from({ length: 200 }, (_, idx) => ({
      position: idx + 2,
      eventId: `ev-${String(idx + 2).padStart(4, "0")}`,
      kind: "item.created",
      aggregateId: ULID_2,
    }));
    expect(snap201.recentEvents).toEqual(expectedRecent200);

    // PR15: template mapping two .track/ artifacts to the same path refuses.
    const colDoc = makeTrackTemplateV1({ id: "synth.track-collide", singleProjection: true, collidingPaths: true });
    const colDigest = await registerDoc(store, colDoc, "tx-col-t");
    const colRef: TrackTemplateRef = {
      lineage: "track", templateId: colDoc.id, templateVersion: colDoc.version, templateDigestSha256: colDigest,
    };
    const colDir = makeTempRepo();
    writeOntologyYaml(colDir, colRef);
    const rColPath = await serializeProjectPrSlice({
      targetRootDir: colDir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/c", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-c", templateRef: colRef, records: [], writeToDisk: false,
    });
    expect(rColPath.ok).toBe(false);
    if (!rColPath.ok) expect(diagSites(rColPath)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@file_projections"]);

    // Contiguous cmdId batches (valid literal bytes + 5 invalid forms including N16 repeated closed cmdId).
    const cmdEv = (recordId: string, streamSeq: number, id: string, extra: Record<string, unknown>) => ({
      recordId, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      domain: "project" as const, templateRef: ref, kind: "event" as const, streamSeq,
      event: {
        id, type: "item.created", aggregate: "item", aggregateId: ULID_2, at: NOW, by: "human:a", payload: {}, ...extra,
      },
    });
    const cmdRec1 = cmdEv("e-i1a", 2, ULID_2, { cmdId: "c1", cmd: { i: 0, n: 2 } });
    const cmdRec2 = cmdEv("e-i1b", 3, ULID_3, { cmdId: "c1", cmd: { i: 1, n: 2 } });
    const okCmd = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/cmd", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-cmd", templateRef: ref, projectionId: "state_slice", writeToDisk: false,
      records: [okBoundRec, cmdRec1, cmdRec2],
    });
    expect(okCmd.ok).toBe(true);
    if (okCmd.ok) {
      const c0 = (okBoundRec as Extract<LiveRegistryTrackRecord, { readonly kind: "event" }>).event;
      const ch0 = sha256(jcs(c0));
      const ch1 = sha256(jcs(cmdRec1.event));
      const ch2 = sha256(jcs(cmdRec2.event));
      expect(okCmd.head).toEqual({ streamLength: 3, lastContentHash: ch2 });
      expect(okCmd.files[".track/events.jsonl"]).toBe(
        `${jcs({ ...c0, seq: 1, prevHash: null, contentHash: ch0 })}\n` +
        `${jcs({ ...cmdRec1.event, seq: 1, prevHash: ch0, contentHash: ch1 })}\n` +
        `${jcs({ ...cmdRec2.event, seq: 2, prevHash: ch1, contentHash: ch2 })}\n`,
      );
    }
    const badCmds: ReadonlyArray<readonly [LiveRegistryTrackRecord[], string]> = [
      [
        [okBoundRec, cmdEv("e-i1a", 2, ULID_2, { cmdId: "c1" })],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[1]",
      ],
      [
        [okBoundRec, cmdEv("e-i1a", 2, ULID_2, { cmd: { i: 0, n: 1 } })],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[1]",
      ],
      [
        [okBoundRec, cmdEv("e-i1a", 2, ULID_2, { cmdId: "c1", cmd: { i: 0, n: 2 } })],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events",
      ],
      [
        [
          okBoundRec,
          cmdEv("e-i1a", 2, ULID_2, { cmdId: "c1", cmd: { i: 0, n: 2 } }),
          cmdEv("e-i1b", 3, ULID_3, { cmdId: "c2", cmd: { i: 0, n: 1 } }),
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[2]",
      ],
      [
        [
          okBoundRec,
          cmdEv("e-i1a", 2, ULID_2, { cmdId: "c1", cmd: { i: 0, n: 1 } }),
          cmdEv("e-i1b", 3, ULID_3, { cmdId: "c1", cmd: { i: 0, n: 1 } }),
        ],
        "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@events[2].cmdId",
      ],
    ];
    for (const [recs, exp] of badCmds) {
      const bad = await serializeProjectPrSlice({
        targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
        derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/cmd", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
        mandateId: "m-cmd", templateRef: ref, projectionId: "state_slice", writeToDisk: false, records: recs,
      });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(diagSites(bad)).toEqual([exp]);
    }
  });

  it("enforces single-read proxies on inputs and port answers (M4), hostile inputs, and VL18-VL20 bounds", async () => {
    const countingProxy = <T extends Record<string, unknown>>(target: T) => {
      const gets: string[] = [];
      const descs: Record<string, number> = {};
      const proxy = new Proxy(target, {
        get(t, p, r) {
          gets.push(String(p));
          return Reflect.get(t, p, r);
        },
        getOwnPropertyDescriptor(t, p) {
          const k = String(p);
          descs[k] = (descs[k] ?? 0) + 1;
          return Reflect.getOwnPropertyDescriptor(t, p);
        },
      });
      return { proxy, gets, descs };
    };

    const store = await openTestRegistry();
    const v1Doc = makeTrackTemplateV1({ singleProjection: true });
    const v1Digest = await registerDoc(store, v1Doc, "tx-p1");
    const ref: TrackTemplateRef = {
      lineage: "track", templateId: v1Doc.id, templateVersion: v1Doc.version, templateDigestSha256: v1Digest,
    };
    const h2aDoc = makeH2aTemplate();
    const h2aDigest = await registerDoc(store, h2aDoc, "tx-p2");
    const h2aRef: H2aTemplateRef = {
      lineage: "h2a", templateId: h2aDoc.id, templateVersion: h2aDoc.version, templateDigestSha256: h2aDigest,
    };
    const ledger = createVerdictLedger({ clock: { now: () => NOW } });

    // Input counting proxy on verdict ledger (m-5 full literal result).
    const vpIn = {
      verdictId: "vp-1", targetRecordId: "r-1", gateScope: "metamodel-and-privacy", verdictAuthority: "engram",
      origin: "engram-front", engineKind: "rules-decision-engine", verdict: "allow",
      proposalDisposition: "stays-proposed", appliedRuleIds: ["d7"], rationale: "clean",
      metamodelVersion: "engram.metamodel/v1",
    };
    const vProxy = countingProxy({ ...vpIn });
    const vpRes = ledger.recordVerdict(vProxy.proxy);
    expect(vpRes).toEqual({
      ok: true,
      status: "recorded",
      record: {
        ...vpIn,
        reviewStatus: "proposed",
        acceptedForProjection: false,
        recordedAtIso: NOW,
        verdictDigest: sha256(jcs(vpIn)),
      },
    });
    expect(vProxy.gets).toEqual([]);
    expect(vProxy.descs).toEqual({
      appliedRuleIds: 1, engineKind: 1, gateScope: 1, metamodelVersion: 1, origin: 1,
      proposalDisposition: 1, rationale: 1, targetRecordId: 1, verdict: 1, verdictAuthority: 1, verdictId: 1,
    });

    // M4: counting proxies on BOTH registry answer AND ledger answer (Track + h2a).
    const dir = makeTempRepo();
    writeOntologyYaml(dir, ref);
    const docProxy = countingProxy(v1Doc as unknown as Record<string, unknown>);
    const envProxy = countingProxy({ ...ref });
    const recProxy = countingProxy({ templateEnvelope: envProxy.proxy, document: docProxy.proxy });
    const outerProxy = countingProxy({ ok: true, status: "found", record: recProxy.proxy });
    const mockRegistry = { resolveTemplateVersion: async () => outerProxy.proxy } as unknown as LineageRegistryStore;
    const ledAnsProxy = countingProxy({ ok: true, acceptedForProjection: true, authoritativeTrackVerdict: null });
    const mockLedger = { getEffectiveTrackStatus: () => ledAnsProxy.proxy } as unknown as VerdictLedger;

    const portEv = {
      id: ULID_1, type: "workspace.ontology-bound", aggregate: "workspace", aggregateId: ULID_1,
      at: NOW, by: "human:a", payload: { profile: { ...ref } },
    };
    const rPortTrack = await serializeProjectPrSlice({
      targetRootDir: dir, registry: mockRegistry, verdictLedger: mockLedger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-m4", templateRef: ref, writeToDisk: false,
      records: [{
        recordId: "r-m4", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 1, event: portEv,
      }],
    });
    expect(rPortTrack.ok).toBe(true);
    if (rPortTrack.ok) {
      const pHash = sha256(jcs(portEv));
      expect(rPortTrack.head).toEqual({ streamLength: 1, lastContentHash: pHash });
      expect(rPortTrack.files[".track/events.jsonl"]).toBe(
        `${jcs({ ...portEv, seq: 1, prevHash: null, contentHash: pHash })}\n`,
      );
    }
    // Only the JS Promise runtime checks `.then` on an awaited async return value; our code performs zero [[Get]]s.
    expect(outerProxy.gets).toEqual(["then"]);
    expect(outerProxy.descs).toEqual({ ok: 1, record: 1, status: 1 });
    expect(recProxy.gets).toEqual([]);
    expect(recProxy.descs).toEqual({ document: 1, templateEnvelope: 1 });
    expect(envProxy.gets).toEqual([]);
    expect(envProxy.descs).toEqual({ lineage: 1, templateDigestSha256: 1, templateId: 1, templateVersion: 1 });
    expect(docProxy.gets).toEqual([]);
    expect(docProxy.descs.file_projections).toBe(1);
    expect(ledAnsProxy.gets).toEqual([]);
    expect(ledAnsProxy.descs).toEqual({ acceptedForProjection: 1, authoritativeTrackVerdict: 1, ok: 1 });

    // N15: pinnedRawBytes Uint8Array accepted; non-Uint8Array refused cleanly.
    const rBadRawBytes = await serializeProjectPrSlice({
      targetRootDir: dir,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: true, status: "found", record: { templateEnvelope: ref, document: v1Doc, pinnedRawBytes: "not-bytes" },
        }),
      } as unknown as LineageRegistryStore,
      verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4",
      templateRef: ref, records: [], writeToDisk: false,
    });
    expect(rBadRawBytes.ok).toBe(false);
    if (!rBadRawBytes.ok) {
      expect(diagSites(rBadRawBytes)).toEqual(["MM_DIGEST_MISMATCH@input.templateRef.record.pinnedRawBytes"]);
    }
    const expEmptyTrackRes = (
      envRef: TrackTemplateRef,
      wroteToDisk: boolean,
      excludedRecordIds: readonly string[] = [],
    ) => {
      const headObj = { streamLength: 0, lastContentHash: null };
      const headBytes = `${jcs(headObj)}\n`;
      const stateBytes = `${jcs({ streamLength: 0, state: { decisions: [], items: [] } })}\n`;
      const fp = sha256(jcs({
        templateRef: envRef, eventJournalSha256: sha256(""),
        stateSnapshotSha256: sha256(stateBytes), head: headObj,
      }));
      const linkBytes = `${jcs({
        schema: "engram.track-pr-link-fingerprint/v1", producer: "engram", acceptor: "track-control",
        registryAuthority: "engram", contentMode: "both", templateRef: envRef,
        eventJournalPath: ".track/events.jsonl", eventJournalSha256: sha256(""),
        stateSnapshotPath: ".track/state.snapshot.json", stateSnapshotSchema: "track.state-snapshot/v1",
        stateSnapshotSha256: sha256(stateBytes), headPath: ".track/head.json", head: headObj, linkFingerprint: fp,
      })}\n`;
      return {
        ok: true, producer: "engram", acceptor: "track-control", registryAuthority: "engram", contentMode: "both",
        templateRef: envRef, eventJournalPath: ".track/events.jsonl", eventJournalSha256: sha256(""),
        stateSnapshotPath: ".track/state.snapshot.json", stateSnapshotSchema: "track.state-snapshot/v1",
        stateSnapshotSha256: sha256(stateBytes), headPath: ".track/head.json", head: headObj,
        linkSidecarPath: ".track/engram-link.json", linkFingerprint: fp, contentDigestSha256: sha256(linkBytes),
        files: {
          ".track/events.jsonl": "", ".track/head.json": headBytes,
          ".track/state.snapshot.json": stateBytes, ".track/engram-link.json": linkBytes,
        },
        wroteToDisk, excludedRecordIds,
      };
    };

    const rOkRawBytes = await serializeProjectPrSlice({
      targetRootDir: dir,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: true, status: "found",
          record: { templateEnvelope: ref, document: v1Doc, pinnedRawBytes: new Uint8Array([1, 2]) },
        }),
      } as unknown as LineageRegistryStore,
      verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4",
      templateRef: ref, records: [], writeToDisk: false,
    });
    expect(rOkRawBytes).toEqual(expEmptyTrackRes(ref, false));

    // m-7 (T13, T14): integrity-mismatch code and forbidden record on ok:false registry answers.
    const rIntMismatch = await serializeProjectPrSlice({
      targetRootDir: dir,
      registry: {
        resolveTemplateVersion: async () => ({ ok: false, status: "refused-integrity-mismatch" }),
      } as unknown as LineageRegistryStore,
      verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4",
      templateRef: ref, records: [], writeToDisk: false,
    });
    expect(rIntMismatch.ok).toBe(false);
    if (!rIntMismatch.ok) expect(diagSites(rIntMismatch)).toEqual(["MM_DIGEST_MISMATCH@input.templateRef"]);

    const rFailWithRec = await serializeProjectPrSlice({
      targetRootDir: dir,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: false, status: "not-found", record: { templateEnvelope: ref, document: v1Doc },
        }),
      } as unknown as LineageRegistryStore,
      verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4",
      templateRef: ref, records: [], writeToDisk: false,
    });
    expect(rFailWithRec.ok).toBe(false);
    if (!rFailWithRec.ok) expect(diagSites(rFailWithRec)).toEqual(["MM_DIGEST_MISMATCH@input.templateRef.record"]);

    // m-7 (T15): projectionId naming a projection of the wrong kind is refused cleanly.
    const wrongKindDoc = {
      ...structuredClone(v1Doc),
      file_projections: {
        ...structuredClone(v1Doc.file_projections),
        wrong_kind: structuredClone(h2aDoc.file_projections!.default_harness_overlay),
      },
    };
    const rWrongKind = await serializeProjectPrSlice({
      targetRootDir: dir,
      registry: {
        resolveTemplateVersion: async () => ({
          ok: true, status: "found", record: { templateEnvelope: ref, document: wrongKindDoc },
        }),
      } as unknown as LineageRegistryStore,
      verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4",
      templateRef: ref, projectionId: "wrong_kind", records: [], writeToDisk: false,
    });
    expect(rWrongKind.ok).toBe(false);
    if (!rWrongKind.ok) {
      expect(diagSites(rWrongKind)).toEqual([
        "MM_FILE_SHAPE_LINEAGE_FORBIDDEN@template.file_projections.wrong_kind.kind",
      ]);
    }

    // m-7 (T12): ledger answer with ok:false is refused cleanly (not treated as a boolean flag).
    const rLedOkFalseTrack = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store,
      verdictLedger: {
        getEffectiveTrackStatus: () => ({ ok: false, acceptedForProjection: true, authoritativeTrackVerdict: null }),
      } as unknown as VerdictLedger,
      tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/m4",
      baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4", templateRef: ref, writeToDisk: false,
      records: [{
        recordId: "r-t12", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "event", streamSeq: 1, event: portEv,
      }],
    });
    expect(rLedOkFalseTrack.ok).toBe(false);
    if (!rLedOkFalseTrack.ok) {
      expect(diagSites(rLedOkFalseTrack)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.records[0].ok"]);
    }

    // M4: getter-backed malicious registry answer & unknown-key ledger answer are refused without running getters.
    let portGetterRan = false;
    const badRegAnswer = {
      ok: true,
      status: "found",
      record: {
        templateEnvelope: ref,
        get document() {
          portGetterRan = true;
          return v1Doc;
        },
      },
    };
    const rBadPort = await serializeProjectPrSlice({
      targetRootDir: dir,
      registry: { resolveTemplateVersion: async () => badRegAnswer } as unknown as LineageRegistryStore,
      verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-m4",
      templateRef: ref, records: [], writeToDisk: false,
    });
    expect(rBadPort.ok).toBe(false);
    if (!rBadPort.ok) {
      expect(diagSites(rBadPort)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.templateRef.record.document"]);
    }
    expect(portGetterRan).toBe(false);

    // M4_01: registry answer whose templateEnvelope digest disagrees with requested ref is refused.
    const wrongEnvReg = {
      resolveTemplateVersion: async () => ({
        ok: true,
        status: "found",
        record: {
          templateEnvelope: { ...ref, templateDigestSha256: `sha256:${"0".repeat(64)}` },
          document: v1Doc,
        },
      }),
    } as unknown as LineageRegistryStore;
    const rWrongEnv = await serializeProjectPrSlice({
      targetRootDir: dir, registry: wrongEnvReg, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/m4", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-m4", templateRef: ref, records: [], writeToDisk: false,
    });
    expect(rWrongEnv.ok).toBe(false);
    if (!rWrongEnv.ok) expect(diagSites(rWrongEnv)).toEqual(["MM_DIGEST_MISMATCH@input.templateRef"]);

    // M4 on h2a ledger answer: counting proxy & unknown key refusal.
    const h2aLedProxy = countingProxy({ ok: true, acceptedForProjection: false, authoritativeTrackVerdict: null });
    const rH2aPort = await serializeH2aHarnessOverlay({
      targetRootDir: dir, registry: store,
      verdictLedger: { getEffectiveTrackStatus: () => h2aLedProxy.proxy } as unknown as VerdictLedger,
      harnessTemplateEnvelope: h2aRef, writeToDisk: false,
      overlays: {
        repo: {
          policy: { actor_classes: ["human"] },
          decisions: [{
            entityId: "d1", nodeType: "H2aOverlayRule", fields: { summary: "ok" }, targetRecordId: "rec-x",
          }],
        },
      },
    });
    const expH2aPortPolicy: GenericAutonomyPolicyOverlay = {
      actor_classes: ["human"],
      autonomous_stage_ceiling_by_level: { story: "in-implementation", task: "verified" },
      mandated_act_operations: ["register-template"],
      mandated_act_proof_sources: ["ed25519-envelope", "signed-receipt"],
      max_autonomous_create_level: "epic",
      max_autonomous_create_rank: 3,
      overlay_precedence: "tighten-only",
      own_act_human_operations: ["accept-release"],
    };
    const expH2aPortBytes = `${jcs({
      schema: "h2a.harness-overlay/v1",
      tier: "repo",
      precedence: "tighten-only",
      harnessTemplateEnvelope: h2aRef,
      effectiveAutonomyPolicy: expH2aPortPolicy,
      decisions: [{ entityId: "d1", nodeType: "H2aOverlayRule", summary: "ok" }],
    })}\n`;
    const expH2aPortEntries = [{
      tier: "repo", relativePath: ".h2a/overlays/repo/harness-overlay.json",
      contentSha256: sha256(expH2aPortBytes), decisionCount: 1,
    }];
    const expH2aPortFp = sha256(jcs({ harnessTemplateEnvelope: h2aRef, overlays: expH2aPortEntries }));
    const expH2aPortLink = `${jcs({
      schema: "engram.h2a-harness-link-fingerprint/v1",
      harnessTemplateEnvelope: h2aRef,
      overlays: expH2aPortEntries,
      linkFingerprint: expH2aPortFp,
    })}\n`;
    expect(rH2aPort).toEqual({
      ok: true,
      overlays: [{
        tier: "repo", relativePath: ".h2a/overlays/repo/harness-overlay.json",
        bytes: expH2aPortBytes, contentSha256: sha256(expH2aPortBytes),
        decisionCount: 1, effectiveAutonomyPolicy: expH2aPortPolicy,
      }],
      effectiveAutonomyPolicy: expH2aPortPolicy,
      linkSidecarPath: ".h2a/engram-harness-link.json",
      linkSidecarBytes: expH2aPortLink,
      linkFingerprint: expH2aPortFp,
      files: {
        ".h2a/overlays/repo/harness-overlay.json": expH2aPortBytes,
        ".h2a/engram-harness-link.json": expH2aPortLink,
      },
      wroteToDisk: false,
    });
    expect(h2aLedProxy.gets).toEqual([]);
    expect(h2aLedProxy.descs).toEqual({ acceptedForProjection: 1, authoritativeTrackVerdict: 1, ok: 1 });

    const rBadLedKey = await serializeH2aHarnessOverlay({
      targetRootDir: dir, registry: store,
      verdictLedger: {
        getEffectiveTrackStatus: () => ({
          ok: true, acceptedForProjection: false, authoritativeTrackVerdict: null, extra: 1,
        }),
      } as unknown as VerdictLedger,
      harnessTemplateEnvelope: h2aRef, writeToDisk: false,
      overlays: {
        repo: {
          policy: { actor_classes: ["human"] },
          decisions: [{
            entityId: "d1", nodeType: "H2aOverlayRule", fields: { summary: "ok" }, targetRecordId: "rec-x",
          }],
        },
      },
    });
    expect(rBadLedKey.ok).toBe(false);
    if (!rBadLedKey.ok) {
      expect(diagSites(rBadLedKey)).toEqual([
        "MM_SYNTAX_NON_PLAIN_OBJECT@input.overlays.repo.decisions[0].targetRecordId.extra",
      ]);
    }

    // Hostile inputs across all entries with exact expected diagnostic sites (m6).
    let getterRan = false;
    const withGetter = Object.defineProperty({}, "verdictId", {
      enumerable: true, get: () => { getterRan = true; return "x"; },
    });
    const rev = Proxy.revocable({}, {});
    rev.revoke();
    const throwing = new Proxy({}, { ownKeys: () => { throw new Error("boom"); } });
    const protoObj = JSON.parse("{\"__proto__\":{\"polluted\":true}}") as unknown;
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    const customProto = Object.create({ inherited: true }) as unknown;
    const hostileVectors: ReadonlyArray<readonly [unknown, string, string]> = [
      [withGetter, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.verdictId", "MM_SYNTAX_NON_PLAIN_OBJECT@input.verdictId"],
      [rev.proxy, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict", "MM_SYNTAX_NON_PLAIN_OBJECT@input"],
      [throwing, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict", "MM_SYNTAX_NON_PLAIN_OBJECT@input"],
      [protoObj, "MM_SYNTAX_FORBIDDEN_PROTO_KEY@verdict.__proto__", "MM_SYNTAX_FORBIDDEN_PROTO_KEY@input.__proto__"],
      [cyc, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.self", "MM_SYNTAX_NON_PLAIN_OBJECT@input.self"],
      [customProto, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict", "MM_SYNTAX_NON_PLAIN_OBJECT@input"],
    ];
    for (const [hostile, expLedger, expProj] of hostileVectors) {
      const rL = ledger.recordVerdict(hostile);
      expect(rL.ok).toBe(false);
      if (!rL.ok) expect(diagSites(rL)).toEqual([expLedger]);
      const rT = await serializeProjectPrSlice(hostile);
      expect(rT.ok).toBe(false);
      if (!rT.ok) expect(diagSites(rT)).toEqual([expProj]);
      const rH = await serializeH2aHarnessOverlay(hostile);
      expect(rH.ok).toBe(false);
      if (!rH.ok) expect(diagSites(rH)).toEqual([expProj]);
    }
    expect(getterRan).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();

    // YAML __proto__ in map and sequence.
    for (const [yamlText, expSite] of [
      ["__proto__:\n  polluted: true\n", "MM_SYNTAX_FORBIDDEN_PROTO_KEY@track.ontology.yaml.__proto__"],
      ["- __proto__:\n    x: 1\n", "MM_SYNTAX_FORBIDDEN_PROTO_KEY@track.ontology.yaml[0].__proto__"],
    ] as const) {
      const pDir = makeTempRepo();
      writeFileSync(join(pDir, "track.ontology.yaml"), yamlText, "utf8");
      const r = await serializeProjectPrSlice({
        targetRootDir: pDir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
        derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/p", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
        mandateId: "m-p", templateRef: ref, records: [], writeToDisk: false,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual([expSite]);
    }

    // VL18-VL20: both sides of unified bounds (MAX_DEPTH=256, MAX_TEXT=2^16, MAX_SIZE=2^23).
    expect([MAX_DEPTH, MAX_TEXT, MAX_SIZE]).toEqual([256, 65536, 8388608]);
    // Text bound: exactly 65536 chars passes (m-5 full literal result), 65537 chars refuses.
    const textOkIn = {
      verdictId: "vt-txt-ok", targetRecordId: "r-txt", gateScope: "metamodel-and-privacy", verdictAuthority: "engram",
      origin: "engram-front", engineKind: "rules-decision-engine", verdict: "allow",
      proposalDisposition: "stays-proposed", appliedRuleIds: ["d7"], rationale: "a".repeat(MAX_TEXT),
      metamodelVersion: "engram.metamodel/v1",
    };
    const rTextOk = ledger.recordVerdict(textOkIn);
    expect(rTextOk).toEqual({
      ok: true,
      status: "recorded",
      record: {
        ...textOkIn,
        reviewStatus: "proposed",
        acceptedForProjection: false,
        recordedAtIso: NOW,
        verdictDigest: sha256(jcs(textOkIn)),
      },
    });
    const rTextOver = ledger.recordVerdict({
      verdictId: "vt-txt-bad", targetRecordId: "r-txt", gateScope: "metamodel-and-privacy", verdictAuthority: "engram",
      origin: "engram-front", engineKind: "rules-decision-engine", verdict: "allow",
      proposalDisposition: "stays-proposed", appliedRuleIds: ["d7"], rationale: "a".repeat(MAX_TEXT + 1),
      metamodelVersion: "engram.metamodel/v1",
    });
    expect(rTextOver.ok).toBe(false);
    if (!rTextOver.ok) expect(diagSites(rTextOver)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@verdict.rationale"]);

    // Depth bound: 100 levels passes (kills MAX_DEPTH->4, m-5 full literal result), 257 levels refuses.
    const nest = (depth: number): Record<string, unknown> => {
      let cur: Record<string, unknown> = { leaf: "ok" };
      for (let i = 0; i < depth; i += 1) cur = { a: cur };
      return cur;
    };
    const rDepthOk = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/d", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-d", templateRef: ref, writeToDisk: false,
      records: [{
        recordId: "r-dep-ok", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: "e-1",
        entity: nest(100) as Record<string, never>,
      }],
    });
    expect(rDepthOk).toEqual(expEmptyTrackRes(ref, false, ["r-dep-ok"]));
    const rDepthOver = await serializeProjectPrSlice({
      targetRootDir: dir, registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1",
      derivedWorktreeId: WORKTREE_ID, prBranchName: "feat/d", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA,
      mandateId: "m-d", templateRef: ref, writeToDisk: false,
      records: [{
        recordId: "r-dep-bad", tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
        domain: "project", templateRef: ref, kind: "state-entity", collection: "items", entityId: "e-1",
        entity: nest(256) as Record<string, never>,
      }],
    });
    expect(rDepthOver.ok).toBe(false);
    if (!rDepthOver.ok) {
      const deepPath = `input.records[0].entity${".a".repeat(253)}`;
      expect(diagSites(rDepthOver)).toEqual([`MM_SYNTAX_NON_PLAIN_OBJECT@${deepPath}`]);
      expect(rDepthOver.diagnostics[0]!.message).toBe(`${deepPath} must not nest deeper than 256 levels`);
    }

    // Size bound: 4 KB passes (kills MAX_SIZE->2048, m-5 full literal result), > 8 MiB refuses.
    const bigChunk = "x".repeat(65_000);
    const sizeOkIn = {
      verdictId: "vt-sz-ok", targetRecordId: "r-sz", gateScope: "metamodel-and-privacy", verdictAuthority: "engram",
      origin: "engram-front", engineKind: "rules-decision-engine", verdict: "allow",
      proposalDisposition: "stays-proposed", appliedRuleIds: ["a".repeat(2048), "b".repeat(2048)],
      rationale: "ok", metamodelVersion: "engram.metamodel/v1",
    };
    const rSizeOk = ledger.recordVerdict(sizeOkIn);
    expect(rSizeOk).toEqual({
      ok: true,
      status: "recorded",
      record: {
        ...sizeOkIn,
        reviewStatus: "proposed",
        acceptedForProjection: false,
        recordedAtIso: NOW,
        verdictDigest: sha256(jcs(sizeOkIn)),
      },
    });
    const rSizeOver = ledger.recordVerdict({
      verdictId: "vt-sz-bad", targetRecordId: "r-sz", gateScope: "metamodel-and-privacy", verdictAuthority: "engram",
      origin: "engram-front", engineKind: "rules-decision-engine", verdict: "allow",
      proposalDisposition: "stays-proposed",
      appliedRuleIds: Array.from({ length: 130 }, (_, i) => `${i}:${bigChunk}`),
      rationale: "ok", metamodelVersion: "engram.metamodel/v1",
    });
    expect(rSizeOver.ok).toBe(false);
    if (!rSizeOver.ok) expect(diagSites(rSizeOver)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@verdict"]);
  });

  it("blocks symlink escapes and enforces 4-form optional inputs (m9)", async () => {
    const store = await openTestRegistry();
    const singleDoc = makeTrackTemplateV1({ id: "synth.track-single", singleProjection: true });
    const singleDigest = await registerDoc(store, singleDoc, "tx-s1");
    const singleRef: TrackTemplateRef = {
      lineage: "track",
      templateId: singleDoc.id,
      templateVersion: singleDoc.version,
      templateDigestSha256: singleDigest,
    };
    const multiDoc = makeTrackTemplateV1({ id: "synth.track-multi" });
    const multiDigest = await registerDoc(store, multiDoc, "tx-s2");
    const multiRef: TrackTemplateRef = {
      lineage: "track", templateId: multiDoc.id, templateVersion: multiDoc.version, templateDigestSha256: multiDigest,
    };
    const h2aDoc = makeH2aTemplate();
    const h2aDigest = await registerDoc(store, h2aDoc, "tx-s3");
    const h2aRef: H2aTemplateRef = {
      lineage: "h2a", templateId: h2aDoc.id, templateVersion: h2aDoc.version, templateDigestSha256: h2aDigest,
    };
    const ledger = createVerdictLedger({ clock: { now: () => NOW } });

    // Declared symlink hardening across root, .track, leaf, dangling leaf, and .h2a.
    const outside = makeTempRepo();
    const linkHost = makeTempRepo();
    const symRoot = join(linkHost, "sym-root");
    symlinkSync(outside, symRoot);
    const trackBase = {
      registry: store, verdictLedger: ledger, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/s", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-s",
      templateRef: singleRef, records: [] as LiveRegistryTrackRecord[],
    };
    const rSymRoot = await serializeProjectPrSlice({ ...trackBase, targetRootDir: symRoot });
    expect(rSymRoot.ok).toBe(false);
    if (!rSymRoot.ok) {
      expect(diagSites(rSymRoot)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@input.targetRootDir"]);
      expect(rSymRoot.diagnostics[0]!.message).toBe(
        "input.targetRootDir must be a real directory, not a symbolic link or file",
      );
    }

    // m-4: non-symlink filesystem I/O failure reports a distinct I/O expected reason (ENOENT vs symlink).
    const missingRoot = join(linkHost, "does-not-exist");
    const rMissingRoot = await serializeProjectPrSlice({ ...trackBase, targetRootDir: missingRoot });
    expect(rMissingRoot.ok).toBe(false);
    if (!rMissingRoot.ok) {
      expect(diagSites(rMissingRoot)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@input.targetRootDir"]);
      expect(rMissingRoot.diagnostics[0]!.message).toBe(
        "input.targetRootDir must complete filesystem I/O (ENOENT) without error",
      );
    }

    const symTrackDir = makeTempRepo();
    writeOntologyYaml(symTrackDir, singleRef);
    symlinkSync(outside, join(symTrackDir, ".track"));
    const rSymTrack = await serializeProjectPrSlice({ ...trackBase, targetRootDir: symTrackDir });
    expect(rSymTrack.ok).toBe(false);
    if (!rSymTrack.ok) expect(diagSites(rSymTrack)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@eventJournalPath"]);

    const symFileDir = makeTempRepo();
    writeOntologyYaml(symFileDir, singleRef);
    mkdirSync(join(symFileDir, ".track"));
    writeFileSync(join(outside, "victim.txt"), "SENTINEL", "utf8");
    symlinkSync(join(outside, "victim.txt"), join(symFileDir, ".track/events.jsonl"));
    const rSymFile = await serializeProjectPrSlice({ ...trackBase, targetRootDir: symFileDir });
    expect(rSymFile.ok).toBe(false);
    if (!rSymFile.ok) expect(diagSites(rSymFile)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@eventJournalPath"]);
    expect(readFileSync(join(outside, "victim.txt"), "utf8")).toBe("SENTINEL");

    const dangDir = makeTempRepo();
    writeOntologyYaml(dangDir, singleRef);
    mkdirSync(join(dangDir, ".track"));
    symlinkSync(join(outside, "no-such-file"), join(dangDir, ".track/events.jsonl"));
    const rDang = await serializeProjectPrSlice({ ...trackBase, targetRootDir: dangDir });
    expect(rDang.ok).toBe(false);
    if (!rDang.ok) expect(diagSites(rDang)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@eventJournalPath"]);

    // Preflight leaf check: an in-tree symlink on head.json stops before writing events.jsonl.
    const inTreeSymDir = makeTempRepo();
    writeOntologyYaml(inTreeSymDir, singleRef);
    mkdirSync(join(inTreeSymDir, ".track"));
    writeFileSync(join(inTreeSymDir, "innocent.txt"), "KEEP", "utf8");
    symlinkSync(join(inTreeSymDir, "innocent.txt"), join(inTreeSymDir, ".track/head.json"));
    const rInTreeSym = await serializeProjectPrSlice({ ...trackBase, targetRootDir: inTreeSymDir });
    expect(rInTreeSym.ok).toBe(false);
    if (!rInTreeSym.ok) expect(diagSites(rInTreeSym)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@headPath"]);
    expect(existsSync(join(inTreeSymDir, ".track/events.jsonl"))).toBe(false);
    expect(readFileSync(join(inTreeSymDir, "innocent.txt"), "utf8")).toBe("KEEP");

    const symH2aDir = makeTempRepo();
    symlinkSync(outside, join(symH2aDir, ".h2a"));
    const rSymH2a = await serializeH2aHarnessOverlay({
      targetRootDir: symH2aDir, registry: store, verdictLedger: ledger, harnessTemplateEnvelope: h2aRef,
      overlays: { repo: { policy: { actor_classes: ["human"] }, decisions: [] } },
    });
    expect(rSymH2a.ok).toBe(false);
    if (!rSymH2a.ok) expect(diagSites(rSymH2a)).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@repoOverlay"]);

    const fDir = makeTempRepo();
    writeOntologyYaml(fDir, singleRef);

    // m-7: all 4 forms (absent, stated undefined, null, "unknown") of verdictLedger on Track slice.
    const trackNoLedBase = {
      targetRootDir: fDir, registry: store, tenantId: "t1", workspaceId: "ws1", derivedWorktreeId: WORKTREE_ID,
      prBranchName: "feat/s", baseCommitSha: BASE_SHA, headCommitSha: HEAD_SHA, mandateId: "m-s",
      templateRef: singleRef, records: [] as LiveRegistryTrackRecord[], writeToDisk: false,
    };
    for (const badTrackLed of [
      trackNoLedBase,
      { ...trackNoLedBase, verdictLedger: undefined },
      { ...trackNoLedBase, verdictLedger: null },
      { ...trackNoLedBase, verdictLedger: "unknown" },
    ]) {
      const r = await serializeProjectPrSlice(badTrackLed);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.verdictLedger"]);
    }

    // m9 & m-5: 4-form tests (absent, undefined, null, "unknown", non-default) with full literal results.
    const expSingleHeadObj = { streamLength: 0, lastContentHash: null };
    const expSingleHeadBytes = `${jcs(expSingleHeadObj)}\n`;
    const expSingleStateBytes = `${jcs({ streamLength: 0, state: { decisions: [], items: [] } })}\n`;
    const expSingleFp = sha256(jcs({
      templateRef: singleRef, eventJournalSha256: sha256(""),
      stateSnapshotSha256: sha256(expSingleStateBytes), head: expSingleHeadObj,
    }));
    const expSingleLinkBytes = `${jcs({
      schema: "engram.track-pr-link-fingerprint/v1", producer: "engram", acceptor: "track-control",
      registryAuthority: "engram", contentMode: "both", templateRef: singleRef,
      eventJournalPath: ".track/events.jsonl", eventJournalSha256: sha256(""),
      stateSnapshotPath: ".track/state.snapshot.json", stateSnapshotSchema: "track.state-snapshot/v1",
      stateSnapshotSha256: sha256(expSingleStateBytes), headPath: ".track/head.json",
      head: expSingleHeadObj, linkFingerprint: expSingleFp,
    })}\n`;
    const expSingleTrackRes = (wroteToDisk: boolean) => ({
      ok: true, producer: "engram", acceptor: "track-control", registryAuthority: "engram", contentMode: "both",
      templateRef: singleRef, eventJournalPath: ".track/events.jsonl", eventJournalSha256: sha256(""),
      stateSnapshotPath: ".track/state.snapshot.json", stateSnapshotSchema: "track.state-snapshot/v1",
      stateSnapshotSha256: sha256(expSingleStateBytes), headPath: ".track/head.json", head: expSingleHeadObj,
      linkSidecarPath: ".track/engram-link.json", linkFingerprint: expSingleFp,
      contentDigestSha256: sha256(expSingleLinkBytes),
      files: {
        ".track/events.jsonl": "", ".track/head.json": expSingleHeadBytes,
        ".track/state.snapshot.json": expSingleStateBytes, ".track/engram-link.json": expSingleLinkBytes,
      },
      wroteToDisk, excludedRecordIds: [],
    });

    const rProjAbsent = await serializeProjectPrSlice({ ...trackBase, targetRootDir: fDir, writeToDisk: false });
    expect(rProjAbsent).toEqual(expSingleTrackRes(false));
    const rProjUndef = await serializeProjectPrSlice({
      ...trackBase, targetRootDir: fDir, projectionId: undefined, writeToDisk: false,
    });
    expect(rProjUndef).toEqual(expSingleTrackRes(false));
    const rProjNull = await serializeProjectPrSlice({
      ...trackBase, targetRootDir: fDir, projectionId: null, writeToDisk: false,
    });
    expect(rProjNull.ok).toBe(false);
    if (!rProjNull.ok) expect(diagSites(rProjNull)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.projectionId"]);
    const rProjUnknown = await serializeProjectPrSlice({
      ...trackBase, targetRootDir: fDir, projectionId: "unknown", writeToDisk: false,
    });
    expect(rProjUnknown.ok).toBe(false);
    if (!rProjUnknown.ok) {
      expect(diagSites(rProjUnknown)).toEqual(["MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@template.file_projections.unknown"]);
    }
    // Absent projectionId on multi-projection template refuses.
    const mDir = makeTempRepo();
    writeOntologyYaml(mDir, multiRef);
    const rMultiAbsent = await serializeProjectPrSlice({
      ...trackBase, targetRootDir: mDir, templateRef: multiRef, writeToDisk: false,
    });
    expect(rMultiAbsent.ok).toBe(false);
    if (!rMultiAbsent.ok) {
      expect(diagSites(rMultiAbsent)).toEqual(["MM_FILE_SHAPE_INCOMPLETE_D29_PAIR@input.projectionId"]);
    }

    // 4-form writeToDisk (absent -> true, undefined -> true, false -> no write, null/"unknown" -> refused).
    const wDir1 = makeTempRepo();
    writeOntologyYaml(wDir1, singleRef);
    const rWFalse = await serializeProjectPrSlice({ ...trackBase, targetRootDir: wDir1, writeToDisk: false });
    expect(rWFalse).toEqual(expSingleTrackRes(false));
    expect(existsSync(join(wDir1, ".track/events.jsonl"))).toBe(false);
    const rWUndef = await serializeProjectPrSlice({ ...trackBase, targetRootDir: wDir1, writeToDisk: undefined });
    expect(rWUndef).toEqual(expSingleTrackRes(true));
    expect(existsSync(join(wDir1, ".track/events.jsonl"))).toBe(true);
    for (const badW of [null, "unknown"]) {
      const r = await serializeProjectPrSlice({ ...trackBase, targetRootDir: wDir1, writeToDisk: badW });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.writeToDisk"]);
    }

    // m9 & m-5: 4-form H2A projectionId, writeToDisk, overlays.workspace, and policy optional fields.
    const hDir = makeTempRepo();
    const hBase = {
      targetRootDir: hDir, registry: store, verdictLedger: ledger, harnessTemplateEnvelope: h2aRef,
      overlays: { repo: { policy: { actor_classes: ["human"] }, decisions: [] } },
    };
    const expHFsPolicy: GenericAutonomyPolicyOverlay = {
      actor_classes: ["human"],
      autonomous_stage_ceiling_by_level: { story: "in-implementation", task: "verified" },
      mandated_act_operations: ["register-template"],
      mandated_act_proof_sources: ["ed25519-envelope", "signed-receipt"],
      max_autonomous_create_level: "epic",
      max_autonomous_create_rank: 3,
      overlay_precedence: "tighten-only",
      own_act_human_operations: ["accept-release"],
    };
    const expHFsBytes = `${jcs({
      schema: "h2a.harness-overlay/v1", tier: "repo", precedence: "tighten-only",
      harnessTemplateEnvelope: h2aRef, effectiveAutonomyPolicy: expHFsPolicy, decisions: [],
    })}\n`;
    const expHFsEntries = [{
      tier: "repo", relativePath: ".h2a/overlays/repo/harness-overlay.json",
      contentSha256: sha256(expHFsBytes), decisionCount: 0,
    }];
    const expHFsFp = sha256(jcs({ harnessTemplateEnvelope: h2aRef, overlays: expHFsEntries }));
    const expHFsLink = `${jcs({
      schema: "engram.h2a-harness-link-fingerprint/v1", harnessTemplateEnvelope: h2aRef,
      overlays: expHFsEntries, linkFingerprint: expHFsFp,
    })}\n`;
    const expHFsRes = {
      ok: true,
      overlays: [{
        tier: "repo", relativePath: ".h2a/overlays/repo/harness-overlay.json",
        bytes: expHFsBytes, contentSha256: sha256(expHFsBytes),
        decisionCount: 0, effectiveAutonomyPolicy: expHFsPolicy,
      }],
      effectiveAutonomyPolicy: expHFsPolicy,
      linkSidecarPath: ".h2a/engram-harness-link.json",
      linkSidecarBytes: expHFsLink,
      linkFingerprint: expHFsFp,
      files: {
        ".h2a/overlays/repo/harness-overlay.json": expHFsBytes,
        ".h2a/engram-harness-link.json": expHFsLink,
      },
      wroteToDisk: false,
    };
    const rHProjAbs = await serializeH2aHarnessOverlay({ ...hBase, writeToDisk: false });
    expect(rHProjAbs).toEqual(expHFsRes);
    const rHProjUnd = await serializeH2aHarnessOverlay({ ...hBase, projectionId: undefined, writeToDisk: false });
    expect(rHProjUnd).toEqual(expHFsRes);
    const rHProjNull = await serializeH2aHarnessOverlay({ ...hBase, projectionId: null, writeToDisk: false });
    expect(rHProjNull.ok).toBe(false);
    if (!rHProjNull.ok) expect(diagSites(rHProjNull)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.projectionId"]);
    const rHProjUnk = await serializeH2aHarnessOverlay({ ...hBase, projectionId: "unknown", writeToDisk: false });
    expect(rHProjUnk.ok).toBe(false);
    if (!rHProjUnk.ok) {
      expect(diagSites(rHProjUnk)).toEqual(["MM_FILE_SHAPE_LINEAGE_FORBIDDEN@template.file_projections.unknown"]);
    }
    for (const badWs of [null, "unknown"]) {
      const r = await serializeH2aHarnessOverlay({
        ...hBase, overlays: { ...hBase.overlays, workspace: badWs }, writeToDisk: false,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@input.overlays.workspace"]);
    }
    for (const badPrec of [null, "unknown"]) {
      const r = await serializeH2aHarnessOverlay({
        ...hBase,
        overlays: { repo: { policy: { overlay_precedence: badPrec }, decisions: [] } },
        writeToDisk: false,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(diagSites(r)).toEqual([
          "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN@input.overlays.repo.policy.overlay_precedence",
        ]);
      }
    }
  });

  it("proves @ts-expect-error brand proofs fail when stripped", () => {
    const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const cfg = ts.readConfigFile(join(repoRoot, "tsconfig.json"), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, repoRoot);
    const options: ts.CompilerOptions = { ...parsed.options, types: ["node"], noEmit: true };

    const checkFile = (relPath: string, expectedCount: number) => {
      const absPath = join(repoRoot, relPath);
      const source = readFileSync(absPath, "utf8");
      const proofStart = source.indexOf("function brandsAreRequired(");
      expect(proofStart).toBeGreaterThan(0);
      const lines = source.split("\n");
      const expectedErrorLines: number[] = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i]!.includes("// @ts-expect-error")) expectedErrorLines.push(i + 2);
      }
      expect(expectedErrorLines.length).toBe(expectedCount);

      const compile = (overrideText?: string) => {
        const host = ts.createCompilerHost(options);
        if (overrideText !== undefined) {
          const orig = host.getSourceFile.bind(host);
          host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) =>
            fileName === absPath
              ? ts.createSourceFile(fileName, overrideText, languageVersion, true)
              : orig(fileName, languageVersion, onError, shouldCreate);
        }
        const program = ts.createProgram([absPath], options, host);
        return ts
          .getPreEmitDiagnostics(program, program.getSourceFile(absPath))
          .filter((d) => d.file?.fileName === absPath);
      };

      expect(compile()).toEqual([]);
      const stripped =
        source.slice(0, proofStart) +
        source.slice(proofStart).replace(/^\s*\/\/ @ts-expect-error.*$/gm, "  // directive stripped");
      const diags = compile(stripped);
      const actualLines = diags
        .map((d) => (d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : -1))
        .sort((a, b) => a - b);
      expect(actualLines).toEqual(expectedErrorLines);
      expect(diags.every((d) => d.code === 2322 || d.code === 2345)).toBe(true);
    };

    checkFile("src/lineage-registry/verdict-ledger.ts", 9);
    checkFile("src/lineage-registry/projection.ts", 14);
  }, 60_000);
});
