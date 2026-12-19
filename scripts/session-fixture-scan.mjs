#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_FIXTURE_MAX_BYTES = 1_048_576;
export const ZERO_UUID_PLACEHOLDER = "00000000-0000-4000-8000-000000000000";
export const EMAIL_PLACEHOLDER = "redacted@example.invalid";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_ORG_KEY_RE = /^(?:accountUuid|organizationUuid|preCompactOrganizations)$/i;
const HOME_PATH_PATTERNS = [
  /(?:^|[^A-Za-z0-9_-])\/(?:home|Users|root)\/[A-Za-z0-9._-]+/,
  /[A-Za-z]:\\Users\\[A-Za-z0-9._-]+/i,
];
const TOKEN_PATTERNS = [
  /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /:\/\/[^/\s:@]+:[^/\s@]+@/,
];

function scanString(text, line, key, findings) {
  for (const match of text.matchAll(EMAIL_RE)) {
    if (match[0] !== EMAIL_PLACEHOLDER) {
      findings.push({ kind: "email_address", line, detail: `unredacted email at ${key || "<root>"}` });
    }
  }
  if (ACCOUNT_ORG_KEY_RE.test(key) && UUID_RE.test(text) && text !== ZERO_UUID_PLACEHOLDER) {
    findings.push({ kind: "account_or_org_uuid", line, detail: `unredacted ${key}` });
  }
  if (key === "account" && /^[0-9a-f]{64}$/i.test(text) && !/^0{64}$/.test(text)) {
    findings.push({ kind: "account_or_org_uuid", line, detail: "unredacted account hash" });
  }
  for (const pattern of HOME_PATH_PATTERNS) {
    if (pattern.test(text)) {
      findings.push({ kind: "home_path", line, detail: `home path at ${key || "<root>"}` });
      break;
    }
  }
  for (const pattern of TOKEN_PATTERNS) {
    if (pattern.test(text)) {
      findings.push({ kind: "token_shaped_string", line, detail: `token-shaped string at ${key || "<root>"}` });
      break;
    }
  }
}

function walkValue(value, line, key, findings) {
  if (typeof value === "string") {
    scanString(value, line, key, findings);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walkValue(item, line, key, findings);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [childKey, childValue] of Object.entries(value)) {
      walkValue(childValue, line, childKey, findings);
    }
  }
}

export function scanFixtureBytes(bytes, options = {}) {
  const maxBytes = options.maxBytes ?? DEFAULT_FIXTURE_MAX_BYTES;
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const findings = [];
  if (buf.byteLength === 0) {
    findings.push({ kind: "empty_fixture", line: 0, detail: "fixture is empty" });
  }
  if (buf.byteLength > maxBytes) {
    findings.push({
      kind: "size_bound_exceeded",
      line: 0,
      detail: `${buf.byteLength} bytes exceeds limit of ${maxBytes} bytes`,
    });
  }
  const rawLines = buf.toString("utf8").split("\n");
  let nonEmptyLines = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const lineText = rawLines[i];
    if (lineText.length === 0) continue;
    nonEmptyLines += 1;
    const lineNumber = i + 1;
    let parsed;
    try {
      parsed = JSON.parse(lineText);
    } catch {
      findings.push({ kind: "invalid_json", line: lineNumber, detail: "line is not valid JSON" });
      continue;
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      findings.push({ kind: "invalid_json_object", line: lineNumber, detail: "JSONL line must be an object" });
      continue;
    }
    walkValue(parsed, lineNumber, "", findings);
  }
  return {
    ok: findings.length === 0,
    bytes: buf.byteLength,
    maxBytes,
    lines: nonEmptyLines,
    findings,
  };
}

export function scanFixtureFile(filePath, options = {}) {
  return scanFixtureBytes(readFileSync(filePath), options);
}

function parseCliArgs(argv) {
  let filePath;
  let maxBytes = DEFAULT_FIXTURE_MAX_BYTES;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--max-bytes") {
      const next = Number(argv[i + 1]);
      if (!Number.isSafeInteger(next) || next < 1) throw new Error("Invalid --max-bytes value");
      maxBytes = next;
      i += 1;
    } else if (!filePath) {
      filePath = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  if (!filePath) throw new Error("Usage: node scripts/session-fixture-scan.mjs <fixture.jsonl> [--max-bytes N]");
  return { filePath: resolve(filePath), maxBytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { filePath, maxBytes } = parseCliArgs(process.argv.slice(2));
    const result = scanFixtureFile(filePath, { maxBytes });
    if (result.ok) {
      console.log(`OK: ${filePath} (${result.bytes} bytes <= ${result.maxBytes}, ${result.lines} lines, 0 findings)`);
    } else {
      console.error(`FAIL: ${filePath} (${result.findings.length} findings)`);
      for (const f of result.findings) {
        console.error(`  line ${f.line}: [${f.kind}] ${f.detail}`);
      }
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
