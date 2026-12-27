import { readFileSync } from "node:fs";
import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { digestFor } from "./identity.js";
import { checkSessionFrame, framePairs } from "./session-handoff-frame.js";
import { checkSessionQuery, queryPairs } from "./session-handoff-query.js";
import { isDigest, requireMatch, sha256 } from "./session-handoff-wire.js";
import { createWireValidator, type WireEnvelope } from "./wire.js";

/** A producer's claim. The receiver verifies the capture and pin independently. */
export interface SessionHandoffCapture {
  readonly provenance: "fixture" | "host-capture";
  readonly frame: {
    readonly artifact: Uint8Array;
    readonly replay: Uint8Array;
    readonly messages: Readonly<Record<(typeof framePairs)[number][0 | 1], WireEnvelope>>;
  };
  readonly query: {
    readonly prefix: readonly number[];
    readonly suffixes: readonly string[];
    readonly withheldLogicalId: string;
    readonly messages: Readonly<Record<(typeof queryPairs)[number][0 | 1], WireEnvelope>>;
  };
  /** Additional roots known to the receiver, such as roots from its local stores. */
  readonly excludedFrameRoots: readonly string[];
  readonly attestation: { readonly engramCommit: string; readonly releaseManifestDigest: string; readonly transportDigest: string };
}

const schemaRoot = new URL(import.meta.url.endsWith("/session-handoff.ts")
  ? "../../tests/fixtures/corpus/l04/" : "./corpus-wire/", import.meta.url);
let validate: ReturnType<typeof createWireValidator>;

/** Encode a capture claim and return canonical bytes and their SHA-256 for receiver verification. */
export function encodeSessionHandoff(capture: SessionHandoffCapture) {
  requireMatch(capture?.frame?.messages && capture?.query?.messages && capture?.attestation, "missing capture fields");
  const { frame, query, provenance, excludedFrameRoots, attestation } = capture;
  validate ??= createWireValidator((path) => readFileSync(new URL(path, schemaRoot)));
  const { messages, artifact, roots } = checkSessionFrame(validate, frame, excludedFrameRoots);
  const { body: header } = messages.genesis.envelope;
  const producer = header.producer as string;
  requireMatch(provenance === "fixture" || (provenance === "host-capture" && !/fixture/i.test(producer)),
    "fixture producer requires fixture provenance");
  const payload = {
    schema: "graphlm_session_handoff_v1", producer, provenance,
    frame: { messages, artifactBytesBase64url: artifact.toString("base64url") },
    query: checkSessionQuery(validate, query, header, roots),
  };
  const { engramCommit, releaseManifestDigest, transportDigest } = attestation;
  requireMatch(typeof engramCommit === "string" && engramCommit.length === 40 && /^[a-f0-9]{40}$/.test(engramCommit) &&
    isDigest(releaseManifestDigest) && isDigest(transportDigest), "invalid attestation metadata");
  const metadata = { producerId: producer, engramCommit, releaseManifestDigest, transportDigest, evolMilestones: ["EVOL-13", "EVOL-14"] };
  const externalAttestation = { ...metadata, attestationDigest: digestFor("graphlm/external-session-attestation/v1", {
    ...metadata, provenance, payloadDigest: sha256(canonicalBytes(payload)), roots,
  }) };
  const bytes = Buffer.from(canonicalBytes({ ...payload, externalAttestation }));
  return { bytes, digest: sha256(bytes) };
}
