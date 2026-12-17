import { invalid, planInvalid, refuse } from "../check-internal.js";
import type { PivotView } from "../contract-fields.js";
import { checkLedger, type LedgerEntry } from "../ledger.js";
import { compareCodePoints } from "../order.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import { rankedOccurrence, rankTable } from "../ranks.js";
import { readRanks } from "../request-rank.js";
import type { Bindings, Diagram, Identity, Pptx, Slot } from "./contracts.js";
import { allocateShapeIds, ShapePool } from "./shape-ids.js";

type Request = Readonly<{ slide: Identity; slot: Slot; diagram: Diagram }>;
type Prior = Readonly<{ entry: LedgerEntry; slideId: number; id: number }>;
const byForeignId = (a: LedgerEntry, b: LedgerEntry) => compareCodePoints(a.foreignId, b.foreignId);
const conflict = (message: string) => refuse([planInvalid("bindings", message)]);
const validSlide = (id: number) => Number.isInteger(id) && id >= 256 && id < 0x80000000;

function checked(rows: LedgerEntry[]) {
  const result = checkLedger(rows.sort(byForeignId));
  return result.status === "unverified" ? conflict(result.diagnostics[0]!.message) : result;
}

function addresses(view: PivotView, diagram: Diagram) {
  const ranks = rankTable(diagram.ranks);
  if (ranks.status !== "ok") return ranks;
  const diagnostics: CodecDiagnostic[] = [];
  readRanks(diagram.ranks, "ranks", diagnostics);
  if (diagnostics.length) return refuse(diagnostics);
  const keyOf: Record<string, string> = Object.create(null);
  const refs = new Map<string, string>();
  for (const draw of [...view.nodes, ...view.edges]) {
    const recordRef = "entity" in draw ? draw.entity : draw.relation;
    const n = "n" in draw && draw.n !== undefined ? draw.n : 0;
    if (typeof n !== "number") return refuse([invalid("n", "expected a numeric rank")]);
    const result = rankedOccurrence(ranks.table, { viewId: diagram.viewId, recordRef, n });
    if (result.status !== "ok") return result;
    const { key } = result;
    if (refs.has(key) && refs.get(key) !== recordRef) {
      return refuse([{ kind: "refused", code: "codec-key-collision", message: "distinct refs share a key", key }]);
    }
    if (refs.has(key) || Object.hasOwn(keyOf, draw.occurrence)) {
      return refuse([{ kind: "refused", code: "codec-occurrence-repeated", message: "repeated draw", key }]);
    }
    keyOf[draw.occurrence] = key;
    refs.set(key, recordRef);
  }
  return { status: "ok" as const, keyOf, refs };
}

function bindOne({ slide, slot, diagram }: Request, pool: ShapePool, owners: ReadonlyMap<string, Prior>): Bindings | Refused {
  const { viewId, pivot, erd } = diagram;
  if (!validSlide(slide.slideId)) return conflict("invalid slide ID");
  const views = pivot.views.filter(v => v.view === viewId);
  if (views.length !== 1 || slot.frame !== diagram.frame) return conflict("expected one matching view and frame");
  const view = views[0]!;
  const draws = addresses(view, diagram);
  if (draws.status !== "ok") return draws;
  const reuse = new Map<string, number>();
  for (const [key, ref] of draws.refs) {
    const previous = owners.get(key);
    if (!previous) continue;
    const { entry, slideId, id } = previous;
    if (entry.retired || slideId !== slide.slideId || entry.viewId !== viewId || entry.recordRef !== ref || entry.n !== 0) {
      return conflict("cannot reassign a key or reuse a retired binding");
    }
    reuse.set(key, id);
  }
  const ids = allocateShapeIds(view, erd, draws.keyOf, pool, reuse);
  if ("status" in ids) return ids;
  const ledger = Object.entries(ids.primary).map(([key, id]) => ({
    foreignId: `${slide.slideId}:${id}`, key, viewId, recordRef: draws.refs.get(key)!, n: 0, retired: false,
  })).sort(byForeignId);
  return { ...slide, slot, ids, ledger };
}

/** B2. Narrative text, markers and cells can take IDs from the same slide reservations before binding. */
export function preparePools(
  prior: readonly LedgerEntry[], reservedIds: ReadonlyMap<number, ReadonlySet<number>> = new Map(),
) {
  const previous = checked([...prior]);
  if (previous.status !== "ok") return previous;
  const owners = new Map<string, Prior>();
  const pools = new Map<number, ShapePool>();
  function pool(slideId: number) {
    if (!pools.has(slideId)) pools.set(slideId, new ShapePool(reservedIds.get(slideId)));
    return pools.get(slideId)!;
  }
  for (const entry of previous.entries) {
    const [slideId, id] = entry.foreignId.split(":").map(Number);
    if (!slideId || !id || entry.foreignId !== `${slideId}:${id}` || !validSlide(slideId)
      || !Number.isInteger(id) || id < 2 || id > 0xffffffff) {
      return conflict("invalid prior slide or local shape ID");
    }
    pool(slideId).reserve(id);
    owners.set(entry.key, { entry, slideId, id });
  }
  return { status: "ok" as const, pool, owners, entries: previous.entries };
}

/** Only current primaries belong to a slot. Check them together with every untouched prior entry. */
export function bindSlots(
  requests: readonly Request[], prior: readonly LedgerEntry[], reservedIds?: ReadonlyMap<number, ReadonlySet<number>>,
): { readonly status: "ok"; readonly bindings: readonly Bindings[] } | Refused {
  const previous = preparePools(prior, reservedIds);
  if (previous.status !== "ok") return previous;
  const bindings: Bindings[] = [];
  for (const request of [...requests].sort((a, b) => compareCodePoints(a.slot.sectionId, b.slot.sectionId))) {
    if (bindings.at(-1)?.slot.sectionId === request.slot.sectionId) return conflict("duplicate section");
    const result = bindOne(request, previous.pool(request.slide.slideId), previous.owners);
    if ("status" in result) return result;
    bindings.push(result);
  }
  const live = bindings.flatMap(b => b.ledger);
  const keys = new Set(live.map(row => row.key));
  const all = checked([...live, ...previous.entries.filter(row => !keys.has(row.key))]);
  return all.status === "ok" ? { status: "ok", bindings } : all;
}

export const bind: Pptx["bind"] = (slide, slot, diagram, prior, reservedIds) => {
  const result = bindSlots([{ slide, slot, diagram }], prior, new Map([[slide.slideId, reservedIds]]));
  return result.status === "ok" ? result.bindings[0]! : result;
};
