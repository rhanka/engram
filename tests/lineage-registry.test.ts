import frozenArchiRow from "./fixtures/archi-1.0.0-locked-row.json";
import { archiBootstrapRecord0xy } from "../src/lineage-registry/archi-bootstrap.js";
import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as rootApi from "../src/index.js";
import * as registryApi from "../src/lineage-registry/store.js";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  ARCHI_V1_BOOTSTRAP_RECORD,
  LINEAGE_REGISTRATION_RIGHTS,
  LINEAGE_REGISTRY_PORT_VERSION,
  LINEAGE_SOLE_AUTHOR_PROVIDER,
  createInMemoryLineageRegistryStorage,
  createLineageRegistryStore,
  openLineageRegistryStore,
  verifySignedH2AMandate,
  type H2AWireMandateEnvelope,
  type LineageRegistryKey,
  type LineageRegistryStoragePort,
  type LineageRegistryStore,
  type LineageRegistryStoredRow,
  type ListTemplatesFilter,
} from "../src/lineage-registry/store.js";
import type { Sha256Digest } from "../src/metamodel-contracts.js";
import type { MetamodelTemplateDocument } from "../src/metamodel/types.js";
import {
  ARCHI1_DECLARATION,
  ARCHI_V1,
  ARCHI_V1_PIN,
  RECORD_ARCHI_V1,
} from "../src/ontology-guardian/archi-profile.js";
import type { MappingFile } from "../src/ontology-guardian/types.js";

/*
 * Time in this suite is the fixed clock below and nothing else. `NOW` is deliberately far from any real date: the
 * suite gives the same results whatever the wall clock reads, which the tests of the clock prove by moving it.
 */
const NOW = "2024-03-01T12:00:00.000Z";
const A_MILLISECOND_LATER = "2024-03-01T12:00:00.001Z";
const A_MILLISECOND_EARLIER = "2024-03-01T11:59:59.999Z";
const TOMORROW = "2024-03-02T12:00:00.000Z";

const SYNTAX = "MM_SYNTAX_NON_PLAIN_OBJECT";
const PROTO_KEY = "MM_SYNTAX_FORBIDDEN_PROTO_KEY";
const IDENTITY = "MM_IDENTITY_MISSING_REQUIRED";
const NOT_SEMVER = "MM_VERSION_NOT_EXACT_SEMVER";
const MANDATE = "MM_AUTH_MANDATE_MISSING_OR_INVALID";
const SOLE_AUTHOR = "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION";
const INTEGRITY = "MM_DIGEST_MISMATCH";
const NOT_REGISTERED = "MM_COMPOSE_TARGET_NOT_REGISTERED";

/** Independent RFC 8785 serialisation of the JSON the suite builds: strings, integers, booleans, null. */
function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const members = Object.entries(value).filter(([, member]) => member !== undefined);
  members.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${jcs(member)}`).join(",")}}`;
}

const sha256 = (bytes: string | Uint8Array): Sha256Digest =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** The semantic projection of a template, as Spec 0 §2.4 states it, written out here independently. */
function semanticProjection(value: unknown, path: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item, index) => semanticProjection(item, [...path, String(index)]));
  if (value === null || typeof value !== "object") return value;
  const kept = Object.entries(value).filter(([name]) => {
    const excludedRoot = ["sourcePath", "profile_hash", "presentation", "presentation_hash"];
    if (path.length === 0 && excludedRoot.includes(name)) return false;
    return !(path.length === 2 && path[0] === "node_types" && name === "visual_encoding");
  });
  return Object.fromEntries(kept.map(([name, member]) => [name, semanticProjection(member, [...path, name])]));
}
const templateDigestOf = (template: unknown): Sha256Digest => sha256(jcs(semanticProjection(template)));

type Refused = { readonly diagnostics?: ReadonlyArray<{ readonly code: string; readonly path: string }> };
/** The refusals of a result as `code@path`, in order: what every negative vector asserts, exactly. */
const sites = (result: unknown): string[] =>
  ((result as Refused).diagnostics ?? []).map((found) => `${found.code}@${found.path}`);

interface Signer {
  readonly keyId: string;
  readonly instance: string;
  readonly publicKeyPem: string;
  readonly privateKeyPem: string;
}

function signer(keyId: string, instance: string): Signer {
  const pair = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { keyId, instance, publicKeyPem: pair.publicKey, privateKeyPem: pair.privateKey };
}

/** Keys generated for the suite. No key of any real system is read. */
const PRINCIPAL = signer("key:principal", "h2a:principal");
const COSIGNER = signer("key:cosigner", "h2a:principal");
const EXECUTIF = signer("key:executif", "h2a:executif");
const REVOKED = signer("key:revoked", "h2a:principal");
const BOUND_ELSEWHERE = signer("key:bound-elsewhere", "h2a:principal");
const STRANGER = signer("key:stranger", "h2a:principal");

/** Flips one bit inside the 32-byte Ed25519 public key material of an SPKI PEM while keeping valid DER. */
function flipSpkiPublicKeyBit(pem: string): string {
  const der = Buffer.from(createPublicKey(pem).export({ type: "spki", format: "der" }));
  der[der.length - 1] = der[der.length - 1]! ^ 0x01;
  return `-----BEGIN PUBLIC KEY-----\n${der.toString("base64")}\n-----END PUBLIC KEY-----\n`;
}

const RSA_PUBLIC_PEM = generateKeyPairSync("rsa", {
  modulusLength: 1024,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
}).publicKey;

type KeyTable = Readonly<Record<string, unknown>>;
const KEY_TABLE: KeyTable = {
  [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem },
  [COSIGNER.keyId]: { publicKeyPem: COSIGNER.publicKeyPem, instance: PRINCIPAL.instance },
  [EXECUTIF.keyId]: { publicKeyPem: EXECUTIF.publicKeyPem, instance: EXECUTIF.instance },
  [REVOKED.keyId]: { publicKeyPem: REVOKED.publicKeyPem, revoked: true },
  [BOUND_ELSEWHERE.keyId]: { publicKeyPem: BOUND_ELSEWHERE.publicKeyPem, instance: "h2a:someone-else" },
};
const trustRootOf = (table: KeyTable) => ({
  resolvePublicKey: (keyId: string) => (Object.hasOwn(table, keyId) ? table[keyId] : null),
});
const TRUST_ROOT = trustRootOf(KEY_TABLE);
const fixedClock = (iso: string = NOW) => ({ now: () => iso });

type Loose = Record<string, unknown>;
interface EnvelopeParts {
  readonly by?: Signer;
  readonly role?: string;
  readonly rights?: readonly string[];
  readonly expiresAt?: string;
  readonly mandatedRole?: string;
  /** Changes the envelope before it is signed: the signature covers the change. */
  readonly signedWith?: (envelope: Loose) => void;
}

/** The part of an envelope h2a signs: everything but `signatures`. */
function unsignedEnvelope(parts: EnvelopeParts = {}): Loose {
  const by = parts.by ?? PRINCIPAL;
  const envelope: Loose = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "env:mandate:1",
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: by.instance, role: parts.role ?? "PRINCIPAL", scope: "scope:workspace" },
    body: {
      kind: "MANDATE",
      id: "mandate:1",
      instance: "track:publisher",
      role: parts.mandatedRole ?? "AGENTS",
      scope: "scope:workspace",
      rights: [...(parts.rights ?? [LINEAGE_REGISTRATION_RIGHTS.track])],
      ...(parts.expiresAt === undefined ? {} : { expiresAt: parts.expiresAt }),
    },
  };
  parts.signedWith?.(envelope);
  return envelope;
}

const signatureOf = (unsigned: Loose, by: Signer): string =>
  sign(null, Buffer.from(jcs(unsigned), "utf8"), by.privateKeyPem).toString("base64");

/** A signed mandate envelope and the digest of its signed bytes, both computed here, not by the registry. */
function signedMandate(parts: EnvelopeParts = {}, ...cosigners: readonly Signer[]) {
  const unsigned = unsignedEnvelope(parts);
  const signers = [parts.by ?? PRINCIPAL, ...cosigners];
  const signatures = signers.map((by) => ({ by: by.keyId, alg: "ed25519", value: signatureOf(unsigned, by) }));
  return {
    wireEnvelope: { ...unsigned, signatures } as unknown as H2AWireMandateEnvelope,
    envelopeDigest: sha256(jcs(unsigned)),
  };
}

/** A copy of a signed envelope changed after it was signed: the signature no longer covers it. */
function tampered(envelope: H2AWireMandateEnvelope, change: (copy: Loose) => void): H2AWireMandateEnvelope {
  const copy = structuredClone(envelope) as unknown as Loose;
  change(copy);
  return copy as unknown as H2AWireMandateEnvelope;
}

const TRACK_MANDATE = signedMandate({ expiresAt: TOMORROW });
const H2A_MANDATE = signedMandate({
  by: EXECUTIF,
  role: "EXECUTIF",
  rights: [LINEAGE_REGISTRATION_RIGHTS.h2a],
});

const TRACK_ID = "sentropic.agile-product";
function trackTemplate(version = "1.0.0"): MetamodelTemplateDocument {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "track",
    id: TRACK_ID,
    version,
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      WorkItem: {
        definition: "Trackable unit of product work.",
        id_prefix: "WI",
        aliases: ["work-item"],
        attributes: {
          title: { kind: "string", required: true, minLength: 1, maxLength: 160 },
          rank: { kind: "integer", required: true, min: 0, max: 3 },
        },
        state_machines: {
          realization: {
            states: ["to-do", "in-progress", "closed"],
            initial_state: "to-do",
            terminal_states: ["closed"],
            transitions: [
              { from: ["to-do"], to: ["in-progress"], authority: "author" },
              { from: ["in-progress"], to: ["closed"], authority: "mandated-act" },
            ],
          },
        },
        visual_encoding: { shape: "box", fill: "solid", border: "normal", color_hex: "#2B6CB0" },
      },
      RiskEntry: {
        definition: "Tracked project risk.",
        id_prefix: "RSK",
        attributes: { severity: { kind: "enum", values: ["low", "medium", "high"] } },
      },
    },
    relation_types: {
      depends_on: {
        description: "Ordering dependency between work items.",
        source_types: ["WorkItem"],
        target_types: ["WorkItem"],
        cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: "many" } },
      },
    },
    domain_policies: {
      levels: [
        { id: "milestone", rank: 0 },
        { id: "deliverable", rank: 1 },
      ],
      autonomy_policy: { actor_classes: ["human", "agent"], max_autonomous_create_rank: 1 },
    },
    file_projections: {
      pr_slice: {
        kind: "track-pr-slice",
        content_mode: "both",
        root_dir: ".track",
        event_journal: {
          relative_path_template: ".track/events.jsonl",
          format: "track-events-jsonl/v1",
          forbid_header_lines: true,
          aggregates: ["item", "risk"],
          event_types: ["item.created", "risk.recorded"],
          order_by: ["stream_seq"],
          frame_integrity: "positional-prevhash-and-aggregate-seq",
          envelope_contract: {
            core_fields: ["id", "type", "aggregate", "aggregateId", "at", "by", "payload"],
            optional_core_fields: ["prov", "clientToken", "cmdId", "cmd"],
            frame_fields: ["seq", "prevHash", "contentHash"],
          },
        },
        head_anchor: { relative_path_template: ".track/head.json", format: "track-head/v1" },
        state_snapshot: {
          relative_path_template: ".track/snapshot.json",
          schema: "track.state-snapshot/v1",
          include_collections: ["items"],
          status_vocabulary: ["to-do", "in-progress", "closed"],
          stage_vocabulary: ["to-do", "in-progress", "closed"],
          remaining_work_realizations: ["to-do", "in-progress"],
        },
        link_fingerprint_sidecar: {
          relative_path_template: ".track/engram-link.json",
          schema: "engram.track-pr-link-fingerprint/v1",
          hash_algorithm: "sha256-rfc8785",
        },
      },
    },
  };
}

function h2aTemplate(): MetamodelTemplateDocument {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "h2a",
    id: "sentropic.h2a-roles-and-activities",
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      H2aRole: {
        definition: "Governed H2A authority role.",
        id_prefix: "HRL",
        attributes: { role_code: { kind: "string", required: true, minLength: 2, maxLength: 64 } },
      },
    },
    file_projections: {
      harness_overlay: {
        kind: "h2a-harness-overlay",
        root_dir: ".h2a",
        relative_path_template: ".h2a/overlay.json",
        precedence: "tighten-only",
        format: "json",
        include_node_types: ["H2aRole"],
        order_by: ["entity_id"],
        projected_fields: ["role_code"],
      },
    },
  };
}

function archi2Template(): MetamodelTemplateDocument {
  const named = { name: { kind: "string" as const, required: true, minLength: 1, maxLength: 200 } };
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "archi",
    id: "archi",
    version: "2.0.0",
    default_language: "en",
    parent_pin: ARCHI_V1_PIN,
    composed_lineage_pins: [],
    node_types: {
      ...Object.fromEntries(
        ARCHI_V1.declaration.entityTypes.map((entity) => [
          entity.id,
          { definition: `Legacy archi@1 entity ${entity.label}`, attributes: named },
        ]),
      ),
      capability: {
        definition: "Architectural capability introduced in archi@2.",
        id_prefix: "CAP",
        attributes: named,
      },
    },
  };
}

const ARCHI_V1_SHA256: Sha256Digest = `sha256:${ARCHI_V1_PIN.contentDigest}`;
/** An engram-authored bridge that pins archi@1 and names one of its types as a relation endpoint. */
function bridgeTemplate(change: (template: Loose) => void = () => undefined): MetamodelTemplateDocument {
  const template: Loose = {
    metamodel_version: "engram.metamodel/v1",
    lineage: "engram",
    id: "track-archi2-bridge",
    version: "1.0.0",
    composed_lineage_pins: [
      {
        importAlias: "archi_v1",
        lineage: "archi",
        templateId: "archi",
        templateVersion: "1.0.0",
        templateDigestSha256: ARCHI_V1_SHA256,
      },
    ],
    registries: {
      bridge_notes: {
        source: "registries/notes.csv",
        id_column: "id",
        label_column: "label",
        node_type: "BridgeNote",
      },
    },
    node_types: {
      BridgeNote: {
        definition: "A note on an architecture asset.",
        id_prefix: "BN",
        registry: "bridge_notes",
      },
    },
    relation_types: {
      annotates: {
        description: "A note annotates an actor.",
        source_types: ["BridgeNote"],
        target_types: ["archi_v1:actor"],
      },
    },
  };
  change(template);
  return template as unknown as MetamodelTemplateDocument;
}

const PROVENANCE = {
  sourceRepo: "h2a",
  sourcePath: "packages/track/src/ontology/templates/t.yaml",
  sourceRevision: "rev-1",
};
const TRACK_KEY: LineageRegistryKey = { lineage: "track", templateId: TRACK_ID, templateVersion: "1.0.0" };
const BRIDGE_KEY: LineageRegistryKey = {
  lineage: "engram",
  templateId: "track-archi2-bridge",
  templateVersion: "1.0.0",
};

/** A registration by Track of a track template, valid as it stands: each negative vector changes one thing. */
const trackRequest = (template: unknown = trackTemplate(), more: Loose = {}): Loose => ({
  template,
  callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.track,
  provenance: PROVENANCE,
  originTxId: "tx:track:1",
  ...TRACK_MANDATE,
  ...more,
});

/** A registration by engram of one of its own templates. */
const engramRequest = (template: unknown, more: Loose = {}): Loose => ({
  template,
  callerProvider: "engram",
  provenance: { sourceRepo: "engram", sourcePath: "profiles/bridge.yaml", sourceRevision: "rev-9" },
  originTxId: "tx:engram:1",
  ...more,
});

const keyTextOf = (key: LineageRegistryKey): string => `${key.lineage}|${key.templateId}|${key.templateVersion}`;

/**
 * A storage the suite can look into and corrupt: a table of rows it hands out as they are, never checked. It
 * counts every call, and `answers` replaces what a method returns.
 */
function tableStorage() {
  const rows = new Map<string, LineageRegistryStoredRow>();
  const calls = { getRow: 0, putRow: 0, listRows: 0 };
  const answers: {
    getRow?: (key: LineageRegistryKey) => unknown;
    putRow?: (row: LineageRegistryStoredRow) => unknown;
    listRows?: (filter?: ListTemplatesFilter) => unknown;
  } = {};
  const storage: LineageRegistryStoragePort = {
    getRow(key) {
      calls.getRow += 1;
      if (answers.getRow !== undefined) return answers.getRow(key) as LineageRegistryStoredRow | null;
      return rows.get(keyTextOf(key)) ?? null;
    },
    putRow(row) {
      calls.putRow += 1;
      if (answers.putRow !== undefined) {
        answers.putRow(row);
        return;
      }
      rows.set(keyTextOf(row), row);
    },
    listRows(filter) {
      calls.listRows += 1;
      if (answers.listRows !== undefined) return answers.listRows(filter) as readonly LineageRegistryStoredRow[];
      return [...rows.values()].filter(
        (row) =>
          (filter?.lineage === undefined || row.lineage === filter.lineage) &&
          (filter?.templateId === undefined || row.templateId === filter.templateId),
      );
    },
  };
  /** Replaces the row of a key by a changed copy of it. The copy is a plain object: nothing of it is frozen. */
  const corrupt = (key: LineageRegistryKey, change: (row: Loose) => void): void => {
    const row = { ...rows.get(keyTextOf(key))! } as Loose;
    change(row);
    rows.set(keyTextOf(key), row as unknown as LineageRegistryStoredRow);
  };
  return { storage, rows, calls, answers, corrupt };
}

type Table = ReturnType<typeof tableStorage>;

async function opened(options: Loose = {}): Promise<LineageRegistryStore> {
  const result = await openLineageRegistryStore({ clock: fixedClock(), trustRoot: TRUST_ROOT, ...options });
  if (!result.ok) throw new Error(`the registry did not open: ${sites(result).join(", ")}`);
  return result.store;
}

/** A registry over a table the test may corrupt, holding archi@1, the track template and the bridge. */
async function populated(): Promise<{ readonly store: LineageRegistryStore; readonly table: Table }> {
  const table = tableStorage();
  const store = await opened({ storage: table.storage });
  for (const request of [trackRequest(), engramRequest(bridgeTemplate())]) {
    const registered = await store.registerTemplateVersion(request);
    if (registered.status !== "accepted") throw new Error(`fixture not registered: ${sites(registered).join(", ")}`);
  }
  return { store, table };
}

/** Counts every trap a value answers, and forwards each to the value. */
function counting<Target extends object>(target: Target) {
  const traps: Record<string, number> = {};
  const count = (name: string): void => {
    traps[name] = (traps[name] ?? 0) + 1;
  };
  const proxy = new Proxy(target, {
    get: (object, key, receiver) => (count("get"), count(`get:${String(key)}`), Reflect.get(object, key, receiver)),
    has: (object, key) => (count("has"), Reflect.has(object, key)),
    ownKeys: (object) => (count("ownKeys"), Reflect.ownKeys(object)),
    getPrototypeOf: (object) => (count("getPrototypeOf"), Reflect.getPrototypeOf(object)),
    getOwnPropertyDescriptor: (object, key) => (
      count("getOwnPropertyDescriptor"),
      count(`descriptor:${String(key)}`),
      Reflect.getOwnPropertyDescriptor(object, key)
    ),
  });
  return { proxy, traps };
}

function revokedProxy(target: object = {}): object {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
}

/** A proxy every trap of which throws. */
const throwingProxy = (target: object = {}): object =>
  new Proxy(target, {
    get: () => { throw new Error("trap:get"); },
    has: () => { throw new Error("trap:has"); },
    ownKeys: () => { throw new Error("trap:ownKeys"); },
    getPrototypeOf: () => { throw new Error("trap:getPrototypeOf"); },
    getOwnPropertyDescriptor: () => { throw new Error("trap:getOwnPropertyDescriptor"); },
  });

/** Builds a valid v2 template that renames `RiskEntry` -> `HazardEntry` with a pinned `MappingFile`. */
function trackV2WithRename(parentDigest: Sha256Digest) {
  const parentContentDigest = parentDigest.slice("sha256:".length);
  const mappingContentDigest = createHash("sha256").update("map:risk-to-hazard:2.0.0").digest("hex");
  const mappingFile: MappingFile = {
    mappingId: "track-agile-v1-to-v2",
    version: "2.0.0",
    contentDigest: mappingContentDigest,
    entries: [{ kind: "rename", from: "node_types.RiskEntry", to: "node_types.HazardEntry" }],
  };
  const base = trackTemplate("2.0.0") as unknown as Loose;
  const nodeTypes = { ...(base.node_types as Loose) };
  const risk = nodeTypes.RiskEntry as Loose;
  delete nodeTypes.RiskEntry;
  nodeTypes.HazardEntry = { ...risk, aliases: ["RiskEntry"], id_prefix: "HZD" };
  const doc = {
    ...base,
    parent_pin: { id: TRACK_ID, version: "1.1.0", contentDigest: parentContentDigest },
    mapping_pin: { id: mappingFile.mappingId, version: mappingFile.version, contentDigest: mappingFile.contentDigest },
    node_types: nodeTypes,
  };
  return { doc, mappingFile };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("lineage registry (Lot 0.4)", () => {
  it("the registry starts with archi@1 locked against any write and accepts a distinct archi@2", async () => {
    const table = tableStorage();
    const store = await opened({ storage: table.storage });

    // archi@1 is there from the start, and is the pinned declaration and nothing else.
    const archi1 = await store.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
    expect(archi1).toMatchObject({ ok: true, status: "found" });
    if (!archi1.ok) return;
    const declaration = jcs(ARCHI1_DECLARATION);
    expect(textOf(archi1.record.pinnedRawBytes)).toBe(declaration);
    expect(archi1.record).toMatchObject({
      lineage: "archi",
      templateId: "archi",
      templateVersion: "1.0.0",
      metamodelVersion: "engram.metamodel/legacy-v0",
      locked: true,
      rawSha256: sha256(declaration),
      templateDigestSha256: ARCHI_V1_SHA256,
      pinsDigest: `sha256:${RECORD_ARCHI_V1.digests!.pinsDigest}`,
      mappingDigestSha256: null,
      parentPin: null,
      mappingPin: null,
      composedLineagePins: [],
      writerMandate: null,
      document: null,
      templateEnvelope: { ...ARCHI_V1_BOOTSTRAP_KEY, templateDigestSha256: ARCHI_V1_SHA256 },
    });
    expect(archi1.record.rawSha256).toBe(`sha256:${ARCHI_V1.artifactDigest}`);
    expect(archi1.record.nodeTypeIds).toEqual([
      "actor", "system", "repo", "package", "component", "runtime", "service", "api", "store", "artifact", "host",
    ]);
    expect(archi1.record.bundleDigest).toBe(`sha256:${JSON.parse(archi1.record.pinnedBundleJson).digest}`);
    const { templateEnvelope: _envelope, document: _document, ...stored } = archi1.record;
    expect(stored).toEqual(ARCHI_V1_BOOTSTRAP_RECORD);
    expect(table.calls.putRow).toBe(1);

    // No write reaches it: not by its sole author, not as text, not under a mandate, not by anyone else.
    const rewrite = { ...archi2Template(), version: "1.0.0", parent_pin: undefined };
    const attempts: Loose[] = [
      engramRequest(rewrite),
      engramRequest(JSON.stringify(rewrite)),
      engramRequest(rewrite, TRACK_MANDATE),
      engramRequest(rewrite, { callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.track }),
      engramRequest(rewrite, { callerProvider: undefined }),
    ];
    for (const attempt of attempts) {
      const refused = await store.registerTemplateVersion(attempt);
      expect(refused.status).toBe("refused-metamodel-invalid");
      expect(sites(refused)).toEqual([`${SOLE_AUTHOR}@version`]);
    }
    expect(table.calls.putRow).toBe(1);

    // archi@2 is another version of the same template: engram registers it, and archi@1 does not move.
    const archi2 = await store.registerTemplateVersion(engramRequest(archi2Template()));
    expect(archi2).toMatchObject({ status: "accepted", changeClass: "major", idempotent: false });
    if (archi2.status !== "accepted") return;
    expect(archi2.record).toMatchObject({
      lineage: "archi",
      templateId: "archi",
      templateVersion: "2.0.0",
      metamodelVersion: "engram.metamodel/v1",
      locked: false,
      parentPin: ARCHI_V1_PIN,
      writerMandate: null,
      registeredAtIso: NOW,
      templateDigestSha256: templateDigestOf(archi2Template()),
    });
    expect(table.calls.putRow).toBe(2);
    const after = await store.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
    expect(after.ok && textOf(after.record.pinnedRawBytes)).toBe(declaration);
    expect(after.ok && after.record.locked).toBe(true);
    const listed = await store.listTemplates({ lineage: "archi" });
    expect(listed.ok && listed.records.map((record) => record.templateVersion)).toEqual(["1.0.0", "2.0.0"]);

    // The archi lineage is engram's alone: one defect per vector.
    const another = { ...archi2Template(), version: "2.1.0" };
    const notEngram = await store.registerTemplateVersion(
      engramRequest(another, { callerProvider: "sentropic.track" }),
    );
    expect(sites(notEngram)).toEqual([`${SOLE_AUTHOR}@request.callerProvider`]);
    const unattributed = await store.registerTemplateVersion(engramRequest(another, { callerProvider: undefined }));
    expect(sites(unattributed)).toEqual([`${SOLE_AUTHOR}@request.callerProvider`]);
    const underMandate = await store.registerTemplateVersion(engramRequest(another, TRACK_MANDATE));
    expect(sites(underMandate)).toEqual([`${SOLE_AUTHOR}@request.wireEnvelope`]);
    expect(table.calls.putRow).toBe(2);
  });

  it(
    "a signed mandate with the matching registration right registers a track or an h2a template, and a bare " +
      "mandate id, an expired or tampered signature, a session-only right or a cross-author write is refused",
    async () => {
      const table = tableStorage();
      const store = await opened({ storage: table.storage });

      // Track registers a track template under a mandate a PRINCIPAL signed, with no engram code about Track.
      const track = await store.registerTemplateVersion(trackRequest());
      expect(track).toMatchObject({ status: "accepted", changeClass: "initial", idempotent: false });
      if (track.status !== "accepted") return;
      expect(track.record.writerMandate).toEqual({
        mandateId: "mandate:1",
        instance: "track:publisher",
        role: "PRINCIPAL",
        scope: "scope:workspace",
        rights: ["engram:register-template:track"],
        expiresAt: TOMORROW,
        envelopeDigest: TRACK_MANDATE.envelopeDigest,
        signatures: TRACK_MANDATE.wireEnvelope.signatures,
      });
      expect(track.record).toMatchObject({ lineage: "track", registeredAtIso: NOW, provenance: PROVENANCE });

      // h2a registers an h2a template under a mandate an EXECUTIF signed, with a key bound to that instance.
      const h2aRequest: Loose = {
        template: h2aTemplate(),
        callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.h2a,
        provenance: PROVENANCE,
        originTxId: "tx:h2a:1",
        ...H2A_MANDATE,
      };
      const h2a = await store.registerTemplateVersion(h2aRequest);
      expect(h2a).toMatchObject({ status: "accepted", changeClass: "initial" });
      expect(h2a.status === "accepted" && h2a.record.writerMandate).toMatchObject({
        role: "EXECUTIF",
        rights: ["engram:register-template:h2a"],
      });
      expect(table.calls.putRow).toBe(3);

      const next = {
        ...trackTemplate("1.0.1"),
        parent_pin: { id: TRACK_ID, version: "1.0.0", contentDigest: "0".repeat(64) },
      };
      const { wireEnvelope } = TRACK_MANDATE;
      const flipped = Buffer.from(wireEnvelope.signatures[0]!.value, "base64");
      flipped[10] = flipped[10]! ^ 0x01;
      const badSigWire = tampered(wireEnvelope, (copy) => {
        (copy.signatures as Loose[])[0]!.value = flipped.toString("base64");
      });
      const refusals: ReadonlyArray<readonly [string, Loose, string]> = [
        [
          "a bare mandate id",
          trackRequest(next, { wireEnvelope: undefined, envelopeDigest: undefined, writerMandateId: "mandate:1" }),
          `${MANDATE}@request.writerMandateId`,
        ],
        [
          "an unsigned writerMandate projection",
          trackRequest(next, { wireEnvelope: undefined, envelopeDigest: undefined, writerMandate: { mandateId: "m" } }),
          `${MANDATE}@request.writerMandate`,
        ],
        [
          "no mandate",
          trackRequest(next, { wireEnvelope: undefined, envelopeDigest: undefined }),
          `${MANDATE}@request.wireEnvelope`,
        ],
        [
          "an expired mandate",
          trackRequest(next, signedMandate({ expiresAt: A_MILLISECOND_EARLIER })),
          `${MANDATE}@request.wireEnvelope.body.expiresAt`,
        ],
        [
          "a mandate expiring at the instant read",
          trackRequest(next, signedMandate({ expiresAt: NOW })),
          `${MANDATE}@request.wireEnvelope.body.expiresAt`,
        ],
        [
          "a tampered signature",
          trackRequest(next, { wireEnvelope: badSigWire }),
          `${MANDATE}@request.wireEnvelope.signatures[0]`,
        ],
        [
          "a session-only right",
          trackRequest(next, signedMandate({ rights: ["session:write", "attester-comprehension"] })),
          `${MANDATE}@request.wireEnvelope.body.rights`,
        ],
        [
          "the right of another lineage",
          trackRequest(next, signedMandate({ rights: [LINEAGE_REGISTRATION_RIGHTS.h2a] })),
          `${SOLE_AUTHOR}@request.wireEnvelope.body.rights`,
        ],
        [
          "a track mandate on an h2a template",
          { ...h2aRequest, template: { ...h2aTemplate(), version: "1.0.1" }, ...TRACK_MANDATE },
          `${SOLE_AUTHOR}@request.wireEnvelope.body.rights`,
        ],
        [
          "the h2a provider writing track",
          trackRequest(next, { callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.h2a }),
          `${SOLE_AUTHOR}@request.callerProvider`,
        ],
        [
          "engram writing track",
          trackRequest(next, { callerProvider: "engram" }),
          `${SOLE_AUTHOR}@request.callerProvider`,
        ],
        [
          "an unattributed caller",
          trackRequest(next, { callerProvider: undefined }),
          `${SOLE_AUTHOR}@request.callerProvider`,
        ],
      ];
      for (const [what, request, expected] of refusals) {
        const refused = await store.registerTemplateVersion(request);
        expect(refused.status, what).toBe("refused-metamodel-invalid");
        expect(sites(refused), what).toEqual([expected]);
      }
      // A refusal changes nothing: the storage holds archi@1 and the two accepted templates.
      expect(table.calls.putRow).toBe(3);
      expect([...table.rows.keys()].sort()).toEqual([
        "archi|archi|1.0.0",
        "h2a|sentropic.h2a-roles-and-activities|1.0.0",
        `track|${TRACK_ID}|1.0.0`,
      ]);

      // The boundary, from the other side: a mandate expiring one millisecond after the instant read is valid.
      const justValid = await opened();
      const accepted = await justValid.registerTemplateVersion(
        trackRequest(trackTemplate(), signedMandate({ expiresAt: A_MILLISECOND_LATER })),
      );
      expect(accepted.status).toBe("accepted");
    },
  );

  it("three versions of one template coexist and resolve by lineage, id, version and digest", async () => {
    const table = tableStorage();
    const store = await opened({ storage: table.storage });

    // 1. Register v1.0.0 as raw YAML/JSON text (pinned verbatim) with expectedDigests.
    const v1Doc = trackTemplate("1.0.0");
    const v1RawText = `  ${JSON.stringify(v1Doc, null, 2)}  \n`;
    const v1Reg = await store.registerTemplateVersion(
      trackRequest(v1RawText, {
        expectedDigests: {
          templateDigestSha256: templateDigestOf(v1Doc),
          rawSha256: sha256(utf8(v1RawText)),
        },
      }),
    );
    expect(v1Reg).toMatchObject({ status: "accepted", changeClass: "initial", idempotent: false });
    if (v1Reg.status !== "accepted") return;
    expect(textOf(v1Reg.record.pinnedRawBytes)).toBe(v1RawText);
    expect(v1Reg.rawSha256).toBe(sha256(utf8(v1RawText)));
    const v1Pin = {
      id: TRACK_ID,
      version: "1.0.0",
      contentDigest: v1Reg.templateDigestSha256.slice("sha256:".length),
    };

    // Idempotent re-registration succeeds with idempotent: true and zero extra storage writes.
    const putsBeforeIdem = table.calls.putRow;
    const v1Again = await store.registerTemplateVersion(trackRequest(v1Doc));
    expect(v1Again).toMatchObject({
      status: "accepted",
      changeClass: "idempotent",
      idempotent: true,
      templateDigestSha256: v1Reg.templateDigestSha256,
    });
    expect(table.calls.putRow).toBe(putsBeforeIdem);

    // Same version with altered semantic or presentation digest refuses MM_VERSION_IMMUTABLE_CONFLICT.
    const v1AltSem = structuredClone(v1Doc) as unknown as Loose;
    (v1AltSem.node_types as Loose).ExtraNode = { definition: "Divergent." };
    expect(sites(await store.registerTemplateVersion(trackRequest(v1AltSem)))).toEqual([
      "MM_VERSION_IMMUTABLE_CONFLICT@version",
    ]);
    const v1AltPres = structuredClone(v1Doc) as unknown as Loose;
    ((v1AltPres.node_types as Loose).WorkItem as Loose).visual_encoding = {
      shape: "box",
      fill: "hollow",
      border: "bold",
      color_hex: "#991122",
    };
    expect(sites(await store.registerTemplateVersion(trackRequest(v1AltPres)))).toEqual([
      "MM_VERSION_IMMUTABLE_CONFLICT@version",
    ]);

    // 2. Register v1.1.0 (additive minor bump) and refuse additive under patch bump (Lot 0.3 SemVer gate).
    const v11Doc = structuredClone(trackTemplate("1.1.0")) as unknown as Loose;
    v11Doc.parent_pin = v1Pin;
    (v11Doc.node_types as Loose).MilestoneNote = { definition: "Additive milestone note.", id_prefix: "MN" };
    const badPatch = { ...v11Doc, version: "1.0.1" };
    expect(sites(await store.registerTemplateVersion(trackRequest(badPatch)))).toEqual([
      "MM_VERSION_MINOR_REQUIRED_FOR_ADDITIVE@version",
    ]);
    const v11Reg = await store.registerTemplateVersion(trackRequest(v11Doc));
    expect(v11Reg).toMatchObject({ status: "accepted", changeClass: "minor", idempotent: false });
    if (v11Reg.status !== "accepted") return;

    // 3. Register v2.0.0 (breaking rename with MappingFile); refuse breaking under minor and unmapped rename.
    const { doc: v2Doc, mappingFile } = trackV2WithRename(v11Reg.templateDigestSha256);
    const badMinor = { ...v2Doc, version: "1.2.0" };
    expect(sites(await store.registerTemplateVersion(trackRequest(badMinor, { mappingFile })))).toEqual([
      "MM_VERSION_MAJOR_REQUIRED_FOR_BREAKING@version",
    ]);
    const unmappedV2 = await store.registerTemplateVersion(trackRequest({ ...v2Doc, mapping_pin: undefined }));
    expect(sites(unmappedV2)).toEqual(["MM_VERSION_UNMAPPED_BREAKING_RENAME@mapping_pin"]);
    const v2Reg = await store.registerTemplateVersion(
      trackRequest(v2Doc, {
        mappingFile,
        declaredRenames: [{ from: "node_types.RiskEntry", to: "node_types.HazardEntry" }],
      }),
    );
    expect(v2Reg).toMatchObject({ status: "accepted", changeClass: "major", idempotent: false });
    if (v2Reg.status !== "accepted") return;
    expect(v2Reg.record.mappingDigestSha256).toBe(`sha256:${mappingFile.contentDigest}`);
    expect(v2Reg.record.mappingPin).toEqual(v2Doc.mapping_pin);

    // 4. Register v1.10.0 on the same stream to prove numeric SemVer ordering (1.1.0 < 1.10.0 < 2.0.0).
    const v110Doc = structuredClone(v11Doc);
    v110Doc.version = "1.10.0";
    v110Doc.parent_pin = {
      id: TRACK_ID,
      version: "1.1.0",
      contentDigest: v11Reg.templateDigestSha256.slice("sha256:".length),
    };
    (v110Doc.node_types as Loose).ReleaseNote = { definition: "Additive release note.", id_prefix: "RN" };
    const v110Reg = await store.registerTemplateVersion(trackRequest(v110Doc));
    expect(v110Reg).toMatchObject({ status: "accepted", changeClass: "minor" });
    if (v110Reg.status !== "accepted") return;

    // 5. All versions coexist and resolve concurrently by (lineage, id, version, templateDigestSha256).
    const [r1, r11, r2] = await Promise.all([
      store.resolveTemplateVersion({
        lineage: "track",
        templateId: TRACK_ID,
        templateVersion: "1.0.0",
        templateDigestSha256: v1Reg.templateDigestSha256,
      }),
      store.resolveTemplateVersion({
        lineage: "track",
        templateId: TRACK_ID,
        templateVersion: "1.1.0",
        templateDigestSha256: v11Reg.templateDigestSha256,
      }),
      store.resolveTemplateVersion({
        lineage: "track",
        templateId: TRACK_ID,
        templateVersion: "2.0.0",
        templateDigestSha256: v2Reg.templateDigestSha256,
      }),
    ]);
    expect(r1.ok && r1.record.templateDigestSha256).toBe(v1Reg.templateDigestSha256);
    expect(r11.ok && r11.record.templateDigestSha256).toBe(v11Reg.templateDigestSha256);
    expect(r2.ok && r2.record.templateDigestSha256).toBe(v2Reg.templateDigestSha256);

    // Listing sorts by exact SemVer precedence (1.0.0, 1.1.0, 1.10.0, 2.0.0 — not lexicographic 1.10.0 < 1.1.0).
    const trackList = await store.listTemplates({ lineage: "track", templateId: TRACK_ID });
    expect(trackList.ok && trackList.records.map((rec) => rec.templateVersion)).toEqual([
      "1.0.0",
      "1.1.0",
      "1.10.0",
      "2.0.0",
    ]);

    // Wrong digest assertion, malformed lookup digest, and unknown version refuse with exact codes.
    const wrongDigest = await store.resolveTemplateVersion({
      lineage: "track",
      templateId: TRACK_ID,
      templateVersion: "1.0.0",
      templateDigestSha256: v2Reg.templateDigestSha256,
    });
    expect(wrongDigest.ok).toBe(false);
    expect(wrongDigest.status).toBe("refused-integrity-mismatch");
    expect(sites(wrongDigest)).toEqual([`${INTEGRITY}@lookup.templateDigestSha256`]);

    const badDigestFmt = await store.resolveTemplateVersion({
      lineage: "track",
      templateId: TRACK_ID,
      templateVersion: "1.0.0",
      templateDigestSha256: "not-a-sha256",
    });
    expect(badDigestFmt.ok).toBe(false);
    expect(badDigestFmt.status).toBe("refused-metamodel-invalid");
    expect(sites(badDigestFmt)).toEqual([`${INTEGRITY}@lookup.templateDigestSha256`]);

    const missing = await store.resolveTemplateVersion({
      lineage: "track",
      templateId: TRACK_ID,
      templateVersion: "9.9.9",
    });
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe("not-found");
    expect(sites(missing)).toEqual([`${NOT_REGISTERED}@lookup`]);

    // 6. Cross-lineage bridge composition: pins archi@1 + track@1.0.0; Lot 0.3 composition refusals live.
    const bridge = bridgeTemplate((tpl) => {
      (tpl.composed_lineage_pins as Loose[]).push({
        importAlias: "track_v1",
        lineage: "track",
        templateId: TRACK_ID,
        templateVersion: "1.0.0",
        templateDigestSha256: v1Reg.templateDigestSha256,
      });
      (tpl.relation_types as Loose).tracks = {
        description: "Links bridge note to track WorkItem.",
        source_types: ["BridgeNote"],
        target_types: ["track_v1:WorkItem"],
      };
    });
    const bridgeReg = await store.registerTemplateVersion(engramRequest(bridge));
    expect(bridgeReg).toMatchObject({ status: "accepted", changeClass: "initial" });
    if (bridgeReg.status === "accepted") {
      const bundle = JSON.parse(bridgeReg.record.pinnedBundleJson);
      expect(bundle.composedLineagePins).toHaveLength(2);
      expect(bundle.registries.bridge_notes).toMatchObject({ registryId: "bridge_notes", recordCount: null });
    }

    // Lot 0.3-exclusive composition refusal via store: unreferenced registry targeting external <alias>:<TypeId>.
    const badBridge = bridgeTemplate((tpl) => {
      tpl.id = "bad-override-bridge";
      (tpl.registries as Loose).ext_reg = {
        source: "registries/ext.csv",
        id_column: "id",
        label_column: "label",
        node_type: "archi_v1:actor",
      };
    });
    expect(sites(await store.registerTemplateVersion(engramRequest(badBridge)))).toEqual([
      "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION@registries.ext_reg.node_type",
    ]);
  });

  it(
    "verifies Ed25519 signatures over exact signed bytes, canonical base64, active keys and closed wire schema",
    () => {
    const ctx = { trustRoot: TRUST_ROOT, clock: fixedClock() };
    const base = signedMandate({
      expiresAt: TOMORROW,
      mandatedRole: "CONDUCTOR",
      signedWith: (env) => {
        env.type = "register";
        env.actor = { ...(env.actor as Loose), mandate: "parent:mandate:0" };
        env.target = { instance: "track:publisher", role: "CONDUCTOR", scope: "scope:workspace" };
        env.contractId = "contract:1";
        env.policyIds = ["policy:a", "policy:b"];
        env.body = { ...(env.body as Loose), authorityId: "auth:1" };
      },
    });

    // Valid delegated PRINCIPAL -> CONDUCTOR mandate verifies and returns deeply frozen mandate projection.
    const ok = verifySignedH2AMandate(
      { ...base, lineage: "track", callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.track },
      ctx,
    );
    expect(ok).toMatchObject({ ok: true, status: "verified", envelopeDigest: base.envelopeDigest });
    if (!ok.ok) return;
    expect(ok.mandate.role).toBe("PRINCIPAL");
    expect(ok.signerIds).toEqual([PRINCIPAL.keyId]);
    expect(Object.isFrozen(ok.mandate)).toBe(true);
    expect(Object.isFrozen(ok.mandate.rights)).toBe(true);
    expect(Object.isFrozen(ok.mandate.signatures)).toBe(true);
    expect(Object.isFrozen(ok.mandate.signatures[0])).toBe(true);

    // 1. Separate 1-byte payload tamper (with and without recomputed envelopeDigest, plus optional field tamper).
    const payloadTampered = tampered(base.wireEnvelope, (copy) => {
      (copy.body as Loose).scope = "scope:workspacf";
    });
    const { signatures: _s, ...tamperedSigningView } = payloadTampered;
    const recomputedDigest = sha256(jcs(tamperedSigningView));
    expect(sites(verifySignedH2AMandate({ wireEnvelope: payloadTampered, envelopeDigest: base.envelopeDigest }, ctx)))
      .toEqual([`${MANDATE}@request.envelopeDigest`]);
    expect(sites(verifySignedH2AMandate({ wireEnvelope: payloadTampered }, ctx))).toEqual([
      `${MANDATE}@request.wireEnvelope.signatures[0]`,
    ]);
    expect(sites(verifySignedH2AMandate({ wireEnvelope: payloadTampered, envelopeDigest: recomputedDigest }, ctx)))
      .toEqual([`${MANDATE}@request.wireEnvelope.signatures[0]`]);
    const optionalTampered = tampered(base.wireEnvelope, (copy) => {
      copy.contractId = "contract:2";
    });
    expect(sites(verifySignedH2AMandate({ wireEnvelope: optionalTampered }, ctx))).toEqual([
      `${MANDATE}@request.wireEnvelope.signatures[0]`,
    ]);

    // 2. Separate 1-byte signature tamper & canonical base64 malleability checks.
    const origSig = base.wireEnvelope.signatures[0]!.value;
    const rawSig = Buffer.from(origSig, "base64");
    rawSig[0] = rawSig[0]! ^ 0x01;
    const sigByteTampered = tampered(base.wireEnvelope, (copy) => {
      (copy.signatures as Loose[])[0]!.value = rawSig.toString("base64");
    });
    expect(sites(verifySignedH2AMandate({ wireEnvelope: sigByteTampered }, ctx))).toEqual([
      `${MANDATE}@request.wireEnvelope.signatures[0]`,
    ]);

    // Flip 1 spare padding bit in the 86th base64 char (non-canonical base64 decoding to the exact same 64 bytes).
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const idx85 = alphabet.indexOf(origSig[85]!);
    const nonCanonicalChar = alphabet[idx85 ^ 0x01]!;
    const nonCanonicalSig = `${origSig.slice(0, 85)}${nonCanonicalChar}==`;
    expect(Buffer.from(nonCanonicalSig, "base64").equals(Buffer.from(origSig, "base64"))).toBe(true);
    const fixedB64UrlSig = `${Buffer.alloc(64, 0xfb).toString("base64url")}==`;
    expect(fixedB64UrlSig).toMatch(/^[A-Za-z0-9_-]{86}==$/);
    expect(fixedB64UrlSig).toContain("-");
    expect(fixedB64UrlSig).toContain("_");
    const badBase64Vectors: ReadonlyArray<readonly [string, string]> = [
      ["spare padding bit set", nonCanonicalSig],
      ["leading/trailing whitespace", ` ${origSig}\n`],
      ["stripped padding", origSig.slice(0, -2)],
      ["base64url alphabet", fixedB64UrlSig],
      ["63-byte base64", Buffer.alloc(63, 1).toString("base64")],
    ];
    for (const [label, value] of badBase64Vectors) {
      const bad = tampered(base.wireEnvelope, (copy) => {
        (copy.signatures as Loose[])[0]!.value = value;
      });
      expect(sites(verifySignedH2AMandate({ wireEnvelope: bad }, ctx)), label).toEqual([
        `${MANDATE}@request.wireEnvelope.signatures[0].value`,
      ]);
    }

    // 3. Separate 1-byte active key tamper, swapped keypair, RSA key, revoked, wrong instance, bad trust entries.
    const keyAttackRoots: ReadonlyArray<readonly [string, KeyTable]> = [
      [
        "1-byte SPKI public key flip",
        { [PRINCIPAL.keyId]: { publicKeyPem: flipSpkiPublicKeyBit(PRINCIPAL.publicKeyPem) } },
      ],
      ["swapped Ed25519 keypair under same keyId", { [PRINCIPAL.keyId]: { publicKeyPem: STRANGER.publicKeyPem } }],
      ["RSA public key instead of Ed25519", { [PRINCIPAL.keyId]: { publicKeyPem: RSA_PUBLIC_PEM } }],
      ["corrupted PEM string", { [PRINCIPAL.keyId]: { publicKeyPem: "not-a-pem" } }],
      ["unknown keyId", {}],
      ["revoked key", { [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem, revoked: true } }],
      ["instance mismatch", { [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem, instance: "h2a:other" } }],
      ["non-boolean revoked", { [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem, revoked: "no" } }],
      ["non-string instance", { [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem, instance: 123 } }],
      ["unknown key on trusted key entry", { [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem, evil: 1 } }],
      ["revoked Proxy key entry", { [PRINCIPAL.keyId]: revokedProxy() }],
    ];
    for (const [label, table] of keyAttackRoots) {
      const res = verifySignedH2AMandate(base, { trustRoot: trustRootOf(table), clock: fixedClock() });
      expect(res.ok, label).toBe(false);
      expect(sites(res), label).toEqual([`${MANDATE}@request.wireEnvelope.signatures[0]`]);
    }
    const throwingTrustRoot = { resolvePublicKey: () => { throw new Error("hsm-offline"); } };
    expect(sites(verifySignedH2AMandate(base, { trustRoot: throwingTrustRoot, clock: fixedClock() }))).toEqual([
      `${MANDATE}@request.wireEnvelope.signatures[0]`,
    ]);
    // Missing trustRoot fails closed.
    expect(sites(verifySignedH2AMandate(base, { clock: fixedClock() }))).toEqual([
      `${MANDATE}@request.wireEnvelope.signatures[0]`,
    ]);

    // 4. Multi-sig: 2 valid cosigners pass; 1 valid + 1 revoked refuses at signatures[1]; dup signer refuses.
    const dual = signedMandate({ expiresAt: TOMORROW }, COSIGNER);
    const dualOk = verifySignedH2AMandate(dual, ctx);
    expect(dualOk.ok && dualOk.signerIds).toEqual([PRINCIPAL.keyId, COSIGNER.keyId]);

    const dualRevoked = signedMandate({ expiresAt: TOMORROW }, REVOKED);
    expect(sites(verifySignedH2AMandate(dualRevoked, ctx))).toEqual([`${MANDATE}@request.wireEnvelope.signatures[1]`]);

    const dupSigner = signedMandate({ expiresAt: TOMORROW }, PRINCIPAL);
    expect(sites(verifySignedH2AMandate(dupSigner, ctx))).toEqual([`${MANDATE}@request.wireEnvelope.signatures[1]`]);

    // 5. Wire closed schema, Spec 6A enums, NFC check, conditions refusal, distinct rights/policyIds, non-empty lists.
    const schemaRefusals: ReadonlyArray<readonly [string, H2AWireMandateEnvelope, string]> = [
      [
        "unknown top key",
        tampered(base.wireEnvelope, (c) => { c.evilTop = 1; }),
        `${MANDATE}@request.wireEnvelope.evilTop`,
      ],
      [
        "unknown top undefined",
        tampered(base.wireEnvelope, (c) => { c.evilTop = undefined; }),
        `${MANDATE}@request.wireEnvelope.evilTop`,
      ],
      [
        "unknown actor key",
        tampered(base.wireEnvelope, (c) => { (c.actor as Loose).evil = 1; }),
        `${MANDATE}@request.wireEnvelope.actor.evil`,
      ],
      [
        "unknown target key",
        tampered(base.wireEnvelope, (c) => { (c.target as Loose).evil = 1; }),
        `${MANDATE}@request.wireEnvelope.target.evil`,
      ],
      [
        "unknown body key / conditions",
        tampered(base.wireEnvelope, (c) => { (c.body as Loose).conditions = { x: 1 }; }),
        `${MANDATE}@request.wireEnvelope.body.conditions`,
      ],
      [
        "unknown sig key",
        tampered(base.wireEnvelope, (c) => { (c.signatures as Loose[])[0]!.evil = 1; }),
        `${MANDATE}@request.wireEnvelope.signatures[0].evil`,
      ],
      [
        "non-spec envelope type",
        signedMandate({ signedWith: (e) => { e.type = "NOT_A_SPEC_TYPE"; } }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.type`,
      ],
      [
        "wrong protocol",
        signedMandate({ signedWith: (e) => { e.protocol = "other"; } }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.protocol`,
      ],
      [
        "wrong version",
        signedMandate({ signedWith: (e) => { e.version = "0.2"; } }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.version`,
      ],
      [
        "wrong artifactKind",
        signedMandate({ signedWith: (e) => { e.artifactKind = "DECISION"; } }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.artifactKind`,
      ],
      [
        "wrong body.kind",
        signedMandate({ signedWith: (e) => { (e.body as Loose).kind = "DECISION"; } }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.body.kind`,
      ],
      [
        "disallowed issuer role",
        signedMandate({ role: "AGENTS" }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.actor.role`,
      ],
      [
        "disallowed body role",
        signedMandate({ mandatedRole: "UNKNOWN_ROLE" }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.body.role`,
      ],
      [
        "bad actor.mandate type",
        tampered(base.wireEnvelope, (c) => { (c.actor as Loose).mandate = 123; }),
        `${MANDATE}@request.wireEnvelope.actor.mandate`,
      ],
      [
        "bad target type",
        tampered(base.wireEnvelope, (c) => { c.target = 123; }),
        `${MANDATE}@request.wireEnvelope.target`,
      ],
      [
        "bad contractId null",
        tampered(base.wireEnvelope, (c) => { c.contractId = null; }),
        `${MANDATE}@request.wireEnvelope.contractId`,
      ],
      [
        "bad policyIds element",
        tampered(base.wireEnvelope, (c) => { c.policyIds = [123]; }),
        `${MANDATE}@request.wireEnvelope.policyIds[0]`,
      ],
      [
        "duplicate policyIds",
        tampered(base.wireEnvelope, (c) => { c.policyIds = ["p1", "p1"]; }),
        `${MANDATE}@request.wireEnvelope.policyIds[1]`,
      ],
      [
        "bad authorityId",
        tampered(base.wireEnvelope, (c) => { (c.body as Loose).authorityId = 999; }),
        `${MANDATE}@request.wireEnvelope.body.authorityId`,
      ],
      [
        "empty rights",
        signedMandate({ rights: [] }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.body.rights`,
      ],
      [
        "duplicate rights",
        signedMandate({ rights: ["session:write", "session:write"] }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.body.rights[1]`,
      ],
      [
        "empty signatures",
        tampered(base.wireEnvelope, (c) => { c.signatures = []; }),
        `${MANDATE}@request.wireEnvelope.signatures`,
      ],
      [
        "null signature element",
        tampered(base.wireEnvelope, (c) => { c.signatures = [null]; }),
        `${MANDATE}@request.wireEnvelope.signatures[0]`,
      ],
      [
        "wrong sig alg",
        tampered(base.wireEnvelope, (c) => { (c.signatures as Loose[])[0]!.alg = "none"; }),
        `${MANDATE}@request.wireEnvelope.signatures[0].alg`,
      ],
      [
        "non-NFC NFD string",
        signedMandate({ signedWith: (e) => { e.id = "env:e\u0301"; } }).wireEnvelope,
        `${MANDATE}@request.wireEnvelope.id`,
      ],
    ];
    for (const [label, wireEnvelope, expected] of schemaRefusals) {
      expect(sites(verifySignedH2AMandate({ wireEnvelope }, ctx)), label).toEqual([expected]);
    }

    // 6. verifySignedH2AMandate request-level contracts: absent/null/undefined lineage, provider & archi/engram rules.
    const noExpiry = signedMandate({});
    expect(verifySignedH2AMandate(noExpiry, { trustRoot: TRUST_ROOT }).ok).toBe(true);
    expect(sites(verifySignedH2AMandate({ ...noExpiry, lineage: undefined }, { trustRoot: TRUST_ROOT }))).toEqual([]);
    expect(sites(verifySignedH2AMandate({ ...noExpiry, lineage: null }, ctx))).toEqual([`${IDENTITY}@request.lineage`]);
    expect(sites(verifySignedH2AMandate({ ...noExpiry, callerProvider: "sentropic.track" }, ctx))).toEqual([
      `${SYNTAX}@request.callerProvider`,
    ]);
    expect(sites(verifySignedH2AMandate({ envelopeDigest: base.envelopeDigest }, ctx))).toEqual([
      `${MANDATE}@request.envelopeDigest`,
    ]);
    expect(sites(verifySignedH2AMandate({}, ctx))).toEqual([`${MANDATE}@request.wireEnvelope`]);
    expect(sites(verifySignedH2AMandate({ writerMandateId: "m1" }, ctx))).toEqual([
      `${MANDATE}@request.writerMandateId`,
    ]);
    expect(sites(verifySignedH2AMandate({ writerMandate: {} }, ctx))).toEqual([`${MANDATE}@request.writerMandate`]);
    expect(sites(verifySignedH2AMandate({ ...base, lineage: "archi", callerProvider: "engram" }, ctx))).toEqual([
      `${SOLE_AUTHOR}@request.wireEnvelope`,
    ]);
    expect(sites(verifySignedH2AMandate({ ...base, lineage: "engram", callerProvider: "engram" }, ctx))).toEqual([
      `${SOLE_AUTHOR}@request.wireEnvelope`,
    ]);
    expect(sites(verifySignedH2AMandate({ ...base, lineage: "track", callerProvider: "sentropic.h2a" }, ctx))).toEqual([
      `${SOLE_AUTHOR}@request.callerProvider`,
    ]);
    expect(sites(verifySignedH2AMandate({ ...base, lineage: "track" }, ctx))).toEqual([
      `${SOLE_AUTHOR}@request.callerProvider`,
    ]);
  });

  it("reads time only from injected clock once per operation, never Date.now, with strict ISO 8601 UTC", async () => {
    // Prove neither lot code nor Lot 0.2 validateAuth ever touches Date.now (closes R3 B-1 CI time-bomb).
    const dateNowSpy = vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("wall-clock Date.now must never be called");
    });

    const pastClock = "2020-01-01T00:00:00.000Z";
    const pastExpiry = "2020-06-01T00:00:00.000Z";
    const pastMandate = signedMandate({
      expiresAt: pastExpiry,
      signedWith: (env) => { env.createdAt = pastClock; },
    });

    // Counting clock proves clock.now() is invoked exactly once per track registration (no TOCTOU double-read).
    let clockReads = 0;
    const singleReadClock = {
      now: () => {
        clockReads += 1;
        return clockReads === 1 ? pastClock : "2020-12-31T23:59:59.999Z";
      },
    };
    const store = await opened({ clock: singleReadClock });
    const reg = await store.registerTemplateVersion(trackRequest(trackTemplate(), pastMandate));
    expect(reg.status).toBe("accepted");
    expect(clockReads).toBe(1);
    expect(dateNowSpy).not.toHaveBeenCalled();
    if (reg.status === "accepted") {
      expect(reg.record.registeredAtIso).toBe(pastClock);
    }

    // verifySignedH2AMandate also never calls Date.now and reads clock once on expiring mandates.
    let mandateClockReads = 0;
    const mandateOk = verifySignedH2AMandate(pastMandate, {
      trustRoot: TRUST_ROOT,
      clock: { now: () => (++mandateClockReads, pastClock) },
    });
    expect(mandateOk.ok).toBe(true);
    expect(mandateClockReads).toBe(1);
    expect(dateNowSpy).not.toHaveBeenCalled();

    // Missing clock refuses registration and refuses expiring mandate verification.
    const noClockStore = await opened({ clock: undefined });
    expect(sites(await noClockStore.registerTemplateVersion(trackRequest()))).toEqual([`${SYNTAX}@options.clock`]);
    expect(sites(verifySignedH2AMandate(TRACK_MANDATE, { trustRoot: TRUST_ROOT }))).toEqual([
      `${SYNTAX}@context.clock`,
    ]);

    // Strict ISO 8601 UTC format rejects permissive V8 Date.parse inputs, non-strings, out-of-range numbers, overflows.
    const badTimestamps: readonly unknown[] = [
      "2024-03-01",
      "2024-03-01T12:00:00Z",
      "2024-03-01T12:00:00.000+00:00",
      "2024-02-30T00:00:00.000Z",
      "2024-03-01T24:00:00.000Z",
      "+010000-01-01T00:00:00.000Z",
      "-000001-01-01T00:00:00.000Z",
      "garbage 1",
      "foo 2026",
      "-12345",
      "+12345",
      12345,
      8_640_000_000_000_001,
      1e20,
      -1e20,
      null,
      undefined,
    ];
    for (const bad of badTimestamps) {
      const badClockStore = await opened({ clock: { now: () => bad } });
      expect(sites(await badClockStore.registerTemplateVersion(trackRequest())), String(bad)).toEqual([
        `${SYNTAX}@options.clock.now`,
      ]);
      const badCreatedAt = tampered(TRACK_MANDATE.wireEnvelope, (c) => { c.createdAt = bad; });
      expect(
        sites(verifySignedH2AMandate({ wireEnvelope: badCreatedAt }, { trustRoot: TRUST_ROOT, clock: fixedClock() })),
        `createdAt=${String(bad)}`,
      ).toEqual([`${MANDATE}@request.wireEnvelope.createdAt`]);
      if (bad !== undefined) {
        const badExpiresAt = tampered(TRACK_MANDATE.wireEnvelope, (c) => { (c.body as Loose).expiresAt = bad; });
        expect(
          sites(verifySignedH2AMandate({ wireEnvelope: badExpiresAt }, { trustRoot: TRUST_ROOT, clock: fixedClock() })),
          `expiresAt=${String(bad)}`,
        ).toEqual([`${MANDATE}@request.wireEnvelope.body.expiresAt`]);
      }
    }
    const throwingClockStore = await opened({ clock: { now: () => { throw new Error("clock-broken"); } } });
    expect(sites(await throwingClockStore.registerTemplateVersion(trackRequest()))).toEqual([
      `${SYNTAX}@options.clock.now`,
    ]);
  });

  it("reads every input once, blocks Proxies/getters/revoked Proxies, enforces closed schemas and bounds", async () => {
    const store = await opened();

    // 1. Round-1 B-1 TOCTOU Proxy on req.template: descriptor for `lineage` read once; never bypasses mandate gate.
    let lineageReads = 0;
    const baseDoc = trackTemplate();
    const toctouTemplate = new Proxy(baseDoc as unknown as Loose, {
      getOwnPropertyDescriptor(target, key) {
        if (key === "lineage") {
          lineageReads += 1;
          return {
            configurable: true,
            enumerable: true,
            writable: true,
            value: lineageReads === 1 ? "engram" : "track",
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const toctouRes = await store.registerTemplateVersion(engramRequest(toctouTemplate));
    expect(lineageReads).toBe(1);
    expect(toctouRes.status).toBe("refused-metamodel-invalid");
    // Because it was projected once with lineage: "engram", track-pr-slice is refused (never stored as track!).
    expect(sites(toctouRes)).toEqual(["MM_FILE_SHAPE_LINEAGE_FORBIDDEN@file_projections.pr_slice.kind"]);

    // 2. Single-read counting Proxies across all top-level and nested inputs (get === 0, descriptor read <= 1 each).
    const countedTemplate = counting(trackTemplate() as unknown as Loose);
    const countedProv = counting({ ...PROVENANCE });
    const countedActor = counting({ ...TRACK_MANDATE.wireEnvelope.actor });
    const countedRights = counting([...TRACK_MANDATE.wireEnvelope.body.rights]);
    const countedBody = counting({ ...TRACK_MANDATE.wireEnvelope.body, rights: countedRights.proxy });
    const countedSigs = counting([...TRACK_MANDATE.wireEnvelope.signatures]);
    const countedWire = counting({
      ...TRACK_MANDATE.wireEnvelope,
      actor: countedActor.proxy,
      body: countedBody.proxy,
      signatures: countedSigs.proxy,
    });
    const countedReq = counting(
      trackRequest(countedTemplate.proxy, { provenance: countedProv.proxy, wireEnvelope: countedWire.proxy }),
    );
    const regOk = await store.registerTemplateVersion(countedReq.proxy);
    expect(regOk.status).toBe("accepted");
    for (const [label, seen] of [
      ["request", countedReq],
      ["template", countedTemplate],
      ["provenance", countedProv],
      ["wireEnvelope", countedWire],
      ["actor", countedActor],
      ["body", countedBody],
      ["rights", countedRights],
      ["signatures", countedSigs],
    ] as const) {
      expect(seen.traps.get ?? 0, `${label} get`).toBe(0);
      expect(seen.traps.ownKeys, `${label} ownKeys`).toBe(1);
      for (const [trap, n] of Object.entries(seen.traps)) {
        if (trap.startsWith("descriptor:")) expect(n, `${label} ${trap}`).toBe(1);
      }
    }
    expect(countedRights.traps["descriptor:length"]).toBe(1);

    // 2-read port Proxies on options.{storage,trustRoot,clock}: each method read once at open, never re-read.
    const backing = tableStorage();
    let getRowReads = 0;
    let trustReads = 0;
    let clockMethodReads = 0;
    const storageProxy = new Proxy(backing.storage, {
      get(target, key, receiver) {
        if (key === "getRow") {
          getRowReads += 1;
          return getRowReads === 1 ? target.getRow : undefined;
        }
        return Reflect.get(target, key, receiver);
      },
    });
    const trustProxy = new Proxy(TRUST_ROOT, {
      get(target, key) {
        if (key === "resolvePublicKey") {
          trustReads += 1;
          return trustReads === 1 ? target.resolvePublicKey : undefined;
        }
        return undefined;
      },
    });
    const clockProxy = new Proxy(fixedClock(), {
      get(target, key) {
        if (key === "now") {
          clockMethodReads += 1;
          return clockMethodReads === 1 ? target.now : undefined;
        }
        return undefined;
      },
    });
    const portStore = await opened({ storage: storageProxy, trustRoot: trustProxy, clock: clockProxy });
    expect((await portStore.registerTemplateVersion(trackRequest())).status).toBe("accepted");
    expect(getRowReads).toBe(1);
    expect(trustReads).toBe(1);
    expect(clockMethodReads).toBe(1);

    // 3. Getters are refused without EVER executing (0 calls).
    let getterFired = 0;
    const withGetter = (base: Loose, prop: string): Loose => {
      const obj = { ...base };
      Object.defineProperty(obj, prop, {
        enumerable: true,
        configurable: true,
        get() {
          getterFired += 1;
          return "evil";
        },
      });
      return obj;
    };
    const getterArr = [0];
    Object.defineProperty(getterArr, "0", {
      enumerable: true,
      configurable: true,
      get() {
        getterFired += 1;
        return "evil";
      },
    });
    expect(sites(await openLineageRegistryStore(withGetter({}, "clock")))).toEqual([`${SYNTAX}@options.clock`]);
    expect(sites(await store.registerTemplateVersion(withGetter(trackRequest(), "originTxId")))).toEqual([
      `${SYNTAX}@request.originTxId`,
    ]);
    expect(sites(await store.resolveTemplateVersion(withGetter(ARCHI_V1_BOOTSTRAP_KEY as unknown as Loose, "lineage"))))
      .toEqual([`${SYNTAX}@lookup.lineage`]);
    expect(sites(await store.listTemplates(withGetter({}, "lineage")))).toEqual([`${SYNTAX}@filter.lineage`]);
    expect(sites(verifySignedH2AMandate(withGetter(TRACK_MANDATE as unknown as Loose, "wireEnvelope")))).toEqual([
      `${SYNTAX}@request.wireEnvelope`,
    ]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: getterArr }))),
    ).toEqual([`${SYNTAX}@request.declaredRenames[0]`]);
    expect(getterFired).toBe(0);

    // 4. Revoked Proxies and throwing Proxies NEVER throw past any public entry, with exact refusal codes.
    for (const [kind, hostile] of [["revoked", revokedProxy()], ["throwing", throwingProxy()]] as const) {
      const hostileChecks: ReadonlyArray<readonly [string, unknown, string, string]> = [
        ["open(hostile)", await openLineageRegistryStore(hostile), "refused-metamodel-invalid", `${SYNTAX}@options`],
        [
          "open(storage)",
          await openLineageRegistryStore({ storage: hostile }),
          "refused-metamodel-invalid",
          `${SYNTAX}@options`,
        ],
        [
          "open(trustRoot)",
          await openLineageRegistryStore({ trustRoot: hostile }),
          "refused-metamodel-invalid",
          `${SYNTAX}@options`,
        ],
        [
          "open(clock)",
          await openLineageRegistryStore({ clock: hostile }),
          "refused-metamodel-invalid",
          `${SYNTAX}@options`,
        ],
        [
          "register(hostile)",
          await store.registerTemplateVersion(hostile),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(template)",
          await store.registerTemplateVersion(trackRequest(hostile)),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(wireEnvelope)",
          await store.registerTemplateVersion(trackRequest(trackTemplate(), { wireEnvelope: hostile })),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(wire.actor)",
          await store.registerTemplateVersion(
            trackRequest(trackTemplate(), { wireEnvelope: { ...TRACK_MANDATE.wireEnvelope, actor: hostile } }),
          ),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(wire.body)",
          await store.registerTemplateVersion(
            trackRequest(trackTemplate(), { wireEnvelope: { ...TRACK_MANDATE.wireEnvelope, body: hostile } }),
          ),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(expectedDigests)",
          await store.registerTemplateVersion(trackRequest(trackTemplate(), { expectedDigests: hostile })),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(mappingFile)",
          await store.registerTemplateVersion(trackRequest(trackTemplate(), { mappingFile: hostile })),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "register(declaredRenames)",
          await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: hostile })),
          "refused-metamodel-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "resolve(hostile)",
          await store.resolveTemplateVersion(hostile),
          "refused-metamodel-invalid",
          `${SYNTAX}@lookup`,
        ],
        ["list(hostile)", await store.listTemplates(hostile), "refused-metamodel-invalid", `${SYNTAX}@filter`],
        ["verify(hostile)", verifySignedH2AMandate(hostile), "refused-mandate-invalid", `${SYNTAX}@request`],
        [
          "verify(context)",
          verifySignedH2AMandate(TRACK_MANDATE, hostile),
          "refused-mandate-invalid",
          `${SYNTAX}@context`,
        ],
        [
          "verify(wire.actor)",
          verifySignedH2AMandate({ wireEnvelope: { ...TRACK_MANDATE.wireEnvelope, actor: hostile } }),
          "refused-mandate-invalid",
          `${SYNTAX}@request`,
        ],
        [
          "verify(wire.body)",
          verifySignedH2AMandate({ wireEnvelope: { ...TRACK_MANDATE.wireEnvelope, body: hostile } }),
          "refused-mandate-invalid",
          `${SYNTAX}@request`,
        ],
      ];
      for (const [label, res, status, expected] of hostileChecks) {
        expect((res as { readonly status: string }).status, `${kind} ${label}`).toBe(status);
        expect(sites(res), `${kind} ${label}`).toEqual([expected]);
      }
    }

    // Array masquerading as a port is refused.
    const arrClock = Object.assign([], { now: () => NOW });
    expect(sites(await openLineageRegistryStore({ clock: arrClock }))).toEqual([`${SYNTAX}@options.clock`]);

    // createLineageRegistryStore with bad options returns structured refusals on every method without throwing.
    const badStore = createLineageRegistryStore({ clock: "bad" });
    expect(sites(await badStore.ensureBootstrapped())).toEqual([`${SYNTAX}@options.clock`]);
    expect(sites(await badStore.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY))).toEqual([`${SYNTAX}@options.clock`]);
    expect(sites(await badStore.listTemplates())).toEqual([`${SYNTAX}@options.clock`]);
    expect(sites(await badStore.registerTemplateVersion(trackRequest()))).toEqual([`${SYNTAX}@options.clock`]);

    // 5. Unknown keys (with value AND with undefined) refused on every closed schema.
    expect(sites(await openLineageRegistryStore({ evil: 1 }))).toEqual([`${SYNTAX}@options.evil`]);
    expect(sites(await openLineageRegistryStore({ evil: undefined }))).toEqual([`${SYNTAX}@options.evil`]);
    expect(sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { evil: 1 })))).toEqual([
      `${SYNTAX}@request.evil`,
    ]);
    expect(sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { evil: undefined })))).toEqual([
      `${SYNTAX}@request.evil`,
    ]);
    expect(
      sites(
        await store.registerTemplateVersion(
          trackRequest(trackTemplate(), { provenance: { ...PROVENANCE, evil: undefined } }),
        ),
      ),
    ).toEqual([`${SYNTAX}@request.provenance.evil`]);
    expect(
      sites(
        await store.registerTemplateVersion(
          trackRequest(trackTemplate(), { expectedDigests: { evil: undefined } }),
        ),
      ),
    ).toEqual([`${SYNTAX}@request.expectedDigests.evil`]);
    expect(sites(await store.resolveTemplateVersion({ ...ARCHI_V1_BOOTSTRAP_KEY, evil: 1 }))).toEqual([
      `${SYNTAX}@lookup.evil`,
    ]);
    expect(sites(await store.resolveTemplateVersion({ ...ARCHI_V1_BOOTSTRAP_KEY, evil: undefined }))).toEqual([
      `${SYNTAX}@lookup.evil`,
    ]);
    expect(sites(await store.listTemplates({ evil: 1 }))).toEqual([`${SYNTAX}@filter.evil`]);
    expect(sites(await store.listTemplates({ evil: undefined }))).toEqual([`${SYNTAX}@filter.evil`]);
    expect(sites(verifySignedH2AMandate({ ...TRACK_MANDATE, evil: 1 }))).toEqual([`${SYNTAX}@request.evil`]);
    expect(sites(verifySignedH2AMandate(TRACK_MANDATE, { trustRoot: TRUST_ROOT, evil: 1 }))).toEqual([
      `${SYNTAX}@context.evil`,
    ]);

    // absent / undefined / null distinction on options, filter, lookup, request fields.
    expect(sites(await openLineageRegistryStore(null))).toEqual([`${SYNTAX}@options`]);
    expect(sites(await openLineageRegistryStore({ storage: null }))).toEqual([`${SYNTAX}@options.storage`]);
    expect(sites(await openLineageRegistryStore({ trustRoot: null }))).toEqual([`${SYNTAX}@options.trustRoot`]);
    expect(sites(await openLineageRegistryStore({ clock: null }))).toEqual([`${SYNTAX}@options.clock`]);
    expect((await store.listTemplates(undefined)).ok).toBe(true);
    expect((await store.listTemplates({})).ok).toBe(true);
    expect((await store.listTemplates({ templateId: undefined })).ok).toBe(true);
    expect(sites(await store.listTemplates(null))).toEqual([`${SYNTAX}@filter`]);
    expect(sites(await store.listTemplates({ lineage: null }))).toEqual([`${IDENTITY}@filter.lineage`]);
    expect(sites(await store.listTemplates({ templateId: "bad id!" }))).toEqual([`${IDENTITY}@filter.templateId`]);
    expect(sites(await store.resolveTemplateVersion({ ...ARCHI_V1_BOOTSTRAP_KEY, templateVersion: "1.0" }))).toEqual([
      `${NOT_SEMVER}@lookup.templateVersion`,
    ]);
    expect(sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { provenance: null })))).toEqual([
      `${SYNTAX}@request.provenance`,
    ]);
    expect(sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { originTxId: 12345 })))).toEqual([
      `${SYNTAX}@request.originTxId`,
    ]);
    expect(sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: 123 })))).toEqual(
      [`${SYNTAX}@request.declaredRenames`],
    );
    expect(
      sites(await store.registerTemplateVersion(trackRequest({ ...trackTemplate(), lineage: null }))),
    ).toEqual([`${IDENTITY}@lineage`]);
    // Explicit undefined optional field on JS template object is stripped cleanly per JSON semantics (R1 m-2).
    const withOptUndef = { ...trackTemplate(), id: "sentropic.opt-undef", default_language: undefined };
    expect((await store.registerTemplateVersion(trackRequest(withOptUndef))).status).toBe("accepted");

    // 6. MappingFile closed schema & all 7 entry kinds (R3 M-2 #1).
    const hex64 = "a".repeat(64);
    const validMapBase = { mappingId: "m1", version: "2.0.0", contentDigest: hex64, entries: [] };
    const badMaps: ReadonlyArray<readonly [string, unknown, string]> = [
      ["null mappingFile", null, `${SYNTAX}@request.mappingFile`],
      [
        "missing mappingId",
        { version: "2.0.0", contentDigest: hex64, entries: [] },
        `${SYNTAX}@request.mappingFile.mappingId`,
      ],
      [
        "missing version",
        { mappingId: "m1", contentDigest: hex64, entries: [] },
        `${SYNTAX}@request.mappingFile.version`,
      ],
      [
        "missing contentDigest",
        { mappingId: "m1", version: "2.0.0", entries: [] },
        `${SYNTAX}@request.mappingFile.contentDigest`,
      ],
      [
        "missing entries",
        { mappingId: "m1", version: "2.0.0", contentDigest: hex64 },
        `${SYNTAX}@request.mappingFile.entries`,
      ],
      ["non-array entries", { ...validMapBase, entries: "not-array" }, `${SYNTAX}@request.mappingFile.entries`],
      ["null entry element", { ...validMapBase, entries: [null] }, `${SYNTAX}@request.mappingFile.entries[0]`],
      ["empty mappingId", { ...validMapBase, mappingId: "" }, `${SYNTAX}@request.mappingFile.mappingId`],
      ["bad version", { ...validMapBase, version: "not-ver" }, `${SYNTAX}@request.mappingFile.version`],
      [
        "bad contentDigest",
        { ...validMapBase, contentDigest: "not-hex" },
        `${SYNTAX}@request.mappingFile.contentDigest`,
      ],
      ["extra top key", { ...validMapBase, evil: 1 }, `${SYNTAX}@request.mappingFile.evil`],
      [
        "unknown entry kind",
        { ...validMapBase, entries: [{ kind: "bogus" }] },
        `${SYNTAX}@request.mappingFile.entries[0].kind`,
      ],
      [
        "rename missing from",
        { ...validMapBase, entries: [{ kind: "rename", to: "b" }] },
        `${SYNTAX}@request.mappingFile.entries[0].from`,
      ],
      [
        "endpoint bad role",
        { ...validMapBase, entries: [{ kind: "endpoint", from: "a", to: "b", role: 999 }] },
        `${SYNTAX}@request.mappingFile.entries[0].role`,
      ],
      [
        "cardinality bad types",
        { ...validMapBase, entries: [{ kind: "cardinality", subject: "s", chosenMin: "0", chosenMax: 1 }] },
        `${SYNTAX}@request.mappingFile.entries[0].chosenMin`,
      ],
      [
        "hierarchy bad shape",
        {
          ...validMapBase,
          entries: [{ kind: "hierarchy", relationId: "r", chosenShape: "graph", parentRole: "p", childRole: "c" }],
        },
        `${SYNTAX}@request.mappingFile.entries[0].chosenShape`,
      ],
      [
        "severity bad field",
        {
          ...validMapBase,
          entries: [{ kind: "severity", ruleId: "r", phase: "p", readinessPolicy: "rp", chosenSeverity: {} }],
        },
        `${SYNTAX}@request.mappingFile.entries[0].chosenSeverity`,
      ],
      [
        "entry extra key",
        { ...validMapBase, entries: [{ kind: "type", from: "a", to: "b", extra: 1 }] },
        `${SYNTAX}@request.mappingFile.entries[0].extra`,
      ],
    ];
    for (const [label, mappingFile, expected] of badMaps) {
      const res = await store.registerTemplateVersion(trackRequest(trackTemplate(), { mappingFile }));
      expect(sites(res), label).toEqual([expected]);
    }
    // Valid MappingFile exercising all 7 kinds passes entry admission cleanly.
    const allKindsMap: MappingFile = {
      mappingId: "m-all",
      version: "2.0.0",
      contentDigest: hex64,
      entries: [
        { kind: "rename", from: "a", to: "b" },
        { kind: "type", from: "c", to: "d" },
        { kind: "vocabulary", from: "e", to: "f" },
        { kind: "endpoint", from: "g", to: "h", role: "source" },
        { kind: "cardinality", subject: "rel.out", chosenMin: 0, chosenMax: 5 },
        { kind: "hierarchy", relationId: "h", chosenShape: "tree", parentRole: "target", childRole: "source" },
        { kind: "severity", ruleId: "r", phase: "p", readinessPolicy: "rp", chosenSeverity: "error" },
      ],
    };
    expect((await store.registerTemplateVersion(trackRequest(trackTemplate(), { mappingFile: allKindsMap }))).status)
      .toBe("accepted");

    // 7. Plain-data guards: prototype, symbols, __proto__, non-enum, SubArr, sparse, NaN, surrogates, cycles, bounds.
    class CustomBox { x = 1; }
    class SubArr extends Array<unknown> {}
    const symObj = { ...ARCHI_V1_BOOTSTRAP_KEY, [Symbol("s")]: 1 };
    const protoObj = JSON.parse('{"lineage":"archi","templateId":"archi","templateVersion":"1.0.0","__proto__":{}}');
    const nonEnumObj: Loose = { lineage: "archi", templateId: "archi" };
    Object.defineProperty(nonEnumObj, "templateVersion", { value: "1.0.0", enumerable: false });
    const protoArr = ["ok"];
    Object.defineProperty(protoArr, "__proto__", { value: {}, enumerable: true });
    const extraPropArr = Object.assign(["ok"], { evilProp: 1 });
    const sparseArr: unknown[] = [];
    sparseArr[2] = { from: "a", to: "b" };
    const cyclic: Loose = { ...trackTemplate() };
    cyclic.self = cyclic;
    let deep: Loose = { leaf: "x" };
    for (let i = 0; i < 260; i += 1) deep = { child: deep };

    expect(sites(await store.resolveTemplateVersion(new CustomBox()))).toEqual([`${SYNTAX}@lookup`]);
    expect(sites(await store.resolveTemplateVersion(symObj))).toEqual([`${SYNTAX}@lookup`]);
    expect(sites(await store.resolveTemplateVersion(protoObj))).toEqual([`${PROTO_KEY}@lookup.__proto__`]);
    expect(sites(await store.registerTemplateVersion(trackRequest('{"__proto__":{}}')))).toEqual([
      `${PROTO_KEY}@__proto__`,
    ]);
    expect(sites(await store.resolveTemplateVersion(nonEnumObj))).toEqual([`${SYNTAX}@lookup.templateVersion`]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: new SubArr() }))),
    ).toEqual([`${SYNTAX}@request.declaredRenames`]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: protoArr }))),
    ).toEqual([`${PROTO_KEY}@request.declaredRenames.__proto__`]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: extraPropArr }))),
    ).toEqual([`${SYNTAX}@request.declaredRenames`]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: sparseArr }))),
    ).toEqual([`${SYNTAX}@request.declaredRenames`]);
    expect(
      sites(
        await store.registerTemplateVersion(
          trackRequest({ ...trackTemplate(), presentation: { items: [undefined] } }),
        ),
      ),
    ).toEqual([`${SYNTAX}@request.template.presentation.items[0]`]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest({ ...trackTemplate(), badNum: Number.NaN }))),
    ).toEqual([`${SYNTAX}@request.template.badNum`]);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { originTxId: "bad\uD800surrogate" }))),
    ).toEqual([`${SYNTAX}@request.originTxId`]);
    expect(
      sites(
        await store.registerTemplateVersion(
          trackRequest(trackTemplate(), { provenance: { ...PROVENANCE, sourceRepo: "a\uDC00b" } }),
        ),
      ),
    ).toEqual([`${SYNTAX}@request.provenance.sourceRepo`]);
    expect(sites(await store.resolveTemplateVersion({ ["k\uD800"]: 1 }))).toEqual([`${SYNTAX}@lookup`]);
    expect(sites(await store.registerTemplateVersion(trackRequest(cyclic)))).toEqual([
      `${SYNTAX}@request.template.self`,
    ]);
    expect(sites(await store.resolveTemplateVersion(deep))).toEqual([`${SYNTAX}@lookup${".child".repeat(257)}`]);

    // MAX_TEXT (string & member name), MAX_SIZE (charge & array fast-size), MAX_BYTES (pre-parse).
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { originTxId: "a".repeat(65537) }))),
    ).toEqual([`${SYNTAX}@request.originTxId`]);
    const longKeyObj: Loose = { ["k".repeat(65537)]: 1 };
    expect(sites(await store.resolveTemplateVersion(longKeyObj))).toEqual([`${SYNTAX}@lookup`]);
    // Kills charge() MAX_SIZE directly: 200 strings of 50,000 chars = 10M (> 2^23) with no later arrays.
    const hugeStrings = new Array<string>(200).fill("a".repeat(50_000));
    expect(sites(await store.resolveTemplateVersion({ a: hugeStrings }))).toEqual([`${SYNTAX}@lookup`]);
    // Kills readElements fast-size bound: 200 x 6000 numbers = 1.2M values (> 2^23 / 8).
    const chunk = new Array<number>(6000).fill(1);
    const hugeNonTemplate = new Array<unknown>(200).fill(chunk);
    expect(
      sites(await store.registerTemplateVersion(trackRequest(trackTemplate(), { declaredRenames: hugeNonTemplate }))),
    ).toEqual([`${SYNTAX}@request`]);
    // MAX_BYTES enforced before YAML/JSON parsing on string templates (ASCII and multi-byte UTF-8).
    const hugeRaw = " ".repeat(2 ** 23 + 1);
    expect(sites(await store.registerTemplateVersion(trackRequest(hugeRaw)))).toEqual([`${SYNTAX}@request.template`]);
    const hugeMultiByteRaw = "€".repeat(3_000_000);
    expect(sites(await store.registerTemplateVersion(trackRequest(hugeMultiByteRaw)))).toEqual([
      `${SYNTAX}@request.template`,
    ]);
  });

  it(
    "binds stored rows to keys/filters, re-validates on hydration, and resists storage tampering and faults",
    async () => {
    // 1. Key, bootstrap, and filter substitution attacks (R3 B-2 #1).
    const { store, table } = await populated();
    const validTrackRow = table.rows.get(keyTextOf(TRACK_KEY))!;
    const validBridgeRow = table.rows.get(keyTextOf(BRIDGE_KEY))!;

    // Substitute valid v1 row at archi@1 bootstrap slot -> openLineageRegistryStore refuses.
    const subBootTable = tableStorage();
    subBootTable.rows.set(keyTextOf(ARCHI_V1_BOOTSTRAP_KEY), validTrackRow);
    const subBoot = await openLineageRegistryStore({ storage: subBootTable.storage, clock: fixedClock() });
    expect(subBoot.ok).toBe(false);
    expect(subBoot.status).toBe("refused-integrity-mismatch");
    expect(sites(subBoot)).toEqual([`${INTEGRITY}@storedRow.lineage`]);

    // storage.getRow returns archi@1 when asked for a different key -> resolveTemplateVersion refuses.
    table.answers.getRow = (key) =>
      key.lineage === "h2a" ? ARCHI_V1_BOOTSTRAP_RECORD : table.rows.get(keyTextOf(key)) ?? null;
    const wrongKeyRes = await store.resolveTemplateVersion({
      lineage: "h2a",
      templateId: "nonexistent.mandate",
      templateVersion: "9.9.9",
    });
    expect(wrongKeyRes.ok).toBe(false);
    expect(wrongKeyRes.status).toBe("refused-integrity-mismatch");
    expect(sites(wrongKeyRes)).toEqual([`${INTEGRITY}@storedRow.lineage`]);
    table.answers.getRow = undefined;

    // storage.listRows ignores filter -> listTemplates refuses.
    table.answers.listRows = () => [ARCHI_V1_BOOTSTRAP_RECORD];
    const ignoredFilter = await store.listTemplates({ lineage: "track", templateId: TRACK_ID });
    expect(ignoredFilter.ok).toBe(false);
    expect(ignoredFilter.status).toBe("refused-integrity-mismatch");
    expect(sites(ignoredFilter)).toEqual([`${INTEGRITY}@storedRows[0].lineage`]);

    // storage.listRows returns duplicate keys -> refuses.
    table.answers.listRows = () => [ARCHI_V1_BOOTSTRAP_RECORD, ARCHI_V1_BOOTSTRAP_RECORD];
    expect(sites(await store.listTemplates())).toEqual([`${INTEGRITY}@storedRows[1]`]);

    // storage.listRows omits archi@1 when filter includes it -> refuses.
    table.answers.listRows = () => [validTrackRow];
    expect(sites(await store.listTemplates())).toEqual([`${INTEGRITY}@storage.listRows`]);

    // storage.listRows returns non-array, SubArr, __proto__ array, extra-prop array, revoked Proxy -> all refuse.
    class SubArr extends Array<unknown> {}
    const protoList = [ARCHI_V1_BOOTSTRAP_RECORD];
    Object.defineProperty(protoList, "__proto__", { value: {}, enumerable: true });
    const extraList = Object.assign([ARCHI_V1_BOOTSTRAP_RECORD], { evil: 1 });
    const badLists: ReadonlyArray<readonly [string, unknown, string]> = [
      ["null list", null, `${INTEGRITY}@storage.listRows`],
      ["SubArr list", new SubArr(ARCHI_V1_BOOTSTRAP_RECORD), `${INTEGRITY}@storage.listRows`],
      ["__proto__ list", protoList, `${INTEGRITY}@storage.listRows.__proto__`],
      ["extra-prop list", extraList, `${INTEGRITY}@storage.listRows`],
      ["revoked Proxy list", revokedProxy(), `${INTEGRITY}@storage.listRows`],
    ];
    for (const [label, badList, expected] of badLists) {
      table.answers.listRows = () => badList;
      const res = await store.listTemplates();
      expect(res.ok, label).toBe(false);
      expect(res.status, label).toBe("refused-integrity-mismatch");
      expect(sites(res), label).toEqual([expected]);
    }
    table.answers.listRows = undefined;

    // 2. pinnedRawBytes Proxy/subclass/detached/size/UTF-8 and pinnedBundleJson size/surrogate guards (R3 B-2, m-3).
    class EvilU8 extends Uint8Array {
      override get byteLength(): number {
        return 1;
      }
      override [Symbol.iterator](): ArrayIterator<number> {
        throw new Error("iterator-must-not-run");
      }
    }
    const detachedBuf = new ArrayBuffer(8);
    const detachedU8 = new Uint8Array(detachedBuf);
    structuredClone(detachedBuf, { transfer: [detachedBuf] });
    const badBytesCases: ReadonlyArray<readonly [string, unknown]> = [
      ["throwing Proxy", throwingProxy(new Uint8Array([1]))],
      ["revoked Proxy", revokedProxy(new Uint8Array([1]))],
      ["Uint8Array subclass", new EvilU8(validTrackRow.pinnedRawBytes)],
      ["huge plain Uint8Array (> MAX_BYTES)", new Uint8Array(2 ** 23 + 1)],
      ["detached ArrayBuffer Uint8Array", detachedU8],
      ["invalid UTF-8 bytes", new Uint8Array([0xff, 0xfe])],
    ];
    for (const [label, badBytes] of badBytesCases) {
      const t = tableStorage();
      const s = await opened({ storage: t.storage });
      await s.registerTemplateVersion(trackRequest());
      t.corrupt(TRACK_KEY, (row) => {
        row.pinnedRawBytes = badBytes;
        if (label === "invalid UTF-8 bytes") {
          row.rawSha256 = sha256(badBytes as Uint8Array);
        }
      });
      const res = await s.resolveTemplateVersion(TRACK_KEY);
      expect(res.ok, label).toBe(false);
      expect(res.status, label).toBe("refused-integrity-mismatch");
      expect(sites(res), label).toEqual([`${INTEGRITY}@storedRow.pinnedRawBytes`]);
    }
    // Huge (ASCII or multi-byte UTF-8) or lone-surrogate pinnedBundleJson refused at admitRow BEFORE storage/hydration.
    const sizeCheckMem = createInMemoryLineageRegistryStorage();
    sizeCheckMem.putRow({ ...ARCHI_V1_BOOTSTRAP_RECORD, pinnedBundleJson: " ".repeat(2 ** 23 + 1) });
    sizeCheckMem.putRow({ ...ARCHI_V1_BOOTSTRAP_RECORD, pinnedBundleJson: "€".repeat(3_000_000) });
    expect(sizeCheckMem.getRow(ARCHI_V1_BOOTSTRAP_KEY)).toBeNull();
    for (const badBundle of [" ".repeat(2 ** 23 + 1), "€".repeat(3_000_000), '{"bad":"\uD800"}']) {
      const t = tableStorage();
      const s = await opened({ storage: t.storage });
      await s.registerTemplateVersion(trackRequest());
      t.corrupt(TRACK_KEY, (row) => { row.pinnedBundleJson = badBundle; });
      const res = await s.resolveTemplateVersion(TRACK_KEY);
      expect(res.ok).toBe(false);
      expect(sites(res)).toEqual([`${INTEGRITY}@storedRow.pinnedBundleJson`]);
    }

    // 3. 2-read TOCTOU Proxy on storedRow.nodeTypeIds (R2 B-1): read once, never throws, never brands [123].
    let nodeIdReads = 0;
    const toctouNodeIds = new Proxy(["RiskEntry", "WorkItem"], {
      getOwnPropertyDescriptor(target, key) {
        if (key === "0") {
          nodeIdReads += 1;
          return { configurable: true, enumerable: true, writable: true, value: nodeIdReads === 1 ? "RiskEntry" : 123 };
        }
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const toctouTable = tableStorage();
    const toctouStore = await opened({ storage: toctouTable.storage });
    await toctouStore.registerTemplateVersion(trackRequest());
    toctouTable.corrupt(TRACK_KEY, (row) => { row.nodeTypeIds = toctouNodeIds; });
    expect((await toctouStore.resolveTemplateVersion(TRACK_KEY)).ok).toBe(true);
    expect(nodeIdReads).toBe(1);
    toctouTable.corrupt(TRACK_KEY, (row) => { row.nodeTypeIds = throwingProxy(["RiskEntry", "WorkItem"]); });
    expect(sites(await toctouStore.resolveTemplateVersion(TRACK_KEY))).toEqual([`${INTEGRITY}@storedRow`]);

    // 4. Stored archi@1 tamper vectors: raw bytes (with updated rawSha256), locked, nodeTypeIds, bundle, provenance.
    const archi1Tampers: ReadonlyArray<readonly [string, (row: Loose) => void, string]> = [
      [
        "poisoned archi@1 raw bytes with updated rawSha256",
        (row) => {
          const poisoned = jcs({ ...ARCHI1_DECLARATION, notes: ["POISONED"] });
          row.pinnedRawBytes = utf8(poisoned);
          row.rawSha256 = sha256(poisoned);
        },
        `${INTEGRITY}@storedRow.rawSha256`,
      ],
      [
        "1-byte archi@1 raw bytes flip keeping columns",
        (row) => {
          const copy = (row.pinnedRawBytes as Uint8Array).slice();
          copy[0] = copy[0]! ^ 0x01;
          row.pinnedRawBytes = copy;
        },
        `${INTEGRITY}@storedRow.pinnedRawBytes`,
      ],
      ["archi@1 locked=false", (row) => { row.locked = false; }, `${INTEGRITY}@storedRow.locked`],
      ["archi@1 nodeTypeIds", (row) => { row.nodeTypeIds = ["evil_entity"]; }, `${INTEGRITY}@storedRow.nodeTypeIds`],
      [
        "archi@1 pinnedBundleJson altered documentProjection",
        (row) => {
          const b = JSON.parse(row.pinnedBundleJson as string);
          b.documentProjection = { ...b.documentProjection, notes: ["tampered"] };
          row.pinnedBundleJson = jcs(b);
        },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "archi@1 pinnedBundleJson extra key",
        (row) => {
          const b = JSON.parse(row.pinnedBundleJson as string);
          b.injected = true;
          row.pinnedBundleJson = jcs(b);
        },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
    ];
    for (const [label, mutate, expected] of archi1Tampers) {
      const t = tableStorage();
      const s = await opened({ storage: t.storage });
      t.corrupt(ARCHI_V1_BOOTSTRAP_KEY, mutate);
      const res = await s.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
      expect(res.ok, label).toBe(false);
      expect(res.status, label).toBe("refused-integrity-mismatch");
      expect(sites(res), label).toEqual([expected]);
    }

    // 5. Stored v1 & bridge row single-defect tampers across all 5 digests, metadata, bundles, mandates, closed row.
    const fakeSha = `sha256:${"f".repeat(64)}`;
    const v1Tampers: ReadonlyArray<readonly [string, LineageRegistryKey, (row: Loose) => void, string]> = [
      ["rawSha256", TRACK_KEY, (r) => { r.rawSha256 = fakeSha; }, `${INTEGRITY}@storedRow.rawSha256`],
      [
        "corrupted unparseable bytes caught by rawSha256 before parsing",
        TRACK_KEY,
        (r) => { r.pinnedRawBytes = utf8("{{{corrupt"); },
        `${INTEGRITY}@storedRow.rawSha256`,
      ],
      [
        "templateDigestSha256",
        TRACK_KEY,
        (r) => { r.templateDigestSha256 = fakeSha; },
        `${INTEGRITY}@storedRow.templateDigestSha256`,
      ],
      [
        "presentationDigest",
        TRACK_KEY,
        (r) => { r.presentationDigest = fakeSha; },
        `${INTEGRITY}@storedRow.presentationDigest`,
      ],
      ["pinsDigest", TRACK_KEY, (r) => { r.pinsDigest = fakeSha; }, `${INTEGRITY}@storedRow.pinsDigest`],
      ["bundleDigest", TRACK_KEY, (r) => { r.bundleDigest = fakeSha; }, `${INTEGRITY}@storedRow.bundleDigest`],
      [
        "mappingDigestSha256",
        TRACK_KEY,
        (r) => { r.mappingDigestSha256 = fakeSha; },
        `${INTEGRITY}@storedRow.mappingDigestSha256`,
      ],
      [
        "metamodelVersion legacy-v0",
        TRACK_KEY,
        (r) => { r.metamodelVersion = "engram.metamodel/legacy-v0"; },
        `${INTEGRITY}@storedRow.metamodelVersion`,
      ],
      ["locked true on v1", TRACK_KEY, (r) => { r.locked = true; }, `${INTEGRITY}@storedRow.locked`],
      [
        "nodeTypeIds tampered",
        TRACK_KEY,
        (r) => { r.nodeTypeIds = ["InjectedType"]; },
        `${INTEGRITY}@storedRow.nodeTypeIds`,
      ],
      ["parentPin tampered", TRACK_KEY, (r) => { r.parentPin = ARCHI_V1_PIN; }, `${INTEGRITY}@storedRow.parentPin`],
      ["mappingPin tampered", TRACK_KEY, (r) => { r.mappingPin = ARCHI_V1_PIN; }, `${INTEGRITY}@storedRow.mappingPin`],
      [
        "v1 bundle leading whitespace",
        TRACK_KEY,
        (r) => { r.pinnedBundleJson = ` ${r.pinnedBundleJson as string}`; },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "v1 bundle extra key / __proto__",
        TRACK_KEY,
        (r) => { r.pinnedBundleJson = `{"__proto__":{},${(r.pinnedBundleJson as string).slice(1)}`; },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "v1 bundle presentationHash deleted",
        TRACK_KEY,
        (r) => {
          const b = JSON.parse(r.pinnedBundleJson as string);
          delete b.presentationHash;
          r.pinnedBundleJson = jcs(b);
        },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "v1 bundle profile altered",
        TRACK_KEY,
        (r) => {
          const b = JSON.parse(r.pinnedBundleJson as string);
          b.profile = { ...b.profile, id: "tampered" };
          r.pinnedBundleJson = jcs(b);
        },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "bridge composedLineagePins null",
        BRIDGE_KEY,
        (r) => { r.composedLineagePins = null; },
        `${INTEGRITY}@storedRow.composedLineagePins`,
      ],
      [
        "bridge composedLineagePins single-defect extra undefined key",
        BRIDGE_KEY,
        (r) => {
          const pin = validBridgeRow.composedLineagePins[0] as unknown as Loose;
          r.composedLineagePins = [{ ...pin, evilPin: undefined }];
        },
        `${INTEGRITY}@storedRow.composedLineagePins[0].evilPin`,
      ],
      [
        "bridge bundle registries tampered",
        BRIDGE_KEY,
        (r) => {
          const b = JSON.parse(r.pinnedBundleJson as string);
          b.registries = {};
          r.pinnedBundleJson = jcs(b);
        },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "bridge bundle composedLineagePins tampered",
        BRIDGE_KEY,
        (r) => {
          const b = JSON.parse(r.pinnedBundleJson as string);
          b.composedLineagePins = [];
          r.pinnedBundleJson = jcs(b);
        },
        `${INTEGRITY}@storedRow.pinnedBundleJson`,
      ],
      [
        "deleted writerMandate on track",
        TRACK_KEY,
        (r) => { r.writerMandate = null; },
        `${INTEGRITY}@storedRow.writerMandate`,
      ],
      [
        "injected writerMandate on engram",
        BRIDGE_KEY,
        (r) => { r.writerMandate = validTrackRow.writerMandate; },
        `${INTEGRITY}@storedRow.writerMandate`,
      ],
      [
        "stored writerMandate session-only right",
        TRACK_KEY,
        (r) => { r.writerMandate = { ...(r.writerMandate as Loose), rights: ["session:write"] }; },
        `${INTEGRITY}@storedRow.writerMandate.rights`,
      ],
      [
        "stored writerMandate alg=none",
        TRACK_KEY,
        (r) => {
          const m = structuredClone(r.writerMandate) as Loose;
          (m.signatures as Loose[])[0]!.alg = "none";
          r.writerMandate = m;
        },
        `${INTEGRITY}@storedRow.writerMandate.signatures[0].alg`,
      ],
      [
        "stored writerMandate expiresAt === registeredAtIso",
        TRACK_KEY,
        (r) => { r.writerMandate = { ...(r.writerMandate as Loose), expiresAt: NOW }; },
        `${INTEGRITY}@storedRow.writerMandate.expiresAt`,
      ],
      [
        "numeric registeredAtIso",
        TRACK_KEY,
        (r) => { r.registeredAtIso = 12345; },
        `${INTEGRITY}@storedRow.registeredAtIso`,
      ],
      ["extra column on storedRow", TRACK_KEY, (r) => { r.evilCol = 1; }, `${INTEGRITY}@storedRow.evilCol`],
      [
        "extra undefined column on storedRow",
        TRACK_KEY,
        (r) => { r.evilCol = undefined; },
        `${INTEGRITY}@storedRow.evilCol`,
      ],
    ];
    for (const [label, key, mutate, expected] of v1Tampers) {
      const pop = await populated();
      pop.table.corrupt(key, mutate);
      const res = await pop.store.resolveTemplateVersion(key);
      expect(res.ok, label).toBe(false);
      expect(res.status, label).toBe("refused-integrity-mismatch");
      expect(sites(res), label).toEqual([expected]);
    }

    // 6. Invalid metamodel documents inside pinnedRawBytes (with matching rawSha256) never hydrate (kills M59, M60).
    const invalidDocs: ReadonlyArray<readonly [string, unknown]> = [
      ["bad id_prefix + dangling relation + D7 PII", {
        metamodel_version: "engram.metamodel/v1",
        lineage: "track",
        id: TRACK_ID,
        version: "1.0.0",
        node_types: { Bad: { id_prefix: "123-BAD", definition: "Contact admin@secret-corp.com" } },
        relation_types: { r: { source_types: ["NonExistent"], target_types: ["Bad"] } },
      }],
      ["null node_types", {
        metamodel_version: "engram.metamodel/v1",
        lineage: "track",
        id: TRACK_ID,
        version: "1.0.0",
        node_types: null,
      }],
      ["external registry target caught exclusively by composition gate", bridgeTemplate((tpl) => {
        (tpl.registries as Loose).ext_reg = {
          source: "registries/ext.csv",
          id_column: "id",
          label_column: "label",
          node_type: "archi_v1:actor",
        };
      })],
    ];
    for (const [label, badDoc] of invalidDocs) {
      const pop = await populated();
      const targetKey = label.includes("composition gate") ? BRIDGE_KEY : TRACK_KEY;
      const raw = jcs(badDoc);
      pop.table.corrupt(targetKey, (row) => {
        row.pinnedRawBytes = utf8(raw);
        row.rawSha256 = sha256(raw);
      });
      const res = await pop.store.resolveTemplateVersion(targetKey);
      expect(res.ok, label).toBe(false);
      expect(res.status, label).toBe("refused-integrity-mismatch");
      expect(sites(res), label).toEqual([`${INTEGRITY}@storedRow.pinnedRawBytes`]);
    }

    // 7. Failing/misbehaving storage ports never throw or reject; read-back verifies persistence (kills M62, M65).
    const throwingStorage: LineageRegistryStoragePort = {
      getRow: () => { throw new Error("db-down"); },
      putRow: () => Promise.reject(new Error("write-failed")),
      listRows: () => Promise.reject(new Error("list-failed")),
    };
    const openFail = await openLineageRegistryStore({ storage: throwingStorage, clock: fixedClock() });
    expect(openFail.ok).toBe(false);
    expect(openFail.status).toBe("refused-integrity-mismatch");
    expect(sites(openFail)).toEqual([`${INTEGRITY}@storage.getRow`]);

    // Storage that silently ignores bootstrap putRow refuses open.
    const dropSeed = tableStorage();
    dropSeed.answers.putRow = () => undefined;
    const dropSeedRes = await openLineageRegistryStore({ storage: dropSeed.storage, clock: fixedClock() });
    expect(dropSeedRes.ok).toBe(false);
    expect(sites(dropSeedRes)).toEqual([`${INTEGRITY}@storage.putRow`]);

    // Storage that silently mutates a written row refuses registerTemplateVersion on read-back.
    const corruptWrite = tableStorage();
    const cwStore = await opened({ storage: corruptWrite.storage });
    corruptWrite.answers.putRow = (row) => {
      corruptWrite.rows.set(keyTextOf(row), { ...row, originTxId: "tampered-tx" });
    };
    const cwRes = await cwStore.registerTemplateVersion(trackRequest());
    expect(cwRes.status).toBe("refused-integrity-mismatch");
    expect(sites(cwRes)).toEqual([`${INTEGRITY}@storage.putRow`]);

    // 8. createInMemoryLineageRegistryStorage: single-read, isolated copies, never throws on Proxies/invalid inputs.
    const mem = createInMemoryLineageRegistryStorage();
    const countedRow = counting({ ...ARCHI_V1_BOOTSTRAP_RECORD } as unknown as Loose);
    mem.putRow(countedRow.proxy as unknown as LineageRegistryStoredRow);
    expect(countedRow.traps.get ?? 0).toBe(0);
    expect(countedRow.traps["descriptor:lineage"]).toBe(1);
    const fetched = mem.getRow(ARCHI_V1_BOOTSTRAP_KEY) as LineageRegistryStoredRow | null;
    expect(fetched).not.toBeNull();
    fetched!.pinnedRawBytes[0] = 0;
    const fetchedAgain = mem.getRow(ARCHI_V1_BOOTSTRAP_KEY) as LineageRegistryStoredRow | null;
    expect(fetchedAgain!.pinnedRawBytes[0]).toBe(ARCHI_V1_BOOTSTRAP_RECORD.pinnedRawBytes[0]);
    for (const hostile of [null, undefined, revokedProxy(), throwingProxy(), { ...ARCHI_V1_BOOTSTRAP_KEY, extra: 1 }]) {
      expect(mem.getRow(hostile as LineageRegistryKey)).toBeNull();
      expect(() => mem.putRow(hostile as LineageRegistryStoredRow)).not.toThrow();
      if (hostile !== undefined) expect(mem.listRows(hostile as ListTemplatesFilter)).toEqual([]);
    }
    expect(Object.isFrozen(mem.listRows())).toBe(true);
  });

  it(
    "enforces branded internals at compile time (@ts-expect-error negative control) and exact 8-file public API",
    () => {
      // 1. Verify R-1: no 9th file src/lineage-registry/index.ts exists; exact 9 public runtime exports, 0 internals.
      const storePath = fileURLToPath(new URL("../src/lineage-registry/store.ts", import.meta.url));
      const tsconfigPath = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
      const forbiddenIndexPath = fileURLToPath(new URL("../src/lineage-registry/index.ts", import.meta.url));
      expect(existsSync(forbiddenIndexPath)).toBe(false);

      const expectedRuntimeExports = [
        "ARCHI_V1_BOOTSTRAP_KEY",
        "ARCHI_V1_BOOTSTRAP_RECORD",
        "LINEAGE_REGISTRATION_RIGHTS",
        "LINEAGE_REGISTRY_PORT_VERSION",
        "LINEAGE_SOLE_AUTHOR_PROVIDER",
        "createInMemoryLineageRegistryStorage",
        "createLineageRegistryStore",
        "openLineageRegistryStore",
        "verifySignedH2AMandate",
      ];
      expect(Object.keys(registryApi).sort()).toEqual(expectedRuntimeExports);
      for (const name of expectedRuntimeExports) {
        expect(name in rootApi, `rootApi.${name}`).toBe(true);
      }
      expect(LINEAGE_REGISTRY_PORT_VERSION).toBe("engram.lineage-registry/v1");

      // 2. Compile-time brand proof: baseline store.ts compiles with 0 errors (all @ts-expect-error consumed),
      //    and stripping @ts-expect-error from brandsAreRequired triggers exact TS2345/TS2322 on every single line.
      const source = readFileSync(storePath, "utf8");
      const proofStart = source.indexOf("function brandsAreRequired(");
      expect(proofStart).toBeGreaterThan(0);
      const lines = source.split("\n");
      const expectedErrorLines: number[] = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i]!.includes("// @ts-expect-error")) expectedErrorLines.push(i + 2);
      }
      expect(expectedErrorLines.length).toBeGreaterThanOrEqual(24);

      const cfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
      const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, dirname(tsconfigPath));
      const compileStore = (overrideText?: string) => {
        const options: ts.CompilerOptions = { ...parsed.options, types: ["node"], noEmit: true };
        const host = ts.createCompilerHost(options);
        if (overrideText !== undefined) {
          const origGetSourceFile = host.getSourceFile.bind(host);
          host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
            if (fileName === storePath) {
              return ts.createSourceFile(fileName, overrideText, languageVersion, true);
            }
            return origGetSourceFile(fileName, languageVersion, onError, shouldCreate);
          };
        }
        const program = ts.createProgram([storePath], options, host);
        return ts
          .getPreEmitDiagnostics(program, program.getSourceFile(storePath))
          .filter((d) => d.file?.fileName === storePath);
      };

      const baselineDiagnostics = compileStore();
      expect(baselineDiagnostics).toEqual([]);

      const stripped =
        source.slice(0, proofStart) +
        source
          .slice(proofStart)
          .replace(/^\s*\/\/ @ts-expect-error.*$/gm, "  // directive stripped for negative control");
      const strippedDiagnostics = compileStore(stripped);
      const actualErrorLines = strippedDiagnostics
        .map((d) => (d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : -1))
        .sort((a, b) => a - b);
      expect(actualErrorLines).toEqual(expectedErrorLines);
      for (const diag of strippedDiagnostics) {
        expect([2322, 2345, 2769]).toContain(diag.code);
      }
    },
  );
});

it("captures every column and byte of the offline Archi predecessor and prepares the next lock", () => {
  const { pinnedRawBytes, ...columns } = ARCHI_V1_BOOTSTRAP_RECORD;
  expect({ ...columns, pinnedRawBytes: textOf(pinnedRawBytes) }).toEqual(frozenArchiRow);
  const next = archiBootstrapRecord0xy();
  expect(next).toMatchObject({
    lineage: "archi", templateId: "archi", templateVersion: "0.2.0", locked: true,
    metamodelVersion: "engram.metamodel/legacy-v0",
    rawSha256: "sha256:2d8ccba9402d5656a581abd9179b023a9a6b2dad393230ed01573e0ddd84a35a",
    templateDigestSha256: "sha256:cc9a011c5a3f9186137ee7c838f2592b9131e8c98aef86fdbe4a0cc1f4104587",
    provenance: { sourceRevision: "builtin:archi@0.2.0" }, originTxId: "bootstrap:archi@0.2.0",
  });
  expect(sha256(next.pinnedRawBytes)).toBe(next.rawSha256);
  const bundle = JSON.parse(next.pinnedBundleJson);
  expect(bundle.schema).toBe("engram.profile-bundle/v1");
  expect(jcs(bundle.documentProjection)).toBe(textOf(next.pinnedRawBytes));
  expect(sha256(jcs({ schema: bundle.schema, document: bundle.documentProjection, registries: {}, registriesMode: "bindings-only" }))).toBe(next.bundleDigest);
});
