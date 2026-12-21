import { defineConfig, type Plugin } from "vite";

// Serves /api/inspect from the same function Netlify runs, so "npm run dev" works without the Netlify CLI.
function localApi(): Plugin {
  return {
    name: "local-api-inspect",
    configureServer(server) {
      server.middlewares.use("/api/inspect", async (req, res) => {
        const { default: handler } = await server.ssrLoadModule("/netlify/functions/inspect.ts");
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);

        const method = req.method ?? "GET";
        const request = new Request(new URL(req.url ?? "/", "http://localhost"), {
          method,
          headers: req.headers as Record<string, string>,
          body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
        });

        const response: Response = await handler(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(await response.text());
      });
    },
  };
}

export default defineConfig({
  plugins: [localApi()],
  build: { target: "es2022", sourcemap: false },
});
