// @ts-check
// Minimal RFC-4180 CSV reader/writer (quoted fields, embedded newlines). No dependency.
/**
 * The rows of a CSV text, each a list of fields (a blank line is skipped). A quote opens a field only at its start, a
 * quoted field must be closed, and only a comma or a line break may follow it (RFC 4180): text that breaks any of
 * these is refused rather than read as another field - the registries read through this parser decide names and ids,
 * and a quote lost to leniency would change them.
 * @param {string} text
 * @returns {string[][]}
 */
export function parseRows(text) {
  const rows = [];
  let row = [], field = "", q = false, start = true, closed = false, openedAt = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { q = false; closed = true; }
      else field += c;
    } else if (c === '"') {
      if (!start) throw new Error(`CSV: quote at offset ${i} inside an unquoted field (a quote opens a field only at its start)`);
      q = true; start = false; openedAt = i;
    } else if (c === ",") { row.push(field); field = ""; start = true; closed = false; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = ""; start = true; closed = false;
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else {
      if (closed) throw new Error(`CSV: character at offset ${i} after the closing quote of a field (only a comma or a line break may follow it)`);
      field += c; start = false;
    }
  }
  if (q) throw new Error(`CSV: unterminated quote opened at offset ${openedAt} (the field has no closing quote)`);
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * The records of a CSV text with a header row, each an object by column name (a missing field is "").
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function parseCsv(text) {
  const [head, ...body] = parseRows(text);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const cell = (v) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * A CSV text: the header row, then one row per record, fields quoted when needed.
 * @param {string[]} columns
 * @param {Record<string, any>[]} records
 * @returns {string}
 */
export function toCsv(columns, records) {
  return [columns.join(","), ...records.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
}
