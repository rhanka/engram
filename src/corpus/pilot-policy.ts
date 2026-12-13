import { refuse, sha } from "./pilot-plan.js";
import type { PilotGroup, PilotSourceView } from "./source-profiles.js";

const POLICY_SHA = "sha256:73fa992a55972256955b6ec16d1b166d8793026dd267e9f6a76d934b1a372d10";
interface Policy {
  policyId: string; version: number;
  textMatching: { preambleTokenPattern: string };
  rules: [
    { lines: string[] },
    { licenseLines: string[]; copyrightLinePattern: string },
    { optionalTitleLine: string; optionalCopyrightLinePattern: string; grantAlternatives: string[]; licenseTail: string;
      minNormalizedBodyUtf8Bytes: number; minDistinctSourcePlanFamilies: number },
  ];
}
export function readPilotPolicy(bytes: Buffer): Policy {
  if (sha(bytes) !== POLICY_SHA) refuse("policy", "boilerplate", "unsupported policy bytes");
  return JSON.parse(bytes.toString("utf8")) as Policy;
}
interface Line { start: number; end: number; text: string; }
function blockEnd(text: string, start: number, nested: boolean): number {
  if (!nested) { const at = text.indexOf("*/", start); return at < 0 ? -1 : at + 2; }
  const delimiters = /\/\*|\*\//g;
  delimiters.lastIndex = start;
  let depth = 1;
  for (let match = delimiters.exec(text); match; match = delimiters.exec(text)) {
    depth += match[0] === "/*" ? 1 : -1;
    if (depth === 0) return delimiters.lastIndex;
  }
  return -1;
}
function preamble(policy: Policy, source: PilotSourceView): Line[][] {
  const text = source.bytes.toString("utf8"), pattern = new RegExp(policy.textMatching.preambleTokenPattern, "y");
  const tokens: Line[][] = [];
  for (let at = text.startsWith("\uFEFF") ? 1 : 0; at < text.length;) {
    pattern.lastIndex = at;
    const first = pattern.exec(text);
    if (!first) break;
    let end = pattern.lastIndex;
    const block = first[2] !== undefined;
    if (block) {
      end = blockEnd(text, end, source.language === "rust");
      if (end < 0) break;
    }
    if (first[1] === undefined) {
      const token = text.slice(at, end);
      const lines: Line[] = [];
      let offset = at;
      for (const raw of token.match(/[^\r\n]+(?:\r\n|\r|\n)?|\r\n|\r|\n/g) ?? []) {
        let line = raw.replace(/[\r\n]+$/, "").replace(/^[ \t]+|[ \t]+$/g, "");
        if (block) line = line.replace(/^\/\*/, "").replace(/\*\/$/, "").replace(/^[ \t]*\*(?=[ \t]|$)/, "");
        else line = line.replace(/^\/\//, "");
        lines.push({ start: offset, end: offset + raw.length, text: line.replace(/[ \t]+/g, " ").trim() });
        offset += raw.length;
      }
      tokens.push(lines);
    }
    at = end;
  }
  return tokens;
}
function exclusions(policy: Policy, lines: Line[]): { drop: Set<number>; mit: { body: string; from: number; through: number }[] } {
  const [generated, spdx, license] = policy.rules, drop = new Set<number>();
  const mit: { body: string; from: number; through: number }[] = [];
  const copyright = new RegExp(spdx.copyrightLinePattern), mitCopyright = new RegExp(license.optionalCopyrightLinePattern);
  const grants = new Set(license.grantAlternatives.map((grant) => `${grant} ${license.licenseTail}`));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.text;
    if (generated.lines.includes(line)) drop.add(i);
    if (spdx.licenseLines.includes(line)) {
      let first = i, last = i;
      const matches = (s: string) => spdx.licenseLines.includes(s) || copyright.test(s);
      while (first > 0 && matches(lines[first - 1]!.text)) first--;
      while (last + 1 < lines.length && matches(lines[last + 1]!.text)) last++;
      for (let j = first; j <= last; j++) drop.add(j);
    }
    if (!license.grantAlternatives.some((grant) => line.startsWith(grant) || grant.startsWith(line) && line.startsWith("Permission"))) continue;
    let body = line;
    for (let last = i; last < lines.length && Buffer.byteLength(body) <= license.licenseTail.length + 220; last++) {
      if (last > i && lines[last]!.text) body += ` ${lines[last]!.text}`;
      if (!grants.has(body) || Buffer.byteLength(body) < license.minNormalizedBodyUtf8Bytes) continue;
      let from = i;
      if (from > 0 && mitCopyright.test(lines[from - 1]!.text)) from--;
      if (from > 0 && lines[from - 1]!.text === license.optionalTitleLine) from--;
      mit.push({ body, from, through: last });
      break;
    }
  }
  return { drop, mit };
}
export function verifyRetainedSpans(policy: Policy, groups: PilotGroup[]): void {
  const sources = groups.flatMap(({ group, sources }) => sources.map((source) => ({ group, source,
    tokens: preamble(policy, source).map((lines) => ({ lines, ...exclusions(policy, lines) })) })));
  const families = new Map<string, Set<string>>();
  for (const { group, tokens } of sources) for (const { mit } of tokens) for (const { body } of mit) {
    const set = families.get(body) ?? new Set<string>();
    set.add(group.family_id);
    families.set(body, set);
  }
  const retained = new Map<string, { split: string; ref: string }>();
  for (const { group, source, tokens } of sources) {
    const text = source.bytes.toString("utf8");
    const spans: Line[] = [];
    for (const { lines, drop, mit } of tokens) {
      for (const { body, from, through } of mit) if (families.get(body)!.size >= policy.rules[2].minDistinctSourcePlanFamilies)
        for (let i = from; i <= through; i++) drop.add(i);
      if (drop.size) spans.push(...lines.filter((line, i) => drop.has(i) || line.text === ""));
    }
    let start = 0;
    for (const span of [...spans, { start: text.length, end: text.length, text: "" }]) {
      const content = text.slice(start, span.start);
      start = span.end;
      if (!/[^ \t\r\n\uFEFF]/.test(content)) continue;
      const key = sha(content), prior = retained.get(key);
      if (prior && prior.split !== group.split) refuse("cluster", source.source_ref, `retained span crosses the split of ${prior.ref}`);
      retained.set(key, { split: group.split, ref: source.source_ref });
    }
  }
}
