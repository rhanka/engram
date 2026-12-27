import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical-core.js";
import { commitSessionJournalFrameForWireV1 } from "../session-front/journal.js";
import { resolveFrameEvents, type FrameArtifactRange, type FrameEventBinding, type FrameEventPort } from "./frame-events.js";
import { digestFor } from "./identity.js";
import type { WireEnvelope } from "./wire.js";

type FrameDigest = `sha256:${string}`;
type FrameAddress = Parameters<typeof commitSessionJournalFrameForWireV1>[1];

interface FrameRequest {
  readonly operationId: string;
  readonly expectedParent: FrameDigest | null;
  readonly delta: {
    readonly artifacts: readonly FrameArtifactRange[];
    readonly lastTool: { readonly receiptDigest: FrameDigest | null } | null;
  };
}

export function snapshotFrameBinding(binding: FrameEventBinding): FrameEventBinding {
  const fail = () => new Error("Invalid authenticated frame binding");
  if (!binding || typeof binding !== "object" || Array.isArray(binding)) throw fail();
  const { journal, ...request } = binding;
  if (!journal || typeof journal !== "object" || Array.isArray(journal)) throw fail();
  const identity = { ...journal };
  const { tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId } = identity;
  for (const id of [tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId, request.task, request.branch]) {
    if (typeof id !== "string" || id.length > 512 || !id.trim() || /[\x00-\x1f\x7f]/u.test(id) ||
        id.normalize("NFC") !== id || tryCanonicalBytes(id) === null) throw fail();
  }
  return Object.freeze({ ...request, journal: Object.freeze(identity) });
}

export function frameAddress(binding: FrameEventBinding): FrameAddress {
  const { tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId } = binding.journal;
  return {
    tenantId,
    workspaceId,
    worktreeId: derivedWorktreeId,
    sessionRef: sessionPseudoId,
    mandateDigest: digestFor("engram-corpus/frame-mandate/v1", mandateId) as FrameDigest,
    taskId: binding.task,
    branchId: binding.branch,
  };
}

// The wire payload binds the parent, visibility fence, observations and delta.
function frameRoot(address: FrameAddress, payloadDigest: string): FrameDigest {
  return digestFor("engram-corpus/frame-root/v1", { address, payloadDigest }) as FrameDigest;
}

function frameReceipt(
  validate: Parameters<typeof resolveFrameEvents>[0], request: WireEnvelope, address: FrameAddress,
  status: "committed" | "conflict", cursor: string | null,
) {
  const { domain, body, bodyDigest: payloadDigest } = request;
  const { operationId, expectedParent, delta } = body as typeof body & FrameRequest;
  const committed = status === "committed";
  const receipt = {
    schemaMajor: 1,
    kind: "receipt",
    producer: body.producer,
    scope: body.scope,
    purpose: body.purpose,
    policyDigest: body.policyDigest,
    requiredFeatures: [],
    task: body.task,
    branch: body.branch,
    operationId,
    payloadDigest,
    status,
    committedParent: committed ? expectedParent : null,
    committedRoot: committed ? frameRoot(address, payloadDigest) : null,
    eventCursor: cursor,
    artifacts: committed ? delta.artifacts : [],
    toolReceiptDigest: committed ? delta.lastTool?.receiptDigest ?? null : null,
  };
  return validate("frame", "receipt", { domain, body: receipt, bodyDigest: digestFor(domain, receipt) }).envelope;
}

export function readFrameReceipt(validate: Parameters<typeof resolveFrameEvents>[0], bytes: Uint8Array) {
  return validate("frame", "receipt", JSON.parse(Buffer.from(bytes).toString("utf8"))).envelope;
}

export function frameReceiptMatches(
  validate: Parameters<typeof resolveFrameEvents>[0], request: WireEnvelope, address: FrameAddress,
  bytes: Uint8Array, receipt = readFrameReceipt(validate, bytes),
): boolean {
  const cursor = receipt.body.eventCursor;
  return typeof cursor === "string" &&
    Buffer.from(bytes).equals(Buffer.from(canonicalBytes(frameReceipt(validate, request, address, "committed", cursor))));
}

/** Advance a frame under a host-authenticated binding using the existing journal. */
export async function advanceFrame(
  validate: Parameters<typeof resolveFrameEvents>[0],
  input: unknown,
  binding: FrameEventBinding,
  events: FrameEventPort,
  store: Parameters<typeof commitSessionJournalFrameForWireV1>[0],
) {
  const authenticated = snapshotFrameBinding(binding);
  const { wire: { envelope } } = await resolveFrameEvents(validate, input, authenticated, events);
  const payloadDigest = envelope.bodyDigest as FrameDigest;
  const { operationId, expectedParent } = envelope.body as WireEnvelope["body"] & FrameRequest;
  const address = frameAddress(authenticated);

  function receiptBytes(status: "committed" | "conflict", cursor: string | null) {
    return new TextEncoder().encode(canonicalBytes(frameReceipt(validate, envelope, address, status, cursor)));
  }

  const result = await commitSessionJournalFrameForWireV1(
    store,
    address,
    { operationId, inputDigest: payloadDigest, expectedParent },
    (cursor) => ({ root: frameRoot(address, payloadDigest), receiptBytes: receiptBytes("committed", cursor) }),
  );
  if (!result.ok) return result;
  if (result.value.status === "committed") {
    try {
      if (frameReceiptMatches(validate, envelope, address, result.value.receiptBytes)) {
        return { ok: true, value: result.value } as const;
      }
    } catch {
      // Report an invalid wire receipt through the same typed journal refusal.
    }
    return { ok: false, error: {
      code: "STORE_UNAVAILABLE", operation: "capture", message: "The journal contains an invalid frame receipt.", retryable: true,
    } } as const;
  }

  return { ok: true, value: { status: "conflict", receiptBytes: receiptBytes("conflict", null) } } as const;
}
