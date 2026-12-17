import { expect, it } from "vitest";
import { verifyNative, type NativeSlide } from "../../src/diagram-pivot/pptx/verify.js";
import { element } from "../../src/diagram-pivot/pptx/xml.js";
import { repack, rewrite, set } from "./pptx-gate-edits.js";
import { bytes, ledger, slideId } from "./pptx-gate-fixtures.js";
import { attr, child } from "./pptx-node-fixture.js";

const expected: NativeSlide[] = ["B", "A"].map(section => {
  const id = (ref: string) => Number(ledger(section).find(r => r.recordRef === ref)!.foreignId.split(":")[1]);
  const goal = section === "B";
  return {
    id: slideId(section),
    shapes: [
      { id: 2, preset: "rect", text: ["Area"] },
      { id: id("Alpha"), preset: goal ? "octagon" : "rect", text: [goal ? "Goal" : "Grouping", "Alpha"] },
      { id: id("Beta"), preset: "rect", text: ["Grouping", "Beta"] },
      { id: id("r") - 1, preset: "rect", text: ["Build"] },
    ],
    connectors: [{ id: id("r"), source: [id("Alpha"), goal ? 6 : 3], target: [id("Beta"), 1] }],
  };
});

it("checks native runs, presets, connector roles and sites directly from both slides without the carrier", () => {
  const input = bytes();
  const pending = { graphical: "unverified", repeats: false };
  expect(verifyNative(input, expected)).toEqual(pending);
  expect(verifyNative(repack(input, () => {}, "carrier-stripped"), expected)).toEqual(pending);
});

it.each(["text", "locked", "preset", "source", "target", "wrong owner", "missing end", "connector"])(
  "caps graphics at picture on G4 failure for %s even with the original carrier", fault => {
    const changed = repack(bytes(), page => {
      if (page.id !== slideId("B")) return;
      page.objects = page.objects.map(o => rewrite(o, node => {
        if (fault === "text" && node.name === "a:t" && node.children[0] === "Alpha") return { ...node, children: [] };
        if (fault === "locked" && node.name === "p:cNvSpPr") {
          return { ...node, children: [element("a:spLocks", { noTextEdit: 1 })] };
        }
        if (fault === "preset" && attr(node, "prst") === "octagon") return set(node, { prst: "rect" });
        if (fault === "source" && node.name === "a:stCxn") return set(node, { idx: "3" });
        if (fault === "target" && node.name === "a:endCxn") return set(node, { idx: "2" });
        if (fault === "wrong owner" && node.name === "a:stCxn") return set(node, { id: "2" });
        if (fault === "missing end" && node.name === "p:cNvCxnSpPr") {
          return { ...node, children: [child(node, "a:stCxn")] };
        }
        if (fault === "connector" && attr(node, "prst") === "straightConnector1") return set(node, { prst: "line" });
        return node;
      }));
    });
    expect(verifyNative(changed, expected)).toEqual({ graphical: "picture", repeats: false });
  },
);
