// @ts-check
// The creation types the EA mock accepts and the base types it stores for them.
// Element.Type (UML base) and MetaType of an ArchiMate3 element, as EA 17.1 was MEASURED to store them (imports of
// 2026-12-12 and 2026-12-13; the fourteen types of the V8 view sets, 2026-12-15): exactly the values of the
// runtime's MEASURED_ELEMENT. Stereotype ArchiMate_<X>, FQStereotype ArchiMate3::ArchiMate_<X>, MetaType <X> (the concept name).
export const MEASURED_ELEMENTS = {
  Grouping: "Boundary", BusinessObject: "Class", DataObject: "Class", Gap: "Class", Assessment: "Class", Principle: "Class",
  Constraint: "Class", Contract: "Class", ApplicationComponent: "Component", ApplicationFunction: "Activity",
  ApplicationInterface: "Interface", Plateau: "Class", WorkPackage: "Class", Deliverable: "Class", ImplementationEvent: "Activity",
  BusinessProcess: "Activity", BusinessFunction: "Activity", BusinessService: "Activity", ValueStream: "Activity",
  BusinessInterface: "Interface", BusinessActor: "Class", BusinessRole: "Class", BusinessCollaboration: "Class", Capability: "Class",
  Value: "Class", Driver: "Class", Stakeholder: "Class", Goal: "Class", Outcome: "Class",
};
// UNMEASURED element creation types: accepted by the mock, stored as a Class with MetaType <X> (assumed, not run on EA
// 17.1). Representation only, outside the contract (the generator refuses it).
export const UNMEASURED_ELEMENTS = ["Representation"];
export const ARCHIMATE_ELEMENTS = { ...MEASURED_ELEMENTS, ...Object.fromEntries(UNMEASURED_ELEMENTS.map((n) => [n, "Class"])) };
// Connector.Type (UML base) of an ArchiMate3 connector. MEASURED on EA 17.1 (2026-12-12; serving and triggering
// 2026-12-13; influence and assignment by V8, 2026-12-15), exactly the values of the runtime's MEASURED_CONNECTOR: all eleven.
// MetaType <X> (the concept name) for all of them.
export const ARCHIMATE_CONNECTORS = {
  Association: "Association", Realization: "Dependency", Specialization: "Generalization", Access: "Dependency", Flow: "ControlFlow",
  Composition: "Association", Aggregation: "Association",
  Serving: "Association", Triggering: "ControlFlow", Influence: "ControlFlow", Assignment: "Association",
};
// StereotypeEx is not measured: the mock gives the short stereotype.
export const ELEMENT_TYPES = new Set(["Class", "Note", "Table", ...Object.keys(ARCHIMATE_ELEMENTS).map((n) => `ArchiMate3::ArchiMate_${n}`)]);
export const CONNECTOR_TYPES = new Set(["Association", "Aggregation", "Realisation", "Generalization", "Dependency", "NoteLink", ...Object.keys(ARCHIMATE_CONNECTORS).map((n) => `ArchiMate3::ArchiMate_${n}`)]);
export const MDG_DIAGRAMS = new Set(["ArchiMate3::Business", "Extended::Data Modeling"]);
export const KINDS = ["packages", "packageTags", "elements", "attributes", "tags", "connectors", "diagrams", "diagramObjects", "diagramLinks"];

/** The base types the mock stores for the ArchiMate3 types: element and connector, measured and unmeasured (tests). */
export const MOCK_ARCHIMATE = Object.freeze({ measuredElements: MEASURED_ELEMENTS, unmeasuredElements: UNMEASURED_ELEMENTS, connectors: ARCHIMATE_CONNECTORS });
