import { canonicalJsonBytes, type SheetTab } from "@sentropic/engram/sheet-ontology";

const tab: SheetTab = { name: "Example", rows: [] };
export const bytes: string = canonicalJsonBytes(tab);
