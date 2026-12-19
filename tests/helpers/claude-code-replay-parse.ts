import { createHash } from "node:crypto";
import type { D6FileOrPathRef, Sha256Digest } from "../../src/session-front-contracts.js";
import type {
  ParsedClaudeLine,
  RawClaudeBlock,
  RawClaudeEntry,
} from "./claude-code-replay-types.js";

export interface ParsedClaudeRecording {
  readonly fixtureSha256: Sha256Digest;
  readonly fixtureBytes: number;
  readonly fixtureLines: number;
  readonly sessionId: string;
  readonly claudeCodeVersion: string;
  readonly cwd: string;
  readonly parsedLines: readonly ParsedClaudeLine[];
}

export function sha256Hex(value: Uint8Array | string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function sha256Digest(value: Uint8Array | string): Sha256Digest {
  return `sha256:${sha256Hex(value)}` as Sha256Digest;
}

export function normalizeModelRef(model: string | undefined): string | undefined {
  if (!model || model.trim().length === 0) return undefined;
  const trimmed = model.trim();
  if (trimmed.includes(":")) return trimmed;
  return trimmed.startsWith("claude-") ? `anthropic:${trimmed}` : `host:${trimmed}`;
}

export function parseExitCode(text: string, isError: boolean): number {
  const match = /^Exit code (\d+)/m.exec(text);
  if (match) return Number.parseInt(match[1]!, 10);
  return isError ? 1 : 0;
}

export function extractTouchedFiles(outputText: string): readonly D6FileOrPathRef[] {
  const files: D6FileOrPathRef[] = [];
  const seen = new Set<string>();
  const shaLine = /^([0-9a-f]{64})\s+([^\s]+)$/gm;
  for (const match of outputText.matchAll(shaLine)) {
    const hash = match[1]!;
    const pathRef = match[2]!;
    if (pathRef.startsWith("/") || pathRef.startsWith("~") || pathRef.includes("..") || seen.has(pathRef)) {
      continue;
    }
    seen.add(pathRef);
    files.push({
      pathRef,
      contentFingerprint: `sha256:${hash}` as Sha256Digest,
      contentDisclosureAuthorized: false,
    });
  }
  return files;
}

export function toolResultText(content: RawClaudeBlock["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((item) => item.text ?? "").join("\n");
  }
  return "";
}

export function summarizeText(text: string, maxLen = 64): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length <= maxLen ? single : `${single.slice(0, maxLen - 1)}…`;
}

export function parseClaudeCodeRecording(rawBytes: Uint8Array | string): ParsedClaudeRecording {
  const buf = typeof rawBytes === "string" ? Buffer.from(rawBytes, "utf8") : Buffer.from(rawBytes);
  const fixtureSha256 = sha256Digest(buf);
  const rawLines = buf.toString("utf8").split("\n").filter((line) => line.length > 0);

  let sessionId = "";
  let claudeCodeVersion = "";
  let cwd = "/fixture/repo";
  const parsedLines: ParsedClaudeLine[] = [];

  for (let index = 0; index < rawLines.length; index += 1) {
    const entry = JSON.parse(rawLines[index]!) as RawClaudeEntry;
    parsedLines.push({ lineNumber: index + 1, entry });
    if (!sessionId && typeof entry.sessionId === "string" && entry.sessionId.length > 0) {
      sessionId = entry.sessionId;
    }
    if (!claudeCodeVersion && typeof entry.version === "string" && entry.version.length > 0) {
      claudeCodeVersion = entry.version;
    }
    if (typeof entry.cwd === "string" && entry.cwd.length > 0) {
      cwd = entry.cwd;
    }
  }

  if (!sessionId) throw new Error("Claude Code recording is missing sessionId");
  if (!claudeCodeVersion) throw new Error("Claude Code recording is missing version");

  return {
    fixtureSha256,
    fixtureBytes: buf.byteLength,
    fixtureLines: rawLines.length,
    sessionId,
    claudeCodeVersion,
    cwd,
    parsedLines,
  };
}
