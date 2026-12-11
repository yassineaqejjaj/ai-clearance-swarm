import type { EngineContext, EngineId, RunRequest } from "../protocol";
import { runReplay } from "./replay";
import { runDirect } from "./direct";
import { runManaged } from "./managed";
import { settleMessenger, withMessenger } from "../notify";

export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Live engines fail closed in production: a public deployment with an API key but no
 * CLEARANCE_ACCESS_CODE would let anyone spend the key's budget. Set CLEARANCE_ALLOW_OPEN_LIVE=1
 * to opt out explicitly (e.g. a deployment already behind an authenticating proxy).
 */
export function liveLockedReason(): string | null {
  if (!hasApiKey()) return null;
  if (process.env.NODE_ENV !== "production") return null;
  if (process.env.CLEARANCE_ACCESS_CODE) return null;
  if (process.env.CLEARANCE_ALLOW_OPEN_LIVE === "1") return null;
  return "Moteurs en direct désactivés : définissez CLEARANCE_ACCESS_CODE sur ce déploiement.";
}

export function managedConfigured(): boolean {
  return Boolean(process.env.MANAGED_COORDINATOR_ID && process.env.MANAGED_ENVIRONMENT_ID && hasApiKey());
}

/** Which engines this deployment can run right now. */
export function availableEngines(): EngineId[] {
  const engines: EngineId[] = ["replay"];
  if (!hasApiKey() || liveLockedReason()) return engines;
  engines.push("direct");
  if (managedConfigured()) engines.push("managed");
  return engines;
}

export function resolveEngine(requested: RunRequest["engine"]): EngineId {
  const available = availableEngines();
  const wanted = requested && requested !== "auto" ? requested : (process.env.CLEARANCE_ENGINE ?? "auto");
  if (wanted !== "auto" && available.includes(wanted as EngineId)) return wanted as EngineId;
  if (available.includes("managed")) return "managed";
  if (available.includes("direct")) return "direct";
  return "replay";
}

export async function runEngine(engine: EngineId, ctx: EngineContext): Promise<void> {
  switch (engine) {
    case "replay":
      return runReplay(ctx);
    case "direct":
      return withMessengerRun(ctx, runDirect);
    case "managed":
      return withMessengerRun(ctx, runManaged);
  }
}

/**
 * Live engines run with the Messager (S6, lib/notify.ts) following the run. The replay is not wrapped:
 * it scripts its own notify events. Pending Slack lines are flushed (bounded) before the stream closes,
 * whether the engine completed or threw.
 */
async function withMessengerRun(ctx: EngineContext, run: (ctx: EngineContext) => Promise<void>): Promise<void> {
  const wrapped = withMessenger(ctx);
  try {
    await run(wrapped);
  } finally {
    await settleMessenger(wrapped);
  }
}
