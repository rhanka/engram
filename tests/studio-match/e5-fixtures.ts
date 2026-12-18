import { expect } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import type { ArchivedOntology, InventoryPin } from "../../src/studio-match/archive.js";
import {
  EvolutionRefusal, type EvolutionRefusalDetail, type EvolutionRefusalReason, type ReviewedState,
} from "../../src/studio-match/evolution.js";
import { digest, emptyLogDigest } from "./e4-fixtures.js";

export const pin = (source: string, revision: string, fill: string): InventoryPin =>
  ({ source, revision, digest: fill.repeat(64) });

export const baseOntology = (revision = "v1", tier: number | string = 1, target = "B0"): ArchivedOntology => ({
  profile: "archimate@2",
  classes: [
    { id: "business-process", fields: ["tier"] },
    { id: "business-service", fields: [] },
    { id: "deliverable", fields: [] },
  ],
  predicates: [{ id: "realization", fields: ["priority"], roles: ["source", "target"] }],
  entities: [
    { id: target, type: "business-process", label: "Process", fields: { tier } },
    { id: "D1", type: "deliverable", label: "Deliverable", fields: {} },
    { id: "S1", type: "business-service", label: "Service", fields: {} },
  ],
  links: [
    {
      id: "R2", type: "realization",
      ends: [{ role: "source", entity: "D1" }, { role: "target", entity: target }],
      qualifiers: { priority: false }, grade: "Tentative",
      evidence: [{ id: "ob-R2", source: "X", revision, field: "assertion", digest: "b".repeat(64), locator: "sheet:A2" }],
    },
    {
      id: "R3", type: "realization",
      ends: [{ role: "source", entity: target }, { role: "target", entity: "S1" }],
      qualifiers: { priority: true }, grade: "Verified",
      evidence: [{ id: "ob-R3", source: "X", revision, field: "priority", digest: "b".repeat(64), locator: "sheet:A3" }],
    },
    {
      id: "R8", type: "realization",
      ends: [{ role: "source", entity: target }, { role: "target", entity: "S1" }],
      qualifiers: { priority: false }, grade: "Verified",
      evidence: [{ id: "ob-R8", source: "X", revision, field: "priority", digest: "b".repeat(64), locator: "sheet:A8" }],
    },
  ],
  aliases: [],
  linkAlignments: [],
});

export const state = (id: string, ontology: ArchivedOntology, revision = id, fill = "a"): ReviewedState => ({
  id,
  ontology,
  inventories: [pin("X", revision, fill)],
  decisionDigest: emptyLogDigest,
});

export const canonicalJson = (value: unknown): string => JSON.stringify(value, (_k, item: unknown) =>
  item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : Number(a > b))) : item,
);

export const hashJson = (value: unknown): string => digest(canonicalJson(value));

export function evoRefused(
  run: () => unknown,
  code: string,
  reason: EvolutionRefusalReason,
  detail?: EvolutionRefusalDetail,
) {
  let caught: unknown;
  try { run(); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(LinkedRefusal);
  expect(caught).toBeInstanceOf(EvolutionRefusal);
  expect(caught).toMatchObject(detail ? { code, reason, detail } : { code, reason });
}
