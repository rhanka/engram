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
  for (const row of rows) {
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
  const byNode = new Map(rows.map((row) => [row.node, row]));
  const done = new Set<string>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const visit = (node: string): void => {
    if (done.has(node)) return;
    if (onStack.has(node)) {
      const from = stack.indexOf(node);
      refusals.push({ code: "refstd-lot-cycle", node, chain: [...stack.slice(from), node] });
      return;
    }
    const row = byNode.get(node);
    if (!row) {
      done.add(node);
      return;
    }
    onStack.add(node);
    stack.push(node);
    for (const prerequisite of row.prerequisites) visit(prerequisite);
    stack.pop();
    onStack.delete(node);
    done.add(node);
  };
  for (const row of rows) visit(row.node);
  refusals.sort((left, right) => {
    if (left.code !== right.code) return left.code < right.code ? -1 : 1;
    return left.node < right.node ? -1 : left.node > right.node ? 1 : 0;
  });
  return { ok: refusals.length === 0, rows, refusals };
}

export function checkLotsCsv(csv: string): LotCheck {
  return checkLotTable(parseLots(csv));
}
