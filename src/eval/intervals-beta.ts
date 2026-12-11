// EM-M2b1F (brief section 5 clause 2): the quantile machinery the interval rule
// needs — regularized incomplete beta (Lanczos lgamma, Lentz continued fraction,
// bisection inverse) and the Student t 0.975 quantile built from it. Pure math: no
// clock, no random source, no interval rule (intervals.ts owns the rule and the
// public API).

const LANCZOS = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
];

function lgamma(x: number): number {
  let a = LANCZOS[0] as number;
  for (let i = 1; i < LANCZOS.length; i++) {
    a += (LANCZOS[i] as number) / (x + i - 1);
  }
  const t = x + 6.5;
  return 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(t) - t + Math.log(a);
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  let c = 1;
  let h = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(h) < tiny) {
    h = tiny;
  }
  let d = 1 / h;
  h = d;
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
    let dd = 1 + aa * d;
    if (Math.abs(dd) < tiny) {
      dd = tiny;
    }
    let cc = 1 + aa / c;
    if (Math.abs(cc) < tiny) {
      cc = tiny;
    }
    d = 1 / dd;
    c = cc;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
    dd = 1 + aa * d;
    if (Math.abs(dd) < tiny) {
      dd = tiny;
    }
    cc = 1 + aa / c;
    if (Math.abs(cc) < tiny) {
      cc = tiny;
    }
    d = 1 / dd;
    c = cc;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-16) {
      break;
    }
  }
  return h;
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) {
    return 0;
  }
  if (x >= 1) {
    return 1;
  }
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}

export function betaQuantile(p: number, a: number, b: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (regularizedBeta(mid, a, b) < p) {
      lo = mid;
    }
    else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

// Student t upper 0.975 quantile from the beta quantile (clause 2): with
// x = df/(df + t^2), P(T > t) = I_x(df/2, 1/2)/2, so x = I^-1_{0.05}(df/2, 1/2)
// and t = sqrt(df (1 - x) / x).
export function studentT95(df: number): number {
  if (!Number.isFinite(df) || df <= 0) {
    throw new RangeError("df must be finite and > 0");
  }
  const x = betaQuantile(0.05, df / 2, 0.5);
  return Math.sqrt((df * (1 - x)) / x);
}
