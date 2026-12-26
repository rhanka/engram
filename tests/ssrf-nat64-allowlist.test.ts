/** IP classification checks the embedded IPv4 address in NAT64 and IPv4-mapped IPv6. */
import { describe, expect, it, vi, afterEach } from "vitest";
import { validateUrl } from "../src/security.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("validateUrl NAT64 / IPv4-mapped IPv6 unwrap", () => {
  it("accepts a NAT64 address embedding a public IPv4 (64:ff9b::8.8.8.8)", async () => {
    // 64:ff9b::8.8.8.8 == 64:ff9b::0808:0808
    await expect(validateUrl("http://[64:ff9b::0808:0808]/")).resolves.toBeTruthy();
  });

  it("rejects a NAT64 address embedding a private IPv4 (64:ff9b::127.0.0.1)", async () => {
    // 64:ff9b::127.0.0.1 == 64:ff9b::7f00:1
    await expect(validateUrl("http://[64:ff9b::7f00:1]/")).rejects.toThrow(/Blocked private\/internal IP/);
  });

  it("rejects a NAT64 address embedding 10.0.0.1 (private IPv4)", async () => {
    // 64:ff9b::10.0.0.1 == 64:ff9b::0a00:1
    await expect(validateUrl("http://[64:ff9b::a00:1]/")).rejects.toThrow(/Blocked private\/internal IP/);
  });

  it("accepts an IPv4-mapped IPv6 with a public embedded IPv4 (::ffff:8.8.8.8)", async () => {
    // ::ffff:8.8.8.8 == ::ffff:0808:0808
    await expect(validateUrl("http://[::ffff:0808:0808]/")).resolves.toBeTruthy();
  });

  it("rejects an IPv4-mapped IPv6 with a loopback embedded IPv4 (::ffff:127.0.0.1)", async () => {
    // ::ffff:127.0.0.1 == ::ffff:7f00:1
    await expect(validateUrl("http://[::ffff:7f00:1]/")).rejects.toThrow(/Blocked private\/internal IP/);
  });

  it("still rejects loopback IPv6 ::1", async () => {
    await expect(validateUrl("http://[::1]/")).rejects.toThrow(/Blocked private\/internal IP/);
  });

  it("still rejects link-local IPv6 (fe80::)", async () => {
    await expect(validateUrl("http://[fe80::1]/")).rejects.toThrow(/Blocked private\/internal IP/);
  });
});
