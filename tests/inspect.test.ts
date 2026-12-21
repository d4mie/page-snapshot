import { describe, expect, it } from "vitest";
import { inspectUrl } from "../netlify/functions/lib/inspect";
import { InspectError } from "../netlify/functions/lib/errors";

const publicDns = async () => [{ address: "93.184.216.34" }];

const PAGE = `<!doctype html><html><head><title>Example Domain</title>
<meta name="description" content="An example page"></head>
<body><h1>Example Domain</h1><p>Some text here</p></body></html>`;

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

function fakeFetch(route: Route): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(route(String(input), init))) as typeof fetch;
}

function html(body = PAGE, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
}

async function failure(p: Promise<unknown>): Promise<InspectError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof InspectError) return err;
    throw err;
  }
  throw new Error("expected an error");
}

describe("inspectUrl", () => {
  it("returns the page summary for a normal page", async () => {
    const result = await inspectUrl("example.com", { fetch: fakeFetch(() => html()), resolve: publicDns });
    expect(result.title).toBe("Example Domain");
    expect(result.metaDescription).toBe("An example page");
    expect(result.h1Count).toBe(1);
    expect(result.wordCount).toBe(5);
    expect(result.requestedUrl).toBe("https://example.com/");
    expect(result.finalUrl).toBe("https://example.com/");
    expect(result.httpStatus).toBe(200);
  });

  it("follows redirects and reports the final URL", async () => {
    const calls: string[] = [];
    const f = fakeFetch((url) => {
      calls.push(url);
      if (url === "https://example.com/") {
        return new Response(null, { status: 301, headers: { location: "https://www.example.com/home" } });
      }
      return html();
    });
    const result = await inspectUrl("example.com", { fetch: f, resolve: publicDns });
    expect(calls).toEqual(["https://example.com/", "https://www.example.com/home"]);
    expect(result.finalUrl).toBe("https://www.example.com/home");
  });

  it("checks every redirect target for private addresses", async () => {
    const f = fakeFetch(() => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns }));
    expect(err.code).toBe("blocked_address");
  });

  it("gives up after too many redirects", async () => {
    let n = 0;
    const f = fakeFetch(() => new Response(null, { status: 302, headers: { location: `/r${++n}` } }));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns }));
    expect(err.code).toBe("too_many_redirects");
    // The first request plus 5 redirect hops.
    expect(n).toBe(6);
  });

  it("rejects a redirect to a non-http scheme", async () => {
    const f = fakeFetch(() => new Response(null, { status: 302, headers: { location: "ftp://example.com/file" } }));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns }));
    expect(err.code).toBe("unsupported_scheme");
  });

  it("does not fetch private addresses", async () => {
    let fetched = false;
    const f = fakeFetch(() => {
      fetched = true;
      return html();
    });
    const err = await failure(inspectUrl("http://127.0.0.1", { fetch: f, resolve: publicDns }));
    expect(err.code).toBe("blocked_address");
    expect(fetched).toBe(false);
  });

  it("maps 404 to a not-found message", async () => {
    const err = await failure(inspectUrl("example.com", { fetch: fakeFetch(() => html("", 404)), resolve: publicDns }));
    expect(err.code).toBe("http_error");
    expect(err.upstreamStatus).toBe(404);
    expect(err.message).toMatch(/wasn't found/);
  });

  it("maps 403 to a refused-access message", async () => {
    const err = await failure(inspectUrl("example.com", { fetch: fakeFetch(() => html("", 403)), resolve: publicDns }));
    expect(err.upstreamStatus).toBe(403);
    expect(err.message).toMatch(/refused access/);
  });

  it("maps 500 to a server-error message", async () => {
    const err = await failure(inspectUrl("example.com", { fetch: fakeFetch(() => html("", 503)), resolve: publicDns }));
    expect(err.upstreamStatus).toBe(503);
    expect(err.message).toMatch(/server error/);
  });

  it("explains when a 403 is a Cloudflare bot-protection check", async () => {
    const challenge = "<!doctype html><html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>";
    const err = await failure(inspectUrl("seogidi.com", { fetch: fakeFetch(() => html(challenge, 403)), resolve: publicDns }));
    expect(err.code).toBe("http_error");
    expect(err.upstreamStatus).toBe(403);
    expect(err.message).toBe(
      "seogidi.com is showing a bot-protection check instead of the page, so it can't be read automatically.",
    );
  });

  it("recognises a bot-protection check from the cf-mitigated header", async () => {
    const f = fakeFetch(() => html("", 403, { "cf-mitigated": "challenge" }));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns }));
    expect(err.message).toMatch(/bot-protection check/);
  });

  it("recognises a bot-protection check served with 503", async () => {
    const challenge = '<html><head><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></head></html>';
    const err = await failure(inspectUrl("example.com", { fetch: fakeFetch(() => html(challenge, 503)), resolve: publicDns }));
    expect(err.upstreamStatus).toBe(503);
    expect(err.message).toMatch(/bot-protection check/);
  });

  it("still says refused access for a plain 403 that isn't a bot check", async () => {
    const err = await failure(
      inspectUrl("example.com", { fetch: fakeFetch(() => html("<html><body>Forbidden</body></html>", 403)), resolve: publicDns }),
    );
    expect(err.message).toMatch(/refused access/);
  });

  it("names the host the bot check came from after a redirect", async () => {
    const f = fakeFetch((url) =>
      url === "https://example.com/"
        ? new Response(null, { status: 301, headers: { location: "https://www.example.org/" } })
        : html("<title>Just a moment...</title>", 403),
    );
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns }));
    expect(err.message).toMatch(/^www\.example\.org is showing a bot-protection check/);
  });

  it("rejects non-HTML content and names the type", async () => {
    const pdf = () => new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } });
    const err = await failure(inspectUrl("example.com/a.pdf", { fetch: fakeFetch(pdf), resolve: publicDns }));
    expect(err.code).toBe("not_html");
    expect(err.status).toBe(415);
    expect(err.message).toMatch(/PDF/);

    const json = () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    expect((await failure(inspectUrl("example.com", { fetch: fakeFetch(json), resolve: publicDns }))).message).toMatch(/JSON/);
  });

  it("accepts xhtml", async () => {
    const f = fakeFetch(() => new Response(PAGE, { status: 200, headers: { "content-type": "application/xhtml+xml" } }));
    expect((await inspectUrl("example.com", { fetch: f, resolve: publicDns })).title).toBe("Example Domain");
  });

  it("rejects pages over the size limit using content-length", async () => {
    const f = fakeFetch(() => html(PAGE, 200, { "content-length": "5000" }));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns, maxBytes: 1000 }));
    expect(err.code).toBe("too_large");
  });

  it("rejects pages over the size limit while streaming", async () => {
    const big = "<html><body>" + "word ".repeat(1000) + "</body></html>";
    const f = fakeFetch(() => new Response(big, { status: 200, headers: { "content-type": "text/html" } }));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns, maxBytes: 1000 }));
    expect(err.code).toBe("too_large");
  });

  it("times out slow responses", async () => {
    const f = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns, timeoutMs: 50 }));
    expect(err.code).toBe("timeout");
    expect(err.status).toBe(504);
  });

  it("times out a body that never finishes", async () => {
    const f = fakeFetch((_url, init) => {
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode("<html>"));
          init?.signal?.addEventListener("abort", () => c.error(new Error("aborted")));
        },
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/html" } });
    });
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns, timeoutMs: 50 }));
    expect(err.code).toBe("timeout");
  });

  it("reports connection failures as unreachable", async () => {
    const f = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    const err = await failure(inspectUrl("example.com", { fetch: f, resolve: publicDns }));
    expect(err.code).toBe("unreachable");
  });

  it("decodes pages declared as windows-1252", async () => {
    const bytes = new Uint8Array([
      ...new TextEncoder().encode('<html><head><meta charset="windows-1252"><title>Caf'),
      0xe9,
      ...new TextEncoder().encode("</title></head><body></body></html>"),
    ]);
    const f = fakeFetch(() => new Response(bytes, { status: 200, headers: { "content-type": "text/html" } }));
    expect((await inspectUrl("example.com", { fetch: f, resolve: publicDns })).title).toBe("Café");
  });
});
