// A practice REST API that lives in this browser tab, for learning HTTP without a server:
// real methods, status codes, headers, JSON bodies, validation errors and token authentication.
// Any other http(s) address is fetched for real by the browser (if that site allows it: CORS).

export const PRACTICE_HOST = "https://practice-api.stembuild.local";
export const PRACTICE_TOKEN = "learner-token-123";

export type ApiRequest = { method: string; url: string; headers: Record<string, string>; body?: string };
export type ApiResponse = { status: number; statusText: string; headers: Record<string, string>; body: string; ms: number; real: boolean };
type Sensor = { id: number; name: string; kind: string; value: number };
export type ApiState = { sensors: Sensor[]; nextId: number };

export const newApiState = (): ApiState => ({ sensors: [{ id: 1, name: "Greenhouse", kind: "temperature", value: 26.5 }, { id: 2, name: "Field", kind: "soil moisture", value: 33 }], nextId: 3 });
const TEXT: Record<number, string> = { 200: "OK", 201: "Created", 204: "No Content", 400: "Bad Request", 401: "Unauthorized", 404: "Not Found", 405: "Method Not Allowed", 415: "Unsupported Media Type", 422: "Unprocessable Content" };

export const isPractice = (url: string) => url.startsWith(PRACTICE_HOST);

export function practiceApi(state: ApiState, req: ApiRequest): { state: ApiState; res: ApiResponse } {
  const u = new URL(req.url);
  const path = u.pathname.replace(/\/$/, "") || "/";
  const method = req.method.toUpperCase();
  const h = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v]));
  const s: ApiState = structuredClone(state);
  const reply = (status: number, body?: unknown, extra: Record<string, string> = {}) => ({
    state: s,
    res: { status, statusText: TEXT[status] ?? "", headers: { ...(body === undefined ? {} : { "content-type": "application/json; charset=utf-8" }), "x-practice-api": "STEMBuild", ...extra }, body: body === undefined ? "" : JSON.stringify(body, null, 2), ms: 0, real: false },
  });
  const json = (): { ok: true; value: Record<string, unknown> } | { ok: false; res: ReturnType<typeof reply> } => {
    if (!(h["content-type"] ?? "").includes("application/json")) return { ok: false, res: reply(415, { error: "Send JSON with the header Content-Type: application/json" }) };
    try { const v = JSON.parse(req.body ?? ""); if (typeof v !== "object" || !v || Array.isArray(v)) throw new Error(); return { ok: true, value: v }; }
    catch { return { ok: false, res: reply(400, { error: "The body is not a valid JSON object." }) }; }
  };
  const check = (v: Record<string, unknown>, partial: boolean) => {
    const errors: string[] = [];
    if (!partial || "name" in v) if (typeof v.name !== "string" || !v.name.trim()) errors.push("name must be a non-empty string");
    if (!partial || "kind" in v) if (typeof v.kind !== "string" || !v.kind.trim()) errors.push("kind must be a non-empty string");
    if (!partial || "value" in v) if (typeof v.value !== "number") errors.push("value must be a number");
    return errors;
  };

  if (path === "/" ) return reply(200, { message: "Welcome to the practice API", endpoints: ["GET /sensors", "GET /sensors/:id", "POST /sensors", "PATCH /sensors/:id", "DELETE /sensors/:id", "GET /secure/profile (needs Authorization: Bearer <token>)", "POST /login {\"username\":\"learner\",\"password\":\"stembuild\"}"] });
  if (path === "/login") {
    if (method !== "POST") return reply(405, { error: "Use POST" }, { allow: "POST" });
    const b = json(); if (!b.ok) return b.res;
    if (b.value.username === "learner" && b.value.password === "stembuild") return reply(200, { token: PRACTICE_TOKEN, token_type: "Bearer" });
    return reply(401, { error: "Wrong username or password." });
  }
  if (path === "/secure/profile") {
    if ((h.authorization ?? "") !== `Bearer ${PRACTICE_TOKEN}`) return reply(401, { error: "Missing or wrong token. Log in with POST /login, then send Authorization: Bearer <token>." }, { "www-authenticate": "Bearer" });
    return reply(200, { username: "learner", role: "student", sensors: s.sensors.length });
  }
  if (path === "/sensors") {
    if (method === "GET") {
      const kind = u.searchParams.get("kind");
      return reply(200, kind ? s.sensors.filter((x) => x.kind === kind) : s.sensors);
    }
    if (method === "POST") {
      const b = json(); if (!b.ok) return b.res;
      const errors = check(b.value, false);
      if (errors.length) return reply(422, { error: "Validation failed", details: errors });
      const sensor: Sensor = { id: s.nextId++, name: String(b.value.name), kind: String(b.value.kind), value: Number(b.value.value) };
      s.sensors.push(sensor);
      return reply(201, sensor, { location: `/sensors/${sensor.id}` });
    }
    return reply(405, { error: `${method} is not allowed here` }, { allow: "GET, POST" });
  }
  const m = /^\/sensors\/(\d+)$/.exec(path);
  if (m) {
    const i = s.sensors.findIndex((x) => x.id === Number(m[1]));
    if (i < 0) return reply(404, { error: `No sensor with id ${m[1]}` });
    if (method === "GET") return reply(200, s.sensors[i]);
    if (method === "DELETE") { s.sensors.splice(i, 1); return reply(204); }
    if (method === "PATCH" || method === "PUT") {
      const b = json(); if (!b.ok) return b.res;
      const errors = check(b.value, method === "PATCH");
      if (errors.length) return reply(422, { error: "Validation failed", details: errors });
      s.sensors[i] = { ...s.sensors[i], ...(b.value as Partial<Sensor>), id: s.sensors[i].id };
      return reply(200, s.sensors[i]);
    }
    return reply(405, { error: `${method} is not allowed here` }, { allow: "GET, PATCH, PUT, DELETE" });
  }
  return reply(404, { error: `Nothing at ${path}. Try GET /` });
}

/** Real HTTP from the browser. Many sites refuse requests from other websites (CORS). */
export async function realFetch(req: ApiRequest): Promise<ApiResponse> {
  const t0 = performance.now();
  try {
    const r = await fetch(req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : req.body });
    const headers: Record<string, string> = {};
    r.headers.forEach((v, k) => { headers[k] = v; });
    let body = await r.text();
    if ((headers["content-type"] ?? "").includes("json")) { try { body = JSON.stringify(JSON.parse(body), null, 2); } catch { /* keep as text */ } }
    return { status: r.status, statusText: r.statusText, headers, body: body.slice(0, 200_000), ms: Math.round(performance.now() - t0), real: true };
  } catch (e) {
    return { status: 0, statusText: "Network error", headers: {}, body: `The browser could not reach ${req.url}.\n${e instanceof Error ? e.message : String(e)}\n\nCommon reasons: no internet, a wrong address, or the site does not allow requests from other websites (CORS). Try https://api.github.com/zen or the practice API.`, ms: Math.round(performance.now() - t0), real: true };
  }
}

/** Decodes a JSON Web Token's header and payload (no signature check: that needs the secret). */
export function decodeJwt(token: string): { header: unknown; payload: unknown } | { error: string } {
  const parts = token.trim().split(".");
  if (parts.length !== 3) return { error: "A JWT has three parts separated by dots: header.payload.signature" };
  try {
    const dec = (p: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(p.length / 4) * 4, "=")), (c) => c.charCodeAt(0))));
    return { header: dec(parts[0]), payload: dec(parts[1]) };
  } catch { return { error: "This is not valid base64url JSON." }; }
}
