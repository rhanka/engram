// L08c fix r3 (M1): the door predicates, on normalized specifiers. `node:net`, `net` and
// `dns/promises` name the same door; the mesh host is recognized by target path whatever
// the extension and however the relative path is spelled; the optional peer is recognized
// with or without a subpath. Split from eval-module-scan.ts to keep every helper file
// under the 150 counted-line ceiling.
import { posix } from "node:path";

/** The process and network builtins that may not appear anywhere in the offline surface. */
const DOOR_BUILTINS: ReadonlySet<string> = new Set([
  "child_process", "cluster", "worker_threads", "dns", "net", "tls", "http", "https", "http2", "dgram",
]);

/** The host module the judge reaches through exactly one lazy door. */
const MESH_HOST_TARGET = "src/scrap/mesh-host.ts";
const MESH_PACKAGE = "@sentropic/llm-mesh";

/** The bare process or network builtin a specifier names — `node:net`, `net` and `dns/promises` all normalize. */
export function doorBuiltinOf(specifier: string | null): string | null {
  if (specifier === null) {
    return null;
  }
  const bare = specifier.startsWith("node:") ? specifier.slice("node:".length) : specifier;
  const head = bare.split("/")[0] ?? bare;
  return DOOR_BUILTINS.has(head) ? head : null;
}

/** True when a specifier names the mesh host, whatever the extension and however it is spelled. */
export function isMeshHostSpecifier(relPath: string, specifier: string | null): boolean {
  if (specifier === null) {
    return false;
  }
  const bare = specifier.replace(/\.(?:js|ts)$/, "");
  if (/(?:^|\/)scrap\/mesh-host$/.test(bare)) {
    return true;
  }
  if (!specifier.startsWith(".")) {
    return false;
  }
  return posix.normalize(posix.join(posix.dirname(relPath), `${bare}.ts`)) === MESH_HOST_TARGET;
}

/** True when a specifier names the optional mesh peer, with or without a subpath. */
export const isMeshPackageSpecifier = (specifier: string | null): boolean =>
  specifier === MESH_PACKAGE || (specifier ?? "").startsWith(`${MESH_PACKAGE}/`);
