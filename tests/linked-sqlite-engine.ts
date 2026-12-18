// node:sqlite exists from Node 22.5; the package still supports Node 20, where these suites skip.
import { isBuiltin } from "node:module";

type Sqlite = typeof import("node:sqlite");
const engine: Sqlite | undefined = isBuiltin("node:sqlite") ? await import("node:sqlite") : undefined;

export const hasNodeSqlite = engine !== undefined;
export const DatabaseSync = engine?.DatabaseSync as Sqlite["DatabaseSync"];
export const StatementSync = engine?.StatementSync as Sqlite["StatementSync"];
