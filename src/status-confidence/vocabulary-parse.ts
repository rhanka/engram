// Lot SC1: the JSON-text vocabulary boundary, and the §0 duplicate-key scanner every JSON-text boundary runs
// before its own parse (CSV boundaries never run it: their duplicate rule is SC8's).
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { loadVocabulary, type VocabularyDoc } from "./vocabulary.js";

const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);
const DELIMITERS = new Set([" ", "\t", "\n", "\r", ",", ":", "{", "}", "[", "]"]);
const ESCAPES = new Map([
  ["\"", "\""], ["\\", "\\"], ["/", "/"], ["b", "\b"], ["f", "\f"], ["n", "\n"], ["r", "\r"], ["t", "\t"],
]);

interface ScannedString {
  readonly value: string;
  readonly end: number;
}

interface Frame {
  readonly object: boolean;
  readonly names: Set<string>;
  expectName: boolean;
}

/** The name a string token spells, escapes decoded: `"a"` and `"\u0061"` are the same member name. */
function readString(text: string, start: number): ScannedString | null {
  let value = "";
  for (let index = start + 1; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\"") return { value, end: index + 1 };
    if (char !== "\\") {
      value += char;
      continue;
    }
    const escape = text[index + 1];
    if (escape === undefined) return null;
    if (escape === "u") {
      const hex = text.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
      value += String.fromCharCode(Number.parseInt(hex, 16));
      index += 5;
      continue;
    }
    const decoded = ESCAPES.get(escape);
    if (decoded === undefined) return null;
    value += decoded;
    index += 1;
  }
  return null;
}

/**
 * §0: a string/escape-aware token scan. A member name repeated in one object is refused with SC1's duplicate code —
 * each boundary maps it to its own `*_DUPLICATE_KEY`; text the scan cannot read is malformed, never a throw.
 */
export function scanJsonDuplicateKeys(text: string): Result<void> {
  if (typeof text !== "string") return refusal("SC_VOCAB_MALFORMED", "json", "the text must be a string");
  const frames: Frame[] = [];
  let index = 0;
  const malformed = (): Result<void> => refusal("SC_VOCAB_MALFORMED", "json", "not well-formed JSON text");
  while (index < text.length) {
    const char = text[index]!;
    if (WHITESPACE.has(char)) {
      index += 1;
      continue;
    }
    const frame = frames[frames.length - 1];
    if (char === "{" || char === "[") {
      frames.push({ object: char === "{", names: new Set(), expectName: char === "{" });
      index += 1;
      continue;
    }
    if (char === "}" || char === "]") {
      if (frame === undefined || frame.object !== (char === "}")) return malformed();
      frames.pop();
      index += 1;
      continue;
    }
    if (char === ",") {
      if (frame === undefined) return malformed();
      if (frame.object) frame.expectName = true;
      index += 1;
      continue;
    }
    if (char === ":") {
      if (frame === undefined || !frame.object) return malformed();
      frame.expectName = false;
      index += 1;
      continue;
    }
    if (char === "\"") {
      const read = readString(text, index);
      if (read === null) return malformed();
      if (frame !== undefined && frame.object && frame.expectName) {
        if (frame.names.has(read.value)) return refusal("SC_VOCAB_DUPLICATE_KEY", "json", "one object repeats a member name");
        frame.names.add(read.value);
        frame.expectName = false;
      }
      index = read.end;
      continue;
    }
    let end = index;
    while (end < text.length && !DELIMITERS.has(text[end]!)) end += 1;
    if (end === index) return malformed();
    index = end;
  }
  return ok<void>(undefined);
}

/** §SC1: the JSON-text boundary — the duplicate scan first, then the parse, then the one object loader. */
export function loadVocabularyText(text: string): Result<VocabularyDoc> {
  const scanned = scanJsonDuplicateKeys(text);
  if (!scanned.ok) return refuse<VocabularyDoc>(...scanned.diagnostics);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refusal("SC_VOCAB_MALFORMED", "vocabulary", "not readable JSON text");
  }
  return loadVocabulary(parsed);
}
