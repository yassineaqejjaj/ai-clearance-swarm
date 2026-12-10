/**
 * Recording format for the replay engine, plus the tiny builder helpers recordings are written with.
 *
 * A recording is an ordered script of steps. The player (lib/engines/replay.ts) walks it, emitting
 * RunEvents exactly as a live engine would: same shapes, same ordering rules, same pacing feel.
 * Recordings are plain typed data, so the wire contract (lib/protocol.ts) is enforced at compile time.
 */

import type { AgentId } from "../agents";
import type { AgentStatus, RunEvent } from "../protocol";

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
   * Simulated model usage, in relative weights. The player normalises all weights of the script so
   * the run ends exactly on the recording's totals. `input` models the prompt of a model call,
   * `output` the non-streamed output (thinking, structured JSON).
   */
  | { kind: "usage"; input: number; output?: number }
  /**
   * Emit memory.recalled with the items the browser sent (request.memory), only if there are any.
   * `extraLog` is an additional narration line shown when memory is present.
   */
  | { kind: "recall"; extraLog?: string }
  /** Branch on whether the organisation's memory was provided with the request. */
  | { kind: "branch"; withMemory: ReplayStep[]; withoutMemory: ReplayStep[] };

export interface Recording {
  caseId: string;
  /** Token totals reached at the end of the run (cost is derived from them). */
  totals: { inputTokens: number; outputTokens: number };
  steps: ReplayStep[];
}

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

export const status = (agent: AgentId, s: AgentStatus, note?: string): ReplayStep =>
  emit({ type: "agent.status", agent, status: s, ...(note ? { note } : {}) });
export const tool = (agent: AgentId, label: string): ReplayStep => emit({ type: "agent.tool", agent, label });
export const log = (message: string, agent?: AgentId, level: "info" | "warn" = "info"): ReplayStep =>
  emit({ type: "log", level, message, ...(agent ? { agent } : {}) });

/** Separator used by the live engines before a revision (kept identical so the UI renders both alike). */
export const REVISION_SEPARATOR = "\n\n---\n**Révision après contre-expertise**\n";
