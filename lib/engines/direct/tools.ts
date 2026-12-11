/**
 * Client tools of the direct engine:
 *  - the synthetic "registre-ia" registry (stretch goal S5), the same tools the MCP server exposes;
 *  - the Claude Memory tool (stretch goal S3) on the request-scoped virtual filesystem.
 * Each call is validated against its schema before running, and reported on stage
 * (mcp.call / memory.tool events).
 *
 * Server-only. No TypeScript-only runtime syntax (runs under node --experimental-strip-types).
 */

import type { AgentId } from "../../agents.ts";
import { MCP_SERVER_NAME, REGISTRY_TOOLS, type RegistryToolDefinition, type RegistryToolName } from "../../mcp/contract.ts";
import { callRegistryTool } from "../../mcp/registry.ts";
import type { MemoryFs } from "../../memory-tool.ts";
import type { Emit } from "../../protocol.ts";
import type { ClientTool } from "./caller.ts";

const MAX_ARG_CHARS = 300;

/** Which registry tools each agent may call (coordinator: all). */
export const REGISTRY_ACCESS: Partial<Record<AgentId, RegistryToolName[]>> = {
  coordinator: ["rechercher_precedents", "registre_fournisseurs", "inventaire_ia"],
  aiact: ["rechercher_precedents", "inventaire_ia"],
  senior: ["rechercher_precedents", "inventaire_ia"],
  security: ["registre_fournisseurs"],
  cloud: ["registre_fournisseurs"],
};

/** Checks a tool input against a registry tool schema (closed object of bounded strings). */
export function validateRegistryInput(
  def: RegistryToolDefinition,
  input: unknown,
): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "L'entrée doit être un objet JSON." };
  }
  const value: Record<string, string> = {};
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!Object.hasOwn(def.input_schema.properties, key)) return { ok: false, error: `Paramètre inattendu : ${key.slice(0, 40)}.` };
  }
  for (const [key, prop] of Object.entries(def.input_schema.properties)) {
    const raw = record[key];
    if (raw === undefined) {
      if (def.input_schema.required.includes(key)) return { ok: false, error: `Paramètre requis manquant : ${key}.` };
      continue;
    }
    if (typeof raw !== "string") return { ok: false, error: `Le paramètre ${key} doit être une chaîne.` };
    if (raw.length > MAX_ARG_CHARS) return { ok: false, error: `Le paramètre ${key} dépasse ${MAX_ARG_CHARS} caractères.` };
    if (prop.enum && !prop.enum.includes(raw)) return { ok: false, error: `Valeur non autorisée pour ${key}.` };
    value[key] = raw;
  }
  return { ok: true, value };
}

function compactArgs(value: Record<string, string>): string {
  return Object.entries(value)
    .filter(([key]) => key !== "organisation")
    .map(([key, v]) => `${key}="${v.replace(/\s+/g, " ").slice(0, 80)}"`)
    .join(", ");
}

function oneLine(text: string, max = 200): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Registry tools for `agent`, reporting each call as an mcp.call event. */
export function registryToolsFor(agent: AgentId, emit: Emit, signal: AbortSignal): ClientTool[] {
  const allowed = REGISTRY_ACCESS[agent] ?? [];
  return REGISTRY_TOOLS.filter((def) => allowed.includes(def.name as RegistryToolName)).map((def) => ({
    name: def.name,
    definition: {
      name: def.name,
      description: def.description,
      input_schema: def.input_schema,
      // Streamed requests: inputs stream as generated, so validation is ours (validateRegistryInput).
      eager_input_streaming: true,
    },
    async run(input: unknown) {
      if (signal.aborted) return { content: "Analyse interrompue.", isError: true };
      const checked = validateRegistryInput(def, input);
      if (!checked.ok) {
        emit({ type: "mcp.call", agent, server: MCP_SERVER_NAME, tool: def.name, args: "", result: `Entrée refusée : ${checked.error}` });
        return { content: JSON.stringify({ INVALID_INPUT: checked.error, recu: safeJson(input) }), isError: true };
      }
      let result;
      try {
        result = await callRegistryTool(def.name as RegistryToolName, checked.value);
      } catch (error) {
        result = {
          text: `Registre indisponible : ${error instanceof Error ? error.message : String(error)}`,
          summary: "Registre indisponible",
          isError: true,
        };
      }
      emit({
        type: "mcp.call",
        agent,
        server: MCP_SERVER_NAME,
        tool: def.name,
        args: compactArgs(checked.value),
        result: oneLine(result.summary || result.text),
      });
      return { content: result.text, isError: result.isError };
    },
  }));
}

/** The Memory tool on the run's virtual filesystem, reporting each command as a memory.tool event. */
export function memoryTool(agent: AgentId, fs: MemoryFs, emit: Emit, options: { readOnly?: boolean } = {}): ClientTool {
  return {
    name: "memory",
    definition: { type: "memory_20250818", name: "memory" },
    run(input: unknown) {
      const command =
        input && typeof input === "object" ? (input as Record<string, unknown>).command : undefined;
      if (options.readOnly && command !== "view") {
        emit({ type: "memory.tool", agent, command: String(command ?? "invalide").slice(0, 20), path: "" });
        return { content: "Erreur : la mémoire est en lecture seule à cette étape (commande view uniquement).", isError: true };
      }
      const result = fs.handle(input);
      emit({ type: "memory.tool", agent, command: result.command, path: result.path });
      return { content: result.text, isError: result.isError };
    },
  };
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value)?.slice(0, 500) ?? "";
  } catch {
    return "";
  }
}
