// Fixed-origin bridge: the browser never receives backend/provider credentials.
import routes from "./routes.json";
import { isIP } from "node:net";
import { createHmac } from "node:crypto";
export const SESSION_COOKIE = "__Host-urduspeech_session";
// Google sign-in binds the browser that started the flow to its callback with this
// cookie; it only ever travels on the two Google endpoints below.
export const OAUTH_STATE_COOKIE = "__Host-urduspeech_oauth_state";
// Admin "Login as user" grant. Signed and bound to the owner's session by the
// backend; it travels with the session cookie so every product route sees it.
export const IMPERSONATION_COOKIE = "__Host-urduspeech_impersonation";
const OAUTH_PATHS = new Set([
  "/v1/auth/social/google",
  "/v1/auth/callback/google",
]);
// The owner's read-only report token is the only bearer credential the bridge relays,
// and only on this path; every other route still drops client Authorization headers.
const BEARER_PATHS = new Set(["/v1/admin/daily-report"]);
export const MAX_BODY = 512 * 1024;
const allowed = routes.map((r) => ({
  method: r.method,
  re: new RegExp("^" + r.path.replace(/\{[^}]+\}/g, "[a-zA-Z0-9_.:-]+") + "$"),
}));
export function allowedRoute(path: string, method: string) {
  return (
    !path.includes("%") &&
    !path.includes("..") &&
    allowed.some((r) => r.method === method && r.re.test(path))
  );
}
function problem(status: number, code: string) {
  return Response.json(
    { code },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function bridge(
  request: Request,
  segments: string[],
  env: Record<string, string | undefined>,
  send: typeof fetch = fetch,
): Promise<Response> {
  const path = "/" + segments.join("/");
  if (!allowedRoute(path, request.method))
    return problem(404, "ROUTE_UNAVAILABLE");
  let upstream: URL, origin: URL;
  try {
    upstream = new URL(env.BACKEND_ORIGIN!);
    origin = new URL(env.APP_ORIGIN!);
    if (
      upstream.protocol !== "https:" ||
      origin.protocol !== "https:" ||
      upstream.username ||
      upstream.password ||
      upstream.pathname !== "/" ||
      upstream.search ||
      upstream.hash ||
      origin.origin !== env.APP_ORIGIN
    )
      throw Error();
  } catch {
    return problem(503, "SERVICE_NOT_CONFIGURED");
  }
  const unsafe = !["GET", "HEAD"].includes(request.method);
  if (unsafe && request.headers.get("origin") !== origin.origin)
    return problem(403, "ORIGIN_REJECTED");
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return problem(403, "ORIGIN_REJECTED");
  const headers = new Headers({
    accept: request.headers.get("accept") ?? "application/json",
  });
  const forwardedCookies = OAUTH_PATHS.has(path)
    ? [SESSION_COOKIE, OAUTH_STATE_COOKIE, IMPERSONATION_COOKIE]
    : [SESSION_COOKIE, IMPERSONATION_COOKIE];
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .filter((s) => forwardedCookies.some((name) => s.startsWith(name + "=")))
    .join("; ");
  if (cookie) headers.set("cookie", cookie);
  const bearer = request.headers.get("authorization");
  if (BEARER_PATHS.has(path) && bearer) headers.set("authorization", bearer);
  if (unsafe) headers.set("origin", origin.origin);
  for (const name of [
    "idempotency-key",
    "if-match",
    "if-none-match",
    "range",
    "deletion-receipt",
    "deletion-account-id",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // The API sees only this function's shared egress IP; pass the end-user IP Vercel
  // observed (it overwrites client-supplied x-real-ip / x-forwarded-for) with an HMAC.
  const secret = env.BFF_CLIENT_IP_SECRET;
  const clientIp = (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0] ??
    ""
  ).trim();
  if (secret && secret.length >= 32 && clientIp && isIP(clientIp)) {
    const ts = String(Date.now());
    headers.set("x-urduspeech-client-ip", clientIp);
    headers.set("x-urduspeech-client-ts", ts);
    headers.set(
      "x-urduspeech-client-sig",
      createHmac("sha256", secret).update(`${ts}.${clientIp}`).digest("hex"),
    );
  }
  let body: Uint8Array | undefined;
  if (unsafe && request.body) {
    const json = request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json");
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY)
      return problem(413, "BODY_TOO_LARGE");
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value.length) continue;
      if (!json) {
        await reader.cancel();
        return problem(415, "JSON_REQUIRED");
      }
      size += part.value.length;
      if (size > MAX_BODY) {
        await reader.cancel();
        return problem(413, "BODY_TOO_LARGE");
      }
      chunks.push(part.value);
    }
    // Next can expose a bodyless DELETE as an empty stream. Forward no entity
    // in that case: an empty application/json entity is also invalid upstream.
    if (size) {
      body = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.length;
      }
      headers.set("content-type", "application/json");
    }
  }
  const incoming = new URL(request.url);
  upstream.pathname = path;
  upstream.search = incoming.search;
  try {
    const response = await send(upstream, {
      method: request.method,
      headers,
      body: body as BodyInit | undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(55_000)]),
    });
    // No redirects are part of the public API contract. Never relay an upstream location.
    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.status !== 304
    ) {
      await response.body?.cancel();
      return problem(502, "UNEXPECTED_RESPONSE");
    }
    const out = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    for (const key of [
      "content-type",
      "content-disposition",
      "etag",
      "retry-after",
      "content-range",
      "accept-ranges",
    ]) {
      const value = response.headers.get(key);
      if (value) out.set(key, value);
    }
    for (const value of response.headers.getSetCookie()) {
      if (
        forwardedCookies.some((name) => value.startsWith(name + "=")) &&
        !/;\s*domain=/i.test(value) &&
        /;\s*secure(?:;|$)/i.test(value) &&
        /;\s*httponly(?:;|$)/i.test(value) &&
        /;\s*path=\/(?:;|$)/i.test(value)
      )
        out.append("set-cookie", value);
    }
    if (
      request.method === "POST" &&
      response.ok &&
      /^\/v1\/(assets|renders|exports)\/[a-f0-9-]{36}\/download-ticket$/.test(
        path,
      )
    ) {
      // Only a small grant passes through Vercel. The file itself is a native
      // POST to the fixed backend, with its one-time bearer kept out of URLs.
      const reader = response.body?.getReader();
      if (!reader) return problem(502, "UNEXPECTED_RESPONSE");
      let size = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > 1024) {
          await reader.cancel();
          return problem(502, "UNEXPECTED_RESPONSE");
        }
        chunks.push(part.value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      const grant = JSON.parse(new TextDecoder().decode(bytes));
      if (
        typeof grant.ticket !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(grant.ticket) ||
        grant.expiresIn !== 60
      )
        return problem(502, "UNEXPECTED_RESPONSE");
      return Response.json(
        {
          ticket: grant.ticket,
          expiresIn: 60,
          action: new URL("/v1/downloads/stream", upstream.origin).href,
        },
        { headers: out },
      );
    }
    return new Response(response.body, {
      status: response.status,
      headers: out,
    });
  } catch {
    return problem(502, "SERVICE_UNAVAILABLE");
  }
}
