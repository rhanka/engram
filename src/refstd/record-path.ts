export function hasUnpairedSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function compareCodePoints(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ca = a.codePointAt(i)!;
    const cb = b.codePointAt(j)!;
    if (ca !== cb) return ca < cb ? -1 : 1;
    i += ca > 0xffff ? 2 : 1;
    j += cb > 0xffff ? 2 : 1;
  }
  return i < a.length ? 1 : j < b.length ? -1 : 0;
}

function readQNameEnd(path: string, start: number): number {
  if (path[start] !== "{") return -1;
  let i = start + 1;
  while (i < path.length && path[i] !== "}") {
    if (path[i] === "{") return -1;
    i++;
  }
  if (i >= path.length) return -1;
  i++;
  const localStart = i;
  while (i < path.length && path[i] !== "/") {
    const ch = path[i]!;
    if (ch === "@" || ch === "#" || ch === "{" || ch === "}") return -1;
    i++;
  }
  return i > localStart ? i : -1;
}

function readPosIntEnd(path: string, start: number): number {
  const first = path[start];
  if (!first || first < "1" || first > "9") return -1;
  let i = start + 1;
  while (i < path.length && path[i] !== "/") {
    const ch = path[i]!;
    if (ch < "0" || ch > "9") return -1;
    i++;
  }
  return i;
}

export type PathNodeState = "type" | "element" | "attribute" | "particle" | "enum-value";

export function classifyPath(path: string): { state: PathNodeState; isRoot: boolean } | null {
  if (typeof path !== "string" || path.length === 0 || hasUnpairedSurrogate(path)) return null;
  const p = path[0];
  let state: PathNodeState | null = p === "T" ? "type" : p === "E" ? "element" : p === "A" ? "attribute" : null;
  if (!state) return null;
  let pos = readQNameEnd(path, 1);
  if (pos < 0) return null;
  const isRoot = pos === path.length;
  while (pos < path.length) {
    if (path[pos] !== "/") return null;
    pos++;
    if (path.startsWith("type", pos) && (pos + 4 === path.length || path[pos + 4] === "/")) {
      if (state !== "element" && state !== "attribute" && state !== "particle") return null;
      state = "type";
      pos += 4;
    } else if (state === "type") {
      if (path[pos] === "@") {
        pos = readQNameEnd(path, pos + 1);
        state = "attribute";
      } else if (path[pos] === "#") {
        pos = readPosIntEnd(path, pos + 1);
        state = "enum-value";
      } else {
        pos = readPosIntEnd(path, pos);
        state = "particle";
      }
      if (pos < 0) return null;
    } else if (state === "particle") {
      pos = readPosIntEnd(path, pos);
      if (pos < 0) return null;
    } else {
      return null;
    }
  }
  return { state, isRoot };
}
