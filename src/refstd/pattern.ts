import { isCleanStr, readArr, readStrArr } from "./datatype-builtins.js";

export interface PatternFailure {
  readonly ok: false;
  readonly code: "refstd-facet-unsupported";
  readonly reason: "pattern-untranslatable";
  readonly facet: "pattern";
  readonly pattern: string;
  readonly message: string;
  readonly path?: string;
}

export type PatternResult<T> = { readonly ok: true; readonly value: T } | PatternFailure;

const SINGLE_ESC = new Map<string, number>([
  ["n", 0x0a], ["r", 0x0d], ["t", 0x09], ["\\", 0x5c], ["|", 0x7c], [".", 0x2e],
  ["-", 0x2d], ["^", 0x5e], ["?", 0x3f], ["*", 0x2a], ["+", 0x2b], ["{", 0x7b],
  ["}", 0x7d], ["(", 0x28], [")", 0x29], ["[", 0x5b], ["]", 0x5d], ["/", 0x2f],
]);
const MULTI_ESC = new Map<string, string>([
  ["d", "[0-9]"], ["D", "[^0-9]"], ["s", "[ \\t\\r\\n]"],
  ["S", "[^ \\t\\r\\n]"], ["w", "[^\\p{P}\\p{Z}\\p{C}]"], ["W", "[\\p{P}\\p{Z}\\p{C}]"],
]);
const CLASS_ESC = new Map<string, string>([["d", "0-9"], ["s", " \\t\\r\\n"]]);
const isQuant = (ch: string | undefined): boolean => ch === "?" || ch === "*" || ch === "+" || ch === "{";

function failPat(pattern: string, message: string, path?: string): PatternFailure {
  const base = { ok: false as const, code: "refstd-facet-unsupported" as const, reason: "pattern-untranslatable" as const, facet: "pattern" as const, pattern, message };
  return path === undefined ? base : { ...base, path };
}

function escCls(cp: number): string {
  const ch = String.fromCodePoint(cp);
  return ch === "\\" || ch === "]" || ch === "^" || ch === "-" || ch === "[" ? `\\${ch}` : ch;
}

function parseClass(src: string, start: number, path?: string): PatternResult<{ out: string; next: number }> {
  let i = start + 1, out = src[i] === "^" ? (i++, "[^") : "[", items = 0, lastCp: number | null = null, pending = false;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "]") {
      return pending || items === 0 ? failPat(src, "invalid character class", path) : { ok: true, value: { out: `${out}]`, next: i + 1 } };
    }
    if (ch === "[" || (ch === "-" && src[i + 1] === "[")) return failPat(src, "class subtraction/nesting unsupported", path);
    if (ch === "-" && !pending && lastCp !== null && src[i + 1] !== "]") { pending = true; out += "-"; i++; continue; }
    let cp: number | null = null;
    if (ch === "\\") {
      const esc = src[i + 1];
      if (!esc) return failPat(src, "trailing backslash", path);
      const ce = CLASS_ESC.get(esc);
      if (ce !== undefined) {
        if (pending) return failPat(src, "escape class in range", path);
        out += ce;
      } else {
        const sc = SINGLE_ESC.get(esc);
        if (sc === undefined) return failPat(src, `unsupported class escape \\${esc}`, path);
        cp = sc;
        out += esc === "n" || esc === "r" || esc === "t" ? `\\${esc}` : escCls(sc);
      }
      i += 2;
    } else {
      cp = src.codePointAt(i)!; out += escCls(cp); i += cp > 0xffff ? 2 : 1;
    }
    if (pending) {
      if (cp === null || lastCp === null || cp < lastCp) return failPat(src, "invalid character range", path);
      pending = false; lastCp = null;
    } else lastCp = cp;
    items++;
  }
  return failPat(src, "unclosed character class", path);
}

export function translatePattern(source: string, typePath?: string): PatternResult<string> {
  const safePath = isCleanStr(typePath) ? typePath : undefined;
  if (!isCleanStr(source)) return failPat("", "invalid pattern string", safePath);
  let out = "", depth = 0, hasAtom = false, i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "|") { out += "|"; hasAtom = false; i++; }
    else if (ch === "(") {
      if (source[i + 1] === "?") return failPat(source, "group extension unsupported", safePath);
      out += "(?:"; depth++; hasAtom = false; i++;
    } else if (ch === ")") {
      if (depth === 0) return failPat(source, "unmatched )", safePath);
      out += ")"; depth--; hasAtom = true; i++;
    } else if (ch === "[") {
      const cls = parseClass(source, i, safePath);
      if (!cls.ok) return cls;
      out += cls.value.out; i = cls.value.next; hasAtom = true;
    } else if (ch === "?" || ch === "*" || ch === "+") {
      if (!hasAtom || isQuant(source[i + 1])) return failPat(source, `invalid quantifier ${ch}`, safePath);
      out += ch; hasAtom = false; i++;
    } else if (ch === "{") {
      const m = hasAtom ? /^\{(\d+)(?:,(\d*))?\}/.exec(source.slice(i)) : null;
      if (!m || (m[2] && Number(m[1]) > Number(m[2])) || isQuant(source[i + m[0].length])) return failPat(source, "invalid brace quantifier", safePath);
      out += m[0]; hasAtom = false; i += m[0].length;
    } else if (ch === "}" || ch === "]") return failPat(source, `unescaped ${ch}`, safePath);
    else if (ch === "\\") {
      const esc = source[i + 1], multi = esc ? MULTI_ESC.get(esc) : undefined;
      if (!esc) return failPat(source, "trailing backslash", safePath);
      if (multi !== undefined) out += multi;
      else if (SINGLE_ESC.has(esc)) out += esc === "-" ? "-" : `\\${esc}`;
      else return failPat(source, `unsupported escape \\${esc}`, safePath);
      hasAtom = true; i += 2;
    } else if (ch === "." || ch === "^" || ch === "$") {
      out += ch === "." ? "[^\\r\\n]" : `\\${ch}`; hasAtom = true; i++;
    } else {
      const cp = source.codePointAt(i)!;
      out += String.fromCodePoint(cp); hasAtom = true; i += cp > 0xffff ? 2 : 1;
    }
  }
  if (depth !== 0) return failPat(source, "unclosed group", safePath);
  const anchored = `^(?:${out})$`;
  try { new RegExp(anchored, "u"); } catch { return failPat(source, "invalid regex", safePath); }
  return { ok: true, value: anchored };
}

export function compilePattern(source: string, typePath?: string): PatternResult<RegExp> {
  const res = translatePattern(source, typePath);
  return res.ok ? { ok: true, value: new RegExp(res.value, "u") } : res;
}

export function matchesPatternGroups(groups: readonly (readonly string[])[], value: string, typePath?: string): PatternResult<boolean> {
  const safePath = isCleanStr(typePath) ? typePath : undefined;
  try {
    if (!isCleanStr(value)) return failPat("", "invalid value string", safePath);
    const outer = readArr(groups);
    if (!outer) return failPat("", "invalid pattern groups", safePath);
    for (const rawGroup of outer) {
      const group = readStrArr(rawGroup);
      if (!group || group.length === 0) return failPat("", "invalid pattern group", safePath);
      let anyMatch = false;
      for (const pat of group) {
        const re = compilePattern(pat, safePath);
        if (!re.ok) return re;
        if (re.value.test(value)) anyMatch = true;
      }
      if (!anyMatch) return { ok: true, value: false };
    }
    return { ok: true, value: true };
  } catch {
    return failPat("", "invalid pattern input", safePath);
  }
}
