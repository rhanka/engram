// Independent literals for the O2 route, admission and O4 emission checks.
export const hint = "http://www.opengroup.org/xsd/archimate/3.0/ archimate3_Diagram.xsd";
const org = '<organizations><item><label>ALPHA</label><item identifierRef="a"/></item></organizations>';
const view = (children = "") => `<views><diagrams><view identifier="d" xsi:type="Diagram"><name>BETA</name>${children}</view></diagrams></views>`;
const nodes = '<node identifier="n" elementRef="a" xsi:type="Element" x="10" y="20" w="100" h="40"/>';
const connection = (body = "") => view(nodes + `<connection identifier="c" source="n" target="n" relationshipRef="r" xsi:type="Relationship">${body}</connection>`);
const colors = connection('<style><fillColor r="1" g="2" b="3"/><lineColor r="4" g="5" b="6"/></style>');
export const body = '<elements><element identifier="a" xsi:type="Node"><name>ALPHA</name></element></elements>'
  + '<relationships><relationship identifier="r" xsi:type="Serving" source="a" target="a"/></relationships>' + org + colors;
export const rows: readonly (readonly [string, string, string, string, string])[] = [
  ["oef-model-schema-location", "typed-property", "document.schemaLocation", hint, ""],
  ["oef-organizations", "typed-property", "document.organizations", "", org],
  ["oef-item", "typed-property", "document.organizations.items", "", org],
  ["oef-label", "typed-property", "document.organizations.label", "ALPHA", org],
  ["oef-item-ref", "typed-property", "document.organizations.reference", "a", org],
  ["oef-views", "projected", "views", "", view()],
  ["oef-view", "projected", "views", "", view()],
  ["oef-view-identifier", "projected", "views#id", "d", view()],
  ["oef-view-type", "projected", "views", "Diagram", view()],
  ["oef-view-Diagram", "projected", "views", "Diagram", view()],
  ["oef-node-type", "projected", "occurrences", "Element", view(nodes)],
  ["oef-node-Element", "projected", "occurrences", "Element", view(nodes)],
  ["oef-node-x", "projected", "placement.box.x", "10", view(nodes)],
  ["oef-node-y", "projected", "placement.box.y", "20", view(nodes)],
  ["oef-node-w", "projected", "placement.box.width", "100", view(nodes)],
  ["oef-node-h", "projected", "placement.box.height", "40", view(nodes)],
  ["oef-connection-type", "projected", "edges", "Relationship", connection()],
  ["oef-connection-Relationship", "projected", "edges", "Relationship", connection()],
  ["oef-fillColor", "typed-property", "geometry.style.fillColor", "", colors],
  ["oef-fillColor-r", "typed-property", "geometry.style.fillColor.r", "1", colors],
  ["oef-fillColor-g", "typed-property", "geometry.style.fillColor.g", "2", colors],
  ["oef-fillColor-b", "typed-property", "geometry.style.fillColor.b", "3", colors],
  ["oef-lineColor", "typed-property", "geometry.style.lineColor", "", colors],
  ["oef-lineColor-r", "typed-property", "geometry.style.lineColor.r", "4", colors],
  ["oef-lineColor-g", "typed-property", "geometry.style.lineColor.g", "5", colors],
  ["oef-lineColor-b", "typed-property", "geometry.style.lineColor.b", "6", colors],
];
export const ids = rows.map(([id]) => id);
