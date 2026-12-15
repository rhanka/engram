// EM-J1a3 (SPEC §5.1; review A-M1, A.5 item 4): seat identity registry. A seat is valid only
// against a pinned row: the row pins maker, model and modelVersion, so a relabelled seat is
// refused even as the only offender. Leaf module by construction (type-only imports): the maker
// map derives its entries from these rows at load time, so a value import of ./judge-key.js
// here would close a load-time cycle.
import { isDigest } from "../ontology-guardian/types.js";
import type { JudgeSeat } from "./judge-types.js";
import type { JudgeTrio } from "./judge-trio.js";
export interface SeatRow {
  readonly provider: string;
  readonly seatId: string;
  readonly maker: string;
  readonly model: string | null;
  readonly modelVersion: string | null;
}
export type TrioVerdict = { readonly ok: boolean; readonly reason?: string };
export type TrioValidator = (trio: JudgeTrio) => TrioVerdict;
const freezeRows = (rows: readonly SeatRow[]): readonly SeatRow[] => Object.freeze(rows.map((r) => Object.freeze({ ...r })));
// No authorised model identity is ratified yet (D-A1.1 exact model id: unknown), so both pins
// stay null and every production seat is refused until the L01-ROWS data item fills them.
export const PRODUCTION_SEAT_REGISTRY: readonly SeatRow[] = freezeRows([
  { provider: "mesh", seatId: "atlas-seat-1", maker: "atlas", model: null, modelVersion: null },
  { provider: "mesh", seatId: "atlas-seat-2", maker: "atlas", model: null, modelVersion: null },
  { provider: "mesh", seatId: "boreal-seat-1", maker: "boreal", model: null, modelVersion: null },
]);
const trimmed = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
// Mirrors judge-key.identityProblem (closed §5.1 identity, free-text maker labels refused): a
// fixture validator must refuse exactly what the persisted pair validator refuses.
function identityProblem(j: JudgeSeat["identity"]): string | null {
  if (!Object.keys(j).every((k) => k === "model" || k === "modelVersion" || k === "promptDigest" || k === "promptId")) return "judge identity must be closed";
  if (!trimmed(j.model)) return "model must be trimmed non-empty";
  if (!Object.hasOwn(j, "modelVersion") || (j.modelVersion !== null && !trimmed(j.modelVersion))) return "modelVersion must be own null or trimmed non-empty";
  if (!isDigest(j.promptDigest)) return "promptDigest must be 64-hex";
  if (j.promptId !== undefined && !trimmed(j.promptId)) return "promptId must be trimmed non-empty when present";
  return null;
}
const createSeatValidator = (registry: readonly SeatRow[], distinctMakers: 2 | 3): TrioValidator => {
  const rows = freezeRows(registry); // snapshot: a later caller mutation cannot widen the rows
  return (trio) => {
    const a = trio?.primaryA, b = trio?.primaryB, t = trio?.tieBreaker;
    if (!a?.identity || !b?.identity || !t?.identity) return { ok: false, reason: "trio seats incomplete" };
    const seats = [a, b, t], pinned: SeatRow[] = [];
    for (const seat of seats) {
      const bad = identityProblem(seat.identity);
      if (bad) return { ok: false, reason: bad };
      const row = rows.find((r) => r.provider === seat.provider && r.seatId === seat.seatId);
      if (!row) return { ok: false, reason: "unmapped seat" };
      // The extension catalog supplies model pins where the registry has only a maker pin.
      if (distinctMakers === 3 && (row.model === null || row.modelVersion === null)) return { ok: false, reason: "unpinned seat row" };
      if ((row.model !== null && seat.identity.model !== row.model)
        || (row.modelVersion !== null && seat.identity.modelVersion !== row.modelVersion)) return { ok: false, reason: "relabelled seat" };
      pinned.push(row);
    }
    if (new Set(seats.map((s) => `${s.provider}/${s.seatId}`)).size !== 3) return { ok: false, reason: "duplicate seat" };
    if (new Set(seats.map((s) => s.identity.model)).size !== 3) return { ok: false, reason: "judges must have distinct models" };
    if (new Set(pinned.map((r) => r.maker)).size < distinctMakers) {
      return { ok: false, reason: `judges must come from ${distinctMakers === 2 ? "two" : "three"} different makers` };
    }
    return { ok: true };
  };
};
export const createTrioValidator = (registry: readonly SeatRow[]): TrioValidator => createSeatValidator(registry, 3);
export const validateCatalogTrio = (registry: readonly SeatRow[], trio: JudgeTrio): TrioVerdict => createSeatValidator(registry, 2)(trio);
