/**
 * Recording format for the replay engine, plus the tiny builder helpers recordings are written with.
 *
 * A recording is an ordered script of steps. The player (lib/engines/replay.ts) walks it, emitting
 * RunEvents exactly as a live engine would: same shapes, same ordering rules, same pacing feel.
 * Recordings are plain typed data, so the wire contract (lib/protocol.ts) is enforced at compile time.
 *
 * Run-dependent parts (memory sent by the browser, presenter toggles in RunRequest.options) are
 * expressed with `dynamic` steps: pure, deterministic functions of the ReplayContext, so the player can
 * resolve them twice (once to measure the run, once to play it).
 */

import type { AgentId } from "../agents";
import { MCP_SERVER_NAME } from "../mcp/contract";
import type { AgentStatus, MemoryItem, RunEvent, RunOptions } from "../protocol";

/** What a recording may depend on. Built once per run by the player. */
export interface ReplayContext {
  /** Validated memory sent by the browser (both scopes; `scope` always set). */
  memory: readonly MemoryItem[];
  /** Presenter toggles, resolved (true unless explicitly false). */
  options: Required<RunOptions>;
}

export type ReplayStep =
  /** Emit one event as-is. */
  | { kind: "emit"; event: RunEvent }
  /** Pause (milliseconds at speed 1). */
  | { kind: "wait"; ms: number }
  /**
   * Stream `text` as agent.delta chunks of 3-6 words, 25-40 ms apart (longer pauses at line breaks).
   * Blocks the current track until the text is fully streamed.
   */
  | { kind: "stream"; agent: AgentId; text: string }
  /**
   * Emit agent.output with everything streamed so far by this agent (the authoritative text that
   * replaces the accumulated deltas). Headline defaults to the last "**Conclusion :**" line.
   */
  | { kind: "output"; agent: AgentId; headline?: string }
  /** Run several tracks concurrently (the parallel fan-out); resolves when all tracks are done. */
  | { kind: "parallel"; tracks: ReplayStep[][] }
  /**
   * Simulated model usage, in relative weights. The player normalises the weights so that a full run
   * (every option on) ends exactly on the recording's totals; a run with stages switched off costs less.
   * `input` models the prompt of a model call, `output` the non-streamed output (thinking, JSON).
   */
  | { kind: "usage"; input: number; output?: number }
  /**
   * The coordinator opens its memory with the Memory tool (memory.tool "view" on the organisation file
   * and on the cabinet file), then memory.recalled with the items the browser sent, if any.
   * `extraLog` is an additional narration line shown when memory is present.
   */
  | { kind: "recall"; extraLog?: string }
  /** Branch on whether organisation-scoped memory was provided with the request. */
  | { kind: "branch"; withMemory: ReplayStep[]; withoutMemory: ReplayStep[] }
  /** Steps computed from the run context (memory, options). Must be pure and deterministic. */
  | { kind: "dynamic"; build: (ctx: ReplayContext) => ReplayStep[] }
  /**
   * The Messager posts a one-line status to the team channel (S6). Fire-and-forget: the track goes on
   * at once; the player delivers lines in order (messenger working -> notify -> waiting).
   */
  | { kind: "notify"; text: string };

export interface Recording {
  caseId: string;
  /** Token totals reached at the end of a full run (every option on); cost is derived from them. */
  totals: { inputTokens: number; outputTokens: number };
  steps: ReplayStep[];
}

/** Team channel the Messager posts to in recordings (same default as lib/notify.ts). */
export const NOTIFY_CHANNEL = "#comite-ia";

// ---------------------------------------------------------------------------------------------
// Context helpers
// ---------------------------------------------------------------------------------------------

export const organisationMemory = (ctx: ReplayContext): MemoryItem[] =>
  ctx.memory.filter((m) => m.scope !== "cabinet");
export const cabinetMemory = (ctx: ReplayContext): MemoryItem[] => ctx.memory.filter((m) => m.scope === "cabinet");

/** True when a firm-wide lesson whose key or fact matches `pattern` was recalled. */
export const hasCabinetLesson = (ctx: ReplayContext, pattern: RegExp): boolean =>
  cabinetMemory(ctx).some((m) => pattern.test(m.key) || pattern.test(m.fact));

// ---------------------------------------------------------------------------------------------
// Builders (keep recordings readable)
// ---------------------------------------------------------------------------------------------

export const emit = (event: RunEvent): ReplayStep => ({ kind: "emit", event });
export const wait = (ms: number): ReplayStep => ({ kind: "wait", ms });
export const stream = (agent: AgentId, text: string): ReplayStep => ({ kind: "stream", agent, text });
export const output = (agent: AgentId, headline?: string): ReplayStep => ({ kind: "output", agent, headline });
export const parallel = (...tracks: ReplayStep[][]): ReplayStep => ({ kind: "parallel", tracks });
export const usage = (input: number, out = 0): ReplayStep => ({ kind: "usage", input, output: out });
export const recall = (extraLog?: string): ReplayStep => ({ kind: "recall", extraLog });
export const branch = (withMemory: ReplayStep[], withoutMemory: ReplayStep[]): ReplayStep => ({
  kind: "branch",
  withMemory,
  withoutMemory,
});
export const dynamic = (build: (ctx: ReplayContext) => ReplayStep[]): ReplayStep => ({ kind: "dynamic", build });
/** Plays `then` when the predicate holds, `otherwise` (default: nothing) when it does not. */
export const when = (
  test: (ctx: ReplayContext) => boolean,
  then: ReplayStep[],
  otherwise: ReplayStep[] = [],
): ReplayStep => dynamic((ctx) => (test(ctx) ? then : otherwise));
export const notify = (text: string): ReplayStep => ({ kind: "notify", text });

export const status = (agent: AgentId, s: AgentStatus, note?: string): ReplayStep =>
  emit({ type: "agent.status", agent, status: s, ...(note ? { note } : {}) });
export const tool = (agent: AgentId, label: string): ReplayStep => emit({ type: "agent.tool", agent, label });
export const log = (message: string, agent?: AgentId, level: "info" | "warn" = "info"): ReplayStep =>
  emit({ type: "log", level, message, ...(agent ? { agent } : {}) });
/** A query to the synthetic "registre-ia" MCP server (S5). */
export const mcp = (agent: AgentId, toolName: string, args: string, result: string): ReplayStep =>
  emit({ type: "mcp.call", agent, server: MCP_SERVER_NAME, tool: toolName, args, result });
/** A Memory tool command on the run's memory files (S3). */
export const memoryTool = (command: string, path: string, agent: AgentId = "coordinator"): ReplayStep =>
  emit({ type: "memory.tool", agent, command, path });

/** Separator used by the live engines before a revision (kept identical so the UI renders both alike). */
export const REVISION_SEPARATOR = "\n\n---\n**Révision après contre-expertise**\n";
/** Separator used by the live engines before a deep-dive investigation (S10). */
export const deepDiveSeparator = (iteration: number): string => `\n\n---\n**Approfondissement n° ${iteration}**\n`;
