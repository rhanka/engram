import { describe, expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { CODEC_DIAGNOSTICS } from "../../src/diagram-pivot/codes.js";
import { validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { flattenLeaves, pathKey } from "../../src/diagram-pivot/project-leaves.js";
import type { TraceSegment } from "../../src/diagram-pivot/project-leaves.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import type { PivotProjection } from "../../src/diagram-pivot/to-pivot.js";
import {
  liveGitEnvelope,
  makeEnvelope,
  reverseKeys,
  threeEndedRelation,
  threeEndedViewEdge,
} from "./to-pivot-fixtures.js";

function projected(envelope: unknown): PivotProjection {
  const result = toPivot(envelope);
  if (result.status !== "ok") throw new Error(`refused: ${JSON.stringify(result.diagnostics)}`);
  return result;
}

function refused(envelope: unknown): { readonly diagnostics: readonly unknown[] } {
  const result = toPivot(envelope);
  if (result.status !== "refused") throw new Error("expected a refusal");
  return result;
}

function byPath(left: readonly TraceSegment[], right: readonly TraceSegment[]): number {
  const [a, b] = [pathKey(left), pathKey(right)];
  return a < b ? -1 : a > b ? 1 : 0;
}

function resolveAt(value: unknown, at: readonly TraceSegment[]): unknown {
  let cursor: unknown = value;
  for (const segment of at) {
    const holder = cursor as Record<string | number, unknown> | null;
    cursor = typeof holder === "object" && holder !== null ? holder[segment] : undefined;
  }
  return cursor;
}

function onlyProfile(value: unknown, profile: string): Record<string, unknown> {
  const declarations = value as Record<string, Record<string, unknown>>;
  return Object.fromEntries(Object.entries(declarations).filter(([, one]) => one?.profile === profile));
}

describe("toPivot (P2)", () => {
  it("writes both the semantic and the view ref on every projected item", () => {
    const { pivot } = projected(makeEnvelope());
    const entities = new Set(pivot.elements.map((element) => element.entity));
    const relations = new Set(pivot.relations.map((relation) => relation.relation));
    const occurrences = new Set(pivot.views[0]!.nodes.map((node) => node.occurrence));
    expect(entities).toEqual(new Set(["entity:alpha", "entity:beta"]));
    for (const node of pivot.views[0]!.nodes) {
      expect(node.entity.trim()).not.toBe("");
      expect(node.occurrence.trim()).not.toBe("");
      expect(entities.has(node.entity)).toBe(true);
    }
    expect(pivot.views[0]!.edges).toHaveLength(1);
    for (const edge of pivot.views[0]!.edges) {
      expect(edge.relation.trim()).not.toBe("");
      expect(edge.occurrence.trim()).not.toBe("");
      expect(relations.has(edge.relation)).toBe(true);
      for (const end of edge.ends) expect(occurrences.has(end.occurrence)).toBe(true);
    }
    const names = Object.fromEntries(pivot.elements.map((element) => [element.entity, element.name]));
    expect(names).toEqual({ "entity:alpha": "Alpha", "entity:beta": "Beta" });
    expect(pivot.elements[0]?.parts.map(({ id }) => id)).toEqual(["port:alpha-1"]);
    expect(pivot.elements[1]?.parts).toEqual([]);
    expect(pivot.views[0]!.nodes.find((node) => node.occurrence === "occurrence:o-beta")?.parent)
      .toBe("occurrence:o-alpha");
  });

  it("refuses a three-ended relation with a closed code, never an exception", () => {
    for (const envelope of [threeEndedRelation(), threeEndedViewEdge()]) {
      expect(() => toPivot(envelope)).not.toThrow();
      const result = refused(envelope);
      expect(result.diagnostics).toMatchObject([{ kind: "refused", code: "codec-input-invalid" }]);
      expect(CODEC_DIAGNOSTICS.some((entry) => entry.code === "codec-input-invalid")).toBe(true);
      expect((result.diagnostics[0] as { path: string }).path).toMatch(/\.endpoints$/);
    }
    expect(JSON.stringify(refused(threeEndedRelation()))).toContain("two ends");
    expect(JSON.stringify(refused(threeEndedRelation()))).toBe(JSON.stringify(refused(threeEndedRelation())));
  });

  it("gives byte-equal output on two runs, whatever the input key order", () => {
    const first = projected(makeEnvelope());
    const second = projected(makeEnvelope());
    expect(second.bytes).toBe(first.bytes);
    expect(first.bytes).toBe(canonicalBytes(first.pivot));
    expect(JSON.parse(first.bytes)).toEqual(first.pivot);
    const reversed = projected(reverseKeys(makeEnvelope()));
    expect(reversed.bytes).toBe(first.bytes);
    expect(reversed.trace).toEqual(first.trace);
  });

  it("writes no fact the envelope lacks: every pivot leaf traces to an input field", () => {
    const envelope = makeEnvelope();
    const result = projected(envelope);
    const leaves = flattenLeaves(result.pivot).sort((left, right) => byPath(left.at, right.at));
    expect(result.trace.map((entry) => pathKey(entry.at))).toEqual(leaves.map((leaf) => pathKey(leaf.at)));
    for (const leaf of leaves) {
      const at = pathKey(leaf.at);
      const rule = result.trace.find((entry) => pathKey(entry.at) === at)!.rule;
      if (rule.kind === "copy") expect(resolveAt(envelope, rule.from), at).toEqual(leaf.value);
      else if (rule.kind === "stringified") expect(leaf.value, at).toBe(String(resolveAt(envelope, rule.from)));
      else if (rule.kind === "text") {
        const raw = resolveAt(envelope, rule.from) as { readonly kind?: string; readonly value?: unknown };
        expect(raw.kind, at).toBe("text");
        expect(leaf.value, at).toBe(raw.value);
      } else if (rule.kind === "sha256") expect(leaf.value, at).toBe(`sha256:${digestOfPreimage(resolveAt(envelope, rule.from))}`);
      else if (rule.kind === "profile-pin") {
        const declarations = onlyProfile(resolveAt(envelope, rule.from), rule.profile);
        expect(leaf.value, at).toBe(`sha256:${digestOfPreimage({ id: rule.profile, declarations })}`);
      } else if (rule.kind === "invalid-text") {
        expect(resolveAt(envelope, rule.from), at).toBeDefined();
        expect(leaf.value, at).toBe("");
      } else if (rule.kind === "absent") expect(resolveAt(envelope, rule.from), at).toBeUndefined();
      else if (rule.kind === "empty") {
        expect(leaf.value, at).toEqual([]);
        if (rule.from) expect(resolveAt(envelope, rule.from), at).toBeDefined();
      } else expect(leaf.value, at).toBe(rule.value);
    }
    const invented = result.trace.filter(
      (entry) => entry.rule.kind === "contract" || (entry.rule.kind === "empty" && !entry.rule.from),
    );
    expect(invented.map((entry) => pathKey(entry.at))).toEqual([pathKey(["format"]), pathKey(["source", "references"])]);
  });

  it("validates against the P1 contract validator under the 0.x.y format", () => {
    const { pivot } = projected(makeEnvelope());
    expect(validatePivotDocument(pivot).status).toBe("ok");
    expect(pivot.format).toBe("engram.diagram-pivot/0.2.0");
    expect(pivot.format).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+\.\d+$/);
  });

  it("refuses an envelope whose pin carries no source graph digest, or a port that is not an object", () => {
    expect(refused(liveGitEnvelope())).toMatchObject({
      diagnostics: [{ kind: "refused", code: "codec-input-missing", path: "pin.sourcePin.sourceGraphDigestSha256" }],
    });
    const broken = makeEnvelope();
    const semantic = broken.semanticSubgraph as { ports: Record<string, unknown> };
    semantic.ports["port:alpha-1"] = "flat";
    expect(refused(broken).diagnostics[0]).toMatchObject({
      code: "codec-input-invalid",
      path: "semanticSubgraph.ports.port:alpha-1",
    });
  });
});
