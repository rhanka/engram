import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Plan } from "../../src/diagram-pivot/pptx/contracts.js";
import { slideIds } from "../../src/diagram-pivot/pptx/ids.js";

function page(pageId: string, continuationIndex = 0): Plan[number] {
  const slideKey = JSON.stringify([pageId, continuationIndex]);
  return { pageId, continuationIndex, slideKey, role: "body", fragments: [] };
}

describe("pptx-slide-ids", () => {
  it("uses the first 30 SHA-256 bits of the UTF-8 key and preserves plan order", () => {
    const plan = [page('Étude "A" 🧭'), page('Étude "A" 🧭', 1), page("intro")];
    const identities = plan.map(({ slideKey }) => {
      const digest = createHash("sha256").update(slideKey, "utf8").digest();
      return { slideKey, slideId: 256 + Math.floor(digest.readUInt32BE() / 4) };
    });
    const result = slideIds(plan);
    expect(result).toStrictEqual({ status: "ok", identities });
    expect(slideIds(plan)).toStrictEqual(result);
    expect(slideIds([...plan].reverse())).toStrictEqual({ status: "ok", identities: identities.reverse() });
    if (result.status !== "ok") throw Error("expected slide identities");
    for (const { slideId } of result.identities) {
      expect(slideId).toBeGreaterThanOrEqual(256);
      expect(slideId).toBeLessThan(2 ** 31);
    }
  });

  it("refuses duplicate keys", () => {
    expect(slideIds([page("a"), page("b"), page("a")])).toMatchObject({
      status: "refused", diagnostics: [{ path: "plan[2].slideKey" }],
    });
  });

  it("refuses a real numeric collision between distinct keys", () => {
    const a = page("page-18623"), b = page("page-43575");
    for (const entry of [a, b]) {
      expect(slideIds([entry])).toMatchObject({ status: "ok", identities: [{ slideId: 446621035 }] });
    }
    expect(slideIds([a, b])).toMatchObject({ status: "refused", diagnostics: [{ path: "plan[1].slideId" }] });
  });

  it("refuses keys that disagree with the canonical page tuple or use invalid indices", () => {
    expect(slideIds([{ ...page("a"), slideKey: '["a", 0]' }]).status).toBe("refused");
    expect(slideIds([{ ...page("a"), continuationIndex: 1 }]).status).toBe("refused");
    for (const index of [-1, 0.5, Infinity]) expect(slideIds([page("a", index)]).status).toBe("refused");
  });
});
