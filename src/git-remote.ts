import { isIPv6 } from "node:net";

export interface GitRemote {
  protocol: string;
  host: string;
  pathname: string;
  safeUrl: string;
}

/** Parse a Git remote for identification and display without credentials. */
export function parseGitRemote(remoteUrl: string): GitRemote | undefined {
  const remote = remoteUrl.trim();

  // A remote helper or malformed URL must never fall through to SCP parsing.
  if (/^[a-z\d][a-z\d+.-]*::/i.test(remote)) return undefined;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(remote)) {
    if (remote.includes("\\")) return undefined;
    try {
      const url = new URL(remote);
      if ((!url.hostname && url.protocol !== "file:") || url.hostname.includes("%")) return undefined;
      url.username = "";
      url.password = "";
      url.search = "";
      url.hash = "";
      return { protocol: url.protocol, host: url.host, pathname: url.pathname, safeUrl: url.href };
    } catch {
      return undefined;
    }
  }
  if (remote.includes("://") || /^(?:file|https?|ftps?|ssh|git(?:\+[a-z\d+.-]+)?):/i.test(remote)) {
    return undefined;
  }

  // The first slash bounds the SCP authority. An @ later in the path is literal.
  const beforeSlash = remote.split("/", 1)[0] ?? "";
  const location = remote.slice(beforeSlash.lastIndexOf("@") + 1);
  const match = /^(\[[\da-f:.]+\]|[a-z\d_.-]+):(.+)$/i.exec(location);
  if (!match) return undefined;
  const [, host = "", pathname = ""] = match;
  // Encoded delimiters before the first slash can be malformed userinfo.
  if (/%(?:25)*(?:40|3a)/i.test(pathname.split("/", 1)[0] ?? "")) return undefined;
  if (host.startsWith("[") && !isIPv6(host.slice(1, -1))) return undefined;
  return { protocol: "scp", host, pathname, safeUrl: location };
}

export function githubRepoFromGitRemote(remote: GitRemote): string | undefined {
  if (remote.host.toLowerCase() !== "github.com") return undefined;
  if (remote.protocol !== "https:" && remote.protocol !== "ssh:" && remote.protocol !== "scp") {
    return undefined;
  }
  const path = remote.pathname.replace(/^\//, "").replace(/\.git$/i, "");
  return /^[^/\s]+\/[^/\s]+$/.test(path) ? path : undefined;
}
