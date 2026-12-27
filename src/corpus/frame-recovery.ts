import { advanceFrame, frameAddress, frameReceiptMatches, readFrameReceipt, snapshotFrameBinding } from "./frame-commit.js";
import { digestFor } from "./identity.js";

interface FrameToolIntent {
  readonly operationKey: string;
  readonly intentDigest: string;
}

type FrameToolEffect =
  | { readonly status: "absent" }
  | { readonly status: "applied"; readonly receiptDigest: string }
  | { readonly status: "unreconcilable" };

/** The host tool owns its effect and durable receipt. */
export interface FrameRecoveryToolPort {
  /** Report absence only when retrying execution is safe. */
  reconcile(intent: FrameToolIntent): Promise<FrameToolEffect>;
  /** Concurrent retries with this key must share one effect. Refuse a different intent under the same key. */
  execute(intent: FrameToolIntent): Promise<void>;
}

interface PendingTool {
  readonly operationId: string;
  readonly receiptDigest: string | null;
  readonly intentDigest?: string;
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value);
}

/** Resume an authenticated pending frame using the same request on every retry. */
export async function recoverFrame(
  validate: Parameters<typeof advanceFrame>[0],
  input: unknown,
  binding: Parameters<typeof advanceFrame>[2],
  events: Parameters<typeof advanceFrame>[3],
  store: Parameters<typeof advanceFrame>[4],
  tool: FrameRecoveryToolPort,
) {
  const authenticated = snapshotFrameBinding(binding);
  const { envelope } = validate("frame", "request", input);
  const { domain, body, bodyDigest } = envelope;
  const delta = body.delta as { readonly lastTool: PendingTool | null; readonly nextStep: string | null };
  const pending = delta.lastTool;
  if (pending?.receiptDigest !== null || !isDigest(pending.intentDigest)) {
    throw new Error("Frame recovery requires an outstanding tool intent");
  }

  // W03 commits the intent's payload digest before the tool may have an effect.
  const intent = await advanceFrame(validate, envelope, authenticated, events, store);
  if (!intent.ok || intent.value.status !== "committed") return intent;
  const { committedRoot } = readFrameReceipt(validate, intent.value.receiptBytes).body;
  const address = frameAddress(authenticated);
  const operationId = digestFor("engram-corpus/frame-tool-completion/v1", bodyDigest);
  function completionRequest(receiptDigest: string) {
    const completion = {
      ...body, operationId, expectedParent: committedRoot,
      delta: { ...delta, lastTool: { ...pending, receiptDigest } },
    };
    return { domain, body: completion, bodyDigest: digestFor(domain, completion) };
  }

  // The intent replay has already re-authorized all observations and ranges.
  // The completion differs only in its operation ID, parent and tool receipt.
  const { tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId } = authenticated.journal;
  const replay = await store.transact({ tenantId, workspaceId }, async (tx) => {
    if (!tx.frames) return { ok: false, error: {
      code: "CAPABILITY_UNAVAILABLE", operation: "capture",
      message: "Session storage does not support atomic frame commits.", retryable: false,
    } };
    return { ok: true, value: await tx.frames.readReplay(address, operationId) };
  });
  if (!replay.ok) return replay;
  if (replay.value !== undefined) {
    const bytes = replay.value.receiptBytes;
    if (!Array.isArray(bytes) || bytes.length === 0 || bytes.length > 1_048_576 ||
        Array.from(bytes).some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
      throw new Error("Invalid stored completion receipt bytes");
    }
    const receiptBytes = Uint8Array.from(bytes);
    const receipt = readFrameReceipt(validate, receiptBytes);
    const toolReceiptDigest = receipt.body.toolReceiptDigest;
    if (!isDigest(toolReceiptDigest) ||
        !frameReceiptMatches(validate, completionRequest(toolReceiptDigest), address, receiptBytes, receipt)) {
      throw new Error("Journal receipt does not match the tool completion");
    }
    return { ok: true, value: { status: "committed", receiptBytes, nextStep: delta.nextStep } } as const;
  }

  const operationKey = digestFor("engram-corpus/frame-tool-operation/v1", [
    tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId,
    authenticated.task, authenticated.branch, pending.operationId,
  ]);
  const operation = Object.freeze({ operationKey, intentDigest: pending.intentDigest });
  let effect = await tool.reconcile(operation);
  if (effect?.status === "absent") {
    await tool.execute(operation);
    effect = await tool.reconcile(operation);
  }
  if (effect?.status !== "applied" || !isDigest(effect.receiptDigest)) {
    throw new Error("Tool effect cannot be reconciled");
  }

  const published = await advanceFrame(validate, completionRequest(effect.receiptDigest), authenticated, events, store);
  if (!published.ok || published.value.status !== "committed") return published;
  return { ok: true, value: { ...published.value, nextStep: delta.nextStep } } as const;
}
