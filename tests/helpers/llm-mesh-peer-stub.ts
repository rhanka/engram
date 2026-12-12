// Test-only stand-in for the two @sentropic/llm-mesh subpath exports that a
// stale local install (0.1.0) does not publish (see vitest.config.ts and
// REPORT-fixr1-L08b.md). Loaded only when the installed peer lacks them, and
// only ever reached through src/scrap/mesh-host.ts's lazy default loader, which
// every judge test replaces with fixture runtime modules. Nothing here is
// imported by production code or by a pinned-install run.
export {};
