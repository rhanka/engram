export function normalize(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let common = 0;
  for (const value of a) if (b.has(value)) common++;
  return common / (a.size + b.size - common);
}

function jaroWinkler(left: string, right: string): number {
  const a = [...left], b = [...right];
  const radius = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const used = new Set<number>();
  const matched: string[] = [];
  for (let i = 0; i < a.length; i++) {
    const end = Math.min(i + radius, b.length - 1);
    for (let j = Math.max(0, i - radius); j <= end; j++) {
      if (!used.has(j) && a[i] === b[j]) {
        used.add(j);
        matched.push(a[i]!);
        break;
      }
    }
  }
  const common = matched.length;
  if (common === 0) return 0;
  const transpositions = b.filter((_, i) => used.has(i)).filter((value, i) => value !== matched[i]).length / 2;
  const jaro = (common / a.length + common / b.length + (common - transpositions) / common) / 3;
  let prefix = 0;
  while (prefix < Math.min(4, a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  return jaro > .7 ? jaro + prefix * .1 * (1 - jaro) : jaro;
}

export function labelSimilarity(a?: string, b?: string): number | null {
  const left = normalize(a ?? ""), right = normalize(b ?? "");
  if (!left || !right) return null;
  // Use a canonical direction for the greedy character alignment when characters repeat.
  const jaro = left < right ? jaroWinkler(left, right) : jaroWinkler(right, left);
  return (jaro + jaccard(new Set(left.split(" ")), new Set(right.split(" ")))) / 2;
}

export function aliasOverlap(a?: readonly string[], b?: readonly string[]): number | null {
  const left = new Set(a?.map(normalize).filter(Boolean)), right = new Set(b?.map(normalize).filter(Boolean));
  return left.size && right.size ? jaccard(left, right) : null;
}
