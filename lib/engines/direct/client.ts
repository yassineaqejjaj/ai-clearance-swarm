/**
 * Claude client plumbing shared by the direct engine and the Messager (lib/notify.ts):
 * injectable client factory (tests run without network), model per tier, usage/cost meter.
 *
 * Server-only module. Written without TypeScript-only runtime syntax (no parameter properties, no enums)
 * so scripts can run it with `node --experimental-strip-types`.
 */

import Anthropic from "@anthropic-ai/sdk";
import { AGENTS, DEFAULT_MODELS, type AgentId } from "../../agents.ts";
import type { RunEvent } from "../../protocol.ts";

export type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
export type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type BetaStreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];

/** The subset of a streamed request the engine relies on (satisfied by the SDK's BetaMessageStream). */
export interface ClaudeStream {
  on(event: "text", listener: (text: string) => void): unknown;
  finalMessage(): Promise<BetaMessage>;
}

/** The subset of the SDK client the engine relies on (lets tests inject canned responses). */
export interface ClaudeClient {
  beta: {
    messages: {
      stream(params: BetaStreamParams, options?: { signal?: AbortSignal }): ClaudeStream;
    };
  };
}

export type ClientFactory = () => ClaudeClient;

const defaultFactory: ClientFactory = () => new Anthropic({ maxRetries: 3 });
let factory: ClientFactory = defaultFactory;

/** Replaces the client factory (tests). Pass null to restore the real SDK client. */
export function setClientFactory(next: ClientFactory | null): void {
  factory = next ?? defaultFactory;
}

export function createClient(): ClaudeClient {
  return factory();
}

/** Server-side fallbacks (policy declines retried on a substitute model). */
export const BETAS = ["server-side-fallback-2026-07-01"];

export type Tier = "lead" | "specialist" | "fast";

export function modelForTier(tier: Tier): string {
  const env =
    tier === "lead"
      ? process.env.CLEARANCE_MODEL_LEAD
      : tier === "specialist"
        ? process.env.CLEARANCE_MODEL_SPECIALIST
        : process.env.CLEARANCE_MODEL_FAST;
  return env?.trim() || DEFAULT_MODELS[tier];
}

export function modelFor(agent: AgentId): string {
  return modelForTier(AGENTS[agent].tier);
}

export function hasLiveCredentials(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

// ---------------------------------------------------------------------------------------------
// Usage and cost (display only)
// ---------------------------------------------------------------------------------------------

/** USD per million tokens (input, output). Cache reads 10 % of input, 5-minute cache writes 125 %. */
const PRICES: { match: string; input: number; output: number }[] = [
  { match: "opus", input: 4, output: 20 },
  { match: "sonnet", input: 2, output: 10 },
  { match: "haiku", input: 0.1, output: 0.5 },
];
const CACHE_READ_MULTIPLIER = 0.1;
const CACHE_WRITE_MULTIPLIER = 1.25;

function priceFor(model: string): { input: number; output: number } {
  const id = model.toLowerCase();
  return PRICES.find((p) => id.includes(p.match)) ?? PRICES[0];
}

export class UsageMeter {
  input = 0;
  output = 0;
  cost = 0;

  add(message: BetaMessage): void {
    const u = message.usage;
    if (!u) return;
    // With server-side fallbacks, top-level usage covers only the attempt that produced the message;
    // usage.iterations (when present) is the per-attempt source of truth.
    const parts =
      u.iterations && u.iterations.length > 0
        ? u.iterations.map((it) => ({ ...it, model: ("model" in it && typeof it.model === "string" && it.model) || message.model }))
        : [{ ...u, model: message.model }];
    for (const part of parts) {
      const inputTokens = part.input_tokens ?? 0;
      const outputTokens = part.output_tokens ?? 0;
      const cacheWrite = part.cache_creation_input_tokens ?? 0;
      const cacheRead = part.cache_read_input_tokens ?? 0;
      this.input += inputTokens + cacheWrite + cacheRead;
      this.output += outputTokens;
      const price = priceFor(part.model ?? "");
      this.cost +=
        ((inputTokens + cacheWrite * CACHE_WRITE_MULTIPLIER + cacheRead * CACHE_READ_MULTIPLIER) * price.input +
          outputTokens * price.output) /
        1_000_000;
    }
  }

  event(startedAt: number): Extract<RunEvent, { type: "metrics" }> {
    return {
      type: "metrics",
      elapsedMs: Date.now() - startedAt,
      inputTokens: this.input,
      outputTokens: this.output,
      costUsd: Math.round(this.cost * 10_000) / 10_000,
    };
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Anthropic.APIError) {
    // Status + server message only: never headers (they could carry credentials).
    return `API ${error.status ?? "?"} : ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export function isApiError(error: unknown): boolean {
  return error instanceof Anthropic.APIError;
}
