import { describe, expect, it } from "vitest";
import { parseTargetUrl, isPrivateIp, assertPublicHost } from "../netlify/functions/lib/url";
import { InspectError } from "../netlify/functions/lib/errors";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof InspectError) return err.code;
    throw err;
  }
  return "no error";
}

async function asyncCodeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (err instanceof InspectError) return err.code;
    throw err;
  }
  return "no error";
}

describe("parseTargetUrl", () => {
  it("adds https when the protocol is missing", () => {
    expect(parseTargetUrl("seogidi.com").href).toBe("https://seogidi.com/");
    expect(parseTargetUrl("  www.seogidi.com/about ").href).toBe("https://www.seogidi.com/about");
  });

  it("treats host:port as a host, not a scheme", () => {
    expect(parseTargetUrl("example.com:8080/x").href).toBe("https://example.com:8080/x");
  });

  it("keeps http and https as given", () => {
    expect(parseTargetUrl("http://example.com").protocol).toBe("http:");
    expect(parseTargetUrl("HTTPS://example.com").protocol).toBe("https:");
  });

  it("explains an empty input in plain words", () => {
    expect(() => parseTargetUrl("")).toThrow("Input box empty, please enter a URL then click check.");
    expect(() => parseTargetUrl("https://")).toThrow("That URL does not look valid.");
  });

  it("rejects empty input", () => {
    expect(codeOf(() => parseTargetUrl(""))).toBe("missing_url");
    expect(codeOf(() => parseTargetUrl("   "))).toBe("missing_url");
    expect(codeOf(() => parseTargetUrl(undefined))).toBe("missing_url");
  });

  it("rejects other schemes", () => {
    expect(codeOf(() => parseTargetUrl("ftp://example.com"))).toBe("unsupported_scheme");
    expect(codeOf(() => parseTargetUrl("file:///etc/passwd"))).toBe("unsupported_scheme");
    expect(codeOf(() => parseTargetUrl("javascript:alert(1)"))).toBe("unsupported_scheme");
    expect(codeOf(() => parseTargetUrl("not-a-valid-url://"))).toBe("unsupported_scheme");
  });

  it("rejects text that can't be a URL", () => {
    expect(codeOf(() => parseTargetUrl("https://"))).toBe("invalid_url");
    expect(codeOf(() => parseTargetUrl("http://[bad"))).toBe("invalid_url");
  });

  it("rejects very long URLs", () => {
    expect(codeOf(() => parseTargetUrl("https://example.com/" + "a".repeat(3000)))).toBe("invalid_url");
  });
});

describe("isPrivateIp", () => {
  it.each([
    "127.0.0.1",
    "127.8.8.8",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "::1",
    "::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
  ])("blocks %s", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "172.15.255.255", "172.32.0.1", "192.167.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])(
    "allows %s",
    (ip) => {
      expect(isPrivateIp(ip)).toBe(false);
    },
  );
});

describe("assertPublicHost", () => {
  const publicDns = async () => [{ address: "93.184.216.34" }];

  it("allows a public hostname", async () => {
    await expect(assertPublicHost(new URL("https://example.com"), publicDns)).resolves.toBeUndefined();
  });

  it("blocks localhost and local names without resolving", async () => {
    const never = async () => {
      throw new Error("should not resolve");
    };
    expect(await asyncCodeOf(assertPublicHost(new URL("http://localhost:8080"), never))).toBe("blocked_address");
    expect(await asyncCodeOf(assertPublicHost(new URL("http://app.localhost"), never))).toBe("blocked_address");
    expect(await asyncCodeOf(assertPublicHost(new URL("http://printer.local"), never))).toBe("blocked_address");
  });

  it("blocks private IP literals, including bracketed IPv6", async () => {
    expect(await asyncCodeOf(assertPublicHost(new URL("http://127.0.0.1"), publicDns))).toBe("blocked_address");
    expect(await asyncCodeOf(assertPublicHost(new URL("http://192.168.0.10"), publicDns))).toBe("blocked_address");
    expect(await asyncCodeOf(assertPublicHost(new URL("http://[::1]"), publicDns))).toBe("blocked_address");
    expect(await asyncCodeOf(assertPublicHost(new URL("http://169.254.169.254/latest/meta-data"), publicDns))).toBe(
      "blocked_address",
    );
  });

  it("allows a public IP literal", async () => {
    await expect(assertPublicHost(new URL("http://8.8.8.8"), publicDns)).resolves.toBeUndefined();
  });

  it("blocks a hostname that resolves to a private address", async () => {
    const rebind = async () => [{ address: "93.184.216.34" }, { address: "10.0.0.5" }];
    expect(await asyncCodeOf(assertPublicHost(new URL("https://sneaky.example"), rebind))).toBe("blocked_address");
  });

  it("reports a DNS failure as unreachable", async () => {
    const fail = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await asyncCodeOf(assertPublicHost(new URL("https://nope.invalid"), fail))).toBe("unreachable");
    await expect(assertPublicHost(new URL("https://nope.invalid"), fail)).rejects.toThrow(
      "I could not find nope.invalid — double-check the spelling and I will try again.",
    );
  });
});
