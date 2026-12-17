import { invalid, refuse } from "../check-internal.js";
import type { LedgerEntry } from "../ledger.js";
import type { CodecReport, PivotClass, Refused } from "../port.js";
import { rankedOccurrence, rankTable } from "../ranks.js";
import { verifiedReport, type ExpectedKey } from "../report.js";
import type { Diagram, ExtractResult, Plan, Pptx, SectionRecord, Slide, Style } from "./contracts.js";
import { sealCustomPart } from "./custom-part.js";
import { drawSlide } from "./fragments.js";
import { pack } from "./opc.js";
import { readArchive } from "./read-archive.js";
import { bindDeck } from "./slide-ids.js";

type Diagrams = ReadonlyMap<string, Diagram>;

function packDeck(
  plan: Plan, diagrams: Diagrams, style: Style, prior: readonly LedgerEntry[],
): Uint8Array | Refused {
  const bound = bindDeck(plan, diagrams, prior);
  if (bound.status !== "ok") return bound;
  const slides: Slide[] = [], records: SectionRecord[] = [];
  for (const page of bound.pages) {
    const drawn = drawSlide(page, bound.bindings, diagrams, style);
    if (drawn.status !== "ok") return drawn;
    slides.push(drawn.slide);
    for (const record of drawn.records) records.push(record);
  }
  const live = new Set(records.flatMap(r => r.carrier.ledger.map(row => row.key)));
  const retired = prior.filter(row => !live.has(row.key)).map(row => ({ ...row, retired: true }));
  const custom = sealCustomPart(records, retired);
  if ("status" in custom) return custom;
  return pack(style.sizeEMU, style.theme, slides, custom);
}

/** Derive expectations independently of allocated IDs, emitted objects and sealed carrier tuples. */
function requestedKeys(diagrams: Diagrams): { readonly status: "ok"; readonly expected: readonly ExpectedKey[] } | Refused {
  const expected: ExpectedKey[] = [];
  for (const [sectionId, { viewId, pivot, ranks }] of diagrams) {
    const views = pivot.views.filter(v => v.view === viewId);
    if (views.length !== 1) return refuse([invalid(sectionId, "expected one selected view")]);
    const table = rankTable(ranks);
    if (table.status !== "ok") return table;
    const view = views[0]!;
    for (const draw of [...view.nodes, ...view.edges]) {
      const recordRef = "entity" in draw ? draw.entity : draw.relation;
      const n = "n" in draw && draw.n !== undefined ? draw.n : 0;
      if (typeof n !== "number") return refuse([invalid("n", "expected a numeric rank")]);
      const result = rankedOccurrence(table.table, { viewId, recordRef, n });
      if (result.status !== "ok") return result;
      expected.push({ sectionId, key: result.key });
    }
  }
  return { status: "ok", expected };
}

type BuiltDeck = Readonly<{
  status: "ok"; bytes: Uint8Array; report: CodecReport; read: Extract<ExtractResult, { status: "ok" }>;
}>;

/** The host supplies the C4b reader and pivot ceiling. Keep the read for the subsequent clean-import gate. */
export function makeBuildDeck(extract: Pptx["extract"], pivot: PivotClass) {
  return function buildDeck(
    plan: Plan, diagrams: Diagrams, style: Style, strict: boolean, prior: readonly LedgerEntry[] = [],
  ): BuiltDeck | Refused {
    const request = requestedKeys(diagrams);
    if (request.status !== "ok") return request;
    const bytes = packDeck(plan, diagrams, style, prior);
    if (!(bytes instanceof Uint8Array)) return bytes;
    const graph = readArchive(bytes);
    if (graph.status !== "ok") return graph;
    const read = extract(graph);
    if (read.status !== "ok") return refuse(read.diagnostics);
    // Do not deduplicate copies or strip the approximations attached to each owner.
    const found = read.sections.flatMap(section => section.found);
    const verdict = verifiedReport({ expected: request.expected, found, strict, pivot, fit: "estimated" });
    if (verdict.status !== "ok") return verdict;
    return { status: "ok", bytes, read, report: verdict.report };
  };
}
