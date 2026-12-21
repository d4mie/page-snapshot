import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { InspectError } from "./errors";

export const MAX_URL_LENGTH = 2048;

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOST_WITH_PORT = /^[^/?#\s:]+:\d+([/?#]|$)/;

/**
 * Turns what someone typed into a URL we can fetch.
 * "seogidi.com" becomes "https://seogidi.com". "localhost:3000" is treated as a
 * host with a port, not as a scheme called "localhost".
 */
export function parseTargetUrl(input: unknown): URL {
  if (typeof input !== "string" || input.trim() === "") {
    throw new InspectError("missing_url", "Please enter a URL to check.");
  }

  let raw = input.trim();
  if (raw.length > MAX_URL_LENGTH) {
    throw new InspectError("invalid_url", "That URL is too long to check.");
  }

  if (/^\/\//.test(raw)) {
    raw = "https:" + raw;
  } else if (!HAS_SCHEME.test(raw) || HOST_WITH_PORT.test(raw)) {
    raw = "https://" + raw;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new InspectError("invalid_url", "That doesn't look like a valid URL. Try something like seogidi.com.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new InspectError(
      "unsupported_scheme",
      `Only http and https links can be checked, and this one uses ${url.protocol.replace(":", "")}.`,
    );
  }

  if (!url.hostname) {
    throw new InspectError("invalid_url", "That URL is missing a website address.");
  }

  return url;
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function inRange(ip: number, cidr: string): boolean {
  const [base, bits] = cidr.split("/");
  const mask = bits === "0" ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return (ip & mask) === (ipv4ToInt(base) & mask);
}

// Ranges that point back at the machine running this function or at a private network.
const BLOCKED_V4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "224.0.0.0/4",
  "240.0.0.0/4",
];

export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip);

  if (kind === 4) {
    const n = ipv4ToInt(ip);
    return BLOCKED_V4.some((cidr) => inRange(n, cidr));
  }

  if (kind === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;

    // IPv4-mapped addresses such as ::ffff:127.0.0.1
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }

    const first = parseInt(lower.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    return false;
  }

  return false;
}

const BLOCKED_HOSTNAMES = [/^localhost$/i, /\.localhost$/i, /\.local$/i, /\.internal$/i];

export type Resolver = (hostname: string) => Promise<{ address: string }[]>;

const defaultResolver: Resolver = (hostname) => lookup(hostname, { all: true });

/**
 * Refuses addresses that would let someone use this tool to reach internal
 * services. Hostnames are resolved first so a public-looking name that points
 * at a private IP is caught too.
 */
export async function assertPublicHost(url: URL, resolve: Resolver = defaultResolver): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");

  if (BLOCKED_HOSTNAMES.some((re) => re.test(host))) {
    throw blocked(host);
  }

  if (isIP(host)) {
    if (isPrivateIp(host)) throw blocked(host);
    return;
  }

  let addresses: { address: string }[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new InspectError(
      "unreachable",
      `Couldn't find a website at ${host}. Check the spelling and try again.`,
    );
  }

  if (addresses.length === 0 || addresses.some((a) => isPrivateIp(a.address))) {
    throw blocked(host);
  }
}

function blocked(host: string): InspectError {
  return new InspectError(
    "blocked_address",
    `${host} points to a private or local address, so it can't be checked.`,
  );
}
