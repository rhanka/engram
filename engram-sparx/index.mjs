// @ts-check
// The one entry point of the loader for a host repository (README, "Extraction"). Node built-ins and the three
// pinned packages of package.json only; nothing here reads a path of the host repository by default.
import { fileURLToPath } from "node:url";

export { BUNDLE_NOTES, fromBundle } from "./lib/from-bundle.mjs";
export { VIEWS_NOTES, fromViews } from "./lib/from-views.mjs";
export { ARCHIMATE_RELATIONS, FORMAT, archimateRule, normalize } from "./lib/model.mjs";
export { assertSafeOutput, generate, inMemoryPrerequisite, loadPrerequisite, main, publish } from "./sparx.mjs";

/** The command-line loader, for a host that runs it as a child process. */
export const CLI = fileURLToPath(new URL("./sparx.mjs", import.meta.url));
/** The read-only EA console count tool (JScript), shipped next to the sets it counts. */
export const COUNT_JS = fileURLToPath(new URL("./tools/count.js", import.meta.url));
