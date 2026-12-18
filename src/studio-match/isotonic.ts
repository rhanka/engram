interface Outcome { score: number; matched: boolean }
interface Pool { start: number; count: number; hits: number }

function rate(pool: Pool): number {
  return pool.hits / pool.count;
}

/** The caller supplies nonempty fit data. Pool adjacent violators after coalescing tied scores. */
export function fitIsotonic(data: readonly Outcome[]): (score: number) => number {
  const bins = new Map<number, Pool>();
  for (const { score, matched } of data) {
    const bin = bins.get(score) ?? { start: score, count: 0, hits: 0 };
    bin.count++;
    bin.hits += Number(matched);
    bins.set(score, bin);
  }
  const pools: Pool[] = [];
  for (const bin of [...bins.values()].sort((a, b) => a.start - b.start)) {
    let tail = bin;
    while (pools.length && rate(pools[pools.length - 1]!) > rate(tail)) {
      const prev = pools.pop()!;
      tail = { start: prev.start, count: prev.count + tail.count, hits: prev.hits + tail.hits };
    }
    pools.push(tail);
  }
  return score => {
    let low = 0, high = pools.length;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (score < pools[middle]!.start) high = middle;
      else low = middle;
    }
    return rate(pools[low]!);
  };
}
