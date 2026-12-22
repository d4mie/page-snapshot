import { InspectError } from "./errors";
import { parseTargetUrl, assertPublicHost, type Resolver } from "./url";
import { summarizeHtml, type PageSummary } from "./parser";

export const TIMEOUT_MS = 10_000;
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_REDIRECTS = 5;

const USER_AGENT =
  "Mozilla/5.0 (compatible; PageSnapshot/1.0; +https://github.com/d4mie/page-snapshot)";

const HTML_TYPES = ["text/html", "application/xhtml+xml"];

export interface InspectResult extends PageSummary {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number;
  fetchMs: number;
}

export interface InspectDeps {
  fetch?: typeof fetch;
  resolve?: Resolver;
  timeoutMs?: number;
  maxBytes?: number;
}

export async function inspectUrl(input: unknown, deps: InspectDeps = {}): Promise<InspectResult> {
  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
  const maxBytes = deps.maxBytes ?? MAX_BYTES;

  const start = parseTargetUrl(input);
  const startedAt = Date.now();

  // One timeout covers the whole job, including redirects and reading the body.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let current = start;
    let response: Response;

    for (let hop = 0; ; hop++) {
      await assertPublicHost(current, deps.resolve);
      response = await request(doFetch, current, controller.signal);

      if (!isRedirect(response.status)) break;

      const location = response.headers.get("location");
      if (!location) break;
      if (hop >= MAX_REDIRECTS) {
        throw new InspectError("too_many_redirects", "That link bounced me through too many redirects, so I stopped following it.");
      }
      await response.body?.cancel().catch(() => {});
      current = nextUrl(location, current);
    }

    if (response.status >= 400) {
      throw httpError(response.status, current.hostname, await isBotChallenge(response));
    }

    checkContentType(response.headers.get("content-type"));

    const html = await readBody(response, maxBytes, controller.signal);
    const summary = summarizeHtml(html);

    return {
      requestedUrl: start.href,
      finalUrl: current.href,
      httpStatus: response.status,
      fetchMs: Date.now() - startedAt,
      ...summary,
    };
  } catch (err) {
    if (controller.signal.aborted) {
      throw new InspectError(
        "timeout",
        `I waited ${Math.round(timeoutMs / 1000)} seconds, but ${start.hostname} took too long to respond.`,
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function request(doFetch: typeof fetch, url: URL, signal: AbortSignal): Promise<Response> {
  try {
    return await doFetch(url.href, {
      redirect: "manual",
      signal,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "accept-language": "en",
      },
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new InspectError(
      "unreachable",
      `I tried reaching ${url.hostname}, but it's not responding right now.`,
    );
  }
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function nextUrl(location: string, base: URL): URL {
  let next: URL;
  try {
    next = new URL(location, base);
  } catch {
    throw new InspectError("unreachable", "The page redirected to an address that isn't valid.");
  }
  if (next.protocol !== "http:" && next.protocol !== "https:") {
    throw new InspectError(
      "unsupported_scheme",
      `The page redirected to a ${next.protocol.replace(":", "")} link, which can't be checked.`,
    );
  }
  return next;
}

// Cloudflare and similar services answer with 403 or 503 and a "Just a moment..." page
// instead of the real content. Saying that is more useful than "refused access".
async function isBotChallenge(response: Response): Promise<boolean> {
  if (response.headers.get("cf-mitigated") === "challenge") return true;
  if (response.status !== 403 && response.status !== 503) return false;
  try {
    const text = await response.text();
    return /<title>\s*Just a moment\.\.\.\s*<\/title>|cf-browser-verification|challenge-platform/i.test(text);
  } catch {
    return false;
  }
}

function httpError(status: number, host: string, botChallenge = false): InspectError {
  if (botChallenge) {
    return new InspectError(
      "http_error",
      `I ran into a security check on ${host}, so I can't read that page automatically.`,
      status,
    );
  }
  if (status === 404 || status === 410) {
    return new InspectError("http_error", `I hit a (${status}) error and couldn't find that page, double check the link for any typos and check again`, status);
  }
  if (status === 401 || status === 403) {
    return new InspectError(
      "http_error",
      `${host} refused access to that page (${status}). It may be private or blocking automated visits.`,
      status,
    );
  }
  if (status === 429) {
    return new InspectError("http_error", `I hit a rate limit on ${host} (429). Try checking again in a minute.`, status);
  }
  if (status >= 500) {
    return new InspectError("http_error", `I got a server error (${status}) back from ${host}. Give it a try later.`, status);
  }
  return new InspectError("http_error", `${host} responded with an error (${status}).`, status);
}

const TYPE_NAMES: Record<string, string> = {
  "application/pdf": "a PDF",
  "application/json": "JSON",
  "application/xml": "XML",
  "text/xml": "XML",
  "text/plain": "plain text",
  "application/zip": "a ZIP file",
};

function checkContentType(header: string | null): void {
  // Some servers leave Content-Type off; in that case try to parse it as HTML.
  if (!header) return;
  const type = header.split(";")[0].trim().toLowerCase();
  if (HTML_TYPES.includes(type)) return;

  const name =
    TYPE_NAMES[type] ??
    (type.startsWith("image/") ? "an image" : type.startsWith("video/") ? "a video" : type.startsWith("audio/") ? "an audio file" : type);
  throw new InspectError("not_html", `That link is ${name}, not a web page, so there's no title or headings to read.`);
}

async function readBody(response: Response, maxBytes: number, signal: AbortSignal): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (declared > maxBytes) throw tooLarge(maxBytes);

  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge(maxBytes);
    }
    chunks.push(value);
  }
  if (signal.aborted) throw new Error("aborted");

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return decode(bytes, response.headers.get("content-type"));
}

function tooLarge(maxBytes: number): InspectError {
  return new InspectError("too_large", `That page is over ${Math.round(maxBytes / 1024 / 1024)} MB, so I stopped reading it to keep things fast.`);
}

function decode(bytes: Uint8Array, contentType: string | null): string {
  const fromHeader = contentType?.match(/charset\s*=\s*"?([\w-]+)/i)?.[1];
  // Look for <meta charset> near the top if the header doesn't say.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const fromMeta = head.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1];
  const charset = (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
