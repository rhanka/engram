// EA 17.1 XMI 2.5.1. Exact parent paths distinguish e.g. a sheet, a
// diagram occurrence and a profile declaration. Attribute sets are unions
// across the four export and re-export inventories. EA also embeds style keys inside values.
import { deepFreeze } from "../check-internal.js";

const fields: Record<string, readonly string[]> = {};
function add(parent: string, children: Record<string, string>) {
  for (const [name, attrs] of Object.entries(children)) fields[parent ? parent + "/" + name : name] = attrs.split(" ").filter(Boolean);
}
add("", {
  "Data_Warehouse_Architecture:data_asset": "Data_Form __EAStereoName base_Class", "EAUML:FK": "base_Property",
  "EAUML:PK": "base_Property", "thecustomprofile:FK": "base_Property", "thecustomprofile:PK": "base_Property",
  "thecustomprofile:engram_entry": "base_Package engram_entry", "thecustomprofile:engram_fingerprint": "base_Package engram_fingerprint",
  "thecustomprofile:engram_id": "base_Class engram_id base_Interface", "thecustomprofile:entity": "base_Class",
  "uml:Model": "name xmi:type", "xmi:Documentation": "exporter exporterID exporterVersion", "xmi:Extension": "extender extenderID",
  "xmi:XMI": ""
});
add("uml:Model", {"packagedElement": "name xmi:id xmi:type", "profileApplication": "xmi:id xmi:type", "umldi:Diagram": "isFrame modelElement xmi:id xmi:type"});
add("uml:Model/packagedElement", {"edge": "name source target xmi:id xmi:type", "packagedElement": "name xmi:id xmi:type client supplier isIndirectlyInstantiated isAbstract"});
add("uml:Model/packagedElement/packagedElement", {
  "generalization": "general isSubstitutable xmi:id xmi:type", "memberEnd": "xmi:idref", "ownedAttribute": "association isReadOnly xmi:id xmi:type name",
  "ownedEnd": "association isReadOnly xmi:id xmi:type"
});
add("uml:Model/packagedElement/packagedElement/ownedAttribute", {"lowerValue": "value xmi:id xmi:type", "type": "xmi:idref", "upperValue": "value xmi:id xmi:type"});
add("uml:Model/packagedElement/packagedElement/ownedEnd", {"lowerValue": "value xmi:id xmi:type", "type": "xmi:idref", "upperValue": "value xmi:id xmi:type"});
add("uml:Model/profileApplication", {"appliedProfile": "href xmi:type"});
add("uml:Model/umldi:Diagram", {"ownedElement": "modelElement xmi:id xmi:type source target"});
add("uml:Model/umldi:Diagram/ownedElement", {"bounds": "height width x xmi:id xmi:type y", "ownedElement": "text xmi:id xmi:type modelElement", "waypoint": "x xmi:id xmi:type y"});
add("uml:Model/umldi:Diagram/ownedElement/ownedElement", {"bounds": "height width x xmi:id xmi:type y"});
add("xmi:Extension", {"connectors": "", "diagrams": "", "elements": "", "primitivetypes": "", "profiles": ""});
add("xmi:Extension/connectors", {"connector": "name xmi:idref"});
add("xmi:Extension/connectors/connector", {
  "appearance": "headStyle lineStyle linecolor linemode linewidth seqno", "documentation": "value",
  "extendedProperties": "conditional virtualInheritance", "labels": "mb mt rt lb rb", "model": "ea_localid", "modifiers": "isLeaf isRoot",
  "parameterSubstitutions": "", "properties": "direction ea_type stereotype", "source": "xmi:idref",
  "style": "", "tags": "", "target": "xmi:idref", "xrefs": "CLT DES FQName NAM Name PAR SUP TYP VIS XID XREFPROP value"
});
for (const end of ["source", "target"]) add("xmi:Extension/connectors/connector/" + end, {
  "constraints": "", "documentation": "", "model": "ea_localid name type", "modifiers": "isNavigable isOrdered",
  "role": "visibility", "style": "Navigable Owned value", "tags": "", "type": "aggregation multiplicity",
  "xrefs": ""
});
add("xmi:Extension/connectors/connector/tags", {"tag": "name value xmi:id"});
add("xmi:Extension/diagrams", {"diagram": "xmi:id"});
add("xmi:Extension/diagrams/diagram", {
  "elements": "", "extendedProperties": "", "matrixitems": "clrLine kanbanactive locked matrixactive swimlanesactive value width",
  "model": "localID owner package tpos", "project": "created modified version", "properties": "name type",
  "style1": "AdvancedConnectorProps AdvancedElementProps AdvancedFeatureProps AllDockable Border CollabNums ConnectorNotation DocSize.cx DocSize.cy ExplicitNavigability HideAtts HideElemStereo HideOps HideParents HideProps HideRelationships HideStereo HighlightForeign Locked OpParams Orientation PPgs.cx PPgs.cy PackageContents PaperSize PrintPageHeadFoot SPT ScalePrintImage SequenceNotes ShowAsList ShowCons ShowDetails ShowIcons ShowMaint ShowNotes ShowOpRetType ShowPrivate ShowProtected ShowPublic ShowReqs ShowShape ShowTags ShowTests SuppConnectorLabels SuppressBrackets UseAlias VisibleAttributeDetail Zoom m_bElementClassifier value",
  "style2": "AdvancedConnectorProps AdvancedElementProps AdvancedFeatureProps AttPkg DocAll ExcludeRTF HideQuals KanbanActive MDGDgm MatrixActive MatrixLineClr MatrixLineWidth MatrixLocked PrintPageHeadFoot SPT STBLDgm SaveTag ShowAsList ShowMaint ShowNotes ShowOpRetType ShowTests SuppConnectorLabels SuppressBrackets SuppressFOC SuppressedCompartments SwimlanesActive TConnectorNotation TExplicitNavigability Theme VisibleAttributeDetail m_bElementClassifier value", "swimlanes": "SwimlaneFont bold bro bw cls color fcol hh hl hli inbar lfWidth lfpf locked names ofCol orientation tcol ufCol ufh value width",
  "xrefs": ""
});
add("xmi:Extension/diagrams/diagram/elements", {"element": "Bottom DUID Left Right Top geometry seqno style subject UCRect EX EY Hidden Path SX SY"});
add("xmi:Extension/elements", {"element": "name scope xmi:idref xmi:type"});
add("xmi:Extension/elements/element", {
  "attributes": "", "code": "gentype", "extendedProperties": "package_name tagged", "flags": "batchload batchsave iscontrolled isprotected logxml usedtd",
  "links": "", "model": "ea_eleType ea_localid package package2 tpos", "packageproperties": "tpos", "paths": "",
  "project": "author complexity created modified phase status version", "properties": "documentation isSpecification nType sType scope stereotype isAbstract isActive isLeaf isRoot",
  "style": "BackColor BorderColor BorderStyle BorderWidth FontColor HSwimLanes VSwimLanes appearance",
  "tags": "", "times": "created lastloaddate lastsavedate modified", "xrefs": "CLT DES FQName NAM NAME Name PAR PRMT PROP SUP TYP TYPE VALU VIS XID XREFPROP value GUID"
});
add("xmi:Extension/elements/element/attributes", {"attribute": "name scope xmi:idref"});
add("xmi:Extension/elements/element/attributes/attribute", {
  "bounds": "lower upper", "containment": "containment position", "coords": "ordered scale", "documentation": "value",
  "initial": "", "model": "ea_guid ea_localid", "options": "", "properties": "changeability collection derived duplicates length precision static type",
  "stereotype": "stereotype", "style": "", "styleex": "", "tags": "", "xrefs": "CLT DES NAM NAME PAR PRMT PROP SUP TYP TYPE VALU VIS XID XREFPROP value GUID Name FQName"
});
add("xmi:Extension/elements/element/links", {"Association": "end start xmi:id", "ControlFlow": "end start xmi:id", "Dependency": "end start xmi:id", "Generalization": "end start xmi:id"});
add("xmi:Extension/elements/element/tags", {"tag": "modelElement name value xmi:id"});
add("xmi:Extension/primitivetypes", {"packagedElement": "name xmi:id xmi:type"});
add("xmi:Extension/primitivetypes/packagedElement", {"packagedElement": "name xmi:id xmi:type"});
add("xmi:Extension/primitivetypes/packagedElement/packagedElement", {"packagedElement": "name xmi:id xmi:type"});
add("xmi:Extension/primitivetypes/packagedElement/packagedElement/packagedElement", {"generalization": "xmi:id xmi:type"});
add("xmi:Extension/primitivetypes/packagedElement/packagedElement/packagedElement/generalization", {"general": "href"});
add("xmi:Extension/profiles", {"uml:Profile": "metamodelReference name nsPrefix xmi:id"});
add("xmi:Extension/profiles/uml:Profile", {"ownedComment": "annotatedElement xmi:id xmi:type", "packageImport": "xmi:id", "packagedElement": "name xmi:id xmi:type memberEnd"});
add("xmi:Extension/profiles/uml:Profile/ownedComment", {"body": ""});
add("xmi:Extension/profiles/uml:Profile/packageImport", {"importedPackage": "href"});
add("xmi:Extension/profiles/uml:Profile/packagedElement", {
  "generalization": "general xmi:id xmi:type", "ownedAttribute": "association name xmi:id xmi:type",
  "ownedEnd": "isComposite lower memberEnd name type upper xmi:id xmi:type"
});
add("xmi:Extension/profiles/uml:Profile/packagedElement/ownedAttribute", {"type": "href"});
export const EA_ARCHI_BASES = deepFreeze({
  base_Dependency: "Access Realization",
  base_Association: "Aggregation Assignment Association Composition Serving",
  base_Component: "ApplicationComponent",
  base_Activity: "ApplicationFunction BusinessFunction BusinessProcess BusinessService ImplementationEvent ValueStream",
  base_Interface: "ApplicationInterface BusinessInterface",
  base_Class: "Assessment BusinessActor BusinessCollaboration BusinessObject BusinessRole Capability Constraint Contract DataObject Deliverable Driver Gap Goal Grouping Outcome Plateau Principle Stakeholder Value WorkPackage",
  base_ControlFlow: "Flow Influence Triggering",
  base_Generalization: "Specialization",
});
for (const [base, names] of Object.entries(EA_ARCHI_BASES)) {
  for (const name of names.split(" ")) fields["ArchiMate3:ArchiMate_" + name] = [base];
}
export const EA_FIELDS = deepFreeze(fields);
