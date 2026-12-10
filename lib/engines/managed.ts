/**
 * Managed engine: the swarm runs on Claude Managed Agents (provisioned by scripts/setup-managed.ts).
 *
 * One session per run, agent = the coordinator (MANAGED_COORDINATOR_ID), whose roster holds the
 * four specialists and the auditor. The coordinator plans, delegates and synthesises server-side;
 * this module only follows the session's event stream and translates it into RunEvents
 * (lib/protocol.ts), so the War Room UI cannot tell it from the other engines.
 *
 * Event mapping (primary stream = the coordinator's thread):
 *   session.thread_created / thread_status_running / thread_status_idle
 *       -> agent.status (agent_name mapped to an AgentId through AGENTS[*].name)
 *   agent.thread_message_sent (coordinator -> X)
 *       -> handoff "brief" (+ coordinator.plan once the specialists are briefed);
 *          after the audit, a message to a specialist is the forwarded challenge -> handoff "challenge"
 *   agent.thread_message_received (X -> coordinator)
 *       -> handoff "report" (or "revision" after a challenge) + agent.output (headline = "**Conclusion :**")
 *          Juriste AI Act: VERDICT_PROVISOIRE line -> verdict.update (the live gauge can flip)
 *          Auditeur·rice: CHALLENGE|… lines -> critic.challenge, VERDICT: … -> critic.verdict
 *   agent.message (+ event_delta previews)        -> agent.delta for the coordinator
 *   agent.tool_use                                -> agent.tool (and rule-based answer when it asks)
 *   span.model_request_end, session.usage         -> metrics
 *   workflow_run.*                                -> log lines (runs are reserved to portfolio reviews)
 *   session.error                                 -> log warn
 * Each specialist's own thread stream is opened in the background to forward its text live
 * (agent.delta); the report received by the coordinator stays the authoritative agent.output.
 * The run ends at session.status_idle(end_turn) with no open workflow run; the coordinator's final
 * answer carries one <dossier>{json}</dossier> and one <memory>{json}</memory> block.
 * Sessions are never archived or deleted: they stay in the Console as the audit trail.
 *
 * Server-only module.
 */

import Anthropic from "@anthropic-ai/sdk";
import { AGENTS, ROSTER, SPECIALISTS, type AgentId } from "../agents";
import { CUSTOM_CASE_ID, findCase } from "../cases";
import { isDossier, type Dossier, type RiskClass, type Verdict } from "../dossier";
import type { AgentStatus, Challenge, EngineContext, MemoryItem, Severity } from "../protocol";

type StreamEvent = Anthropic.Beta.Sessions.BetaManagedAgentsStreamSessionEvents;
type ListedEvent = Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;
type ContentBlock = Anthropic.Beta.Sessions.BetaManagedAgentsAgentThreadMessageReceivedEvent["content"][number];
type ToolUseEvent = Anthropic.Beta.Sessions.BetaManagedAgentsAgentToolUseEvent;

// ---------------------------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------------------------

/** Session spend cap, in USD cents ("2000" = $20.00). */
const BUDGET_CENTS = "2000";
/** Hard stop for one run (the API route allows 800 s). */
const RUN_TIMEOUT_MS = 12 * 60_000;
const MAX_STREAM_RECONNECTS = 3;
const MAX_THREAD_STREAMS = 12;
const PLAN_FLUSH_MS = 2_000;
const METRICS_INTERVAL_MS = 1_500;
const MAX_CHALLENGES = 4;
const MAX_MEMORY_ITEMS = 6;
const REVISION_SEPARATOR = "\n\n---\n**Révision après contre-expertise**\n";
/** Tools the agents may use when the server asks us: read-only access to their skill files. */
const READ_ONLY_TOOLS = new Set(["read", "glob", "grep"]);
/** Delegation tools of the coordinator: already shown on stage as handoffs. */
const SILENT_TOOLS = new Set(["send_to_agent", "list_agents"]);

/** USD per million tokens (input, output). Display only, used until the session reports its list cost. */
const PRICES: { match: string; input: number; output: number }[] = [
  { match: "opus", input: 4, output: 20 },
  { match: "sonnet", input: 2, output: 10 },
  { match: "haiku", input: 0.1, output: 0.5 },
];

function estimatedPrice(): { input: number; output: number } {
  const model = (process.env.CLEARANCE_MODEL_LEAD ?? "claude-opus-5-5").toLowerCase();
  return PRICES.find((p) => model.includes(p.match)) ?? PRICES[0];
}

const RISKS: RiskClass[] = ["INTERDIT", "HAUT_RISQUE", "RISQUE_LIMITE", "RISQUE_MINIMAL", "A_QUALIFIER"];
const SEVERITIES: Severity[] = ["bloquant", "majeur", "mineur"];

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

function describeError(error: unknown): string {
  if (error instanceof Anthropic.APIError) {
    // Status + server message only: never headers (they could carry credentials).
    return `API ${error.status ?? "?"} : ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function textOf(content: readonly ContentBlock[]): string {
  return content
    .map((block) => (block.type === "text" ? block.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

function normaliseName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const AGENT_BY_NAME = new Map<string, AgentId>(ROSTER.map((id) => [normaliseName(AGENTS[id].name), id]));

/** Maps a Managed Agents agent name (or a roster id) back to an AgentId. */
function agentFromName(name: string | null | undefined): AgentId | null {
  if (!name) return null;
  const exact = ROSTER.find((id) => AGENTS[id].name === name || id === name);
  return exact ?? AGENT_BY_NAME.get(normaliseName(name)) ?? null;
}

function headlineOf(text: string): string {
  const match = /^\s*\*\*Conclusion\s*:\*\*\s*(.+)$/m.exec(text);
  const line = match?.[1] ?? text.split("\n").find((l) => l.trim()) ?? "";
  return truncate(line.replace(/\*\*/g, "").trim(), 220);
}

function parseVerdictLine(text: string): { risk: RiskClass; role: string } | null {
  const matches = [...text.matchAll(/VERDICT_PROVISOIRE\s*:\s*([A-Z_]+)\s*\|\s*([A-Z_]+)/g)];
  const last = matches.at(-1);
  if (!last) return null;
  const risk = last[1] as RiskClass;
  return RISKS.includes(risk) ? { risk, role: last[2] } : null;
}

function verdictFromRisk(risk: RiskClass): Verdict {
  if (risk === "INTERDIT") return "NO_GO";
  if (risk === "HAUT_RISQUE" || risk === "A_QUALIFIER") return "GO_SOUS_CONDITIONS";
  return "GO";
}

// ---------------------------------------------------------------------------------------------
// Visible text: hides machine-readable lines and the coordinator's JSON blocks on stage
// ---------------------------------------------------------------------------------------------

const HIDDEN_LINE = /^\s*[-*]?\s*(VERDICT_PROVISOIRE\s*:|VERDICT\s*:|CHALLENGE\s*\|)/;
const MARKERS = ["VERDICT_PROVISOIRE:", "VERDICT:", "CHALLENGE|"];
const BLOCK_TAGS = ["dossier", "memory"];

function couldBecomeMarker(partialLine: string): boolean {
  const t = partialLine.trimStart().replace(/^[-*]\s*/, "");
  if (!t) return false;
  return HIDDEN_LINE.test(partialLine) || MARKERS.some((m) => m.startsWith(t.replace(/\s+/g, "")));
}

/** Removes complete <dossier>/<memory> blocks and cuts at an unclosed one (or a tag still being written). */
function withoutBlocks(text: string): string {
  let out = text;
  for (const tag of BLOCK_TAGS) out = out.replace(new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, "g"), "");
  const open = BLOCK_TAGS.map((tag) => out.indexOf(`<${tag}>`)).filter((i) => i >= 0);
  if (open.length > 0) out = out.slice(0, Math.min(...open));
  const lt = out.lastIndexOf("<");
  if (lt >= 0 && BLOCK_TAGS.some((tag) => `<${tag}>`.startsWith(out.slice(lt)))) out = out.slice(0, lt);
  return out;
}

/**
 * What the audience may see of an agent's raw text. Monotonic: as raw text grows, the result only
 * grows (a line that could still turn into a marker is held back until it is complete).
 */
function visibleText(raw: string, agent: AgentId, final: boolean): string {
  const text = agent === "coordinator" ? withoutBlocks(raw) : raw;
  const lines = text.split("\n");
  const tail = final ? null : (lines.pop() ?? "");
  const kept = lines.filter((line) => !HIDDEN_LINE.test(line));
  let out = kept.join("\n");
  if (lines.length > 0 && tail !== null) out += "\n";
  if (tail !== null && !couldBecomeMarker(tail)) out += tail;
  return out;
}

function displayText(raw: string, agent: AgentId): string {
  return visibleText(raw, agent, true).trim();
}

// ---------------------------------------------------------------------------------------------
// Live text: reconciles event_start / event_delta previews with the buffered agent.message
// ---------------------------------------------------------------------------------------------

class LiveText {
  private committed = "";
  /** Preview blocks per previewed event, keyed by content index (joined like textOf). */
  private readonly previews = new Map<string, string[]>();

  start(id: string): void {
    if (!this.previews.has(id)) this.previews.set(id, []);
  }

  delta(id: string, text: string, index = 0): void {
    const blocks = this.previews.get(id) ?? [];
    blocks[index] = (blocks[index] ?? "") + text;
    this.previews.set(id, blocks);
  }

  /** The buffered message is authoritative: it replaces its preview. */
  message(id: string, text: string): void {
    this.previews.delete(id);
    if (!text) return;
    this.committed = this.committed ? `${this.committed}\n\n${text}` : text;
  }

  /**
   * A model request ended: any preview it left without a buffered agent.message (error, interrupt,
   * reschedule) will never be reconciled and must not linger after committed text.
   */
  discardPreviews(): boolean {
    if (this.previews.size === 0) return false;
    this.previews.clear();
    return true;
  }

  get text(): string {
    const previews = [...this.previews.values()].map((blocks) => blocks.filter(Boolean).join("\n").trim());
    return [this.committed, ...previews].filter(Boolean).join("\n\n");
  }
}

/** Emits agent.delta for the growth of one connection's visible text. */
class DeltaForwarder {
  private emitted = "";
  private readonly sealed = new Set<string>();
  private readonly seen = new Set<string>();

  constructor(
    private readonly live: LiveText,
    private readonly agent: AgentId,
    private readonly emit: EngineContext["emit"],
  ) {}

  update(sourceId: string): void {
    this.seen.add(sourceId);
    const visible = visibleText(this.live.text, this.agent, false);
    if (!this.sealed.has(sourceId) && visible.startsWith(this.emitted) && visible.length > this.emitted.length) {
      this.emit({ type: "agent.delta", agent: this.agent, text: visible.slice(this.emitted.length) });
    }
    // Sealed messages (already replaced on stage by agent.output) and rare divergences only resync.
    this.emitted = visible;
  }

  /** Realigns on the current visible text without emitting (after previews were discarded). */
  resync(): void {
    this.emitted = visibleText(this.live.text, this.agent, false);
  }

  /** Called when the agent's report reached the coordinator: its text is now shown via agent.output. */
  seal(): void {
    for (const id of this.seen) this.sealed.add(id);
    this.emitted = visibleText(this.live.text, this.agent, false);
  }
}

// ---------------------------------------------------------------------------------------------
// Parsing of the auditor's reply and of the coordinator's final blocks
// ---------------------------------------------------------------------------------------------

interface ParsedAudit {
  challenges: { target: AgentId; severity: Severity; claim: string; issue: string }[];
  verdict: "VALIDE" | "A_REVOIR" | null;
  summary: string;
}

function parseAudit(text: string): ParsedAudit {
  const challenges: ParsedAudit["challenges"] = [];
  let verdict: ParsedAudit["verdict"] = null;
  let verdictLine = -1;
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    const challenge = /^\s*[-*]?\s*CHALLENGE\s*\|(.*)$/.exec(line);
    if (challenge) {
      const parts = challenge[1].split("|").map((p) => p.trim());
      if (parts.length < 4) return;
      const target = (SPECIALISTS as string[]).includes(parts[0].toLowerCase())
        ? (parts[0].toLowerCase() as AgentId)
        : agentFromName(parts[0]);
      const severity = parts[1].toLowerCase() as Severity;
      if (!target || !SPECIALISTS.includes(target) || !SEVERITIES.includes(severity)) return;
      challenges.push({ target, severity, claim: parts[2], issue: parts.slice(3).join(" — ") });
      return;
    }
    const v = /^\s*[-*]?\s*VERDICT\s*:\s*\**\s*(VALIDE|A_REVOIR)/.exec(line);
    if (v) {
      verdict = v[1] as "VALIDE" | "A_REVOIR";
      verdictLine = index;
    }
  });
  const after = verdictLine >= 0 ? lines.slice(verdictLine + 1).join("\n").trim() : "";
  const summary = after || headlineOf(displayText(text, "auditor"));
  return { challenges, verdict, summary };
}

function lastBlock(text: string, tag: string): string | null {
  const matches = [...text.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))];
  const body = matches.at(-1)?.[1];
  if (body === undefined) return null;
  return body
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

function parseMemory(text: string, source: string): MemoryItem[] {
  const body = lastBlock(text, "memory");
  if (!body) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  const items = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const out: MemoryItem[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const x = item as Record<string, unknown>;
    if (typeof x.key !== "string" || typeof x.fact !== "string" || !ROSTER.includes(x.agent as AgentId)) continue;
    if (!x.key.trim() || !x.fact.trim()) continue;
    out.push({ key: x.key.trim(), fact: x.fact.trim(), agent: x.agent as AgentId, source });
    if (out.length >= MAX_MEMORY_ITEMS) break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Case and kickoff message
// ---------------------------------------------------------------------------------------------

interface ResolvedCase {
  id: string;
  title: string;
  organisation: string;
  sheet: string;
}

function resolveCase(request: EngineContext["request"]): ResolvedCase {
  if (request.caseId === CUSTOM_CASE_ID) {
    const sheet = (request.customSheet ?? "").trim();
    if (!sheet) throw new Error("Fiche projet personnalisée manquante.");
    const heading = /^#\s+(.+)$/m.exec(sheet)?.[1] ?? "";
    const title = truncate(heading.replace(/^Fiche projet IA\s*[—–-]\s*/i, ""), 80) || "Projet personnalisé";
    const organisation = request.customOrganisation?.trim() || "Organisation non précisée";
    return { id: CUSTOM_CASE_ID, title, organisation, sheet };
  }
  const found = findCase(request.caseId);
  if (!found) throw new Error(`Cas inconnu : ${request.caseId}`);
  return { id: found.id, title: found.title, organisation: found.organisation, sheet: found.sheet };
}

function kickoffMessage(kase: ResolvedCase, memory: MemoryItem[]): string {
  const today = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date());
  const memoryText =
    memory.length > 0
      ? memory.map((m) => `- [${m.key}] (${m.agent}) ${m.fact} — appris sur « ${m.source} »`).join("\n")
      : "(aucun fait mémorisé pour cette organisation)";
  return `Date du jour : ${today}.
Lance le clearance IA de ce projet pour le comité de gouvernance IA.

caseId : ${kase.id}
projectName : ${kase.title}
organisation : ${kase.organisation}

<fiche_projet>
${kase.sheet}
</fiche_projet>

Mémoire de l'organisation (faits établis lors de projets précédents : réutilise-les et transmets à chaque spécialiste ceux qui le concernent, sans les ré-instruire, mais vérifie qu'ils restent vrais pour ce projet) :
${memoryText}

Suis le déroulé de ton système : lecture, briefs parallèles aux quatre spécialistes, contre-expertise par l'Auditeur·rice, révisions, puis réponse finale avec exactement un bloc <dossier> et un bloc <memory>.`;
}

const NUDGE_MESSAGE = `Ta réponse finale est incomplète. Termine le clearance : si des révisions sont en attente, attends-les ; puis rends 2 à 4 phrases pour le comité, exactement un bloc <dossier>{…}</dossier> conforme au schéma de ton système et un bloc <memory>{"items":[…]}</memory>.`;

// ---------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------

class RunFailure extends Error {
  constructor(
    message: string,
    readonly recoverable: boolean,
  ) {
    super(message);
    this.name = "RunFailure";
  }
}

interface ThreadStreamHandle {
  agent: AgentId;
  controller: AbortController;
  done: Promise<void>;
  forwarder: DeltaForwarder;
}

interface Report {
  display: string;
  headline: string;
}

export async function runManaged(ctx: EngineContext): Promise<void> {
  const { emit, request, runId } = ctx;
  const coordinatorId = process.env.MANAGED_COORDINATOR_ID?.trim();
  const environmentId = process.env.MANAGED_ENVIRONMENT_ID?.trim();
  if (!coordinatorId || !environmentId) {
    throw new Error("Moteur Managed Agents non configuré : lance `npm run setup:managed` puis renseigne MANAGED_COORDINATOR_ID et MANAGED_ENVIRONMENT_ID.");
  }

  const startedAt = Date.now();
  const client = new Anthropic({ maxRetries: 3 });
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), RUN_TIMEOUT_MS);
  const signal = AbortSignal.any([ctx.signal, timeout.signal]);

  const log = (message: string, agent?: AgentId, level: "info" | "warn" = "info") =>
    emit({ type: "log", level, message, ...(agent ? { agent } : {}) });

  // ---- run state ----------------------------------------------------------------------------
  const kase = resolveCase(request);
  const memory: MemoryItem[] = (request.memory ?? []).filter(
    (m) => m && typeof m.fact === "string" && typeof m.key === "string" && ROSTER.includes(m.agent),
  );
  const statuses = new Map<AgentId, AgentStatus>();
  const threadAgents = new Map<string, AgentId>();
  const runThreads = new Set<string>();
  const threadStreams = new Map<string, ThreadStreamHandle>();
  const unknownNames = new Set<string>();
  const seenEvents = new Set<string>();
  const answeredTools = new Set<string>();
  const openRuns = new Map<string, { name: string; phases: Map<string, string> }>();
  const reports = new Map<AgentId, Report>();
  const awaitingRevision = new Set<AgentId>();
  const challenges: Challenge[] = [];
  const pendingBriefs: { agent: AgentId; brief: string }[] = [];
  const lastToolLabel = new Map<AgentId, string>();
  const usageSeen = new Set<string>();
  const primaryLive = new LiveText();
  const coordinatorOut = new DeltaForwarder(primaryLive, "coordinator", emit);
  let planEmitted = false;
  let planTimer: ReturnType<typeof setTimeout> | null = null;
  let auditReceived = false;
  let writingDossier = false;
  let nudged = false;
  let tokensIn = 0;
  let tokensOut = 0;
  let listCostUsd: number | null = null;
  let lastMetricsAt = 0;
  let sessionId = "";

  const setStatus = (agent: AgentId, status: AgentStatus, note?: string) => {
    if (statuses.get(agent) === status && !note) return;
    statuses.set(agent, status);
    emit({ type: "agent.status", agent, status, ...(note ? { note } : {}) });
  };

  const metrics = (force = false) => {
    const now = Date.now();
    if (!force && now - lastMetricsAt < METRICS_INTERVAL_MS) return;
    lastMetricsAt = now;
    const price = estimatedPrice();
    const estimate = (tokensIn * price.input + tokensOut * price.output) / 1_000_000;
    const cost = listCostUsd ?? estimate;
    emit({
      type: "metrics",
      elapsedMs: now - startedAt,
      inputTokens: tokensIn,
      outputTokens: tokensOut,
      costUsd: Math.round(cost * 10_000) / 10_000,
    });
  };

  const addModelUsage = (eventId: string, usage: Anthropic.Beta.Sessions.BetaManagedAgentsSpanModelUsage) => {
    if (usageSeen.has(eventId)) return;
    usageSeen.add(eventId);
    tokensIn += usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens;
    tokensOut += usage.output_tokens;
    metrics();
  };

  const applyUsageSnapshot = (usage: Anthropic.Beta.Sessions.BetaManagedAgentsSessionUsageSnapshot | Anthropic.Beta.Sessions.BetaManagedAgentsSessionUsage) => {
    const input = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation?.ephemeral_1h_input_tokens ?? 0) + (usage.cache_creation?.ephemeral_5m_input_tokens ?? 0);
    tokensIn = Math.max(tokensIn, input);
    tokensOut = Math.max(tokensOut, usage.output_tokens ?? 0);
    const amount = usage.list_cost?.amount;
    if (amount && /^\d+$/.test(amount) && usage.list_cost?.currency === "USD") listCostUsd = Number(amount) / 100;
  };

  const resolveThreadAgent = (threadId: string | null | undefined, name: string | null | undefined): AgentId | null => {
    if (threadId && threadAgents.has(threadId)) return threadAgents.get(threadId) ?? null;
    const agent = agentFromName(name);
    if (agent && threadId) threadAgents.set(threadId, agent);
    if (!agent && name && !unknownNames.has(name)) {
      unknownNames.add(name);
      log(`Agent hors roster dans la session : « ${name} » (événements ignorés).`, undefined, "warn");
    }
    return agent;
  };

  // ---- plan and briefs ------------------------------------------------------------------------
  const flushPlan = () => {
    if (planTimer) clearTimeout(planTimer);
    planTimer = null;
    if (!planEmitted) {
      planEmitted = true;
      const reading = displayText(primaryLive.text, "coordinator");
      emit({
        type: "coordinator.plan",
        summary: truncate(reading || `Le coordinateur briefe ${pendingBriefs.length} spécialiste(s) sur ${kase.title}.`, 700),
        briefs: pendingBriefs.map((b) => ({ agent: b.agent, brief: truncate(b.brief, 700) })),
      });
      log(`Le coordinateur briefe ${pendingBriefs.length} spécialiste(s) en parallèle.`, "coordinator");
      setStatus("coordinator", "waiting", "Attend les rapports");
    }
    for (const b of pendingBriefs.splice(0)) {
      emit({ type: "handoff", from: "coordinator", to: b.agent, kind: "brief", label: briefLabel(b.brief) });
      const current = statuses.get(b.agent);
      if (!current || current === "idle") setStatus(b.agent, "briefed");
    }
  };

  /** Short stage label for a brief: its first question, else its first line. */
  const briefLabel = (summary: string): string =>
    truncate(summary.split("\n").find((l) => l.includes("?")) ?? summary, 110);

  /** Brief text without the project sheet (every brief repeats it) for stage display. */
  const briefSummary = (text: string): string => {
    const stripped = text
      .replace(/<fiche_projet>[\s\S]*?<\/fiche_projet>/g, "")
      .split("\n")
      .filter((l) => l.trim() && !/^\s*(date du jour|organisation|caseid|projectname)\b/i.test(l))
      .join("\n");
    return stripped.trim() || text.trim();
  };

  // ---- cross-thread messages ------------------------------------------------------------------
  const onMessageSent = (toThread: string, toName: string | null | undefined, content: readonly ContentBlock[]) => {
    const agent = resolveThreadAgent(toThread, toName);
    if (!agent || agent === "coordinator") return;
    const text = textOf(content);
    if (agent === "auditor") {
      if (!planEmitted || pendingBriefs.length) flushPlan();
      emit({
        type: "handoff",
        from: "coordinator",
        to: "auditor",
        kind: "brief",
        label: reports.size > 0 ? `Contre-expertise des ${reports.size} analyses` : briefLabel(briefSummary(text)),
      });
      setStatus("auditor", "briefed");
      setStatus("coordinator", "waiting", "Attend la contre-expertise");
      log("Le coordinateur soumet les analyses à la contre-expertise.", "coordinator");
      return;
    }
    if (auditReceived && reports.has(agent)) {
      // The coordinator forwards the auditor's challenge to the specialist.
      awaitingRevision.add(agent);
      const targeted = challenges.filter((c) => c.target === agent);
      const label = targeted.length > 0 ? `${targeted[0].severity} : ${targeted[0].issue}` : briefSummary(text);
      emit({ type: "handoff", from: "auditor", to: agent, kind: "challenge", label: truncate(label, 110) });
      emit({ type: "agent.delta", agent, text: REVISION_SEPARATOR });
      setStatus(agent, "challenged");
      return;
    }
    if (planEmitted) {
      emit({ type: "handoff", from: "coordinator", to: agent, kind: "brief", label: briefLabel(briefSummary(text)) });
      if (!statuses.get(agent) || statuses.get(agent) === "idle") setStatus(agent, "briefed");
      return;
    }
    if (!pendingBriefs.some((b) => b.agent === agent)) pendingBriefs.push({ agent, brief: briefSummary(text) });
    if (SPECIALISTS.every((s) => pendingBriefs.some((b) => b.agent === s))) flushPlan();
    else if (!planTimer) planTimer = setTimeout(flushPlan, PLAN_FLUSH_MS);
  };

  const emitProvisionalVerdict = (raw: string, headline: string, confidence: number) => {
    const parsed = parseVerdictLine(raw);
    if (!parsed) {
      log("Le juriste AI Act n'a pas donné de verdict provisoire lisible.", "aiact", "warn");
      return;
    }
    emit({ type: "verdict.update", verdict: verdictFromRisk(parsed.risk), riskClass: parsed.risk, confidence, reason: headline });
  };

  const onAuditReceived = (raw: string) => {
    auditReceived = true;
    const audit = parseAudit(raw);
    const fresh = audit.challenges.filter(
      (c) => !challenges.some((x) => x.target === c.target && x.claim === c.claim),
    );
    for (const c of fresh.slice(0, Math.max(0, MAX_CHALLENGES - challenges.length))) {
      const challenge: Challenge = { id: `c${challenges.length + 1}`, ...c };
      challenges.push(challenge);
      emit({ type: "critic.challenge", challenge });
      setStatus(c.target, "challenged");
    }
    let verdict = audit.verdict;
    if (!verdict) {
      verdict = audit.challenges.some((c) => c.severity !== "mineur") ? "A_REVOIR" : "VALIDE";
      log("L'auditeur n'a pas donné de verdict explicite : verdict déduit des contestations.", "auditor", "warn");
    }
    emit({ type: "critic.verdict", verdict, summary: truncate(audit.summary, 600) });
    const display = displayText(raw, "auditor");
    emit({ type: "agent.output", agent: "auditor", text: display, headline: headlineOf(display) });
    emit({ type: "handoff", from: "auditor", to: "coordinator", kind: "report", label: truncate(headlineOf(display), 110) });
    setStatus("auditor", "done");
    log(
      fresh.length > 0
        ? `L'auditeur conteste ${fresh.length} conclusion${fresh.length > 1 ? "s" : ""}.`
        : "L'auditeur valide les analyses sans nouvelle contestation.",
      "auditor",
    );
  };

  const onMessageReceived = (fromThread: string, fromName: string | null | undefined, content: readonly ContentBlock[]) => {
    const agent = resolveThreadAgent(fromThread, fromName);
    if (!agent || agent === "coordinator") return;
    const raw = textOf(content);
    if (!raw) return;
    for (const handle of threadStreams.values()) if (handle.agent === agent) handle.forwarder.seal();
    if (agent === "auditor") {
      onAuditReceived(raw);
      return;
    }
    if (!planEmitted || pendingBriefs.length) flushPlan();
    const shown = displayText(raw, agent);
    const headline = headlineOf(shown);
    const previous = reports.get(agent);
    // A second report after the audit is a revision, even if the forwarded challenge was not recognised.
    if (previous && (awaitingRevision.has(agent) || auditReceived)) {
      awaitingRevision.delete(agent);
      const display = `${previous.display}${REVISION_SEPARATOR}${shown}`;
      reports.set(agent, { display, headline });
      emit({ type: "agent.output", agent, text: display, headline });
      emit({ type: "handoff", from: agent, to: "coordinator", kind: "revision", label: truncate(headline, 110) });
      setStatus(agent, "done");
      if (agent === "aiact") emitProvisionalVerdict(raw, headline, 0.75);
      return;
    }
    reports.set(agent, { display: shown, headline });
    emit({ type: "agent.output", agent, text: shown, headline });
    emit({ type: "handoff", from: agent, to: "coordinator", kind: "report", label: truncate(headline, 110) });
    setStatus(agent, "waiting");
    if (agent === "aiact") emitProvisionalVerdict(raw, headline, 0.55);
    if (SPECIALISTS.every((s) => reports.has(s)) && !auditReceived) {
      log("Les quatre analyses sont arrivées.", "coordinator");
    }
  };

  // ---- tools ----------------------------------------------------------------------------------
  const toolLabel = (event: ToolUseEvent, agent: AgentId): string | null => {
    if (SILENT_TOOLS.has(event.name)) return null;
    const input = event.input ?? {};
    const filePath = typeof input.file_path === "string" ? input.file_path : typeof input.path === "string" ? input.path : "";
    if (event.name === "read") {
      if (/skill/i.test(filePath)) return `Consulte sa skill ${AGENTS[agent].skill}`;
      return filePath ? `Lit ${filePath.split("/").pop()}` : "Lit un document";
    }
    if (event.name === "glob" || event.name === "grep") return /skill/i.test(filePath) ? `Parcourt sa skill ${AGENTS[agent].skill}` : "Parcourt ses ressources";
    if (event.name === "bash") return "Exécute une commande dans le bac à sable";
    return null;
  };

  const showTool = (event: ToolUseEvent, agent: AgentId) => {
    const label = toolLabel(event, agent);
    if (!label || lastToolLabel.get(agent) === label) return;
    lastToolLabel.set(agent, label);
    emit({ type: "agent.tool", agent, label });
  };

  /** Answers calls that paused for a decision: read-only skill access is allowed, anything else denied. */
  const answerToolAsk = async (eventId: string, name: string) => {
    if (answeredTools.has(eventId) || !sessionId) return;
    answeredTools.add(eventId);
    const allow = READ_ONLY_TOOLS.has(name);
    try {
      await client.beta.sessions.events.send(
        sessionId,
        {
          events: [
            allow
              ? { type: "user.tool_confirmation", tool_use_id: eventId, result: "allow" }
              : {
                  type: "user.tool_confirmation",
                  tool_use_id: eventId,
                  result: "deny",
                  deny_message: "Outil non autorisé dans AI Clearance : seule la lecture de ta skill est permise.",
                },
          ],
        },
        { signal },
      );
      if (!allow) log(`Appel d'outil « ${name} » refusé (lecture seule).`, undefined, "warn");
    } catch (error) {
      if (signal.aborted) throw error;
      log(`Réponse à l'outil « ${name} » refusée par le serveur (${describeError(error)}).`, undefined, "warn");
    }
  };

  // ---- per-thread live streams ---------------------------------------------------------------
  const openThreadStream = (threadId: string, agent: AgentId) => {
    if (threadStreams.has(threadId) || threadStreams.size >= MAX_THREAD_STREAMS || !sessionId || signal.aborted) return;
    const controller = new AbortController();
    const live = new LiveText();
    const forwarder = new DeltaForwarder(live, agent, emit);
    const threadSignal = AbortSignal.any([signal, controller.signal]);
    const done = (async () => {
      try {
        const stream = await client.beta.sessions.threads.events.stream(
          threadId,
          { session_id: sessionId, event_deltas: ["agent.message"] },
          { signal: threadSignal },
        );
        for await (const event of stream) {
          switch (event.type) {
            case "event_start":
              if (event.event.type === "agent.message") live.start(event.event.id);
              break;
            case "event_delta":
              live.delta(event.event_id, event.delta.content.text, event.delta.index ?? 0);
              forwarder.update(event.event_id);
              break;
            case "agent.message":
              live.message(event.id, textOf(event.content));
              forwarder.update(event.id);
              break;
            case "agent.tool_use":
              showTool(event, agent);
              break;
            case "span.model_request_end":
              addModelUsage(event.id, event.model_usage);
              // A failed request leaves its preview unreconciled (no buffered agent.message follows).
              if (event.is_error && live.discardPreviews()) forwarder.resync();
              break;
            case "session.thread_status_terminated":
              if (event.session_thread_id === threadId) return;
              break;
            case "session.status_terminated":
              return;
            default:
              break;
          }
        }
      } catch (error) {
        if (threadSignal.aborted) return;
        log(`Aperçu en direct indisponible pour ${AGENTS[agent].name} (${describeError(error)}).`, agent, "warn");
      }
    })();
    threadStreams.set(threadId, { agent, controller, done, forwarder });
  };

  const closeThreadStreams = async () => {
    for (const handle of threadStreams.values()) handle.controller.abort();
    await Promise.allSettled([...threadStreams.values()].map((h) => h.done));
  };

  // ---- primary stream handler -------------------------------------------------------------------
  type Outcome = "continue" | "done";

  const handle = async (event: StreamEvent | ListedEvent): Promise<Outcome> => {
    if ("id" in event && typeof event.id === "string" && event.id) {
      if (seenEvents.has(event.id)) return "continue";
      seenEvents.add(event.id);
    }
    switch (event.type) {
      case "event_start":
        if (event.event.type === "agent.message") primaryLive.start(event.event.id);
        return "continue";
      case "event_delta":
        primaryLive.delta(event.event_id, event.delta.content.text, event.delta.index ?? 0);
        coordinatorOut.update(event.event_id);
        break;
      case "agent.message":
        primaryLive.message(event.id, textOf(event.content));
        coordinatorOut.update(event.id);
        break;
      case "agent.tool_use": {
        const agent = event.session_thread_id ? resolveThreadAgent(event.session_thread_id, null) ?? "coordinator" : "coordinator";
        showTool(event, agent);
        if (event.evaluated_permission === "ask") await answerToolAsk(event.id, event.name);
        return "continue";
      }
      case "agent.mcp_tool_use":
        if (event.evaluated_permission === "ask") await answerToolAsk(event.id, event.name);
        return "continue";
      case "agent.custom_tool_use":
        // No custom tools are configured: close the call so the session never blocks on it.
        if (sessionId && !answeredTools.has(event.id)) {
          answeredTools.add(event.id);
          await client.beta.sessions.events
            .send(
              sessionId,
              {
                events: [
                  {
                    type: "user.custom_tool_result",
                    custom_tool_use_id: event.id,
                    is_error: true,
                    content: [{ type: "text", text: `Outil inconnu : ${event.name}.` }],
                  },
                ],
              },
              { signal },
            )
            .catch((error: unknown) => {
              if (signal.aborted) throw error;
            });
        }
        return "continue";
      case "agent.thread_message_sent":
        onMessageSent(event.to_session_thread_id, event.to_agent_name, event.content);
        return "continue";
      case "agent.thread_message_received":
        onMessageReceived(event.from_session_thread_id, event.from_agent_name, event.content);
        return "continue";
      case "agent.thread_context_compacted":
        log("Contexte du coordinateur compacté.", "coordinator");
        return "continue";
      case "session.thread_created": {
        if (event.workflow_run_id) {
          runThreads.add(event.session_thread_id);
          return "continue";
        }
        const agent = resolveThreadAgent(event.session_thread_id, event.agent_name);
        if (agent && agent !== "coordinator") openThreadStream(event.session_thread_id, agent);
        return "continue";
      }
      case "session.thread_status_running": {
        if (runThreads.has(event.session_thread_id)) return "continue";
        const agent = resolveThreadAgent(event.session_thread_id, event.agent_name);
        if (!agent || agent === "coordinator") return "continue";
        if (awaitingRevision.has(agent)) setStatus(agent, "revising");
        else if (!reports.has(agent) || agent === "auditor") setStatus(agent, "working");
        return "continue";
      }
      case "session.thread_status_idle": {
        if (runThreads.has(event.session_thread_id)) return "continue";
        const agent = resolveThreadAgent(event.session_thread_id, event.agent_name);
        if (!agent || agent === "coordinator") return "continue";
        if (event.stop_reason.type === "retries_exhausted" || event.stop_reason.type === "refusal") {
          setStatus(agent, "error", event.stop_reason.type === "refusal" ? "Refus du modèle" : "Erreurs répétées");
          log(`${AGENTS[agent].name} s'est arrêté·e (${event.stop_reason.type}).`, agent, "warn");
        }
        return "continue";
      }
      case "session.thread_status_terminated":
      case "session.thread_status_rescheduled":
      case "session.status_running":
      case "session.status_rescheduled":
      case "agent.thinking":
      case "span.model_request_start":
        return "continue";
      case "span.model_request_end":
        addModelUsage(event.id, event.model_usage);
        // Only a failed request is known to leave an orphan preview; a successful one is reconciled by
        // its agent.message, and the span carries no thread id to rule out other threads' requests.
        if (event.is_error && primaryLive.discardPreviews()) coordinatorOut.resync();
        return "continue";
      case "session.usage":
        applyUsageSnapshot(event.usage);
        metrics(true);
        return "continue";
      case "session.error":
        log(`Incident de session : ${event.error.message}`, undefined, "warn");
        return "continue";
      case "workflow_run.created":
        openRuns.set(event.workflow_run_id, {
          name: event.name,
          phases: new Map(event.phases.map((p) => [p.id, p.name])),
        });
        log(`Workflow lancé : « ${event.name} » (${event.phases.length} phase(s)).`, "coordinator");
        return "continue";
      case "workflow_run.phase_started": {
        const run = openRuns.get(event.workflow_run_id);
        log(`Workflow « ${run?.name ?? event.workflow_run_id} » : phase « ${run?.phases.get(event.workflow_run_phase_id) ?? event.workflow_run_phase_id} ».`, "coordinator");
        return "continue";
      }
      case "workflow_run.status_ended": {
        const run = openRuns.get(event.workflow_run_id);
        openRuns.delete(event.workflow_run_id);
        const result = event.result.type === "error" ? `erreur (${event.result.error.type})` : event.result.type;
        log(`Workflow « ${run?.name ?? event.workflow_run_id} » terminé : ${result}.`, "coordinator", event.result.type === "completed" ? "info" : "warn");
        return "continue";
      }
      case "workflow_run.error":
        log(`Erreur de workflow : ${event.error.message}`, "coordinator", "warn");
        return "continue";
      case "workflow_run.status_running":
      case "workflow_run.status_idle":
      case "workflow_run.phase_ended":
        return "continue";
      case "session.status_terminated":
        return "done";
      case "session.status_idle":
        return onIdle(event.stop_reason);
      default:
        return "continue";
    }
    // Coordinator text changed (agent.message / event_delta).
    if (!writingDossier && /<dossier>/.test(primaryLive.text)) {
      writingDossier = true;
      setStatus("coordinator", "working", "Rédige le dossier de décision");
      log("Le coordinateur rédige le dossier de décision.", "coordinator");
    }
    return "continue";
  };

  /** Guards against a transient idle while a delegated thread is still starting. */
  const childThreadsBusy = async (): Promise<boolean> => {
    try {
      for await (const thread of client.beta.sessions.threads.list(sessionId, { statuses: ["running", "rescheduling"] }, { signal })) {
        if (thread.parent_thread_id) return true;
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
    return false;
  };

  const onIdle = async (
    stop: Anthropic.Beta.Sessions.BetaManagedAgentsSessionStatusIdleEvent["stop_reason"],
  ): Promise<Outcome> => {
    switch (stop.type) {
      case "requires_action":
        return "continue"; // tool asks are answered as their events arrive
      case "budget_reached":
        throw new RunFailure(`Budget de la session atteint (${Number(BUDGET_CENTS) / 100} $) : l'analyse s'est arrêtée avant le dossier.`, true);
      case "retries_exhausted":
        throw new RunFailure("La session Managed Agents a abandonné après des erreurs répétées.", true);
      case "refusal":
        throw new RunFailure("Le modèle a refusé de poursuivre l'analyse.", false);
      case "end_turn":
        if (openRuns.size > 0) return "continue";
        if (lastBlock(primaryLive.text, "dossier") !== null) return "done";
        if (await childThreadsBusy()) return "continue";
        if (!nudged && sessionId) {
          nudged = true;
          log("Le coordinateur s'est arrêté sans dossier : relance.", "coordinator", "warn");
          await client.beta.sessions.events.send(
            sessionId,
            { events: [{ type: "user.message", content: [{ type: "text", text: NUDGE_MESSAGE }] }] },
            { signal },
          );
          return "continue";
        }
        return "done";
      default:
        return "continue";
    }
  };

  // ---- go -------------------------------------------------------------------------------------
  emit({
    type: "run.started",
    runId,
    engine: "managed",
    caseId: kase.id,
    caseTitle: kase.title,
    organisation: kase.organisation,
    roster: ROSTER,
    startedAt,
  });
  if (memory.length > 0) {
    emit({ type: "memory.recalled", items: memory });
    log(`L'équipe se souvient : ${memory.length} fait(s) déjà établi(s) pour ${kase.organisation}.`);
  }
  setStatus("coordinator", "working", "Lit la fiche projet");

  try {
    const session = await client.beta.sessions.create(
      {
        agent: coordinatorId,
        environment_id: environmentId,
        title: truncate(`AI Clearance — ${kase.title}`, 200),
        budget: { type: "limit", max_list_cost: { amount: BUDGET_CENTS, currency: "USD" } },
        metadata: { app: "ai-clearance", run_id: runId, case_id: kase.id },
      },
      { signal },
    );
    sessionId = session.id;
    log(`Session Managed Agents ${session.id} ouverte (trace complète dans la Console Claude).`, "coordinator");

    let finished = false;
    let reconnects = 0;
    let kickedOff = false;
    const kickoff = { type: "user.message" as const, content: [{ type: "text" as const, text: kickoffMessage(kase, memory) }] };
    /** After a connection error on the kickoff send, the server may still have accepted it: check before resending. */
    const kickoffAccepted = async (): Promise<boolean> => {
      for await (const past of client.beta.sessions.events.list(sessionId, { types: ["user.message"], limit: 5 }, { signal })) {
        if (past.type === "user.message") return true;
      }
      return false;
    };
    while (!finished) {
      let delivered = false;
      let stream: Awaited<ReturnType<typeof client.beta.sessions.events.stream>> | null = null;
      try {
        // Stream first, then send: the stream only delivers events emitted after it opens.
        stream = await client.beta.sessions.events.stream(sessionId, { event_deltas: ["agent.message"] }, { signal });
        if (!kickedOff) {
          // Marked before the send: a connection error after the server accepted it must not trigger a
          // blind second kickoff (the coordinator would run the whole clearance twice).
          kickedOff = true;
          try {
            await client.beta.sessions.events.send(sessionId, { events: [kickoff] }, { signal });
          } catch (error) {
            if (!(error instanceof Anthropic.APIConnectionError) || signal.aborted) throw error;
            if (!(await kickoffAccepted())) {
              await client.beta.sessions.events.send(sessionId, { events: [kickoff] }, { signal });
            }
          }
        } else {
          // Reconnect: replay the history we may have missed (handle() dedupes by event id).
          for await (const past of client.beta.sessions.events.list(sessionId, {}, { signal })) {
            if ((await handle(past)) === "done") {
              finished = true;
              break;
            }
          }
        }
        if (!finished) {
          for await (const event of stream) {
            delivered = true;
            if ((await handle(event)) === "done") {
              finished = true;
              break;
            }
          }
        }
      } catch (error) {
        if (signal.aborted || error instanceof RunFailure) throw error;
        if (!(error instanceof Anthropic.APIConnectionError)) throw error;
      } finally {
        // Never leave the SSE connection open: on early exits (throw, done during replay) the stream
        // was not fully consumed and only its controller closes the HTTP connection.
        stream?.controller.abort();
      }
      if (finished) break;
      // The SDK ends a stream quietly when its signal aborts: do not mistake that for a dropped connection.
      if (signal.aborted) throw new Error("Analyse interrompue.");
      // Only consecutive empty reconnects count: a proxy that cuts long-lived streams periodically is fine.
      reconnects = delivered ? 1 : reconnects + 1;
      if (reconnects > MAX_STREAM_RECONNECTS) throw new RunFailure("Flux d'événements Managed Agents interrompu à plusieurs reprises.", true);
      log("Flux d'événements interrompu : reconnexion.", undefined, "warn");
    }

    // ---- final answer ----------------------------------------------------------------------
    await closeThreadStreams();
    const finalText = primaryLive.text;
    const body = lastBlock(finalText, "dossier");
    if (body === null) {
      throw new RunFailure("Le coordinateur n'a pas rendu de bloc <dossier> : dossier de décision indisponible.", true);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new RunFailure("Le bloc <dossier> du coordinateur n'est pas un JSON valide.", true);
    }
    if (parsed && typeof parsed === "object") {
      Object.assign(parsed, { caseId: kase.id, organisation: kase.organisation, projectName: kase.title });
    }
    if (!isDossier(parsed)) {
      throw new RunFailure("Le dossier du coordinateur ne respecte pas le format attendu (schéma Dossier).", true);
    }
    const dossier: Dossier = parsed;
    dossier.executiveSummary = dossier.executiveSummary.slice(0, 3);

    emit({
      type: "verdict.update",
      verdict: dossier.verdict,
      riskClass: RISKS.includes(dossier.riskClass) ? dossier.riskClass : "A_QUALIFIER",
      confidence: 0.9,
      reason: truncate(dossier.verdictRationale ?? "", 280),
    });
    emit({ type: "dossier.ready", dossier });
    const closing = displayText(finalText, "coordinator");
    emit({
      type: "agent.output",
      agent: "coordinator",
      text: closing || dossier.verdictRationale,
      headline: truncate(dossier.executiveSummary[0] ?? dossier.verdictRationale ?? "", 220),
    });
    for (const agent of ROSTER) if (statuses.get(agent) !== "error") setStatus(agent, "done");
    log("Dossier de décision prêt : l'humain valide au lieu de rédiger.", "coordinator");

    const learned = parseMemory(finalText, kase.title);
    if (learned.length > 0) {
      emit({ type: "memory.learned", items: learned });
      log(`L'équipe retient ${learned.length} fait(s) pour les prochains projets de ${kase.organisation}.`);
    } else {
      log("Aucun fait réutilisable extrait pour la mémoire de l'organisation.", undefined, "warn");
    }

    try {
      const final = await client.beta.sessions.retrieve(sessionId, {}, { signal });
      applyUsageSnapshot(final.usage);
    } catch {
      // Display-only figures: keep the streamed totals.
    }
    metrics(true);
    emit({ type: "run.completed", elapsedMs: Date.now() - startedAt });
  } catch (error) {
    if (signal.aborted) {
      await interruptSession(client, sessionId);
      await closeThreadStreams();
      if (ctx.signal.aborted) return; // the browser left: nobody is listening
      metrics(true);
      emit({ type: "run.error", message: "Délai maximal dépassé : l'analyse Managed Agents a été interrompue.", recoverable: true });
      return;
    }
    // Every failure stops the agents server-side: otherwise they keep working, unobserved, until the
    // session budget runs out. (Already-idle sessions — budget, refusal — just ignore the interrupt.)
    await interruptSession(client, sessionId);
    await closeThreadStreams();
    if (error instanceof RunFailure) {
      if (sessionId) log(`Session ${sessionId} conservée pour analyse dans la Console.`, undefined, "warn");
      metrics(true);
      emit({ type: "run.error", message: error.message, recoverable: error.recoverable });
      return;
    }
    throw new Error(`Moteur Managed Agents : ${describeError(error)}`);
  } finally {
    clearTimeout(timer);
    if (planTimer) clearTimeout(planTimer);
  }
}

/** Stops the agents' current work (never archives or deletes the session). */
async function interruptSession(client: Anthropic, sessionId: string): Promise<void> {
  if (!sessionId) return;
  try {
    await client.beta.sessions.events.send(
      sessionId,
      { events: [{ type: "user.interrupt" }] },
      { signal: AbortSignal.timeout(5_000), maxRetries: 1 },
    );
  } catch {
    // Best effort: the session budget still caps any remaining work.
  }
}
