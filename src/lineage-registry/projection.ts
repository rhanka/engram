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

// --- Path confinement and declared symlink / O_NOFOLLOW hardening ---

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]{1,64}$/;
type ConfinedPath = Admitted<"confined-path", string>;
type SafeRootDir = Admitted<"root-dir", string>;

function fsIoExpected(err: unknown, symlinkExpected: string): string {
  const ioCode = (err as NodeJS.ErrnoException | null)?.code;
  return ioCode === "ELOOP"
    ? symlinkExpected
    : `complete filesystem I/O (${ioCode ?? "UNKNOWN"}) without error`;
}

function fsOrRefuse<T>(diagPath: string, symlinkExpected: string, fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    return refuse(PATH_ESCAPE, diagPath, fsIoExpected(err, symlinkExpected));
  }
}

function admitRootDir(rawDir: string, path: string): SafeRootDir {
  if (rawDir.length === 0 || rawDir.includes("\0") || !isAbsolute(rawDir)) {
    refuse(PATH_ESCAPE, path, "be an existing absolute directory path");
  }
  const st = fsOrRefuse(path, "reference an existing directory", () => lstatSync(rawDir));
  if (!st.isDirectory()) {
    refuse(PATH_ESCAPE, path, "be a real directory, not a symbolic link or file");
  }
  return rawDir as SafeRootDir;
}

function substitutePathTemplate(
  rawTemplate: string,
  vars: Readonly<Record<string, string | undefined>>,
  rootPrefix: ".track" | ".h2a",
  forbidTrack: boolean,
  diagPath: string,
): ConfinedPath {
  const substituted = rawTemplate.replace(/\{([A-Za-z][A-Za-z0-9_-]{0,63})\}/g, (_m, key: string) => {
    const val = Object.hasOwn(vars, key) ? vars[key] : undefined;
    if (val === undefined || val === "." || val === ".." || !SAFE_SEGMENT_RE.test(val)) {
      refuse(PATH_ESCAPE, diagPath, `resolve safe segment for placeholder {${key}}`);
    }
    return val;
  });
  if (substituted.includes("{") || substituted.includes("}")) {
    refuse(PATH_ESCAPE, diagPath, "have no unresolved or malformed placeholders");
  }
  const canonical = canonicalizeConfinedPath(substituted);
  if (forbidTrack && canonical.touchesTrack) {
    refuse(CROSS_LINEAGE, diagPath, "never target .track/ or track.ontology.yaml");
  }
  if (!canonical.safe || !canonical.normalized.startsWith(`${rootPrefix}/`)) {
    refuse(PATH_ESCAPE, diagPath, `stay strictly confined under ${rootPrefix}/`);
  }
  return canonical.normalized as ConfinedPath;
}

function assertNoSymlinkPath(rootDir: SafeRootDir, relPath: string, diagPath: string): string {
  const realRoot = fsOrRefuse(diagPath, "resolve real root directory", () => realpathSync(rootDir));
  const segs = relPath.split("/");
  let cur = rootDir as string;
  for (let i = 0; i < segs.length; i += 1) {
    cur = join(cur, segs[i]!);
    let st;
    try {
      st = lstatSync(cur);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") break;
      refuse(PATH_ESCAPE, diagPath, fsIoExpected(err, "be accessible inside targetRootDir"));
    }
    const isLeaf = i === segs.length - 1;
    if (!isLeaf && !st.isDirectory()) refuse(PATH_ESCAPE, diagPath, "have real directory path segments");
    if (isLeaf && !st.isFile()) refuse(PATH_ESCAPE, diagPath, "target a regular file, not a symlink or directory");
    const rel = relative(realRoot, fsOrRefuse(diagPath, "resolve inside targetRootDir", () => realpathSync(cur)));
    if (rel.startsWith("..") || isAbsolute(rel)) refuse(PATH_ESCAPE, diagPath, "resolve inside targetRootDir");
  }
  return join(rootDir, relPath);
}

function readConfinedTextFile(rootDir: SafeRootDir, relPath: string, diagPath: string): string | null {
  const abs = assertNoSymlinkPath(rootDir, relPath, diagPath);
  try {
    const fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return readFileSync(fd, "utf8");
    } finally {
      closeSync(fd);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    refuse(PATH_ESCAPE, diagPath, fsIoExpected(err, "be readable as a regular file without symlinks"));
  }
}

function writeConfinedFiles(
  rootDir: SafeRootDir,
  files: ReadonlyArray<{ readonly relPath: ConfinedPath; readonly content: string; readonly diagPath: string }>,
): void {
  const targets = files.map((file) => ({ ...file, abs: assertNoSymlinkPath(rootDir, file.relPath, file.diagPath) }));
  for (const target of targets) {
    fsOrRefuse(target.diagPath, "create confined parent directory", () =>
      mkdirSync(dirname(target.abs), { recursive: true }),
    );
    fsOrRefuse(target.diagPath, "write regular file without symlinks", () => {
      const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
      const fd = openSync(target.abs, flags, 0o644);
      try {
        writeSync(fd, target.content, null, "utf8");
      } finally {
        closeSync(fd);
      }
    });
  }
}

// --- Track `track-owner-table-policy/v1` gate (exact contract of packages/track/src/report/owner-table.ts) ---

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

const TRACK_BANNED_STEMS: readonly string[] = Object.freeze([
  Buffer.from([0x68, 0x6f, 0x6e, 0x6e, 0xc3, 0xaa, 0x74]).toString("utf8"),
  Buffer.from([0x68, 0x6f, 0x6e, 0x6e, 0x65, 0x74]).toString("utf8"),
  Buffer.from([0x68, 0x6f, 0x6e, 0x65, 0x73, 0x74, 0x6c, 0x79]).toString("utf8"),
]);

const HEX64_RE = /^[0-9a-f]{64}$/iu;
const WP_INTERNAL_RE = /\bWP-?\d+\b/u;
const WP_CHECKED_OWNER_FIELDS: ReadonlySet<string> = new Set(["facts", "nextAction"]);
const OWNER_REGEX_CHECKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bsha256[:=][0-9a-f]{8,}\b/iu, "not contain a sha256 digest in owner-visible text"],
  [/\b[0-9A-HJKMNP-TV-Z]{26}\b/u, "not contain an internal ULID in owner-visible text"],
  [
    /\b(?=[0-9a-f]{7,40}\b)(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/iu,
    "not contain a commit hash in owner-visible text",
  ],
  [
    new RegExp(
      "\\b(?:worktrees?|subagents?|bwrap|tmux|pty-host|events\\.jsonl|aggregateId" +
        "|specStatus|realizedCommit|lanes?|shards?)\\b|(?:^|[^\\p{L}\\p{N}])claude:[a-z0-9_.:-]+",
      "iu",
    ),
    "not contain internal jargon in owner-visible text",
  ],
  [/(?:^|[\s(])\/(?:home|Users|tmp|var\/folders)\/[^\s)]+/iu, "not contain a private filesystem path"],
];
const ANY_STR: Spec<never> = checkSpec((v) => typeof v === "string", "be a string");

function parseTrackHashString(entry: string): { readonly salt?: string; readonly hash: string } | null {
  if (HEX64_RE.test(entry)) return { hash: entry.toLowerCase() };
  const colonIdx = entry.lastIndexOf(":");
  if (colonIdx > 0 && HEX64_RE.test(entry.slice(colonIdx + 1))) {
    return { salt: entry.slice(0, colonIdx), hash: entry.slice(colonIdx + 1).toLowerCase() };
  }
  return null;
}

const OWNER_POLICY_SPEC = recSpec<Code>({
  salt: opt(ANY_STR, PRIVACY_CODE),
  privateTermHashes: opt(listOf<Code>({
    is: "stringOrRecord",
    str: textSpec((v) => parseTrackHashString(v) !== null, "be 64 hex digits or '<salt>:<64 hex digits>'"),
    rec: recSpec<Code>({
      salt: opt(ANY_STR, PRIVACY_CODE),
      hash: req(textSpec((v) => HEX64_RE.test(v), "be 64 hex digits"), PRIVACY_CODE),
    }),
    expected: "be a 64-hex hash string, 'salt:hex', or { salt?, hash }",
  }), PRIVACY_CODE),
});

const PRIVACY_OPTIONS_SPEC = recSpec<Code>({
  denyList: opt(recSpec<Code>({
    version: req(NON_EMPTY, PRIVACY_CODE),
    digestSha256: req(NON_EMPTY, PRIVACY_CODE),
    saltedTermHashes: req(listOf(NON_EMPTY), PRIVACY_CODE),
    deterministicPatterns: req(listOf(NON_EMPTY), PRIVACY_CODE),
    piiCategoryRules: req(listOf(NON_EMPTY), PRIVACY_CODE),
  }), PRIVACY_CODE),
  termSalt: opt(NON_EMPTY, PRIVACY_CODE),
});

interface CompiledPrivateHash {
  readonly salt: string;
  readonly targetHash: string;
}
type AdmittedOwnerPolicy = Admitted<"owner-policy", readonly CompiledPrivateHash[]>;

function compileOwnerPolicy(raw: OwnerTablePolicy | undefined): AdmittedOwnerPolicy {
  const defaultSalt = raw?.salt ?? "";
  return Object.freeze((raw?.privateTermHashes ?? []).map((entry) => {
    const parsed = typeof entry === "string"
      ? parseTrackHashString(entry)!
      : { salt: entry.salt, hash: entry.hash.toLowerCase() };
    return Object.freeze({ salt: parsed.salt ?? defaultSalt, targetHash: parsed.hash });
  })) as AdmittedOwnerPolicy;
}

function matchesPrivateTermPolicy(
  nfcLower: string,
  nfdStripped: string,
  entries: readonly CompiledPrivateHash[],
): boolean {
  if (entries.length === 0) return false;
  const tokens = new Set<string>();
  for (const variant of [nfcLower, nfdStripped]) {
    for (const tok of variant.split(/[^\p{L}\p{N}_-]+/u)) if (tok.length > 0) tokens.add(tok);
    for (const tok of variant.split(/[^\p{L}\p{N}]+/u)) if (tok.length > 0) tokens.add(tok);
  }
  for (const { salt, targetHash } of entries) {
    for (const tok of tokens) {
      if (salt !== "") {
        if (sha256Hex(`${salt}:${tok}`) === targetHash || sha256Hex(`${salt}${tok}`) === targetHash) return true;
      } else if (sha256Hex(tok) === targetHash) return true;
    }
  }
  return false;
}

function auditOwnerVisibleString(
  text: string,
  path: string,
  ownerField: string,
  policy: AdmittedOwnerPolicy,
  sites: ProjSite[],
): void {
  for (const [re, expected] of OWNER_REGEX_CHECKS) {
    if (re.test(text)) sites.push({ code: PRIVACY_CODE, path, expected });
  }
  if (WP_CHECKED_OWNER_FIELDS.has(ownerField) && WP_INTERNAL_RE.test(text)) {
    sites.push({ code: PRIVACY_CODE, path, expected: "not contain an internal WP token in owner-visible text" });
  }
  const nfcLower = text.normalize("NFC").toLowerCase();
  const nfdStripped = text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
  if (TRACK_BANNED_STEMS.some((stem) => nfcLower.includes(stem) || nfdStripped.includes(stem))) {
    sites.push({ code: PRIVACY_CODE, path, expected: "not contain a Track banned stem in owner-visible text" });
  }
  if (matchesPrivateTermPolicy(nfcLower, nfdStripped, policy)) {
    sites.push({ code: PRIVACY_CODE, path, expected: "not match OwnerTablePolicy.privateTermHashes" });
  }
}

function auditOwnerFields(
  value: Plain,
  path: string,
  ownerField: string | null,
  policy: AdmittedOwnerPolicy,
  sites: ProjSite[],
): void {
  if (typeof value === "string") {
    if (ownerField !== null) auditOwnerVisibleString(value, path, ownerField, policy, sites);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => auditOwnerFields(item, `${path}[${idx}]`, ownerField, policy, sites));
    return;
  }
  if (isPlainRecord(value)) {
    for (const key of Object.keys(value).sort()) {
      const nextField = OWNER_VISIBLE_FIELD_NAMES.has(key) ? key : ownerField;
      auditOwnerFields(value[key], `${path}.${key}`, nextField, policy, sites);
    }
  }
}

function screenDocWithD7(
  doc: Record<string, JsonValue>,
  privacy: ProjectionPrivacyOptions | undefined,
  lineage: LineageId,
  subject: string,
  sites: ProjSite[],
): void {
  const sink = { diagnostics: [] as MetamodelDiagnostic[], lineage, subject };
  validatePrivacyDenylist(doc, privacy === undefined ? undefined : { privacy }, sink);
  for (const diag of sink.diagnostics) {
    sites.push({ code: diag.code, path: diag.path, expected: "pass D7 confidentiality deny-list" });
  }
}

// --- `track.ontology.yaml` parser (reusing lot 0.2 `parseAndProjectInput`) ---

const TRACK_ONTOLOGY_YAML_SPEC = recSpec<Code>({
  profile: req(TRACK_REF_SPEC),
  overrides: opt(JSON_RECORD_SPEC),
  harnessAutonomyOverrides: opt(JSON_RECORD_SPEC),
});

function parseTrackOntologyYaml(rawYaml: string, diagPath: string): { readonly profile: TrackTemplateRef } {
  const sink = { diagnostics: [] as MetamodelDiagnostic[], lineage: "track" as const, subject: diagPath };
  const parsed = parseAndProjectInput(rawYaml, sink);
  if (parsed === null) {
    throw new Refused<Code>(sink.diagnostics.map((d) => ({
      code: d.code,
      path: d.path === "template"
        ? diagPath
        : d.path.startsWith("[") ? `${diagPath}${d.path}` : `${diagPath}.${d.path}`,
      expected: d.message,
    })));
  }
  const { data } = readRecord(parsed.doc, diagPath, [], reading(diagPath));
  return admitData<{ readonly profile: TrackTemplateRef }, Code>(TRACK_ONTOLOGY_YAML_SPEC, data, diagPath, SYNTAX);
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

function validateCmdBatches(events: readonly TrackEventCore[], pathPrefix: string, code: Code): void {
  let active: { readonly cmdId: string; expected: number; readonly n: number } | null = null;
  const closed = new Set<string>();
  for (let idx = 0; idx < events.length; idx += 1) {
    const ev = events[idx]!;
    const at = `${pathPrefix}[${idx}]`;
    const hasId = ev.cmdId !== undefined;
    const hasCmd = ev.cmd !== undefined;
    if (hasId !== hasCmd) refuse(code, at, "state both cmdId and cmd together or omit both");
    if (active !== null) {
      if (!hasId || ev.cmdId !== active.cmdId || ev.cmd!.n !== active.n || ev.cmd!.i !== active.expected) {
        refuse(code, at, `continue contiguous cmdId batch '${active.cmdId}' at index ${active.expected}/${active.n}`);
      }
      active.expected += 1;
      if (active.expected === active.n) {
        closed.add(active.cmdId);
        active = null;
      }
    } else if (hasId) {
      const cmd = ev.cmd!;
      if (cmd.n < 1 || cmd.i < 0 || cmd.i >= cmd.n) refuse(code, `${at}.cmd`, "have 0 <= i < n and n >= 1");
      if (closed.has(ev.cmdId!)) refuse(code, `${at}.cmdId`, "not repeat a closed cmdId batch");
      if (cmd.i !== 0) refuse(code, `${at}.cmd.i`, "start a new cmdId batch at index 0");
      if (cmd.n === 1) closed.add(ev.cmdId!);
      else active = { cmdId: ev.cmdId!, expected: 1, n: cmd.n };
    }
  }
  if (active !== null) {
    refuse(code, pathPrefix, `complete contiguous cmdId batch '${active.cmdId}' (expected ${active.n} events)`);
  }
}

function verifyOntologyBoundPayload(
  payload: Readonly<Record<string, JsonValue>>,
  expected: TrackTemplateRef,
  diagPath: string,
): void {
  const rawProfile = payload.profile as Plain;
  const candidate = (isPlainRecord(rawProfile) ? rawProfile : payload) as unknown as OntologyTemplateEnvelopeRef;
  if (!sameRef(candidate, expected)) {
    refuse(DIGEST_MISMATCH, diagPath, "match the active track.ontology.yaml templateRef");
  }
}

function frameTrackEvents(
  indexed: ReadonlyArray<{ readonly streamSeq: number; readonly event: TrackEventCore }>,
  decl: TrackPrFileProjectionDecl,
  templateRef: TrackTemplateRef,
) {
  const sorted = [...indexed].sort((a, b) => a.streamSeq - b.streamSeq);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i]!.streamSeq === sorted[i - 1]!.streamSeq) {
      refuse(D29_INCOMPLETE, `events[${i}].streamSeq`, "be strictly unique per event");
    }
  }
  const allowedAgg = new Set(decl.event_journal.aggregates);
  const allowedTypes = new Set(decl.event_journal.event_types);
  const cores = Object.freeze(sorted.map((item) => item.event));
  validateCmdBatches(cores, "events", D29_INCOMPLETE);
  let sawBound = false;
  const seqByAgg = new Map<string, number>();
  const framed: FramedTrackEvent[] = [];
  for (let i = 0; i < cores.length; i += 1) {
    const core = cores[i]!;
    if (!allowedAgg.has(core.aggregate)) {
      refuse(D29_INCOMPLETE, `events[${i}].aggregate`, "be declared in template event_journal.aggregates");
    }
    if (!allowedTypes.has(core.type)) {
      refuse(D29_INCOMPLETE, `events[${i}].type`, "be declared in template event_journal.event_types");
    }
    if (core.type === "workspace.ontology-bound") {
      verifyOntologyBoundPayload(core.payload, templateRef, `events[${i}].payload`);
      sawBound = true;
    }
    const aggKey = `${core.aggregate}\0${core.aggregateId}`;
    const seq = (seqByAgg.get(aggKey) ?? 0) + 1;
    seqByAgg.set(aggKey, seq);
    const prevHash = i === 0 ? null : framed[i - 1]!.contentHash;
    framed.push(Object.freeze({ ...core, seq, prevHash, contentHash: jcsDigestOf(core) }));
  }
  if (framed.length > 0 && allowedTypes.has("workspace.ontology-bound") && !sawBound) {
    refuse(D29_INCOMPLETE, "events", "include a concordant workspace.ontology-bound event");
  }
  const eventJournalBytes = framed.map((ev) => `${canonicalBytes(ev)}\n`).join("");
  const head: TrackHeadV1 = Object.freeze({
    streamLength: framed.length,
    lastContentHash: framed.length === 0 ? null : framed[framed.length - 1]!.contentHash,
  });
  return Object.freeze({
    cores, events: Object.freeze(framed), eventJournalBytes,
    eventJournalSha256: sha256Of(eventJournalBytes), head, headBytes: `${canonicalBytes(head)}\n`,
  });
}

export interface SnapshotBaseline {
  readonly input: string;
  readonly resolvedCommit: string;
}

const REQUIRED_REPORT_SECTIONS = [
  "baseline", "report.buckets", "report.decisions", "report.wpTree",
  "wpTotals", "coverage", "directives", "directivesProjection", "recentEvents", "recentEventsProjection",
] as const;
const VALID_REPORT_SECTIONS = [...REQUIRED_REPORT_SECTIONS, "report.outsideRollup"] as const;
const VALID_REPORT_SECTION_SET: ReadonlySet<string> = new Set(VALID_REPORT_SECTIONS);
const SNAPSHOT_EVENT_LIMIT = 200;

function stableWpTree(nodes: readonly SnapshotWpNode[]): readonly SnapshotWpNode[] {
  return Object.freeze(
    [...nodes]
      .map((node) => Object.freeze({
        ...node,
        leaves: Object.freeze([...node.leaves].sort((a, b) => ordinalCompare(a.id, b.id))),
        children: stableWpTree(node.children),
      }))
      .sort((a, b) => ordinalCompare(a.id, b.id)),
  );
}

function buildStateSnapshot(
  decl: TrackPrFileProjectionDecl,
  streamLength: number,
  entities: ReadonlyArray<{
    readonly collection: string; readonly entityId: string; readonly entity: Readonly<Record<string, JsonValue>>;
  }>,
): PlainRecord {
  const allowedCols = new Set(decl.state_snapshot.include_collections);
  const statuses = new Set(decl.state_snapshot.status_vocabulary);
  const stages = new Set(decl.state_snapshot.stage_vocabulary);
  const byCol = new Map<string, Array<{
    readonly entityId: string; readonly entity: Readonly<Record<string, JsonValue>>;
  }>>();
  for (const col of decl.state_snapshot.include_collections) byCol.set(col, []);
  for (let i = 0; i < entities.length; i += 1) {
    const item = entities[i]!;
    if (!allowedCols.has(item.collection)) {
      refuse(D29_INCOMPLETE, `entities[${i}].collection`, "be declared in state_snapshot.include_collections");
    }
    if (typeof item.entity.status === "string" && !statuses.has(item.entity.status)) {
      refuse(D29_INCOMPLETE, `entities[${i}].entity.status`, "be declared in state_snapshot.status_vocabulary");
    }
    if (typeof item.entity.stage === "string" && !stages.has(item.entity.stage)) {
      refuse(D29_INCOMPLETE, `entities[${i}].entity.stage`, "be declared in state_snapshot.stage_vocabulary");
    }
    byCol.get(item.collection)!.push(item);
  }
  const stateCols: Record<string, Plain> = {};
  for (const col of decl.state_snapshot.include_collections) {
    const sorted = [...byCol.get(col)!].sort((a, b) => ordinalCompare(a.entityId, b.entityId));
    stateCols[col] = Object.freeze(sorted.map((s) => Object.freeze({ id: s.entityId, ...s.entity }) as Plain));
  }
  return Object.freeze({ streamLength, state: Object.freeze(stateCols) });
}

interface FilteredReportInputs {
  readonly reportRows: ReadonlyArray<{ readonly row: SnapshotReportRow; readonly outsideRollup?: boolean }>;
  readonly reportSummaries: ReadonlyArray<{
    readonly baseline?: SnapshotBaseline;
    readonly wpTotals: WpTotals;
    readonly coverage: ReportCoverage;
    readonly decisions?: readonly SnapshotDecisionRow[];
    readonly wpTree?: readonly SnapshotWpNode[];
  }>;
  readonly directives: readonly SnapshotDirective[];
}

function buildReportSnapshot(
  declKey: string,
  decl: TrackPrFileProjectionDecl,
  events: readonly FramedTrackEvent[],
  filtered: FilteredReportInputs,
): PlainRecord {
  const sections = new Set<string>(decl.state_snapshot.report_sections ?? REQUIRED_REPORT_SECTIONS);
  const buckets: Record<TrackBucket, SnapshotReportRow[]> = { AWAITED: [], DROPPED: [], DONE: [], "TO-DO": [] };
  const outsideRollup: SnapshotReportRow[] = [];
  for (const { row, outsideRollup: isOutside } of filtered.reportRows) {
    buckets[row.bucket].push(row);
    if (isOutside) outsideRollup.push(row);
  }
  if (outsideRollup.length > 0 && !sections.has("report.outsideRollup")) {
    refuse(
      D29_INCOMPLETE,
      `template.file_projections.${declKey}.state_snapshot.report_sections`,
      "declare report.outsideRollup when any admitted report-row carries outsideRollup: true",
    );
  }
  if (filtered.reportSummaries.length > 1) {
    refuse(D29_INCOMPLETE, "reportSummary", "provide at most one Track-produced report-summary record");
  }
  const summary = filtered.reportSummaries[0];
  if (summary === undefined) {
    refuse(D29_INCOMPLETE, "reportSummary", "provide a Track-produced report-summary record for track.snapshot/v1");
  }
  if (summary.baseline === undefined) {
    refuse(D29_INCOMPLETE, "reportSummary.baseline", "state the Track-produced baseline pair");
  }
  if (summary.decisions === undefined) {
    refuse(D29_INCOMPLETE, "reportSummary.decisions", "state Track-produced report.decisions");
  }
  if (summary.wpTree === undefined) {
    refuse(D29_INCOMPLETE, "reportSummary.wpTree", "state Track-produced report.wpTree");
  }
  const byId = <T extends { readonly id: string }>(arr: readonly T[]) =>
    Object.freeze([...arr].sort((a, b) => ordinalCompare(a.id, b.id))) as unknown as Plain;
  const reportObj: Record<string, Plain> = {
    buckets: Object.freeze({
      AWAITED: byId(buckets.AWAITED), DROPPED: byId(buckets.DROPPED),
      DONE: byId(buckets.DONE), "TO-DO": byId(buckets["TO-DO"]),
    }),
    decisions: byId(summary.decisions),
    wpTree: stableWpTree(summary.wpTree) as unknown as Plain,
    ...(outsideRollup.length > 0 ? { outsideRollup: byId(outsideRollup) } : {}),
  };
  const startIdx = Math.max(0, events.length - SNAPSHOT_EVENT_LIMIT);
  return Object.freeze({
    schema: "track.snapshot/v1",
    baseline: Object.freeze({ input: summary.baseline.input, resolvedCommit: summary.baseline.resolvedCommit }),
    report: Object.freeze(reportObj),
    wpTotals: summary.wpTotals as unknown as Plain,
    coverage: summary.coverage as unknown as Plain,
    directives: Object.freeze(
      [...filtered.directives].sort(
        (a, b) => ordinalCompare(a.aggregateId ?? "", b.aggregateId ?? "") || ordinalCompare(a.id, b.id),
      ),
    ) as unknown as Plain,
    directivesProjection: Object.freeze({ kind: "rule-derived-facts", order: "aggregate-id-then-id" }),
    recentEvents: Object.freeze(events.slice(startIdx).map((ev, offset) => Object.freeze({
      position: startIdx + offset + 1, eventId: ev.id, kind: ev.type, aggregateId: ev.aggregateId,
    }))),
    recentEventsProjection: Object.freeze({
      limit: SNAPSHOT_EVENT_LIMIT, order: "append-order", content: "position-event-id-kind-aggregate-id",
    }),
  });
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

const SLUG_SPEC = textSpec((v) => v !== "." && v !== ".." && /^[a-z0-9._-]{1,64}$/.test(v), "be a safe slug");
const WORKTREE_SPEC = textSpec((v) => /^wt:[0-9a-f]{64}$/.test(v), "match wt:<64 lowercase hex digits>");
const COMMIT_SPEC = textSpec((v) => /^[0-9a-f]{7,40}$/.test(v), "be a 7..40 lowercase hex commit SHA");
const BUCKET_SPEC = oneOf("AWAITED", "DROPPED", "DONE", "TO-DO");
const PCT_SPEC = checkSpec(
  (v) => v === "n/a" || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100),
  "be a percentage 0..100 or 'n/a'",
);
const ONTOLOGY_REF_SPEC = recSpec<Code>({
  ...TRACK_REF_SPEC.fields,
  lineage: req(LINEAGE_SPEC, "MM_IDENTITY_MISSING_REQUIRED"),
});
const WP_COUNTS_FIELDS: Readonly<Record<string, Field<Code>>> = {
  done: req(NON_NEG_INT_SPEC),
  active: req(NON_NEG_INT_SPEC),
  dropped: req(NON_NEG_INT_SPEC),
  pct: req(PCT_SPEC),
};
const REPORT_ITEM_BASE: Readonly<Record<string, Field<Code>>> = {
  ...reqStrs("id", "title", "kind", "workspace", "realization", "acceptance"),
  bucket: req(BUCKET_SPEC),
  priority: opt(NUM_SPEC),
  ...optStrs("accountable", "engagementRef"),
};
const SNAPSHOT_REPORT_ROW_SPEC = recSpec<Code>({
  ...REPORT_ITEM_BASE,
  ...optStrs("role", "wpId", "wpLabel"),
  detail: req(recSpec<Code>(reqStrs("acceptanceLabel"))),
});
const SNAPSHOT_DECISION_ROW_SPEC = recSpec<Code>({
  ...reqStrs("id", "title", "workspace", "decisionKind", "realization", "outcome"),
  structure: req(oneOf("structured", "unstructured")),
  structured: opt(FLAG_SPEC),
  ...optStrs("accountable"),
  optionCount: opt(NON_NEG_INT_SPEC),
  openQuestionCount: opt(NON_NEG_INT_SPEC),
  hasRecommendation: opt(FLAG_SPEC),
});
const SNAPSHOT_WP_NODE_SPEC: Spec<Code> = recSpec<Code>({
  ...reqStrs("id", "title", "label"),
  ...WP_COUNTS_FIELDS,
  ...optStrs("code", "role"),
  terminal: opt(FLAG_SPEC),
  partial: opt(FLAG_SPEC),
  leaves: req(listOf(recSpec<Code>({
    ...REPORT_ITEM_BASE,
    specStatus: req(NON_EMPTY),
    awaitedOnDecision: opt(FLAG_SPEC),
    openBlockers: req(listOf(recSpec<Code>({
      ...reqStrs("blockerId", "kind", "reason"),
      ...optStrs("ref", "scope", "resolutionRule", "engagementRef"),
    }))),
  }))),
  children: req(listOf({ is: "lazy", of: () => SNAPSHOT_WP_NODE_SPEC })),
});

const LIVE_RECORD_BASE_FIELDS: Readonly<Record<string, Field<Code>>> = {
  ...reqStrs("recordId", "tenantId", "workspaceId"),
  derivedWorktreeId: req(WORKTREE_SPEC),
  domain: req(oneOf("project", "harness")),
  templateRef: req(ONTOLOGY_REF_SPEC),
};
const LIVE_RECORD_SPEC: Spec<Code> = {
  is: "tagged",
  tag: "kind",
  cases: {
    event: recSpec<Code>({
      ...LIVE_RECORD_BASE_FIELDS,
      kind: req(oneOf("event")),
      streamSeq: req(POS_INT_SPEC),
      event: req(recSpec<Code>({
        ...reqStrs("id", "type", "aggregate", "aggregateId", "by"),
        at: req(INSTANT_SPEC),
        payload: req(JSON_RECORD_SPEC),
        prov: opt(recSpec<Code>({
          ...reqStrs("transport", "auth"),
          proposed: req(FLAG_SPEC),
          ...optStrs("principal", "sig"),
        })),
        ...optStrs("clientToken", "cmdId"),
        cmd: opt(recSpec<Code>({ i: req(INT_SPEC), n: req(INT_SPEC) })),
      })),
    }),
    "state-entity": recSpec<Code>({
      ...LIVE_RECORD_BASE_FIELDS,
      kind: req(oneOf("state-entity")),
      ...reqStrs("collection", "entityId"),
      entity: req(JSON_RECORD_SPEC),
    }),
    "report-row": recSpec<Code>({
      ...LIVE_RECORD_BASE_FIELDS,
      kind: req(oneOf("report-row")),
      row: req(SNAPSHOT_REPORT_ROW_SPEC),
      outsideRollup: opt(FLAG_SPEC),
    }),
    "report-summary": recSpec<Code>({
      ...LIVE_RECORD_BASE_FIELDS,
      kind: req(oneOf("report-summary")),
      baseline: opt(recSpec<Code>(reqStrs("input", "resolvedCommit"))),
      wpTotals: req(recSpec<Code>(WP_COUNTS_FIELDS)),
      coverage: req(recSpec<Code>({
        projected: req(NON_NEG_INT_SPEC),
        rendered: req(NON_NEG_INT_SPEC),
        omitted: req(listOf(recSpec<Code>(reqStrs("label", "reason")))),
        aggregated: req(listOf(NON_EMPTY)),
      })),
      decisions: opt(listOf(SNAPSHOT_DECISION_ROW_SPEC)),
      wpTree: opt(listOf(SNAPSHOT_WP_NODE_SPEC)),
    }),
    directive: recSpec<Code>({
      ...LIVE_RECORD_BASE_FIELDS,
      kind: req(oneOf("directive")),
      directive: req(recSpec<Code>({
        ...reqStrs("id", "kind", "text"),
        source: req(oneOf("rule-derived")),
        ...optStrs("aggregateId"),
      })),
    }),
  },
};

const PR_SLICE_DATA_SPEC = recSpec<Code>({
  targetRootDir: req(NON_EMPTY, PATH_ESCAPE),
  ...reqStrs("tenantId", "workspaceId", "prBranchName", "mandateId"),
  derivedWorktreeId: req(WORKTREE_SPEC),
  prBranchSlug: opt(SLUG_SPEC, PATH_ESCAPE),
  baseCommitSha: req(COMMIT_SPEC),
  headCommitSha: req(COMMIT_SPEC),
  templateRef: req(TRACK_REF_SPEC),
  baseTemplateRef: opt(TRACK_REF_SPEC),
  ...optStrs("mappingRef", "projectionId"),
  records: req(listOf(LIVE_RECORD_SPEC, { distinct: "recordId" })),
  ownerTablePolicy: opt(OWNER_POLICY_SPEC, PRIVACY_CODE),
  privacy: opt(PRIVACY_OPTIONS_SPEC, PRIVACY_CODE),
  writeToDisk: opt(FLAG_SPEC),
});

// --- Single-read closed port-answer admission (M4) ---

type RegistryPort = Admitted<"registry-port", { readonly resolveTemplateVersion: (lookup: unknown) => unknown }>;
type LedgerPort = Admitted<"ledger-port", { readonly getEffectiveTrackStatus: (id: unknown) => unknown }>;

function captureProjectionPorts(apart: ReadonlyMap<string, unknown>): {
  readonly registry: RegistryPort; readonly verdictLedger: LedgerPort;
} {
  return {
    registry: capturePort(apart.get("registry"), ["resolveTemplateVersion"], "input.registry", SYNTAX) as RegistryPort,
    verdictLedger: capturePort(
      apart.get("verdictLedger"), ["getEffectiveTrackStatus"], "input.verdictLedger", SYNTAX,
    ) as LedgerPort,
  };
}

const JSON_ANY: Spec<never> = checkSpec((v) => v !== undefined, "be plain JSON");

const REGISTRY_STORED_OPT_KEYS = [
  "lineage", "templateId", "templateVersion", "metamodelVersion", "templateDigestSha256",
  "presentationDigest", "rawSha256", "pinsDigest", "bundleDigest", "mappingDigestSha256",
  "parentPin", "mappingPin", "composedLineagePins", "nodeTypeIds", "locked",
  "pinnedBundleJson", "provenance", "writerMandate", "registeredAtIso", "originTxId",
] as const;
const REGISTRY_RECORD_SPEC: RecordSpec<Code> = recSpec<Code>({
  ...Object.fromEntries(REGISTRY_STORED_OPT_KEYS.map((k) => [k, opt(JSON_ANY, DIGEST_MISMATCH)])),
  templateEnvelope: req(ONTOLOGY_REF_SPEC, DIGEST_MISMATCH),
  document: req(JSON_RECORD_SPEC, DIGEST_MISMATCH),
});
const REGISTRY_OK_OUTER_SPEC = recSpec<Code>({
  ok: req(checkSpec((v) => v === true, "be true"), DIGEST_MISMATCH),
  status: req(oneOf("found"), DIGEST_MISMATCH),
});
const REGISTRY_FAIL_OUTER_SPEC = recSpec<Code>({
  ok: req(checkSpec((v) => v === false, "be false"), DIGEST_MISMATCH),
  status: req(oneOf("not-found", "refused-integrity-mismatch", "refused-metamodel-invalid"), DIGEST_MISMATCH),
  diagnostics: opt(listOf(JSON_ANY), DIGEST_MISMATCH),
});

async function resolveTemplateDoc(
  registry: RegistryPort,
  ref: OntologyTemplateEnvelopeRef,
  path: string,
): Promise<PlainRecord> {
  let rawRes: unknown;
  try {
    rawRes = await registry.resolveTemplateVersion({
      lineage: ref.lineage, templateId: ref.templateId,
      templateVersion: ref.templateVersion, templateDigestSha256: ref.templateDigestSha256,
    });
  } catch {
    return refuse(NOT_REGISTERED, path, "resolve cleanly from LineageRegistryStore");
  }
  const { data: outer, apart: outerApart } = readRecord(rawRes, path, ["record"], reading(path));
  if (outer.ok === false) {
    if (outerApart.has("record")) refuse(DIGEST_MISMATCH, `${path}.record`, "not be stated when ok is false");
    const failed = admitData<{ readonly status: string }, Code>(REGISTRY_FAIL_OUTER_SPEC, outer, path, DIGEST_MISMATCH);
    return refuse(
      failed.status === "not-found" ? NOT_REGISTERED : DIGEST_MISMATCH,
      path, "name a registered template version matching templateDigestSha256",
    );
  }
  admitData(REGISTRY_OK_OUTER_SPEC, outer, path, DIGEST_MISMATCH);
  const rawRecord = outerApart.get("record");
  if (rawRecord === undefined) return refuse(DIGEST_MISMATCH, `${path}.record`, "be stated");
  const recPath = `${path}.record`;
  const { data: recData, apart: recApart } = readRecord(rawRecord, recPath, ["pinnedRawBytes"], reading(recPath));
  const rawBytes = recApart.get("pinnedRawBytes");
  if (rawBytes !== undefined && !(rawBytes instanceof Uint8Array)) {
    refuse(DIGEST_MISMATCH, `${recPath}.pinnedRawBytes`, "be a Uint8Array when stated");
  }
  const rec = admitData<
    { readonly templateEnvelope: OntologyTemplateEnvelopeRef; readonly document: PlainRecord },
    Code
  >(REGISTRY_RECORD_SPEC, recData, recPath, DIGEST_MISMATCH);
  if (!sameRef(rec.templateEnvelope, ref)) {
    refuse(DIGEST_MISMATCH, path, "resolve to the exact requested templateRef and digest");
  }
  return rec.document;
}

const LEDGER_STATUS_SPEC = recSpec<Code>({
  ok: req(checkSpec((v) => v === true, "be true")),
  acceptedForProjection: req(FLAG_SPEC),
  authoritativeTrackVerdict: req({ is: "orNull", of: JSON_RECORD_SPEC }),
  targetRecordId: opt(NON_EMPTY),
  reviewStatus: opt(oneOf(
    "proposed", "recorded-bounded-type", "promotion-draft-awaiting-third-party", "approved", "rejected",
  )),
  engramBlocked: opt(FLAG_SPEC),
  engramVerdict: opt({ is: "orNull", of: JSON_RECORD_SPEC }),
  history: opt(listOf(JSON_RECORD_SPEC)),
});

function readLedgerStatus(
  ledger: LedgerPort,
  recordId: string,
  path: string,
): { readonly acceptedForProjection: boolean; readonly authoritativeTrackVerdict: PlainRecord | null } {
  let rawRes: unknown;
  try {
    rawRes = ledger.getEffectiveTrackStatus(recordId);
  } catch {
    return refuse(SYNTAX, path, "query VerdictLedger without throwing");
  }
  const { data } = readRecord(rawRes, path, [], reading(path));
  return admitData(LEDGER_STATUS_SPEC, data, path, SYNTAX);
}

function selectProjectionDecl<T extends TrackPrFileProjectionDecl | H2aOverlayFileProjectionDecl>(
  doc: PlainRecord,
  projectionId: string | undefined,
  lineage: "track" | "h2a",
  expectedKind: "track-pr-slice" | "h2a-harness-overlay",
  missingCode: Code,
  knownNodeTypes: ReadonlySet<string>,
): { readonly key: string; readonly decl: T } {
  const projs = doc.file_projections;
  if (!isPlainRecord(projs)) {
    refuse(missingCode, "template.file_projections", `declare at least one ${expectedKind} projection`);
  }
  let key: string;
  let entry: PlainRecord;
  if (projectionId !== undefined) {
    const raw = stated(projs, projectionId) ? projs[projectionId] : undefined;
    if (!isPlainRecord(raw)) refuse(missingCode, `template.file_projections.${projectionId}`, "exist in template");
    if (raw.kind !== expectedKind) {
      refuse(LINEAGE_FORBIDDEN, `template.file_projections.${projectionId}.kind`, `be '${expectedKind}'`);
    }
    key = projectionId;
    entry = raw;
  } else {
    const matches = Object.entries(projs).filter(([, e]) => isPlainRecord(e) && e.kind === expectedKind);
    if (matches.length !== 1) {
      refuse(missingCode, "input.projectionId", `select one ${expectedKind} when template declares zero or multiple`);
    }
    key = matches[0]![0];
    entry = matches[0]![1] as PlainRecord;
  }
  const sink = { diagnostics: [] as MetamodelDiagnostic[], lineage, subject: "file_projections" };
  validateFileProjectionsAndOverlay(
    { file_projections: { [key]: entry } } as unknown as Record<string, JsonValue>,
    lineage, knownNodeTypes, undefined, sink,
  );
  if (sink.diagnostics.length > 0) {
    throw new Refused<Code>(sink.diagnostics.map((d) => ({
      code: d.code, path: `template.${d.path}`, expected: `pass Metamodel v1 validation (${d.message})`,
    })));
  }
  return { key, decl: entry as unknown as T };
}

// --- Track slice admission and execution ---

type AdmittedTrackSliceInput = Admitted<"track-slice-input", {
  readonly rootDir: SafeRootDir;
  readonly registry: RegistryPort;
  readonly verdictLedger: LedgerPort;
  readonly data: Omit<SerializeProjectPrSliceInput, "registry" | "verdictLedger">;
  readonly ownerPolicy: AdmittedOwnerPolicy;
  readonly writeToDisk: boolean;
}>;

function admitTrackSliceInput(raw: unknown): Entered<AdmittedTrackSliceInput, MetamodelDiagnostic> {
  return enterProj("input", () => {
    const { data, apart } = readRecord(raw, "input", ["registry", "verdictLedger"], reading("input"));
    const settled = admitData<Omit<SerializeProjectPrSliceInput, "registry" | "verdictLedger">, Code>(
      PR_SLICE_DATA_SPEC, data, "input", SYNTAX,
    );
    if (settled.mappingRef !== undefined && settled.baseTemplateRef === undefined) {
      refuse(SYNTAX, "input.mappingRef", "only be stated alongside input.baseTemplateRef");
    }
    if (settled.baseTemplateRef !== undefined && sameRef(settled.baseTemplateRef, settled.templateRef)) {
      refuse(DIGEST_MISMATCH, "input.baseTemplateRef", "differ from input.templateRef");
    }
    const { registry, verdictLedger } = captureProjectionPorts(apart);
    return Object.freeze({
      rootDir: admitRootDir(settled.targetRootDir, "input.targetRootDir"),
      registry, verdictLedger, data: settled,
      ownerPolicy: compileOwnerPolicy(settled.ownerTablePolicy), writeToDisk: settled.writeToDisk ?? true,
    }) as AdmittedTrackSliceInput;
  }, "track");
}

function filterAcceptedTrackRecords(
  admitted: AdmittedTrackSliceInput,
  snapshotSchema: TrackPrFileProjectionDecl["state_snapshot"]["schema"],
) {
  const { data, verdictLedger } = admitted;
  const events: Array<Extract<LiveRegistryTrackRecord, { readonly kind: "event" }>> = [];
  const entities: Array<Extract<LiveRegistryTrackRecord, { readonly kind: "state-entity" }>> = [];
  const reportRows: Array<Extract<LiveRegistryTrackRecord, { readonly kind: "report-row" }>> = [];
  const reportSummaries: Array<Extract<LiveRegistryTrackRecord, { readonly kind: "report-summary" }>> = [];
  const directives: SnapshotDirective[] = [];
  const excludedRecordIds: string[] = [];
  for (let i = 0; i < data.records.length; i += 1) {
    const rec = data.records[i]!;
    const inScope =
      rec.tenantId === data.tenantId && rec.workspaceId === data.workspaceId &&
      rec.derivedWorktreeId === data.derivedWorktreeId && rec.domain === "project" &&
      sameRef(rec.templateRef, data.templateRef);
    if (!inScope) {
      excludedRecordIds.push(rec.recordId);
      continue;
    }
    if (!readLedgerStatus(verdictLedger, rec.recordId, `input.records[${i}]`).acceptedForProjection) {
      if (
        snapshotSchema === "track.snapshot/v1" &&
        (rec.kind === "report-row" || rec.kind === "report-summary" || rec.kind === "directive")
      ) {
        refuse(D29_INCOMPLETE, `input.records[${i}]`, "be accepted for projection under track.snapshot/v1");
      }
      excludedRecordIds.push(rec.recordId);
      continue;
    }
    if (rec.kind === "event") events.push(rec);
    else if (rec.kind === "state-entity") entities.push(rec);
    else if (rec.kind === "report-row") reportRows.push(rec);
    else if (rec.kind === "report-summary") reportSummaries.push(rec);
    else directives.push(rec.directive);
  }
  return Object.freeze({
    events: Object.freeze(events),
    entities: Object.freeze(entities),
    reportRows: Object.freeze(reportRows),
    reportSummaries: Object.freeze(reportSummaries),
    directives: Object.freeze(directives),
    excludedRecordIds: Object.freeze(excludedRecordIds),
  });
}

async function runTrackSliceProjection(
  admitted: AdmittedTrackSliceInput,
): Promise<Extract<SerializeProjectPrSliceResult, { readonly ok: true }>> {
  const { rootDir, registry, data, ownerPolicy, writeToDisk } = admitted;
  const rawYaml = readConfinedTextFile(rootDir, "track.ontology.yaml", "track.ontology.yaml");
  if (rawYaml === null) refuse(NOT_REGISTERED, "track.ontology.yaml", "exist at targetRootDir/track.ontology.yaml");
  const manifest = parseTrackOntologyYaml(rawYaml, "track.ontology.yaml");
  if (!sameRef(manifest.profile, data.templateRef)) {
    refuse(DIGEST_MISMATCH, "track.ontology.yaml.profile", "match input.templateRef exactly");
  }
  const doc = await resolveTemplateDoc(registry, data.templateRef, "input.templateRef");
  if (data.baseTemplateRef !== undefined) {
    await resolveTemplateDoc(registry, data.baseTemplateRef, "input.baseTemplateRef");
  }
  const { key: declKey, decl } = selectProjectionDecl<TrackPrFileProjectionDecl>(
    doc, data.projectionId, "track", "track-pr-slice", D29_INCOMPLETE, new Set(),
  );
  if (decl.state_snapshot.schema === "track.snapshot/v1" && decl.state_snapshot.report_sections !== undefined) {
    const declared = new Set(decl.state_snapshot.report_sections);
    const hasInvalid = decl.state_snapshot.report_sections.some((s) => !VALID_REPORT_SECTION_SET.has(s));
    const hasMissing = REQUIRED_REPORT_SECTIONS.some((s) => !declared.has(s));
    if (hasInvalid || hasMissing || declared.size !== decl.state_snapshot.report_sections.length) {
      refuse(
        D29_INCOMPLETE,
        `template.file_projections.${declKey}.state_snapshot.report_sections`,
        "declare every required track.snapshot/v1 section (only report.outsideRollup is optional)",
      );
    }
  }
  const filtered = filterAcceptedTrackRecords(admitted, decl.state_snapshot.schema);
  const stream = frameTrackEvents(filtered.events, decl, data.templateRef);
  const snapshot = decl.state_snapshot.schema === "track.state-snapshot/v1"
    ? buildStateSnapshot(decl, stream.head.streamLength, filtered.entities)
    : buildReportSnapshot(declKey, decl, stream.events, filtered);
  const snapshotBytes = `${canonicalBytes(snapshot)}\n`;
  const snapshotSha256 = sha256Of(snapshotBytes);
  const sites: ProjSite[] = [];
  auditOwnerFields(stream.cores as unknown as Plain, "events", null, ownerPolicy, sites);
  auditOwnerFields(snapshot, "snapshot", null, ownerPolicy, sites);
  screenDocWithD7(
    { events: stream.cores as unknown as JsonValue, snapshot: snapshot as unknown as JsonValue },
    data.privacy, "track", "serializeProjectPrSlice", sites,
  );
  if (sites.length > 0) throw new Refused<Code>(sites);
  const pathVars = { prBranchSlug: data.prBranchSlug, streamLength: String(stream.head.streamLength) };
  const resolveTrackPath = (tpl: string, diagPath: string): ConfinedPath =>
    substitutePathTemplate(tpl, pathVars, ".track", false, diagPath);
  const eventJournalPath = resolveTrackPath(
    decl.event_journal.relative_path_template, "event_journal.relative_path_template",
  );
  const headPath = resolveTrackPath(decl.head_anchor.relative_path_template, "head_anchor.relative_path_template");
  const stateSnapshotPath = resolveTrackPath(
    decl.state_snapshot.relative_path_template, "state_snapshot.relative_path_template",
  );
  const linkSidecarPath = resolveTrackPath(
    decl.link_fingerprint_sidecar.relative_path_template, "link_fingerprint_sidecar",
  );
  if (new Set([eventJournalPath, headPath, stateSnapshotPath, linkSidecarPath]).size !== 4) {
    refuse(PATH_ESCAPE, "file_projections", "map all four .track/ artifacts to distinct paths");
  }
  const linkFingerprint = jcsDigestOf({
    templateRef: data.templateRef, eventJournalSha256: stream.eventJournalSha256,
    stateSnapshotSha256: snapshotSha256, head: stream.head,
  });
  const sharedFields = {
    producer: "engram" as const, acceptor: "track-control" as const,
    registryAuthority: "engram" as const, contentMode: "both" as const, templateRef: data.templateRef,
    ...(data.baseTemplateRef === undefined ? {} : { baseTemplateRef: data.baseTemplateRef }),
    ...(data.mappingRef === undefined ? {} : { mappingRef: data.mappingRef }),
    eventJournalPath, eventJournalSha256: stream.eventJournalSha256,
    stateSnapshotPath, stateSnapshotSchema: decl.state_snapshot.schema, stateSnapshotSha256: snapshotSha256,
    headPath, head: stream.head, linkFingerprint,
  };
  const sidecarBytes = `${canonicalBytes({ schema: "engram.track-pr-link-fingerprint/v1", ...sharedFields })}\n`;
  const fileMap: Record<string, string> = {
    [eventJournalPath]: stream.eventJournalBytes,
    [headPath]: stream.headBytes,
    [stateSnapshotPath]: snapshotBytes,
    [linkSidecarPath]: sidecarBytes,
  };
  if (writeToDisk) {
    writeConfinedFiles(rootDir, [
      { relPath: eventJournalPath, content: stream.eventJournalBytes, diagPath: "eventJournalPath" },
      { relPath: headPath, content: stream.headBytes, diagPath: "headPath" },
      { relPath: stateSnapshotPath, content: snapshotBytes, diagPath: "stateSnapshotPath" },
      { relPath: linkSidecarPath, content: sidecarBytes, diagPath: "linkSidecarPath" },
    ]);
  }
  return Object.freeze({
    ok: true, ...sharedFields, linkSidecarPath, contentDigestSha256: sha256Of(sidecarBytes),
    files: Object.freeze(fileMap), wroteToDisk: writeToDisk, excludedRecordIds: filtered.excludedRecordIds,
  });
}

/** Materializes a deterministic template-driven `.track/` PR slice from engram's live registry (D28/D29/D34). */
export function serializeProjectPrSlice(input: unknown): Promise<SerializeProjectPrSliceResult> {
  return runAsyncEntry(
    admitTrackSliceInput(input), "track", "serializeProjectPrSlice", "projection", runTrackSliceProjection,
  );
}

// --- Generic template-anchored `.h2a/` tighten-only overlay engine (S0:322-331, S0:576, S0:911) ---

export type H2aOverlayTier = "repo" | "workspace" | "worktree";
export type H2aTemplateRef = OntologyTemplateEnvelopeRef & { readonly lineage: "h2a" };

/** S0 `domain_policies.autonomy_policy` ceiling shape narrowed tighten-only across repo <= workspace <= worktree. */
export type GenericAutonomyPolicyOverlay = Partial<NonNullable<DomainPoliciesDecl["autonomy_policy"]>>;

export interface H2aOverlayDecisionInput {
  readonly entityId: string;
  readonly nodeType: string;
  readonly fields: Readonly<Record<string, JsonValue>>;
  readonly targetRecordId?: string;
}

export interface H2aOverlayTierInput {
  readonly policy: GenericAutonomyPolicyOverlay;
  readonly decisions: readonly H2aOverlayDecisionInput[];
  readonly pathVars?: Readonly<Record<string, string>>;
}

export interface SerializeH2aHarnessOverlayInput {
  readonly targetRootDir: string;
  readonly registry: LineageRegistryStore;
  readonly verdictLedger: VerdictLedger;
  readonly harnessTemplateEnvelope: H2aTemplateRef;
  readonly projectionId?: string;
  readonly overlays: {
    readonly repo: H2aOverlayTierInput;
    readonly workspace?: H2aOverlayTierInput;
    readonly worktree?: H2aOverlayTierInput;
  };
  readonly privacy?: ProjectionPrivacyOptions;
  readonly writeToDisk?: boolean;
}

export interface ProjectedH2aOverlayTier {
  readonly tier: H2aOverlayTier;
  readonly relativePath: string;
  readonly bytes: string;
  readonly contentSha256: Sha256Digest;
  readonly decisionCount: number;
  readonly effectiveAutonomyPolicy: GenericAutonomyPolicyOverlay;
}

export type SerializeH2aHarnessOverlayResult =
  | {
      readonly ok: true;
      readonly overlays: readonly ProjectedH2aOverlayTier[];
      readonly effectiveAutonomyPolicy: GenericAutonomyPolicyOverlay;
      readonly linkSidecarPath: ".h2a/engram-harness-link.json";
      readonly linkSidecarBytes: string;
      readonly linkFingerprint: Sha256Digest;
      readonly files: Readonly<Record<string, string>>;
      readonly wroteToDisk: boolean;
    }
  | { readonly ok: false; readonly diagnostics: readonly MetamodelDiagnostic[] };

const H2A_LINK_SIDECAR_PATH = ".h2a/engram-harness-link.json" as ConfinedPath;
const TRACK_TEXT_RE = /(?:^|[\s"'`/:\\])\.track(?:[/\\]|$)|track\.ontology\.yaml|track-pr-slice/i;
const TRACK_KEY_RE = /^(?:trackTemplateRef|track_template|trackVerdict|track_verdict|targetTrackTemplate)$/i;
const AP_PREFIX = "domain_policies.autonomy_policy";
const AP_SET_KEYS = [
  "actor_classes", "mandated_act_operations", "mandated_act_proof_sources", "own_act_human_operations",
] as const;

const H2A_TIER_SPEC = recSpec<Code>({
  policy: req(JSON_RECORD_SPEC, CROSS_LINEAGE),
  decisions: req(listOf(recSpec<Code>({
    ...reqStrs("entityId", "nodeType"),
    fields: req(JSON_RECORD_SPEC),
    targetRecordId: opt(NON_EMPTY),
  }), { distinct: "entityId" })),
  pathVars: opt({ is: "map", of: NON_EMPTY }, PATH_ESCAPE),
});
const H2A_OVERLAY_DATA_SPEC = recSpec<Code>({
  targetRootDir: req(NON_EMPTY, PATH_ESCAPE),
  harnessTemplateEnvelope: req(recSpec<Code>({
    ...TRACK_REF_SPEC.fields,
    lineage: req(oneOf("h2a"), "MM_IDENTITY_MISSING_REQUIRED"),
  })),
  projectionId: opt(NON_EMPTY),
  overlays: req(recSpec<Code>({
    repo: req(H2A_TIER_SPEC, CROSS_LINEAGE),
    workspace: opt(H2A_TIER_SPEC),
    worktree: opt(H2A_TIER_SPEC),
  })),
  privacy: opt(PRIVACY_OPTIONS_SPEC, PRIVACY_CODE),
  writeToDisk: opt(FLAG_SPEC),
});

function scanOverlayForTrackCrossLineage(value: Plain, path: string, sites: ProjSite[]): void {
  if (typeof value === "string") {
    if (canonicalizeConfinedPath(value).touchesTrack || TRACK_TEXT_RE.test(value)) {
      sites.push({ code: CROSS_LINEAGE, path, expected: "never reference .track/ or Track templates" });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanOverlayForTrackCrossLineage(item, `${path}[${idx}]`, sites));
    return;
  }
  if (!isPlainRecord(value)) return;
  if (value.lineage === "track") {
    sites.push({ code: CROSS_LINEAGE, path: `${path}.lineage`, expected: "never target lineage 'track'" });
  }
  if (value.verdictAuthority === "track") {
    sites.push({ code: CROSS_LINEAGE, path: `${path}.verdictAuthority`, expected: "never replace a Track verdict" });
  }
  for (const key of Object.keys(value).sort()) {
    const childPath = `${path}.${key}`;
    if (TRACK_KEY_RE.test(key) || canonicalizeConfinedPath(key).touchesTrack || TRACK_TEXT_RE.test(key)) {
      sites.push({ code: CROSS_LINEAGE, path: childPath, expected: "never target Track paths or template keys" });
    }
    scanOverlayForTrackCrossLineage(value[key], childPath, sites);
  }
}

const isApPath = (path: string): boolean => path === AP_PREFIX || path.startsWith(`${AP_PREFIX}.`);

const remapPolicyPath = (tierPolicyPath: string, diagPath: string): string =>
  diagPath === AP_PREFIX
    ? tierPolicyPath
    : diagPath.startsWith(`${AP_PREFIX}.`)
      ? `${tierPolicyPath}.${diagPath.slice(AP_PREFIX.length + 1)}`
      : `template.${diagPath}`;

function dropUndefinedKeys(value: Plain): Plain {
  if (Array.isArray(value)) return Object.freeze(value.map(dropUndefinedKeys));
  if (!isPlainRecord(value)) return value;
  const out: Record<string, Plain> = {};
  for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = dropUndefinedKeys(v);
  return Object.freeze(out);
}

function canonicalizeAutonomyPolicy(raw: PlainRecord): GenericAutonomyPolicyOverlay {
  const out: Record<string, Plain> = { ...raw };
  for (const k of AP_SET_KEYS) {
    if (Array.isArray(out[k])) {
      out[k] = Object.freeze([...new Set(out[k] as readonly string[])].sort(ordinalCompare));
    }
  }
  return Object.freeze(out) as unknown as GenericAutonomyPolicyOverlay;
}

function collectApValidationSites(
  dp: PlainRecord,
  collectedStates: ReadonlySet<string>,
  targetPrefix: string,
  code: Code,
): ProjSite[] {
  const sink = { diagnostics: [] as MetamodelDiagnostic[], lineage: "h2a" as const, subject: "domain_policies" };
  validateDomainPolicies(dp as unknown as JsonValue, collectedStates, sink);
  return sink.diagnostics
    .filter((d) => isApPath(d.path))
    .map((d) => ({
      code,
      path: targetPrefix === "template" ? `template.${d.path}` : remapPolicyPath(targetPrefix, d.path),
      expected: `pass Metamodel v1 autonomy_policy validation (${d.message})`,
    }));
}

function applyAutonomyTier(
  masterDoc: PlainRecord,
  parentPolicy: PlainRecord,
  tierPolicy: PlainRecord,
  collectedStates: ReadonlySet<string>,
  tierPolicyPath: string,
  sites: ProjSite[],
): GenericAutonomyPolicyOverlay {
  const cleanTier = dropUndefinedKeys(tierPolicy) as PlainRecord;
  const merged = dropUndefinedKeys({ ...parentPolicy, ...cleanTier }) as PlainRecord;
  const masterDp = masterDoc.domain_policies as PlainRecord;
  const parentDoc: PlainRecord = { ...masterDoc, domain_policies: { ...masterDp, autonomy_policy: parentPolicy } };
  const candDp: PlainRecord = { ...masterDp, autonomy_policy: merged };
  const candDoc: PlainRecord = { ...masterDoc, domain_policies: candDp };
  const before = sites.length;
  const fwd = classifyV1Compatibility(parentDoc, candDoc);
  for (const r of fwd.refusals) {
    sites.push({
      code: isApPath(r.path) ? CROSS_LINEAGE : r.code,
      path: remapPolicyPath(tierPolicyPath, r.path),
      expected: `satisfy Metamodel v1 autonomy_policy (${r.message})`,
    });
  }
  if (sites.length === before) {
    const rev = classifyV1Compatibility(candDoc, parentDoc);
    const revNonBreaking = new Set(rev.deltas.filter((d) => d.kind === "non-breaking").map((d) => d.path));
    for (const d of fwd.deltas) {
      if (!isApPath(d.path)) continue;
      const addsNewCap =
        d.before === undefined &&
        (d.path === `${AP_PREFIX}.max_autonomous_create_level` || d.path === `${AP_PREFIX}.overlay_precedence`);
      if (d.kind === "non-breaking" || (!revNonBreaking.has(d.path) && !addsNewCap)) {
        sites.push({
          code: CROSS_LINEAGE,
          path: remapPolicyPath(tierPolicyPath, d.path),
          expected: `tighten or preserve parent autonomy_policy (${d.code})`,
        });
      }
    }
  }
  if (sites.length === before) {
    sites.push(...collectApValidationSites(candDp, collectedStates, tierPolicyPath, CROSS_LINEAGE));
  }
  return canonicalizeAutonomyPolicy(merged);
}

type AdmittedH2aOverlayInput = Admitted<"h2a-overlay-input", {
  readonly rootDir: SafeRootDir;
  readonly registry: RegistryPort;
  readonly verdictLedger: LedgerPort;
  readonly data: Omit<SerializeH2aHarnessOverlayInput, "registry" | "verdictLedger">;
  readonly writeToDisk: boolean;
}>;

function admitH2aOverlayInput(raw: unknown): Entered<AdmittedH2aOverlayInput, MetamodelDiagnostic> {
  return enterProj("input", () => {
    const { data, apart } = readRecord(raw, "input", ["registry", "verdictLedger"], reading("input"));
    const settled = admitData<Omit<SerializeH2aHarnessOverlayInput, "registry" | "verdictLedger">, Code>(
      H2A_OVERLAY_DATA_SPEC, data, "input", SYNTAX,
    );
    if (settled.overlays.worktree !== undefined && settled.overlays.workspace === undefined) {
      refuse(CROSS_LINEAGE, "input.overlays.workspace", "be stated whenever worktree overlay is present");
    }
    const { registry, verdictLedger } = captureProjectionPorts(apart);
    return Object.freeze({
      rootDir: admitRootDir(settled.targetRootDir, "input.targetRootDir"),
      registry,
      verdictLedger,
      data: settled,
      writeToDisk: settled.writeToDisk ?? true,
    }) as AdmittedH2aOverlayInput;
  }, "h2a");
}

async function runH2aOverlayProjection(
  admitted: AdmittedH2aOverlayInput,
): Promise<Extract<SerializeH2aHarnessOverlayResult, { readonly ok: true }>> {
  const { rootDir, registry, verdictLedger, data, writeToDisk } = admitted;
  const doc = await resolveTemplateDoc(registry, data.harnessTemplateEnvelope, "input.harnessTemplateEnvelope");
  const collectedStates = new Set<string>();
  const nodeSink = { diagnostics: [] as MetamodelDiagnostic[], lineage: "h2a" as const, subject: "node_types" };
  const knownNodeTypes = validateNodeTypes(
    doc as unknown as Record<string, JsonValue>,
    { pinByAlias: new Map(), targetByAlias: new Map() },
    nodeSink,
    collectedStates,
  );
  validateHardening(doc.hardening as JsonValue, nodeSink, collectedStates);
  collectProjectedStages(doc as unknown as Record<string, JsonValue>, collectedStates);
  const { key: declKey, decl } = selectProjectionDecl<H2aOverlayFileProjectionDecl>(
    doc, data.projectionId, "h2a", "h2a-harness-overlay", LINEAGE_FORBIDDEN, knownNodeTypes,
  );
  const dp = doc.domain_policies;
  if (!isPlainRecord(dp) || !isPlainRecord(dp.autonomy_policy)) {
    refuse(DOMAIN_POLICY, `template.${AP_PREFIX}`, "declare the master autonomy_policy ceiling");
  }
  const masterApErrors = collectApValidationSites(dp, collectedStates, "template", DOMAIN_POLICY);
  if (masterApErrors.length > 0) throw new Refused<Code>(masterApErrors);
  const allowedNodes = new Set(decl.include_node_types);
  const chain: ReadonlyArray<readonly [H2aOverlayTier, H2aOverlayTierInput]> = [
    ["repo", data.overlays.repo],
    ...(data.overlays.workspace === undefined ? [] : ([["workspace", data.overlays.workspace]] as const)),
    ...(data.overlays.worktree === undefined ? [] : ([["worktree", data.overlays.worktree]] as const)),
  ];
  const sites: ProjSite[] = [];
  let effective: GenericAutonomyPolicyOverlay = canonicalizeAutonomyPolicy(
    dropUndefinedKeys(dp.autonomy_policy) as PlainRecord,
  );
  const projectedTiers: ProjectedH2aOverlayTier[] = [];
  const overlayDocs: PlainRecord[] = [];
  const seenPaths = new Set<string>();

  for (const [tier, tierInput] of chain) {
    const tierPath = `input.overlays.${tier}`;
    scanOverlayForTrackCrossLineage(tierInput as unknown as Plain, tierPath, sites);
    tierInput.decisions.forEach((dec, i) => {
      if (!allowedNodes.has(dec.nodeType)) {
        sites.push({ code: LINEAGE_FORBIDDEN, path: `${tierPath}.decisions[${i}].nodeType`, expected: "be declared" });
      }
      if (dec.targetRecordId === undefined) return;
      const status = readLedgerStatus(verdictLedger, dec.targetRecordId, `${tierPath}.decisions[${i}].targetRecordId`);
      if (status.authoritativeTrackVerdict !== null) {
        sites.push({
          code: CROSS_LINEAGE, path: `${tierPath}.decisions[${i}].targetRecordId`,
          expected: "never target or replace a recorded Track verdict",
        });
      }
    });
    effective = applyAutonomyTier(
      doc, effective as unknown as PlainRecord, tierInput.policy as unknown as PlainRecord,
      collectedStates, `${tierPath}.policy`, sites,
    );
    const projectedDecisions = Object.freeze(
      [...tierInput.decisions].sort((a, b) => ordinalCompare(a.entityId, b.entityId)).map((dec) => {
        const src: Readonly<Record<string, Plain>> = {
          ...(dec.fields as unknown as Readonly<Record<string, Plain>>),
          entityId: dec.entityId, nodeType: dec.nodeType,
        };
        const out: Record<string, Plain> = {};
        for (const f of decl.projected_fields) if (Object.hasOwn(src, f)) out[f] = src[f]!;
        return Object.freeze(out);
      }),
    );
    const overlayDoc: PlainRecord = Object.freeze({
      schema: "h2a.harness-overlay/v1", tier, precedence: "tighten-only",
      harnessTemplateEnvelope: data.harnessTemplateEnvelope as unknown as Plain,
      effectiveAutonomyPolicy: effective as unknown as Plain, decisions: projectedDecisions,
    });
    overlayDocs.push(overlayDoc);
    const rawTpl = decl.relative_path_templates ? decl.relative_path_templates[tier] : decl.relative_path_template;
    const relPath = substitutePathTemplate(
      rawTpl, tierInput.pathVars ?? {}, ".h2a", true, `file_projections.${declKey}.relative_path_template`,
    );
    if (relPath === H2A_LINK_SIDECAR_PATH) {
      refuse(PATH_ESCAPE, `file_projections.${declKey}`, "not collide with .h2a/engram-harness-link.json");
    }
    if (seenPaths.has(relPath)) refuse(PATH_ESCAPE, `file_projections.${declKey}`, "map tiers to distinct paths");
    seenPaths.add(relPath);
    const bytes = decl.format === "yaml"
      ? ((s) => (s.endsWith("\n") ? s : `${s}\n`))(stringifyYaml(overlayDoc, { sortMapEntries: true }))
      : `${canonicalBytes(overlayDoc)}\n`;
    projectedTiers.push(Object.freeze({
      tier, relativePath: relPath, bytes, contentSha256: sha256Of(bytes),
      decisionCount: projectedDecisions.length, effectiveAutonomyPolicy: effective,
    }));
  }
  screenDocWithD7(
    { overlays: overlayDocs as unknown as JsonValue },
    data.privacy, "h2a", "serializeH2aHarnessOverlay", sites,
  );
  if (sites.length > 0) throw new Refused<Code>(sites);
  const linkEntries = Object.freeze(projectedTiers.map((t) => Object.freeze({
    tier: t.tier, relativePath: t.relativePath, contentSha256: t.contentSha256, decisionCount: t.decisionCount,
  })));
  const linkFingerprint = jcsDigestOf({
    harnessTemplateEnvelope: data.harnessTemplateEnvelope, overlays: linkEntries,
  });
  const linkSidecarBytes = `${canonicalBytes({
    schema: "engram.h2a-harness-link-fingerprint/v1",
    harnessTemplateEnvelope: data.harnessTemplateEnvelope, overlays: linkEntries, linkFingerprint,
  })}\n`;
  const fileMap: Record<string, string> = { [H2A_LINK_SIDECAR_PATH]: linkSidecarBytes };
  const toWrite = projectedTiers.map((t) => {
    fileMap[t.relativePath] = t.bytes;
    return { relPath: t.relativePath as ConfinedPath, content: t.bytes, diagPath: `${t.tier}Overlay` };
  });
  toWrite.push({ relPath: H2A_LINK_SIDECAR_PATH, content: linkSidecarBytes, diagPath: "linkSidecarPath" });
  if (writeToDisk) writeConfinedFiles(rootDir, toWrite);
  return Object.freeze({
    ok: true, overlays: Object.freeze(projectedTiers), effectiveAutonomyPolicy: effective,
    linkSidecarPath: ".h2a/engram-harness-link.json", linkSidecarBytes, linkFingerprint,
    files: Object.freeze(fileMap), wroteToDisk: writeToDisk,
  });
}

/**
 * Materializes a template-anchored tighten-only `.h2a/` overlay chain without touching `.track/` (D31/Point 4B).
 * `.h2a/engram-harness-link.json` is the sole manifest of active overlays; earlier tier files on disk are not
 * deleted automatically.
 */
export function serializeH2aHarnessOverlay(input: unknown): Promise<SerializeH2aHarnessOverlayResult> {
  return runAsyncEntry(
    admitH2aOverlayInput(input), "h2a", "serializeH2aHarnessOverlay", "overlay", runH2aOverlayProjection,
  );
}

/** Compile-time proof that no internal projection function accepts an unbranded caller value. Never called. */
function brandsAreRequired(
  raw: {
    readonly rootDir: string;
    readonly relPath: string;
    readonly data: PlainRecord;
    readonly ownerPolicy: readonly CompiledPrivateHash[];
    readonly registry: LineageRegistryStore;
    readonly ledger: VerdictLedger;
    readonly trackRef: TrackTemplateRef;
    readonly trackInput: SerializeProjectPrSliceInput;
    readonly h2aInput: SerializeH2aHarnessOverlayInput;
  },
  admitted: {
    readonly rootDir: SafeRootDir;
    readonly relPath: ConfinedPath;
    readonly ownerPolicy: AdmittedOwnerPolicy;
    readonly registry: RegistryPort;
    readonly ledger: LedgerPort;
  },
): void {
  // @ts-expect-error unbranded rootDir cannot enter assertNoSymlinkPath
  assertNoSymlinkPath(raw.rootDir, raw.relPath, "p");
  // @ts-expect-error unbranded rootDir cannot enter readConfinedTextFile
  readConfinedTextFile(raw.rootDir, raw.relPath, "p");
  // @ts-expect-error unbranded rootDir cannot write files
  writeConfinedFiles(raw.rootDir, [{ relPath: admitted.relPath, content: "", diagPath: "p" }]);
  // @ts-expect-error unbranded relative path cannot be written by writeConfinedFiles
  writeConfinedFiles(admitted.rootDir, [{ relPath: raw.relPath, content: "", diagPath: "p" }]);
  // @ts-expect-error unbranded owner policy cannot audit owner-visible text
  auditOwnerVisibleString("ok", "p", "facts", raw.ownerPolicy, []);
  // @ts-expect-error unbranded owner policy cannot audit nested owner fields
  auditOwnerFields(raw.data, "p", "facts", raw.ownerPolicy, []);
  // @ts-expect-error unbranded registry cannot resolve template documents
  void resolveTemplateDoc(raw.registry, raw.trackRef, "p");
  // @ts-expect-error unbranded ledger cannot be queried for Track status
  readLedgerStatus(raw.ledger, "r1", "p");
  // @ts-expect-error unbranded Track slice input cannot execute projection
  void runTrackSliceProjection(raw.trackInput);
  // @ts-expect-error unbranded Track slice input cannot filter live records
  filterAcceptedTrackRecords(raw.trackInput, "track.snapshot/v1");
  // @ts-expect-error unbranded h2a input cannot execute overlay projection
  void runH2aOverlayProjection(raw.h2aInput);
  // @ts-expect-error unbranded plain record cannot enter admitData
  admitData(ONTOLOGY_REF_SPEC, raw.data, "ref", SYNTAX);
  // @ts-expect-error ConfinedPath brand cannot be forged from a raw string
  const forgedPath: ConfinedPath = raw.relPath;
  // @ts-expect-error SafeRootDir brand cannot be forged from a raw string
  const forgedRoot: SafeRootDir = raw.rootDir;
  void [forgedPath, forgedRoot, admitted.ownerPolicy, admitted.registry, admitted.ledger];
}
