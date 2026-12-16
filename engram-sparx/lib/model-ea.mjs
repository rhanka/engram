// @ts-check
// The EA creation types of the model's elements and connectors, and the ArchiMate 3.2 relationship rule.
import { ARCHIMATE, ARCHIMATE_ONLY, ARCHIMATE_RELATIONS } from "./model-contract.mjs";

/**
 * Whether a type is an ArchiMate element type of this loader.
 * @type {(type: string) => boolean}
 */
export const isArchimate = (type) => ARCHIMATE.has(type);

/**
 * EA element creation type. erdStyle: "entity" (Class + stereotype entity) or "table" (EA Data Modeling table).
 * @param {string} type
 * @param {string} [erdStyle]
 * @returns {any}
 */
export function eaElement(type, erdStyle = "entity") {
  if (isArchimate(type)) return { eaType: `ArchiMate3::ArchiMate_${type}`, stereotype: "", base: "Class", profile: "ArchiMate3", profileStereotype: `ArchiMate_${type}` };
  if (type === "Note") return { eaType: "Note", stereotype: "", base: "Note" };
  return erdStyle === "table"
    ? { eaType: "Table", stereotype: "", base: "Class", columnFlags: true, plainStereotype: "table" }
    : { eaType: "Class", stereotype: "entity", base: "Class", plainStereotype: "entity" };
}

const UML_CONNECTOR = {
  Association: { eaType: "Association" }, Relationship: { eaType: "Association" }, Realization: { eaType: "Realisation" },
  Specialization: { eaType: "Generalization" },
  // The contract puts the whole at the source; a UML association end carries the diamond (1 shared, 2 composite).
  Aggregation: { eaType: "Association", srcAgg: 1 }, Composition: { eaType: "Association", srcAgg: 2 },
};
// Connector.Type EA reports for an ArchiMate3 stereotyped connector (its UML base), as PLAN data: the candidates
// listed before the measurement, kept so that the sets already imported keep their identity. For the types measured on
// EA 17.1 (all eleven since V8, 2026-12-15: association, realization, specialization, access, flow, composition, aggregation,
// serving, triggering, assignment, influence) the runtime checks the measured base and MetaType only (MEASURED_CONNECTOR in
// runtime/builder-runtime.js); these lists apply to a type not in that table.
const ARCHIMATE_BASE = {
  Association: ["Association"], Realization: ["Realisation"], Specialization: ["Generalization"],
  Aggregation: ["Association", "Aggregation"], Composition: ["Association", "Aggregation"],
  // Assumed before the measurement for serving and triggering (measured since 2026-12-13) and assignment (measured by V8,
  // 2026-12-15): every documented candidate was accepted; the stereotype, short and qualified, identifies the relationship.
  Flow: ["Dependency", "ControlFlow", "InformationFlow"], Triggering: ["Dependency", "ControlFlow"],
  Access: ["Dependency", "Association"], Serving: ["Dependency"], Assignment: ["Dependency", "Association"],
  // Added for the V8 view sets (2026-12-15), assumed then (measured ControlFlow by V8, 2026-12-15).
  Influence: ["Dependency"],
};

/**
 * Why an ArchiMate relationship between two ArchiMate element types is not allowed, or "" when it is: a lookup in
 * the ArchiMate 3.2 table (ARCHIMATE_RELATIONS), no rule of thumb. "Relationship" is an association.
 * @param {string} type
 * @param {string} sourceType
 * @param {string} targetType
 * @returns {string}
 */
export function archimateRule(type, sourceType, targetType) {
  const t = type === "Relationship" ? "Association" : type;
  const row = ARCHIMATE_RELATIONS.allowed[sourceType]?.[targetType];
  if (!row || !ARCHIMATE_RELATIONS.relations.includes(t)) throw new Error(`archimateRule: ${type} from ${sourceType} to ${targetType} is outside the ArchiMate 3.2 table of this loader`);
  return row.includes(t) ? "" : `ArchiMate 3.2 does not allow ${type} from ${sourceType} to ${targetType} (relationship table derived from ${ARCHIMATE_RELATIONS.source.project} ${ARCHIMATE_RELATIONS.source.tag})`;
}

/**
 * EA connector creation type: ArchiMate3 stereotypes between ArchiMate elements, plain UML as soon as an entity is involved.
 * @param {string} type
 * @param {string} sourceType
 * @param {string} targetType
 * @returns {any}
 */
export function eaConnector(type, sourceType, targetType) {
  // eaBase: the Connector.Type values the repository may report for it (read-back and preflight of a referenced link).
  // An ArchiMate-only relationship needs two ArchiMate elements, a note included: checked before a note link is made.
  if (ARCHIMATE_ONLY.includes(type) && !(isArchimate(sourceType) && isArchimate(targetType))) throw new Error(`${type} exists between ArchiMate elements only, not between ${sourceType} and ${targetType}`);
  if (sourceType === "Note" || targetType === "Note") return { eaType: "NoteLink", srcAgg: 0, eaBase: ["NoteLink"] };
  if (isArchimate(sourceType) && isArchimate(targetType)) {
    const t = type === "Relationship" ? "Association" : type;
    const refused = archimateRule(type, sourceType, targetType);
    if (refused) throw new Error(refused);
    return { eaType: `ArchiMate3::ArchiMate_${t}`, srcAgg: 0, profile: "ArchiMate3", profileStereotype: `ArchiMate_${t}`, eaBase: ARCHIMATE_BASE[t] };
  }
  return { srcAgg: 0, ...UML_CONNECTOR[type], eaBase: [UML_CONNECTOR[type].eaType] };
}
