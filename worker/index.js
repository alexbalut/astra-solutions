const UPSTREAM = "https://aide-luckily-obedient.ngrok-free.dev";
const ALLOWED = new Set(["/api/health", "/api/varieties", "/api/predict"]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!ALLOWED.has(url.pathname)) {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Not found", { status: 404 });
    }

    const headers = new Headers(request.headers);
    headers.set("ngrok-skip-browser-warning", "69420");
    headers.delete("host");

    const response = await fetch(UPSTREAM + url.pathname + url.search, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : request.body,
    });

    const out = new Headers(response.headers);
    out.delete("content-encoding");
    out.delete("content-length");
    return new Response(response.body, { status: response.status, headers: out });
  },
};
