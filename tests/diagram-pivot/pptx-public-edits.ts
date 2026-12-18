import type { TamperFault } from "../../src/diagram-pivot/gate.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import { editDiagrams, repack, rewrite, set } from "./pptx-gate-edits.js";
import { archiveOf } from "./pptx-gate-fixtures.js";
import { child, children } from "./pptx-node-fixture.js";
import { colours } from "./pptx-theme-fixture.js";

const theme = { colours, majorFont: "Inter", minorFont: "Inter" };
const alpha = "k1pie23kpd3oct7pbukzii5if6dr", beta = "k1e2pjhlrunjhpe4od75ep4ztvlq";
const edge = { sectionId: "A", ref: "relation:r", key: "k1zgeqm2254s2ej5m2xp6oqt7pyu" };
const node = { sectionId: "B", ref: "entity:Alpha", key: "k1pbzlfpyaukwd6cvk2g5rwzvimf" };
export const changes: Change[] = [
  { sectionId: "A", key: beta, ref: "entity:Beta", kind: "deleted" },
  { ...edge, kind: "detached", role: "source", before: alpha },
  { ...edge, kind: "reconnected", role: "target", before: beta, after: alpha },
  { ...node, kind: "moved", before: { box: [0, 10, 50, 60] }, after: { box: [5, 10, 50, 60] } },
  { ...node, kind: "renamed", field: "name", before: "Alpha", after: "Renamed" },
  { ...node, kind: "restyled" },
  { sectionId: "B", key: "local:61682650:91", kind: "duplicate", ref: "entity:Alpha", of: node.key, foreignId: "61682650:91" },
  { sectionId: "B", key: "local:61682650:92", kind: "added", text: "entity:Other", parent: null },
  { sectionId: "B", key: "local:61682650:93", kind: "unsupported", reason: "no baseline record matches entity:Unknown" },
];

export function edits(bytes: Uint8Array) {
  // The 256 x 144 scene fills the 640 x 360 pt slot.
  return editDiagrams(bytes, 78335485, 61682650, 5 * (640 * 12700 / 256), theme, "entity:");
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
