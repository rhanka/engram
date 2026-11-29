import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { stringify as stringifyYaml } from "yaml";
import type { ConfidentialityDenyListV1 } from "../../engram-memory/dist/privacy/deny-list.js";
import type { JsonValue } from "../json-value.js";
import type { LineageId, OntologyTemplateEnvelopeRef, Sha256Digest } from "../metamodel-contracts.js";
import {
  createMetamodelDiagnostic, type MetamodelDiagnostic, type MetamodelDiagnosticCode,
} from "../metamodel/diagnostics.js";
import { classifyV1Compatibility } from "../metamodel/semver-gate.js";
import type {
  DomainPoliciesDecl, H2aOverlayFileProjectionDecl, TrackPrFileProjectionDecl,
} from "../metamodel/types.js";
import { collectProjectedStages, validateDomainPolicies } from "../metamodel/validate-domain-policies.js";
import { validateNodeTypes } from "../metamodel/validate-nodes.js";
import { validatePrivacyDenylist } from "../metamodel/validate-privacy.js";
import { canonicalizeConfinedPath, validateFileProjectionsAndOverlay } from "../metamodel/validate-projections.js";
import { validateHardening } from "../metamodel/validate-state-machines.js";
import { parseAndProjectInput } from "../metamodel/validate-syntax.js";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import type { LineageRegistryStore } from "./ports.js";
import {
  admitData, capturePort, checkSpec, enterWith, FLAG_SPEC, INSTANT_SPEC, INT_SPEC, isPlainRecord,
  JSON_RECORD_SPEC, LINEAGE_SPEC, listOf, NON_EMPTY, NON_NEG_INT_SPEC, NUM_SPEC, oneOf, opt, optStrs, POS_INT_SPEC,
  reading, readRecord, recSpec, refuse, Refused, req, reqStrs, stated, textSpec, TRACK_REF_SPEC,
  type Admitted, type Entered, type Field, type Plain, type PlainRecord, type ReadData, type RecordSpec,
  type Site, type Spec, type TrackTemplateRef, type VerdictLedger,
} from "./verdict-ledger.js";

type Code = MetamodelDiagnosticCode;
type ProjSite = Site<Code>;

const SYNTAX: Code = "MM_SYNTAX_NON_PLAIN_OBJECT";
const PATH_ESCAPE: Code = "MM_FILE_SHAPE_PATH_ESCAPE";
const CROSS_LINEAGE: Code = "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN";
const PRIVACY_CODE: Code = "MM_PRIVACY_DENYLIST_VIOLATION";
const D29_INCOMPLETE: Code = "MM_FILE_SHAPE_INCOMPLETE_D29_PAIR";
const DIGEST_MISMATCH: Code = "MM_DIGEST_MISMATCH";
const NOT_REGISTERED: Code = "MM_COMPOSE_TARGET_NOT_REGISTERED";
const LINEAGE_FORBIDDEN: Code = "MM_FILE_SHAPE_LINEAGE_FORBIDDEN";
const DOMAIN_POLICY: Code = "MM_DOMAIN_POLICY_INVALID";

const ordinalCompare = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);
const sha256Of = (bytes: string): Sha256Digest => `sha256:${sha256Hex(bytes)}`;
const jcsDigestOf = (value: unknown): Sha256Digest => `sha256:${digestOfPreimage(value)}`;
const sameRef = (a: OntologyTemplateEnvelopeRef, b: OntologyTemplateEnvelopeRef): boolean =>
  a.lineage === b.lineage && a.templateId === b.templateId &&
  a.templateVersion === b.templateVersion && a.templateDigestSha256 === b.templateDigestSha256;

const diagnose = (site: ProjSite, lineage: LineageId | null, subject: string): MetamodelDiagnostic =>
  createMetamodelDiagnostic({
    code: site.code, severity: "error", path: site.path, lineage, subject,
    message: `${site.path} must ${site.expected}`,
  });

const enterProj = <Value>(
  root: string,
  read: () => Value,
  lineage: LineageId | null = null,
): Entered<Value, MetamodelDiagnostic> => enterWith(root, read, SYNTAX, (site) => diagnose(site, lineage, root));

async function runAsyncEntry<AdmittedVal, OkRes>(
  admitted: Entered<AdmittedVal, MetamodelDiagnostic>,
  lineage: LineageId,
  subject: string,
  fallbackPath: string,
  run: (val: AdmittedVal) => Promise<OkRes>,
): Promise<OkRes | { readonly ok: false; readonly diagnostics: readonly MetamodelDiagnostic[] }> {
  if (!admitted.ok) return Object.freeze({ ok: false as const, diagnostics: admitted.diagnostics });
  try {
    return await run(admitted.value);
  } catch (thrown) {
    const sites: readonly ProjSite[] =
      thrown instanceof Refused
        ? (thrown.sites as readonly ProjSite[])
        : [{ code: SYNTAX, path: fallbackPath, expected: `complete ${subject} without failure` }];
    return Object.freeze({
      ok: false as const,
      diagnostics: Object.freeze(sites.map((s) => diagnose(s, lineage, subject))),
    });
  }
}

/** The four owner-visible fields designated by Spec 0 §4.2 (S0:786). */
export const OWNER_VISIBLE_FIELD_NAMES: ReadonlySet<string> = new Set([
  "ownerRequest", "ownerSummary", "facts", "nextAction",
]);

export interface OwnerTablePolicy {
  readonly salt?: string;
  readonly privateTermHashes?: readonly (string | { readonly salt?: string; readonly hash: string })[];
}

export interface ProjectionPrivacyOptions {
  readonly denyList?: ConfidentialityDenyListV1;
  readonly termSalt?: string;
}

// --- Track wire event framing, Track `SnapshotV1` types & serialization ---

export interface TrackEventCore {
  readonly id: string;
  readonly type: string;
  readonly aggregate: string;
  readonly aggregateId: string;
  readonly at: string;
  readonly by: string;
  readonly payload: Readonly<Record<string, JsonValue>>;
  readonly prov?: {
    readonly transport: string;
    readonly proposed: boolean;
    readonly auth: string;
    readonly principal?: string;
    readonly sig?: string;
  };
  readonly clientToken?: string;
  readonly cmdId?: string;
  readonly cmd?: { readonly i: number; readonly n: number };
}

export interface FramedTrackEvent extends TrackEventCore {
  readonly seq: number;
  readonly prevHash: Sha256Digest | null;
  readonly contentHash: Sha256Digest;
}

export interface TrackHeadV1 {
  readonly streamLength: number;
  readonly lastContentHash: Sha256Digest | null;
}

export type TrackBucket = "AWAITED" | "DROPPED" | "DONE" | "TO-DO";

interface SnapshotItemBase {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly workspace: string;
  readonly bucket: TrackBucket;
  readonly realization: string;
  readonly acceptance: string;
  readonly priority?: number;
  readonly accountable?: string;
  readonly engagementRef?: string;
}

export interface SnapshotReportRow extends SnapshotItemBase {
  readonly role?: string;
  readonly wpId?: string;
  readonly wpLabel?: string;
  readonly detail: { readonly acceptanceLabel: string };
}

export interface SnapshotDecisionRow {
  readonly id: string;
  readonly title: string;
  readonly workspace: string;
  readonly decisionKind: string;
  readonly realization: string;
  readonly outcome: string;
  readonly structure: "structured" | "unstructured";
  readonly structured?: boolean;
  readonly accountable?: string;
  readonly optionCount?: number;
  readonly openQuestionCount?: number;
  readonly hasRecommendation?: boolean;
}

export interface SnapshotWpLeaf extends SnapshotItemBase {
  readonly specStatus: string;
  readonly awaitedOnDecision?: boolean;
  readonly openBlockers: ReadonlyArray<{
    readonly blockerId: string;
    readonly kind: string;
    readonly reason: string;
    readonly ref?: string;
    readonly scope?: string;
    readonly resolutionRule?: string;
    readonly engagementRef?: string;
  }>;
}

export interface WpTotals {
  readonly done: number;
  readonly active: number;
  readonly dropped: number;
  readonly pct: number | "n/a";
}

export interface SnapshotWpNode extends WpTotals {
  readonly id: string;
  readonly title: string;
  readonly label: string;
  readonly leaves: readonly SnapshotWpLeaf[];
  readonly children: readonly SnapshotWpNode[];
  readonly code?: string;
  readonly role?: string;
  readonly terminal?: boolean;
  readonly partial?: boolean;
}

export interface ReportCoverage {
  readonly projected: number;
  readonly rendered: number;
  readonly omitted: ReadonlyArray<{ readonly label: string; readonly reason: string }>;
  readonly aggregated: readonly string[];
}

export interface SnapshotDirective {
  readonly id: string;
  readonly source: "rule-derived";
  readonly kind: string;
  readonly aggregateId?: string;
  readonly text: string;
}

export interface SnapshotBaseline {
  readonly input: string;
  readonly resolvedCommit: string;
}

// --- Public Track PR slice input/output types and closed tagged schemas ---

interface LiveRecordBase {
  readonly recordId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly domain: "project" | "harness";
  readonly templateRef: OntologyTemplateEnvelopeRef;
}

export type LiveRegistryTrackRecord =
  | (LiveRecordBase & {
      readonly kind: "event";
      readonly streamSeq: number;
      readonly event: TrackEventCore;
    })
  | (LiveRecordBase & {
      readonly kind: "state-entity";
      readonly collection: string;
      readonly entityId: string;
      readonly entity: Readonly<Record<string, JsonValue>>;
    })
  | (LiveRecordBase & {
      readonly kind: "report-row";
      readonly row: SnapshotReportRow;
      readonly outsideRollup?: boolean;
    })
  | (LiveRecordBase & {
      readonly kind: "report-summary";
      readonly baseline?: SnapshotBaseline;
      readonly wpTotals: WpTotals;
      readonly coverage: ReportCoverage;
      readonly decisions?: readonly SnapshotDecisionRow[];
      readonly wpTree?: readonly SnapshotWpNode[];
    })
  | (LiveRecordBase & {
      readonly kind: "directive";
      readonly directive: SnapshotDirective;
    });

export interface SerializeProjectPrSliceInput {
  readonly targetRootDir: string;
  readonly registry: LineageRegistryStore;
  readonly verdictLedger: VerdictLedger;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly prBranchName: string;
  readonly prBranchSlug?: string;
  readonly baseCommitSha: string;
  readonly headCommitSha: string;
  readonly mandateId: string;
  readonly templateRef: TrackTemplateRef;
  readonly baseTemplateRef?: TrackTemplateRef;
  readonly mappingRef?: string;
  readonly projectionId?: string;
  readonly records: readonly LiveRegistryTrackRecord[];
  readonly ownerTablePolicy?: OwnerTablePolicy;
  readonly privacy?: ProjectionPrivacyOptions;
  readonly writeToDisk?: boolean;
}

export type SerializeProjectPrSliceResult =
  | {
      readonly ok: true;
      readonly producer: "engram";
      readonly acceptor: "track-control";
      readonly registryAuthority: "engram";
      readonly contentMode: "both";
      readonly templateRef: TrackTemplateRef;
      readonly baseTemplateRef?: TrackTemplateRef;
      readonly mappingRef?: string;
      readonly eventJournalPath: string;
      readonly eventJournalSha256: Sha256Digest;
      readonly stateSnapshotPath: string;
      readonly stateSnapshotSchema: "track.state-snapshot/v1" | "track.snapshot/v1";
      readonly stateSnapshotSha256: Sha256Digest;
      readonly headPath: string;
      readonly head: TrackHeadV1;
      readonly linkSidecarPath: string;
      readonly linkFingerprint: Sha256Digest;
      readonly contentDigestSha256: Sha256Digest;
      readonly files: Readonly<Record<string, string>>;
      readonly wroteToDisk: boolean;
      readonly excludedRecordIds: readonly string[];
    }
  | { readonly ok: false; readonly diagnostics: readonly MetamodelDiagnostic[] };

export async function serializeProjectPrSlice(_input: unknown): Promise<SerializeProjectPrSliceResult> {
  return Object.freeze({ ok: false, diagnostics: Object.freeze([]) });
}
