// CA5 (§A0.2 "Capture unchanged"): the public entry of the citation-validator. A record carrying `sourceKind` belongs to
// no bundle and no capture, so the door it uses is a citation set — no entity to wrap the record in, no plain-text
// capture to fake for a source that is a deck or a workbook.
export { parseCitationSet } from "./schemas.js";
export type { CitationSetCollection, CitationSetRefusal } from "./schemas.js";
export type { CitationGroundingStatus, CitationLocator, CitationRecord } from "./types.js";
