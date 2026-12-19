import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { archiveAliases, archiveLinkAlignments } from "./archive-alignments.js";
import { ontologyPayload } from "./archive-ontology.js";
import { ArchiveRefusal, type ArchivedOntology, type InventoryPin } from "./archive-types.js";
import { byText, digestText, inventories, safeText, snapshot } from "./archive-validation.js";
import { record } from "./e2-validation.js";
import {
  EvolutionRefusal, needEvo, type EvolutionChange, type EvolutionNode, type EvolutionRefusalReason, type ReviewedState,
} from "./evolution-types.js";

const targetOrder = ["profile", "class", "predicate", "entity", "link", "alias", "link_alignment"] as const;
const kindOrder = ["field_edit", "rename", "split", "merge", "remove", "add"] as const;

export const stateHash = (state: ArchivedOntology): string => digestOfPreimage(state);

/** Integrity digest over canonical `{ hash, inventories, decisionDigest }` bound into edges. */
export const nodeDigest = (
  node: Pick<EvolutionNode, "hash" | "inventories" | "decisionDigest">,
): string => digestOfPreimage({ decisionDigest: node.decisionDigest, hash: node.hash, inventories: node.inventories });

export function evoShape(
  value: unknown,
  fields: string,
  reason: EvolutionRefusalReason = "invalid_graph",
): asserts value is Record<string, unknown> {
  needEvo(record(value), reason);
  const allowed = fields.split(" ");
  needEvo(Object.keys(value as object).every(key => allowed.includes(key)), reason);
}

/** Deeply snapshot untrusted input using E4's Proxy-safe canonical snapshot. */
export function evoSnapshot<T>(value: T, reason: EvolutionRefusalReason = "invalid_graph"): T {
  try {
    return snapshot(value);
  } catch (error) {
    if (error instanceof ArchiveRefusal) throw new EvolutionRefusal(reason);
    throw new EvolutionRefusal("internal_error");
  }
}

export function canonicalizePins(value: unknown, reason: EvolutionRefusalReason = "invalid_state"): InventoryPin[] {
  try {
    return inventories(structuredClone(value));
  } catch (error) {
    if (error instanceof ArchiveRefusal) throw new EvolutionRefusal(reason);
    throw new EvolutionRefusal("internal_error");
  }
}

export function canonicalizeState(
  value: unknown,
  pins: readonly InventoryPin[],
  reason: EvolutionRefusalReason = "invalid_state",
): ArchivedOntology {
  try {
    const raw = structuredClone(value) as Record<string, unknown>;
    return {
      ...ontologyPayload(raw, pins, true),
      aliases: archiveAliases(structuredClone(raw.aliases), pins),
      linkAlignments: archiveLinkAlignments(structuredClone(raw.linkAlignments), pins),
    };
  } catch (error) {
    if (error instanceof ArchiveRefusal) throw new EvolutionRefusal(reason);
    throw new EvolutionRefusal("internal_error");
  }
}

export function canonicalizeReviewedState(raw: unknown): ReviewedState {
  const value = evoSnapshot(raw, "invalid_state");
  evoShape(value, "id ontology inventories decisionDigest", "invalid_state");
  needEvo(safeText(value.id) && digestText(value.decisionDigest), "invalid_state");
  const pins = canonicalizePins(value.inventories, "invalid_state");
  const ontology = canonicalizeState(value.ontology, pins, "invalid_state");
  return { id: value.id, ontology, inventories: pins, decisionDigest: value.decisionDigest as string };
}

export function changeSortKey(change: EvolutionChange): string {
  const t = targetOrder.indexOf(change.target);
  const k = kindOrder.indexOf(change.kind);
  let key = "";
  if (change.kind === "field_edit") key = change.target === "profile" ? "" : change.id;
  else if (change.kind === "add") {
    key = change.target === "alias" || change.target === "link_alignment" ? canonicalBytes(change.after) : change.after.id;
  } else if (change.kind === "remove") {
    key = change.target === "alias" || change.target === "link_alignment" ? canonicalBytes(change.before) : change.before.id;
  } else if (change.kind === "rename" || change.kind === "split") key = change.from;
  else key = change.to;
  return `${t}:${k}:${key}`;
}

export function sortChanges(changes: readonly EvolutionChange[]): EvolutionChange[] {
  return [...changes].sort((a, b) => byText(changeSortKey(a), changeSortKey(b)));
}
