// EM-J1: closed maker map (r2 §5.1). Derived from the seat identity registry (EM-J1a3), which
// is the sole seat and maker source; the provider registry (base_url/default_model/env_key only)
// is NOT one. Map edits never change judgeKeys: this module never reaches the key preimage.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { JudgeSeat, Sha256Hex } from "./judge-types.js";
import { PRODUCTION_SEAT_REGISTRY, type SeatRow } from "./seat-registry.js";
export interface MakerEntry { readonly maker: string; readonly family: string; }
export const makerMapVersion = "em-j1.2";
// Family label only: maker identity comes from the seat rows, so a new maker needs its label
// here (an unlabelled maker falls back to its own name in the versioned digest).
const FAMILY: Readonly<Record<string, string>> = { atlas: "atlas", boreal: "boreal" };
const entryOf = (r: SeatRow): MakerEntry => ({ maker: r.maker, family: FAMILY[r.maker] ?? r.maker });
const MAP: Readonly<Record<string, MakerEntry>> = Object.freeze(Object.fromEntries(
  PRODUCTION_SEAT_REGISTRY.map((r) => [`${r.provider}/${r.seatId}`, entryOf(r)]),
));
const trimmed = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
export const makerOfSeat = (s: JudgeSeat): MakerEntry | null =>
  (!trimmed(s.provider) || !trimmed(s.seatId) ? null : (MAP[`${s.provider}/${s.seatId}`] ?? null));
export const makerMapDigest = (): Sha256Hex => digestOfPreimage({ version: makerMapVersion, entries: MAP });
