/**
 * The lot edge table (r4 §6, erratum r4.1 §4): NC is a direct prerequisite of
 * every code lot except NC itself, NC has no prerequisite, and the graph is
 * acyclic. The table itself is transcribed in `tests/fixtures/refstd/lots.csv`;
 * this module only reads it and checks those three rules.
 *
 * Closed results: a malformed line is skipped, an unknown prerequisite is a
 * leaf, and refusals come back sorted — never thrown.
 */
export const NC_NODE = "NC";

export type LotKind = "code" | "external";

export type LotRow = {
  node: string;
  kind: LotKind;
  /** The † of r4 §6: the lot adds files only and edits no existing file or format. */
  filesOnly: boolean;
  prerequisites: string[];
};

export type LotRefusalCode =
  | "refstd-lot-nc-prerequisite"
  | "refstd-lot-prerequisite-missing"
  | "refstd-lot-duplicate"
  | "refstd-lot-cycle";

export type LotRefusal = { code: LotRefusalCode; node: string; chain: string[] };

export type LotCheck = { ok: boolean; rows: LotRow[]; refusals: LotRefusal[] };

const HEADER_NODE = "node";

/**
 * Read the CSV: `node,kind,files_only,prerequisites`, prerequisites separated
 * by `;`. An unknown kind reads as `code`, so the stricter rule applies.
 */
export function parseLots(csv: string): LotRow[] {
  const rows: LotRow[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const text = line.trim();
    if (text === "" || text.startsWith("#")) continue;
    const fields = text.split(",").map((field) => field.trim());
    const node = fields[0] ?? "";
    if (node === "" || node.toLowerCase() === HEADER_NODE) continue;
    rows.push({
      node,
      kind: fields[1] === "external" ? "external" : "code",
      filesOnly: fields[2] === "yes",
      prerequisites: (fields[3] ?? "")
        .split(";")
        .map((name) => name.trim())
        .filter((name) => name !== ""),
    });
  }
  return rows;
}

export function checkLotTable(rows: LotRow[]): LotCheck {
  const refusals: LotRefusal[] = [];
  const edgesByNode = new Map<string, Set<string>>();
  const duplicated = new Set<string>();
  for (const row of rows) {
    const existing = edgesByNode.get(row.node);
    if (existing) {
      for (const dep of row.prerequisites) existing.add(dep);
      if (!duplicated.has(row.node)) {
        duplicated.add(row.node);
        refusals.push({ code: "refstd-lot-duplicate", node: row.node, chain: [row.node] });
      }
    } else {
      edgesByNode.set(row.node, new Set(row.prerequisites));
    }
    if (row.node === NC_NODE) {
      if (row.prerequisites.length > 0) {
        refusals.push({ code: "refstd-lot-nc-prerequisite", node: row.node, chain: [row.node] });
      }
      continue;
    }
    if (row.kind !== "code") continue;
    if (!row.prerequisites.includes(NC_NODE)) {
      refusals.push({ code: "refstd-lot-prerequisite-missing", node: row.node, chain: [row.node] });
    }
  }
  const done = new Set<string>();
  const onStack = new Set<string>();
  const path: string[] = [];
  const frames: Array<{ node: string; edges: string[]; next: number }> = [];
  for (const row of rows) {
    if (done.has(row.node)) continue;
    const startEdges = edgesByNode.get(row.node);
    if (!startEdges) continue;
    onStack.add(row.node);
    path.push(row.node);
    frames.push({ node: row.node, edges: [...startEdges], next: 0 });
    while (frames.length > 0) {
      const top = frames[frames.length - 1]!;
      if (top.next >= top.edges.length) {
        frames.pop();
        path.pop();
        onStack.delete(top.node);
        done.add(top.node);
        continue;
      }
      const dep = top.edges[top.next]!;
      top.next += 1;
      if (done.has(dep)) continue;
      if (onStack.has(dep)) {
        const from = path.indexOf(dep);
        refusals.push({ code: "refstd-lot-cycle", node: dep, chain: [...path.slice(from), dep] });
        continue;
      }
      const depEdges = edgesByNode.get(dep);
      if (!depEdges) {
        done.add(dep);
        continue;
      }
      onStack.add(dep);
      path.push(dep);
      frames.push({ node: dep, edges: [...depEdges], next: 0 });
    }
  }
  refusals.sort((left, right) => {
    if (left.code !== right.code) return left.code < right.code ? -1 : 1;
    if (left.node !== right.node) return left.node < right.node ? -1 : 1;
    const leftChain = left.chain.join(",");
    const rightChain = right.chain.join(",");
    return leftChain < rightChain ? -1 : leftChain > rightChain ? 1 : 0;
  });
  return { ok: refusals.length === 0, rows, refusals };
}

export function checkLotsCsv(csv: string): LotCheck {
  return checkLotTable(parseLots(csv));
}
