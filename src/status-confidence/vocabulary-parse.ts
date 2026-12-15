// Lot SC1: the JSON-text vocabulary boundary, and the §0 duplicate-key scanner every JSON-text boundary runs
// before its own parse (CSV boundaries never run it: their duplicate rule is SC8's).
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { loadVocabulary, type VocabularyDoc } from "./vocabulary.js";

const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);
const DELIMITERS = new Set([" ", "\t", "\n", "\r", ",", ":", "{", "}", "[", "]"]);
const ESCAPES = new Map([
  ["\"", "\""], ["\\", "\\"], ["/", "/"], ["b", "\b"], ["f", "\f"], ["n", "\n"], ["r", "\r"], ["t", "\t"],
]);
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

interface ScannedString {
  readonly value: string;
  readonly end: number;
}

type Stage = "keyOrEnd" | "keyReq" | "colon" | "valueReq" | "valueOrEnd" | "after";

interface Frame {
  readonly object: boolean;
  readonly names: Set<string>;
  stage: Stage;
}

/** The name a string token spells, escapes decoded: `"a"` and `"\u0061"` are the same member name. */
function readString(text: string, start: number): ScannedString | null {
  let value = "";
  for (let index = start + 1; index < text.length; index += 1) {
    const char = text[index]!;
    if (char.charCodeAt(0) < 0x20) return null;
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
 * each boundary maps it to its own `*_DUPLICATE_KEY`; text that is not exactly one well-formed JSON value is
 * malformed, never a throw: bare tokens, unfinished frames and trailing garbage are all refused here.
 */
export function scanJsonDuplicateKeys(text: string): Result<void> {
  if (typeof text !== "string") return refusal("SC_VOCAB_MALFORMED", "json", "the text must be a string");
  const malformed = (): Result<void> => refusal("SC_VOCAB_MALFORMED", "json", "not well-formed JSON text");
  const frames: Frame[] = [];
  let complete = false;
  const expectsValue = (): boolean => {
    const frame = frames[frames.length - 1];
    if (frame === undefined) return !complete;
    return frame.object ? frame.stage === "valueReq" : frame.stage === "valueOrEnd" || frame.stage === "valueReq";
  };
  const finishValue = (): void => {
    const frame = frames[frames.length - 1];
    if (frame === undefined) complete = true;
    else frame.stage = "after";
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (WHITESPACE.has(char)) { index += 1; continue; }
    if (complete && frames.length === 0) return malformed();
    const frame = frames[frames.length - 1];
    if (char === "{" || char === "[") {
      if (!expectsValue()) return malformed();
      frames.push(char === "{" ? { object: true, names: new Set(), stage: "keyOrEnd" } : { object: false, names: new Set(), stage: "valueOrEnd" });
      index += 1;
      continue;
    }
    if (char === "}" || char === "]") {
      const closable = frame !== undefined && frame.object === (char === "}")
        && (frame.stage === "after" || frame.stage === "keyOrEnd" || frame.stage === "valueOrEnd");
      if (!closable) return malformed();
      frames.pop();
      finishValue();
      index += 1;
      continue;
    }
    if (char === ",") {
      if (frame === undefined || frame.stage !== "after") return malformed();
      frame.stage = frame.object ? "keyReq" : "valueReq";
      index += 1;
      continue;
    }
    if (char === ":") {
      if (frame === undefined || !frame.object || frame.stage !== "colon") return malformed();
      frame.stage = "valueReq";
      index += 1;
      continue;
    }
    if (char === "\"") {
      const read = readString(text, index);
      if (read === null) return malformed();
      if (frame !== undefined && frame.object && (frame.stage === "keyOrEnd" || frame.stage === "keyReq")) {
        if (frame.names.has(read.value)) return refusal("SC_VOCAB_DUPLICATE_KEY", "json", "one object repeats a member name");
        frame.names.add(read.value);
        frame.stage = "colon";
      } else {
        if (!expectsValue()) return malformed();
        finishValue();
      }
      index = read.end;
      continue;
    }
    if (!expectsValue()) return malformed();
    let end = index;
    while (end < text.length && !DELIMITERS.has(text[end]!)) end += 1;
    const token = text.slice(index, end);
    if (token !== "true" && token !== "false" && token !== "null" && !NUMBER.test(token)) return malformed();
    finishValue();
    index = end;
  }
  return frames.length === 0 && complete ? ok<void>(undefined) : malformed();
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
