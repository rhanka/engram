import sheet = require("@sentropic/engram/sheet-ontology");

const tab: sheet.SheetTab = { name: "Example", rows: [] };
export const bytes: string = sheet.canonicalJsonBytes(tab);
