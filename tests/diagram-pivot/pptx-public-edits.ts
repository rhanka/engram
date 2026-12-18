import type { TamperFault } from "../../src/diagram-pivot/gate.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import { editDiagrams, repack, rewrite, set } from "./pptx-gate-edits.js";
import { archiveOf } from "./pptx-gate-fixtures.js";
import { child, children } from "./pptx-node-fixture.js";
import { colours } from "./pptx-theme-fixture.js";

const theme = { colours, majorFont: "Aptos Display", minorFont: "Aptos" };
const alpha = "k1pwenjhquk2bk6drsvt6kpkiz25", beta = "k1aw7fokxn3vpe4fmmsver725ylm";
const edge = { sectionId: "A", ref: "r", key: "k1dquz7b24der7vz5fy7amrsench" };
const node = { sectionId: "B", ref: "Alpha", key: "k1ptghim4klmqbrjd35esomf2rfm" };
export const changes: Change[] = [
  { sectionId: "A", key: beta, ref: "Beta", kind: "deleted" },
  { ...edge, kind: "detached", role: "source", before: alpha },
  { ...edge, kind: "reconnected", role: "target", before: beta, after: alpha },
  { ...node, kind: "moved", before: { box: [0, 10, 50, 60] }, after: { box: [5, 10, 50, 60] } },
  { ...node, kind: "renamed", field: "name", before: "Alpha", after: "Renamed" },
  { ...node, kind: "restyled" },
  { sectionId: "B", key: "local:61682650:91", kind: "duplicate", ref: "Alpha", of: node.key, foreignId: "61682650:91" },
  { sectionId: "B", key: "local:61682650:92", kind: "added", text: "Other", parent: null },
  { sectionId: "B", key: "local:61682650:93", kind: "unsupported", reason: "no baseline record matches Unknown" },
];

export function edits(bytes: Uint8Array) {
  // The 200 x 100 scene is width constrained by the 640 pt slot.
  return editDiagrams(bytes, 78335485, 61682650, 5 * (640 * 12700 / 200), theme);
}

// Copy a real narrative text box with no tags or description, giving it a drawn node's exact label.
export function unbound(bytes: Uint8Array) {
  const title = archiveOf(bytes).parts.get("ppt/slides/slide1.xml")!.root!;
  const box = children(child(child(title, "p:cSld"), "p:spTree"), "p:sp")[0]!;
  return repack(bytes, page => {
    if (page.id !== 61682650) return;
    page.objects.push(rewrite(box, item => {
      if (item.name === "p:cNvPr") return set(item, { id: "94", name: "Text 94" });
      return item.name === "a:t" ? { ...item, children: ["Alpha"] } : item;
    }));
  }, undefined, theme);
}

function fault(name: TamperFault, code: string, path: string) {
  return { code, path, plant: (bytes: Uint8Array) => repack(bytes, () => {}, name, theme) };
}
export const faults = {
  "carrier-stripped": fault("carrier-stripped", "codec-carrier-missing", "customXml"),
  "digest-altered": fault("digest-altered", "codec-carrier-mismatch", "customXml"),
  "binding-removed": fault("binding-removed", "codec-binding-missing", "A"),
};
