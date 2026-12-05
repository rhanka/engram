import { projectHtmlSnapshot, type HtmlSnapshotProjection } from "../scrap/html-snapshot.js";
export type { HtmlSnapshotProjection };
export const ALLOWED_HTML_ATTRS = ["colspan", "rowspan", "headers", "scope", "lang", "dir", "data-inert-link"] as const;
export const HTML_PLAIN_TEXT_PROJECTION = { name: "engram.html.plainText", version: "1" } as const;
export const HTML_SANITIZED_PROJECTION = { name: "engram.html.sanitized", version: "1" } as const;
const ENCODER = new TextEncoder();
export const sanitizeHtml = (input: Uint8Array | string): HtmlSnapshotProjection => projectHtmlSnapshot(input instanceof Uint8Array ? input : ENCODER.encode(input));
