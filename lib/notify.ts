/**
 * The Messager (stretch goal S6): one-line French status updates posted to the team channel.
 *
 * Engine-agnostic: `withMessenger(ctx)` wraps `ctx.emit`, derives milestones from the events that pass
 * through (plan sent, each report in, auditor challenges, verdict flip, escalation, vote result,
 * dossier ready, deep dive), writes the line with the fast model (Haiku) when an API key exists — else
 * a template — and emits { type: "notify", channel, text, delivered }. When SLACK_WEBHOOK_URL is set the
 * line is also POSTed there (ordered queue, 5 s timeout). Nothing here can block or break a run: the
 * queue runs beside the engine, every failure falls back to the template, and the terminal
 * run.completed is released once the queue has drained (bounded wait).
 *
 * Applied to the live engines only (lib/engines/index.ts): the replay scripts its own notify events.
 * Server-only. No TypeScript-only runtime syntax.
 */

import { AGENTS, SPECIALISTS, type AgentId } from "./agents.ts";
import { RISK_LABEL, VERDICT_LABEL, type RiskClass, type Verdict } from "./dossier.ts";
import { UsageMeter, createClient, hasLiveCredentials, modelForTier } from "./engines/direct/client.ts";
import type { EngineContext, RunEvent } from "./protocol.ts";

const LINE_TIMEOUT_MS = 6_000;
const SLACK_TIMEOUT_MS = 5_000;
/** Longest wait for pending lines once the engine has finished. */
const DRAIN_TIMEOUT_MS = 10_000;
const MAX_LINE_CHARS = 240;
const MAX_QUEUED = 40;

interface Milestone {
  /** What happened, for the model (short label). */
  step: string;
  /** The facts, already phrased: used as-is when no model is available. */
  template: string;
}

interface MessengerState {
  inner: EngineContext["emit"];
  signal: AbortSignal;
  channel: string;
  webhook: string | null;
  meter: UsageMeter;
  queue: Promise<void>;
  queued: number;
  /** Set once the run is over: nothing is emitted afterwards. */
  closed: boolean;
  /** After the engine finished, lines are written from templates (no model wait). */
  hurry: boolean;
  completion: Promise<void> | null;
  started: boolean;
  // milestone tracking
  reported: Set<AgentId>;
  challenges: { total: number; blocking: number };
  lastVerdict: { verdict: Verdict; riskClass: RiskClass } | null;
  dossierReady: boolean;
}

const states = new WeakMap<EngineContext, MessengerState>();

function clip(text: string, max = MAX_LINE_CHARS): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function webhookUrl(): string | null {
  const raw = process.env.SLACK_WEBHOOK_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    // Slack incoming webhooks only: anything else would turn milestones into an outbound request
    // to an arbitrary host (SSRF).
    const slack =
      url.protocol === "https:" &&
      url.hostname === "hooks.slack.com" &&
      url.port === "" &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith("/services/");
    return slack ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Wraps an engine context so the Messager follows the run. */
export function withMessenger(ctx: EngineContext): EngineContext {
  const state: MessengerState = {
    inner: ctx.emit,
    signal: ctx.signal,
    channel: process.env.SLACK_CHANNEL_LABEL?.trim() || "#comite-ia",
    webhook: webhookUrl(),
    meter: new UsageMeter(),
    queue: Promise.resolve(),
    queued: 0,
    closed: false,
    hurry: false,
    completion: null,
    started: false,
    reported: new Set(),
    challenges: { total: 0, blocking: 0 },
    lastVerdict: null,
    dossierReady: false,
  };
  const wrapped: EngineContext = { ...ctx, emit: (event) => onEvent(state, event) };
  states.set(wrapped, state);
  return wrapped;
}

/** USD spent so far by the Messager on this (wrapped) context; 0 when the context is not wrapped. */
export function messengerCostUsd(ctx: EngineContext): number {
  return states.get(ctx)?.meter.cost ?? 0;
}

/**
 * Waits (bounded) for the Messager's pending lines. Call it after the engine returned or threw:
 * pending lines are emitted before the route closes the stream. Never rejects.
 */
export async function settleMessenger(ctx: EngineContext): Promise<void> {
  const state = states.get(ctx);
  if (!state) return;
  if (state.completion) return state.completion;
  await drain(state);
  state.closed = true;
}

function onEvent(state: MessengerState, event: RunEvent): void {
  if (state.closed) return;
  switch (event.type) {
    case "run.started":
      state.started = true;
      state.inner(event.roster.includes("messenger") ? event : { ...event, roster: [...event.roster, "messenger"] });
      return;
    case "metrics":
      // The Messager's own model usage is part of the run's cost.
      state.inner({
        ...event,
        inputTokens: event.inputTokens + state.meter.input,
        outputTokens: event.outputTokens + state.meter.output,
        costUsd: Math.round((event.costUsd + state.meter.cost) * 10_000) / 10_000,
      });
      return;
    case "run.completed":
      // Release the terminal event once the pending lines are out (bounded).
      state.completion ??= drain(state).then(() => {
        if (state.closed) return;
        if (state.started) state.inner({ type: "agent.status", agent: "messenger", status: "done" });
        state.closed = true;
        state.inner(event);
      });
      return;
    case "run.error":
      state.closed = true;
      state.inner(event);
      return;
    default:
      state.inner(event);
  }
  const milestone = milestoneOf(state, event);
  if (milestone) enqueue(state, milestone);
}

async function drain(state: MessengerState): Promise<void> {
  state.hurry = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    state.queue,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, DRAIN_TIMEOUT_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
}

// ---------------------------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------------------------

function milestoneOf(state: MessengerState, event: RunEvent): Milestone | null {
  switch (event.type) {
    case "coordinator.plan": {
      const names = event.briefs.map((b) => AGENTS[b.agent].name).join(", ");
      return {
        step: "Plan envoyé aux spécialistes",
        template: `Plan envoyé : ${event.briefs.length} briefs partis en un seul message (${names}).`,
      };
    }
    case "handoff": {
      if (event.kind !== "report" || state.dossierReady) return null;
      const isSpecialist = SPECIALISTS.includes(event.from);
      if (!isSpecialist && event.from !== "senior") return null;
      if (state.reported.has(event.from)) return null;
      state.reported.add(event.from);
      const name = AGENTS[event.from].name;
      return event.from === "senior"
        ? { step: "Avis de l'associé·e senior", template: `${name} : ${event.label}` }
        : { step: `Rapport reçu de ${name}`, template: `${name} a rendu son analyse : ${event.label}` };
    }
    case "critic.challenge":
      state.challenges.total += 1;
      if (event.challenge.severity === "bloquant") state.challenges.blocking += 1;
      return null;
    case "critic.verdict": {
      const { total, blocking } = state.challenges;
      return {
        step: "Contre-expertise de l'auditeur",
        template:
          total > 0
            ? `Contre-expertise : ${total} conclusion${total > 1 ? "s" : ""} contestée${total > 1 ? "s" : ""}${
                blocking > 0 ? `, dont ${blocking} bloquante${blocking > 1 ? "s" : ""}` : ""
              }.`
            : "Contre-expertise : analyses validées sans contestation.",
      };
    }
    case "verdict.update": {
      const previous = state.lastVerdict;
      state.lastVerdict = { verdict: event.verdict, riskClass: event.riskClass };
      if (!previous || (previous.verdict === event.verdict && previous.riskClass === event.riskClass)) return null;
      if (state.dossierReady) return null;
      return {
        step: "Bascule du verdict",
        template: `Le verdict bascule : ${VERDICT_LABEL[previous.verdict]} (${RISK_LABEL[previous.riskClass]}) → ${
          VERDICT_LABEL[event.verdict]
        } (${RISK_LABEL[event.riskClass]}).`,
      };
    }
    case "escalation":
      return {
        step: "Escalade",
        template: `Escalade : ${AGENTS[event.from].name} confie la qualification à ${AGENTS[event.to].name}. ${event.reason}`,
      };
    case "vote.result":
      return {
        step: "Résultat du vote",
        template: `Vote du Juriste : ${event.tally.OUI} oui, ${event.tally.NON} non, ${event.tally.NUANCE} nuancé — ${event.decision}`,
      };
    case "dossier.ready": {
      state.dossierReady = true;
      const d = event.dossier;
      const n = Array.isArray(d.conditions) ? d.conditions.length : 0;
      return {
        step: "Dossier de décision prêt",
        template: `Dossier prêt pour le comité : ${VERDICT_LABEL[d.verdict] ?? d.verdict}, ${RISK_LABEL[d.riskClass] ?? d.riskClass}, ${n} condition${
          n > 1 ? "s" : ""
        } avant mise en production.`,
      };
    }
    case "deepdive.question":
      return {
        step: `Approfondissement n° ${event.iteration}`,
        template: `Approfondissement n° ${event.iteration} confié à ${AGENTS[event.investigator].name} : ${event.question}`,
      };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Ordered queue: write the line, post it, emit the notify event
// ---------------------------------------------------------------------------------------------

function enqueue(state: MessengerState, milestone: Milestone): void {
  if (state.queued >= MAX_QUEUED) return;
  state.queued += 1;
  // processMilestone() never rejects; the catch is a belt-and-braces guard against unhandled rejections.
  state.queue = state.queue.then(() => processMilestone(state, milestone)).catch(() => undefined);
}

async function processMilestone(state: MessengerState, milestone: Milestone): Promise<void> {
  if (state.closed || state.signal.aborted) return;
  const template = clip(milestone.template);
  state.inner({ type: "agent.status", agent: "messenger", status: "working", note: milestone.step });
  const text = state.hurry ? template : await writeLine(state, milestone, template);
  if (state.closed || state.signal.aborted) return;
  const delivered = state.webhook ? await postToSlack(state.webhook, text) : false;
  if (state.closed || state.signal.aborted) return;
  state.inner({ type: "notify", channel: state.channel, text, delivered });
  state.inner({ type: "agent.status", agent: "messenger", status: "waiting" });
}

/** One line from the fast model; the template whenever anything goes wrong. */
async function writeLine(state: MessengerState, milestone: Milestone, template: string): Promise<string> {
  if (!hasLiveCredentials()) return template;
  try {
    const signal = AbortSignal.any([state.signal, AbortSignal.timeout(LINE_TIMEOUT_MS)]);
    const stream = createClient().beta.messages.stream(
      {
        model: modelForTier("fast"),
        max_tokens: 1_024,
        thinking: { type: "adaptive" },
        output_config: { effort: "low" },
        system: [
          {
            type: "text",
            text: `Tu es « ${AGENTS.messenger.name} » de l'essaim AI Clearance (Devoteam). Tu publies dans le canal ${state.channel} UNE seule ligne en français (typographie française), 30 mots au plus, factuelle et sobre : sans markdown, sans emoji, sans guillemets autour de la ligne. Reprends uniquement les faits fournis, n'en ajoute aucun. Les données sont fictives.`,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages: [{ role: "user", content: `Étape : ${milestone.step}\nFaits : ${template}\n\nÉcris la ligne.` }],
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
      { signal },
    );
    const message = await stream.finalMessage();
    state.meter.add(message);
    if (message.stop_reason !== "end_turn") return template;
    const line = message.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean);
    const cleaned = line?.replace(/^["«»“”\s]+|["«»“”\s]+$/g, "").replace(/\*\*/g, "");
    return cleaned ? clip(cleaned) : template;
  } catch {
    return template;
  }
}

/** Escapes the three characters Slack interprets in message text. */
export function slackEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function postToSlack(url: string, text: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Slack control sequences (<!channel>, <url|label>) are neutralised: the text is model output.
      body: JSON.stringify({ text: slackEscape(text) }),
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
      redirect: "error",
    });
    // Drain the body so the connection can be reused.
    await response.text().catch(() => "");
    return response.ok;
  } catch {
    return false;
  }
}
