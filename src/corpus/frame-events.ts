import { createHash } from "node:crypto";
import type { CheckedWire, createWireValidator } from "./wire.js";

export interface FrameJournalIdentity {
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly sessionPseudoId: string;
  readonly mandateId: string;
}

export interface FrameEventBinding {
  readonly producer: string;
  readonly scope: string;
  readonly purpose: string;
  readonly policyDigest: string;
  readonly task: string;
  readonly branch: string;
  readonly journal: FrameJournalIdentity;
}

export interface FrameEvent {
  readonly eventRecordId: string;
  readonly recordDigest: string;
  readonly cursor: bigint;
  readonly journal: FrameJournalIdentity;
}

export interface FrameArtifactRange {
  readonly blobDigest: string;
  readonly begin: string;
  readonly end: string;
  readonly sliceDigest: string;
}

/** The authenticated host supplies policy-bound reads for the same journal prefix. */
export interface FrameEventPort {
  readVisibleThrough(binding: FrameEventBinding): Promise<bigint>;
  readEvent(binding: FrameEventBinding, id: string, visibleThrough: bigint): Promise<FrameEvent | null>;
  /** Authorize the exact scope and range at the fence before returning original blob bytes. */
  readArtifact(
    binding: FrameEventBinding,
    scope: string,
    range: FrameArtifactRange,
    visibleThrough: bigint,
  ): Promise<Buffer | null>;
}

interface FrameObservations {
  observedEventIds: readonly string[];
  visibleThrough: string;
  delta: {
    artifacts: readonly FrameArtifactRange[];
    bindings: readonly { scope: string; range?: FrameArtifactRange }[];
  };
}

const requestFields = ["producer", "scope", "purpose", "policyDigest", "task", "branch"] as const;
const journalFields = ["tenantId", "workspaceId", "derivedWorktreeId", "sessionPseudoId", "mandateId"] as const;
const maxCursor = (1n << 64n) - 1n;

function digest(bytes: Buffer): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

async function verifyArtifact(
  port: FrameEventPort,
  binding: FrameEventBinding,
  scope: string,
  range: FrameArtifactRange,
  visibleThrough: bigint,
): Promise<void> {
  const blob = await port.readArtifact(binding, scope, range, visibleThrough);
  if (!blob) throw new Error("Artifact range is unavailable under the frame binding");
  const begin = BigInt(range.begin);
  const end = BigInt(range.end);
  if (end > BigInt(blob.length)) throw new Error("Artifact range is out of bounds");
  if (digest(blob) !== range.blobDigest) throw new Error("Artifact blob digest mismatch");
  if (digest(blob.subarray(Number(begin), Number(end))) !== range.sliceDigest) {
    throw new Error("Artifact slice digest mismatch");
  }
}

export async function resolveFrameEvents(
  validate: ReturnType<typeof createWireValidator>,
  input: unknown,
  binding: FrameEventBinding,
  port: FrameEventPort,
): Promise<{ wire: CheckedWire; events: readonly FrameEvent[]; visibleThrough: bigint }> {
  const wire = validate("frame", "request", input);
  const { body } = wire.envelope;
  if (requestFields.some((field) => body[field] !== binding[field])) {
    throw new Error("Frame request does not match the authenticated binding");
  }

  // W01 has checked the shape, canonical UInt64 strings and ordered ranges.
  const { observedEventIds, visibleThrough: cursor, delta } = body as typeof body & FrameObservations;
  const visibleThrough = BigInt(cursor);
  const authorizedThrough = await port.readVisibleThrough(binding);
  if (typeof authorizedThrough !== "bigint" || authorizedThrough < visibleThrough || authorizedThrough > maxCursor) {
    throw new Error("Journal does not authorize the requested visibility fence");
  }

  const events: FrameEvent[] = [];
  for (const id of observedEventIds) {
    const event = await port.readEvent(binding, id, visibleThrough);
    if (!event || event.eventRecordId !== id || journalFields.some((field) => event.journal[field] !== binding.journal[field])) {
      throw new Error("Observed event is unavailable under the frame binding");
    }
    if (typeof event.cursor !== "bigint" || event.cursor < 0n || event.cursor > visibleThrough) {
      throw new Error("Observed event is outside the visibility fence");
    }
    events.push(event);
  }

  for (const range of delta.artifacts) {
    await verifyArtifact(port, binding, binding.scope, range, visibleThrough);
  }
  for (const entry of delta.bindings) {
    if (entry.range) await verifyArtifact(port, binding, entry.scope, entry.range, visibleThrough);
  }
  return { wire, events, visibleThrough };
}
