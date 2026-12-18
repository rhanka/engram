import { describe, expect, it } from "vitest";
import { CHANGE_LIST_FORMAT, CODEC_CONTRACTS, CODEC_IDS, CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT } from "../src/diagram-pivot/codecs.js";

// RED `codec-port-contract` (NOTE-diagram-pivot.r4.md §4, r5 §4, ERRATUM-r5.1):
// the published schema and the runtime validator accept exactly the same
// fixtures, one explicit contract; an unknown field is refused; the closed
// diagnostic inventory is the notes' and nothing else; a plan and a delivery are
// checked against closed shapes; a pull that would never end is refused.
// Contract ids stay 0.x (owner rule 12/12).

describe("codec-port-contract: contract identifiers stay 0.x", () => {
  it("publishes 0.x semver ids only", () => {
    const ids = [CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CHANGE_LIST_FORMAT];
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ids) expect(id).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+(\.\d+)?$/);
    expect(CODEC_PORT_CONTRACT).toBe("engram.codec-port/0.1");
    expect(CODEC_REQUEST_FORMAT).toBe("engram.codec-request/0.2");
    expect(CHANGE_LIST_FORMAT).toBe("engram.diagram-change-list/0.2.0");
  });

  it("carries one frozen contract map naming the same three ids", () => {
    expect(Object.isFrozen(CODEC_CONTRACTS)).toBe(true);
    expect(new Set(Object.values(CODEC_CONTRACTS)))
      .toEqual(new Set([CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CHANGE_LIST_FORMAT]));
    for (const id of Object.values(CODEC_CONTRACTS)) expect(id).not.toMatch(/\/[1-9]\d*$/);
  });

  it("declares the closed built-in codec ids of r5 §4.1", () => {
    expect(Object.isFrozen(CODEC_IDS)).toBe(true);
    expect([...CODEC_IDS].sort()).toEqual([
      "carrier-json",
      "drawio",
      "mural",
      "mural-import",
      "oef",
      "office-svg",
      "pptx",
      "xmi",
    ]);
  });
});
