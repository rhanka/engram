// pull-bound — a pull that would never end (r4 §4/§5, `codec-pull-loop`).
// Pages issue in order from the first; the planned page count is bounded by
// r4 §7.2 (500 pages) and the bound is not a parameter: a caller cannot lift a
// ceiling the port fixes. A gap, a repeat or one page over is blocked.
import type { Refused } from "./port.js";
import { refuse } from "./check-internal.js";
import { PULL_PAGE_BOUND } from "./port-check.js";
import type { CheckResult } from "./port-check.js";

export function checkPullPages(pages: readonly number[]): CheckResult {
  const loop = (message: string): Refused =>
    refuse([{ kind: "blocked", code: "codec-pull-loop", message, path: "pages" }]);
  if (pages.length > PULL_PAGE_BOUND) return loop(`a pull ends within ${PULL_PAGE_BOUND} pages`);
  for (let index = 0; index < pages.length; index += 1) {
    if (pages[index] !== index + 1) return loop(`page ${index + 1} is issued from page ${index}`);
  }
  return { status: "ok" };
}
