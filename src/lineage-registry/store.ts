import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { types } from "node:util";
import type {
  H2AMandateEnvelope,
  LineageId,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
} from "../metamodel-contracts.js";
import { validateCrossLineageComposition } from "../metamodel/composition.js";
import {
  createMetamodelDiagnostic,
  type MetamodelDiagnostic,
  type MetamodelDiagnosticCode,
} from "../metamodel/diagnostics.js";
import { evaluateSemVerGate, projectDocument, unfailing } from "../metamodel/semver-gate.js";
import type {
  DeclaredBreakingRename,
  MetamodelExpectedDigests,
  MetamodelValidationContext,
  MetamodelValidationResult,
  RegisteredTemplateRecord,
} from "../metamodel/types.js";
import { validateTemplateAgainstMetamodel } from "../metamodel/validate.js";
import {
  compareSemVer,
  isExactSemVer,
  isSha256Digest,
  parseSemVer,
  TEMPLATE_ID_RE,
  VALID_LINEAGES,
  type ValidationSink,
} from "../metamodel/validate-common.js";
import { validateIdentity } from "../metamodel/validate-syntax.js";
import { isExactVersion } from "../ontology-guardian/admission.js";
import { ARCHI1_DECLARATION, ARCHI_V1, ARCHI_V1_PIN, RECORD_ARCHI_V1 } from "../ontology-guardian/archi-profile.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { fromInternalDigest, pinsDigestOf, stableForHash, toInternalDigest } from "../ontology-guardian/digests.js";
import { isDigest, type MappingFile, type Pin } from "../ontology-guardian/types.js";
import { deepFreeze } from "../ontology-profile.js";
import { bundleProfile, PROFILE_BUNDLE_SCHEMA_V1 } from "../profile-bundle.js";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  LINEAGE_REGISTRATION_RIGHTS,
  LINEAGE_SOLE_AUTHOR_PROVIDER,
  type H2AWireMandateEnvelope,
  type LineageRegistryKey,
  type LineageRegistryLookupInput,
  type LineageRegistryOptions,
  type LineageRegistryProvenance,
  type LineageRegistryRecord,
  type LineageRegistryStoragePort,
  type LineageRegistryStore,
  type LineageRegistryStoredRow,
  type ListTemplatesFilter,
  type ListTemplatesResult,
  type OpenLineageRegistryResult,
  type RegisterTemplateVersionInput,
  type RegisterTemplateVersionResult,
  type ResolveTemplateResult,
  type VerifyMandateResult,
} from "./ports.js";

/*
 * The public subpath `./lineage-registry` is this module: what it exports is the public API, and nothing else of
 * it can be reached. The contract types and constants of `ports.ts` are re-exported here, name by name.
 */
export {
  ARCHI_V1_BOOTSTRAP_KEY,
  LINEAGE_REGISTRATION_RIGHTS,
  LINEAGE_REGISTRY_PORT_VERSION,
  LINEAGE_SOLE_AUTHOR_PROVIDER,
  type H2AMandateTrustRootPort,
  type H2ATrustedPublicKey,
  type H2AWireMandateActor,
  type H2AWireMandateBody,
  type H2AWireMandateEnvelope,
  type LineageRegistryClock,
  type LineageRegistryKey,
  type LineageRegistryLookupInput,
  type LineageRegistryOptions,
  type LineageRegistryProvenance,
  type LineageRegistryRecord,
  type LineageRegistryStoragePort,
  type LineageRegistryStore,
  type LineageRegistryStoredRow,
  type ListTemplatesFilter,
  type ListTemplatesResult,
  type OpenLineageRegistryResult,
  type RegisterTemplateVersionInput,
  type RegisterTemplateVersionResult,
  type ResolveTemplateResult,
  type VerifyMandateInput,
  type VerifyMandateResult,
} from "./ports.js";

/*
 * Entry of the registry. Every value a public API receives, and every value a port answers, crosses an entry
 * exactly once. The entry reads it into plain frozen data (`readPlain`: one reflective read per object, per
 * member and per element, no accessor run, no method called), checks that data against a closed schema down to
 * every nested member (`settle`), and hands on a value carrying the `Admitted` brand of that entry. Whatever is
 * thrown while reading (a trap of a proxy, a revoked proxy, an exhausted stack) is a refusal of the value. Past
 * the entries no function of this module takes a caller's value: each takes branded values only, which the
 * compiler holds it to (`brandsAreRequired`, at the end of the file).
 */
declare const ADMITTED: unique symbol;

/** A value only the entry `Kind` produces. A value shaped like it, or admitted by another entry, is not one. */
type Admitted<Kind extends string, Shape> = Shape & { readonly [ADMITTED]: Kind };

type Code = MetamodelDiagnosticCode;
type Plain = null | undefined | boolean | number | string | readonly Plain[] | PlainRecord;
interface PlainRecord {
  readonly [key: string]: Plain;
}

const SYNTAX: Code = "MM_SYNTAX_NON_PLAIN_OBJECT";
const PROTO_KEY: Code = "MM_SYNTAX_FORBIDDEN_PROTO_KEY";
const IDENTITY: Code = "MM_IDENTITY_MISSING_REQUIRED";
const NOT_SEMVER: Code = "MM_VERSION_NOT_EXACT_SEMVER";
const MANDATE: Code = "MM_AUTH_MANDATE_MISSING_OR_INVALID";
const SOLE_AUTHOR: Code = "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION";
const INTEGRITY: Code = "MM_DIGEST_MISMATCH";
const NOT_REGISTERED: Code = "MM_COMPOSE_TARGET_NOT_REGISTERED";

/** The deepest nesting an entry reads, as the Lot 0.3 gate bounds a document. */
const MAX_DEPTH = 256;
/** The most an entry reads in one value: 8 per value, plus the length of each string and of each member name. */
const MAX_SIZE = 2 ** 23;
/** The longest string or member name an entry reads as data. */
const MAX_TEXT = 2 ** 16;
/** The most UTF-8 bytes of a template source, registered or stored: checked before any of it is parsed. */
const MAX_BYTES = 2 ** 23;

const SIZE_BOUND = `not exceed a size of ${MAX_SIZE}: 8 per value, plus the length of its strings and member names`;
const TEXT_BOUND = `not hold a string or a member name longer than ${MAX_TEXT} characters`;
const INSTANT_FORM = "an ISO 8601 UTC instant of the form YYYY-MM-DDTHH:mm:ss.sssZ";

/** Where a value is refused, and what it had to be. */
interface Site {
  readonly code: Code;
  readonly path: string;
  readonly expected: string;
}

/** Refusals on their way to the entry that answers them. Thrown and caught inside this module only. */
class Refused {
  constructor(readonly sites: readonly Site[]) {}
}

function refuse(code: Code, path: string, expected: string): never {
  throw new Refused([{ code, path, expected }]);
}

/** Whom a diagnostic is about: the lineage and the template when they are known, the refused input otherwise. */
interface Who {
  readonly lineage: LineageId | null;
  readonly subject: string;
}

function diagnose(site: Site, who: Who): MetamodelDiagnostic {
  return createMetamodelDiagnostic({
    code: site.code,
    severity: "error",
    path: site.path,
    lineage: who.lineage,
    subject: who.subject,
    message: `${site.path} must ${site.expected}`,
  });
}

type Entered<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly diagnostics: readonly MetamodelDiagnostic[] };

/**
 * The one place a refusal becomes an answer. `read` either returns the admitted value or throws: a `Refused`
 * names its sites, anything else is the value at `root` failing to be read. `as` gives every site one code: a
 * stored row is refused as an integrity mismatch whatever is wrong with it.
 */
function enter<Value>(root: string, read: () => Value, who?: Who, as?: Code): Entered<Value> {
  try {
    return { ok: true, value: read() };
  } catch (thrown) {
    const sites =
      thrown instanceof Refused ? thrown.sites : [{ code: SYNTAX, path: root, expected: "be readable as plain data" }];
    const about = who ?? { lineage: null, subject: root };
    return {
      ok: false,
      diagnostics: Object.freeze(sites.map((site) => diagnose(as === undefined ? site : { ...site, code: as }, about))),
    };
  }
}

function isWellFormed(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    }
  }
  return true;
}

/** What one entry has read so far, and the objects it is inside of. */
interface Reading {
  readonly root: string;
  size: number;
  readonly inside: Set<object>;
}

const reading = (root: string): Reading => ({ root, size: 0, inside: new Set() });

function charge(state: Reading, cost: number): void {
  state.size += cost;
  if (state.size > MAX_SIZE) refuse(SYNTAX, state.root, SIZE_BOUND);
}

/**
 * The own members of a plain object, read once: its prototype, its keys, then one descriptor per key, in the
 * order of the names. An accessor is refused, never run; so are a symbol key and `__proto__`.
 */
function readMembers(raw: object, path: string, state: Reading): ReadonlyArray<readonly [string, unknown]> {
  const prototype = Reflect.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) refuse(SYNTAX, path, "be a plain object");
  const names: string[] = [];
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key !== "string") return refuse(SYNTAX, path, "hold no symbol key");
    names.push(key);
  }
  if (state.size + Math.max(0, names.length - 3) * 8 > MAX_SIZE) refuse(SYNTAX, state.root, SIZE_BOUND);
  return names.sort().map((name) => {
    if (name.length > MAX_TEXT) refuse(SYNTAX, path, TEXT_BOUND);
    if (name === "__proto__") refuse(PROTO_KEY, `${path}.__proto__`, "not be stated: __proto__ is no member name");
    if (!isWellFormed(name)) refuse(SYNTAX, path, "name its members in well-formed Unicode");
    charge(state, name.length);
    const member = Reflect.getOwnPropertyDescriptor(raw, name);
    if (member === undefined || !("value" in member) || member.enumerable !== true) {
      refuse(SYNTAX, `${path}.${name}`, "be an enumerable data property");
    }
    return [name, member.value] as const;
  });
}

/**
 * The elements of a plain array, read once: its prototype, its keys, its length, then one descriptor per index.
 * The keys are exactly its indexes and `length`: a hole, a member that is no element or a symbol is refused.
 */
function readElements(raw: object, path: string, state?: Reading): readonly unknown[] {
  if (Reflect.getPrototypeOf(raw) !== Array.prototype) refuse(SYNTAX, path, "be a plain array");
  const keys = Reflect.ownKeys(raw);
  if (keys.includes("__proto__")) refuse(PROTO_KEY, `${path}.__proto__`, "not be stated: __proto__ is no member name");
  const count = keys.length - 1;
  const length = Reflect.getOwnPropertyDescriptor(raw, "length");
  if (length === undefined || length.value !== count || keys[count] !== "length") {
    refuse(SYNTAX, path, "be a dense array holding its elements alone");
  }
  if (state !== undefined && state.size + count * 8 > MAX_SIZE) refuse(SYNTAX, state.root, SIZE_BOUND);
  const elements: unknown[] = [];
  for (let index = 0; index < count; index += 1) {
    const element = keys[index] === String(index) ? Reflect.getOwnPropertyDescriptor(raw, String(index)) : undefined;
    if (element === undefined || !("value" in element) || element.enumerable !== true) {
      refuse(SYNTAX, `${path}[${index}]`, "be an enumerable data element");
    }
    elements.push(element.value);
  }
  return elements;
}

/**
 * Plain frozen data read from any value, once. A member stated `undefined` stays a member, so that the closed
 * schema sees its name; an element of an array cannot be `undefined`.
 */
function readPlain(raw: unknown, path: string, state: Reading): Plain {
  charge(state, 8);
  if (raw === null || raw === undefined || typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) refuse(SYNTAX, path, "be a finite number");
    return raw;
  }
  if (typeof raw === "string") {
    if (raw.length > MAX_TEXT) refuse(SYNTAX, path, TEXT_BOUND);
    if (!isWellFormed(raw)) refuse(SYNTAX, path, "be well-formed Unicode");
    charge(state, raw.length);
    return raw;
  }
  if (typeof raw !== "object") return refuse(SYNTAX, path, "be plain data");
  if (state.inside.has(raw)) refuse(SYNTAX, path, "not contain itself");
  if (state.inside.size === MAX_DEPTH) refuse(SYNTAX, path, `not nest deeper than ${MAX_DEPTH} levels`);
  state.inside.add(raw);
  let plain: Plain;
  if (Array.isArray(raw)) {
    plain = Object.freeze(
      readElements(raw, path, state).map((element, index) => {
        if (element === undefined) refuse(SYNTAX, `${path}[${index}]`, "be stated");
        return readPlain(element, `${path}[${index}]`, state);
      }),
    );
  } else {
    const record: Record<string, Plain> = {};
    for (const [name, member] of readMembers(raw, path, state)) {
      record[name] = readPlain(member, `${path}.${name}`, state);
    }
    plain = Object.freeze(record);
  }
  state.inside.delete(raw);
  return plain;
}

/** Whether a member is stated: an own member whose value is not `undefined`. */
const stated = (holder: PlainRecord, name: string): boolean =>
  Object.hasOwn(holder, name) && holder[name] !== undefined;

const isPlainRecord = (value: Plain): value is PlainRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The members of a record as an entry read them: the only data a closed schema is ever checked on. */
type ReadData = Admitted<"read", PlainRecord>;

/**
 * A top-level record whose members are not all data (a port, a template, bytes), read once. The members named in
 * `apart` are handed over unread, each to the one reader it takes; the others come back as plain data.
 */
function readRecord(
  raw: unknown,
  root: string,
  apart: readonly string[],
  state: Reading,
): { readonly data: ReadData; readonly apart: ReadonlyMap<string, unknown> } {
  charge(state, 8);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse(SYNTAX, root, "be a plain object");
  const data: Record<string, Plain> = {};
  const unread = new Map<string, unknown>();
  for (const [name, member] of readMembers(raw, root, state)) {
    if (apart.includes(name)) unread.set(name, member);
    else data[name] = readPlain(member, `${root}.${name}`, state);
  }
  return { data: Object.freeze(data) as ReadData, apart: unread };
}

/*
 * The closed schemas. A record lists every member it may hold: a member it does not list is refused, whatever
 * its value. A member stated `undefined` is an absent member; `null` is a value, admitted only where the schema
 * says so.
 */
interface Field {
  readonly spec: Spec;
  readonly required?: true;
  /** Stable refusal code of the member and of what it holds; the holder's otherwise. */
  readonly code?: Code;
}

interface RecordSpec {
  readonly is: "record";
  readonly fields: Readonly<Record<string, Field>>;
}

type Spec =
  | { readonly is: "text"; readonly holds: (text: string) => boolean; readonly expected: string }
  | { readonly is: "flag" | "number" }
  | { readonly is: "list"; readonly of: Spec; readonly nonEmpty?: true; readonly distinct?: true | string }
  | RecordSpec
  | { readonly is: "tagged"; readonly tag: string; readonly cases: Readonly<Record<string, RecordSpec>> }
  | { readonly is: "orNull"; readonly of: Spec };

const text = (holds: (text: string) => boolean, expected: string): Spec => ({ is: "text", holds, expected });
const oneOf = (...values: readonly string[]): Spec =>
  text((value) => values.includes(value), `be one of: ${values.join(", ")}`);
const record = (fields: Readonly<Record<string, Field>>): RecordSpec => ({ is: "record", fields });
const req = (spec: Spec, code?: Code): Field => ({ spec, required: true, code });
const opt = (spec: Spec, code?: Code): Field => ({ spec, code });

const isNamed = (value: string): boolean => value.trim().length > 0;
const NAME = text(isNamed, "be a non-empty string");
const FLAG: Spec = { is: "flag" };
const NUMBER: Spec = { is: "number" };
const LINEAGE = text((value) => VALID_LINEAGES.has(value), "be one of: archi, h2a, track, engram");
const TEMPLATE_ID = text((value) => TEMPLATE_ID_RE.test(value), "be a template identifier");
const SEMVER = text(isExactSemVer, "be an exact SemVer version, MAJOR.MINOR.PATCH");
const SHA256 = text(isSha256Digest, "be a digest of the form sha256:<64 lowercase hex digits>");
const HEX_DIGEST = text(isDigest, "be a digest of 64 lowercase hex digits");
const EXACT_VERSION = text(isExactVersion, "be an exact version");

/** One strict form of time: the canonical ISO 8601 UTC instant, as `Date.prototype.toISOString` writes it. */
type Instant = Admitted<"instant", { readonly iso: string; readonly ms: number }>;

const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** The instant a text states in the strict form, or `null`. A pure function of the text: no clock is read. */
function instantOf(stated: string): Instant | null {
  if (!INSTANT_RE.test(stated)) return null;
  const ms = Date.parse(stated);
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== stated) return null;
  return { iso: stated, ms } as Instant;
}

const INSTANT = text((value) => instantOf(value) !== null, `be ${INSTANT_FORM}`);

const SIGNATURE_RE = /^[A-Za-z0-9+/]{86}==$/;

/** Canonical standard base64 of exactly 64 bytes: one text per signature, no spare bit set, no other alphabet. */
const isCanonicalSignature = (value: string): boolean =>
  SIGNATURE_RE.test(value) && Buffer.from(value, "base64").toString("base64") === value;

/** A string of a signed envelope: h2a signs NFC text, so a string that normalisation would change is refused. */
const SIGNED_NAME = text((value) => isNamed(value) && value.normalize("NFC") === value, "be a non-empty NFC string");
const SIGNER_ROLES = ["PRINCIPAL", "EXECUTIF"] as const;
const H2A_ROLES = [...SIGNER_ROLES, "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"] as const;
const ENVELOPE_TYPES = ["register", "propose", "accept", "reject", "counter", "withdraw", "event", "escalate"] as const;

const SIGNATURE = record({
  by: req(SIGNED_NAME),
  alg: req(oneOf("ed25519")),
  value: req(text(isCanonicalSignature, "be the canonical standard base64 of a 64-byte Ed25519 signature")),
});
const SIGNATURES: Spec = { is: "list", of: SIGNATURE, nonEmpty: true, distinct: "by" };
const RIGHTS: Spec = { is: "list", of: SIGNED_NAME, nonEmpty: true, distinct: true };

/** The closed schema of a signed `H2AEnvelope<H2AMandate>` (Spec 6A §2.3). No `conditions`: see `ports.ts`. */
const ENVELOPE = record({
  protocol: req(oneOf("sentropic.h2a")),
  version: req(oneOf("0.1")),
  id: req(SIGNED_NAME),
  type: req(oneOf(...ENVELOPE_TYPES)),
  artifactKind: req(oneOf("MANDATE")),
  createdAt: req(INSTANT),
  actor: req(record({
    instance: req(SIGNED_NAME),
    role: req(oneOf(...SIGNER_ROLES)),
    scope: req(SIGNED_NAME),
    mandate: opt(SIGNED_NAME),
  })),
  target: opt(record({
    instance: opt(SIGNED_NAME),
    role: opt(oneOf(...H2A_ROLES)),
    scope: opt(SIGNED_NAME),
    mandate: opt(SIGNED_NAME),
  })),
  contractId: opt(SIGNED_NAME),
  policyIds: opt({ is: "list", of: SIGNED_NAME, distinct: true }),
  engagementId: opt(SIGNED_NAME),
  negotiationId: opt(SIGNED_NAME),
  baseArtifactHash: opt(SIGNED_NAME),
  causationId: opt(SIGNED_NAME),
  correlationId: opt(SIGNED_NAME),
  prevHash: opt(SIGNED_NAME),
  threadId: opt(SIGNED_NAME),
  replyTo: opt(SIGNED_NAME),
  body: req(record({
    kind: req(oneOf("MANDATE")),
    id: req(SIGNED_NAME),
    instance: req(SIGNED_NAME),
    role: req(oneOf(...H2A_ROLES)),
    scope: req(SIGNED_NAME),
    rights: req(RIGHTS),
    authorityId: opt(SIGNED_NAME),
    expiresAt: opt(INSTANT),
  })),
  signatures: req(SIGNATURES),
});

const PROVENANCE = record({ sourceRepo: req(NAME), sourcePath: req(NAME), sourceRevision: req(NAME) });
const EXPECTED_DIGESTS = record({
  templateDigestSha256: opt(SHA256, INTEGRITY),
  presentationDigest: opt(SHA256, INTEGRITY),
  rawSha256: opt(SHA256, INTEGRITY),
});
const DECLARED_RENAMES: Spec = { is: "list", of: record({ from: req(NAME), to: req(NAME) }) };

const renaming = (kind: string): RecordSpec => record({ kind: req(oneOf(kind)), from: req(NAME), to: req(NAME) });
/** The closed schema of a `MappingFile`: its three pinned members, and every member of each of its seven entries. */
const MAPPING_FILE = record({
  mappingId: req(NAME),
  version: req(EXACT_VERSION),
  contentDigest: req(HEX_DIGEST),
  entries: req({
    is: "list",
    of: {
      is: "tagged",
      tag: "kind",
      cases: {
        rename: renaming("rename"),
        type: renaming("type"),
        vocabulary: renaming("vocabulary"),
        endpoint: record({ kind: req(oneOf("endpoint")), from: req(NAME), to: req(NAME), role: req(NAME) }),
        cardinality: record({
          kind: req(oneOf("cardinality")),
          subject: req(NAME),
          chosenMin: req(NUMBER),
          chosenMax: req(NUMBER),
        }),
        hierarchy: record({
          kind: req(oneOf("hierarchy")),
          relationId: req(NAME),
          chosenShape: req(oneOf("tree", "dag")),
          parentRole: req(NAME),
          childRole: req(NAME),
        }),
        severity: record({
          kind: req(oneOf("severity")),
          ruleId: req(NAME),
          phase: req(NAME),
          readinessPolicy: req(NAME),
          chosenSeverity: req(NAME),
        }),
      },
    },
  }),
});

/** What both mandate-bearing requests state of the mandate. The two last members name one without presenting it. */
const MANDATE_MEMBERS: Readonly<Record<string, Field>> = {
  wireEnvelope: opt(ENVELOPE, MANDATE),
  envelopeDigest: opt(SHA256, MANDATE),
  callerProvider: opt(NAME),
};
/** A mandate named and not presented: an identifier, or a projection that carries no signed bytes. */
const UNSIGNED_MANDATE_MEMBERS = ["writerMandate", "writerMandateId"] as const;

const REGISTRATION = record({
  ...MANDATE_MEMBERS,
  provenance: req(PROVENANCE),
  originTxId: req(NAME),
  expectedDigests: opt(EXPECTED_DIGESTS),
  mappingFile: opt(MAPPING_FILE),
  declaredRenames: opt(DECLARED_RENAMES),
});
const MANDATE_CHECK = record({ ...MANDATE_MEMBERS, lineage: opt(LINEAGE, IDENTITY) });
const KEY_MEMBERS: Readonly<Record<string, Field>> = {
  lineage: req(LINEAGE, IDENTITY),
  templateId: req(TEMPLATE_ID, IDENTITY),
  templateVersion: req(SEMVER, NOT_SEMVER),
};
const LOOKUP = record({ ...KEY_MEMBERS, templateDigestSha256: opt(SHA256, INTEGRITY) });
const FILTER = record({ lineage: opt(LINEAGE, IDENTITY), templateId: opt(TEMPLATE_ID, IDENTITY) });
const TRUSTED_KEY = record({ publicKeyPem: req(NAME), revoked: opt(FLAG), instance: opt(NAME) });

const PIN: Spec = {
  is: "orNull",
  of: record({ id: req(NAME), version: req(EXACT_VERSION), contentDigest: req(HEX_DIGEST) }),
};
/** The mandate a row keeps: the projection of the envelope that was verified when the row was written. */
const STORED_MANDATE: Spec = {
  is: "orNull",
  of: record({
    mandateId: req(SIGNED_NAME),
    instance: req(SIGNED_NAME),
    role: req(oneOf(...SIGNER_ROLES)),
    scope: req(SIGNED_NAME),
    rights: req(RIGHTS),
    expiresAt: opt(INSTANT),
    envelopeDigest: req(SHA256),
    signatures: req(SIGNATURES),
  }),
};
/** The closed schema of a stored row: its twenty-one columns, the two read apart (`ROW_APART`) included. */
const ROW = record({
  ...KEY_MEMBERS,
  metamodelVersion: req(oneOf("engram.metamodel/legacy-v0", "engram.metamodel/v1")),
  templateDigestSha256: req(SHA256),
  presentationDigest: req(SHA256),
  rawSha256: req(SHA256),
  pinsDigest: req(SHA256),
  bundleDigest: req(SHA256),
  mappingDigestSha256: req({ is: "orNull", of: SHA256 }),
  parentPin: req(PIN),
  mappingPin: req(PIN),
  composedLineagePins: req({
    is: "list",
    of: record({
      importAlias: req(NAME),
      lineage: req(LINEAGE),
      templateId: req(TEMPLATE_ID),
      templateVersion: req(SEMVER),
      templateDigestSha256: req(SHA256),
    }),
  }),
  nodeTypeIds: req({ is: "list", of: NAME }),
  locked: req(FLAG),
  provenance: req(PROVENANCE),
  writerMandate: req(STORED_MANDATE),
  registeredAtIso: req(INSTANT),
  originTxId: req(NAME),
});
const ROW_APART = ["pinnedRawBytes", "pinnedBundleJson"] as const;

/**
 * Checks plain data against a closed schema and returns it settled: the stated members of the schema, nothing
 * else. Every mismatch is one site; the value returned for a mismatch is never used, the caller refuses first.
 */
function settle(spec: Spec, value: Plain, path: string, code: Code, sites: Site[]): Plain {
  const mismatch = (expected: string): Plain => {
    sites.push({ code, path, expected });
    return value;
  };
  switch (spec.is) {
    case "text":
      return typeof value === "string" && spec.holds(value) ? value : mismatch(spec.expected);
    case "flag":
      return typeof value === "boolean" ? value : mismatch("be a boolean");
    case "number":
      return typeof value === "number" ? value : mismatch("be a finite number");
    case "orNull":
      return value === null ? null : settle(spec.of, value, path, code, sites);
    case "list": {
      if (!Array.isArray(value)) return mismatch("be an array");
      if (spec.nonEmpty === true && value.length === 0) return mismatch("hold at least one entry");
      const seen = new Set<Plain>();
      return Object.freeze(value.map((entry, index) => {
        const at = `${path}[${index}]`;
        const before = sites.length;
        const settled = settle(spec.of, entry, at, code, sites);
        if (spec.distinct === undefined || sites.length !== before) return settled;
        const key = spec.distinct === true ? settled : (settled as PlainRecord)[spec.distinct];
        if (seen.has(key)) sites.push({ code, path: at, expected: `not repeat an entry of ${path}` });
        seen.add(key);
        return settled;
      }));
    }
    case "tagged": {
      const tag = isPlainRecord(value) ? value[spec.tag] : undefined;
      const chosen = typeof tag === "string" && Object.hasOwn(spec.cases, tag) ? spec.cases[tag] : undefined;
      if (chosen !== undefined) return settle(chosen, value, path, code, sites);
      if (!isPlainRecord(value)) return mismatch("be a plain object");
      sites.push({ code, path: `${path}.${spec.tag}`, expected: `be one of: ${Object.keys(spec.cases).join(", ")}` });
      return value;
    }
    case "record": {
      if (!isPlainRecord(value)) return mismatch("be a plain object");
      for (const name of Object.keys(value)) {
        if (Object.hasOwn(spec.fields, name)) continue;
        sites.push({ code, path: `${path}.${name}`, expected: "not be stated: no such member in the closed schema" });
      }
      const settled: Record<string, Plain> = {};
      for (const [name, field] of Object.entries(spec.fields)) {
        const at = `${path}.${name}`;
        if (stated(value, name)) settled[name] = settle(field.spec, value[name], at, field.code ?? code, sites);
        else if (field.required === true) sites.push({ code: field.code ?? code, path: at, expected: "be stated" });
      }
      return Object.freeze(settled);
    }
  }
}

/** Both steps of an entry over data already read: the closed schema, then the refusal of every site it found. */
function admitData<Shape>(spec: RecordSpec, data: ReadData, root: string, code: Code): Shape {
  const sites: Site[] = [];
  const settled = settle(spec, data, root, code, sites);
  if (sites.length > 0) throw new Refused(sites);
  return settled as unknown as Shape;
}

/** A port, captured once: each method is read one time and bound, and the port is never read again. */
function capture<Method extends string>(
  raw: unknown,
  methods: readonly Method[],
  path: string,
): Readonly<Record<Method, (argument?: unknown) => unknown>> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse(SYNTAX, path, `be an object with ${methods.join(", ")}`);
  }
  const port = {} as Record<Method, (argument?: unknown) => unknown>;
  for (const name of methods) {
    const method: unknown = Reflect.get(raw, name);
    if (typeof method !== "function") return refuse(SYNTAX, `${path}.${name}`, "be a function");
    port[name] = (argument) => Reflect.apply(method, raw, argument === undefined ? [] : [argument]);
  }
  return port;
}

/** A reading that may fail, for a caller that answers the same refusal whatever the failure. */
function orNull<Value>(read: () => Value): Value | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** The trust root and the clock a mandate is verified against, each captured once; `at` names their holder. */
type Trust = Admitted<"trust", {
  readonly at: "options" | "context";
  readonly resolveKey: ((keyId: string) => unknown) | null;
  readonly readClock: (() => unknown) | null;
}>;

/** A record that holds ports and nothing else: the ports named in `names`, each handed over unread. */
function readPorts(raw: unknown, root: "options" | "context", names: readonly string[]): ReadonlyMap<string, unknown> {
  if (raw === undefined) return new Map();
  const { data, apart } = readRecord(raw, root, names, reading(root));
  admitData(record({}), data, root, SYNTAX);
  return apart;
}

function admitTrust(ports: ReadonlyMap<string, unknown>, at: "options" | "context"): Trust {
  const trustRoot = ports.get("trustRoot");
  const clock = ports.get("clock");
  const resolver = trustRoot === undefined ? null : capture(trustRoot, ["resolvePublicKey"], `${at}.trustRoot`);
  const reader = clock === undefined ? null : capture(clock, ["now"], `${at}.clock`);
  return {
    at,
    resolveKey: resolver === null ? null : (keyId) => resolver.resolvePublicKey(keyId),
    readClock: reader === null ? null : () => reader.now(),
  } as Trust;
}

/**
 * The present instant, read from the injected clock: the registry has no other source of time. Each API reads it
 * at most once and decides everything it decides against that one reading.
 */
function readNow(trust: Trust): Instant {
  const clock = `${trust.at}.clock`;
  if (trust.readClock === null) return refuse(SYNTAX, clock, "be provided: the registry reads time from it alone");
  const answered = orNull(trust.readClock);
  const now = typeof answered === "string" ? instantOf(answered) : null;
  return now ?? refuse(SYNTAX, `${clock}.now`, `answer ${INSTANT_FORM}`);
}

const sha256 = (bytes: string | Uint8Array): Sha256Digest =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** A signed envelope past its closed schema, with the exact bytes its signatures cover and their digest. */
type SignedEnvelope = Admitted<"envelope", {
  readonly at: string;
  readonly envelope: H2AWireMandateEnvelope;
  readonly signedBytes: string;
  readonly digest: Sha256Digest;
}>;

interface MandateMembers {
  readonly wireEnvelope?: H2AWireMandateEnvelope;
  readonly envelopeDigest?: Sha256Digest;
  readonly callerProvider?: string;
}

/** A mandate that is named and not presented is refused, whatever else the request states. */
function refuseNamedMandate(data: ReadData, root: string): void {
  for (const name of UNSIGNED_MANDATE_MEMBERS) {
    if (!Object.hasOwn(data, name)) continue;
    refuse(MANDATE, `${root}.${name}`, "not be stated: a mandate is presented as its signed envelope, wireEnvelope");
  }
}

/**
 * The mandate a request presents, or `null`. Its signed bytes are the RFC 8785 canonical bytes of the whole
 * envelope but `signatures`, which is what h2a signs (`canonicalize(envelopeSigningView(envelope))`): every
 * member the closed schema admitted is in them. A digest stated beside the envelope must be theirs.
 */
function presentedMandate(members: MandateMembers, root: string): SignedEnvelope | null {
  const envelope = members.wireEnvelope;
  if (envelope === undefined) {
    if (members.envelopeDigest === undefined) return null;
    return refuse(MANDATE, `${root}.envelopeDigest`, "not be stated without wireEnvelope");
  }
  const { signatures: _signatures, ...signingView } = envelope;
  const signedBytes = canonicalBytes(signingView);
  const digest = sha256(signedBytes);
  if (members.envelopeDigest !== undefined && members.envelopeDigest !== digest) {
    refuse(MANDATE, `${root}.envelopeDigest`, "be the SHA-256 of the signed bytes of wireEnvelope");
  }
  return { at: `${root}.wireEnvelope`, envelope, signedBytes, digest } as SignedEnvelope;
}

interface TrustedKey {
  readonly publicKeyPem: string;
  readonly revoked?: boolean;
  readonly instance?: string;
}

/** The Ed25519 public key a signer id names, when the trust root vouches for it and for this issuer. */
function trustedKey(trust: Trust, keyId: string, issuer: string): KeyObject | null {
  const resolveKey = trust.resolveKey;
  if (resolveKey === null) return null;
  const at = `${trust.at}.trustRoot.resolvePublicKey`;
  const entry = orNull(() => {
    const { data } = readRecord(resolveKey(keyId), at, [], reading(at));
    return admitData<TrustedKey>(TRUSTED_KEY, data, at, SYNTAX);
  });
  if (entry === null || entry.revoked === true) return null;
  if (entry.instance !== undefined && entry.instance !== issuer) return null;
  const key = orNull(() => createPublicKey(entry.publicKeyPem));
  return key !== null && key.asymmetricKeyType === "ed25519" ? key : null;
}

/** A mandate whose every signature verified over its signed bytes, and which had not expired when it was read. */
type Mandate = Admitted<"mandate", H2AMandateEnvelope>;

/**
 * Verifies a signed envelope and projects it. Every signature must be an Ed25519 signature of the signed bytes
 * by a key the trust root vouches for; then the mandate must expire strictly after the one instant `now` reads.
 * `H2AMandateEnvelope.role` is the role of the issuer that signed, which is the role Lot 0.2 checks.
 */
function verifiedMandate(signed: SignedEnvelope, trust: Trust, now: () => Instant): Mandate {
  const { envelope, at } = signed;
  const message = Buffer.from(signed.signedBytes, "utf8");
  envelope.signatures.forEach((signature, index) => {
    const key = trustedKey(trust, signature.by, envelope.actor.instance);
    const signature64 = Buffer.from(signature.value, "base64");
    if (key !== null && orNull(() => verify(null, message, key, signature64)) === true) return;
    refuse(MANDATE, `${at}.signatures[${index}]`, "be a signature of the signed bytes by a trusted key of the issuer");
  });
  const expiresAt = envelope.body.expiresAt;
  if (expiresAt !== undefined && Date.parse(expiresAt) <= now().ms) {
    refuse(MANDATE, `${at}.body.expiresAt`, "be later than the instant the clock reads");
  }
  const mandate: H2AMandateEnvelope = {
    mandateId: envelope.body.id,
    instance: envelope.body.instance,
    role: envelope.actor.role,
    scope: envelope.body.scope,
    rights: envelope.body.rights,
    ...(expiresAt === undefined ? {} : { expiresAt }),
    envelopeDigest: signed.digest,
    signatures: envelope.signatures,
  };
  return Object.freeze(mandate) as Mandate;
}

const REGISTRATION_RIGHT = "engram:register-template:";
const isDelegated = (lineage: LineageId): lineage is "track" | "h2a" =>
  Object.hasOwn(LINEAGE_REGISTRATION_RIGHTS, lineage);

/**
 * Whether the rights of a mandate grant registration in a delegated lineage. A mandate with no registration
 * right is no registration mandate; one with the right of another lineage is another author's (Spec 0 §3.2).
 */
function requireRight(rights: readonly string[], lineage: "track" | "h2a", at: string): void {
  const right = LINEAGE_REGISTRATION_RIGHTS[lineage];
  if (rights.includes(right)) return;
  const anotherLineage = rights.some((granted) => granted.startsWith(REGISTRATION_RIGHT));
  refuse(anotherLineage ? SOLE_AUTHOR : MANDATE, at, `grant ${right}`);
}

/**
 * The authorization of a registration in `lineage` (Spec 0 §2.2): the call is attributed to the sole author of
 * the lineage, and a delegated lineage is written under a verified mandate granting its registration right. The
 * other lineages are engram's own: they take no mandate, and one presented for them is refused, not ignored.
 * With an envelope the answer is its mandate, never `null`.
 */
function authorize(
  lineage: LineageId,
  provider: string | undefined,
  signed: SignedEnvelope,
  trust: Trust,
  now: () => Instant,
  root: string,
): Mandate;
function authorize(
  lineage: LineageId,
  provider: string | undefined,
  signed: SignedEnvelope | null,
  trust: Trust,
  now: () => Instant,
  root: string,
): Mandate | null;
function authorize(
  lineage: LineageId,
  provider: string | undefined,
  signed: SignedEnvelope | null,
  trust: Trust,
  now: () => Instant,
  root: string,
): Mandate | null {
  const author = LINEAGE_SOLE_AUTHOR_PROVIDER[lineage];
  if (provider !== author) {
    refuse(SOLE_AUTHOR, `${root}.callerProvider`, `be ${author}, the sole author of lineage ${lineage}`);
  }
  if (!isDelegated(lineage)) {
    if (signed !== null) refuse(SOLE_AUTHOR, signed.at, `not be stated: no mandate registers in lineage ${lineage}`);
    return null;
  }
  if (signed === null) return refuse(MANDATE, `${root}.wireEnvelope`, "be the signed mandate of the registration");
  const mandate = verifiedMandate(signed, trust, now);
  requireRight(mandate.rights, lineage, `${signed.at}.body.rights`);
  return mandate;
}

/** What `verifySignedH2AMandate` verifies, past its entry. */
type MandateCheck = Admitted<"mandate-check", {
  readonly signed: SignedEnvelope;
  readonly lineage: LineageId | undefined;
  readonly callerProvider: string | undefined;
}>;

function admitMandateCheck(raw: unknown): Entered<MandateCheck> {
  const root = "request";
  return enter(root, () => {
    const { data } = readRecord(raw, root, [], reading(root));
    refuseNamedMandate(data, root);
    const members = admitData<MandateMembers & { readonly lineage?: LineageId }>(MANDATE_CHECK, data, root, SYNTAX);
    const signed = presentedMandate(members, root);
    if (signed === null) return refuse(MANDATE, `${root}.wireEnvelope`, "be the signed mandate to verify");
    if (members.lineage === undefined && members.callerProvider !== undefined) {
      refuse(SYNTAX, `${root}.callerProvider`, "not be stated without lineage");
    }
    return { signed, lineage: members.lineage, callerProvider: members.callerProvider } as MandateCheck;
  });
}

/**
 * Verifies a signed `H2AEnvelope<H2AMandate>`: its closed schema, its signatures over the exact signed bytes
 * against `context.trustRoot`, and its expiry against `context.clock`, read once and only when the mandate
 * expires. With `lineage`, also whether it authorizes `callerProvider` to register there. Never throws.
 */
export function verifySignedH2AMandate(input: unknown, context?: unknown): VerifyMandateResult {
  const refused = (diagnostics: readonly MetamodelDiagnostic[]): VerifyMandateResult =>
    Object.freeze({ ok: false, status: "refused-mandate-invalid", diagnostics });
  const check = admitMandateCheck(input);
  if (!check.ok) return refused(check.diagnostics);
  const trust = enter("context", () => admitTrust(readPorts(context, "context", ["trustRoot", "clock"]), "context"));
  if (!trust.ok) return refused(trust.diagnostics);
  const { signed, lineage, callerProvider } = check.value;
  const now = (): Instant => readNow(trust.value);
  const verified = enter(
    "request",
    () =>
      lineage === undefined
        ? verifiedMandate(signed, trust.value, now)
        : authorize(lineage, callerProvider, signed, trust.value, now, "request"),
    { lineage: lineage ?? null, subject: "request" },
  );
  if (!verified.ok) return refused(verified.diagnostics);
  return Object.freeze({
    ok: true,
    status: "verified",
    mandate: verified.value,
    envelopeDigest: verified.value.envelopeDigest,
    signerIds: Object.freeze(verified.value.signatures.map((signature) => signature.by)),
  });
}

/** A template source as text, with the exact bytes that are pinned: at most `MAX_BYTES`, checked before parsing. */
type Source = Admitted<"source", { readonly text: string; readonly bytes: Uint8Array }>;

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function sourceOf(stated: string, path: string, code: Code): Source {
  if (stated.length > MAX_BYTES || Buffer.byteLength(stated, "utf8") > MAX_BYTES) {
    refuse(code, path, `not exceed ${MAX_BYTES} UTF-8 bytes`);
  }
  if (!isWellFormed(stated)) refuse(code, path, "be well-formed Unicode");
  return { text: stated, bytes: ENCODER.encode(stated) } as Source;
}

/** Plain data without the members stated `undefined`: what RFC 8785 serialises. */
function withoutAbsent(value: Plain): Plain {
  if (Array.isArray(value)) return value.map(withoutAbsent);
  if (!isPlainRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, member]) => (member === undefined ? [] : [[name, withoutAbsent(member)]])),
  );
}

/**
 * The source of a registration. An authored text is pinned byte for byte. An authored object is read once and
 * pinned as its canonical JSON: from here on the registry knows the template as that text alone, so what it
 * validates, what it stores and what it reads back are the same bytes.
 */
function readSource(raw: unknown, path: string): Source {
  if (typeof raw === "string") return sourceOf(raw, path, SYNTAX);
  const data = readPlain(raw, path, reading(path));
  if (!isPlainRecord(data)) return refuse(SYNTAX, path, "be a YAML or JSON text, or a plain object");
  return sourceOf(canonicalBytes(withoutAbsent(data)), path, SYNTAX);
}

/** A registration request past its entry: the source, who the template says it is, and the settled members. */
type Registration = Admitted<"registration", {
  readonly source: Source;
  readonly lineage: LineageId;
  readonly id: string | null;
  readonly version: string | null;
  readonly callerProvider: string | undefined;
  readonly signed: SignedEnvelope | null;
  readonly provenance: LineageRegistryProvenance;
  readonly originTxId: string;
  readonly expectedDigests: MetamodelExpectedDigests | undefined;
  readonly mappingFile: MappingFile | undefined;
  readonly declaredRenames: readonly DeclaredBreakingRename[] | undefined;
}>;

interface RegistrationMembers extends MandateMembers {
  readonly provenance: LineageRegistryProvenance;
  readonly originTxId: string;
  readonly expectedDigests?: MetamodelExpectedDigests;
  readonly mappingFile?: MappingFile;
  readonly declaredRenames?: readonly DeclaredBreakingRename[];
}

/**
 * Entry of `registerTemplateVersion`. The template names its own lineage, which decides who may register it: a
 * source the Lot 0.2 projector cannot read, or one that names no lineage, is refused here with its diagnostics.
 */
function admitRegistration(raw: unknown): Entered<Registration> {
  const root = "request";
  const sink: ValidationSink = { diagnostics: [], lineage: null, subject: "template" };
  const entered = enter(root, () => {
    const { data, apart } = readRecord(raw, root, ["template"], reading(root));
    refuseNamedMandate(data, root);
    const members = admitData<RegistrationMembers>(REGISTRATION, data, root, SYNTAX);
    const source = readSource(apart.get("template"), `${root}.template`);
    const signed = presentedMandate(members, root);
    const projected = projectDocument(source.text, sink);
    const identity = projected === null ? null : validateIdentity(projected, sink);
    if (identity === null || identity.lineage === null) return null;
    return {
      source,
      lineage: identity.lineage,
      id: identity.id,
      version: identity.version,
      callerProvider: members.callerProvider,
      signed,
      provenance: members.provenance,
      originTxId: members.originTxId,
      expectedDigests: members.expectedDigests,
      mappingFile: members.mappingFile,
      declaredRenames: members.declaredRenames,
    } as Registration;
  });
  if (!entered.ok) return entered;
  if (entered.value === null) return { ok: false, diagnostics: Object.freeze([...sink.diagnostics]) };
  return { ok: true, value: entered.value };
}

type Lookup = Admitted<"lookup", LineageRegistryLookupInput>;
type Filter = Admitted<"filter", ListTemplatesFilter>;

/** A record that is data throughout, read once and checked against its closed schema. */
function readClosed<Shape>(spec: RecordSpec, raw: unknown, root: string): Shape {
  return admitData<Shape>(spec, readRecord(raw, root, [], reading(root)).data, root, SYNTAX);
}

const NO_FILTER = Object.freeze({}) as Filter;

/** `undefined` alone means no filter; a filter that states no member filters nothing either. */
const readFilter = (raw: unknown): Filter =>
  raw === undefined ? NO_FILTER : readClosed<Filter>(FILTER, raw, "filter");

type Columns = Omit<LineageRegistryStoredRow, "pinnedRawBytes">;

const keyText = (lineage: string, id: string | null, version: string | null): string =>
  `${lineage}\0${String(id)}\0${String(version)}`;
const keyTextOf = (key: LineageRegistryKey): string => keyText(key.lineage, key.templateId, key.templateVersion);
const BOOTSTRAP = keyTextOf(ARCHI_V1_BOOTSTRAP_KEY);

/** A stored row past its entry: the closed schema of its columns, its bytes copied once, bound to what was asked. */
type Row = Admitted<"row", { readonly columns: Columns; readonly bytes: Uint8Array }>;

const TYPED_ARRAY: object = Object.getPrototypeOf(Uint8Array.prototype);
const typedArrayByteLength = Object.getOwnPropertyDescriptor(TYPED_ARRAY, "byteLength")!.get as () => number;

/**
 * The pinned bytes of a row, copied once. Only a real `Uint8Array` is read, and through the intrinsics alone: its
 * true byte length, bounded before a byte is copied, then its bytes. What a subclass or a proxy overrides is
 * never run.
 */
function readBytes(raw: unknown, path: string): Uint8Array {
  if (!types.isUint8Array(raw)) return refuse(INTEGRITY, path, "be a Uint8Array");
  const proto = Reflect.getPrototypeOf(raw);
  if (proto !== Uint8Array.prototype && proto !== Buffer.prototype) {
    return refuse(INTEGRITY, path, "be a plain Uint8Array");
  }
  const length = Reflect.apply(typedArrayByteLength, raw, []);
  if (length > MAX_BYTES) refuse(INTEGRITY, path, `not exceed ${MAX_BYTES} bytes`);
  const bytes = new Uint8Array(length);
  try {
    bytes.set(raw);
  } catch {
    return refuse(INTEGRITY, path, "be a readable Uint8Array");
  }
  return bytes;
}

/**
 * Entry of everything a storage answers as a row. The row is read once, checked against the closed schema of its
 * twenty-one columns, and bound to `asked`: the key it was fetched by, or the filter of the listing it is in. A
 * row that answers another key is refused, wherever it was stored.
 */
function admitRow(raw: unknown, root: string, asked: Partial<LineageRegistryKey>): Row {
  const { data, apart } = readRecord(raw, root, ROW_APART, reading(root));
  const columns = admitData<Omit<Columns, "pinnedBundleJson">>(ROW, data, root, INTEGRITY);
  const pinnedBundleJson = apart.get("pinnedBundleJson");
  if (typeof pinnedBundleJson !== "string") return refuse(INTEGRITY, `${root}.pinnedBundleJson`, "be a string");
  if (pinnedBundleJson.length > MAX_BYTES || Buffer.byteLength(pinnedBundleJson, "utf8") > MAX_BYTES) {
    refuse(INTEGRITY, `${root}.pinnedBundleJson`, `not exceed ${MAX_BYTES} UTF-8 bytes`);
  }
  if (!isWellFormed(pinnedBundleJson)) refuse(INTEGRITY, `${root}.pinnedBundleJson`, "be well-formed Unicode");
  const bytes = readBytes(apart.get("pinnedRawBytes"), `${root}.pinnedRawBytes`);
  for (const name of ["lineage", "templateId", "templateVersion"] as const) {
    if (asked[name] === undefined || asked[name] === columns[name]) continue;
    refuse(INTEGRITY, `${root}.${name}`, `be ${asked[name]}: the row answers another key than the one asked`);
  }
  return { columns: Object.freeze({ ...columns, pinnedBundleJson }), bytes } as Row;
}

/** The columns a registration states or the registry reads from its clock; every other one is derived. */
type StatedColumn = "provenance" | "writerMandate" | "registeredAtIso" | "originTxId";
/** The columns that are a function of the pinned bytes alone: written, and read back, through `derive`. */
type Derived = Admitted<"derived", Omit<Columns, StatedColumn>>;

const DERIVED_COLUMNS: Readonly<Record<keyof Omit<Columns, StatedColumn>, true>> = {
  lineage: true,
  templateId: true,
  templateVersion: true,
  metamodelVersion: true,
  templateDigestSha256: true,
  presentationDigest: true,
  rawSha256: true,
  pinsDigest: true,
  bundleDigest: true,
  mappingDigestSha256: true,
  parentPin: true,
  mappingPin: true,
  composedLineagePins: true,
  nodeTypeIds: true,
  locked: true,
  pinnedBundleJson: true,
};
const STATED_COLUMNS: Readonly<Record<StatedColumn, true>> = {
  provenance: true,
  writerMandate: true,
  registeredAtIso: true,
  originTxId: true,
};
const namesOf = <Name extends string>(table: Readonly<Record<Name, true>>): readonly Name[] =>
  Object.keys(table) as Name[];
/** Every column of a row but its bytes: the compiler holds the two tables above to exactly these. */
const COLUMN_NAMES: readonly (keyof Columns)[] = [...namesOf(DERIVED_COLUMNS), ...namesOf(STATED_COLUMNS)];

const same = (left: unknown, right: unknown): boolean => canonicalBytes(left) === canonicalBytes(right);

/** What the Lot 0.2 gate answered of a source, and the answer when it accepted. Only `gate` produces either. */
type Gated = Admitted<"gated", MetamodelValidationResult>;
type Accepted = Extract<Gated, { readonly status: "accepted" }>;

/** The Lot 0.2 gate over a source. It throws on nothing: what fails inside it is a refusal of the template. */
function gate(source: Source, context: MetamodelValidationContext): Gated {
  const refused = (failure: MetamodelDiagnostic): MetamodelValidationResult =>
    Object.freeze({ status: "refused-metamodel-invalid", diagnostics: [failure], warnings: [] });
  return unfailing(() => validateTemplateAgainstMetamodel(source.text, context), refused) as Gated;
}

interface Bundle {
  readonly json: string;
  readonly digest: Sha256Digest;
}

/**
 * The bundle of a template that pins other lineages: the document projection, the pins and the registry
 * bindings, sealed by the `ProfileBundleV1` digest formula. `bundleProfile` knows no external endpoint.
 */
function composedBundle(accepted: Accepted): Bundle {
  const { presentation_hash: _stated, ...authored } = accepted.template;
  const projection = stableForHash(authored) as { readonly registries?: Readonly<Record<string, unknown>> };
  const bindings = Object.entries(projection.registries ?? {});
  const digest = digestOfPreimage({
    schema: PROFILE_BUNDLE_SCHEMA_V1,
    document: projection,
    registries: Object.fromEntries(
      bindings.map(([id, binding]) => [id, { binding, recordCount: null, recordsDigest: "not_bundled" }]),
    ),
    registriesMode: "bindings-only",
  });
  const json = canonicalBytes({
    schema: PROFILE_BUNDLE_SCHEMA_V1,
    digest,
    profileId: accepted.template.id,
    profileVersion: accepted.template.version,
    profileHash: toInternalDigest(accepted.templateDigestSha256),
    presentationHash: toInternalDigest(accepted.presentationDigest),
    documentProjection: projection,
    composedLineagePins: accepted.template.composed_lineage_pins,
    registries: Object.fromEntries(
      bindings.map(([id, binding]) => [id, { registryId: id, binding, recordCount: null, recordsDigest: null }]),
    ),
    registriesMode: "bindings-only",
  });
  return { json, digest: fromInternalDigest(digest) };
}

/**
 * The bundle of a template: which of the two forms is decided by the accepted document alone (does it pin
 * another lineage), never by one form failing. A template `bundleProfile` refuses is refused, at `path`.
 */
function bundleOf(source: Source, accepted: Accepted, path: string, code: Code): Bundle {
  if ((accepted.template.composed_lineage_pins ?? []).length > 0) return composedBundle(accepted);
  const bundled = bundleProfile(source.text);
  if (!bundled.ok) return refuse(code, path, `hold a template the profile bundler accepts (${bundled.refusalCode})`);
  return { json: canonicalBytes(bundled.bundle), digest: fromInternalDigest(bundled.bundle.digest) };
}

/**
 * Every column that the pinned bytes determine. A registration writes these, and a read recomputes them from the
 * stored bytes and compares: there is one derivation, so nothing is read back that could not have been written.
 */
function derive(source: Source, accepted: Accepted, path: string, code: Code): Derived {
  const document = accepted.template;
  const composedLineagePins = document.composed_lineage_pins ?? [];
  const mappingPin = document.mapping_pin ?? null;
  const self: Pin = {
    id: document.id,
    version: document.version,
    contentDigest: toInternalDigest(accepted.templateDigestSha256),
  };
  const composed = composedLineagePins.map((pin): Pin => ({
    id: pin.templateId,
    version: pin.templateVersion,
    contentDigest: toInternalDigest(pin.templateDigestSha256),
  }));
  const bundle = bundleOf(source, accepted, path, code);
  const columns: Omit<Columns, StatedColumn> = {
    lineage: document.lineage,
    templateId: document.id,
    templateVersion: document.version,
    metamodelVersion: document.metamodel_version,
    templateDigestSha256: accepted.templateDigestSha256,
    presentationDigest: accepted.presentationDigest,
    rawSha256: sha256(source.bytes),
    pinsDigest: fromInternalDigest(
      pinsDigestOf({ layers: [self, ...composed], mappingDigest: mappingPin?.contentDigest }),
    ),
    bundleDigest: bundle.digest,
    mappingDigestSha256: mappingPin === null ? null : fromInternalDigest(mappingPin.contentDigest),
    parentPin: document.parent_pin ?? null,
    mappingPin,
    composedLineagePins,
    nodeTypeIds: Object.keys(document.node_types).sort(),
    locked: false,
    pinnedBundleJson: bundle.json,
  };
  return Object.freeze(columns) as Derived;
}

/*
 * archi@1, the one legacy row (Spec 0 §2.1, §6 Lot 0.4). It is built here from the pinned declaration and never
 * read from anywhere: a stored archi@1 row is admitted only if it is this row, column for column and byte for
 * byte, and no other row may be legacy or locked.
 */
const BOOTSTRAP_TEXT = canonicalBytes(ARCHI1_DECLARATION);
const BOOTSTRAP_COLUMNS: Columns = (() => {
  const presentationDigest = fromInternalDigest(
    digestOfPreimage({
      node_visual_encoding: Object.fromEntries(ARCHI1_DECLARATION.entityTypes.map((entity) => [entity.id, null])),
      presentation: null,
    }),
  );
  const bundleDigest = digestOfPreimage({
    schema: PROFILE_BUNDLE_SCHEMA_V1,
    document: ARCHI1_DECLARATION,
    registries: {},
    registriesMode: "bindings-only",
  });
  return deepFreeze({
    ...ARCHI_V1_BOOTSTRAP_KEY,
    metamodelVersion: "engram.metamodel/legacy-v0" as const,
    templateDigestSha256: fromInternalDigest(ARCHI_V1_PIN.contentDigest),
    presentationDigest,
    rawSha256: fromInternalDigest(ARCHI_V1.artifactDigest),
    pinsDigest: fromInternalDigest(RECORD_ARCHI_V1.digests!.pinsDigest),
    bundleDigest: fromInternalDigest(bundleDigest),
    mappingDigestSha256: null,
    parentPin: null,
    mappingPin: null,
    composedLineagePins: [],
    nodeTypeIds: ARCHI1_DECLARATION.entityTypes.map((entity) => entity.id),
    locked: true,
    pinnedBundleJson: canonicalBytes({
      schema: PROFILE_BUNDLE_SCHEMA_V1,
      digest: bundleDigest,
      profileId: ARCHI_V1_PIN.id,
      profileVersion: ARCHI_V1_PIN.version,
      profileHash: ARCHI_V1_PIN.contentDigest,
      presentationHash: toInternalDigest(presentationDigest),
      documentProjection: ARCHI1_DECLARATION,
      registries: {},
      registriesMode: "bindings-only",
    }),
    provenance: {
      sourceRepo: "engram",
      sourcePath: "src/ontology-guardian/archi-profile.ts",
      sourceRevision: "builtin:archi@1",
    },
    writerMandate: null,
    registeredAtIso: "1970-01-01T00:00:00.000Z",
    originTxId: "bootstrap:archi@1",
  });
})();

/** A fresh archi@1 row: the frozen built-in columns and a copy of the bytes, which no caller can share. */
const bootstrapRow = (): LineageRegistryStoredRow =>
  Object.freeze({ ...BOOTSTRAP_COLUMNS, pinnedRawBytes: ENCODER.encode(BOOTSTRAP_TEXT) });

/** The locked legacy `archi@1` row every registry starts with (`ARCHI_V1`, `ARCHI_V1_PIN`, `RECORD_ARCHI_V1`). */
export const ARCHI_V1_BOOTSTRAP_RECORD: LineageRegistryStoredRow = bootstrapRow();

/** A record read from storage and recomputed: the only thing a registry operation answers or reasons from. */
type Hydrated = Admitted<"hydrated", LineageRegistryRecord>;

/** The record of an admitted row: its columns, its bytes, the envelope other lots cite it by, its document. */
function recordOf(row: Row, document: LineageRegistryRecord["document"]): Hydrated {
  const { lineage, templateId, templateVersion, templateDigestSha256 } = row.columns;
  const templateEnvelope: OntologyTemplateEnvelopeRef = Object.freeze({
    lineage,
    templateId,
    templateVersion,
    templateDigestSha256,
  });
  return Object.freeze({ ...row.columns, pinnedRawBytes: row.bytes, templateEnvelope, document }) as Hydrated;
}

/**
 * The mandate a row keeps must be the one a registration of its lineage keeps: none for engram's own lineages;
 * for a delegated one, a mandate granting its right that had not expired when the row was written.
 */
function requireKeptMandate(row: Row, root: string): void {
  const { lineage, writerMandate, registeredAtIso } = row.columns;
  if (!isDelegated(lineage)) {
    if (writerMandate !== null) refuse(INTEGRITY, `${root}.writerMandate`, "be null: its lineage takes no mandate");
    return;
  }
  if (writerMandate === null) {
    return refuse(INTEGRITY, `${root}.writerMandate`, "be the mandate its lineage is registered under");
  }
  requireRight(writerMandate.rights, lineage, `${root}.writerMandate.rights`);
  if (writerMandate.expiresAt !== undefined && Date.parse(writerMandate.expiresAt) <= Date.parse(registeredAtIso)) {
    refuse(INTEGRITY, `${root}.writerMandate.expiresAt`, "be later than registeredAtIso");
  }
}

/**
 * Re-validates an admitted row and hydrates it. The archi@1 row must be the built-in one. Any other row is
 * recomputed from its pinned bytes: their digest, their text through the same Lot 0.2 gate as a registration,
 * then every derived column through the same derivation. Its mandate must be the one a registration of its
 * lineage keeps: granting the right, and unexpired when the row was written.
 */
function hydrate(row: Row, root: string): Hydrated {
  const { columns, bytes } = row;
  const text = orNull(() => DECODER.decode(bytes));
  if (keyTextOf(columns) === BOOTSTRAP) {
    for (const name of COLUMN_NAMES) {
      if (!same(columns[name], BOOTSTRAP_COLUMNS[name])) refuse(INTEGRITY, `${root}.${name}`, "be the one of archi@1");
    }
    if (text !== BOOTSTRAP_TEXT) refuse(INTEGRITY, `${root}.pinnedRawBytes`, "be the declaration of archi@1");
    return recordOf(row, null);
  }
  if (sha256(bytes) !== columns.rawSha256) refuse(INTEGRITY, `${root}.rawSha256`, "be the SHA-256 of pinnedRawBytes");
  if (text === null) return refuse(INTEGRITY, `${root}.pinnedRawBytes`, "be UTF-8");
  const source = sourceOf(text, `${root}.pinnedRawBytes`, INTEGRITY);
  const accepted = gate(source, {});
  if (accepted.status !== "accepted") {
    const first = accepted.diagnostics[0];
    const why = first === undefined ? "refused" : `${first.code} at ${first.path}`;
    return refuse(INTEGRITY, `${root}.pinnedRawBytes`, `hold a template the metamodel gate accepts (${why})`);
  }
  const composed = validateCrossLineageComposition(source.text);
  if (composed.status !== "accepted") {
    const first = composed.diagnostics[0];
    const why = first === undefined ? "refused" : `${first.code} at ${first.path}`;
    return refuse(INTEGRITY, `${root}.pinnedRawBytes`, `hold a template the composition gate accepts (${why})`);
  }
  const derived = derive(source, accepted, `${root}.pinnedRawBytes`, INTEGRITY);
  if (keyTextOf(derived) !== keyTextOf(columns)) {
    refuse(INTEGRITY, `${root}.pinnedRawBytes`, "hold the template the row names");
  }
  for (const name of namesOf(DERIVED_COLUMNS)) {
    if (!same(columns[name], derived[name])) refuse(INTEGRITY, `${root}.${name}`, "be what the pinned bytes give");
  }
  requireKeptMandate(row, root);
  return recordOf(row, accepted.template);
}

/** The storage of a registry, its three methods captured once, and the trust it verifies mandates against. */
type Config = Admitted<"config", {
  readonly storage: Readonly<Record<"getRow" | "putRow" | "listRows", (argument?: unknown) => unknown>>;
  readonly trust: Trust;
}>;

function admitOptions(raw: unknown): Entered<Config> {
  return enter("options", () => {
    const ports = readPorts(raw, "options", ["storage", "trustRoot", "clock"]);
    const rawStorage = ports.get("storage");
    const storage = rawStorage === undefined ? createInMemoryLineageRegistryStorage() : rawStorage;
    return {
      storage: capture(storage, ["getRow", "putRow", "listRows"], "options.storage"),
      trust: admitTrust(ports, "options"),
    } as Config;
  });
}

const STORAGE: Who = { lineage: null, subject: "storage" };
const integrity = (path: string, expected: string, who: Who = STORAGE): readonly MetamodelDiagnostic[] =>
  Object.freeze([diagnose({ code: INTEGRITY, path, expected }, who)]);

/**
 * One call of a storage method. Whatever it throws, rejects with or answers through a failing thenable is a
 * refusal at `at`: no operation of the registry throws or rejects, and none trusts a storage that failed.
 */
async function reach(at: string, call: () => unknown): Promise<Entered<unknown>> {
  try {
    return { ok: true, value: await call() };
  } catch {
    return { ok: false, diagnostics: integrity(at, "answer without failure") };
  }
}

const keyOf = (key: LineageRegistryKey): LineageRegistryKey =>
  Object.freeze({ lineage: key.lineage, templateId: key.templateId, templateVersion: key.templateVersion });

/** The record a key names: fetched once, admitted bound to that key, re-validated. `null` is the key not stored. */
async function fetchRecord(config: Config, key: LineageRegistryKey): Promise<Entered<Hydrated | null>> {
  const reached = await reach("storage.getRow", () => config.storage.getRow(keyOf(key)));
  if (!reached.ok || reached.value === null) return reached as Entered<null>;
  const who: Who = { lineage: key.lineage, subject: key.templateId };
  return enter("storedRow", () => hydrate(admitRow(reached.value, "storedRow", key), "storedRow"), who, INTEGRITY);
}

/**
 * archi@1, as every operation finds it before anything else: seeded when the storage has no such row, and
 * otherwise required to be the built-in row. A storage that does not keep the seed is refused.
 */
async function bootstrapped(config: Config): Promise<Entered<Hydrated>> {
  const found = await fetchRecord(config, ARCHI_V1_BOOTSTRAP_KEY);
  if (!found.ok) return found;
  if (found.value !== null) return { ok: true, value: found.value };
  const seeded = await reach("storage.putRow", () => config.storage.putRow(bootstrapRow()));
  if (!seeded.ok) return seeded;
  const kept = await fetchRecord(config, ARCHI_V1_BOOTSTRAP_KEY);
  if (!kept.ok) return kept;
  if (kept.value === null) return { ok: false, diagnostics: integrity("storage.putRow", "keep the row it is given") };
  return { ok: true, value: kept.value };
}

/** The order of a listing: lineage, template, then version by SemVer precedence (the row schema made it exact). */
function byKey(left: Hydrated, right: Hydrated): number {
  for (const name of ["lineage", "templateId"] as const) {
    if (left[name] !== right[name]) return left[name] < right[name] ? -1 : 1;
  }
  const order = compareSemVer(parseSemVer(left.templateVersion)!, parseSemVer(right.templateVersion)!);
  return order !== 0 ? order : left.templateVersion < right.templateVersion ? -1 : 1;
}

/**
 * The records a filter selects, in the order of their keys. The listing is read once; each row is admitted bound
 * to the filter, no key comes twice, and a listing the filter does not exclude archi@1 from holds archi@1.
 */
async function listed(config: Config, filter: Filter): Promise<Entered<readonly Hydrated[]>> {
  const unfiltered = filter.lineage === undefined && filter.templateId === undefined;
  const asked = unfiltered ? undefined : Object.freeze({ ...filter });
  const reached = await reach("storage.listRows", () => config.storage.listRows(asked));
  if (!reached.ok) return reached;
  return enter("storage.listRows", () => {
    if (!Array.isArray(reached.value)) return refuse(INTEGRITY, "storage.listRows", "answer an array of rows");
    const keys = new Set<string>();
    const records = readElements(reached.value, "storage.listRows").map((element, index) => {
      const root = `storedRows[${index}]`;
      const row = admitRow(element, root, filter);
      if (keys.has(keyTextOf(row.columns))) refuse(INTEGRITY, root, "not repeat the key of an earlier row");
      keys.add(keyTextOf(row.columns));
      return hydrate(row, root);
    });
    const { lineage, templateId } = ARCHI_V1_BOOTSTRAP_KEY;
    const selected = (filter.lineage ?? lineage) === lineage && (filter.templateId ?? templateId) === templateId;
    if (selected && !keys.has(BOOTSTRAP)) refuse(INTEGRITY, "storage.listRows", "list the archi@1 row");
    return Object.freeze(records.sort(byKey));
  }, STORAGE, INTEGRITY);
}

/** A row a registration is about to write: derived from the accepted source, sealed with what the request states. */
type Sealed = Admitted<"sealed", { readonly columns: Columns; readonly bytes: Uint8Array }>;

function seal(source: Source, derived: Derived, mandate: Mandate | null, now: Instant, request: Registration): Sealed {
  const columns: Columns = Object.freeze({
    ...derived,
    provenance: request.provenance,
    writerMandate: mandate,
    registeredAtIso: now.iso,
    originTxId: request.originTxId,
  });
  return { columns, bytes: source.bytes } as Sealed;
}

/**
 * Writes a sealed row, then reads it back through the row entry: the record a registration answers with is the
 * one the storage holds, re-validated. A storage that keeps another row, or none, is refused.
 */
async function persist(config: Config, sealed: Sealed): Promise<Entered<Hydrated>> {
  const row = Object.freeze({ ...sealed.columns, pinnedRawBytes: sealed.bytes.slice() });
  const written = await reach("storage.putRow", () => config.storage.putRow(row));
  if (!written.ok) return written;
  const kept = await fetchRecord(config, sealed.columns);
  if (!kept.ok) return kept;
  const record = kept.value;
  if (
    record === null ||
    Buffer.compare(record.pinnedRawBytes, sealed.bytes) !== 0 ||
    COLUMN_NAMES.some((name) => !same(record[name], sealed.columns[name]))
  ) {
    return { ok: false, diagnostics: integrity("storage.putRow", "keep the row it is given") };
  }
  return { ok: true, value: record };
}

/** One diagnostic per refused site: Lot 0.2 and Lot 0.3 may both name the same one. */
function distinct(diagnostics: readonly MetamodelDiagnostic[]): readonly MetamodelDiagnostic[] {
  const sites = new Set<string>();
  return Object.freeze(diagnostics.filter((found) => {
    const site = `${found.code}\0${found.path}`;
    if (sites.has(site)) return false;
    sites.add(site);
    return true;
  }));
}

/** A registered record as the gates read one: its envelope, and its document when `documented`. */
function registered(found: Hydrated, documented: boolean): RegisteredTemplateRecord {
  const envelope = {
    lineage: found.lineage,
    templateId: found.templateId,
    templateVersion: found.templateVersion,
    templateDigestSha256: found.templateDigestSha256,
    presentationDigest: found.presentationDigest,
    nodeTypeIds: found.nodeTypeIds,
    composedLineagePins: found.composedLineagePins,
  };
  return documented && found.document !== null ? { ...envelope, document: found.document } : envelope;
}

type Refusal = Exclude<RegisterTemplateVersionResult["status"], "accepted">;

const refusedRegistration = (
  status: Refusal,
  diagnostics: readonly MetamodelDiagnostic[],
  warnings: readonly MetamodelDiagnostic[] = [],
): RegisterTemplateVersionResult => Object.freeze({ status, diagnostics, warnings: Object.freeze([...warnings]) });

/**
 * The registration of an admitted request (Spec 0 §2.2, §3.1, §5.1). In order: archi@1 intact; the template is
 * not the locked one; the clock, read once; who may write the lineage; every stored record, re-validated; the
 * Lot 0.2 gate, then the Lot 0.3 SemVer and composition gates; and, unless the version is already registered
 * with the same digests, the write and its read-back. A refusal at any step leaves the storage as it was.
 */
async function register(config: Config, request: Registration): Promise<RegisterTemplateVersionResult> {
  const booted = await bootstrapped(config);
  if (!booted.ok) return refusedRegistration("refused-integrity-mismatch", booted.diagnostics);
  const { source, lineage, id, version, mappingFile, declaredRenames } = request;
  const who: Who = { lineage, subject: id ?? "template" };
  const authorized = enter("request", () => {
    if (keyText(lineage, id, version) === BOOTSTRAP) refuse(SOLE_AUTHOR, "version", "not be archi@1: it is locked");
    const now = readNow(config.trust);
    const { callerProvider, signed } = request;
    return { now, mandate: authorize(lineage, callerProvider, signed, config.trust, () => now, "request") };
  }, who);
  if (!authorized.ok) return refusedRegistration("refused-metamodel-invalid", authorized.diagnostics);
  const { now, mandate } = authorized.value;
  const records = await listed(config, NO_FILTER);
  if (!records.ok) return refusedRegistration("refused-integrity-mismatch", records.diagnostics);

  const stated = {
    ...(mappingFile === undefined ? {} : { mappingFile }),
    ...(declaredRenames === undefined ? {} : { declaredRenames }),
  };
  const accepted = gate(source, {
    ...stated,
    auth: {
      ...(mandate === null ? {} : { writerMandate: mandate }),
      callerProvider: request.callerProvider,
      now: now.ms,
    },
    registry: records.value.map((found) => registered(found, false)),
    ...(request.expectedDigests === undefined ? {} : { expectedDigests: request.expectedDigests }),
  });
  if (accepted.status !== "accepted") {
    return refusedRegistration("refused-metamodel-invalid", distinct(accepted.diagnostics), accepted.warnings);
  }
  const registry = records.value.map((found) => registered(found, true));
  const progression = evaluateSemVerGate(source.text, { ...stated, registry });
  const composition = validateCrossLineageComposition(source.text, { registry });
  const warnings = distinct([...accepted.warnings, ...progression.warnings, ...composition.warnings]);
  if (progression.status !== "accepted" || composition.status !== "accepted") {
    const refusals = [progression, composition].flatMap((it) => (it.status === "accepted" ? [] : it.diagnostics));
    return refusedRegistration("refused-metamodel-invalid", distinct(refusals), warnings);
  }

  const accept = (record: Hydrated, idempotent: boolean): RegisterTemplateVersionResult =>
    Object.freeze({
      status: "accepted",
      templateEnvelope: record.templateEnvelope,
      rawSha256: record.rawSha256,
      templateDigestSha256: record.templateDigestSha256,
      presentationDigest: record.presentationDigest,
      pinsDigest: record.pinsDigest,
      bundleDigest: record.bundleDigest,
      changeClass: progression.changeClass,
      idempotent,
      record,
      warnings,
    });
  const twin = records.value.find((found) => keyTextOf(found) === keyText(lineage, id, version));
  if (twin !== undefined) return accept(twin, true);
  const derived = (): Derived => derive(source, accepted, "request.template", SYNTAX);
  const sealed = enter("request", () => seal(source, derived(), mandate, now, request), who);
  if (!sealed.ok) return refusedRegistration("refused-metamodel-invalid", sealed.diagnostics, warnings);
  const kept = await persist(config, sealed.value);
  if (!kept.ok) return refusedRegistration("refused-integrity-mismatch", kept.diagnostics, warnings);
  return accept(kept.value, false);
}

const refusedRead = <Status extends string>(status: Status, diagnostics: readonly MetamodelDiagnostic[]) =>
  Object.freeze({ ok: false as const, status, diagnostics });

/** The record a lookup names, re-validated; with a digest, only if it is the digest of that record. */
async function resolve(config: Config, lookup: Lookup): Promise<ResolveTemplateResult> {
  const booted = await bootstrapped(config);
  if (!booted.ok) return refusedRead("refused-integrity-mismatch", booted.diagnostics);
  const found = await fetchRecord(config, lookup);
  if (!found.ok) return refusedRead("refused-integrity-mismatch", found.diagnostics);
  const who: Who = { lineage: lookup.lineage, subject: lookup.templateId };
  if (found.value === null) {
    const absent = { code: NOT_REGISTERED, path: "lookup", expected: "name a registered template version" };
    return refusedRead("not-found", Object.freeze([diagnose(absent, who)]));
  }
  if (lookup.templateDigestSha256 !== undefined && lookup.templateDigestSha256 !== found.value.templateDigestSha256) {
    const expected = "be the digest of the registered template version";
    return refusedRead("refused-integrity-mismatch", integrity("lookup.templateDigestSha256", expected, who));
  }
  return Object.freeze({ ok: true, status: "found", record: found.value });
}

async function list(config: Config, filter: Filter): Promise<ListTemplatesResult> {
  const booted = await bootstrapped(config);
  if (!booted.ok) return refusedRead("refused-integrity-mismatch", booted.diagnostics);
  const records = await listed(config, filter);
  if (!records.ok) return refusedRead("refused-integrity-mismatch", records.diagnostics);
  return Object.freeze({ ok: true, status: "ok", records: records.value });
}

/**
 * A registry over the configured storage, or over an isolated in-memory one. Each method reads its input when it
 * is called, once, and the operations of one store then run one at a time: a registration checks the registry and
 * writes to it with nothing of this store in between. No method throws or rejects.
 */
export function createLineageRegistryStore(options?: unknown): LineageRegistryStore {
  const config = admitOptions(options);
  let last: Promise<unknown> = Promise.resolve();
  const operate = <Value, Result>(
    entered: Entered<Value>,
    run: (config: Config, value: Value) => Promise<Result>,
    refused: (diagnostics: readonly MetamodelDiagnostic[]) => Result,
  ): Promise<Result> => {
    if (!config.ok) return Promise.resolve(refused(config.diagnostics));
    if (!entered.ok) return Promise.resolve(refused(entered.diagnostics));
    // The last line of an operation: its steps are total by construction, and whatever still failed is a refusal.
    const failed = (): Result => refused(integrity("registry", "answer without failure"));
    const turn = last.then(() => run(config.value, entered.value)).catch(failed);
    last = turn;
    return turn;
  };
  const invalid = (diagnostics: readonly MetamodelDiagnostic[]) =>
    refusedRead("refused-metamodel-invalid", diagnostics);
  const store: LineageRegistryStore = Object.freeze({
    bootstrapKey: ARCHI_V1_BOOTSTRAP_KEY,
    ensureBootstrapped: () =>
      operate<null, OpenLineageRegistryResult>({ ok: true, value: null }, async (admitted) => {
        const booted = await bootstrapped(admitted);
        if (!booted.ok) return refusedRead("refused-integrity-mismatch", booted.diagnostics);
        return Object.freeze({ ok: true, status: "opened", store });
      }, invalid),
    registerTemplateVersion: (input: unknown) =>
      operate<Registration, RegisterTemplateVersionResult>(admitRegistration(input), register, (diagnostics) =>
        refusedRegistration("refused-metamodel-invalid", diagnostics)),
    resolveTemplateVersion: (lookup: unknown) =>
      operate<Lookup, ResolveTemplateResult>(
        enter("lookup", () => readClosed<Lookup>(LOOKUP, lookup, "lookup")),
        resolve,
        invalid,
      ),
    listTemplates: (filter?: unknown) =>
      operate<Filter, ListTemplatesResult>(enter("filter", () => readFilter(filter)), list, invalid),
  });
  return store;
}

/** Opens a registry and seeds or verifies archi@1 at once. Never throws or rejects. */
export function openLineageRegistryStore(options?: unknown): Promise<OpenLineageRegistryResult> {
  return createLineageRegistryStore(options).ensureBootstrapped();
}

/**
 * An isolated in-memory storage. It keeps the rows the row entry admits, hands out copies, and never throws: a
 * key or a filter that is not one answers as no row, and a row that is not one is not stored.
 */
export function createInMemoryLineageRegistryStorage(): LineageRegistryStoragePort {
  const rows = new Map<string, Row>();
  const copyOf = (row: Row): LineageRegistryStoredRow =>
    Object.freeze({ ...row.columns, pinnedRawBytes: row.bytes.slice() });
  return Object.freeze({
    getRow(key: unknown): LineageRegistryStoredRow | null {
      const asked = orNull(() => readClosed<LineageRegistryKey>(record(KEY_MEMBERS), key, "key"));
      const row = asked === null ? undefined : rows.get(keyTextOf(asked));
      return row === undefined ? null : copyOf(row);
    },
    putRow(row: unknown): void {
      const admitted = orNull(() => admitRow(row, "row", {}));
      if (admitted !== null) rows.set(keyTextOf(admitted.columns), admitted);
    },
    listRows(filter?: unknown): readonly LineageRegistryStoredRow[] {
      const asked = orNull(() => readFilter(filter));
      if (asked === null) return Object.freeze([]);
      const selected = ({ columns }: Row): boolean =>
        (asked.lineage ?? columns.lineage) === columns.lineage &&
        (asked.templateId ?? columns.templateId) === columns.templateId;
      return Object.freeze([...rows.values()].filter(selected).map(copyOf));
    },
  });
}

/**
 * Compile-time proof that nothing past an entry takes a value no entry produced. Never called. Each directive is
 * consumed by the type error of the line under it: the build fails on a directive no error consumes, and the
 * suite checks that, without the directives, exactly these lines fail to compile.
 */
function brandsAreRequired(
  raw: {
    readonly row: LineageRegistryStoredRow;
    readonly record: LineageRegistryRecord;
    readonly envelope: H2AWireMandateEnvelope;
    readonly mandate: H2AMandateEnvelope;
    readonly request: RegisterTemplateVersionInput;
    readonly lookup: LineageRegistryLookupInput;
    readonly filter: ListTemplatesFilter;
    readonly options: LineageRegistryOptions;
    readonly storage: LineageRegistryStoragePort;
    readonly data: PlainRecord;
    readonly instant: { readonly iso: string; readonly ms: number };
    readonly source: { readonly text: string; readonly bytes: Uint8Array };
    readonly accepted: Extract<MetamodelValidationResult, { readonly status: "accepted" }>;
  },
  admitted: {
    readonly config: Config;
    readonly trust: Trust;
    readonly signed: SignedEnvelope;
    readonly mandate: Mandate;
    readonly request: Registration;
    readonly row: Row;
    readonly source: Source;
    readonly accepted: Accepted;
    readonly derived: Derived;
    readonly sealed: Sealed;
    readonly now: Instant;
  },
): void {
  const now = (): Instant => admitted.now;
  // @ts-expect-error a stored row that did not cross the row entry is not hydrated
  hydrate(raw.row, "storedRow");
  // @ts-expect-error nor is a value shaped like an admitted row: the brand cannot be forged
  hydrate({ columns: raw.row, bytes: raw.row.pinnedRawBytes }, "storedRow");
  // @ts-expect-error a row sealed for writing is not a row read from storage
  hydrate(admitted.sealed, "storedRow");
  // @ts-expect-error a row is written only once sealed
  void persist(admitted.config, raw.row);
  // @ts-expect-error not even an admitted row: what is written is derived, never copied from a read
  void persist(admitted.config, admitted.row);
  // @ts-expect-error a storage port that did not cross the options entry is not written to
  void persist({ storage: raw.storage, trust: admitted.trust }, admitted.sealed);
  // @ts-expect-error a request that did not cross the registration entry is not registered
  void register(admitted.config, raw.request);
  // @ts-expect-error options are not a registry configuration
  void register(raw.options, admitted.request);
  // @ts-expect-error a lookup that did not cross its entry resolves nothing
  void resolve(admitted.config, raw.lookup);
  // @ts-expect-error nor does a filter that did not cross its entry list anything
  void list(admitted.config, raw.filter);
  // @ts-expect-error nor can storage listing run on an unbranded filter
  void listed(admitted.config, raw.filter);
  // @ts-expect-error options cannot be read as a captured trust clock
  readNow(raw.options);
  // @ts-expect-error a storage row that did not cross the row entry is not fetched by its own key
  void fetchRecord(raw.options, raw.row);
  // @ts-expect-error an envelope that did not cross the closed schema is not verified
  verifiedMandate(raw.envelope, admitted.trust, now);
  // @ts-expect-error a trust root and a clock that were not captured verify nothing
  verifiedMandate(admitted.signed, raw.options, now);
  // @ts-expect-error time is an instant read from the clock, not a value shaped like one
  verifiedMandate(admitted.signed, admitted.trust, () => raw.instant);
  // @ts-expect-error an envelope that did not cross the closed schema authorizes nothing
  authorize("track", "sentropic.track", raw.envelope, admitted.trust, now, "request");
  // @ts-expect-error a mandate projection that was not verified seals no row
  seal(admitted.source, admitted.derived, raw.mandate, admitted.now, admitted.request);
  // @ts-expect-error columns that were not derived from the pinned bytes seal no row
  seal(admitted.source, raw.row, admitted.mandate, admitted.now, admitted.request);
  // @ts-expect-error a text that did not cross the source entry reaches no gate
  gate(raw.source, {});
  // @ts-expect-error an answer the Lot 0.2 gate did not give here derives no column
  derive(admitted.source, raw.accepted, "request.template", SYNTAX);
  // @ts-expect-error a record that was not read back and re-validated is no registered record
  registered(raw.record, true);
  // @ts-expect-error data no entry read is checked against no closed schema
  admitData(LOOKUP, raw.data, "lookup", SYNTAX);
  // @ts-expect-error the brand cannot be forged: a value shaped like an instant is not one
  const forged: Instant = raw.instant;
  void [forged, admitted.accepted];
}
