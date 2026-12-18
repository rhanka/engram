import { expect } from "vitest";
import { LinkedRefusal, type EntryPin, type RefusalCode } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import type { ProjectionInput } from "../src/retrieval/linked/projection.js";
import fixture from "./fixtures/linked/three-graphs.json";

export const [alpha, beta, gamma] = fixture.cases[0]!.selection as [string, string, string];
export const claim = fixture.entries[2]!.graph.assertions[0]!;
export const { source, target } = claim;
export const input: ProjectionInput = {
  partition: "orchard", selectionDigest: "1".repeat(64), snapshot: "2".repeat(64), fence: "season",
  members: fixture.entries.map(({ binding }) => ({ binding: binding as EntryPin, storeId: "local/" + binding.pin.id })),
  records: fixture.entries.flatMap(e => e.graph.records), assertions: [claim],
  lexical: [{ entry: alpha, block: "terms", shard: buildLexicalShard([
    { key: source, name: "Seed", kind: "seed", sourceOrdinal: 7, extra: "green" },
  ]) }],
};
export const original = "dbcf27c27b4204f99737a89cb9db76132bd3b0463ca87e282cd8e251618c14dd";

export async function refused(pending: Promise<unknown>, code: RefusalCode) {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toHaveProperty("code", code);
}
