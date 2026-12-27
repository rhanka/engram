import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";
import { digestFor } from "./identity.js";
import type { CheckedWire, createWireValidator } from "./wire.js";

interface LearningContext {
  readonly producer: string;
  readonly scope: string;
  readonly purpose: string;
  readonly policyDigest: string;
  readonly trainingPurpose: string;
  readonly split: "train" | "validation" | "test";
  readonly episodeId: string;
}

export interface LearningBinding extends LearningContext {
  // The authenticated host supplies eligible features as of this episode's cutoff.
  readonly features: {
    readonly cutoff: string;
    readonly tokens: readonly number[];
    readonly selected: readonly string[];
  };
  // The same episode authority supplies observed outcome references and their cursors.
  readonly outcomeCursors: ReadonlyMap<string, string>;
}

interface LearningRequest extends LearningContext {
  assignment: "exposed" | "withheld";
  expiresMs: string;
  featureCutoff: string;
  featureDigest: string;
  outcome: { cursor: string; reference: string } | null;
}

const contextFields = [
  "producer", "scope", "purpose", "policyDigest", "trainingPurpose", "split", "episodeId",
] as const;

export function learningReceipt(
  validate: ReturnType<typeof createWireValidator>,
  input: unknown,
  binding: LearningBinding,
  nowMs: bigint,
): CheckedWire {
  // W01 checks probability, unique roots, and strict cursor ordering before binding.
  const { envelope } = validate("learning", "request", input);
  const request = envelope.body as typeof envelope.body & LearningRequest;
  for (const field of contextFields) {
    if (request[field] !== binding[field]) throw new Error(`Learning binding mismatch for ${field}`);
  }

  const { cutoff, tokens, selected } = binding.features;
  if (request.featureCutoff !== cutoff) throw new Error("Learning feature cutoff mismatch");
  const featureDigest = `sha256:${sha256Hex(canonicalBytes({ cutoff, tokens, selected }))}`;
  if (request.featureDigest !== featureDigest) throw new Error("Learning feature digest mismatch");

  const { outcome } = request;
  if (outcome && binding.outcomeCursors.get(outcome.reference) !== outcome.cursor) {
    throw new Error("Learning outcome is absent at that cursor in the bound episode");
  }

  let eligibility: "eligible" | "expired" | "withheld" | "censored" = "eligible";
  if (nowMs >= BigInt(request.expiresMs)) eligibility = "expired";
  else if (request.assignment === "withheld") eligibility = "withheld";
  else if (outcome === null) eligibility = "censored";

  const body = {
    ...envelope.body,
    kind: "receipt",
    requestDigest: envelope.bodyDigest,
    outcomeStatus: outcome === null ? "unknown" : "observed",
    eligibility,
    affectedManifests: [],
  };
  return validate("learning", "receipt", {
    domain: envelope.domain, body, bodyDigest: digestFor(envelope.domain, body),
  });
}
