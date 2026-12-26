import { isUtf8 } from "node:buffer";
import { closeSync, openSync, readSync } from "node:fs";
import { isAlias, isMap, isScalar, isSeq, parseAllDocuments, visit } from "yaml";
import type { z } from "zod/v4";

import { digestOfPreimage, isRecord } from "../authoring/index.js";
import { proposalEnvelope, proposalOperations, type FragranceProposal, type FragranceProposalChange } from "./proposal-schema.js";

const MAX_BYTES = 256 * 1024;
const MAX_DEPTH = 32;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

export type FragranceProposalParse =
  | { readonly ok: true; readonly proposal: FragranceProposal; readonly proposalDigest: string }
  | { readonly ok: false; readonly reasons: readonly string[] };

function refuse(...reasons: string[]): FragranceProposalParse {
  return { ok: false, reasons };
}

function issuesAt(issues: readonly z.core.$ZodIssue[], path: readonly PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const fullPath = [...path, ...issue.path];
    if (issue.code === "invalid_union" && issue.errors.length) {
      const branches = issue.errors.map((branch) => issuesAt(branch, fullPath));
      const fewest = Math.min(...branches.map((branch) => branch.length));
      return [...new Set(branches.filter((branch) => branch.length === fewest).flat())];
    }
    const location = fullPath.reduce<string>((result, part) =>
      typeof part === "number" ? `${result}[${part}]` : `${result}.${String(part)}`, "$");
    return [`${location}: ${issue.message}`];
  });
}

function parseYaml(raw: string | Uint8Array): unknown {
  if ((typeof raw === "string" ? Buffer.byteLength(raw) : raw.byteLength) > MAX_BYTES) {
    throw new Error("proposal exceeds 256 KiB");
  }
  if (typeof raw !== "string" && !isUtf8(raw)) throw new Error("invalid UTF-8");
  const source = typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8");
  if (LONE_SURROGATE.test(source)) throw new Error("invalid Unicode");

  const docs = parseAllDocuments(source, { version: "1.2", schema: "core", merge: false, uniqueKeys: true });
  if (docs.length !== 1) throw new Error("expected exactly one YAML document");
  const doc = docs[0]!;
  const issue = doc.errors[0] ?? doc.warnings[0];
  if (issue) throw new Error(`YAML ${issue.code} at offset ${issue.pos[0]}`);
  if (doc.directives.yaml.version !== "1.2") throw new Error("expected YAML 1.2");
  visit(doc, {
    Node(_key, node, path) {
      // Pair nodes are YAML's representation of a mapping entry.
      const depth = path.filter((parent) => isMap(parent) || isSeq(parent)).length;
      if (depth >= MAX_DEPTH) throw new Error("YAML nesting exceeds depth 32");
      if (isAlias(node) || ("anchor" in node && node.anchor)) throw new Error("YAML anchors and aliases are forbidden");
      if ("tag" in node && node.tag) throw new Error("explicit YAML tags are forbidden");
      if (isMap(node)) {
        for (const { key } of node.items) {
          if (!isScalar(key) || typeof key.value !== "string") throw new Error("YAML mapping keys must be strings");
          if (key.value === "<<" && key.type === "PLAIN") throw new Error("YAML merge keys are forbidden");
        }
      }
      if (isScalar(node)) {
        const { value } = node;
        if (typeof value === "string" && LONE_SURROGATE.test(value)) throw new Error("invalid Unicode scalar");
        if (typeof value === "number" && (!Number.isFinite(value) ||
          (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
          throw new Error("unsafe YAML number");
        }
      }
    },
  });
  return doc.toJS({ maxAliasCount: 0 });
}

export function parseFragranceProposal(raw: string | Uint8Array): FragranceProposalParse {
  try {
    const value = parseYaml(raw);
    const envelope = proposalEnvelope.safeParse(value);
    if (!envelope.success) return refuse(...issuesAt(envelope.error.issues));
    const reasons: string[] = [];
    // Keep the validated YAML values verbatim for open, profile-typed property values.
    const changes: FragranceProposalChange[] = [];
    for (const [index, change] of envelope.data.changes.entries()) {
      if (!isRecord(change) || typeof change.op !== "string" || !Object.hasOwn(proposalOperations, change.op)) {
        reasons.push(`$.changes[${index}].op: expected a known proposal operation`);
        continue;
      }
      const schema = proposalOperations[change.op as keyof typeof proposalOperations];
      const parsed = schema.safeParse(change);
      if (parsed.success) changes.push(change as FragranceProposalChange);
      else reasons.push(...issuesAt(parsed.error.issues, ["changes", index]));
    }
    if (reasons.length) return refuse(...reasons);
    return { ok: true, proposal: { ...envelope.data, changes }, proposalDigest: digestOfPreimage(value) };
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
}

export function loadFragranceProposal(path: string): FragranceProposalParse {
  // Bound the read as well as the parser's input, even if the file grows.
  try {
    const fd = openSync(path, "r");
    try {
      const bytes = Buffer.alloc(MAX_BYTES + 1);
      let size = 0;
      while (size < bytes.length) {
        const count = readSync(fd, bytes, size, bytes.length - size, null);
        if (count === 0) break;
        size += count;
      }
      return parseFragranceProposal(bytes.subarray(0, size));
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    return refuse(`cannot read proposal: ${(error as NodeJS.ErrnoException).code ?? "read error"}`);
  }
}
