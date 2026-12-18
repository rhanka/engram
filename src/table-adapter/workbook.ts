import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { NODE_SHEET_CRYPTO_PORT } from "../sheet-ontology/node-crypto.js";
import { readKey, type Claim } from "./read.js";
import type { TabSummary, TableDiagnostic, TableMapping, TableRule, WorkbookSnapshot } from "./types.js";

// JSON.stringify is canonical for this fixed tuple of strings.
export function identity(namespace: string, domain: string, kind: TableRule["kind"], key: string) {
  const tuple = JSON.stringify([namespace, domain, kind, key]);
  return kind + ":" + NODE_SHEET_CRYPTO_PORT.sha256Hex(tuple);
}

function requiredColumns(rule: TableRule) {
  const fields = Object.values(rule.attributes ?? {});
  const columns = [rule.key, ...fields.map(a => a.column)];
  const labels = [rule.domain, rule.type];
  if (rule.score !== undefined) columns.push(rule.score);
  if (rule.kind === "relation") {
    for (const end of [rule.source, rule.target]) {
      columns.push(end.column);
      labels.push(end.role, end.type, end.domain);
    }
  }
  if ([...labels, ...columns].some(s => !s.trim())) throw new LinkedRefusal("invalid_input");
  return columns;
}

export function register(mapping: TableMapping, snapshot: WorkbookSnapshot) {
  if (mapping.version !== 1) throw new LinkedRefusal("unsupported_version");
  if (![mapping.namespace, mapping.profile, snapshot.revision].every(s => s.trim()) ||
      !/^[a-f0-9]{64}$/.test(snapshot.digest)) throw new LinkedRefusal("invalid_input");
  const tabs = new Map(snapshot.tabs.map(t => [t.name, t]));
  if (tabs.size !== snapshot.tabs.length) throw new LinkedRefusal("invalid_input");

  const rules = new Map(Object.entries(mapping.tabs));
  const inventory = new Map<string, TabSummary>();
  const claims: Claim[] = [];
  const counts = new Map<string, number>();
  // Reserve each row's place before joining so findings retain workbook order.
  const findings: TableDiagnostic[][] = [];
  const names = new Set([...tabs.keys(), ...rules.keys()]);
  for (const tab of [...names].sort()) {
    const sheet = tabs.get(tab);
    const rule = rules.get(tab);
    const summary: TabSummary = { state: "unresolved", rows: sheet?.rows.length ?? 0, accepted: 0 };
    inventory.set(tab, summary);
    if (!sheet) {
      summary.state = "missing";
      findings.push([{ code: "missing-tab", tab }]);
      continue;
    }
    if (!rule || rule === "excluded") {
      if (rule === "excluded") summary.state = "excluded";
      findings.push([{ code: "skipped-tab", tab, reason: rule ?? "unmapped" }]);
      continue;
    }
    const columns = new Map(sheet.headers.map((header, i) => [header, i]));
    // The map stores the last occurrence. Only a unique header also has that first index.
    const column = requiredColumns(rule).find(h => sheet.headers.indexOf(h) !== columns.get(h));
    if (column !== undefined) {
      findings.push([{ code: "changed-header", tab, column }]);
      continue;
    }
    summary.state = "mapped";
    let last = 0;
    for (const data of [...sheet.rows].sort((a, b) => a.row - b.row)) {
      if (!Number.isInteger(data.row) || data.row <= last || data.row > 1048576) throw new LinkedRefusal("invalid_input");
      last = data.row;
      const issues: TableDiagnostic[] = [];
      findings.push(issues);
      const input = { tab, data, rule, columns, issues };
      const key = readKey(input, rule.key);
      if (!key) continue;
      const id = identity(mapping.namespace, rule.domain, rule.kind, key.value);
      claims.push({ ...input, id, key });
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return { claims, counts, findings, inventory };
}
