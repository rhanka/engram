import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";

/** Row shapes mirror profiles/manufactured/0.1.0/profile.yaml (decimal as canonical string). */
export interface BomLineRow {
  readonly id: string;
  readonly parentItemId: string;
  readonly componentItemId: string;
  readonly findNumber: string;
  readonly quantity: string;
  readonly unit: string;
  readonly procuredQuantity: string | null;
  readonly selection: string;
  readonly alternativeGroup: string | null;
  readonly isDefaultChoice: boolean;
  readonly lineScope: string;
  readonly effectiveFrom: string | null;
  readonly effectiveTo: string | null;
}
export interface OccurrenceRow {
  readonly id: string;
  readonly bomLineId: string;
  readonly index: number;
  readonly label: string;
  readonly placement: unknown;
}

/** Parent → component adjacency of the BomLine graph (parentItemId → componentItemIds). */
export function childrenOf(lines: readonly BomLineRow[]): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const l of lines) {
    const list = children.get(l.parentItemId) ?? [];
    list.push(l.componentItemId);
    children.set(l.parentItemId, list);
  }
  return children;
}

/** Cycle-safe graph reachability from `from` to `to` over the BomLine adjacency. */
export function reachable(from: string, to: string, children: Map<string, string[]>): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    stack.push(...(children.get(node) ?? []));
  }
  return false;
}

/** §3.5 item 4: the BomLine parent→component graph must be a DAG (mfg-bom-cycle). */
export function checkBomAcyclicity(lines: readonly BomLineRow[]): MfgDiagnostic[] {
  const children = childrenOf(lines);
  const out: MfgDiagnostic[] = [];
  lines.forEach((l, i) => {
    if (l.parentItemId === l.componentItemId
      || reachable(l.componentItemId, l.parentItemId, children)) {
      out.push(issue("error", "mfg-bom-cycle", "nodes", `BomLine[${i}]`));
    }
  });
  return sortDiagnostics(out);
}
