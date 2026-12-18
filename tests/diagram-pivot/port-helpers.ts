import { expect } from "vitest";
import type { CodecOperation, DeferredOperation, Refused } from "../../src/diagram-pivot/codecs.js";

export interface MutableDiagram {
  envelope?: unknown;
  frame?: string;
  ranks?: unknown;
  shapes?: unknown;
  readonly [field: string]: unknown;
}

export interface MutableState {
  codec?: unknown;
  version?: unknown;
  payload?: unknown;
  digest?: unknown;
  readonly [field: string]: unknown;
}

export interface MutableRequest {
  codec?: unknown;
  strict?: unknown;
  state?: unknown;
  diagrams?: Record<string, MutableDiagram> | unknown;
  readonly [field: string]: unknown;
}

export function planId(seed: string): string {
  return `op1${seed.padEnd(26, "a").slice(0, 26)}`;
}

export function keyOf(seed: string): string {
  return `ik1${seed.padEnd(26, "b").slice(0, 26)}`;
}

export function operation(overrides: Partial<CodecOperation> = {}): CodecOperation {
  return {
    opId: planId("b"),
    effect: "create",
    method: "POST",
    path: "/widgets",
    body: { label: "planted" },
    idempotencyKey: keyOf("c"),
    dependsOn: [],
    batchable: false,
    ...overrides,
  };
}

export function deferred(overrides: Partial<DeferredOperation> = {}): DeferredOperation {
  return { opId: planId("d"), effect: "read", dependsOn: [], ...overrides };
}

export function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

export function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

export function refusedPath(result: unknown): string {
  return refusalOf(result).diagnostics[0]!.path ?? "";
}

export function validRequest(): MutableRequest {
  return {
    codec: "carrier-json",
    strict: false,
    diagrams: {
      "section-a": {
        envelope: { format: "engram.envelope/0.1" },
        frame: "engram-scene-px/1",
        ranks: [],
        shapes: { shapes: [] },
      },
    },
  };
}

export function diagramOf(request: MutableRequest): MutableDiagram {
  const diagrams = request.diagrams as Record<string, MutableDiagram>;
  const section = diagrams["section-a"];
  if (!section) throw new Error("planted fixture lost its section");
  return section;
}

export function validState(): MutableState {
  return { codec: "carrier-json", version: "0.1.0", payload: "{}", digest: "a".repeat(64) };
}
