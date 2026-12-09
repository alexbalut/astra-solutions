// Same-origin stand-in for the class FastAPI app. The browser posts the photo
// here, and this forwards it to the Python server on the ngrok tunnel.
const UPSTREAM = "https://aide-luckily-obedient.ngrok-free.dev";
const ALLOWED = new Set(["/api/health", "/api/varieties", "/api/predict"]);

export async function onRequest(context) {
  const request = context.request;
  const url = new URL(request.url);
  if (!ALLOWED.has(url.pathname) || (request.method !== "GET" && request.method !== "POST")) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers(request.headers);
  headers.set("ngrok-skip-browser-warning", "69420");
  headers.delete("host");

  const response = await fetch(UPSTREAM + url.pathname + url.search, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : request.body,
    redirect: "manual",
  });

  const out = new Headers(response.headers);
  out.delete("content-encoding");
  out.delete("content-length");
  return new Response(response.body, { status: response.status, headers: out });
}
