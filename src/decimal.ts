// Pure arbitrary-precision decimal string helpers shared by core authoring and refstd.

export function canonDecimal(raw: string, allowPoint: boolean): string | null {
  const m = allowPoint
    ? /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/.exec(raw)
    : /^([+-])?(\d+)$/.exec(raw);
  if (!m) return null;
  const neg = m[1] === "-";
  const intPart = (m[2] ?? "0").replace(/^0+/, "") || "0";
  const fracPart = allowPoint ? (m[3] ?? m[4] ?? "").replace(/0+$/, "") : "";
  if (intPart === "0" && fracPart === "") return "0";
  return `${neg ? "-" : ""}${intPart}${fracPart ? `.${fracPart}` : ""}`;
}

export function splitDecimal(canon: string): { sign: -1 | 0 | 1; intPart: string; fracPart: string } {
  if (canon === "0") return { sign: 0, intPart: "0", fracPart: "" };
  const neg = canon.startsWith("-");
  const body = neg ? canon.slice(1) : canon;
  const dot = body.indexOf(".");
  return {
    sign: neg ? -1 : 1,
    intPart: dot < 0 ? body : body.slice(0, dot),
    fracPart: dot < 0 ? "" : body.slice(dot + 1),
  };
}

export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const da = splitDecimal(a);
  const db = splitDecimal(b);
  if (da.sign !== db.sign) return da.sign < db.sign ? -1 : 1;
  if (da.sign === 0) return 0;
  let cmp = 0;
  if (da.intPart.length !== db.intPart.length) cmp = da.intPart.length < db.intPart.length ? -1 : 1;
  else if (da.intPart !== db.intPart) cmp = da.intPart < db.intPart ? -1 : 1;
  else {
    const len = Math.max(da.fracPart.length, db.fracPart.length);
    for (let i = 0; i < len; i++) {
      const ca = da.fracPart[i] ?? "0";
      const cb = db.fracPart[i] ?? "0";
      if (ca !== cb) { cmp = ca < cb ? -1 : 1; break; }
    }
  }
  return (cmp === 0 ? 0 : da.sign * cmp < 0 ? -1 : 1) as -1 | 0 | 1;
}

export function decimalDigitStats(canon: string): { totalDigits: number; fractionDigits: number } {
  const { intPart, fracPart } = splitDecimal(canon);
  const sig = `${intPart === "0" ? "" : intPart}${fracPart}`.replace(/^0+/, "");
  const total = Math.max(fracPart.length, sig.length || 1);
  return { totalDigits: total, fractionDigits: fracPart.length };
}
