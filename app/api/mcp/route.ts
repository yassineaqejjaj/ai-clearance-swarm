/**
 * "registre-ia" — a real MCP server (stretch goal S5) over Streamable HTTP, stateless, JSON responses.
 *
 * Spec: MCP 2025-06-18, transport "Streamable HTTP". Every JSON-RPC 2.0 message is POSTed to this endpoint;
 * requests get an `application/json` response, notifications and client responses get 202 Accepted.
 * No server-initiated stream (GET -> 405), no session (no Mcp-Session-Id), no batching (removed in 2025-06-18).
 *
 * Optional hardening:
 *  - CLEARANCE_MCP_TOKEN: when set, `Authorization: Bearer <token>` is required.
 *  - CLEARANCE_MCP_ALLOWED_ORIGINS: comma-separated origins allowed besides the server's own (DNS-rebinding guard).
 * Data is FICTITIOUS (lib/mcp/registry.ts).
 */

import { timingSafeEqual } from "node:crypto";
import { MCP_SERVER_NAME, REGISTRY_TOOLS } from "@/lib/mcp/contract";
import { callRegistryTool, isRegistryToolName, validateRegistryInput } from "@/lib/mcp/registry";
import { readLimited } from "@/lib/server/read-limited";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const LATEST_PROTOCOL_VERSION = "2025-06-18";
const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);
const SERVER_VERSION = "1.0.0";

// JSON-RPC 2.0 error codes.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

type JsonRpcId = string | number;

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function rpcError(id: JsonRpcId | null, code: number, message: string, status = 200): Response {
  return json({ jsonrpc: "2.0", id, error: { code, message } }, status);
}

function httpError(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: INVALID_REQUEST, message } }), {
    status,
    headers: { ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidId(v: unknown): v is JsonRpcId {
  return (typeof v === "string" && v.length <= 200) || (typeof v === "number" && Number.isFinite(v));
}

// ---------------------------------------------------------------------------------------------------------------
// Transport guards
// ---------------------------------------------------------------------------------------------------------------

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function checkAuth(req: Request): Response | null {
  const token = process.env.CLEARANCE_MCP_TOKEN;
  if (!token) return null;
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (match && sameSecret(match[1], token)) return null;
  return httpError(401, "Unauthorized", { "WWW-Authenticate": 'Bearer realm="registre-ia"' });
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostOf(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).host.toLowerCase();
  } catch {
    return null;
  }
}

/** Hosts this server is legitimately reached on: localhost (any port), CLEARANCE_PUBLIC_URL, Vercel URLs. */
function allowedHost(host: string): boolean {
  const h = host.toLowerCase();
  const hostname = h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1) : h.split(":")[0];
  if (LOCAL_HOSTNAMES.has(hostname)) return true;
  const configured = [
    process.env.CLEARANCE_PUBLIC_URL,
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ...(process.env.CLEARANCE_MCP_ALLOWED_ORIGINS ?? "").split(","),
  ]
    .map((v) => hostOf(v))
    .filter((v): v is string => Boolean(v));
  return configured.includes(h);
}

/**
 * Spec: servers MUST validate the Origin header (DNS rebinding). Absent Origin = non-browser client:
 * allowed. A browser request must come from an allow-listed origin AND target an allow-listed Host
 * (in a rebinding attack both are the attacker's domain, so comparing them with each other proves nothing).
 * X-Forwarded-Host is client-controlled and ignored.
 */
function checkOrigin(req: Request): Response | null {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return httpError(403, "Forbidden origin");
  }
  const host = req.headers.get("host") ?? "";
  if (allowedHost(originHost) && (!host || allowedHost(host))) return null;
  return httpError(403, "Forbidden origin");
}

function checkProtocolHeader(req: Request): Response | null {
  const v = req.headers.get("mcp-protocol-version");
  if (!v || SUPPORTED_PROTOCOL_VERSIONS.has(v)) return null;
  return httpError(400, `Unsupported MCP-Protocol-Version: ${v.slice(0, 40)}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Methods
// ---------------------------------------------------------------------------------------------------------------

function initialize(params: Record<string, unknown> | undefined) {
  const requested = params?.protocolVersion;
  if (typeof requested !== "string") throw new RpcError(INVALID_PARAMS, "params.protocolVersion is required");
  return {
    protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : LATEST_PROTOCOL_VERSION,
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: MCP_SERVER_NAME, title: "Registre IA (fictif) — AI Clearance", version: SERVER_VERSION },
    instructions:
      "Registre interne fictif de l'organisation : décisions passées du comité IA et précédents anonymisés du cabinet " +
      "(rechercher_precedents), registre d'informations DORA des prestataires TIC (registre_fournisseurs), inventaire " +
      "AI Act des systèmes d'IA (inventaire_ia). Réponses en français. Données de démonstration, fictives.",
  };
}

function listTools() {
  return {
    tools: REGISTRY_TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.input_schema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    })),
  };
}

async function callTool(params: Record<string, unknown> | undefined) {
  const name = params?.name;
  if (typeof name !== "string") throw new RpcError(INVALID_PARAMS, "params.name is required");
  if (!isRegistryToolName(name)) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name.slice(0, 60)}`);
  const args = params?.arguments ?? {};
  // Argument errors are returned as tool errors (isError) so that the model can correct itself.
  const invalid = validateRegistryInput(name, args);
  if (invalid) return { content: [{ type: "text", text: invalid }], isError: true };
  const result = await callRegistryTool(name, args as Record<string, string>);
  return {
    content: [{ type: "text", text: result.text }],
    isError: result.isError,
    _meta: { summary: result.summary },
  };
}

async function dispatch(msg: JsonRpcRequest): Promise<unknown> {
  switch (msg.method) {
    case "initialize":
      return initialize(msg.params);
    case "ping":
      return {};
    case "tools/list":
      return listTools();
    case "tools/call":
      return callTool(msg.params);
    default:
      throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${msg.method.slice(0, 60)}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// HTTP handlers
// ---------------------------------------------------------------------------------------------------------------

export async function POST(req: Request): Promise<Response> {
  const guard = checkOrigin(req) ?? checkAuth(req) ?? checkProtocolHeader(req);
  if (guard) return guard;

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.startsWith("application/json")) return httpError(415, "Content-Type must be application/json");
  const accept = (req.headers.get("accept") ?? "").toLowerCase();
  if (accept && !accept.includes("application/json") && !accept.includes("*/*")) {
    return httpError(406, "Not Acceptable: this server answers with application/json");
  }

  let raw: string | null;
  try {
    raw = await readLimited(req, MAX_BODY_BYTES);
  } catch {
    return rpcError(null, PARSE_ERROR, "Unable to read request body", 400);
  }
  if (raw === null) return httpError(413, `Request body exceeds ${MAX_BODY_BYTES} bytes`);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return rpcError(null, PARSE_ERROR, "Parse error", 400);
  }

  if (Array.isArray(body)) return rpcError(null, INVALID_REQUEST, "JSON-RPC batching is not supported (MCP 2025-06-18)", 400);
  if (!isObject(body) || body.jsonrpc !== "2.0") return rpcError(null, INVALID_REQUEST, "Invalid Request: jsonrpc must be \"2.0\"", 400);

  const hasId = "id" in body;
  const hasMethod = typeof body.method === "string";

  // Client response to a server request (we never send any) or a notification: accept, no body.
  if (!hasMethod && hasId && ("result" in body || "error" in body)) return new Response(null, { status: 202, headers: BASE_HEADERS });
  if (hasMethod && !hasId) {
    if (body.params !== undefined && !isObject(body.params)) return rpcError(null, INVALID_REQUEST, "Invalid Request: params must be an object", 400);
    return new Response(null, { status: 202, headers: BASE_HEADERS });
  }

  const id = isValidId(body.id) ? body.id : null;
  if (id === null) return rpcError(null, INVALID_REQUEST, "Invalid Request: id must be a string or a number", 400);
  if (!hasMethod) return rpcError(id, INVALID_REQUEST, "Invalid Request: method is required", 400);
  if ((body.method as string).length > 100) return rpcError(id, INVALID_REQUEST, "Invalid Request: method too long", 400);
  if (body.params !== undefined && !isObject(body.params)) return rpcError(id, INVALID_PARAMS, "params must be an object");

  if (req.signal.aborted) return rpcError(id, INTERNAL_ERROR, "Request aborted");

  try {
    const result = await dispatch(body as unknown as JsonRpcRequest);
    return json({ jsonrpc: "2.0", id, result });
  } catch (err) {
    if (err instanceof RpcError) return rpcError(id, err.code, err.message);
    return rpcError(id, INTERNAL_ERROR, "Internal error");
  }
}

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: "Method Not Allowed: this MCP server accepts POST only (no SSE stream, no session)." }), {
    status: 405,
    headers: { ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8", Allow: "POST" },
  });
}

export async function GET(): Promise<Response> {
  return methodNotAllowed();
}

export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
