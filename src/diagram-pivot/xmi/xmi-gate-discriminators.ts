// engram.sparx-bridge/0.1 — individual per-construct XMI import and export
// discriminators (lot M6, plan §0, §3.2). One minimal document per closed
// admitted-subset entry, executed individually: import succeeds only when
// admission observes the entry's element; export succeeds only when a
// profile projection round-trips through the writer and the entry is
// observed again (by element, or — for constructs the writer re-emits as
// sheets — by the construct's own distinguishing field on the round-tripped
// document or projection, never by the input XML and never by any metadata
// merely being present). Counts
// are successes only — no aggregate fixture stands in for any entry. Pure,
// no I/O beyond the codec calls.
import type { CodecState } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { resolveSparxIds } from "../sparx-ids.js";
import { admitXmi } from "./xmi-admit.js";
import { XMI_ADMITTED_CONSTRUCTS, type XmiConstructEntry } from "./xmi-inventory.js";
import { XMI_DISCRIMINATOR_CASES, type XmiDiscriminatorCase } from "./xmi-gate-discriminator-cases.js";
import { XMI_METADATA_FACTS } from "./xmi-gate-metadata-facts.js";
import { projectXmiArchi, type XmiArchiProjection } from "./xmi-map-archi.js";
import { projectXmiErd, type XmiErdProjection } from "./xmi-map-erd.js";
import { elementKey, subjectOf } from "./xmi-map-shared.js";
import { xmiWriteInputOf } from "./xmi-gate-snapshots.js";
import { writeXmi } from "./xmi-write.js";

export type { XmiDiscriminatorCase };
export interface XmiConstructDiscriminator { readonly id: string; readonly element: string; readonly xml: Uint8Array }

/** One minimal targeted discriminator per admitted inventory entry (40 entries). */
export const XMI_CONSTRUCT_DISCRIMINATORS: readonly XmiConstructDiscriminator[] = Object.freeze(
  XMI_ADMITTED_CONSTRUCTS.map((entry) => {
    const found = XMI_DISCRIMINATOR_CASES.find((c) => c.id === entry.id);
    return Object.freeze({ id: entry.id, element: entry.element, xml: found?.xml ?? new Uint8Array(0) });
  }),
);

/** Every admitted element key observed in an admitted tree, sorted and unique. */
export function observedXmiConstructs(root: XmlElement): readonly string[] {
  const seen = new Set<string>(), stack: XmlElement[] = [root];
  while (stack.length > 0) {
    const el = stack.pop()!;
    seen.add(elementKey(el));
    for (const c of el.children) if (typeof c !== "string") stack.push(c);
  }
  return Object.freeze([...seen].sort());
}

const entryOf = (d: XmiConstructDiscriminator): XmiConstructEntry | undefined =>
  XMI_ADMITTED_CONSTRUCTS.find((e) => e.id === d.id);

/** Executes one entry's import discriminator; true only if admitted with its element observed. */
export function runXmiImportDiscriminator(entry: XmiConstructDiscriminator): boolean {
  const admitted = admitXmi(entry.xml);
  return admitted.status === "ok" && observedXmiConstructs(admitted.root).includes(entry.element);
}

type AnyProjection = XmiArchiProjection | XmiErdProjection;

function metadataTargetObserved(entry: XmiConstructEntry, proj: AnyProjection): boolean {
  const fields = proj.metadata.map((m) => m.fields);
  if (entry.target === "metadata.description") return fields.some((f) => (f.description?.length ?? 0) > 0);
  if (entry.target === "metadata.constraints") return fields.some((f) => (f.constraints?.length ?? 0) > 0);
  if (entry.target === "metadata.taggedValues") return fields.some((f) => (f.taggedValues?.length ?? 0) > 0);
  if (entry.target === "metadata.documents") return fields.some((f) => (f.documents?.length ?? 0) > 0);
  if (entry.target === "metadata.fields") return fields.some((f) =>
    f.alias !== undefined || f.stereotype !== undefined || f.status !== undefined || f.version !== undefined ||
    f.phase !== undefined || f.author !== undefined || f.created !== undefined || f.modified !== undefined || (f.keywords?.length ?? 0) > 0);
  return false;
}

/** A re-emitted metadata construct counts only when its own distinguishing
 * field survives on the round-tripped output: the re-admitted document and the
 * re-projection it yields. The input XML is never evidence of export. */
function metadataEvidence(entry: XmiConstructEntry, root: XmlElement, proj: AnyProjection): boolean {
  const fact = XMI_METADATA_FACTS[entry.id];
  if (fact === undefined) return metadataTargetObserved(entry, proj);
  const only = proj.elements.length === 1 ? proj.elements[0] : undefined;
  const subject = only === undefined ? undefined : subjectOf("entity", only.entity);
  const target = subject === undefined ? undefined : proj.metadata.find((m) => m.subject === subject);
  return fact.exported(root, target?.fields);
}

/** True when a construct carries its own export fact: the fact then decides,
 * never the bare presence of the construct's element in the output (§1). */
const hasOwnFact = (id: string): boolean => XMI_METADATA_FACTS[id] !== undefined;

/** Executes one entry's export discriminator; true only if a profile round-trips it and it is observed again. */
export function runXmiExportDiscriminator(entry: XmiConstructDiscriminator, state: CodecState): boolean {
  const inv = entryOf(entry);
  if (inv === undefined) return false;
  for (const profile of ["archimate", "erd"] as const) {
    const adm = admitXmi(entry.xml, { state });
    if (adm.status !== "ok") continue;
    const proj = profile === "archimate" ? projectXmiArchi(adm) : projectXmiErd(adm);
    if (proj.status !== "ok") continue;
    const written = writeXmi(xmiWriteInputOf(proj), { bindings: adm.bindings, holder: adm.holder, tool: adm.target.tool });
    if (written.status !== "ok") continue;
    const reAdm = admitXmi(written.bytes);
    if (reAdm.status !== "ok") continue;
    // A construct with its own fact is decided by that fact alone (§1): the bare
    // presence of its element in the output never stands in for its field.
    if (!hasOwnFact(inv.id) && observedXmiConstructs(reAdm.root).includes(entry.element)) return true;
    const reProj = profile === "archimate" ? projectXmiArchi(reAdm) : projectXmiErd(reAdm);
    if (reProj.status === "ok" && metadataEvidence(inv, reAdm.root, reProj)) return true;
  }
  return false;
}

export interface XmiPerConstructMeasurement {
  readonly importCases: readonly string[];
  readonly exportCases: readonly string[];
  readonly importExecuted: number;
  readonly exportExecuted: number;
}

/** Executes every per-entry import and export discriminator individually; counts successes only. */
export function measureXmiPerConstruct(
  importList: readonly XmiConstructDiscriminator[] = XMI_CONSTRUCT_DISCRIMINATORS,
  exportList: readonly XmiConstructDiscriminator[] = XMI_CONSTRUCT_DISCRIMINATORS,
): XmiPerConstructMeasurement {
  const init = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
  const importCases: string[] = [], exportCases: string[] = [];
  for (const entry of importList) if (runXmiImportDiscriminator(entry)) importCases.push(entry.id);
  if (init.status === "ok") {
    for (const entry of exportList) if (runXmiExportDiscriminator(entry, init.state)) exportCases.push(entry.id);
  }
  return Object.freeze({
    importCases: Object.freeze(importCases),
    exportCases: Object.freeze(exportCases),
    importExecuted: importList.length,
    exportExecuted: init.status === "ok" ? exportList.length : 0,
  });
}

/** Per-construct proof faults by name: uncovered, duplicated, refused-in-scope, or extra cases. */
export function xmiInventoryFaults(cases: readonly string[]): readonly string[] {
  const faults: string[] = [], declared = new Set<string>(), covered = new Set(cases);
  for (const one of XMI_ADMITTED_CONSTRUCTS) {
    if (declared.has(one.id)) { faults.push(`duplicate:${one.id}`); continue; }
    declared.add(one.id);
    if (!covered.has(one.id)) faults.push(`uncovered:${one.id}`);
  }
  for (const id of cases) if (!declared.has(id)) faults.push(`extra:${id}`);
  return Object.freeze(faults);
}
