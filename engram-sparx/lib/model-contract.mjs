// @ts-check
// The vocabulary of the engram-sparx-model/1 contract: format, element, connector and diagram types, id and fingerprint forms.
import { readFileSync } from "node:fs";

export const FORMAT = "engram-sparx-model/1";
// Which ArchiMate relationship may link two ArchiMate element types: a lookup table derived from Archi's ArchiMate 3.2
// relationship matrix, pinned by commit and SHA-256 (its "source" member; tools/archimate32-relations.mjs makes it).
export const ARCHIMATE_RELATIONS = JSON.parse(readFileSync(new URL("./archimate32-relations.json", import.meta.url), "utf8"));
export const ELEMENT_TYPES = [...ARCHIMATE_RELATIONS.elements, "Entity", "Note"];
// Relationships that exist between ArchiMate elements only (no plain UML counterpart in this loader).
// Influence: added for the V8 view sets (2026-12-15), EXPERIMENTAL; created and read back on EA 17.1 (V8, 2026-12-15).
export const ARCHIMATE_ONLY = ["Flow", "Access", "Serving", "Triggering", "Assignment", "Influence"];
export const CONNECTOR_TYPES = ["Association", "Realization", "Aggregation", "Composition", "Specialization", "Relationship", ...ARCHIMATE_ONLY];
export const ACCESS_MODES = ["read", "write", "readwrite"];
export const DIAGRAM_KINDS = ["archimate", "erd"];
export const ARCHIMATE = new Set(ARCHIMATE_RELATIONS.elements);
// How a model's objects that no referenced entry provides are owned (root.ownership): absent, each by the entry that
// defines it (created here on its behalf when that entry is not referenced); "model", by the model itself.
export const OWNERSHIPS = ["model"];
export const WITH_CARDINALITY = new Set(["Association", "Relationship"]);

export const ENTRY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const FINGERPRINT = /^sha256:[0-9a-f]{64}$/;

/** Longest tagged value EA stores in the value column; longer ones go to a memo the loader does not use. */
export const TAG_MAX = 255;
