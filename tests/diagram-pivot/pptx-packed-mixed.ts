import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { aptos } from "./pptx-packed-provider.js";
import { mixed } from "./pptx-request-decks.js";
import { section } from "./pptx-theme-fixture.js";

export function scratch() {
  mkdirSync(".tmp", { recursive: true });
  return mkdtempSync(resolve(".tmp/pptx-"));
}
export function cleanUp(dir: string) {
  rmSync(dir, { recursive: true, force: true });
}

const [title, one, two, decision, sources] = mixed.composition.pages;
export const request = {
  ...mixed, diagrams: { B: section("B", "goal"), A: section("A", "grouping") }, themePin: aptos,
  composition: { pages: [
    { ...title, blocks: [title.blocks[0], { ...title.blocks[1], splitPoints: [5] }] },
    one, two,
    { ...decision, blocks: [decision.blocks[0], { ...decision.blocks[1], rows: [["10"], ["20"]], splitPoints: [1] }] },
    sources,
  ] },
} as const;

// Fixed occurrence keys for [viewId, recordRef, 0]. Group, area and edge label take no ledger rows.
export const ledger = ([
  ["view-A", "Beta", "k1aw7fokxn3vpe4fmmsver725ylm", "78335485:3"],
  ["view-A", "r", "k1dquz7b24der7vz5fy7amrsench", "78335485:5"],
  ["view-A", "Alpha", "k1pwenjhquk2bk6drsvt6kpkiz25", "78335485:6"],
  ["view-B", "r", "k1bwo55vppwheboi66tzms3tjkhm", "61682650:4"],
  ["view-B", "Beta", "k1e2vb36jgzonmeel4wrt4hdzfut", "61682650:5"],
  ["view-B", "Alpha", "k1ptghim4klmqbrjd35esomf2rfm", "61682650:6"],
] as const).map(([viewId, recordRef, key, foreignId]) => ({ viewId, recordRef, key, foreignId, n: 0, retired: false }));
