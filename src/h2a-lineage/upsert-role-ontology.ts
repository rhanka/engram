import {
  PII_CATEGORY_RULES_V1,
  validateConfidentialityDenyListV1,
  type ConfidentialityDenyListV1,
} from "../../engram-memory/dist/privacy/deny-list.js";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  ARCHI_V1_BOOTSTRAP_RECORD,
  verifySignedH2AMandate,
} from "../lineage-registry/store.js";
import {
  admitData,
  capturePort,
  enterWith,
  INSTANT_SPEC,
  JSON_RECORD_SPEC,
  LINEAGE_SPEC,
  listOf,
  MAX_TEXT,
  NON_EMPTY,
  oneOf,
  opt,
  reading,
  readRecord,
  recSpec,
  refuse,
  req,
  SEMVER_SPEC,
  SHA256_SPEC,
  TEMPLATE_ID_SPEC,
  type Entered,
  type PlainRecord,
  type Site,
} from "../lineage-registry/verdict-ledger.js";
import type { JsonValue } from "../json-value.js";
import type { LineageId, Sha256Digest } from "../metamodel-contracts.js";
import {
  createMetamodelDiagnostic,
  type MetamodelDiagnostic,
  type MetamodelDiagnosticCode,
} from "../metamodel/diagnostics.js";
import { projectDocument } from "../metamodel/semver-gate.js";
import type { MetamodelPrivacyContext } from "../metamodel/types.js";
import { isSha256Digest, type ValidationSink } from "../metamodel/validate-common.js";
import { validatePrivacyDenylist } from "../metamodel/validate-privacy.js";
import { validateIdentity } from "../metamodel/validate-syntax.js";
import { ARCHI_V1_PIN } from "../ontology-guardian/archi-profile.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { fromInternalDigest, semanticProfileDigest } from "../ontology-guardian/digests.js";
import { isDigest } from "../ontology-guardian/types.js";
import { isRecord } from "../profile-validate.js";
import {
  canSignArtifactKind,
  H2A_ARCHI_ALLOWED_TARGETS,
  H2A_CANONICAL_TEMPLATE_IDS,
  H2A_EXTERNAL_TRACK_SKILL_ANCHORS,
  H2A_GENERIC_HARNESS_SKILLS,
  H2A_LINEAGE_ID,
  H2A_METAMODEL_VERSION,
  H2A_OWNED_SKILLS,
  H2A_REGISTRATION_RIGHT,
  H2A_ROLES,
  H2A_ROLES_TEMPLATE_ID,
  H2A_SKILL_PACKAGE_OWNERS,
  H2A_SOLE_AUTHOR_PROVIDER,
  H2A_TRACK_ALLOWED_RELATIONS,
  H2A_TRACK_COUPLED_H2A_SKILLS,
  SUBAGENT_ADDRESS_RE,
  SUBAGENT_ADDRESS_SEPARATOR,
  SUBAGENT_INHERITED_ROLE,
  type EvaluateActorCapabilitiesResult,
  type H2aActorCapabilityInput,
  type H2aGuardDiagnostic,
  type H2aGuardDiagnosticCode,
  type H2aParentActorInput,
  type H2aSeedGraphEdge,
  type H2aSeedGraphNode,
  type H2aSubagentBindingInput,
  type ParseSubagentAddressResult,
  type ResolveSubagentRoleResult,
  type UpsertH2aOntologyGraphInput,
  type UpsertH2aOntologyGraphResult,
  type VerifyArchiV1Result,
} from "./contracts.js";

declare const H2A_ADMITTED: unique symbol;
type Admitted<Kind extends string, Shape> = Shape & { readonly [H2A_ADMITTED]: Kind };
type ParsedSubagent = Admitted<
  "parsed-subagent",
  { readonly id: string; readonly parentInstance: string; readonly name: string }
>;

const GUARD_SYNTAX: H2aGuardDiagnosticCode = "MM_SYNTAX_NON_PLAIN_OBJECT";
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

function isWellFormedText(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    }
  }
  return true;
}

const uniqueSorted = (items: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(items)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));

const guardDiag = (site: Site<H2aGuardDiagnosticCode>): H2aGuardDiagnostic =>
  Object.freeze({ code: site.code, severity: "error", path: site.path, message: `${site.path} must ${site.expected}` });

const enterGuard = <V>(root: string, read: () => V): Entered<V, H2aGuardDiagnostic> =>
  enterWith(root, read, GUARD_SYNTAX, guardDiag);

function parseSubagentParts(address: string, path: string): ParsedSubagent {
  if (address.length > MAX_TEXT || !isWellFormedText(address) || CONTROL_CHAR_RE.test(address)) {
    refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_INVALID_ADDRESS", path, "be a well-formed subagent address");
  }
  if (!SUBAGENT_ADDRESS_RE.test(address)) {
    refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_INVALID_ADDRESS", path, "match <parent>~<leaf> via lastIndexOf('~')");
  }
  const splitAt = address.lastIndexOf(SUBAGENT_ADDRESS_SEPARATOR);
  const parentInstance = address.slice(0, splitAt);
  const name = address.slice(splitAt + 1);
  if (parentInstance.trim().length === 0 || name.trim().length === 0) {
    refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_INVALID_ADDRESS", path, "carry non-empty parent and leaf segments");
  }
  return Object.freeze({ id: address, parentInstance, name }) as ParsedSubagent;
}

/** Pure single-read parser splitting subagent addresses on `lastIndexOf("~")` (`S4 §1.2.1`, `§5.1`). */
export function parseSubagentAddress(rawAddress: unknown): ParseSubagentAddressResult {
  const entered = enterGuard("address", () => {
    if (typeof rawAddress !== "string") {
      refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_INVALID_ADDRESS", "address", "be a string");
    }
    return parseSubagentParts(rawAddress, "address");
  });
  if (!entered.ok) return Object.freeze({ ok: false, diagnostics: entered.diagnostics });
  return Object.freeze({ ok: true, ...entered.value, inheritedRole: SUBAGENT_INHERITED_ROLE });
}

type AdmittedSubagentBinding = Admitted<"subagent-binding", H2aSubagentBindingInput>;
type AdmittedParentActor = Admitted<"parent-actor", H2aParentActorInput>;

const STRING_LIST = listOf<H2aGuardDiagnosticCode>(NON_EMPTY);
const SUBAGENT_BINDING_SPEC = recSpec<H2aGuardDiagnosticCode>({
  id: req(NON_EMPTY, "H2A_SUBAGENT_INVALID_ADDRESS"),
  parentInstance: req(NON_EMPTY, "H2A_SUBAGENT_PARENT_MISMATCH"),
  name: req(NON_EMPTY, "H2A_SUBAGENT_INVALID_ADDRESS"),
  capabilities: opt(STRING_LIST),
  scopes: opt(STRING_LIST),
  requestedRole: opt(NON_EMPTY),
  createdAt: req(INSTANT_SPEC),
});
const PARENT_ACTOR_SPEC = recSpec<H2aGuardDiagnosticCode>({
  instanceKey: req(NON_EMPTY),
  role: req(oneOf(...H2A_ROLES)),
  capabilities: req(STRING_LIST),
  declaredCapabilities: opt(STRING_LIST),
  scopes: opt(STRING_LIST),
});

function computeSubagentInheritance(
  binding: AdmittedSubagentBinding,
  parent: AdmittedParentActor,
): ResolveSubagentRoleResult {
  const checked = enterGuard("binding", () => {
    const parsed = parseSubagentParts(binding.id, "binding.id");
    if (parsed.parentInstance !== binding.parentInstance) {
      refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_PARENT_MISMATCH", "binding.parentInstance", "match id prefix");
    }
    if (parsed.name !== binding.name) {
      refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_INVALID_ADDRESS", "binding.name", "match id leaf segment");
    }
    if (binding.parentInstance !== parent.instanceKey) {
      refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_PARENT_MISMATCH", "binding.parentInstance", "match parent key");
    }
    if (parent.role !== SUBAGENT_INHERITED_ROLE) {
      refuse<H2aGuardDiagnosticCode>(
        "H2A_SUBAGENT_PARENT_NOT_AGENTS",
        "parent.role",
        "be AGENTS (only AGENTS spawn subagents)",
      );
    }
    if (binding.requestedRole !== undefined && binding.requestedRole !== SUBAGENT_INHERITED_ROLE) {
      refuse<H2aGuardDiagnosticCode>("H2A_SUBAGENT_ROLE_OVERRIDE_FORBIDDEN", "binding.requestedRole", "be AGENTS");
    }
    const parentCaps = new Set(parent.capabilities);
    if (binding.capabilities !== undefined) {
      binding.capabilities.forEach((cap, idx) => {
        if (!parentCaps.has(cap)) {
          refuse<H2aGuardDiagnosticCode>(
            "H2A_SUBAGENT_CAPABILITIES_EXCEED_PARENT",
            `binding.capabilities[${idx}]`,
            "be within parent authoritative capabilities",
          );
        }
      });
    }
    const parentScopes = new Set(parent.scopes ?? []);
    if (binding.scopes !== undefined) {
      binding.scopes.forEach((sc, idx) => {
        if (!parentScopes.has(sc)) {
          refuse<H2aGuardDiagnosticCode>(
            "H2A_SUBAGENT_SCOPES_EXCEED_PARENT",
            `binding.scopes[${idx}]`,
            "be within parent scopes",
          );
        }
      });
    }
    return Object.freeze({
      ok: true as const,
      id: parsed.id,
      parentInstance: parsed.parentInstance,
      name: parsed.name,
      effectiveRole: SUBAGENT_INHERITED_ROLE,
      effectiveCapabilities: uniqueSorted(binding.capabilities ?? parent.capabilities),
      effectiveScopes: uniqueSorted(binding.scopes ?? parent.scopes ?? []),
      ignoredDeclaredCapabilities: uniqueSorted(parent.declaredCapabilities ?? []),
    });
  });
  return checked.ok ? checked.value : Object.freeze({ ok: false, diagnostics: checked.diagnostics });
}

/** Resolves subagent `AGENTS` role inheritance and authoritative capability/scope ceilings (`S4 §1.2.1`, `§5.1`). */
export function resolveSubagentRoleInheritance(rawBinding: unknown, rawParent: unknown): ResolveSubagentRoleResult {
  const b = enterGuard("binding", () => {
    const { data } = readRecord(rawBinding, "binding", [], reading("binding"));
    return admitData<H2aSubagentBindingInput, H2aGuardDiagnosticCode>(
      SUBAGENT_BINDING_SPEC, data, "binding", GUARD_SYNTAX,
    ) as AdmittedSubagentBinding;
  });
  if (!b.ok) return Object.freeze({ ok: false, diagnostics: b.diagnostics });
  const p = enterGuard("parent", () => {
    const { data } = readRecord(rawParent, "parent", [], reading("parent"));
    return admitData<H2aParentActorInput, H2aGuardDiagnosticCode>(
      PARENT_ACTOR_SPEC, data, "parent", GUARD_SYNTAX,
    ) as AdmittedParentActor;
  });
  if (!p.ok) return Object.freeze({ ok: false, diagnostics: p.diagnostics });
  return computeSubagentInheritance(b.value, p.value);
}

type AdmittedActorCap = Admitted<"actor-cap", H2aActorCapabilityInput>;
type AdmittedReqCaps = Admitted<"req-caps", readonly string[]>;

const ACTOR_CAP_SPEC = recSpec<H2aGuardDiagnosticCode>({
  instanceKey: req(NON_EMPTY),
  capabilities: req(STRING_LIST),
  declaredCapabilities: opt(STRING_LIST),
  mandateRights: opt(STRING_LIST),
});
const REQ_CAPS_SPEC = recSpec<H2aGuardDiagnosticCode>({ items: req(STRING_LIST) });
const rebaseReqCapsPath = (path: string): string =>
  path.replace(/^requiredCapabilities\.items(?=$|\.|\[)/, "requiredCapabilities");

function admitRequiredCapabilities(raw: unknown): Entered<AdmittedReqCaps, H2aGuardDiagnostic> {
  if (raw === undefined) return { ok: true, value: Object.freeze([] as string[]) as AdmittedReqCaps };
  return enterWith(
    "requiredCapabilities",
    () => {
      const { data } = readRecord({ items: raw }, "requiredCapabilities", [], reading("requiredCapabilities"));
      const settled = admitData<{ readonly items: readonly string[] }, H2aGuardDiagnosticCode>(
        REQ_CAPS_SPEC, data, "requiredCapabilities", GUARD_SYNTAX,
      );
      return settled.items as AdmittedReqCaps;
    },
    GUARD_SYNTAX,
    (site) => guardDiag({ ...site, path: rebaseReqCapsPath(site.path) }),
  );
}

function computeActorCapabilities(
  actor: AdmittedActorCap,
  required: AdmittedReqCaps,
): EvaluateActorCapabilitiesResult {
  const authoritative = uniqueSorted(actor.capabilities);
  const declared = uniqueSorted(actor.declaredCapabilities ?? []);
  const mandateRights = uniqueSorted(actor.mandateRights ?? []);
  const authSet = new Set(authoritative);
  const declSet = new Set(declared);
  const missing = uniqueSorted(required.filter((cap) => !authSet.has(cap)));
  const blockedDeclaredOnly = uniqueSorted(missing.filter((cap) => declSet.has(cap)));
  return Object.freeze({
    ok: true,
    instanceKey: actor.instanceKey,
    authoritativeCapabilities: authoritative,
    declaredCapabilities: declared,
    mandateRights,
    authorizationInputForDeclared: false,
    authorized: missing.length === 0,
    missingCapabilities: missing,
    blockedDeclaredOnlyCapabilities: blockedDeclaredOnly,
  });
}

/** Enforces the `declaredCapabilities` non-authority firewall (`S4 §1.2.1`, `§2.2`, `§5.1`). */
export function evaluateActorCapabilities(
  rawActor: unknown,
  rawRequiredCapabilities?: unknown,
): EvaluateActorCapabilitiesResult {
  const actor = enterGuard("actor", () => {
    const { data } = readRecord(rawActor, "actor", [], reading("actor"));
    return admitData<H2aActorCapabilityInput, H2aGuardDiagnosticCode>(
      ACTOR_CAP_SPEC, data, "actor", GUARD_SYNTAX,
    ) as AdmittedActorCap;
  });
  if (!actor.ok) return Object.freeze({ ok: false, diagnostics: actor.diagnostics });
  const reqCaps = admitRequiredCapabilities(rawRequiredCapabilities);
  if (!reqCaps.ok) return Object.freeze({ ok: false, diagnostics: reqCaps.diagnostics });
  return computeActorCapabilities(actor.value, reqCaps.value);
}

type CapturedArchiReader = Admitted<
  "archi-reader",
  Readonly<Record<"resolveTemplateVersion", (...args: unknown[]) => unknown>>
>;

function ownData(obj: unknown, key: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return { ok: false };
  try {
    const desc = Reflect.getOwnPropertyDescriptor(obj, key);
    if (desc === undefined || !("value" in desc) || desc.enumerable !== true) return { ok: false };
    return { ok: true, value: desc.value };
  } catch {
    return { ok: false };
  }
}

const metaDiag = (
  code: MetamodelDiagnosticCode,
  path: string,
  lineage: LineageId | null,
  subject: string,
  message: string,
): MetamodelDiagnostic => createMetamodelDiagnostic({ code, severity: "error", path, lineage, subject, message });

const archiMismatch = (path: string, message: string): VerifyArchiV1Result =>
  Object.freeze({
    ok: false,
    status: "refused-integrity-mismatch",
    diagnostics: Object.freeze([metaDiag("MM_DIGEST_MISMATCH", path, "archi", "archi", message)]),
  });

async function checkArchiWithReader(reader: CapturedArchiReader): Promise<VerifyArchiV1Result> {
  let resolved: unknown;
  try {
    resolved = await reader.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
  } catch {
    return archiMismatch("registry.resolveTemplateVersion", "registry.resolveTemplateVersion must resolve archi@1");
  }
  try {
    return verifyArchiResolved(resolved);
  } catch {
    return archiMismatch("archi", "archi@1 bootstrap record must be readable");
  }
}

function verifyArchiResolved(resolved: unknown): VerifyArchiV1Result {
  const okField = ownData(resolved, "ok");
  const statusField = ownData(resolved, "status");
  const recField = ownData(resolved, "record");
  if (!okField.ok || okField.value !== true || !statusField.ok || statusField.value !== "found" || !recField.ok) {
    return archiMismatch("archi", "archi@1 bootstrap record must be present and valid");
  }
  const rec = recField.value;
  const expected = ARCHI_V1_BOOTSTRAP_RECORD;
  const expectedPinDigest = fromInternalDigest(ARCHI_V1_PIN.contentDigest);
  const bytesField = ownData(rec, "pinnedRawBytes");
  if (
    !bytesField.ok ||
    !(bytesField.value instanceof Uint8Array) ||
    Buffer.compare(bytesField.value, expected.pinnedRawBytes) !== 0
  ) {
    return archiMismatch("archi.pinnedRawBytes", "archi@1 raw bytes must remain byte-identical");
  }
  const tDigest = ownData(rec, "templateDigestSha256");
  const rDigest = ownData(rec, "rawSha256");
  const pDigest = ownData(rec, "pinsDigest");
  const bDigest = ownData(rec, "bundleDigest");
  if (
    !tDigest.ok || tDigest.value !== expected.templateDigestSha256 || tDigest.value !== expectedPinDigest ||
    !rDigest.ok || rDigest.value !== expected.rawSha256 ||
    !pDigest.ok || pDigest.value !== expected.pinsDigest ||
    !bDigest.ok || bDigest.value !== expected.bundleDigest
  ) {
    return archiMismatch("archi.digests", "archi@1 digests must remain identical to ARCHI_V1_PIN");
  }
  const typesField = ownData(rec, "nodeTypeIds");
  const types = typesField.ok && Array.isArray(typesField.value) ? typesField.value : null;
  if (
    types === null ||
    types.length !== expected.nodeTypeIds.length ||
    types.some((t, idx) => t !== expected.nodeTypeIds[idx])
  ) {
    return archiMismatch("archi.nodeTypeIds", "archi@1 must keep its exact 11 entity kinds unchanged");
  }
  return Object.freeze({
    ok: true,
    status: "byte-identical",
    templateDigestSha256: expected.templateDigestSha256,
    rawSha256: expected.rawSha256,
    byteLength: expected.pinnedRawBytes.byteLength,
  });
}

/** Verifies `archi@1` (`ARCHI_V1_PIN`) remains byte-identical inside the lineage registry (`S4 §1.4`, `§5.1`). */
export async function verifyArchiV1Unchanged(rawRegistry: unknown): Promise<VerifyArchiV1Result> {
  const captured = enterWith<CapturedArchiReader, MetamodelDiagnosticCode, MetamodelDiagnostic>(
    "registry",
    () => capturePort(rawRegistry, ["resolveTemplateVersion"], "registry", "MM_DIGEST_MISMATCH") as CapturedArchiReader,
    "MM_DIGEST_MISMATCH",
    (site) => metaDiag(site.code, site.path, "archi", "archi", `${site.path} must ${site.expected}`),
  );
  if (!captured.ok) {
    return Object.freeze({ ok: false, status: "refused-integrity-mismatch", diagnostics: captured.diagnostics });
  }
  return checkArchiWithReader(captured.value);
}

const MAX_TEMPLATE_BYTES = 2 ** 23;
const MM_SYNTAX: MetamodelDiagnosticCode = "MM_SYNTAX_NON_PLAIN_OBJECT";
const MM_IDENTITY: MetamodelDiagnosticCode = "MM_IDENTITY_MISSING_REQUIRED";
const MM_MANDATE: MetamodelDiagnosticCode = "MM_AUTH_MANDATE_MISSING_OR_INVALID";
const MM_SOLE: MetamodelDiagnosticCode = "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION";
const MM_DIGEST: MetamodelDiagnosticCode = "MM_DIGEST_MISMATCH";

const PROVENANCE_SPEC = recSpec<MetamodelDiagnosticCode>({
  sourceRepo: req(NON_EMPTY),
  sourcePath: req(NON_EMPTY),
  sourceRevision: req(NON_EMPTY),
});
const TEMPLATE_ENV_SPEC = recSpec<MetamodelDiagnosticCode>({
  lineage: req(LINEAGE_SPEC, MM_IDENTITY),
  templateId: req(TEMPLATE_ID_SPEC, MM_IDENTITY),
  templateVersion: req(SEMVER_SPEC, "MM_VERSION_NOT_EXACT_SEMVER"),
  templateDigestSha256: req(SHA256_SPEC, MM_DIGEST),
});
const COMP_PIN_SPEC = recSpec<MetamodelDiagnosticCode>({
  importAlias: opt(NON_EMPTY, "MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE"),
  lineage: req(LINEAGE_SPEC, "MM_COMPOSE_TARGET_NOT_REGISTERED"),
  templateId: req(TEMPLATE_ID_SPEC, "MM_COMPOSE_TARGET_NOT_REGISTERED"),
  templateVersion: req(SEMVER_SPEC, "MM_COMPOSE_FLOATING_VERSION"),
  templateDigestSha256: req(SHA256_SPEC, "MM_COMPOSE_INVALID_DIGEST"),
});
const SEED_NODE_SPEC = recSpec<MetamodelDiagnosticCode>({
  entityId: req(NON_EMPTY, "MM_NODE_INVALID_IDENTIFIER"),
  entityTypeId: req(NON_EMPTY, "MM_NODE_INVALID_IDENTIFIER"),
  payload: req(JSON_RECORD_SPEC, "MM_ATTR_INVALID_DECLARATION"),
});
const SEED_EDGE_SPEC = recSpec<MetamodelDiagnosticCode>({
  edgeId: req(NON_EMPTY, "MM_NODE_INVALID_IDENTIFIER"),
  relationTypeId: req(NON_EMPTY, "MM_REL_UNKNOWN_ENDPOINT_TYPE"),
  sourceEntityId: req(NON_EMPTY, "MM_REL_UNKNOWN_ENDPOINT_TYPE"),
  targetEntityId: req(NON_EMPTY, "MM_REL_UNKNOWN_ENDPOINT_TYPE"),
  attributes: opt(JSON_RECORD_SPEC, "MM_ATTR_INVALID_DECLARATION"),
});
const UPSERT_INPUT_SPEC = recSpec<MetamodelDiagnosticCode>({
  writerMandateId: req(NON_EMPTY, MM_MANDATE),
  writerMandate: req(JSON_RECORD_SPEC, MM_MANDATE),
  callerProvider: req(NON_EMPTY, MM_MANDATE),
  metamodelVersion: req(oneOf(H2A_METAMODEL_VERSION), "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION"),
  templateEnvelope: req(TEMPLATE_ENV_SPEC),
  composedLineagePins: req(listOf(COMP_PIN_SPEC)),
  provenance: req(PROVENANCE_SPEC),
  originTxId: req(NON_EMPTY),
  envelopeDigest: opt(SHA256_SPEC, MM_MANDATE),
  seedGraphNodes: opt(listOf(SEED_NODE_SPEC, { distinct: "entityId" })),
  seedGraphEdges: opt(listOf(SEED_EDGE_SPEC, { distinct: "edgeId" })),
});

type AdmittedUpsertInput = Admitted<"upsert-input", UpsertH2aOntologyGraphInput>;
type CapturedRegistry = Readonly<
  Record<"registerTemplateVersion" | "resolveTemplateVersion" | "listTemplates", (...args: unknown[]) => unknown>
>;
type AdmittedUpsertOptions = Admitted<
  "upsert-options",
  {
    readonly registry: CapturedRegistry;
    readonly trustRoot: { readonly resolvePublicKey: (keyId: string) => unknown };
    readonly clock: { readonly now: () => unknown };
    readonly privacy: MetamodelPrivacyContext | undefined;
  }
>;

const enterMeta = <V>(root: string, read: () => V, subject = root): Entered<V, MetamodelDiagnostic> =>
  enterWith(
    root,
    read,
    MM_SYNTAX,
    (s) => metaDiag(s.code, s.path, H2A_LINEAGE_ID, subject, `${s.path} must ${s.expected}`),
  );

function admitUpsertInput(raw: unknown): Entered<AdmittedUpsertInput, MetamodelDiagnostic> {
  return enterMeta("input", () => {
    const { data, apart } = readRecord(raw, "input", ["rawTemplateUtf8"], reading("input"));
    const settled = admitData<Omit<UpsertH2aOntologyGraphInput, "rawTemplateUtf8">, MetamodelDiagnosticCode>(
      UPSERT_INPUT_SPEC, data, "input", MM_SYNTAX,
    );
    const rawText = apart.get("rawTemplateUtf8");
    if (
      typeof rawText !== "string" || rawText.trim().length === 0 ||
      rawText.length > MAX_TEMPLATE_BYTES || Buffer.byteLength(rawText, "utf8") > MAX_TEMPLATE_BYTES ||
      !isWellFormedText(rawText)
    ) {
      refuse<MetamodelDiagnosticCode>("MM_SYNTAX_PARSE_ERROR", "input.rawTemplateUtf8", "be non-empty UTF-8 text");
    }
    return Object.freeze({ ...settled, rawTemplateUtf8: rawText }) as AdmittedUpsertInput;
  });
}

const DENY_LIST_SPEC = recSpec<MetamodelDiagnosticCode>({
  version: req(NON_EMPTY),
  digestSha256: req(SHA256_SPEC),
  saltedTermHashes: req(listOf(SHA256_SPEC)),
  deterministicPatterns: req(listOf(NON_EMPTY)),
  piiCategoryRules: req(listOf(oneOf(...PII_CATEGORY_RULES_V1), { distinct: true })),
});
const PRIVACY_SPEC = recSpec<MetamodelDiagnosticCode>({
  termSalt: opt(NON_EMPTY),
  denyList: opt(DENY_LIST_SPEC),
});

function admitUpsertOptions(raw: unknown): Entered<AdmittedUpsertOptions, MetamodelDiagnostic> {
  return enterMeta("options", () => {
    const portKeys = ["registry", "trustRoot", "clock", "privacy"] as const;
    const { data, apart } = readRecord(raw, "options", portKeys, reading("options"));
    admitData(recSpec<MetamodelDiagnosticCode>({}), data, "options", MM_SYNTAX);
    const regMethods = ["registerTemplateVersion", "resolveTemplateVersion", "listTemplates"] as const;
    const registry = capturePort(apart.get("registry"), regMethods, "options.registry", MM_SYNTAX);
    const trust = capturePort(apart.get("trustRoot"), ["resolvePublicKey"], "options.trustRoot", MM_MANDATE);
    const clk = capturePort(apart.get("clock"), ["now"], "options.clock", MM_SYNTAX);
    const rawPriv = apart.get("privacy");
    let privacy: MetamodelPrivacyContext | undefined;
    if (rawPriv !== undefined) {
      const p = readRecord(rawPriv, "options.privacy", ["customMatcher"], reading("options.privacy"));
      const settledPriv = admitData<
        { readonly termSalt?: string; readonly denyList?: ConfidentialityDenyListV1 },
        MetamodelDiagnosticCode
      >(PRIVACY_SPEC, p.data, "options.privacy", MM_SYNTAX);
      const customMatcher = p.apart.get("customMatcher");
      if (customMatcher !== undefined && typeof customMatcher !== "function") {
        refuse<MetamodelDiagnosticCode>(MM_SYNTAX, "options.privacy.customMatcher", "be a function");
      }
      let validatedDenyList: ConfidentialityDenyListV1 | undefined;
      if (settledPriv.denyList !== undefined) {
        const checked = validateConfidentialityDenyListV1(settledPriv.denyList);
        if (!checked.ok) {
          refuse<MetamodelDiagnosticCode>(
            "MM_PRIVACY_DENYLIST_VIOLATION",
            "options.privacy.denyList",
            `be a valid ConfidentialityDenyListV1 (${checked.error.message})`,
          );
        }
        if (checked.value.saltedTermHashes.length > 0 && settledPriv.termSalt === undefined) {
          refuse<MetamodelDiagnosticCode>(
            "MM_PRIVACY_DENYLIST_VIOLATION",
            "options.privacy.termSalt",
            "be stated when denyList declares saltedTermHashes",
          );
        }
        validatedDenyList = checked.value;
      }
      privacy = Object.freeze({
        ...(settledPriv.termSalt === undefined ? {} : { termSalt: settledPriv.termSalt }),
        ...(validatedDenyList === undefined ? {} : { denyList: validatedDenyList }),
        ...(customMatcher === undefined
          ? {}
          : { customMatcher: customMatcher as MetamodelPrivacyContext["customMatcher"] }),
      });
    }
    return Object.freeze({
      registry,
      trustRoot: { resolvePublicKey: (keyId: string) => trust.resolvePublicKey(keyId) },
      clock: { now: () => clk.now() },
      privacy,
    }) as AdmittedUpsertOptions;
  });
}

type VerifiedMandateAuth = Admitted<"verified-auth", { readonly signerIds: readonly string[] }>;

function verifySoleAuthorAndMandate(
  input: AdmittedUpsertInput,
  opts: AdmittedUpsertOptions,
): Entered<VerifiedMandateAuth, MetamodelDiagnostic> {
  const pre = enterMeta("input", () => {
    if (input.callerProvider !== H2A_SOLE_AUTHOR_PROVIDER) {
      refuse<MetamodelDiagnosticCode>(MM_SOLE, "input.callerProvider", `be ${H2A_SOLE_AUTHOR_PROVIDER}`);
    }
    if (input.templateEnvelope.lineage !== H2A_LINEAGE_ID) {
      refuse<MetamodelDiagnosticCode>(MM_SOLE, "input.templateEnvelope.lineage", "be h2a");
    }
    const env = input.writerMandate as unknown as PlainRecord;
    const actor = ownData(env, "actor");
    if (actor.ok) {
      const role = ownData(actor.value, "role");
      if (role.ok && typeof role.value === "string" && (H2A_ROLES as readonly string[]).includes(role.value)) {
        if (!canSignArtifactKind(role.value, "MANDATE")) {
          refuse<MetamodelDiagnosticCode>(MM_SOLE, "input.writerMandate.actor.role", "be PRINCIPAL or EXECUTIF");
        }
      }
    }
    const body = ownData(env, "body");
    if (body.ok) {
      const id = ownData(body.value, "id");
      if (id.ok && typeof id.value === "string" && id.value !== input.writerMandateId) {
        refuse<MetamodelDiagnosticCode>(MM_MANDATE, "input.writerMandateId", "equal writerMandate.body.id");
      }
      const rights = ownData(body.value, "rights");
      const strRights = rights.ok && Array.isArray(rights.value) &&
        rights.value.every((r) => typeof r === "string" && r.trim().length > 0);
      if (strRights && !rights.value.includes(H2A_REGISTRATION_RIGHT)) {
        refuse<MetamodelDiagnosticCode>(MM_SOLE, "input.writerMandate.body.rights", `grant ${H2A_REGISTRATION_RIGHT}`);
      }
    }
    return true as const;
  }, input.templateEnvelope.templateId);
  if (!pre.ok) return pre;

  const checked = verifySignedH2AMandate(
    {
      wireEnvelope: input.writerMandate,
      ...(input.envelopeDigest === undefined ? {} : { envelopeDigest: input.envelopeDigest }),
      lineage: H2A_LINEAGE_ID,
      callerProvider: input.callerProvider,
    },
    { trustRoot: opts.trustRoot, clock: opts.clock },
  );
  if (!checked.ok) {
    const mapped = checked.diagnostics.map((d) =>
      metaDiag(
        d.code,
        d.path
          .replace(/^request\.wireEnvelope/, "input.writerMandate")
          .replace(/^request\./, "input.")
          .replace(/^context\./, "options."),
        H2A_LINEAGE_ID,
        input.templateEnvelope.templateId,
        d.message,
      ),
    );
    return { ok: false, diagnostics: Object.freeze(mapped) };
  }
  return { ok: true, value: Object.freeze({ signerIds: checked.signerIds }) as VerifiedMandateAuth };
}

type AdmittedTemplateDoc = Admitted<
  "template-doc",
  {
    readonly doc: Readonly<Record<string, JsonValue>>;
    readonly trackAliases: ReadonlySet<string>;
    readonly trackRelations: ReadonlySet<string>;
  }
>;

const FORBIDDEN_OVERRIDE_KEYS = new Set(["extends", "inherits", "override_node_types", "external_overrides"]);

function validateRelationComposition(
  doc: Readonly<Record<string, JsonValue>>,
  subject: string,
  trackAliases: ReadonlySet<string>,
  archiAliases: ReadonlySet<string>,
  trackRelations: Set<string>,
): void {
  const parseExtRef = (ep: unknown): readonly [string, string] | null => {
    if (typeof ep !== "string") return null;
    const colon = ep.indexOf(":");
    return colon > 0 ? [ep.slice(0, colon), ep.slice(colon + 1)] : null;
  };
  const isTrackRef = (ep: unknown): boolean => {
    const parsed = parseExtRef(ep);
    return parsed !== null && trackAliases.has(parsed[0]);
  };
  const archiTarget = (ep: unknown): string | null => {
    const parsed = parseExtRef(ep);
    return parsed !== null && archiAliases.has(parsed[0]) ? parsed[1] : null;
  };
  const rels = doc.relation_types;
  if (rels && typeof rels === "object" && !Array.isArray(rels)) {
    for (const [relId, rawRel] of Object.entries(rels)) {
      if (!rawRel || typeof rawRel !== "object" || Array.isArray(rawRel)) continue;
      const r = rawRel as Record<string, unknown>;
      const srcs = Array.isArray(r.source_types) ? r.source_types : [];
      const tgts = Array.isArray(r.target_types) ? r.target_types : [];
      if (srcs.some((ep) => archiTarget(ep) !== null)) {
        refuse<MetamodelDiagnosticCode>(
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          `relation_types.${relId}`,
          "not attach outgoing relations from archi@1",
        );
      }
      if (
        tgts.some((ep) => {
          const targetKind = archiTarget(ep);
          return targetKind !== null && !(H2A_ARCHI_ALLOWED_TARGETS as readonly string[]).includes(targetKind);
        })
      ) {
        refuse<MetamodelDiagnosticCode>(
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          `relation_types.${relId}`,
          "reference archi@1 only via actor, artifact, runtime, or repo",
        );
      }
      if (srcs.some(isTrackRef) || tgts.some(isTrackRef)) {
        trackRelations.add(relId);
        const allowed = (H2A_TRACK_ALLOWED_RELATIONS as readonly string[]).includes(relId);
        const needSrc = relId === "projectsTrackDecisionOrReport" ? "H2aHarnessSkillGraph" : "H2aDevScopeBoundary";
        if (
          !allowed ||
          srcs.length === 0 ||
          !srcs.every((s) => s === needSrc) ||
          tgts.length === 0 ||
          !tgts.every(isTrackRef)
        ) {
          refuse<MetamodelDiagnosticCode>(
            "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
            `relation_types.${relId}`,
            "bind read-only Track targets only on allowed harness/scope relations",
          );
        }
      }
    }
  }
}

function admitTemplateBinding(input: AdmittedUpsertInput): Entered<AdmittedTemplateDoc, MetamodelDiagnostic> {
  const subject = input.templateEnvelope.templateId;
  const sink: ValidationSink = { diagnostics: [], lineage: H2A_LINEAGE_ID, subject };
  const projected = projectDocument(input.rawTemplateUtf8, sink);
  if (projected === null) return { ok: false, diagnostics: Object.freeze([...sink.diagnostics]) };
  const identity = validateIdentity(projected, sink);
  if (identity.lineage !== H2A_LINEAGE_ID) {
    const code: MetamodelDiagnosticCode = identity.lineage === null ? MM_IDENTITY : MM_SOLE;
    return {
      ok: false,
      diagnostics: Object.freeze([metaDiag(code, "lineage", identity.lineage, subject, "lineage must be h2a")]),
    };
  }
  return enterMeta("template", () => {
    if (!(H2A_CANONICAL_TEMPLATE_IDS as readonly string[]).includes(subject)) {
      refuse<MetamodelDiagnosticCode>(
        MM_IDENTITY,
        "input.templateEnvelope.templateId",
        `be one of: ${H2A_CANONICAL_TEMPLATE_IDS.join(", ")}`,
      );
    }
    const doc = projected as Readonly<Record<string, JsonValue>>;
    if (doc.metamodel_version !== input.metamodelVersion) {
      refuse<MetamodelDiagnosticCode>("MM_IDENTITY_UNKNOWN_METAMODEL_VERSION", "metamodel_version", "match input");
    }
    if (identity.id !== subject) {
      refuse<MetamodelDiagnosticCode>(MM_IDENTITY, "id", "match input.templateEnvelope.templateId");
    }
    if (identity.version !== input.templateEnvelope.templateVersion) {
      refuse<MetamodelDiagnosticCode>(
        "MM_VERSION_NOT_EXACT_SEMVER",
        "version",
        "match input.templateEnvelope.templateVersion",
      );
    }
    if (semanticProfileDigest(doc) !== input.templateEnvelope.templateDigestSha256) {
      refuse<MetamodelDiagnosticCode>(MM_DIGEST, "input.templateEnvelope.templateDigestSha256", "match digest");
    }
    const rawPins = doc.composed_lineage_pins;
    if (rawPins !== undefined && !Array.isArray(rawPins)) {
      refuse<MetamodelDiagnosticCode>("MM_COMPOSE_FLOATING_VERSION", "composed_lineage_pins", "be an array");
    }
    const docPins = Array.isArray(rawPins) ? rawPins : [];
    if (input.composedLineagePins.length !== docPins.length) {
      refuse<MetamodelDiagnosticCode>("MM_COMPOSE_DIGEST_MISMATCH", "input.composedLineagePins", "match template");
    }
    const used = new Set<number>();
    const trackAliases = new Set<string>();
    const archiAliases = new Set<string>();
    let hasTrackPin = false;
    for (const rawPin of docPins) {
      const dp = rawPin as Record<string, unknown> | null;
      if (!dp || typeof dp !== "object") continue;
      if (dp.lineage === "track") {
        hasTrackPin = true;
        if (typeof dp.importAlias === "string") trackAliases.add(dp.importAlias);
      } else if (dp.lineage === "archi" && typeof dp.importAlias === "string") {
        archiAliases.add(dp.importAlias);
      }
    }
    input.composedLineagePins.forEach((pin, idx) => {
      const match = docPins.findIndex((raw, j) => {
        if (used.has(j) || typeof raw !== "object" || raw === null) return false;
        const dp = raw as Record<string, unknown>;
        return dp.lineage === pin.lineage && dp.templateId === pin.templateId &&
          dp.templateVersion === pin.templateVersion && dp.templateDigestSha256 === pin.templateDigestSha256 &&
          (pin.importAlias === undefined || dp.importAlias === pin.importAlias);
      });
      if (match < 0) {
        refuse<MetamodelDiagnosticCode>("MM_COMPOSE_DIGEST_MISMATCH", `input.composedLineagePins[${idx}]`, "match pin");
      }
      used.add(match);
    });
    if (subject === H2A_ROLES_TEMPLATE_ID) {
      if (hasTrackPin) {
        refuse<MetamodelDiagnosticCode>("MM_DOMAIN_POLICY_INVALID", "composed_lineage_pins", "omit track pins");
      }
      if (doc.file_projections !== undefined) {
        refuse<MetamodelDiagnosticCode>("MM_FILE_SHAPE_LINEAGE_FORBIDDEN", "file_projections", "be omitted");
      }
    }
    for (const key of Object.keys(doc)) {
      if (FORBIDDEN_OVERRIDE_KEYS.has(key)) {
        refuse<MetamodelDiagnosticCode>("MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", key, "not override external types");
      }
    }
    const nodes = doc.node_types;
    if (nodes && typeof nodes === "object" && !Array.isArray(nodes)) {
      for (const [ntId, rawNt] of Object.entries(nodes)) {
        if (ntId.includes(":")) {
          refuse<MetamodelDiagnosticCode>("MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", `node_types.${ntId}`, "be local");
        }
        if (rawNt && typeof rawNt === "object" && !Array.isArray(rawNt)) {
          for (const k of Object.keys(rawNt)) {
            if (FORBIDDEN_OVERRIDE_KEYS.has(k)) {
              refuse<MetamodelDiagnosticCode>(
                "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
                `node_types.${ntId}.${k}`,
                "not override external types",
              );
            }
          }
        }
      }
    }
    const trackRelations = new Set<string>();
    validateRelationComposition(doc, subject, trackAliases, archiAliases, trackRelations);
    const out: Omit<AdmittedTemplateDoc, typeof H2A_ADMITTED> = Object.freeze({ doc, trackAliases, trackRelations });
    return out as AdmittedTemplateDoc;
  }, subject);
}

const isStrList = (v: unknown): v is readonly string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim().length > 0);

function validateSkillSeedNode(
  node: H2aSeedGraphNode,
  pPath: string,
  externalTrackSkillIds: Set<string>,
  noTrackPinSkillIds: Set<string>,
): void {
  const pl = node.payload;
  const ns = pl.skillNamespaceId;
  const owner = pl.packageOwner;
  const reqPin = pl.requiresTrackPin;
  if (typeof ns !== "string" || ns.trim().length === 0) {
    refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.skillNamespaceId`, "be non-empty string");
  }
  if (typeof owner !== "string" || !(H2A_SKILL_PACKAGE_OWNERS as readonly string[]).includes(owner)) {
    refuse<MetamodelDiagnosticCode>(
      "MM_ATTR_INVALID_DECLARATION",
      `${pPath}.packageOwner`,
      "be @sentropic/h2a or @sentropic/track",
    );
  }
  if (typeof reqPin !== "boolean") {
    refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.requiresTrackPin`, "be a boolean");
  }
  if (owner === "@sentropic/track") {
    if (!(H2A_EXTERNAL_TRACK_SKILL_ANCHORS as readonly string[]).includes(ns)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.skillNamespaceId`, "be a Track anchor");
    }
    if (reqPin !== true) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.requiresTrackPin`, "be true");
    }
    if (!Object.hasOwn(pl, "skillArtifactDigest") || pl.skillArtifactDigest !== null) {
      const code: MetamodelDiagnosticCode =
        typeof pl.skillArtifactDigest === "string"
          ? "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION"
          : "MM_ATTR_INVALID_DECLARATION";
      refuse<MetamodelDiagnosticCode>(code, `${pPath}.skillArtifactDigest`, "be null for @sentropic/track anchors");
    }
    externalTrackSkillIds.add(node.entityId);
    return;
  }
  if ((H2A_EXTERNAL_TRACK_SKILL_ANCHORS as readonly string[]).includes(ns)) {
    refuse<MetamodelDiagnosticCode>(
      "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
      `${pPath}.skillNamespaceId`,
      "not claim @sentropic/track skill under @sentropic/h2a",
    );
  }
  if (!(H2A_OWNED_SKILLS as readonly string[]).includes(ns)) {
    refuse<MetamodelDiagnosticCode>(
      "MM_ATTR_INVALID_DECLARATION",
      `${pPath}.skillNamespaceId`,
      "be one of the 13 @sentropic/h2a skills",
    );
  }
  if (!isSha256Digest(pl.skillArtifactDigest)) {
    refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.skillArtifactDigest`, "be a Sha256Digest");
  }
  if ((H2A_GENERIC_HARNESS_SKILLS as readonly string[]).includes(ns) && reqPin !== false) {
    refuse<MetamodelDiagnosticCode>(
      "MM_DOMAIN_POLICY_INVALID",
      `${pPath}.requiresTrackPin`,
      "be false on generic skill",
    );
  }
  if ((H2A_TRACK_COUPLED_H2A_SKILLS as readonly string[]).includes(ns) && reqPin !== true) {
    refuse<MetamodelDiagnosticCode>(
      "MM_DOMAIN_POLICY_INVALID",
      `${pPath}.requiresTrackPin`,
      "be true on track-report",
    );
  }
  if (reqPin === false) noTrackPinSkillIds.add(node.entityId);
}

function validateSubagentSeedNodes(
  pending: ReadonlyArray<{ readonly idx: number; readonly node: H2aSeedGraphNode }>,
  authCapsByInstance: Map<string, ReadonlySet<string>>,
  instanceKeyById: Map<string, string>,
  subagentParentById: Map<string, string>,
): void {
  const tildeCount = (v: unknown): number =>
    typeof v === "string" ? v.split(SUBAGENT_ADDRESS_SEPARATOR).length - 1 : 0;
  const ordered = [...pending].sort((a, b) => tildeCount(a.node.payload.id) - tildeCount(b.node.payload.id));
  for (const { idx, node } of ordered) {
    const pPath = `input.seedGraphNodes[${idx}].payload`;
    const pl = node.payload;
    const parsed = parseSubagentAddress(pl.id);
    if (!parsed.ok) {
      refuse<MetamodelDiagnosticCode>("MM_NODE_INVALID_IDENTIFIER", `${pPath}.id`, "be a valid <parent>~<leaf> id");
    }
    if (pl.parentInstance !== parsed.parentInstance) {
      refuse<MetamodelDiagnosticCode>("MM_NODE_INVALID_IDENTIFIER", `${pPath}.parentInstance`, "match id prefix");
    }
    if (pl.name !== parsed.name) {
      refuse<MetamodelDiagnosticCode>("MM_NODE_INVALID_IDENTIFIER", `${pPath}.name`, "match id leaf segment");
    }
    if (pl.role !== undefined && pl.role !== SUBAGENT_INHERITED_ROLE) {
      refuse<MetamodelDiagnosticCode>("MM_DOMAIN_POLICY_INVALID", `${pPath}.role`, "be AGENTS");
    }
    const parentCaps = authCapsByInstance.get(parsed.parentInstance);
    if (pl.capabilities !== undefined) {
      if (!isStrList(pl.capabilities)) {
        refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.capabilities`, "be string array");
      }
      if (parentCaps !== undefined) {
        pl.capabilities.forEach((cap, cIdx) => {
          if (!parentCaps.has(cap)) {
            refuse<MetamodelDiagnosticCode>(
              "MM_DOMAIN_POLICY_INVALID",
              `${pPath}.capabilities[${cIdx}]`,
              "be within parent authoritative capabilities",
            );
          }
        });
      }
      authCapsByInstance.set(parsed.id, new Set(pl.capabilities));
    } else if (parentCaps !== undefined) {
      authCapsByInstance.set(parsed.id, parentCaps);
    }
    instanceKeyById.set(node.entityId, parsed.id);
    subagentParentById.set(node.entityId, parsed.parentInstance);
  }
}

type AdmittedSeedGraph = Admitted<
  "seed-graph",
  { readonly nodeCount: number; readonly edgeCount: number; readonly seedDigest: string }
>;

function assertAcyclicEdges(
  edges: readonly H2aSeedGraphEdge[],
  relId: string,
  shape: "dag" | "tree",
  parentRole: "source" | "target",
): void {
  const adj = new Map<string, string[]>();
  const parentCount = new Map<string, number>();
  for (const edge of edges) {
    if (edge.relationTypeId !== relId) continue;
    const from = parentRole === "source" ? edge.sourceEntityId : edge.targetEntityId;
    const to = parentRole === "source" ? edge.targetEntityId : edge.sourceEntityId;
    if (from === to) {
      refuse<MetamodelDiagnosticCode>("MM_REL_INVALID_HIERARCHY", "input.seedGraphEdges", `be acyclic on ${relId}`);
    }
    const list = adj.get(from) ?? [];
    list.push(to);
    adj.set(from, list);
    if (shape === "tree") {
      const next = (parentCount.get(to) ?? 0) + 1;
      if (next > 1) {
        refuse<MetamodelDiagnosticCode>("MM_REL_INVALID_HIERARCHY", "input.seedGraphEdges", `be a tree on ${relId}`);
      }
      parentCount.set(to, next);
    }
  }
  const color = new Map<string, number>();
  for (const start of adj.keys()) {
    if ((color.get(start) ?? 0) !== 0) continue;
    const stack: Array<{ readonly id: string; idx: number }> = [{ id: start, idx: 0 }];
    color.set(start, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const nexts = adj.get(top.id) ?? [];
      if (top.idx >= nexts.length) {
        color.set(top.id, 2);
        stack.pop();
        continue;
      }
      const nb = nexts[top.idx++]!;
      const c = color.get(nb) ?? 0;
      if (c === 1) {
        refuse<MetamodelDiagnosticCode>("MM_REL_INVALID_HIERARCHY", "input.seedGraphEdges", `be acyclic on ${relId}`);
      }
      if (c === 0) {
        color.set(nb, 1);
        stack.push({ id: nb, idx: 0 });
      }
    }
  }
}

const RFC3339_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|([+-])(\d{2}):(\d{2}))$/;

function isValidRfc3339Timestamp(value: string): boolean {
  const m = RFC3339_RE.exec(value);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  if (month < 1 || month > 12 || hour > 23 || min > 59 || sec > 59) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return false;
  if (m[7] !== undefined && (Number(m[8]) > 23 || Number(m[9]) > 59)) return false;
  return !Number.isNaN(Date.parse(value));
}

function hasValidIdPrefix(entityId: string, rawPrefix: unknown): boolean {
  if (typeof rawPrefix !== "string" || rawPrefix.length === 0) return true;
  const expected = `${rawPrefix}:`;
  return entityId.startsWith(expected) && entityId.slice(expected.length).trim().length > 0;
}

const isValidExternalTargetId = (entityId: string, extType: string): boolean =>
  extType.includes(":") &&
  entityId.startsWith(`${extType}:`) &&
  entityId.slice(extType.length + 1).trim().length > 0;

interface AttrValidationCtx {
  readonly nodeById: ReadonlyMap<string, H2aSeedGraphNode>;
  readonly docNodes: Readonly<Record<string, unknown>>;
  readonly instKeySet: ReadonlySet<string>;
  readonly nodeTypeId: string | null;
  readonly allowParentInstanceRef: boolean;
}

function isValidRefTarget(val: string, targets: readonly string[], ctx: AttrValidationCtx): boolean {
  const localNode = ctx.nodeById.get(val);
  if (localNode !== undefined) return targets.includes(localNode.entityTypeId);
  if (targets.some((t) => isValidExternalTargetId(val, t))) return true;
  if (ctx.allowParentInstanceRef && targets.includes("H2aActorInstance") && ctx.instKeySet.has(val)) return true;
  return targets.some((t) => {
    if (t.includes(":")) return false;
    const decl = Object.hasOwn(ctx.docNodes, t) ? ctx.docNodes[t] : undefined;
    return isRecord(decl) && typeof decl.id_prefix === "string" && decl.id_prefix.length > 0 &&
      hasValidIdPrefix(val, decl.id_prefix);
  });
}

function validateAttrValue(
  val: unknown,
  rawDecl: unknown,
  path: string,
  depth: number,
  ctx: AttrValidationCtx,
): void {
  if (depth > 16 || !isRecord(rawDecl) || typeof rawDecl.kind !== "string") {
    refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "match a valid attribute declaration");
  }
  const kind = rawDecl.kind;
  if (kind === "string" || kind === "timestamp" || kind === "digest") {
    if (typeof val !== "string") refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `be a ${kind}`);
    if (kind === "timestamp" && !isValidRfc3339Timestamp(val)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be a valid RFC 3339 timestamp");
    }
    if (kind === "digest" && !isSha256Digest(val) && !isDigest(val)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be a valid digest");
    }
    if (typeof rawDecl.minLength === "number" && val.length < rawDecl.minLength) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `have length >= ${rawDecl.minLength}`);
    }
    if (typeof rawDecl.maxLength === "number" && val.length > rawDecl.maxLength) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `have length <= ${rawDecl.maxLength}`);
    }
    if (typeof rawDecl.pattern === "string") {
      let re: RegExp;
      try {
        re = new RegExp(rawDecl.pattern, "u");
      } catch {
        refuse<MetamodelDiagnosticCode>("MM_REGEX_INVALID_UNICODE", path, "match a valid Unicode RegExp");
      }
      if (!re.test(val)) {
        refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `match pattern ${rawDecl.pattern}`);
      }
    }
    return;
  }
  if (kind === "number" || kind === "integer") {
    if (typeof val !== "number" || !Number.isFinite(val)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `be a finite ${kind}`);
    }
    if (kind === "integer" && !Number.isInteger(val)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be an integer");
    }
    if (typeof rawDecl.min === "number" && val < rawDecl.min) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `be >= ${rawDecl.min}`);
    }
    if (typeof rawDecl.max === "number" && val > rawDecl.max) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `be <= ${rawDecl.max}`);
    }
    return;
  }
  if (kind === "boolean") {
    if (typeof val !== "boolean") refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be a boolean");
    return;
  }
  if (kind === "enum") {
    if (typeof val !== "string" || !Array.isArray(rawDecl.values) || !rawDecl.values.includes(val)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be a declared enum value");
    }
    return;
  }
  if (kind === "ref") {
    if (typeof val !== "string" || val.trim().length === 0) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be a non-empty ref");
    }
    if (Array.isArray(rawDecl.targetTypes) && rawDecl.targetTypes.length > 0) {
      if (!isValidRefTarget(val, rawDecl.targetTypes as readonly string[], ctx)) {
        refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "reference a declared target type");
      }
    }
    return;
  }
  if (kind === "collection") {
    if (!Array.isArray(val)) refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be an array");
    if (typeof rawDecl.minItems === "number" && val.length < rawDecl.minItems) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `have >= ${rawDecl.minItems} items`);
    }
    if (typeof rawDecl.maxItems === "number" && val.length > rawDecl.maxItems) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, `have <= ${rawDecl.maxItems} items`);
    }
    val.forEach((item, i) => validateAttrValue(item, rawDecl.item, `${path}[${i}]`, depth + 1, ctx));
    return;
  }
  if (kind === "record") {
    if (!isRecord(val)) refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "be a plain object");
    validateDeclaredAttributes(val, rawDecl.attributes, path, depth + 1, ctx, null);
    return;
  }
  refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "declare a supported attribute kind");
}

function validateDeclaredAttributes(
  obj: Readonly<Record<string, unknown>>,
  rawAttrs: unknown,
  path: string,
  depth: number,
  ctx: AttrValidationCtx,
  allowNullKey: string | null,
): void {
  if (rawAttrs === undefined) return;
  if (!isRecord(rawAttrs)) {
    refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", path, "have a plain attributes map");
  }
  for (const key of Object.keys(obj)) {
    if (!Object.hasOwn(rawAttrs, key)) {
      refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${path}.${key}`, "be declared in attributes");
    }
  }
  for (const [attrName, attrDecl] of Object.entries(rawAttrs)) {
    const attrPath = `${path}.${attrName}`;
    const present = Object.hasOwn(obj, attrName) && obj[attrName] !== undefined;
    const reqFlag = isRecord(attrDecl) && attrDecl.required === true;
    if (!present) {
      if (reqFlag) refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", attrPath, "be stated");
      continue;
    }
    const val = obj[attrName];
    if (allowNullKey === attrName && val === null && !reqFlag) continue;
    validateAttrValue(val, attrDecl, attrPath, depth, {
      ...ctx,
      allowParentInstanceRef: ctx.nodeTypeId === "H2aSubagentBinding" && attrName === "parentInstance",
    });
  }
}

function validateRelationCardinalities(
  nodes: readonly H2aSeedGraphNode[],
  docRels: Readonly<Record<string, unknown>>,
  outCounts: ReadonlyMap<string, ReadonlyMap<string, number>>,
  inCounts: ReadonlyMap<string, ReadonlyMap<string, number>>,
): void {
  for (const [relId, rawRel] of Object.entries(docRels)) {
    if (!isRecord(rawRel) || !isRecord(rawRel.cardinality)) continue;
    const card = rawRel.cardinality;
    const srcs = Array.isArray(rawRel.source_types) ? (rawRel.source_types as readonly string[]) : [];
    const tgts = Array.isArray(rawRel.target_types) ? (rawRel.target_types as readonly string[]) : [];
    if (isRecord(card.out)) {
      const min = typeof card.out.min === "number" ? card.out.min : 0;
      const max = card.out.max;
      const relOut = outCounts.get(relId);
      for (const node of nodes) {
        if (!srcs.includes(node.entityTypeId)) continue;
        const deg = relOut?.get(node.entityId) ?? 0;
        if (deg < min || (typeof max === "number" && deg > max)) {
          refuse<MetamodelDiagnosticCode>(
            "MM_REL_INVALID_CARDINALITY",
            "input.seedGraphEdges",
            `satisfy ${relId} out cardinality for ${node.entityId}`,
          );
        }
      }
    }
    if (isRecord(card.in)) {
      const min = typeof card.in.min === "number" ? card.in.min : 0;
      const max = card.in.max;
      const relIn = inCounts.get(relId);
      const checked = new Set<string>();
      for (const node of nodes) {
        if (!tgts.includes(node.entityTypeId)) continue;
        checked.add(node.entityId);
        const deg = relIn?.get(node.entityId) ?? 0;
        if (deg < min || (typeof max === "number" && deg > max)) {
          refuse<MetamodelDiagnosticCode>(
            "MM_REL_INVALID_CARDINALITY",
            "input.seedGraphEdges",
            `satisfy ${relId} in cardinality for ${node.entityId}`,
          );
        }
      }
      if (relIn !== undefined) {
        for (const [targetId, deg] of relIn.entries()) {
          if (checked.has(targetId)) continue;
          if (deg < min || (typeof max === "number" && deg > max)) {
            refuse<MetamodelDiagnosticCode>(
              "MM_REL_INVALID_CARDINALITY",
              "input.seedGraphEdges",
              `satisfy ${relId} in cardinality for ${targetId}`,
            );
          }
        }
      }
    }
  }
}

function sanitizeSeedNodesForPrivacy(nodes: readonly H2aSeedGraphNode[]): JsonValue {
  return nodes.map((node) => {
    const rawPl = node.payload as Record<string, JsonValue>;
    let payload: Record<string, JsonValue> = rawPl;
    if (node.entityTypeId === "H2aHarnessSkillGraph" && isSha256Digest(rawPl.skillArtifactDigest)) {
      payload = { ...rawPl, skillArtifactDigest: "" };
    } else if (node.entityTypeId === "H2aHarnessOverlayRuleNode" && isSha256Digest(rawPl.mandateDigest)) {
      payload = { ...rawPl, mandateDigest: "" };
    }
    return { entityId: node.entityId, entityTypeId: node.entityTypeId, payload };
  });
}

interface SeedNodeIndex {
  readonly nodeById: ReadonlyMap<string, H2aSeedGraphNode>;
  readonly extTrack: ReadonlySet<string>;
  readonly noTrackPin: ReadonlySet<string>;
  readonly subParent: ReadonlyMap<string, string>;
  readonly instKey: ReadonlyMap<string, string>;
  readonly roleCode: ReadonlyMap<string, string>;
}

function indexSeedNodes(
  nodes: readonly H2aSeedGraphNode[],
  docNodes: Readonly<Record<string, unknown>>,
): SeedNodeIndex {
  const nodeById = new Map<string, H2aSeedGraphNode>();
  const extTrack = new Set<string>();
  const noTrackPin = new Set<string>();
  const subParent = new Map<string, string>();
  const instKey = new Map<string, string>();
  const roleCode = new Map<string, string>();
  const authCaps = new Map<string, ReadonlySet<string>>();
  const subs: Array<{ readonly idx: number; readonly node: H2aSeedGraphNode }> = [];

  nodes.forEach((node, idx) => {
    const base = `input.seedGraphNodes[${idx}]`;
    const pPath = `${base}.payload`;
    if (node.entityTypeId.includes(":")) {
      refuse<MetamodelDiagnosticCode>("MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION", `${base}.entityTypeId`, "be local");
    }
    if (!Object.hasOwn(docNodes, node.entityTypeId)) {
      refuse<MetamodelDiagnosticCode>("MM_REL_UNKNOWN_ENDPOINT_TYPE", `${base}.entityTypeId`, "exist in node_types");
    }
    const nodeDecl = docNodes[node.entityTypeId];
    if (isRecord(nodeDecl) && !hasValidIdPrefix(node.entityId, nodeDecl.id_prefix)) {
      refuse<MetamodelDiagnosticCode>(
        "MM_NODE_INVALID_IDENTIFIER",
        `${base}.entityId`,
        `start with ${String(nodeDecl.id_prefix)}:`,
      );
    }
    nodeById.set(node.entityId, node);
    const pl = node.payload;
    if (node.entityTypeId === "H2aHarnessSkillGraph") {
      validateSkillSeedNode(node, pPath, extTrack, noTrackPin);
    } else if (node.entityTypeId === "H2aStandardRole") {
      if (typeof pl.roleCode === "string") roleCode.set(node.entityId, pl.roleCode);
    } else if (node.entityTypeId === "H2aActorInstance") {
      if (typeof pl.instanceKey !== "string" || pl.instanceKey.trim().length === 0) {
        refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.instanceKey`, "be non-empty string");
      }
      if (!isStrList(pl.capabilities)) {
        refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.capabilities`, "be string array");
      }
      if (pl.declaredCapabilities !== undefined && !isStrList(pl.declaredCapabilities)) {
        refuse<MetamodelDiagnosticCode>("MM_ATTR_INVALID_DECLARATION", `${pPath}.declaredCapabilities`, "be strings");
      }
      if (Object.hasOwn(pl, "authorizationInput") && pl.authorizationInput !== false) {
        refuse<MetamodelDiagnosticCode>("MM_DOMAIN_POLICY_INVALID", `${pPath}.authorizationInput`, "be false");
      }
      instKey.set(node.entityId, pl.instanceKey);
      authCaps.set(pl.instanceKey, new Set(pl.capabilities));
    } else if (node.entityTypeId === "H2aSubagentBinding") {
      subs.push({ idx, node });
    }
  });
  validateSubagentSeedNodes(subs, authCaps, instKey, subParent);

  const instKeySet = new Set(instKey.values());
  nodes.forEach((node, idx) => {
    const nodeDecl = docNodes[node.entityTypeId];
    if (!isRecord(nodeDecl) || nodeDecl.attributes === undefined) return;
    const allowNullKey =
      node.entityTypeId === "H2aHarnessSkillGraph" && node.payload.packageOwner === "@sentropic/track"
        ? "skillArtifactDigest"
        : null;
    validateDeclaredAttributes(
      node.payload,
      nodeDecl.attributes,
      `input.seedGraphNodes[${idx}].payload`,
      0,
      { nodeById, docNodes, instKeySet, nodeTypeId: node.entityTypeId, allowParentInstanceRef: false },
      allowNullKey,
    );
  });

  return { nodeById, extTrack, noTrackPin, subParent, instKey, roleCode };
}

function validateSeedEdges(
  edges: readonly H2aSeedGraphEdge[],
  index: SeedNodeIndex,
  docRels: Readonly<Record<string, unknown>>,
  docNodes: Readonly<Record<string, unknown>>,
  instKeySet: ReadonlySet<string>,
  trackRelations: ReadonlySet<string>,
  actorRoles: Map<string, Set<string>>,
  outCounts: Map<string, Map<string, number>>,
  inCounts: Map<string, Map<string, number>>,
): void {
  const incCount = (outer: Map<string, Map<string, number>>, relId: string, entityId: string) => {
    let inner = outer.get(relId);
    if (inner === undefined) {
      inner = new Map<string, number>();
      outer.set(relId, inner);
    }
    inner.set(entityId, (inner.get(entityId) ?? 0) + 1);
  };
  edges.forEach((edge, idx) => {
    const base = `input.seedGraphEdges[${idx}]`;
    const rel = Object.hasOwn(docRels, edge.relationTypeId)
      ? (docRels[edge.relationTypeId] as Record<string, unknown>)
      : null;
    if (!rel || typeof rel !== "object") {
      refuse<MetamodelDiagnosticCode>("MM_REL_UNKNOWN_ENDPOINT_TYPE", `${base}.relationTypeId`, "exist in template");
    }
    const srcs = Array.isArray(rel.source_types) ? (rel.source_types as string[]) : [];
    const tgts = Array.isArray(rel.target_types) ? (rel.target_types as string[]) : [];
    const srcNode = index.nodeById.get(edge.sourceEntityId);
    if (!srcNode || !srcs.includes(srcNode.entityTypeId)) {
      refuse<MetamodelDiagnosticCode>("MM_REL_UNKNOWN_ENDPOINT_TYPE", `${base}.sourceEntityId`, "match source_types");
    }
    const tgtNode = index.nodeById.get(edge.targetEntityId);
    const extOk = tgtNode === undefined && tgts.some((t) => isValidExternalTargetId(edge.targetEntityId, t));
    if (!extOk && (!tgtNode || !tgts.includes(tgtNode.entityTypeId))) {
      refuse<MetamodelDiagnosticCode>("MM_REL_UNKNOWN_ENDPOINT_TYPE", `${base}.targetEntityId`, "match target_types");
    }
    if (rel.attributes !== undefined) {
      validateDeclaredAttributes(
        edge.attributes ?? {},
        rel.attributes,
        `${base}.attributes`,
        0,
        { nodeById: index.nodeById, docNodes, instKeySet, nodeTypeId: null, allowParentInstanceRef: false },
        null,
      );
    }
    const touchesExtTrackStep =
      (index.extTrack.has(edge.sourceEntityId) && tgtNode?.entityTypeId === "H2aSkillStepNode") ||
      (index.extTrack.has(edge.targetEntityId) && srcNode.entityTypeId === "H2aSkillStepNode");
    if (touchesExtTrackStep) {
      refuse<MetamodelDiagnosticCode>(
        "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
        base,
        "not attach H2aSkillStepNode to a @sentropic/track anchor",
      );
    }
    if (trackRelations.has(edge.relationTypeId) && index.noTrackPin.has(edge.sourceEntityId)) {
      refuse<MetamodelDiagnosticCode>("MM_DOMAIN_POLICY_INVALID", base, "keep requiresTrackPin:false off Track");
    }
    if (edge.relationTypeId === "holdsStandardRole") {
      const heldRole = index.roleCode.get(edge.targetEntityId) ?? "";
      if (index.subParent.has(edge.sourceEntityId) && heldRole !== SUBAGENT_INHERITED_ROLE) {
        refuse<MetamodelDiagnosticCode>("MM_DOMAIN_POLICY_INVALID", `${base}.targetEntityId`, "bind to AGENTS");
      }
      if (srcNode.entityTypeId === "H2aActorInstance") {
        let held = actorRoles.get(edge.sourceEntityId);
        if (held === undefined) {
          held = new Set<string>();
          actorRoles.set(edge.sourceEntityId, held);
        }
        held.add(heldRole);
      }
    }
    incCount(outCounts, edge.relationTypeId, edge.sourceEntityId);
    incCount(inCounts, edge.relationTypeId, edge.targetEntityId);
  });
}

function validateSeedGraph(
  templateDoc: AdmittedTemplateDoc,
  input: AdmittedUpsertInput,
  privacy: MetamodelPrivacyContext | undefined,
): Entered<AdmittedSeedGraph, MetamodelDiagnostic> {
  const nodes = input.seedGraphNodes ?? [];
  const edges = input.seedGraphEdges ?? [];
  const subject = input.templateEnvelope.templateId;
  const entered = enterMeta("input", () => {
    const rawNodes = templateDoc.doc.node_types;
    const docNodes = rawNodes && typeof rawNodes === "object" && !Array.isArray(rawNodes)
      ? (rawNodes as Record<string, unknown>) : {};
    const rawRels = templateDoc.doc.relation_types;
    const docRels = rawRels && typeof rawRels === "object" && !Array.isArray(rawRels)
      ? (rawRels as Record<string, unknown>) : {};
    const index = indexSeedNodes(nodes, docNodes);
    const instKeySet = new Set(index.instKey.values());
    const actorRoles = new Map<string, Set<string>>();
    const outCounts = new Map<string, Map<string, number>>();
    const inCounts = new Map<string, Map<string, number>>();
    validateSeedEdges(
      edges,
      index,
      docRels,
      docNodes,
      instKeySet,
      templateDoc.trackRelations,
      actorRoles,
      outCounts,
      inCounts,
    );

    edges.forEach((edge, idx) => {
      if (edge.relationTypeId !== "boundToParentAgent") return;
      const base = `input.seedGraphEdges[${idx}]`;
      if (index.subParent.has(edge.sourceEntityId)) {
        if (index.instKey.get(edge.targetEntityId) !== index.subParent.get(edge.sourceEntityId)) {
          refuse<MetamodelDiagnosticCode>("MM_NODE_INVALID_IDENTIFIER", `${base}.targetEntityId`, "match parent");
        }
      }
      const tgtNode = index.nodeById.get(edge.targetEntityId);
      if (tgtNode?.entityTypeId === "H2aActorInstance") {
        const roles = actorRoles.get(edge.targetEntityId);
        if (roles === undefined || [...roles].some((r) => r !== SUBAGENT_INHERITED_ROLE)) {
          refuse<MetamodelDiagnosticCode>(
            "MM_DOMAIN_POLICY_INVALID",
            `${base}.targetEntityId`,
            "bind only to a parent actor holding AGENTS role",
          );
        }
      }
    });

    validateRelationCardinalities(nodes, docRels, outCounts, inCounts);

    const checkedH = new Set<string>();
    for (const [relId, rawRel] of Object.entries(docRels)) {
      const h = rawRel && typeof rawRel === "object" ? (rawRel as Record<string, unknown>).hierarchy : undefined;
      if (h && typeof h === "object" && !Array.isArray(h)) {
        const hr = h as Record<string, unknown>;
        const validShape = hr.shape === "dag" || hr.shape === "tree";
        const validParent = hr.parent_role === "source" || hr.parent_role === "target";
        if (validShape && validParent) {
          assertAcyclicEdges(edges, relId, hr.shape as "dag" | "tree", hr.parent_role as "source" | "target");
          checkedH.add(relId);
        }
      }
    }
    if (!checkedH.has("precedesStep")) assertAcyclicEdges(edges, "precedesStep", "dag", "source");
    return Object.freeze({
      nodeCount: nodes.length,
      edgeCount: edges.length,
      seedDigest: digestOfPreimage({ seedGraphNodes: nodes, seedGraphEdges: edges }),
    }) as AdmittedSeedGraph;
  }, subject);
  if (!entered.ok) return entered;
  if (nodes.length > 0 || edges.length > 0) {
    const privDiags = runPrivacyCheck(
      { seedGraphNodes: sanitizeSeedNodesForPrivacy(nodes), seedGraphEdges: edges as unknown as JsonValue },
      privacy,
      subject,
    );
    if (privDiags.length > 0) {
      const prefixed = privDiags.map((d) =>
        metaDiag(
          d.code,
          d.path.startsWith("seedGraph") ? `input.${d.path}` : d.path,
          d.lineage,
          d.subject,
          d.message,
        ),
      );
      return { ok: false, diagnostics: Object.freeze(prefixed) };
    }
  }
  return entered;
}

function runPrivacyCheck(
  doc: Record<string, JsonValue>,
  privacy: MetamodelPrivacyContext | undefined,
  subject: string,
): readonly MetamodelDiagnostic[] {
  const privSink: ValidationSink = { diagnostics: [], lineage: H2A_LINEAGE_ID, subject };
  try {
    validatePrivacyDenylist(doc, privacy === undefined ? undefined : { privacy }, privSink);
    return Object.freeze([...privSink.diagnostics]);
  } catch {
    return Object.freeze([
      metaDiag("MM_PRIVACY_DENYLIST_VIOLATION", "options.privacy", H2A_LINEAGE_ID, subject, "must not throw"),
    ]);
  }
}

function readReceiptDiagnostics(raw: unknown): readonly MetamodelDiagnostic[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: MetamodelDiagnostic[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const el = raw[i];
    const code = ownData(el, "code");
    const path = ownData(el, "path");
    const msg = ownData(el, "message");
    if (!code.ok || typeof code.value !== "string" || !path.ok || typeof path.value !== "string" || !msg.ok) {
      return null;
    }
    out.push(el as MetamodelDiagnostic);
  }
  return Object.freeze(out);
}

const isAuthCode = (code: MetamodelDiagnosticCode): boolean =>
  code === MM_MANDATE || code === MM_SOLE;

function refuseUpsert(diagnostics: readonly MetamodelDiagnostic[]): UpsertH2aOntologyGraphResult {
  const unauthorized = diagnostics.some((d) => isAuthCode(d.code));
  return Object.freeze({
    status: unauthorized ? ("refused-unauthorized" as const) : ("refused-metamodel-invalid" as const),
    diagnostics: Object.freeze([...diagnostics]),
  });
}

async function executeUpsert(
  input: AdmittedUpsertInput,
  opts: AdmittedUpsertOptions,
  _auth: VerifiedMandateAuth,
  templateDoc: AdmittedTemplateDoc,
  seed: AdmittedSeedGraph,
): Promise<UpsertH2aOntologyGraphResult> {
  const subject = input.templateEnvelope.templateId;
  const privDiags = runPrivacyCheck(templateDoc.doc as Record<string, JsonValue>, opts.privacy, subject);
  if (privDiags.length > 0) return refuseUpsert(privDiags);
  const archiReader = opts.registry as unknown as CapturedArchiReader;
  const preArchi = await checkArchiWithReader(archiReader);
  if (!preArchi.ok) return refuseUpsert(preArchi.diagnostics);

  let regRaw: unknown;
  try {
    regRaw = await opts.registry.registerTemplateVersion({
      template: input.rawTemplateUtf8,
      callerProvider: input.callerProvider,
      provenance: input.provenance,
      originTxId: input.originTxId,
      wireEnvelope: input.writerMandate,
      ...(input.envelopeDigest === undefined ? {} : { envelopeDigest: input.envelopeDigest }),
      expectedDigests: { templateDigestSha256: input.templateEnvelope.templateDigestSha256 },
    });
  } catch {
    return refuseUpsert([
      metaDiag(MM_DIGEST, "options.registry.registerTemplateVersion", H2A_LINEAGE_ID, subject, "must not throw"),
    ]);
  }
  try {
    return await finalizeUpsertReceipt(regRaw, archiReader, input, seed, subject);
  } catch {
    return refuseUpsert([
      metaDiag(MM_DIGEST, "options.registry.registerTemplateVersion", H2A_LINEAGE_ID, subject, "readable receipt"),
    ]);
  }
}

async function finalizeUpsertReceipt(
  regRaw: unknown,
  archiReader: CapturedArchiReader,
  input: AdmittedUpsertInput,
  seed: AdmittedSeedGraph,
  subject: string,
): Promise<UpsertH2aOntologyGraphResult> {
  const statusField = ownData(regRaw, "status");
  if (!statusField.ok || statusField.value !== "accepted") {
    const diagField = ownData(regRaw, "diagnostics");
    const validDiags = diagField.ok ? readReceiptDiagnostics(diagField.value) : null;
    return refuseUpsert(
      validDiags ?? [
        metaDiag(MM_DIGEST, "options.registry.registerTemplateVersion", H2A_LINEAGE_ID, subject, "refused write"),
      ],
    );
  }
  const postArchi = await checkArchiWithReader(archiReader);
  if (!postArchi.ok) return refuseUpsert(postArchi.diagnostics);

  const strDigest = (key: string): Sha256Digest | null => {
    const f = ownData(regRaw, key);
    return f.ok && isSha256Digest(f.value) ? f.value : null;
  };
  const rawSha256 = strDigest("rawSha256");
  const templateDigestSha256 = strDigest("templateDigestSha256");
  const presentationDigest = strDigest("presentationDigest");
  const pinsDigest = strDigest("pinsDigest");
  const bundleDigest = strDigest("bundleDigest");
  const idemField = ownData(regRaw, "idempotent");
  const warnField = ownData(regRaw, "warnings");
  if (
    rawSha256 === null || templateDigestSha256 === null || presentationDigest === null ||
    pinsDigest === null || bundleDigest === null || !idemField.ok || typeof idemField.value !== "boolean"
  ) {
    return refuseUpsert([
      metaDiag(MM_DIGEST, "options.registry.registerTemplateVersion", H2A_LINEAGE_ID, subject, "invalid receipt"),
    ]);
  }
  const warnings = warnField.ok && Array.isArray(warnField.value)
    ? Object.freeze([...(warnField.value as readonly MetamodelDiagnostic[])])
    : Object.freeze([]);
  const graphCommitId = `h2a_commit_${digestOfPreimage({
    originTxId: input.originTxId,
    templateEnvelope: input.templateEnvelope,
    bundleDigest,
    seedDigest: seed.seedDigest,
  }).slice(0, 32)}`;

  return Object.freeze({
    status: "accepted" as const,
    graphCommitId,
    templateEnvelope: Object.freeze({ ...input.templateEnvelope }),
    rawSha256,
    templateDigestSha256,
    presentationDigest,
    pinsDigest,
    bundleDigest,
    idempotent: idemField.value,
    validatedSeedNodeCount: seed.nodeCount,
    validatedSeedEdgeCount: seed.edgeCount,
    warnings,
  });
}

/**
 * Sole-author `lineage: "h2a"` template registration gate (`S4 §1.5`, `§5.1 Lot 4-E1`).
 * Reads input and options once, checks closed schemas, verifies Ed25519 mandate and sole authorship,
 * validates Track pins, external anchors, skill DAG acyclicity, subagents, capabilities, D7 privacy,
 * and `archi@1` byte-identity before and after persisting to the lineage registry. Never throws or rejects.
 */
export async function upsertRoleOntologyGraph(
  rawInput: unknown,
  rawOptions: unknown,
): Promise<UpsertH2aOntologyGraphResult> {
  const input = admitUpsertInput(rawInput);
  if (!input.ok) return refuseUpsert(input.diagnostics);
  const opts = admitUpsertOptions(rawOptions);
  if (!opts.ok) return refuseUpsert(opts.diagnostics);
  const auth = verifySoleAuthorAndMandate(input.value, opts.value);
  if (!auth.ok) return refuseUpsert(auth.diagnostics);
  const templateDoc = admitTemplateBinding(input.value);
  if (!templateDoc.ok) return refuseUpsert(templateDoc.diagnostics);
  const seed = validateSeedGraph(templateDoc.value, input.value, opts.value.privacy);
  if (!seed.ok) return refuseUpsert(seed.diagnostics);
  return executeUpsert(input.value, opts.value, auth.value, templateDoc.value, seed.value);
}

/**
 * Compile-time proof that nothing past an entry accepts an unbranded or wrong-brand value.
 * Never called at runtime; every `@ts-expect-error` directive is verified by TypeScript and by negative control.
 */
function brandsAreRequired(
  raw: {
    readonly binding: H2aSubagentBindingInput;
    readonly parent: H2aParentActorInput;
    readonly actor: H2aActorCapabilityInput;
    readonly reqCaps: readonly string[];
    readonly registry: CapturedRegistry;
    readonly input: UpsertH2aOntologyGraphInput;
    readonly options: Omit<AdmittedUpsertOptions, typeof H2A_ADMITTED>;
    readonly auth: { readonly signerIds: readonly string[] };
    readonly templateDoc: Omit<AdmittedTemplateDoc, typeof H2A_ADMITTED>;
    readonly seed: Omit<AdmittedSeedGraph, typeof H2A_ADMITTED>;
    readonly parsed: { readonly id: string; readonly parentInstance: string; readonly name: string };
  },
  admitted: {
    readonly binding: AdmittedSubagentBinding;
    readonly parent: AdmittedParentActor;
    readonly actor: AdmittedActorCap;
    readonly reqCaps: AdmittedReqCaps;
    readonly archiReader: CapturedArchiReader;
    readonly input: AdmittedUpsertInput;
    readonly options: AdmittedUpsertOptions;
    readonly auth: VerifiedMandateAuth;
    readonly templateDoc: AdmittedTemplateDoc;
    readonly seed: AdmittedSeedGraph;
  },
): void {
  // @ts-expect-error unbranded binding cannot enter computeSubagentInheritance
  computeSubagentInheritance(raw.binding, admitted.parent);
  // @ts-expect-error unbranded parent cannot enter computeSubagentInheritance
  computeSubagentInheritance(admitted.binding, raw.parent);
  // @ts-expect-error wrong brand cannot substitute for binding
  computeSubagentInheritance(admitted.parent, admitted.parent);
  // @ts-expect-error unbranded actor cannot enter computeActorCapabilities
  computeActorCapabilities(raw.actor, admitted.reqCaps);
  // @ts-expect-error unbranded required capabilities cannot enter computeActorCapabilities
  computeActorCapabilities(admitted.actor, raw.reqCaps);
  // @ts-expect-error unbranded registry cannot enter checkArchiWithReader
  void checkArchiWithReader(raw.registry);
  // @ts-expect-error unbranded input cannot enter verifySoleAuthorAndMandate
  verifySoleAuthorAndMandate(raw.input, admitted.options);
  // @ts-expect-error unbranded options cannot enter verifySoleAuthorAndMandate
  verifySoleAuthorAndMandate(admitted.input, raw.options);
  // @ts-expect-error unbranded input cannot enter admitTemplateBinding
  admitTemplateBinding(raw.input);
  // @ts-expect-error wrong brand cannot enter admitTemplateBinding
  admitTemplateBinding(admitted.seed);
  // @ts-expect-error unbranded template doc cannot enter validateSeedGraph
  validateSeedGraph(raw.templateDoc, admitted.input, undefined);
  // @ts-expect-error unbranded input cannot enter validateSeedGraph
  validateSeedGraph(admitted.templateDoc, raw.input, undefined);
  // @ts-expect-error unbranded input cannot enter executeUpsert
  void executeUpsert(raw.input, admitted.options, admitted.auth, admitted.templateDoc, admitted.seed);
  // @ts-expect-error unbranded options cannot enter executeUpsert
  void executeUpsert(admitted.input, raw.options, admitted.auth, admitted.templateDoc, admitted.seed);
  // @ts-expect-error unbranded auth cannot enter executeUpsert
  void executeUpsert(admitted.input, admitted.options, raw.auth, admitted.templateDoc, admitted.seed);
  // @ts-expect-error unbranded template doc cannot enter executeUpsert
  void executeUpsert(admitted.input, admitted.options, admitted.auth, raw.templateDoc, admitted.seed);
  // @ts-expect-error unbranded seed graph cannot enter executeUpsert
  void executeUpsert(admitted.input, admitted.options, admitted.auth, admitted.templateDoc, raw.seed);
  // @ts-expect-error forged parsed subagent cannot claim ParsedSubagent brand
  const forged: ParsedSubagent = raw.parsed;
  void [forged, admitted.archiReader];
}
void brandsAreRequired;
