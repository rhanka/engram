import { createHash } from "node:crypto";
import { expect } from "vitest";
import { ArchiveRefusal } from "../../src/studio-match/archive.js";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import { writeZip, type ZipWriteEntry } from "../../src/diagram-pivot/zip-write.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import type { ArchiveInput } from "../../src/studio-match/archive.js";
import { replayReview } from "../../src/studio-match/review.js";
import { decide, pair } from "./e3-fixtures.js";

export const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const emptyLogDigest = "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945";
export const fixture = (): ArchiveInput => ({
  scope: "demo", engramVersion: "0.33.0",
  inventories: [{ source: "X", revision: "v1", digest: "a".repeat(64) }],
  ontology: {
    profile: "archimate@2",
    classes: [{ id: "business-service", fields: [] }, { id: "business-process", fields: ["tier"] }],
    predicates: [{ id: "realization", fields: ["priority"], roles: ["source", "target"] }],
    entities: [
      { id: "S1", type: "business-service", label: "Service", fields: {} },
      { id: "B1", type: "business-process", label: "Process", fields: { tier: 1 } },
    ],
    links: ["R8", "R3"].map(id => ({
      id, type: "realization", ends: [{ role: "source", entity: "B1" }, { role: "target", entity: "S1" }],
      qualifiers: { priority: id === "R3" }, grade: "Verified",
      evidence: [{ id: "ob-" + id, source: "X", revision: "v1", field: "priority", digest: "b".repeat(64), locator: "sheet:A1" }],
    })),
  },
  pairs: [], log: [], reviewed: replayReview([], []),
  evolution: { comparisonId: "demo-comparison", snapshots: [{ id: "v1", digest: "c".repeat(64) }] },
});

export function approved(includePeer = true) {
  const base = fixture();
  const pairs = [pair("approved", ["X", "B1"], ["Y", "P1"])];
  const log = decide([], pairs, "approved", "accept");
  return {
    ...base, pairs, log, reviewed: replayReview(pairs, log),
    inventories: includePeer ? [{ source: "Y", revision: "v2", digest: "c".repeat(64) }, ...base.inventories] : base.inventories,
  };
}

export function members(bytes: Uint8Array) {
  const read = readZip(bytes);
  if (read.status !== "ok") throw new Error("Fixture ZIP did not open");
  return read.entries;
}

export function zip(entries: readonly ZipWriteEntry[]) {
  const out = writeZip(entries);
  if (out.status !== "ok") throw new Error("Fixture ZIP did not write");
  return out.bytes;
}

export const json = (name: string, value: unknown) => ({ name, bytes: Buffer.from(JSON.stringify(value)) });

export function refused(run: () => unknown, code: string, reason: string) {
  let caught: unknown;
  try { run(); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(LinkedRefusal);
  expect(caught).toBeInstanceOf(ArchiveRefusal);
  expect(caught).toMatchObject({ code, reason });
}
