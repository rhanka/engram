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

function mandateBrandsAreRequired(
  raw: {
    readonly envelope: H2AWireMandateEnvelope;
    readonly options: LineageRegistryOptions;
    readonly data: PlainRecord;
    readonly instant: { readonly iso: string; readonly ms: number };
  },
  admitted: {
    readonly trust: Trust;
    readonly signed: SignedEnvelope;
    readonly now: Instant;
  },
): void {
  const now = (): Instant => admitted.now;
  // @ts-expect-error an envelope that did not cross the closed schema is not verified
  verifiedMandate(raw.envelope, admitted.trust, now);
  // @ts-expect-error a trust root and a clock that were not captured verify nothing
  verifiedMandate(admitted.signed, raw.options, now);
  // @ts-expect-error time is an instant read from the clock, not a value shaped like one
  verifiedMandate(admitted.signed, admitted.trust, () => raw.instant);
  // @ts-expect-error an envelope that did not cross the closed schema authorizes nothing
  authorize("track", "sentropic.track", raw.envelope, admitted.trust, now, "request");
  // @ts-expect-error options cannot be read as a captured trust clock
  readNow(raw.options);
  // @ts-expect-error data no entry read is checked against no closed schema
  admitData(LOOKUP, raw.data, "lookup", SYNTAX);
  // @ts-expect-error the brand cannot be forged: a value shaped like an instant is not one
  const forged: Instant = raw.instant;
  void forged;
}
