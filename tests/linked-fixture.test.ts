import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical-core.js";
import { formatKey, lockPins, parseKey, type EntryPin, type Pin } from "../src/retrieval/linked/index.js";
import fixture from "./fixtures/linked/three-graphs.json";

const bytes = readFileSync(new URL("./fixtures/linked/three-graphs.json", import.meta.url));
const hash = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const safe = (value: unknown) => canonicalBytes(value).replace(/[<>&\u2028\u2029]/g,
  c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const { cases, entries } = fixture;

describe("linked-fixture", () => {
  it("pins the exact canonical bytes and verifies each graph independently", () => {
    expect(bytes.equals(Buffer.from(safe(fixture)))).toBe(true);
    expect(hash(bytes)).toBe("9c852a27ca0da1002d529ef3376d10c13f7ecc493d2b1b7787700561838801da");
    const pins = lockPins(entries.map(({ graph, binding }) => ({
      ...binding as EntryPin, actualDigest: hash(safe(graph)),
    })));
    expect(pins).toEqual(entries.map(e => e.binding));
    for (const { graph, binding: { namespace, pin } } of entries) {
      expect(parseKey(graph.key)).toEqual({ namespace, entryId: pin.id, kind: "entry", localId: "" });
      for (const record of graph.records) expect(parseKey(record.key)).toMatchObject({ namespace, entryId: pin.id, kind: "record" });
    }
  });

  it("resolves both records in order and follows the third owner's original arrow and evidence both ways", () => {
    const keys = entries.map(e => e.graph.key);
    expect(keys).toHaveLength(3);
    expect(cases.map(c => c.selection)).toEqual([keys, keys.slice(0, 2)]);
    const resolved = entries.slice(0, 2).map(({ graph, binding }) => ({ ...graph.records[0]!, pin: binding.pin }));
    const source = resolved[0]!.key, target = resolved[1]!.key;
    const assertion = entries[2]!.graph.assertions[0]!;
    expect(entries.flatMap(e => e.graph.assertions)).toEqual([assertion]);
    expect(assertion).toMatchObject({ owner: keys[2], source, target, evidence: "observation-1",
      key: formatKey({ ...parseKey(keys[2]!), kind: "assertion", localId: "growth" }) });
    for (const { selection, resolve, neighbors } of cases) {
      const pins: Pin[] = resolve.map(r => r.pin);
      expect(pins).toEqual(resolved.map(r => r.pin));
      expect(resolve).toEqual(resolved);
      const included = selection.includes(assertion.owner);
      expect(neighbors).toEqual([
        { ref: source, direction: "out", results: included ? [{ assertion, traversed: "out", reached: target }] : [] },
        { ref: target, direction: "in", results: included ? [{ assertion, traversed: "in", reached: source }] : [] },
      ]);
    }
  });
});
