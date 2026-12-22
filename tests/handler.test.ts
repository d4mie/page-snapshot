import { describe, expect, it } from "vitest";
import handler from "../netlify/functions/inspect";

describe("/api/inspect handler", () => {
  it("returns 400 with a readable message when no URL is given", async () => {
    const res = await handler(new Request("https://site.test/api/inspect"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("missing_url");
    expect(body.error.message).toBe("Input box empty, please enter a URL then click check.");
  });

  it("returns 400 for unsupported schemes", async () => {
    const res = await handler(new Request("https://site.test/api/inspect?url=ftp%3A%2F%2Fexample.com"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("unsupported_scheme");
    expect(body.error.message).toBe("I can only check regular web links (http or https), not ftp.");
  });

  it("returns 400 for private addresses", async () => {
    const res = await handler(
      new Request("https://site.test/api/inspect", {
        method: "POST",
        body: JSON.stringify({ url: "http://localhost:3000" }),
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("blocked_address");
    expect(body.error.message).toBe("I can't check localhost because it's a private network URL.");
  });

  it("returns 400 for a POST body that isn't JSON", async () => {
    const res = await handler(new Request("https://site.test/api/inspect", { method: "POST", body: "nope" }));
    expect(res.status).toBe(400);
  });

  it("returns 405 for other methods", async () => {
    const res = await handler(new Request("https://site.test/api/inspect", { method: "DELETE" }));
    expect(res.status).toBe(405);
  });

  it("checks a real public page over the network", async () => {
    const res = await handler(new Request("https://site.test/api/inspect?url=example.com"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.title).toBe("Example Domain");
    expect(body.h1Count).toBe(0);
  });
});
