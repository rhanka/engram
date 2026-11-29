import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { expect, it } from "vitest";
import { projectTrackReview } from "../src/extraction-batch.js";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { bundleProfile } from "../src/profile-bundle.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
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
  expect(EXTRACTION_SEMANTICS_VERSION).toBe("engram-extraction-semantics/1");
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
      extractionSemanticsVersion: "engram-extraction-semantics/1",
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
