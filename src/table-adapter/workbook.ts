import { NODE_SHEET_CRYPTO_PORT } from "../sheet-ontology/node-crypto.js";
import { compileMapping, isRecord, nonblank, requireInput } from "./mapping.js";
import { readKey, type Claim } from "./read.js";
import type { TabSummary, TableDiagnostic, TableMapping, TableRule, TableTab, WorkbookSnapshot } from "./types.js";

// JSON.stringify is canonical for this fixed tuple of strings.
export function identity(namespace: string, domain: string, kind: TableRule["kind"], key: string) {
  const tuple = JSON.stringify([namespace, domain, kind, key]);
  return kind + ":" + NODE_SHEET_CRYPTO_PORT.sha256Hex(tuple);
}

function orderedRows(sheet: TableTab) {
  const rows = [...sheet.rows];
  for (const data of rows) {
    requireInput(isRecord(data) && Array.isArray(data.values));
    requireInput(Number.isInteger(data.row) && data.row > 0 && data.row <= 1048576);
  }
  return rows.sort((a, b) => a.row - b.row);
}

export function register(mapping: TableMapping, snapshot: WorkbookSnapshot) {
  const rules = compileMapping(mapping);
  requireInput(isRecord(snapshot) && nonblank(snapshot.revision) && Array.isArray(snapshot.tabs));
  requireInput(typeof snapshot.digest === "string" && /^[a-f0-9]{64}$/.test(snapshot.digest));
  const tabs = new Map<string, TableTab>();
  for (const sheet of snapshot.tabs) {
    requireInput(isRecord(sheet) && nonblank(sheet.name) && !tabs.has(sheet.name));
    requireInput(Array.isArray(sheet.headers) && Array.isArray(sheet.rows));
    for (const header of sheet.headers) requireInput(typeof header === "string");
    tabs.set(sheet.name, sheet);
  }

  const inventory = new Map<string, TabSummary>();
  const claims: Claim[] = [];
  const counts = new Map<string, number>();
  // Reserve each row's place before joining so findings retain workbook order.
  const findings: TableDiagnostic[][] = [];
  const names = new Set([...tabs.keys(), ...rules.keys()]);
  for (const tab of [...names].sort()) {
    const sheet = tabs.get(tab);
    const compiled = rules.get(tab);
    const summary: TabSummary = { state: "unresolved", rows: sheet?.rows.length ?? 0, accepted: 0 };
    inventory.set(tab, summary);
    if (!sheet) {
      summary.state = "missing";
      findings.push([{ code: "missing-tab", tab }]);
      continue;
    }
    if (!compiled || compiled === "excluded") {
      if (compiled === "excluded") summary.state = "excluded";
      findings.push([{ code: "skipped-tab", tab, reason: compiled ?? "unmapped" }]);
      continue;
    }
    const { rule, fields, required } = compiled;
    const columns = new Map(sheet.headers.map((header, i) => [header, i]));
    // The map stores the last occurrence. Only a unique header also has that first index.
    const column = required.find(h => sheet.headers.indexOf(h) !== columns.get(h));
    if (column !== undefined) {
      findings.push([{ code: "changed-header", tab, column }]);
      continue;
    }
    summary.state = "mapped";
    let last = 0;
    for (const data of orderedRows(sheet)) {
      requireInput(data.row !== last);
      last = data.row;
      const issues: TableDiagnostic[] = [];
      findings.push(issues);
      const input = { tab, data, rule, fields, columns, issues };
      const key = readKey(input, rule.key);
      if (!key) continue;
      const id = identity(mapping.namespace, rule.domain, rule.kind, key.value);
      claims.push({ ...input, id, key });
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return { claims, counts, findings, inventory };
}
