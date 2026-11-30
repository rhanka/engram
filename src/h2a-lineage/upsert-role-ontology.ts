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
