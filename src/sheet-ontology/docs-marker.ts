// D-09: the canonical `engram.sheet-diagram/1` marker (§1.2, §3.3(a)) has ONE
// source — this module. The S8a builder (profile-docs.ts) and the S8b overlay
// (archimate-docs-overlay.ts) both render their example meta cell and their
// tabTemplate.marker through markerSchema/markerCell, so the format id, the
// schema version and the revision literal are never restated beside each other.
// Dependency-neutral: the pin arrives by type only, so this module adds no
// runtime import to either producer and cannot rejoin the S9
// profile-docs <-> archimate-docs-overlay cycle. Zero node:*.
import { isEngram0xyVersion } from "./format-version.js";
import { parseYamlCell } from "./yaml-cell.js";
import { stringifyYamlCell } from "./yaml-emit.js";
import type { NativeProfilePin } from "./types.js";

/** §1.2: the closed format id every diagram-tab marker carries. */
export const MARKER_FORMAT = "engram.sheet-diagram/1";

/** §3.3(a): the template documentId the docs block ships — never a real document id. */
export const MARKER_DOCUMENT_ID = "document:<slug>";

/** §3.3(a): the pin fields a marker renders — a full native pin is assignable to it. */
export type MarkerPin = Pick<NativeProfilePin, "metamodel" | "ref">;

/** §1.2/§3.3(a): the canonical marker every tab starts from, before any sortDeep. */
export interface MarkerSchema {
  readonly format: string;
  readonly documentId: string;
  readonly schemaVersion: { readonly major: number; readonly minor: number };
  readonly revision: number;
  readonly metamodel: string;
  readonly ref: string;
}

/** §1.2/§3.3(a): the marker object of a tab, pinned to the profile's native (metamodel, ref). */
export function markerSchema(pin: MarkerPin, documentId: string = MARKER_DOCUMENT_ID): MarkerSchema {
  return { format: MARKER_FORMAT, documentId, schemaVersion: { major: 1, minor: 1 }, revision: 1, metamodel: pin.metamodel, ref: pin.ref };
}

/**
 * §1.2: the same marker as the YAML `value` cell of the Row-2 `meta` row — the
 * exact text a tab starts from. `profileRefs` renders the §1.2 optional bucket
 * (`<id>@<major>`); omitted, the bucket is absent, line and all.
 */
export function markerCell(pin: MarkerPin, documentId: string, profileRefs: readonly string[] = []): string {
  const schema = markerSchema(pin, documentId);
  const versionBlock = `schemaVersion:\n  major: ${schema.schemaVersion.major}\n  minor: ${schema.schemaVersion.minor}`;
  const head = `format: ${schema.format}\ndocumentId: ${schema.documentId}\n${versionBlock}\nrevision: ${schema.revision}`;
  const refs = profileRefs.length === 0 ? "" : `\nprofileRefs: [${profileRefs.join(", ")}]`;
  return `${head}\nmetamodel: ${schema.metamodel}\nref: ${schema.ref}${refs}`;
}

export function markerSchema0xy(pin: MarkerPin, documentId = MARKER_DOCUMENT_ID, revision = 1) {
  if (!isEngram0xyVersion(pin.ref)) throw new Error("Current Sheet templates require an exact profile triple");
  return { ...markerSchema(pin, documentId), format: "engram.sheet-diagram/0.2.0",
    schemaVersion: "0.2.0", revision, profileRefs: [`${pin.metamodel}@${pin.ref}`] } as const;
}

/** Reuse the authored example cells and issue their marker from the current profile pin. */
export function currentExampleRows(rows: readonly (readonly string[])[], pin: MarkerPin) {
  return rows.map(row => {
    if (row[0] !== "meta" || row[1] !== "engram.diagram") return [...row];
    const parsed = parseYamlCell(row[2] ?? "");
    if (!parsed.ok || typeof parsed.value.documentId !== "string" || typeof parsed.value.revision !== "number")
      throw new Error("Invalid Sheet documentation example marker");
    return [row[0], row[1], stringifyYamlCell(markerSchema0xy(pin, parsed.value.documentId, parsed.value.revision)), ...row.slice(3)];
  });
}
