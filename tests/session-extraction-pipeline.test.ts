import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { expect, it } from "vitest";
import { projectTrackReview } from "../src/extraction-batch.js";
import { build } from "tsup";
import config from "../tsup.config.js";
import { clusterMeshIsolation, scanInstalledClosure } from "../scripts/substrate-tarball-acceptance.mjs";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { bundleProfile } from "../src/profile-bundle.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { sessionExtractionRunner } from "../src/session-extraction-adapter.js";
import { readClaimDocuments } from "../src/annotation-authority/collection.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";
import { fromInternalDigest } from "../src/ontology-guardian/digests.js";
import {
  EXTRACTION_SEMANTICS_VERSION,
  runSessionExtraction,
  type SessionExtractionPorts,
  type SessionExtractionSliceInput,
} from "../src/extraction-batch.js";
import {
  createEngramSessionIngestFront,
  type ExtractedCandidateItem,
  type ExtractionBackendKind,
  type SessionExtractionProposalBatch,
} from "../src/session-front-contracts.js";
import type { MetamodelTemplateDocument } from "../src/metamodel/types.js";

it("pins the extraction semantics version", () => {
  expect(EXTRACTION_SEMANTICS_VERSION).toBe("engram-extraction-semantics/2");
});

const invalidVerdict = {
  ok: false,
  error: {
    code: "INVALID_SCHEMA",
    operation: "capture",
    message: "Invalid Track control verdict.",
    retryable: false,
  },
};

it("a project candidate never enters accepted_current without a Track control verdict", () => {
  const dispositions = ["stays-proposed", "accepted", "refused"];
  const states = [
    ["proposed", "pending"],
    ["recorded-bounded-type", "accepted_current"],
    ["promotion-draft-awaiting-third-party", "pending"],
    ["approved", "accepted_current"],
    ["rejected", "rejected"],
  ];
  const combinations = [
    [null, [0, -1, -1]],
    ["allow", [-1, 1, -1]],
    ["flag-for-borne-review", [2, 3, -1]],
    ["block", [-1, -1, 4]],
  ] as const;
  for (const [verdict, indices] of combinations) {
    for (const [i, proposalDisposition] of dispositions.entries()) {
      const expected = states[indices[i]!];
      const record = {
        verdictAuthority: "track",
        verdict,
        proposalDisposition,
      };
      expect(projectTrackReview(record)).toStrictEqual(
        expected
          ? {
              ok: true,
              value: {
                reviewStatus: expected[0],
                substrateState: expected[1],
              },
            }
          : invalidVerdict,
      );
      expect(
        projectTrackReview({
          ...record,
          verdictAuthority: "engram",
        }),
      ).toStrictEqual(invalidVerdict);
    }
  }
});

it("rejects missing, undefined and unknown verdicts, surplus fields and unreadable objects", () => {
  const base = {
    verdictAuthority: "track",
    proposalDisposition: "stays-proposed",
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const value of [
    base,
    {
      ...base,
      verdict: undefined,
    },
    {
      ...base,
      verdict: "unknown",
    },
    {
      ...base,
      verdict: null,
      state: "accepted_current",
    },
    revoked.proxy,
    {
      ...base,
      get verdict() {
        throw new Error("unreadable");
      },
    },
  ]) {
    expect(projectTrackReview(value)).toStrictEqual(invalidVerdict);
  }
  const reads: PropertyKey[] = [];
  const control = new Proxy(
    {
      ...base,
      verdict: null,
    },
    {
      getOwnPropertyDescriptor(target, key) {
        reads.push(key);
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );
  expect(projectTrackReview(control)).toStrictEqual({
    ok: true,
    value: {
      reviewStatus: "proposed",
      substrateState: "pending",
    },
  });
  expect(reads).toStrictEqual(["verdictAuthority", "proposalDisposition", "verdict"]);
});

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const meshEntries = [
  "./session-front-contracts",
  "./extraction-batch",
  "./profile-bundle",
  "./llm-mesh",
  "./memory-substrate",
  "./mcp-memory",
];
const isolation = {
  checked: meshEntries,
  missing: ["./metamodel"],
  violations: [],
};

it(
  "no public subpath that cluster-mesh consumes reaches llm-execution, an AI SDK, mistral-ocr or an API-key " +
    "environment read, by import graph and by packed chunk",
  async () => {
    if (!Array.isArray(config)) throw Error("Missing build targets");
    const esm = config[0]!;
    for (const target of config.slice(0, 2)) {
      const mesh = (target.external ?? []).filter((name) => String(name).startsWith("@sentropic/llm-mesh"));
      expect(mesh).toStrictEqual(["@sentropic/llm-mesh", "@sentropic/llm-mesh/*"]);
    }
    expect(clusterMeshIsolation(".", manifest, esm.entry)).toStrictEqual(isolation);
    const scratch = mkdtempSync(join(tmpdir(), "engram-extraction-pack-"));
    try {
      const staging = join(scratch, "staging");
      mkdirSync(staging);
      writeFileSync(join(staging, "package.json"), JSON.stringify(manifest));
      await build({
        ...esm,
        outDir: join(staging, "dist"),
        config: false,
        dts: false,
        silent: true,
      });
      const archive = execFileSync(
        "npm",
        ["pack", "--offline", "--ignore-scripts", "--silent", "--pack-destination", scratch],
        {
          cwd: staging,
          encoding: "utf8",
        },
      ).trim();
      execFileSync("tar", ["-xzf", join(scratch, archive), "-C", scratch]);
      const packed = join(scratch, "package");
      const inventory = JSON.parse(readFileSync(join(packed, "package.json"), "utf8"));
      expect(clusterMeshIsolation(packed, inventory)).toStrictEqual(isolation);
      const chunk = join(packed, "dist", "session-probe.js");
      appendFileSync(
        join(packed, inventory.exports["./llm-mesh"].import),
        '\nimport "./session-probe.js";',
      );
      writeFileSync(
        chunk,
        [
          'export * from "ai";',
          'require("mistral-ocr");',
          'import("@ai-sdk/example");',
          "const env = process.env;",
          "void env.FIRST_API_KEY;",
          'process["env"]["SECOND_API_KEY"] = "changed";',
          "const { THIRD_API_KEY } = process.env;",
        ].join("\n"),
      );
      const sources = ["../src/node-descriptions.ts", "../node_modules/ai/a.js"];
      writeFileSync(chunk + ".map", JSON.stringify({ sources }));
      const hits = [
        "../node_modules/ai/a.js",
        "../src/node-descriptions.ts",
        "@ai-sdk/example",
        "FIRST_API_KEY",
        "SECOND_API_KEY",
        "THIRD_API_KEY",
        "ai",
        "mistral-ocr",
      ];
      expect(clusterMeshIsolation(packed, inventory)).toStrictEqual({
        ...isolation,
        violations: hits.map((hit) => "dist/session-probe.js: " + hit),
      });
      process.stdout.write("source-gap: ./metamodel\n");
    } finally {
      rmSync(scratch, {
        recursive: true,
        force: true,
      });
    }
  },
  120_000,
);

const instant = "2025-01-15T12:00:00.000Z";
const scope = {
  tenantId: "tenant",
  workspaceId: "workspace",
};
const session = {
  ...scope,
  derivedWorktreeId: "wt:" + "1".repeat(64),
  sessionPseudoId: "sess_pseudo:123",
};
const template = {
  metamodel_version: "engram.metamodel/v1",
  lineage: "track",
  id: "work",
  version: "1.0.0",
  node_types: {
    item: {
      definition: "Work item",
      attributes: {
        title: {
          kind: "string",
          required: true,
        },
        details: {
          kind: "record",
          attributes: { done: { kind: "boolean" } },
        },
      },
    },
  },
  relation_types: {
    follows: {
      source_types: ["item"],
      target_types: ["item"],
    },
  },
} as const;
const full = bundleProfile(canonicalBytes(template), {});
if (!full.ok) throw Error(JSON.stringify(full));
const pin = {
  lineage: "track",
  templateId: "work",
  templateVersion: "1.0.0",
  templateDigestSha256: fromInternalDigest(full.bundle.profileHash),
} as const;
const active = {
  domain: "project",
  templateRef: pin,
  profileBundleJson: canonicalBytes(full.bundle),
} as const;

async function registerTemplate(
  lineage: "track" | "h2a" = "track",
  document: MetamodelTemplateDocument = template,
) {
  const key = createPrivateKey({
    key: Buffer.from("302e020100300506032b657004220420" + "12".repeat(32), "hex"),
    format: "der",
    type: "pkcs8",
  });
  const publicKeyPem = createPublicKey(key).export({
    format: "pem",
    type: "spki",
  });
  const registry = createLineageRegistryStore({
    clock: { now: () => instant },
    trustRoot: { resolvePublicKey: () => ({ publicKeyPem }) },
  });
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "mandate-event",
    type: "event",
    artifactKind: "MANDATE",
    createdAt: instant,
    actor: {
      instance: "issuer",
      role: "PRINCIPAL",
      scope: "workspace",
    },
    body: {
      kind: "MANDATE",
      id: "mandate",
      instance: "publisher",
      role: "AGENTS",
      scope: "workspace",
      rights: ["engram:register-template:" + lineage],
    },
  };
  const signature = sign(null, Buffer.from(canonicalBytes(unsigned)), key).toString("base64");
  const result = await registry.registerTemplateVersion({
    template: {
      ...document,
      lineage,
    },
    callerProvider: "sentropic." + lineage,
    originTxId: "tx-1",
    provenance: {
      sourceRepo: "track",
      sourcePath: "track.ontology.yaml",
      sourceRevision: "rev-1",
    },
    wireEnvelope: {
      ...unsigned,
      signatures: [
        {
          by: "issuer-key",
          alg: "ed25519",
          value: signature,
        },
      ],
    },
  });
  if (result.status !== "accepted") throw Error(JSON.stringify(result));
  return registry;
}

const rawEvents = ["a", "b", "c", "d"].map((id) => ({
  eventRecordId: id,
  citation: {
    citation_id: id,
    source_ref: id,
    locator: {
      scheme: "session-db",
      value: "entry-" + id,
    },
    content_digest: `sha256:${id.repeat(64)}` as const,
  },
}));
const slice: SessionExtractionSliceInput = {
  ...session,
  rawEvents,
  activeTemplateBundles: [active],
  d6ContentAuthorized: false,
};
const item: ExtractedCandidateItem = {
  localCandidateKey: "first",
  domain: "project",
  templateRef: pin,
  candidateEntityTypeId: "item",
  attributes: { title: "first" },
  validTime: { t: 1 },
  sourceEventRecordIds: ["b", "a"],
  candidateRelations: [],
  citations: [],
};
function batchFor(kind: ExtractionBackendKind): SessionExtractionProposalBatch {
  return {
    ...session,
    schemaVersion: "engram.session-extraction/v1",
    idempotencyKey: "extraction-session-" + kind,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    authorization: { credential: "capture-grant" },
    deadlineAt: "2025-01-16T12:00:00.000Z",
    extractor: {
      kind,
      modelOrAdapterId: "adapter",
      llmMeshAttemptRef: "attempt-" + kind,
      extractionSemanticsVersion: "engram-extraction-semantics/2",
    },
    sourceEventRecordIds: ["a", "b", "c", "d"],
    candidates: [
      item,
      {
        ...item,
        localCandidateKey: "private",
        attributes: { title: "private" },
        sourceEventRecordIds: ["c"],
      },
    ],
  };
}

function capture(kind: ExtractionBackendKind = "session-llm", batch = batchFor(kind)) {
  const writes: SessionExtractionProposalBatch[] = [];
  const calls: SessionExtractionSliceInput[] = [];
  const front = createEngramSessionIngestFront({
    clock: { now: () => Date.parse(instant) },
    getReadySlices: () => ({ readySlices: [] }),
    authorize: () => ({
      ok: true,
      value: { hasMemoryIdentity: true },
    }),
    screenCandidate: ({ candidate }) => ({
      ok: true,
      value: candidate.attributes.title === "private" ? "withheld" : "allow",
    }),
    store: {
      transact: (_scope, apply) =>
        apply({
          cursor: "1",
          readReplay: async () => undefined,
          write: async () => {},
          readEvent: async (id) =>
            rawEvents.some((event) => event.eventRecordId === id)
              ? {
                  scope,
                  disposition: "pending_extraction",
                }
              : undefined,
        }),
    },
  });
  const ports: SessionExtractionPorts = {
    strategy: {
      backendKind: kind,
      adapterId: "adapter",
      extractSlice: async (input) => {
        calls.push(input);
        return {
          ok: true,
          value: batch,
        };
      },
    },
    attemptRef: "attempt-" + kind,
    resolveTemplateVersion: createLineageRegistryStore().resolveTemplateVersion,
    recordExtraction: (proposal) => {
      writes.push(proposal);
      return front.recordExtraction(proposal);
    },
  };
  return {
    calls,
    writes,
    ports,
  };
}

const failure = (code: string, message: string, retryable = false) => ({
  ok: false,
  error: {
    code,
    message,
    operation: "capture",
    retryable,
  },
});
const unknownPin = failure("REGISTRY_VERSION_UNAVAILABLE", "Unknown template pin.");

it("a project candidate with an unknown template reference fails REGISTRY_VERSION_UNAVAILABLE", async () => {
  const { ports, writes, calls } = capture();
  expect(await runSessionExtraction(slice, ports)).toStrictEqual(unknownPin);
  expect([calls, writes]).toStrictEqual([[], []]);
  const registry = await registerTemplate();
  const batch = batchFor("session-llm");
  const foreign = capture("session-llm", {
    ...batch,
    candidates: [
      {
        ...item,
        templateRef: {
          ...pin,
          templateId: "other",
        },
      },
    ],
  });
  const foreignPorts = {
    ...foreign.ports,
    resolveTemplateVersion: registry.resolveTemplateVersion,
  };
  expect(await runSessionExtraction(slice, foreignPorts)).toStrictEqual(unknownPin);
  expect(foreign.writes).toStrictEqual([]);
});

const projectReceipts = {
  "light-permanent-llm": {
    status: "committed",
    batchCursor: "1",
    outcomes: [
      {
        localCandidateKey: "first",
        candidateId: "candidate_6qlbdxxmv76t2utipywlrrhl3qlygvmd7lywaxrsvy2hzjh5fegq",
        domain: "project",
        reviewStatus: "proposed",
        verdictAuthority: "track",
        recordDigest: "sha256:f41611deecaffd3d52687e2cb8c4ebdc17835583faf1605e32ae347ca4fd290d",
      },
    ],
    d7BlockedKeys: ["private"],
    sourceDispositions: {
      a: "proposed",
      b: "proposed",
      c: "withheld_d7",
      d: "empty_verified",
    },
    transactionReceiptDigest: "sha256:80626cc9ea6c4ffe0eab32dde467bb6510642179e73a07883c336e7435a09c17",
  },
  "session-llm": {
    status: "committed",
    batchCursor: "1",
    outcomes: [
      {
        localCandidateKey: "first",
        candidateId: "candidate_swm6jowj6dwpwbduq7a5pmdx32hrrszyff2citul4bsz5l5ba5fa",
        domain: "project",
        reviewStatus: "proposed",
        verdictAuthority: "track",
        recordDigest: "sha256:9599e4bac9f0ecfb047487c1d7b077de8f18cb382974244e8be0659eafa1074a",
      },
    ],
    d7BlockedKeys: ["private"],
    sourceDispositions: {
      a: "proposed",
      b: "proposed",
      c: "withheld_d7",
      d: "empty_verified",
    },
    transactionReceiptDigest: "sha256:e33890fd01f259ffb3e534f343e6d93ba36fdc0d94f50c1835e7f0878a29be3a",
  },
  "specialized-model": {
    status: "committed",
    batchCursor: "1",
    outcomes: [
      {
        localCandidateKey: "first",
        candidateId: "candidate_sbudcw4iefqsy6cmkc6e2gveymmztjkc3u25imb5hsdbvpxpomza",
        domain: "project",
        reviewStatus: "proposed",
        verdictAuthority: "track",
        recordDigest: "sha256:9068315b8821612c784c50bc4d1aa4c31999a542dd35d4303d3c861abeef7332",
      },
    ],
    d7BlockedKeys: ["private"],
    sourceDispositions: {
      a: "proposed",
      b: "proposed",
      c: "withheld_d7",
      d: "empty_verified",
    },
    transactionReceiptDigest: "sha256:161324eb9df3cd4e743eb7fcaf930c00237959fb37a53ae799fcd21c868576bb",
  },
} as const;

it(
  "the three extraction backends run through recordExtraction with their attempt reference, " +
    "the five-state review bijection and the source dispositions",
  async () => {
    const { resolveTemplateVersion } = await registerTemplate();
    for (const kind of ["light-permanent-llm", "session-llm", "specialized-model"] as const) {
      const batch = batchFor(kind);
      const { ports, writes, calls } = capture(kind, batch);
      const actual = await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
      });
      const [a, b, c] = rawEvents.map((event) => event.citation);
      const first = {
        ...item,
        citations: [a!, b!],
      };
      const second = {
        ...batch.candidates[1]!,
        citations: [c!],
      };
      expect(actual).toStrictEqual({
        ok: true,
        value: projectReceipts[kind],
      });
      expect(writes).toStrictEqual([
        {
          ...batch,
          candidates: [first, second],
        },
      ]);
      expect(calls).toStrictEqual([slice]);
    }
  },
);

it("binds every source, scope coordinate, kind, adapter and attempt to the routed batch", async () => {
  const { resolveTemplateVersion } = await registerTemplate();
  const batch = batchFor("session-llm");
  for (const change of [
    { tenantId: "elsewhere" },
    { workspaceId: "elsewhere" },
    { derivedWorktreeId: "wt:" + "2".repeat(64) },
    { sessionPseudoId: "sess_pseudo:456" },
    { sourceEventRecordIds: ["a", "b", "c"] },
    { sourceEventRecordIds: ["a", "b", "c", "d", "e"] },
  ]) {
    const { ports, writes } = capture("session-llm", {
      ...batch,
      ...change,
    });
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
      }),
    ).toStrictEqual(failure("INVALID_SCHEMA", "Extraction does not match its committed slice."));
    expect(writes).toStrictEqual([]);
  }
  for (const change of [
    { kind: "specialized-model" as const },
    { modelOrAdapterId: "different" },
    { llmMeshAttemptRef: "different" },
    { extractionSemanticsVersion: "different" },
  ]) {
    const { ports, writes } = capture("session-llm", {
      ...batch,
      extractor: {
        ...batch.extractor,
        ...change,
      },
    });
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
      }),
    ).toStrictEqual(failure("INVALID_SCHEMA", "Extraction does not match its mesh attempt."));
    expect(writes).toStrictEqual([]);
  }
});

it("validates nested candidate attributes, relations and citations against their template and events", async () => {
  const { resolveTemplateVersion } = await registerTemplate();
  const batch = batchFor("session-llm");
  for (const change of [
    { attributes: {} },
    {
      attributes: {
        title: "ok",
        details: { extra: true },
      },
    },
    {
      attributes: {
        extra: true,
        title: "ok",
      },
    },
    { attributes: { title: 9 } },
    { candidateEntityTypeId: "toString" },
    { domain: "harness" as const },
    {
      candidateRelations: [
        {
          relationTypeId: "other",
          targetRef: "first",
        },
      ],
    },
    {
      candidateRelations: [
        {
          relationTypeId: "follows",
          targetRef: "first",
          attributes: { extra: true },
        },
      ],
    },
  ]) {
    const { ports, writes } = capture("session-llm", {
      ...batch,
      candidates: [
        {
          ...item,
          ...change,
        },
      ],
    });
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
      }),
    ).toStrictEqual(failure("INVALID_SCHEMA", "Candidate does not fit its registered template."));
    expect(writes).toStrictEqual([]);
  }
  const { ports, writes } = capture("session-llm", {
    ...batch,
    candidates: [
      {
        ...item,
        citations: [rawEvents[3]!.citation],
      },
    ],
  });
  expect(
    await runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion,
    }),
  ).toStrictEqual(failure("INVALID_SCHEMA", "Ungrounded citation."));
  expect(writes).toStrictEqual([]);
});

it("finds provider access one installed dependency beyond an exported chunk", () => {
  const scratch = mkdtempSync(join(tmpdir(), "engram-extraction-closure-"));
  try {
    const pkg = join(scratch, "node_modules", "neutral-host");
    mkdirSync(pkg, { recursive: true });
    const testPackage = {
      name: "neutral-host",
      type: "module",
      exports: "./host.js",
    };
    writeFileSync(join(pkg, "package.json"), JSON.stringify(testPackage));
    const dep = join(pkg, "host.js");
    writeFileSync(dep, 'export * from "mistral-ocr/fixture";\nvoid process.env.HOST_API_KEY;');
    const entry = join(scratch, "entry.mjs");
    writeFileSync(entry, 'import "neutral-host";');
    expect(scanInstalledClosure([entry], scratch, true)).toStrictEqual([
      {
        file: dep,
        specifier: "HOST_API_KEY",
        kind: "provider-access",
      },
      {
        file: dep,
        specifier: "mistral-ocr/fixture",
        kind: "provider-access",
      },
    ]);
  } finally {
    rmSync(scratch, {
      recursive: true,
      force: true,
    });
  }
});

it("rejects mismatched domain lineages and malformed input before routing", async () => {
  const { ports, calls, writes } = capture();
  const badInput = failure("INVALID_SCHEMA", "Invalid session extraction input.");
  const { d6ContentAuthorized: _auth, ...withoutFlag } = slice;
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const input of [
    withoutFlag,
    ...[null, undefined, "unknown"].map((flag) => ({
      ...slice,
      d6ContentAuthorized: flag,
    })),
    {
      ...slice,
      activeTemplateBundles: [
        {
          ...active,
          domain: "harness",
        },
      ],
    },
    {
      ...slice,
      activeTemplateBundles: [
        {
          ...active,
          templateRef: {
            ...pin,
            lineage: "h2a",
          },
        },
      ],
    },
    {
      ...slice,
      activeTemplateBundles: [
        {
          ...active,
          templateRef: {
            ...pin,
            extra: true,
          },
        },
      ],
    },
    {
      ...slice,
      rawEvents: [revoked.proxy],
    },
    revoked.proxy,
    {
      ...slice,
      get tenantId() {
        throw Error("unreadable");
      },
    },
    {
      ...slice,
      rawEvents: [
        {
          ...rawEvents[0],
          citation: {
            ...rawEvents[0]!.citation,
            locator: {
              ...rawEvents[0]!.citation.locator,
              extra: true,
            },
          },
        },
      ],
    },
  ]) {
    expect(await runSessionExtraction(input as SessionExtractionSliceInput, ports)).toStrictEqual(
      badInput,
    );
  }
  for (const other of [
    revoked.proxy,
    {
      ...ports,
      strategy: revoked.proxy,
    },
    {
      ...ports,
      extra: "method",
    },
  ]) {
    expect(await runSessionExtraction(slice, other as SessionExtractionPorts)).toStrictEqual(badInput);
  }
  expect([calls, writes]).toStrictEqual([[], []]);
});

it("checks full canonical bundles and their fields before exposing a slice to inference", async () => {
  const { resolveTemplateVersion } = await registerTemplate();
  const { ports, calls, writes } = capture();
  const bundle = JSON.parse(active.profileBundleJson);
  const bad = failure("INVALID_SCHEMA", "Invalid full template bundle.");
  for (const profileBundleJson of [
    "null",
    "{",
    JSON.stringify(bundle, null, 2),
    canonicalBytes({
      ...bundle,
      registriesMode: "bindings-only",
    }),
    canonicalBytes({
      ...bundle,
      extra: 1,
    }),
    canonicalBytes({
      ...bundle,
      presentationHash: "0".repeat(64),
    }),
    canonicalBytes({
      ...bundle,
      profile: {
        ...bundle.profile,
        extra: true,
      },
    }),
    canonicalBytes({
      ...bundle,
      documentProjection: {
        ...bundle.documentProjection,
        id: "other",
      },
    }),
  ]) {
    const input = {
      ...slice,
      activeTemplateBundles: [
        {
          ...active,
          profileBundleJson,
        },
      ],
    };
    expect(
      await runSessionExtraction(input, {
        ...ports,
        resolveTemplateVersion,
      }),
    ).toStrictEqual(bad);
  }
  const found = await resolveTemplateVersion(pin);
  if (!found.ok) throw Error("Missing registered template");
  const otherPin = {
    ...pin,
    templateDigestSha256: rawEvents[0]!.citation.content_digest,
  };
  const otherSlice = {
    ...slice,
    activeTemplateBundles: [
      {
        ...active,
        templateRef: otherPin,
      },
    ],
  };
  const other = {
    ...found,
    record: {
      ...found.record,
      templateEnvelope: otherPin,
    },
  };
  const empty = capture("session-llm", {
    ...batchFor("session-llm"),
    candidates: [],
  });
  expect(
    await runSessionExtraction(otherSlice, {
      ...empty.ports,
      resolveTemplateVersion: async () => other,
    }),
  ).toStrictEqual(unknownPin);
  expect(
    await runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion: async () => other,
    }),
  ).toStrictEqual(unknownPin);
  expect([calls, writes, empty.calls, empty.writes]).toStrictEqual([[], [], [], []]);
});

function once<T extends object>(object: T) {
  const reads: PropertyKey[] = [];
  return new Proxy(object, {
    ownKeys(target) {
      if (reads.includes("keys")) throw Error("repeated enumeration");
      reads.push("keys");
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, key) {
      if (reads.includes(key)) throw Error("repeated descriptor");
      reads.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get(_target, key) {
      if (key === "then") return undefined;
      throw Error("use the descriptor snapshot");
    },
  });
}

it("reads a shared object and a proxied array once and refuses hostile port data without a write", async () => {
  const { resolveTemplateVersion } = await registerTemplate();
  const batch = batchFor("session-llm");
  const attrs = once(item.attributes);
  const proposal = {
    ...batch,
    candidates: batch.candidates.map((candidate) => ({
      ...candidate,
      attributes: attrs,
    })),
  };
  const oneRead = capture("session-llm", proposal);
  const { ports, writes } = capture();
  const stop = failure("CANCELLED", "Caller cancelled.");
  const recorded = await runSessionExtraction(
    once({
      ...slice,
      rawEvents: once([...rawEvents]),
    }),
    {
      ...oneRead.ports,
      resolveTemplateVersion,
      recordExtraction: async () => stop as never,
    },
  );
  expect(recorded).toStrictEqual(stop);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const value of [
    {
      ok: true,
      value: revoked.proxy,
    },
    {
      get ok() {
        throw Error("unreadable");
      },
    },
    {
      ok: false,
      error: { code: "unknown" },
    },
    {
      ok: true,
      value: batch,
      extra: true,
    },
  ]) {
    const strategy = {
      ...ports.strategy,
      extractSlice: async () => value as never,
    };
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
        strategy,
      }),
    ).toStrictEqual(failure("INVALID_SCHEMA", "Invalid extraction port result."));
  }
  for (const key of ["extractSlice", "resolveTemplateVersion", "recordExtraction"]) {
    const fail = async () => {
      throw revoked.proxy;
    };
    const change =
      key === "extractSlice"
        ? {
            strategy: {
              ...ports.strategy,
              extractSlice: fail,
            },
          }
        : { [key]: fail };
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
        ...change,
      }),
    ).toStrictEqual(failure("STORE_UNAVAILABLE", "Session extraction could not complete.", true));
  }
  expect(writes).toStrictEqual([]);
});

it("refuses a front receipt that promotes a project or substitutes a domain", async () => {
  const { resolveTemplateVersion } = await registerTemplate();
  const { ports } = capture();
  for (const change of [
    { reviewStatus: "accepted-harness-local" },
    {
      domain: "harness",
      verdictAuthority: "h2a",
      reviewStatus: "accepted-harness-local",
    },
    { verdictAuthority: "h2a" },
    { extra: "accepted_current" },
  ]) {
    const recordExtraction: SessionExtractionPorts["recordExtraction"] = async (batch) => {
      const result = await ports.recordExtraction(batch);
      if (!result.ok) return result;
      const outcomes = result.value.outcomes.map((outcome) => ({
        ...outcome,
        ...change,
      }));
      return {
        ok: true,
        value: {
          ...result.value,
          outcomes,
        },
      } as typeof result;
    };
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
        recordExtraction,
      }),
    ).toStrictEqual(failure("INVALID_SCHEMA", "Invalid session extraction receipt."));
  }
});

it("routes a harness template to h2a and merges repeated relations with the committed citations", async () => {
  const { resolveTemplateVersion } = await registerTemplate("h2a");
  const harness = bundleProfile(
    canonicalBytes({
      ...template,
      lineage: "h2a",
    }),
    {},
  );
  if (!harness.ok) throw Error("Invalid harness fixture");
  const ref = {
    ...pin,
    lineage: "h2a",
    templateDigestSha256: fromInternalDigest(harness.bundle.profileHash),
  } as const;
  const input = {
    ...slice,
    activeTemplateBundles: [
      {
        domain: "harness",
        templateRef: ref,
        profileBundleJson: canonicalBytes(harness.bundle),
      },
    ],
  } satisfies SessionExtractionSliceInput;
  const relation = {
    relationTypeId: "follows",
    targetRef: "next",
  };
  const base = {
    ...item,
    domain: "harness",
    templateRef: ref,
  } as const;
  const batch = {
    ...batchFor("specialized-model"),
    candidates: [
      {
        ...base,
        candidateRelations: [relation, relation],
      },
      {
        ...base,
        localCandidateKey: "next",
      },
    ],
  };
  const { ports, writes } = capture("specialized-model", batch);
  const result = await runSessionExtraction(input, {
    ...ports,
    resolveTemplateVersion,
  });
  const citations = [rawEvents[0]!.citation, rawEvents[1]!.citation];
  const candidates = [
    {
      ...base,
      candidateRelations: [relation],
      citations,
    },
    {
      ...base,
      localCandidateKey: "next",
      citations,
    },
  ];
  expect(result).toStrictEqual({
    ok: true,
    value: {
      status: "committed",
      batchCursor: "1",
      outcomes: [
        {
          localCandidateKey: "first",
          candidateId: "candidate_krbgrguzdgfgrirsvy45hbjopzucnhsxjgc3ot5vqgv3l73k3lmq",
          domain: "harness",
          reviewStatus: "proposed",
          verdictAuthority: "h2a",
          recordDigest: "sha256:5442689a99198a68a232ae39d3852e7e68269e574985b74fb581abb5ff6adad9",
        },
        {
          localCandidateKey: "next",
          candidateId: "candidate_dx4cd7usfya4kv6osbqwcnje7lbvt4ciwhcjxaktqzevuuc4o43a",
          domain: "harness",
          reviewStatus: "proposed",
          verdictAuthority: "h2a",
          recordDigest: "sha256:1df821fe922e01c557ce9061613524fac359f048b1c49b815386495a505c7736",
        },
      ],
      d7BlockedKeys: [],
      sourceDispositions: {
        a: "proposed",
        b: "proposed",
        c: "empty_verified",
        d: "empty_verified",
      },
      transactionReceiptDigest:
        "sha256:f00c419e74a04399bd17d1aeda21c2991a71c1acfa3dbd2a79039f76e210c776",
    },
  });
  expect(writes).toStrictEqual([
    {
      ...batch,
      candidates,
    },
  ]);
});

const absent = Symbol("absent");
const fourForms = [absent, null, undefined, "unknown"] as const;
const badInput = failure("INVALID_SCHEMA", "Invalid session extraction input.");
const badReply = failure("INVALID_SCHEMA", "Invalid extraction port result.");
const badReceipt = failure("INVALID_SCHEMA", "Invalid session extraction receipt.");
const badCandidate = failure("INVALID_SCHEMA", "Candidate does not fit its registered template.");
const reachedRecorder = failure("CANCELLED", "Reached recorder.");

/** Change exactly one wire field, retaining explicit undefined separately from omission. */
function change<T>(fixture: T, path: string, value: unknown): T {
  const [key, ...rest] = path.split(".");
  const copy = Array.isArray(fixture) ? [...fixture] : { ...fixture };
  if (rest.length) copy[key!] = change(copy[key!], rest.join("."), value);
  else if (value === absent) delete copy[key!];
  else copy[key!] = value;
  return copy as T;
}

it("requires Track authority and a disposition on every control", () => {
  const proposed = {
    verdictAuthority: "track",
    proposalDisposition: "stays-proposed",
    verdict: null,
  };
  for (const field of ["verdictAuthority", "proposalDisposition"]) {
    for (const value of fourForms)
      expect(projectTrackReview(change(proposed, field, value))).toStrictEqual(invalidVerdict);
  }
});

it("rejects one malformed committed event, citation, template pin or capability before lookup", async () => {
  const { ports, calls, writes } = capture();
  const lookups: unknown[] = [];
  const guarded = {
    ...ports,
    resolveTemplateVersion: async (key: unknown) => {
      lookups.push(key);
      return ports.resolveTemplateVersion(key);
    },
  };
  const invalidFields: [string, unknown][] = [
    ["extra", 0],
    ["tenantId", ""],
    ["workspaceId", ""],
    ["derivedWorktreeId", "wt:12"],
    ["sessionPseudoId", "sess_pseudo:xyz"],
    ["rawEvents", []],
    ["rawEvents", {}],
    ["rawEvents.0.extra", 1],
    ["rawEvents.0.eventRecordId", ""],
    ["rawEvents.1.eventRecordId", "a"],
    ["rawEvents.1.citation.citation_id", "a"],
    ["rawEvents.0.citation.citation_id", ""],
    ["rawEvents.0.citation.source_ref", ""],
    ["rawEvents.0.citation.content_digest", "sha256:0"],
    ["rawEvents.0.citation.extra", 1],
    ["rawEvents.0.citation.locator.scheme", ""],
    ["rawEvents.0.citation.locator.value", ""],
    ["activeTemplateBundles", {}],
    ["activeTemplateBundles", [active, active]],
    ["activeTemplateBundles.0.extra", 1],
    ["activeTemplateBundles.0.templateRef.templateId", "1 work"],
    ["activeTemplateBundles.0.templateRef.templateVersion", "^1.0.0"],
    ["activeTemplateBundles.0.templateRef.templateDigestSha256", "bad"],
    ["activeTemplateBundles.0.profileBundleJson", false],
  ];
  for (const [field, value] of invalidFields) {
    expect(await runSessionExtraction(change(slice, field, value), guarded), field).toStrictEqual(
      badInput,
    );
  }
  for (const field of [
    "strategy.backendKind",
    "strategy.adapterId",
    "attemptRef",
    "strategy.extractSlice",
    "recordExtraction",
    "resolveTemplateVersion",
  ]) {
    for (const value of [...fourForms, ""]) {
      if (value === "unknown" && ["strategy.adapterId", "attemptRef"].includes(field)) continue;
      expect(await runSessionExtraction(slice, change(guarded, field, value)), field).toStrictEqual(
        badInput,
      );
    }
  }
  expect([lookups, calls, writes]).toStrictEqual([[], [], []]);
});

it("bounds UTF-8 turn text and forwards its observation time and D6 authorization", async () => {
  const { ports } = capture();
  const inputs: SessionExtractionSliceInput[] = [];
  const strategy = {
    ...ports.strategy,
    extractSlice: async (input: SessionExtractionSliceInput) => {
      inputs.push(input);
      return reachedRecorder as never;
    },
  };
  const base = {
    ...slice,
    activeTemplateBundles: [],
  };
  const checks: [string, unknown, boolean][] = [
    ["d6ContentAuthorized", true, true],
    ["d6ContentAuthorized", false, true],
    ...fourForms.map((value): [string, unknown, boolean] => ["d6ContentAuthorized", value, false]),
    ["rawEvents.0.boundedTurnText", absent, true],
    ["rawEvents.0.boundedTurnText", null, false],
    ["rawEvents.0.boundedTurnText", undefined, false],
    ["rawEvents.0.boundedTurnText", "unknown", true],
    ["rawEvents.0.boundedTurnText", "", true],
    ["rawEvents.0.boundedTurnText", "é".repeat(32_768), true],
    ["rawEvents.0.boundedTurnText", "é".repeat(32_768) + "x", false],
    ["rawEvents.0.citation.observed_at", absent, true],
    ["rawEvents.0.citation.observed_at", null, false],
    ["rawEvents.0.citation.observed_at", undefined, false],
    ["rawEvents.0.citation.observed_at", "unknown", false],
    ["rawEvents.0.citation.observed_at", "2025-02-30T00:00:00.000Z", false],
    ["rawEvents.0.citation.observed_at", instant, true],
  ];
  for (const [field, value, admitted] of checks) {
    inputs.length = 0;
    const input = change(base, field, value);
    expect(
      await runSessionExtraction(input, {
        ...ports,
        strategy,
      }),
      field,
    ).toStrictEqual(admitted ? reachedRecorder : badInput);
    expect(inputs).toStrictEqual(admitted ? [input] : []);
  }
});

it("admits both neutral result ports only through a closed capture envelope", async () => {
  const { ports } = capture();
  const { resolveTemplateVersion } = await registerTemplate();
  const base = failure("CANCELLED", "Caller cancelled.", true);
  const digest = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const changes: [string, unknown, boolean][] = [
    ["ok", null, false],
    ["extra", true, false],
    ["error.extra", false, false],
    ["error.operation", "read", false],
    ["error.code", "unknown", false],
    ["error.message", null, false],
    ["error.retryable", "yes", false],
    ["error.error_receipt_digest", absent, true],
    ["error.error_receipt_digest", null, false],
    ["error.error_receipt_digest", undefined, false],
    ["error.error_receipt_digest", "unknown", false],
    ["error.error_receipt_digest", digest, true],
    ["error.denial", absent, true],
    ["error.denial", true, true],
    ["error.denial", false, false],
    ["error.denial", null, false],
    ["error.denial", undefined, false],
    ["error.denial", "unknown", false],
  ];
  for (const [field, value, valid] of changes) {
    const reply = change(base, field, value);
    const send = async () => reply as never;
    const strategy = {
      ...ports.strategy,
      extractSlice: send,
    };
    for (const overrides of [{ strategy }, { recordExtraction: send }]) {
      expect(
        await runSessionExtraction(slice, {
          ...ports,
          resolveTemplateVersion,
          ...overrides,
        }),
        field,
      ).toStrictEqual(valid ? reply : badReply);
    }
  }
});

it("reads the registry envelope, hydrated record and shared document data by descriptor once", async () => {
  const { ports } = capture();
  const registry = await registerTemplate();
  const found = await registry.resolveTemplateVersion(pin);
  if (!found.ok || !found.record.document) throw Error("Missing registered document");
  const attr = once({ kind: "boolean" as const });
  const original = found.record.document;
  const document = once({
    ...original,
    node_types: {
      ...original.node_types,
      item: {
        ...original.node_types.item,
        attributes: {
          ...original.node_types.item!.attributes,
          details: {
            kind: "record" as const,
            attributes: { done: attr },
          },
        },
      },
    },
  });
  const record = once({
    ...found.record,
    templateEnvelope: once({ ...found.record.templateEnvelope }),
    document,
  });
  const resolveTemplateVersion = async () =>
    once({
      ...found,
      record,
    });
  expect(
    await runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion,
    }),
  ).toStrictEqual({
    ok: true,
    value: projectReceipts["session-llm"],
  });
});

it("distinguishes malformed registry data from a valid negative lookup and a mismatched projection", async () => {
  const { ports, calls, writes } = capture();
  const found = await (await registerTemplate()).resolveTemplateVersion(pin);
  if (!found.ok) throw Error("Missing registered document");
  const diagnostic = {
    code: "MM_DIGEST_MISMATCH",
    severity: "error",
    lineage: "track",
    path: "lookup",
    subject: "work",
    message: "Mismatch",
  };
  const negative = {
    ok: false,
    status: "not-found",
    diagnostics: [diagnostic],
  };
  const run = (reply: unknown) =>
    runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion: async () => reply as never,
    });
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const raw of [
    {},
    { ok: true },
    { ok: 1 },
    {
      ...found,
      extra: true,
    },
    {
      ...negative,
      record: found.record,
    },
    {
      ...negative,
      diagnostics: absent,
    },
    {
      ...negative,
      status: "missing",
    },
    {
      ...found,
      status: "not-found",
    },
    {
      ...found,
      record: revoked.proxy,
    },
    {
      ...found,
      record: {},
    },
  ]) {
    expect(await run(raw)).toStrictEqual(badReply);
  }
  const fields: [string, unknown][] = [
    ["extra", 1],
    ["pinnedRawBytes", []],
    ["registeredAtIso", "yesterday"],
    ["originTxId", ""],
    ["templateEnvelope", null],
    ["templateEnvelope.extra", 1],
    ["templateEnvelope.templateId", ":invalid"],
    ["templateEnvelope.templateVersion", "*"],
    ["templateEnvelope.lineage", "unregistered"],
    ["templateEnvelope.templateDigestSha256", "bad"],
    ["document", cyclic],
    ["document", undefined],
    ["document", "not an object"],
    ["document.extra", true],
    ["document.node_types.item.attributes.title.kind", "opaque"],
    ["document.node_types.item.attributes.title.extra", true],
    ["document.presentation", { invalid: -0 }],
    ["document.node_types.item.attributes.title.required", "yes"],
    ["templateId", ":invalid"],
    ["templateVersion", "~1.0.0"],
    ["lineage", "unknown"],
    ["templateDigestSha256", "invalid"],
    ["presentationDigest", "bad"],
    ["rawSha256", "bad"],
    ["pinsDigest", "bad"],
    ["bundleDigest", "bad"],
    ["mappingDigestSha256", "bad"],
    ["parentPin", {}],
    ["mappingPin", {}],
    ["composedLineagePins", [pin]],
    [
      "composedLineagePins",
      [{
        ...pin,
        importAlias: "lib",
        templateVersion: "^1.0.0",
      }],
    ],
    ["nodeTypeIds", [null]],
    ["metamodelVersion", "v3"],
    ["locked", 0],
    ["pinnedBundleJson", null],
    ["provenance.extra", 1],
    ["provenance.sourceRepo", ""],
    ["provenance.sourcePath", ""],
    ["provenance.sourceRevision", ""],
    ["writerMandate.extra", 1],
    ["writerMandate.scope", ""],
    ["writerMandate.role", "unknown"],
    ["writerMandate.mandateId", ""],
    ["writerMandate.instance", ""],
    ["writerMandate.rights", [null]],
    ["writerMandate.signatures", []],
    ["writerMandate.signatures.0.alg", "unknown"],
    ["writerMandate.signatures.0.by", ""],
    ["writerMandate.signatures.0.value", ""],
    ["writerMandate.envelopeDigest", "bad"],
    ["writerMandate.expiresAt", "yesterday"],
  ];
  for (const [path, value] of fields)
    expect(await run(change(found, "record." + path, value)), path).toStrictEqual(badReply);
  for (const path of ["code", "severity", "lineage", "message", "subject", "path", "extra"]) {
    expect(await run(change(negative, "diagnostics.0." + path, 10)), path).toStrictEqual(badReply);
  }
  for (const status of ["not-found", "refused-integrity-mismatch", "refused-metamodel-invalid"]) {
    expect(
      await run({
        ...negative,
        status,
      }),
    ).toStrictEqual(unknownPin);
  }
  expect(await run(change(found, "record.document", null))).toStrictEqual(unknownPin);
  expect(
    await run(change(found, "record.document.node_types.item.definition", "Another document")),
  ).toStrictEqual(unknownPin);
  expect([calls, writes]).toStrictEqual([[], []]);
});

it("returns detached frozen plain records on success and on refusal", async () => {
  const { ports } = capture();
  const { resolveTemplateVersion } = await registerTemplate();
  const mutable = structuredClone(projectReceipts["session-llm"]);
  const recordExtraction: SessionExtractionPorts["recordExtraction"] = async (batch) => {
    expect(Object.isFrozen(batch)).toBe(true);
    expect(Object.isFrozen(batch.candidates[0]?.citations)).toBe(true);
    return {
      ok: true,
      value: mutable,
    };
  };
  const strategy = {
    ...ports.strategy,
    async extractSlice(input: SessionExtractionSliceInput) {
      expect(Object.isFrozen(input.rawEvents[0]?.citation.locator)).toBe(true);
      return ports.strategy.extractSlice(input);
    },
  };
  const result = await runSessionExtraction(slice, {
    ...ports,
    strategy,
    resolveTemplateVersion,
    recordExtraction,
  });
  expect(result).toStrictEqual({
    ok: true,
    value: projectReceipts["session-llm"],
  });
  if (!result.ok) throw Error("Missing receipt");
  for (const record of [
    result,
    result.value,
    result.value.sourceDispositions,
    result.value.outcomes[0],
  ]) {
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
  }
  for (const part of [
    result,
    result.value,
    result.value.outcomes,
    result.value.outcomes[0],
    result.value.d7BlockedKeys,
    result.value.sourceDispositions,
  ])
    expect(Object.isFrozen(part)).toBe(true);
  expect(Reflect.set(mutable.outcomes[0]!, "candidateId", "changed")).toBe(true);
  expect(Reflect.set(result.value.outcomes[0]!, "candidateId", "changed")).toBe(false);
  expect(result.value).toStrictEqual(projectReceipts["session-llm"]);
  const refusal = await runSessionExtraction(slice, {
    ...ports,
    resolveTemplateVersion,
    recordExtraction: async () => reachedRecorder as never,
  });
  expect(refusal).toStrictEqual(reachedRecorder);
  if (refusal.ok) throw Error("Expected refusal");
  expect(Object.getPrototypeOf(refusal.error)).toBe(Object.prototype);
  expect([Object.isFrozen(refusal), Object.isFrozen(refusal.error)]).toStrictEqual([true, true]);
});

it("rejects sparse arrays, misplaced length descriptors and cycles without inspecting accessors", async () => {
  const { ports } = capture();
  const hostile = new Proxy([rawEvents[0]], {
    ownKeys: () => ["length", "1"],
    getOwnPropertyDescriptor(target, key) {
      return key === "1"
        ? Reflect.getOwnPropertyDescriptor(target, "0")
        : Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const reordered = new Proxy([...rawEvents], { ownKeys: () => ["length", "0", "1", "2", "3"] });
  const cyclic: unknown[] = [];
  cyclic.push(cyclic);
  for (const events of [hostile, reordered, Array(1), cyclic]) {
    expect(await runSessionExtraction(change(slice, "rawEvents", events), ports)).toStrictEqual(
      badInput,
    );
  }
});

it("binds both bundle identity fields to the active pin and accepts only closed full registry snapshots", async () => {
  const { ports, calls, writes } = capture();
  const found = await (await registerTemplate()).resolveTemplateVersion(pin);
  if (!found.ok) throw Error("Missing registered document");
  for (const [field, different] of [
    ["templateId", "other"],
    ["templateVersion", "2.0.0"],
  ]) {
    const ref = change(pin, field!, different);
    const input = change(slice, "activeTemplateBundles.0.templateRef", ref);
    const record = change(change(found.record, field!, different), "templateEnvelope", ref);
    const resolveTemplateVersion = async () => ({
      ...found,
      record,
    });
    expect(
      await runSessionExtraction(input, {
        ...ports,
        resolveTemplateVersion,
      }),
    ).toStrictEqual(unknownPin);
  }
  const document = {
    ...template,
    registries: {
      work: {
        source: "work.csv",
        id_column: "id",
        label_column: "title",
        alias_columns: [],
        node_type: "item",
      },
    },
  };
  const full = bundleProfile(canonicalBytes(document), { work: [] });
  if (!full.ok) throw Error(JSON.stringify(full));
  const { resolveTemplateVersion } = await registerTemplate("track", document);
  const templateRef = {
    ...pin,
    templateDigestSha256: fromInternalDigest(full.bundle.profileHash),
  };
  const registeredSlice = {
    ...slice,
    activeTemplateBundles: [
      {
        ...active,
        templateRef,
        profileBundleJson: canonicalBytes(full.bundle),
      },
    ],
  };
  const strategy = {
    ...ports.strategy,
    extractSlice: async () => reachedRecorder as never,
  };
  expect(
    await runSessionExtraction(registeredSlice, {
      ...ports,
      resolveTemplateVersion,
      strategy,
    }),
  ).toStrictEqual(reachedRecorder);
  for (const [path, value] of [
    ["extra", true],
    ["registryId", "other"],
    ["recordCount", -1],
    ["recordsDigest", "invalid"],
    ["binding.extra", true],
    ["binding.source", "different.csv"],
  ] as const) {
    const bundle = change(full.bundle, "registries.work." + path, value);
    const input = change(
      registeredSlice,
      "activeTemplateBundles.0.profileBundleJson",
      canonicalBytes(bundle),
    );
    expect(
      await runSessionExtraction(input, {
        ...ports,
        resolveTemplateVersion,
        strategy,
      }),
      path,
    ).toStrictEqual(failure("INVALID_SCHEMA", "Invalid full template bundle."));
  }
  expect([calls, writes]).toStrictEqual([[], []]);
});

async function modelFixture(document: MetamodelTemplateDocument) {
  const full = bundleProfile(canonicalBytes(document), {});
  if (!full.ok) throw Error(JSON.stringify(full));
  const templateRef = {
    ...pin,
    templateDigestSha256: fromInternalDigest(full.bundle.profileHash),
  };
  const input = {
    ...slice,
    activeTemplateBundles: [
      {
        ...active,
        templateRef,
        profileBundleJson: canonicalBytes(full.bundle),
      },
    ],
  };
  const { resolveTemplateVersion } = await registerTemplate("track", document);
  return async (items: readonly ExtractedCandidateItem[]) => {
    const candidates = items.map((candidate) => ({
      ...candidate,
      templateRef,
    }));
    const { ports } = capture("session-llm", {
      ...batchFor("session-llm"),
      candidates,
    });
    return runSessionExtraction(input, {
      ...ports,
      resolveTemplateVersion,
      recordExtraction: async () => reachedRecorder as never,
    });
  };
}

it("checks all ten attribute kinds, inclusive bounds, defaults and nested collection items", async () => {
  const attributes = {
    title: {
      kind: "string",
      minLength: 2,
      maxLength: 3,
      pattern: "^x",
    },
    free: { kind: "string" },
    score: {
      kind: "number",
      min: -2,
      max: 4,
    },
    count: {
      kind: "integer",
      min: -1,
      max: 1,
    },
    unbounded: { kind: "number" },
    values: {
      kind: "collection",
      minItems: 1,
      maxItems: 2,
      item: { kind: "integer" },
    },
    list: {
      kind: "collection",
      item: { kind: "boolean" },
    },
    enabled: { kind: "boolean" },
    category: {
      kind: "enum",
      values: ["a", "b"],
    },
    link: {
      kind: "ref",
      targetTypes: ["item"],
    },
    when: { kind: "timestamp" },
    hash: { kind: "digest" },
    details: {
      kind: "record",
      attributes: {
        done: {
          kind: "boolean",
          required: true,
        },
      },
    },
  } as const;
  const run = await modelFixture({
    ...template,
    node_types: { item: { attributes } },
  });
  const cases: [string, unknown[], unknown[]][] = [
    ["title", ["xy", "xyz"], ["x", "xyzz", "zz", 1]],
    ["free", ["", "abc"], [false]],
    ["score", [-2, 0.5, 4], [-2.1, 4.1, "1"]],
    ["count", [-1, 0, 1], [-2, 2, 0.5]],
    ["unbounded", [-7, 9], [false]],
    ["values", [[1], [1, 2]], [[], [1, 2, 3], [1.5], {}]],
    ["list", [[], [false, true]], [[1]]],
    ["enabled", [true, false], [0, "true"]],
    ["category", ["a", "b"], ["c", 1]],
    ["link", ["candidate-1"], [" ", "", 1]],
    ["when", [instant], ["yesterday", "2025-02-30T00:00:00.000Z"]],
    ["hash", [rawEvents[0]!.citation.content_digest], ["sha256:0", 1]],
    [
      "details",
      [{ done: false }],
      [
        null,
        [],
        {},
        { done: 1 },
        {
          done: true,
          extra: 1,
        },
      ],
    ],
  ];
  for (const [field, allowed, refused] of cases) {
    for (const value of allowed)
      expect(
        await run([
          {
            ...item,
            attributes: { [field]: value },
          },
        ]),
        field,
      ).toStrictEqual(reachedRecorder);
    for (const value of refused)
      expect(
        await run([
          {
            ...item,
            attributes: { [field]: value },
          },
        ]),
        field,
      ).toStrictEqual(badCandidate);
  }
});

it("refuses conflicting relation attributes before recording the merged extraction", async () => {
  const follows = {
    ...template.relation_types.follows,
    attributes: { weight: { kind: "integer" as const } },
  };
  const run = await modelFixture({
    ...template,
    relation_types: { follows },
  });
  const edge = {
    relationTypeId: "follows",
    targetRef: "next",
    attributes: { weight: 1 },
  };
  const next = {
    ...item,
    localCandidateKey: "next",
  };
  const first = {
    ...item,
    candidateRelations: [edge, edge],
  };
  expect(await run([first, next])).toStrictEqual(reachedRecorder);
  const conflicting = {
    ...first,
    candidateRelations: [
      edge,
      {
        ...edge,
        attributes: { weight: 2 },
      },
    ],
  };
  const message =
    "Conflicting extraction fragments: " +
    '[{"field":"attributes","id":"first\\u0000next\\u0000follows\\u0000sess_pseudo:123","kind":"edge",' +
    '"resolved":"{\\"weight\\":1}","sourceFiles":["sess_pseudo:123"],' +
    '"values":["{\\"weight\\":1}","{\\"weight\\":2}"]}]';
  expect(await run([conflicting, next])).toStrictEqual(failure("DIGEST_CONFLICT", message));
});

it("checks endpoints, in/out cardinality and state axes after merging", async () => {
  const node_types = {
    item: {
      attributes: { stage: { kind: "string" as const } },
      state_machines: {
        stage: {
          states: ["open", "closed"],
          initial_state: "open",
          transitions: [
            {
              from: ["open"],
              to: ["closed"],
            },
          ],
        },
      },
    },
    other: { definition: "Other" },
  };
  const follows = {
    source_types: ["item"],
    target_types: ["item"],
    cardinality: {
      in: {
        min: 0,
        max: 1,
      },
      out: {
        min: 0,
        max: 1,
      },
    },
  };
  const run = await modelFixture({
    ...template,
    node_types,
    relation_types: { follows },
  });
  const edge = {
    relationTypeId: "follows",
    targetRef: "next",
  };
  const next = {
    ...item,
    attributes: {},
    localCandidateKey: "next",
  };
  const first = {
    ...item,
    attributes: {},
    candidateRelations: [edge],
  };
  const third = {
    ...next,
    localCandidateKey: "third",
  };
  expect(await run([first, next])).toStrictEqual(reachedRecorder);
  expect(
    await run([
      {
        ...first,
        candidateEntityTypeId: "other",
      },
      next,
    ]),
  ).toStrictEqual(badCandidate);
  expect(
    await run([
      first,
      {
        ...next,
        candidateEntityTypeId: "other",
      },
    ]),
  ).toStrictEqual(badCandidate);
  expect(
    await run([
      first,
      next,
      {
        ...third,
        candidateRelations: [edge],
      },
    ]),
  ).toStrictEqual(badCandidate);
  expect(
    await run([
      {
        ...first,
        candidateRelations: [
          edge,
          {
            ...edge,
            targetRef: "third",
          },
        ],
      },
      next,
      third,
    ]),
  ).toStrictEqual(badCandidate);
  expect(
    await run([
      {
        ...first,
        attributes: { stage: "open" },
      },
      next,
    ]),
  ).toStrictEqual(reachedRecorder);
  expect(
    await run([
      {
        ...first,
        attributes: { stage: "other" },
      },
      next,
    ]),
  ).toStrictEqual(badCandidate);
});

it("requires a terminal disposition per source and an exhaustive disjoint partition of candidate keys", async () => {
  const { resolveTemplateVersion } = await registerTemplate();
  const { ports } = capture();
  const receipt = projectReceipts["session-llm"];
  const run = (value: unknown) =>
    runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion,
      recordExtraction: async () =>
        ({
          ok: true,
          value,
        }) as never,
    });
  for (const [path, value] of [
    ["status", "pending"],
    ["batchCursor", "01"],
    ["batchCursor", "18446744073709551616"],
    ["outcomes", {}],
    ["d7BlockedKeys", {}],
    ["transactionReceiptDigest", "bad"],
    ["sourceDispositions.d", absent],
    ["sourceDispositions.e", "proposed"],
    ["sourceDispositions.a", "pending_extraction"],
    ["outcomes.0.localCandidateKey", ""],
    ["outcomes.0.candidateId", ""],
    ["outcomes.0.recordDigest", "bad"],
    ["outcomes.0.localCandidateKey", "foreign"],
    ["outcomes", []],
    ["d7BlockedKeys", []],
    ["outcomes", [...receipt.outcomes, ...receipt.outcomes]],
    ["d7BlockedKeys", ["private", "private"]],
    ["d7BlockedKeys", ["first", "private"]],
    ["d7BlockedKeys", ["foreign"]],
  ] as const)
    expect(await run(change(receipt, path, value)), path).toStrictEqual(badReceipt);
  const duplicate = {
    ...receipt,
    status: "duplicate_exact",
    batchCursor: "18446744073709551615",
  };
  expect(await run(duplicate)).toStrictEqual({
    ok: true,
    value: duplicate,
  });
});

function probeEntries(file: string) {
  const exports = Object.fromEntries(meshEntries.map((entry) => [entry, { import: file }]));
  const sources = Object.fromEntries(meshEntries.map((entry) => [entry.slice(2), file]));
  return {
    manifest: { exports },
    sources,
  };
}

it("parses each TypeScript source kind and refuses unreadable syntax in source and packed JavaScript", () => {
  const root = mkdtempSync(join(tmpdir(), "engram-extraction-syntax-"));
  try {
    for (const ext of ["ts", "mts", "cts", "js", "mjs", "cjs"]) {
      const file = "probe." + ext;
      const path = join(root, file);
      const entries = probeEntries(file);
      const typed = ext.endsWith("ts");
      const generic = "const seenKeys = new Set<string>();";
      const edge = 'export async function load() { return import("@ai-sdk/fixture"); }';
      writeFileSync(path, typed ? generic + "\n" + edge : edge);
      writeFileSync(path + ".map", '{"sources":[]}');
      const scan = () =>
        clusterMeshIsolation(root, entries.manifest, typed ? entries.sources : undefined);
      if (ext === "cts") {
        expect(scanInstalledClosure([path], root, true)).toStrictEqual([
          {
            file: path,
            specifier: "@ai-sdk/fixture",
            kind: "provider-access",
          },
        ]);
      }
      expect(scan()).toStrictEqual({
        ...isolation,
        violations: [file + ": @ai-sdk/fixture"],
      });
      writeFileSync(path, "const value = ;");
      expect(scan).toThrowError(new Error("Cannot parse " + path + " (TS1109)."));
    }
    const entries = probeEntries("shared.mjs");
    writeFileSync(join(root, "shared.mjs"), "export {};");
    writeFileSync(join(root, "shared.mjs.map"), '{"sources":["../node_modules/ai/index.js"]}');
    expect(clusterMeshIsolation(root, entries.manifest)).toStrictEqual({
      ...isolation,
      violations: ["shared.mjs: ../node_modules/ai/index.js"],
    });
  } finally {
    rmSync(root, {
      recursive: true,
      force: true,
    });
  }
});

it("detects key reads, writes, destructuring, helpers and reflection in source and installed files", () => {
  const root = mkdtempSync(join(tmpdir(), "engram-extraction-env-"));
  const cases: [string, string | null][] = [
    ["void process.env.ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY"],
    ['process["env"]["GOOGLE_GENERATIVE_AI_API_KEY"] = "value"', "GOOGLE_GENERATIVE_AI_API_KEY"],
    ["void process.env[key]", "computed process.env key"],
    ["process.env[key] = value", "computed process.env key"],
    ["delete globalThis.process.env.GEMINI_API_KEY", "GEMINI_API_KEY"],
    ["({ MISTRAL_API_KEY } = process.env)", "MISTRAL_API_KEY"],
    ["({ MISTRAL_API_KEY: dest } = process.env)", "MISTRAL_API_KEY"],
    ["const { COHERE_API_KEY: key } = process.env", "COHERE_API_KEY"],
    ["const { env: { OPENAI_API_KEY } } = process", "OPENAI_API_KEY"],
    ['const p = require("node:process"); void p.env.COHERE_API_KEY', "COHERE_API_KEY"],
    ['const { env: e } = require("process"); e.MISTRAL_API_KEY = value', "MISTRAL_API_KEY"],
    ['import { env as e } from "node:process"; void e.ANTHROPIC_API_KEY', "ANTHROPIC_API_KEY"],
    ['import * as proc from "process"; Reflect.get(proc.env, key)', "computed process.env key"],
    ['Reflect.set(process.env, "OPENAI_API_KEY", value)', "OPENAI_API_KEY"],
    ["Object.getOwnPropertyDescriptor(process.env, key)", "computed process.env key"],
    [
      'Object.defineProperty(process.env, "GOOGLE_GENERATIVE_AI_API_KEY", desc)',
      "GOOGLE_GENERATIVE_AI_API_KEY",
    ],
    ['engramEnv("OPENAI_API_KEY")', "OPENAI_API_KEY"],
    [
      "function read() { return credentials[key]; } const credentials = globalThis.process.env",
      "computed process.env key",
    ],
    ['process.env["PATH"]; engramEnv("ENGRAM_LAYOUT")', null],
  ];
  try {
    const installed: { file: string; specifier: string; kind: string }[] = [];
    const paths: string[] = [];
    for (const [index, [code, key]] of cases.entries()) {
      const file = "probe-" + index + ".mjs";
      const path = join(root, file);
      paths.push(path);
      writeFileSync(path, code + ";\n");
      const entries = probeEntries(file);
      const violations = key === null ? [] : [file + ": " + key];
      expect(clusterMeshIsolation(root, entries.manifest, entries.sources), code).toStrictEqual({
        ...isolation,
        violations,
      });
      if (key !== null)
        installed.push({
          file: path,
          specifier: key,
          kind: "provider-access",
        });
    }
    expect(scanInstalledClosure(paths.reverse(), root, true)).toStrictEqual(installed);
  } finally {
    rmSync(root, {
      recursive: true,
      force: true,
    });
  }
});

it("distinguishes nullable registry columns, optional mandate expiry and both sides of the returned pin", async () => {
  const found = await (await registerTemplate()).resolveTemplateVersion(pin);
  if (!found.ok) throw Error("Missing registered document");
  const { ports } = capture();
  const run = (reply: unknown) =>
    runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion: async () => reply as never,
      strategy: {
        ...ports.strategy,
        extractSlice: async () => reachedRecorder as never,
      },
    });
  for (const field of [
    "mappingDigestSha256",
    "mappingPin",
    "parentPin",
    "writerMandate",
    "writerMandate.role",
  ]) {
    for (const value of fourForms) {
      const expected = value === null ? reachedRecorder : badReply;
      expect(await run(change(found, "record." + field, value)), field).toStrictEqual(expected);
    }
  }
  for (const value of [...fourForms, instant]) {
    const expected = value === absent || value === instant ? reachedRecorder : badReply;
    expect(await run(change(found, "record.writerMandate.expiresAt", value))).toStrictEqual(expected);
  }
  for (const value of fourForms) {
    expect(await run(change(found, "record.document", value))).toStrictEqual(
      value === null ? unknownPin : badReply,
    );
  }
  for (const [field, other] of [
    ["lineage", "h2a"],
    ["templateId", "another"],
    ["templateVersion", "2.0.0"],
    ["templateDigestSha256", rawEvents[0]!.citation.content_digest],
  ]) {
    for (const parent of ["record.", "record.templateEnvelope."]) {
      expect(await run(change(found, parent + field, other))).toStrictEqual(unknownPin);
    }
  }
});

it("admits only canonical data and data descriptors at both reply boundaries", async () => {
  const found = await (await registerTemplate()).resolveTemplateVersion(pin);
  if (!found.ok) throw Error("Missing registered document");
  const { ports } = capture();
  const resolveTemplateVersion = async () => found;
  const invalidMetadata = change(found, "record.pinnedBundleJson", "\udc00");
  expect(
    await runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion: async () => invalidMetadata,
    }),
  ).toStrictEqual(badReply);
  let accessorReads = 0;
  const throwing = Object.defineProperty({ ...found.record }, "document", {
    enumerable: true,
    get() {
      accessorReads++;
      throw Error("Unreadable document");
    },
  });
  expect(
    await runSessionExtraction(slice, {
      ...ports,
      resolveTemplateVersion: async () => ({
        ...found,
        record: throwing,
      }),
    }),
  ).toStrictEqual(badReply);
  expect(accessorReads).toBe(0);
  const cyclicRecord = { ...found.record };
  let enumerations = 0;
  const record = new Proxy(cyclicRecord, {
    ownKeys(target) {
      enumerations++;
      return Reflect.ownKeys(target);
    },
  });
  Reflect.set(cyclicRecord, "document", record);
  const cyclicReply = {
    ...found,
    record,
  };
  expect(await runSessionExtraction(slice, {
    ...ports,
    resolveTemplateVersion: async () => cyclicReply,
  })).toStrictEqual(badReply);
  expect(enumerations).toBe(1);
  for (const invalid of [Symbol(), 1n, -0, Infinity, NaN]) {
    const value = change(batchFor("session-llm"), "candidates.0.attributes.title", invalid);
    const strategy = {
      ...ports.strategy,
      extractSlice: async () => ({
        ok: true as const,
        value,
      }),
    };
    expect(
      await runSessionExtraction(slice, {
        ...ports,
        resolveTemplateVersion,
        strategy,
      }),
    ).toStrictEqual(badReply);
  }
});

it("writes enabled annotation fragments only after a valid recording receipt", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-session-order-"));
  try {
    const stateDir = join(root, "state");
    const annotation_authority = parseAnnotationAuthority({
      metamodel_version: "engram.metamodel/v1", node_types: { item: {} },
      annotation_authority: {
        requires: { id: "annotation-trust-feedback", version: "0.2.3" },
        root: { area: "workspace", function: "editor" },
        claim_kinds: { title: { on: "item", value: "title", compare: "exact" } },
      },
    })!;
    const bundle = JSON.parse(active.profileBundleJson);
    const rederivedProfile = { ...bundle.profile, annotation_authority };
    const input = { ...slice, activeTemplateBundles: [{
      ...active, profileBundleJson: canonicalBytes({ ...bundle, profile: rederivedProfile }),
    }] };
    const run = sessionExtractionRunner(() => ({ ok: true, rederivedProfile }));
    const { resolveTemplateVersion } = await registerTemplate();
    const { ports } = capture();
    const original = ports.recordExtraction;
    const invalid = await run(input, { ...ports, resolveTemplateVersion, recordExtraction: async proposal => {
      expect(readClaimDocuments(stateDir)).toEqual([]);
      await original(proposal);
      return { ok: false, error: { code: "INVALID_SCHEMA", operation: "capture", message: "Test refusal", retryable: false } };
    } }, { root, stateDir });
    expect(invalid.ok).toBe(false);
    expect(readClaimDocuments(stateDir)).toEqual([]);
    const valid = await run(input, { ...ports, resolveTemplateVersion, recordExtraction: proposal => {
      expect(readClaimDocuments(stateDir)).toEqual([]);
      return original(proposal);
    } }, { root, stateDir });
    expect(valid.ok).toBe(true);
    expect(readClaimDocuments(stateDir)).toMatchObject([{ nodes: expect.arrayContaining([
      expect.objectContaining({ id: item.localCandidateKey }),
    ]) }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
