// B2: identity of a library constant preimage, hash-free by design.
//
// NB1: this is an INDEX, never a proof. `./canonical-browser.ts` serves a digest only after re-serializing
// the constant the matched row names and finding the supplied preimage exactly equal to it, so a collision
// here costs a lookup and never a wrong digest.
//
// The browser seam (`./canonical-browser.ts`) holds the digests its module graph needs as precomputed
// data, so it must recognise a preimage without being able to hash it. 64 bits of FNV-1a over the UTF-16
// code units is that identity: no table, no BigInt (the graph fingerprints ~2.4 M code units at load, and
// two 32-bit lanes cost ~8 ms where 64-bit BigInt arithmetic costs ~120 ms), and deliberately NOT a
// digest — it locates a row, the row carries the digest. `scripts/gen-sheet-browser-data.mjs` runs this
// very module to key the table and refuses two constants that share a key, so a collision cannot ship; a
// preimage that changes no longer matches and the seam refuses closedly instead of returning a neighbour's
// digest.
const SEED_A = 0x811c9dc5;
const SEED_B = 0x9dc5811c;
const PRIME_A = 0x01000193;
const PRIME_B = 0x85ebca6b;

/** 16 lowercase hex digits: the FNV-1a identity of `text`'s UTF-16 code units, lane A then lane B. */
export function constantFingerprint(text: string): string {
  let a = SEED_A;
  let b = SEED_B;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    a = Math.imul(a ^ unit, PRIME_A) >>> 0;
    // The second lane mixes the position, so a transposition moves both halves.
    b = Math.imul(b ^ (unit + i), PRIME_B) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
