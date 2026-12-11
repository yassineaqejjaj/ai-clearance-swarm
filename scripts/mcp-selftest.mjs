#!/usr/bin/env node
/**
 * Self-test of the "registre-ia" MCP server (app/api/mcp/route.ts). Starts nothing: point it at a running server.
 *
 *   node scripts/mcp-selftest.mjs http://localhost:3000/api/mcp
 *
 * Covers: initialize, notifications/initialized (202), ping, tools/list, tools/call x3, unknown tool,
 * invalid arguments, malformed JSON, invalid request, batch, GET (405).
 * Sends `Authorization: Bearer $CLEARANCE_MCP_TOKEN` when that variable is set. Exits non-zero on any failure.
 */

const url = process.argv[2];
if (!url || !/^https?:\/\//.test(url)) {
  console.error("Usage: node scripts/mcp-selftest.mjs <url>   (e.g. http://localhost:3000/api/mcp)");
  process.exit(2);
}

const ORG = "Banque Hexagone (fictive)";
const TIMEOUT_MS = 10_000;
const baseHeaders = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
  "MCP-Protocol-Version": "2025-06-18",
  ...(process.env.CLEARANCE_MCP_TOKEN ? { Authorization: `Bearer ${process.env.CLEARANCE_MCP_TOKEN}` } : {}),
};

let failures = 0;
let nextId = 1;

function check(name, condition, detail = "") {
  if (condition) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function http(body, { method = "POST", headers = baseHeaders } = {}) {
  const res = await fetch(url, {
    method,
    headers,
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text, headers: res.headers };
}

const rpc = (method, params) => http({ jsonrpc: "2.0", id: nextId++, method, ...(params ? { params } : {}) });

async function step(title, fn) {
  console.log(`\n${title}`);
  try {
    await fn();
  } catch (err) {
    failures++;
    console.log(`  FAIL exception — ${err instanceof Error ? err.message : String(err)}`);
  }
}

await step("initialize", async () => {
  const r = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-selftest", version: "1.0.0" },
  });
  check("HTTP 200", r.status === 200, `status ${r.status}`);
  check("content-type JSON", (r.headers.get("content-type") ?? "").includes("application/json"));
  check("protocolVersion 2025-06-18", r.json?.result?.protocolVersion === "2025-06-18", JSON.stringify(r.json?.result?.protocolVersion));
  check("serverInfo.name = registre-ia", r.json?.result?.serverInfo?.name === "registre-ia");
  check("tools capability", typeof r.json?.result?.capabilities?.tools === "object");
});

await step("notifications/initialized", async () => {
  const r = await http({ jsonrpc: "2.0", method: "notifications/initialized" });
  check("HTTP 202, empty body", r.status === 202 && r.text === "", `status ${r.status}`);
});

await step("ping", async () => {
  const r = await rpc("ping");
  check("empty result", r.status === 200 && r.json?.result && Object.keys(r.json.result).length === 0, r.text.slice(0, 200));
});

await step("tools/list", async () => {
  const r = await rpc("tools/list");
  const names = (r.json?.result?.tools ?? []).map((t) => t.name).sort();
  check("3 tools", names.join(",") === "inventaire_ia,rechercher_precedents,registre_fournisseurs", names.join(","));
  check("inputSchema present", (r.json?.result?.tools ?? []).every((t) => t.inputSchema?.type === "object"));
});

const calls = [
  ["rechercher_precedents", { organisation: ORG, requete: "scoring crédit particuliers" }, /PREC-C-0|CIA-/],
  ["registre_fournisseurs", { organisation: ORG, fournisseur: "fournisseur LLM américain" }, /RI-0042/],
  ["inventaire_ia", { organisation: ORG, filtre: "" }, /SIA-0/],
];
for (const [name, args, expected] of calls) {
  await step(`tools/call ${name}`, async () => {
    const r = await rpc("tools/call", { name, arguments: args });
    const result = r.json?.result;
    const text = result?.content?.[0]?.text ?? "";
    check("HTTP 200 + result", r.status === 200 && !!result, r.text.slice(0, 200));
    check("isError false", result?.isError === false);
    check("text content", result?.content?.[0]?.type === "text" && expected.test(text), text.slice(0, 120));
    console.log(`       ${text.split("\n").slice(0, 2).join(" | ").slice(0, 160)}`);
  });
}

await step("tools/call unknown tool", async () => {
  const r = await rpc("tools/call", { name: "outil_inexistant", arguments: {} });
  check("JSON-RPC error -32602", r.json?.error?.code === -32602, r.text.slice(0, 200));
});

await step("tools/call invalid arguments", async () => {
  const r = await rpc("tools/call", { name: "inventaire_ia", arguments: { organisation: ORG } });
  check("tool result with isError true", r.json?.result?.isError === true, r.text.slice(0, 200));
});

await step("unknown method", async () => {
  const r = await rpc("resources/list");
  check("JSON-RPC error -32601", r.json?.error?.code === -32601, r.text.slice(0, 200));
});

await step("malformed JSON", async () => {
  const r = await http('{"jsonrpc":"2.0","id":1,"method":');
  check("parse error -32700", r.json?.error?.code === -32700, `status ${r.status} ${r.text.slice(0, 200)}`);
});

await step("invalid request (no jsonrpc, no method)", async () => {
  const r = await http({ id: 99, foo: "bar" });
  check("invalid request -32600", r.json?.error?.code === -32600, `status ${r.status} ${r.text.slice(0, 200)}`);
});

await step("batch (unsupported since 2025-06-18)", async () => {
  const r = await http([{ jsonrpc: "2.0", id: 1, method: "ping" }]);
  check("invalid request -32600", r.json?.error?.code === -32600, `status ${r.status}`);
});

await step("GET", async () => {
  const r = await http(null, { method: "GET", headers: { Accept: "text/event-stream" } });
  check("HTTP 405", r.status === 405, `status ${r.status}`);
});

console.log(failures === 0 ? "\nMCP self-test: all checks passed." : `\nMCP self-test: ${failures} failure(s).`);
process.exit(failures === 0 ? 0 : 1);
