// engram.deck-typography/1 (r4 §7.3). Callers resolve the role and frame.
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Metrics {
  readonly boxEMU: Rect;
  readonly fontSizePt: number;
  readonly lineHeightPt: number;
  readonly maxLines: number;
  readonly typeface: string;
  /** No installed font lookup. Unrecognized faces use the conservative width. */
  readonly knownFont?: boolean;
}

export interface Run {
  readonly text: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
}

export type Runs = readonly Run[];

/** Integer twentieths of an em avoid rounding errors at exact line boundaries. */
export function width20(character: string, knownFont: boolean): number {
  if (!knownFont || /[\uFF01-\uFF60]/u.test(character)) return 20;
  if (/\p{Script=Latin}/u.test(character)) return /\p{Uppercase}/u.test(character) ? 15 : 12;
  if (/[0-9]/.test(character)) return 15;
  if (/[ -~]/.test(character)) return 12;
  return 20;
}

export function hundredths(points: number): number {
  return Math.round(points * 100);
}

/** A hundredth of a point is 127 EMU. Use the same quantization as DrawingML. */
export function capacity(metrics: Metrics): { width20: number; lines: number } {
  const { boxEMU: box, maxLines } = metrics;
  const size = hundredths(metrics.fontSizePt);
  const height = hundredths(metrics.lineHeightPt);
  if (![box.width, box.height, maxLines, size, height].every(n => Number.isSafeInteger(n) && n > 0)
    || size < 100 || size > 400000 || height > 20116800) {
    return { width20: 0, lines: 0 };
  }
  return {
    width20: Math.floor((box.width * 20) / (size * 127)),
    lines: Math.min(maxLines, Math.floor(box.height / (height * 127))),
  };
}
