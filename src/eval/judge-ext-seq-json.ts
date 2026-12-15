export function parseUniqueJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  const objects: Set<string>[] = [];
  // JSON.parse checks the grammar. Scan the original member names, including escaped spellings.
  for (const [token, name, colon] of text.matchAll(/("(?:[^"\\]|\\[\s\S])*")([ \t\r\n]*:)?|[{}]/g)) {
    if (token === "{") {
      objects.push(new Set());
    } else if (token === "}") {
      objects.pop();
    } else if (name && colon) {
      const key: string = JSON.parse(name);
      const members = objects.at(-1)!;
      if (members.has(key)) { throw new SyntaxError("duplicate JSON member"); }
      members.add(key);
    }
  }
  return value;
}
