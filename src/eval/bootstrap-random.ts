export const BOOTSTRAP_RESAMPLES = 10_000;

// mulberry32: 32-bit state from the first 8 seed hex chars. Math.imul and >>>
// make the stream bit-identical in every JS engine; no clock either.
export function mulberry32(seedHexValue: string): () => number {
  let state = parseInt(seedHexValue.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
