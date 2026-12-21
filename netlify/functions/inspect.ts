import type { Config } from "@netlify/functions";
import { InspectError } from "./lib/errors";
import { inspectUrl } from "./lib/inspect";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "GET" && req.method !== "POST") {
    return json(405, { error: { code: "method_not_allowed", message: "Use GET or POST." } });
  }

  let url: unknown;
  try {
    if (req.method === "GET") {
      url = new URL(req.url).searchParams.get("url") ?? undefined;
    } else {
      const body = (await req.json()) as { url?: unknown };
      url = body?.url;
    }
  } catch {
    return json(400, { error: { code: "invalid_url", message: "Send a JSON body like { \"url\": \"seogidi.com\" }." } });
  }

  try {
    const result = await inspectUrl(url);
    return json(200, result);
  } catch (err) {
    if (err instanceof InspectError) {
      return json(err.status, {
        error: { code: err.code, message: err.message, upstreamStatus: err.upstreamStatus },
      });
    }
    console.error("inspect failed", err);
    return json(500, {
      error: { code: "internal_error", message: "Something went wrong while checking that page. Try again." },
    });
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export const config: Config = {
  path: "/api/inspect",
};
