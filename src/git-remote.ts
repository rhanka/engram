import { createHash } from "node:crypto";
import { isIPv6 } from "node:net";

export interface GitRemote {
  protocol: string;
  host: string;
  pathname: string;
  safeUrl: string;
}

const helperPrefix = /^(?:[a-z\d_.+-]+::)+/i;
const schemePrefix = /^[a-z][a-z\d+.-]*:\/\//i;
/** An `@`, also percent-encoded any number of times. */
const userinfoEnd = /@|%(?:25)*40/i;
const hostPort = /^(\[[\da-f:.]+\]|[a-z\d_.-]+)(?::(\d+))?$/i;

function decodeAuthority(authority: string): string {
  // Only ASCII can occur in an accepted host or port. Decode one layer.
  return authority.replace(/%([\da-f]{2})/gi, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)));
}

function validHost(authority: string, allowPort: boolean): boolean {
  const match = hostPort.exec(authority);
  if (!match) return false;
  const [, host = "", port] = match;
  return (!port || (allowPort && Number(port) <= 65535))
    && (!host.startsWith("[") || isIPv6(host.slice(1, -1)));
}

function parseRemote(remote: string, wrapped: boolean): GitRemote | undefined {
  if (/[\\\x00-\x1f\x7f]/.test(remote)) return undefined;

  const scheme = schemePrefix.exec(remote)?.[0];
  if (scheme) {
    const protocol = scheme.slice(0, -2).toLowerCase();
    const location = remote.slice(scheme.length);
    const slash = location.indexOf("/");
    const authority = decodeAuthority(slash === -1 ? location : location.slice(0, slash));
    const host = authority.slice(authority.lastIndexOf("@") + 1);
    const pathname = slash === -1 ? "/" : location.slice(slash);
    if (!(protocol === "file:" && !authority) && !validHost(host, true)) return undefined;
    return { protocol, host, pathname, safeUrl: `${protocol}//${host}${pathname}` };
  }
  if (remote.includes("://")) return undefined;

  // A colon is a separator only when preceded by an allow-listed host.
  // Track explicit userinfo separately from bare hosts so passwords can contain colons and slashes.
  let authorityStart = 0;
  let encodedLayers = false;
  let bare: GitRemote | undefined;
  let explicit: GitRemote | undefined;
  for (const delimiter of remote.matchAll(/@|%(?:25)*40|:/gi)) {
    const index = delimiter.index ?? 0;
    if (delimiter[0] !== ":") {
      authorityStart = index + delimiter[0].length;
      encodedLayers = delimiter[0].length > 3;
      continue;
    }

    const host = decodeAuthority(remote.slice(authorityStart, index));
    if (!validHost(host, false)) continue;
    const pathname = remote.slice(index + 1);
    if (!pathname) continue;
    const parsed = { protocol: "scp", host, pathname, safeUrl: `${host}:${pathname}` };
    if (authorityStart === 0) {
      bare = parsed;
    } else {
      // Multiple valid boundaries are ambiguous: a path can itself contain @host:.
      if (explicit || encodedLayers) return undefined;
      explicit = parsed;
    }
  }

  // Without a scheme, an "@" in the first folder can belong to a password.
  if (explicit && userinfoEnd.test(explicit.pathname.split("/", 1)[0] ?? "")) return undefined;

  // An opaque helper payload or schemeless credential string can resemble bare SCP.
  return explicit ?? (wrapped || authorityStart > 0 ? undefined : bare);
}

/** Inspect a remote without exposing values outside the accepted host/path fields. */
export function inspectGitRemote(remoteUrl: string): { remote?: GitRemote; identity: string } {
  const trimmed = remoteUrl.trim();
  const unwrapped = trimmed.replace(helperPrefix, "");
  let [location = ""] = unwrapped.split(/[?#]/, 1);
  // An "@" after "?" or "#" can end a password that holds this mark: what stands before
  // the mark is then a piece of the password. In a URL, the first "/" ends the host, so
  // this is possible only before it.
  const urlScheme = schemePrefix.exec(unwrapped)?.[0];
  const hostIsComplete = urlScheme !== undefined && location.slice(urlScheme.length).includes("/");
  const cutPassword = !hostIsComplete && userinfoEnd.test(unwrapped.slice(location.length));
  if (cutPassword) location = unwrapped;
  const remote = cutPassword ? undefined : parseRemote(location, unwrapped !== trimmed);
  if (remote) {
    const github = githubRepoFromGitRemote(remote);
    if (github) return { remote, identity: `github.com/${github}` };

    const path = remote.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
    const normalizedPath = remote.protocol === "scp" ? path.replace(/:/g, "/") : path;
    if (remote.host && normalizedPath) return { remote, identity: `${remote.host}/${normalizedPath}` };
  }

  const scheme = schemePrefix.exec(location)?.[0];
  const address = scheme ? location.slice(scheme.length) : location;
  const withoutUserinfo = address.replace(/^.*(?:@|%(?:25)*40)/is, "").replace(/[?#].*$/s, "");
  const normalized = remote?.safeUrl ?? (scheme?.toLowerCase() ?? "") + withoutUserinfo;
  const hash = createHash("sha256").update(normalized).digest("hex");
  return { remote, identity: `remote/${hash}` };
}

export function githubRepoFromGitRemote(remote: GitRemote): string | undefined {
  if (remote.host.toLowerCase() !== "github.com") return undefined;
  if (remote.protocol !== "https:" && remote.protocol !== "ssh:" && remote.protocol !== "scp") {
    return undefined;
  }
  const path = remote.pathname.replace(/^\//, "").replace(/\.git$/i, "");
  return /^[^/\s]+\/[^/\s]+$/.test(path) ? path : undefined;
}
