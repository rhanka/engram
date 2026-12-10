// EM-J1: closed maker map (r2 §5.1). Sole maker source; the provider registry (base_url/default_model/env_key only) is NOT one.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { JudgeSeat, Sha256Hex } from "./judge-types.js";
export interface MakerEntry { readonly maker: string; readonly family: string; }
export const makerMapVersion = "em-j1.2";
const MAP: Readonly<Record<string, MakerEntry>> = {
  "mesh/atlas-seat-1": { maker: "atlas", family: "atlas" },
  "mesh/atlas-seat-2": { maker: "atlas", family: "atlas" },
  "mesh/boreal-seat-1": { maker: "boreal", family: "boreal" },
};
const trimmed = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
export const makerOfSeat = (s: JudgeSeat): MakerEntry | null =>
  (!trimmed(s.provider) || !trimmed(s.seatId) ? null : (MAP[`${s.provider}/${s.seatId}`] ?? null));
export const makerMapDigest = (): Sha256Hex => digestOfPreimage({ version: makerMapVersion, entries: MAP });
