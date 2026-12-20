import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import { childrenOf, reachable, type BomLineRow } from "./structure-rules.js";

export interface ConfigurationRow {
  readonly id: string;
  readonly rootItemId: string;
  readonly label?: string;
  readonly description?: string | null;
}
export interface SelectRow {
  readonly src: string;
  readonly dst: string;
}

const groupKey = (l: BomLineRow) => JSON.stringify([l.parentItemId, l.alternativeGroup]);

/**
 * §3.3 BomLine: `alternativeGroup` required iff `selection = "one-of"`, and at most
 * one `isDefaultChoice = true` per (parentItemId, alternativeGroup) (mfg-config-conflict).
 * The iff is enforced here so a stray group on a required/optional line, or a one-of
 * line with no group, cannot slip past default-choice conflict detection.
 */
export function checkDefaultChoices(lines: readonly BomLineRow[]): MfgDiagnostic[] {
  const seen = new Set<string>();
  const out: MfgDiagnostic[] = [];
  lines.forEach((l, i) => {
    if ((l.alternativeGroup !== null) !== (l.selection === "one-of")) {
      out.push(issue("error", "mfg-config-conflict", "nodes", `BomLine[${i}]`));
      return;
    }
    if (!l.isDefaultChoice || l.alternativeGroup === null) return;
    const key = groupKey(l);
    if (seen.has(key)) {
      out.push(issue("error", "mfg-config-conflict", "nodes", `BomLine[${i}]`));
    } else seen.add(key);
  });
  return sortDiagnostics(out);
}

/**
 * §3.4 relation 41 (selects): a selected line must be reachable from
 * `Configuration.rootItemId` through the BomLine parent→component graph (direct
 * children and nested sub-assemblies alike), and at most one line may be selected
 * per (parentItemId, alternativeGroup) (mfg-config-conflict). Unknown line ids and
 * unreachable lines are refused with the same code (§8.3 assigns no separate code).
 * Selections of other configurations are ignored.
 */
export function checkConfigurationSelection(
  config: ConfigurationRow,
  selects: readonly SelectRow[],
  lines: readonly BomLineRow[],
): MfgDiagnostic[] {
  const byId = new Map(lines.map(l => [l.id, l]));
  const children = childrenOf(lines);
  const out: MfgDiagnostic[] = [];
  const chosen = new Set<string>();
  const seenEdges = new Set<string>();
  selects.forEach((s, i) => {
    if (s.src !== config.id) return;
    const line = byId.get(s.dst);
    const subjectRef = `selects[${i}]`;
    const edgeKey = JSON.stringify([s.src, s.dst]);
    if (seenEdges.has(edgeKey)) {
      // §3.4 relation 41 declares key: [src, dst]: a duplicate edge is refused.
      out.push(issue("error", "mfg-identity-duplicate", "edges", subjectRef));
      return;
    }
    seenEdges.add(edgeKey);
    if (line === undefined) {
      out.push(issue("error", "mfg-config-conflict", "edges", subjectRef));
      return;
    }
    if (line.parentItemId !== config.rootItemId
      && !reachable(config.rootItemId, line.parentItemId, children)) {
      out.push(issue("error", "mfg-config-conflict", "edges", subjectRef));
      return;
    }
    if (line.alternativeGroup !== null) {
      const key = groupKey(line);
      if (chosen.has(key)) {
        out.push(issue("error", "mfg-config-conflict", "edges", subjectRef));
        return;
      }
      chosen.add(key);
    }
  });
  return sortDiagnostics(out);
}
