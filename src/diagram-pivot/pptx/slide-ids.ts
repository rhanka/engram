import { planInvalid, refuse } from "../check-internal.js";
import type { LedgerEntry } from "../ledger.js";
import { bindSlots, preparePools } from "./bindings.js";
import type { Diagram, Identity, Plan, Slot } from "./contracts.js";
import { fragments, type SlideItem, type SlidePlan } from "./fragments.js";
import { slideIds } from "./ids.js";

const bad = (path: string, message: string) => refuse([planInvalid(path, message)]);

/** Reserve all narrative IDs before C3b binds slots in section order. Keep the paint order separate. */
export function bindDeck(plan: Plan, diagrams: ReadonlyMap<string, Diagram>, prior: readonly LedgerEntry[]) {
  const ids = slideIds(plan);
  if (ids.status !== "ok") return ids;
  const previous = preparePools(prior);
  if (previous.status !== "ok") return previous;
  const reserved = new Map<number, Set<number>>();
  const pages: SlidePlan[] = [];
  const requests: { slide: Identity; slot: Slot; diagram: Diagram }[] = [];
  const remaining = new Set(diagrams.keys());
  for (const [index, page] of plan.entries()) {
    const slide = ids.identities[index]!;
    const { slideId } = slide;
    const pool = previous.pool(slideId);
    const taken = new Set<number>();
    reserved.set(slideId, taken);
    const items: SlideItem[] = [];
    for (const fragment of fragments(page)) {
      if (!("runs" in fragment)) {
        const diagram = diagrams.get(fragment.sectionId);
        if (!diagram || !remaining.delete(fragment.sectionId)) {
          return bad(fragment.blockId, "expected one diagram per slot and one slot per section");
        }
        requests.push({ slide, slot: fragment, diagram });
        items.push(fragment);
      } else {
        const id = pool.take();
        if (id === undefined) return bad(fragment.blockId, "no free narrative shape ID");
        taken.add(id);
        items.push({ text: fragment, id });
      }
    }
    pages.push({ slideId, items });
  }
  if (remaining.size) return bad("diagrams", "missing slot for a requested section");
  const bound = bindSlots(requests, prior, reserved);
  if (bound.status !== "ok") return bound;
  const bindings = new Map(bound.bindings.map(b => [b.slot.sectionId, b]));
  return { status: "ok" as const, pages, bindings };
}
