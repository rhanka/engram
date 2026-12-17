import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import { invalid, refuse } from "../check-internal.js";
import type { PivotClass } from "../port.js";
import { openState, sealState } from "../state.js";
import type { XmlElement } from "../xml-read.js";
import { changes } from "./changes.js";
import type { Pair, Pptx } from "./contracts.js";
import { makeBuildDeck } from "./encode.js";
import { PPTX_STATE, stateBody } from "./prior.js";
import { readArchive } from "./read-archive.js";
import { attribute, child, children } from "./read-tags.js";
import { A, P } from "./xml.js";

const mediaType = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const failure = (message: string) => refuse([invalid("pptx", message)]);

/** The caller owns the filename and qualified pivot ceiling. No host registration here. */
export function makeEncode(extract: Pptx["extract"], pivot: PivotClass, name: string): Pptx["encode"] {
  const buildDeck = makeBuildDeck(extract, pivot);
  return (plan, diagrams, style, strict, prior) => {
    try {
      const opened = prior === undefined ? undefined : openState(prior, PPTX_STATE);
      if (opened?.status === "refused") return opened;
      const built = buildDeck(plan, diagrams, style, strict, opened?.body.bindings);
      if (built.status === "refused") return built.diagnostics.length ? built : failure("deck did not verify");
      const { read, bytes, report } = built;

      // Complete C4b's import on the actual package already read for loss accounting.
      // Prior lineage is for allocation only. It can describe a different revision.
      const imported = changes(read);
      if (imported.status !== "clean" || imported.changeList.changes.length) {
        return imported.diagnostics.length ? refuse(imported.diagnostics) : failure("deck did not re-import cleanly");
      }
      if (read.sections.length !== diagrams.size) return failure("section count changed on re-import");
      for (const { original, section } of read.sections) {
        const diagram = diagrams.get(original.sectionId);
        if (!diagram || original.viewId !== diagram.viewId || original.semantic !== diagram.source.semantic
          || original.view !== diagram.source.view || original.documentDigest !== diagram.pivot.digests.document
          || original.projectionDigest !== diagram.pivot.digests.projection[diagram.viewId]
          || canonicalBytes(section.carrier.ranks) !== canonicalBytes(diagram.ranks)) {
          return failure("source baseline changed on re-import");
        }
      }
      const body = stateBody(read);
      if (opened) {
        const byKey = new Map(body.bindings.map(row => [row.key, row]));
        for (const previous of opened.body.bindings) {
          const current = byKey.get(previous.key);
          if (current?.foreignId !== previous.foreignId || (previous.retired && !current.retired)) {
            return failure("a prior binding was lost or reassigned");
          }
        }
      }
      const sealed = sealState({ ...PPTX_STATE, body });
      if (sealed.status !== "ok") return sealed;
      return { status: "ok", files: [{ name, mediaType, bytes }], state: sealed.state, report };
    } catch {
      return failure("could not build and verify the deck");
    }
  };
}

export type NativeSlide = Readonly<{
  id: number;
  shapes: readonly Readonly<{ id: number; preset: string; text: readonly string[] }>[];
  connectors: readonly Readonly<{ id: number; source: Pair; target: Pair }>[];
}>;

function preset(shape: XmlElement) {
  return attribute(child(child(shape, P, "spPr"), A, "prstGeom"), "prst");
}

function editable(shape: XmlElement, expected: readonly string[]) {
  const locks = child(child(child(shape, P, "nvSpPr"), P, "cNvSpPr"), A, "spLocks");
  if (["1", "true"].includes(attribute(locks, "noTextEdit") ?? "")) return false;
  const paragraphs = children(child(shape, P, "txBody"), A, "p");
  return paragraphs.length === expected.length && paragraphs.every((paragraph, i) => {
    const runs = children(paragraph, A, "r");
    if (children(paragraph, A, "fld").length || children(paragraph, A, "br").length) return false;
    return runs.every(run => children(run, A, "t").length === 1)
      && runs.map(run => child(run, A, "t")!.children.join("")).join("") === expected[i];
  });
}

function matchesSlide(root: XmlElement | undefined, expected: NativeSlide) {
  const tree = child(child(root, P, "cSld"), P, "spTree");
  const shapes = children(tree, P, "sp"), connectors = children(tree, P, "cxnSp");
  if (!tree || children(tree, P, "pic").length || shapes.length !== expected.shapes.length
    || connectors.length !== expected.connectors.length) return false;

  const local = new Set<number>();
  const byId = new Map(shapes.map(s => [attribute(child(child(s, P, "nvSpPr"), P, "cNvPr"), "id"), s]));
  for (const { id, text, preset: wanted } of expected.shapes) {
    const shape = byId.get(String(id));
    if (local.has(id) || !shape || preset(shape) !== wanted || !editable(shape, text)) return false;
    local.add(id);
  }
  const lines = new Map(connectors.map(s => [attribute(child(child(s, P, "nvCxnSpPr"), P, "cNvPr"), "id"), s]));
  for (const { id, source, target } of expected.connectors) {
    const line = lines.get(String(id));
    if (!line || local.has(id) || preset(line) !== "straightConnector1") return false;
    lines.delete(String(id));
    const glue = child(child(line, P, "nvCxnSpPr"), P, "cNvCxnSpPr");
    for (const [role, [owner, site]] of [["stCxn", source], ["endCxn", target]] as const) {
      const ends = children(glue, A, role);
      if (ends.length !== 1 || !local.has(owner) || attribute(ends[0], "id") !== String(owner)
        || attribute(ends[0], "idx") !== String(site)) return false;
    }
  }
  return true;
}

/** G4 uses independent corpus expectations and slide XML alone. G5 requires a versioned host run. */
export function verifyNative(bytes: Uint8Array, expected: readonly NativeSlide[]) {
  const graph = readArchive(bytes);
  const passed = graph.status === "ok" && graph.slides.length === expected.length
    && expected.some(s => s.connectors.length > 0) && graph.slides.every(({ id, name }, index) => {
      const slide = expected[index]!;
      return id === slide.id && matchesSlide(graph.parts.get(name)?.root, slide);
    });
  return { graphical: passed ? "unverified" : "picture", repeats: false } as const;
}
