// EM-J1a2 (SPEC §5.1): 3-seat trio validation over the closed maker map. Production
// default is makerOfSeat; tests inject a fixture resolver for a third maker.
import { validateJudgePair } from "./judge-key.js";
import { makerOfSeat, type MakerEntry } from "./maker-map.js";
import type { JudgeSeat } from "./judge-types.js";
export interface JudgeTrio { readonly primaryA: JudgeSeat; readonly primaryB: JudgeSeat; readonly tieBreaker: JudgeSeat; }
export type MakerOfSeat = (seat: JudgeSeat) => MakerEntry | null;
export function validateJudgeTrio(trio: JudgeTrio, makerOf: MakerOfSeat = makerOfSeat): { readonly ok: boolean; readonly reason?: string } {
  const a = trio?.primaryA, b = trio?.primaryB, t = trio?.tieBreaker;
  if (!a?.identity || !b?.identity || !t?.identity) return { ok: false, reason: "trio seats incomplete" };
  const ordered = [a, b, t] as const;
  for (const [x, y] of [[a, b], [a, t], [b, t]] as const) {
    const pair = validateJudgePair([x.identity, y.identity]);
    if (!pair.ok) return pair;
  }
  if (new Set(ordered.map((s) => `${s.provider}/${s.seatId}`)).size !== 3) return { ok: false, reason: "duplicate seat" };
  const makers = ordered.map((s) => makerOf(s));
  if (makers.some((m) => !m)) return { ok: false, reason: "unmapped seat" };
  if (new Set(makers.map((m) => m!.maker)).size !== 3) return { ok: false, reason: "judges must come from three different makers" };
  return { ok: true };
}
