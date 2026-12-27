import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { commitSessionJournalFrameV1 } from "../session-front/journal.js";
import { resolveFrameEvents, type FrameArtifactRange, type FrameEventBinding, type FrameEventPort } from "./frame-events.js";
import { digestFor } from "./identity.js";

type FrameDigest = `sha256:${string}`;

interface FrameRequest {
  readonly operationId: string;
  readonly expectedParent: FrameDigest | null;
  readonly delta: {
    readonly artifacts: readonly FrameArtifactRange[];
    readonly lastTool: { readonly receiptDigest: FrameDigest | null } | null;
  };
}

/** Advance a frame under a host-authenticated binding using the existing journal. */
export async function advanceFrame(
  validate: Parameters<typeof resolveFrameEvents>[0],
  input: unknown,
  binding: FrameEventBinding,
  events: FrameEventPort,
  store: Parameters<typeof commitSessionJournalFrameV1>[0],
) {
  const authenticated = { ...binding, journal: { ...binding.journal } };
  const { wire } = await resolveFrameEvents(validate, input, authenticated, events);
  const { domain, body } = wire.envelope;
  const payloadDigest = wire.envelope.bodyDigest as FrameDigest;
  const { operationId, expectedParent, delta } = body as typeof body & FrameRequest;
  const { tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId } = authenticated.journal;
  const address = {
    tenantId,
    workspaceId,
    worktreeId: derivedWorktreeId,
    sessionRef: sessionPseudoId,
    mandateDigest: digestFor("engram-corpus/frame-mandate/v1", mandateId) as FrameDigest,
    taskId: authenticated.task,
    branchId: authenticated.branch,
  };

  function receiptBytes(status: "committed" | "conflict", root: FrameDigest | null, cursor: string | null) {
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
      committedRoot: root,
      eventCursor: cursor,
      artifacts: committed ? delta.artifacts : [],
      toolReceiptDigest: committed ? delta.lastTool?.receiptDigest ?? null : null,
    };
    const checked = validate("frame", "receipt", { domain, body: receipt, bodyDigest: digestFor(domain, receipt) });
    return Buffer.from(canonicalBytes(checked.envelope), "utf8");
  }

  const result = await commitSessionJournalFrameV1(
    store,
    address,
    { operationId, inputDigest: payloadDigest, expectedParent },
    (cursor) => {
      // The frame root hashes the canonical journal address and wire payload digest.
      // The wire payload binds the parent, visibility fence, observations and delta.
      const root = digestFor("engram-corpus/frame-root/v1", { address, payloadDigest }) as FrameDigest;
      return { root, receiptBytes: receiptBytes("committed", root, cursor) };
    },
  );
  if (!result.ok && result.error.code !== "DIGEST_CONFLICT") return result;
  if (result.ok && result.value.status === "committed") {
    // The same branch serves first publication and replay using the stored bytes.
    return { ok: true, value: result.value } as const;
  }

  return { ok: true, value: { status: "conflict", receiptBytes: receiptBytes("conflict", null, null) } } as const;
}
