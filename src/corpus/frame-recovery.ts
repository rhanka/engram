import { advanceFrame } from "./frame-commit.js";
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

/** Resume an authenticated pending frame using the same request on every retry. */
export async function recoverFrame(
  validate: Parameters<typeof advanceFrame>[0],
  input: unknown,
  binding: Parameters<typeof advanceFrame>[2],
  events: Parameters<typeof advanceFrame>[3],
  store: Parameters<typeof advanceFrame>[4],
  tool: FrameRecoveryToolPort,
) {
  const authenticated = { ...binding, journal: { ...binding.journal } };
  const { envelope } = validate("frame", "request", input);
  const { domain, body, bodyDigest } = envelope;
  const delta = body.delta as { readonly lastTool: PendingTool | null; readonly nextStep: string | null };
  const pending = delta.lastTool;
  if (pending?.receiptDigest !== null || pending.intentDigest === undefined) {
    throw new Error("Frame recovery requires an outstanding tool intent");
  }

  // W03 commits the intent's payload digest before the tool may have an effect.
  const intent = await advanceFrame(validate, envelope, authenticated, events, store);
  if (!intent.ok || intent.value.status !== "committed") return intent;
  const receipt = validate("frame", "receipt", JSON.parse(Buffer.from(intent.value.receiptBytes).toString("utf8")));
  const { committedRoot, payloadDigest, status } = receipt.envelope.body;
  if (status !== "committed" || payloadDigest !== bodyDigest || typeof committedRoot !== "string") {
    throw new Error("Journal receipt does not match the tool intent");
  }

  const { tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId } = authenticated.journal;
  const operationKey = digestFor("engram-corpus/frame-tool-operation/v1", [
    tenantId, workspaceId, derivedWorktreeId, sessionPseudoId, mandateId,
    authenticated.task, authenticated.branch, pending.operationId,
  ]);
  const operation = Object.freeze({ operationKey, intentDigest: pending.intentDigest });
  let effect = await tool.reconcile(operation);
  if (effect.status === "absent") {
    await tool.execute(operation);
    effect = await tool.reconcile(operation);
  }
  if (effect.status !== "applied" || !/^sha256:[a-f0-9]{64}$/.test(effect.receiptDigest)) {
    throw new Error("Tool effect cannot be reconciled");
  }

  const completion = {
    ...body,
    operationId: digestFor("engram-corpus/frame-tool-completion/v1", bodyDigest),
    expectedParent: committedRoot,
    delta: { ...delta, lastTool: { ...pending, receiptDigest: effect.receiptDigest } },
  };
  const published = await advanceFrame(validate, {
    domain, body: completion, bodyDigest: digestFor(domain, completion),
  }, authenticated, events, store);
  if (!published.ok || published.value.status !== "committed") return published;
  return { ok: true, value: { ...published.value, nextStep: delta.nextStep } } as const;
}
