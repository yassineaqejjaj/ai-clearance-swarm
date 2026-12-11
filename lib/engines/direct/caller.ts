/**
 * Streaming request helper of the direct engine: one manual agentic loop for every call.
 *
 * - Always streams (text deltas forwarded to the stage), adaptive thinking, effort via output_config,
 *   server-side fallbacks "default" (beta header), no prefill, tool_choice left on auto.
 * - Client tools (registry + memory) run concurrently; ALL tool_result blocks go back in ONE user message.
 * - stop_reason checks: refusal (never run that turn's tools), max_tokens, pause_turn, iteration cap.
 * - A tool input the SDK could not parse at all (eager input streaming) re-issues the turn (capped);
 *   API errors are rethrown (the SDK already retried transient ones).
 *
 * Server-only. No TypeScript-only runtime syntax (runs under node --experimental-strip-types).
 */

import type Anthropic from "@anthropic-ai/sdk";
import { AGENTS, type AgentId } from "../../agents.ts";
import type { EngineContext } from "../../protocol.ts";
import {
  BETAS,
  isApiError,
  modelFor,
  type BetaMessage,
  type BetaMessageParam,
  type ClaudeClient,
  type UsageMeter,
} from "./client.ts";

export type BetaTextBlockParam = Anthropic.Beta.Messages.BetaTextBlockParam;
type BetaToolUnion = Anthropic.Beta.Messages.BetaToolUnion;
type BetaToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;
type BetaToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;
export type Effort = "low" | "medium" | "high";
export type JsonSchema = { [key: string]: unknown };

export const DELTA_FLUSH_MS = 80;
const MAX_PAUSE_RESUMES = 3;
const MAX_JSON_RETRIES = 2;
export const DEFAULT_TOOL_ITERATIONS = 6;
/** Characters of a tool result sent back to the model (bounded context). */
const MAX_TOOL_RESULT_CHARS = 12_000;

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export class AgentError extends Error {
  readonly agent: AgentId;
  /** A refusal must not be retried with a reworded prompt. */
  readonly refusal: boolean;

  constructor(agent: AgentId, message: string, refusal = false) {
    super(message);
    this.name = "AgentError";
    this.agent = agent;
    this.refusal = refusal;
  }
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("Analyse interrompue.");
}

// ---------------------------------------------------------------------------------------------
// Client tools
// ---------------------------------------------------------------------------------------------

export interface ToolOutcome {
  content: string;
  isError: boolean;
}

/** A tool the engine executes itself. `run` receives the untrusted model input and must validate it. */
export interface ClientTool {
  name: string;
  definition: BetaToolUnion;
  run(input: unknown): Promise<ToolOutcome> | ToolOutcome;
}

// ---------------------------------------------------------------------------------------------
// Throttled delta emitter
// ---------------------------------------------------------------------------------------------

/**
 * Batches streamed text into agent.delta events every ~80 ms. Optionally hides a trailing marker
 * line (VERDICT_PROVISOIRE) so the machine-readable line never flashes on stage.
 */
export class DeltaEmitter {
  private full = "";
  private sent = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly emit: EngineContext["emit"];
  private readonly agent: AgentId;
  private readonly hideMarker: string | null;

  constructor(emit: EngineContext["emit"], agent: AgentId, hideMarker: string | null) {
    this.emit = emit;
    this.agent = agent;
    this.hideMarker = hideMarker;
  }

  push(text: string): void {
    this.full += text;
    if (!this.timer) this.timer = setTimeout(() => this.flush(), DELTA_FLUSH_MS);
  }

  /** Emit what is safe to show. `final` releases any held-back tail that turned out not to be the marker. */
  flush(final = false): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const end = this.safeEnd(final);
    if (end > this.sent) {
      this.emit({ type: "agent.delta", agent: this.agent, text: this.full.slice(this.sent, end) });
      this.sent = end;
    }
  }

  close(): void {
    this.flush(true);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private safeEnd(final: boolean): number {
    if (!this.hideMarker) return this.full.length;
    const at = this.lastLineMarker();
    if (at >= 0) return Math.max(at, this.sent);
    if (final) return this.full.length;
    const lineStart = this.full.lastIndexOf("\n") + 1;
    const tail = this.full.slice(lineStart).trimStart();
    if (tail.length > 0 && this.hideMarker.startsWith(tail)) return Math.max(lineStart, this.sent);
    return this.full.length;
  }

  private lastLineMarker(): number {
    if (!this.hideMarker) return -1;
    let found = -1;
    let from = 0;
    for (;;) {
      const at = this.full.indexOf(this.hideMarker, from);
      if (at < 0) return found;
      const lineStart = this.full.lastIndexOf("\n", at - 1) + 1;
      if (this.full.slice(lineStart, at).trim() === "") found = lineStart;
      from = at + this.hideMarker.length;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Caller
// ---------------------------------------------------------------------------------------------

export interface CallOptions {
  agent: AgentId;
  system: BetaTextBlockParam[];
  messages: BetaMessageParam[];
  effort: Effort;
  maxTokens: number;
  model?: string;
  /** Structured output (output_config.format json_schema) for the final answer. */
  format?: JsonSchema;
  onText?: (text: string) => void;
  tools?: ClientTool[];
  /** Cap on tool rounds (default 6). */
  maxIterations?: number;
  /** Extra abort signal (e.g. a timeout) combined with the run's signal. */
  signal?: AbortSignal;
}

export interface CallResult {
  message: BetaMessage;
  /** Text of the final assistant message. */
  text: string;
  /** Text of every assistant turn of the loop, in order. */
  allText: string;
  /** Number of tool calls executed. */
  toolCalls: number;
}

/** Shown on stage when a streamed turn is re-issued after a dropped stream. */
export const RETRY_NOTICE = "\n\n*(flux interrompu — nouvelle tentative)*\n\n";

export class Caller {
  private readonly client: ClaudeClient;
  private readonly signal: AbortSignal;
  private readonly meter: UsageMeter;

  constructor(client: ClaudeClient, signal: AbortSignal, meter: UsageMeter) {
    this.client = client;
    this.signal = signal;
    this.meter = meter;
  }

  /** Streams a request and runs the client-tool loop until the model ends its turn. */
  async run(opts: CallOptions): Promise<CallResult> {
    const name = AGENTS[opts.agent].name;
    const signal = opts.signal ? AbortSignal.any([this.signal, opts.signal]) : this.signal;
    const tools = opts.tools ?? [];
    const byName = new Map(tools.map((t) => [t.name, t]));
    const maxIterations = Math.max(1, opts.maxIterations ?? DEFAULT_TOOL_ITERATIONS);
    const conversation: BetaMessageParam[] = [...opts.messages];
    let allText = "";
    let toolCalls = 0;
    let rounds = 0;
    let pauses = 0;
    let jsonRetries = 0;
    // Text streamed during the current attempt: if the attempt fails after streaming, the stage is told
    // that what follows is a fresh attempt (the final agent.output replaces the whole text anyway).
    let streamed = false;
    const onText = opts.onText
      ? (text: string) => {
          streamed = true;
          opts.onText?.(text);
        }
      : undefined;

    for (;;) {
      throwIfAborted(signal);
      let message: BetaMessage;
      streamed = false;
      try {
        message = await this.once({ ...opts, onText }, conversation, tools, signal);
        jsonRetries = 0;
      } catch (error) {
        // Unparseable eager tool input or a dropped stream (not an APIError): re-issue the turn, capped.
        if (signal.aborted || isApiError(error) || jsonRetries >= MAX_JSON_RETRIES) throw error;
        jsonRetries += 1;
        if (streamed) opts.onText?.(RETRY_NOTICE);
        continue;
      }
      const turnText = textOf(message);
      if (turnText) allText += (allText ? "\n\n" : "") + turnText;

      // A refusal can cut a tool_use off mid-input: never run that turn's tools.
      if (message.stop_reason === "refusal") {
        throw new AgentError(opts.agent, `${name} : le modèle a refusé de répondre.`, true);
      }
      if (message.stop_reason === "pause_turn") {
        if (pauses >= MAX_PAUSE_RESUMES) throw new AgentError(opts.agent, `${name} : tour resté en pause.`);
        pauses += 1;
        conversation.push({ role: "assistant", content: message.content });
        continue;
      }
      if (message.stop_reason === "max_tokens") {
        throw new AgentError(opts.agent, `${name} : réponse tronquée (limite de tokens atteinte).`);
      }
      const uses = message.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
      if (message.stop_reason !== "tool_use" || uses.length === 0) {
        if (!turnText) throw new AgentError(opts.agent, `${name} : réponse vide.`);
        return { message, text: turnText, allText, toolCalls };
      }

      rounds += 1;
      if (rounds > maxIterations + 1) {
        throw new AgentError(opts.agent, `${name} : trop d'appels d'outils sans conclusion.`);
      }
      const capped = rounds > maxIterations;
      const results: BetaToolResultBlockParam[] = await Promise.all(
        uses.map(async (use): Promise<BetaToolResultBlockParam> => {
          if (capped) {
            return {
              type: "tool_result",
              tool_use_id: use.id,
              is_error: true,
              content: "Limite d'appels d'outils atteinte : rédige maintenant ta réponse finale sans nouvel appel.",
            };
          }
          const tool = byName.get(use.name);
          if (!tool) {
            return { type: "tool_result", tool_use_id: use.id, is_error: true, content: `Outil inconnu : ${use.name}.` };
          }
          toolCalls += 1;
          let outcome: ToolOutcome;
          try {
            outcome = await tool.run(use.input);
          } catch (error) {
            outcome = { content: `Erreur de l'outil : ${error instanceof Error ? error.message : String(error)}`, isError: true };
          }
          const content =
            outcome.content.length > MAX_TOOL_RESULT_CHARS
              ? `${outcome.content.slice(0, MAX_TOOL_RESULT_CHARS)}\n… (tronqué)`
              : outcome.content || "(vide)";
          return { type: "tool_result", tool_use_id: use.id, content, ...(outcome.isError ? { is_error: true } : {}) };
        }),
      );
      throwIfAborted(signal);
      conversation.push({ role: "assistant", content: message.content });
      conversation.push({ role: "user", content: results });
    }
  }

  /** Structured output (output_config.format json_schema), parsed and checked by `guard`. */
  async structured<T>(opts: CallOptions & { schema: JsonSchema; guard: (v: unknown) => v is T }): Promise<T> {
    const { text } = await this.run({ ...opts, format: opts.schema });
    return parseStructured(opts.agent, text, opts.guard);
  }

  private async once(
    opts: CallOptions,
    conversation: BetaMessageParam[],
    tools: ClientTool[],
    signal: AbortSignal,
  ): Promise<BetaMessage> {
    const stream = this.client.beta.messages.stream(
      {
        model: opts.model ?? modelFor(opts.agent),
        max_tokens: opts.maxTokens,
        system: opts.system,
        messages: conversation,
        thinking: { type: "adaptive" },
        output_config: {
          effort: opts.effort,
          ...(opts.format ? { format: { type: "json_schema" as const, schema: opts.format } } : {}),
        },
        ...(tools.length > 0 ? { tools: tools.map((t) => t.definition) } : {}),
        betas: BETAS,
        fallbacks: "default",
      },
      { signal },
    );
    if (opts.onText) stream.on("text", opts.onText);
    const message = await stream.finalMessage();
    this.meter.add(message);
    return message;
  }
}

export function textOf(message: BetaMessage): string {
  return message.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("")
    .trim();
}

export function parseStructured<T>(agent: AgentId, text: string, guard: (v: unknown) => v is T): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AgentError(agent, `${AGENTS[agent].name} : JSON structuré illisible.`);
  }
  if (!guard(parsed)) {
    throw new AgentError(agent, `${AGENTS[agent].name} : JSON structuré non conforme au schéma.`);
  }
  return parsed;
}
