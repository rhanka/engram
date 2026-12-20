import { canonDecimal, compareDecimal } from "../refstd/datatype-builtins.js";
import { splitUnsignedDecimal } from "./structure-checks.js";

/** Normalized exact rational (den > 0n, gcd(|num|, den) = 1n, zero is 0n/1n). */
export interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

export type UnitDimension =
  | "dimensionless" | "mass" | "length" | "area" | "volume"
  | "time" | "force" | "torque" | "temperature"
  | "voltage" | "current" | "power" | "resistance" | "frequency" | "angle";

export interface UnitDef {
  readonly dimension: UnitDimension;
  readonly factor: Rational;
  readonly offset: Rational;
}

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) { const t = x % y; x = y; y = t; }
  return x === 0n ? 1n : x;
};

export function rational(num: bigint, den = 1n): Rational {
  if (den === 0n) throw new RangeError("division by zero");
  if (num === 0n) return { num: 0n, den: 1n };
  const s = den < 0n ? -1n : 1n;
  const g = gcd(num, den);
  return { num: (s * num) / g, den: (s * den) / g };
}

const ZERO = rational(0n);
const ONE = rational(1n);
const unit = (dimension: UnitDimension, num: bigint, den = 1n, offNum = 0n, offDen = 1n): UnitDef =>
  ({ dimension, factor: rational(num, den), offset: rational(offNum, offDen) });

/**
 * Curated UCUM unit table with exact rational factors/offsets (§6.1).
 * Non-bracketed imperial length codes (in, ft, yd, mi) are included to match L2's
 * UCUM_LENGTH_CODES in structure-checks.ts alongside standard UCUM [in_i]..[mi_i].
 */
const UNITS: Readonly<Record<string, UnitDef>> = {
  "1": unit("dimensionless", 1n), "{each}": unit("dimensionless", 1n), "%": unit("dimensionless", 1n, 100n),
  g: unit("mass", 1n), mg: unit("mass", 1n, 1000n), ug: unit("mass", 1n, 1000000n),
  kg: unit("mass", 1000n), t: unit("mass", 1000000n),
  "[oz_av]": unit("mass", 28349523125n, 1000000000n), "[lb_av]": unit("mass", 45359237n, 100000n),
  m: unit("length", 1n), dm: unit("length", 1n, 10n), cm: unit("length", 1n, 100n),
  mm: unit("length", 1n, 1000n), um: unit("length", 1n, 1000000n), nm: unit("length", 1n, 1000000000n),
  km: unit("length", 1000n),
  in: unit("length", 254n, 10000n), "[in_i]": unit("length", 254n, 10000n),
  ft: unit("length", 3048n, 10000n), "[ft_i]": unit("length", 3048n, 10000n),
  yd: unit("length", 9144n, 10000n), "[yd_i]": unit("length", 9144n, 10000n),
  mi: unit("length", 1609344n, 1000n), "[mi_i]": unit("length", 1609344n, 1000n),
  m2: unit("area", 1n), cm2: unit("area", 1n, 10000n), mm2: unit("area", 1n, 1000000n),
  m3: unit("volume", 1n), dm3: unit("volume", 1n, 1000n), L: unit("volume", 1n, 1000n), l: unit("volume", 1n, 1000n),
  cm3: unit("volume", 1n, 1000000n), mL: unit("volume", 1n, 1000000n), ml: unit("volume", 1n, 1000000n),
  mm3: unit("volume", 1n, 1000000000n),
  s: unit("time", 1n), ms: unit("time", 1n, 1000n), min: unit("time", 60n), h: unit("time", 3600n), d: unit("time", 86400n),
  N: unit("force", 1n), mN: unit("force", 1n, 1000n), kN: unit("force", 1000n),
  "N.m": unit("torque", 1n), "mN.m": unit("torque", 1n, 1000n), "N.cm": unit("torque", 1n, 100n),
  "N.mm": unit("torque", 1n, 1000n), "kgf.cm": unit("torque", 980665n, 10000000n), "kgf.m": unit("torque", 980665n, 100000n),
  K: unit("temperature", 1n), Cel: unit("temperature", 1n, 1n, 27315n, 100n),
  "[degF]": unit("temperature", 5n, 9n, 45967n, 180n),
  V: unit("voltage", 1n), mV: unit("voltage", 1n, 1000n), kV: unit("voltage", 1000n),
  A: unit("current", 1n), mA: unit("current", 1n, 1000n),
  W: unit("power", 1n), mW: unit("power", 1n, 1000n), kW: unit("power", 1000n),
  Ohm: unit("resistance", 1n), kOhm: unit("resistance", 1000n), MOhm: unit("resistance", 1000000n),
  Hz: unit("frequency", 1n), kHz: unit("frequency", 1000n), MHz: unit("frequency", 1000000n),
  deg: unit("angle", 1n),
};

const ISO_CURRENCY = /^[A-Z]{3}$/;

/** Parse a strict canonical signed decimal string by reusing L2's unsigned decimal grammar. */
export function parseDecimal(value: string): Rational | null {
  const neg = value.startsWith("-");
  const parts = splitUnsignedDecimal(neg ? value.slice(1) : value);
  if (parts === null) return null;
  const [intPart, fracPart] = parts;
  return rational((neg ? -1n : 1n) * BigInt(intPart + fracPart), 10n ** BigInt(fracPart.length));
}

/** Compare two strict canonical decimal strings via refstd's canonDecimal + compareDecimal. */
export function compareDecimalStrings(a: string, b: string): -1 | 0 | 1 | null {
  const valid = (s: string) => splitUnsignedDecimal(s.startsWith("-") ? s.slice(1) : s) !== null;
  if (!valid(a) || !valid(b)) return null;
  return compareDecimal(canonDecimal(a, true)!, canonDecimal(b, true)!);
}

export const addRational = (a: Rational, b: Rational): Rational => rational(a.num * b.den + b.num * a.den, a.den * b.den);
export const subRational = (a: Rational, b: Rational): Rational => rational(a.num * b.den - b.num * a.den, a.den * b.den);
export const mulRational = (a: Rational, b: Rational): Rational => rational(a.num * b.num, a.den * b.den);
export const divRational = (a: Rational, b: Rational): Rational => rational(a.num * b.den, a.den * b.num);
export const absRational = (a: Rational): Rational => (a.num < 0n ? { num: -a.num, den: a.den } : a);
export const cmpRational = (a: Rational, b: Rational): -1 | 0 | 1 => {
  const lhs = a.num * b.den;
  const rhs = b.num * a.den;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
};
export const minRational = (a: Rational, b: Rational): Rational => (cmpRational(a, b) <= 0 ? a : b);
export const maxRational = (a: Rational, b: Rational): Rational => (cmpRational(a, b) >= 0 ? a : b);
export { ONE as RATIONAL_ONE, ZERO as RATIONAL_ZERO };

/**
 * Format as canonical decimal text, rounding half-away-from-zero at `maxScale` digits if needed.
 * Equivalent to spec §6.5 "half-up" for non-negative values (all cost prices/rates are validated >= 0).
 */
export function formatDecimal(value: Rational, maxScale = 10): string {
  const neg = value.num < 0n;
  const absNum = neg ? -value.num : value.num;
  const scale = 10n ** BigInt(maxScale);
  const scaled = absNum * scale;
  let q = scaled / value.den;
  if ((scaled % value.den) * 2n >= value.den) q += 1n;
  if (q === 0n) return "0";
  const intPart = (q / scale).toString();
  const fracRaw = maxScale === 0 ? "" : (q % scale).toString().padStart(maxScale, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${intPart}${fracRaw === "" ? "" : "." + fracRaw}`;
}

export const resolveUnit = (code: string): UnitDef | null => (Object.hasOwn(UNITS, code) ? UNITS[code]! : null);
export const isAffineUnit = (code: string): boolean => {
  const def = resolveUnit(code);
  return def !== null && def.offset.num !== 0n;
};
export const isUcumUnit = (code: string): boolean => resolveUnit(code) !== null;
export const isIsoCurrency = (code: string): boolean => ISO_CURRENCY.test(code);
export const unitsCompatible = (a: string, b: string): boolean => {
  const ua = resolveUnit(a);
  const ub = resolveUnit(b);
  return ua !== null && ub !== null && ua.dimension === ub.dimension;
};

/** Exact rational conversion between dimension-compatible UCUM units; null if unknown or incompatible. */
export function convertUnit(value: Rational, fromUnit: string, toUnit: string): Rational | null {
  const from = resolveUnit(fromUnit);
  const to = resolveUnit(toUnit);
  if (from === null || to === null || from.dimension !== to.dimension) return null;
  if (fromUnit === toUnit) return value;
  const base = addRational(mulRational(value, from.factor), from.offset);
  return divRational(subRational(base, to.offset), to.factor);
}
