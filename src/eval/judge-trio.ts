// EM-J1a3 (SPEC §5.1): the public trio validation is bound to the frozen production seat
// registry and takes no seat resolver. Tests and other fixtures build their own validator with
// createTrioValidator, so no seam on this function can weaken the production rows.
import { PRODUCTION_SEAT_REGISTRY, createTrioValidator, type TrioValidator } from "./seat-registry.js";
import type { JudgeSeat } from "./judge-types.js";
export interface JudgeTrio { readonly primaryA: JudgeSeat; readonly primaryB: JudgeSeat; readonly tieBreaker: JudgeSeat; }
export const validateJudgeTrio: TrioValidator = createTrioValidator(PRODUCTION_SEAT_REGISTRY);
