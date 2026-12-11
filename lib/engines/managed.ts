/**
 * Managed engine: the swarm runs on Claude Managed Agents (provisioned by scripts/setup-managed.ts).
 *
 * One session per run, agent = the coordinator (MANAGED_COORDINATOR_ID), whose roster holds the four
 * specialists, the auditor and the senior legal partner. The coordinator plans, delegates and
 * synthesises server-side; this module follows the session's event stream and translates it into
 * RunEvents (lib/protocol.ts), so the War Room UI cannot tell it from the other engines.
 *
 * Structure:
 *  - ManagedRunMapper: PURE, synchronous translation of Managed Agents events into RunEvents. It owns
 *    all run state and returns the I/O it needs as actions (answer a tool confirmation, close a custom
 *    tool call, open a per-thread stream). scripts/managed-mock-test.ts drives it with a synthetic
 *    stream; nothing in it touches the network.
 *  - runManaged: the I/O shell (memory stores, session, streams, reconnects, interrupts, timeouts).
 *
 * Event mapping (primary stream = the coordinator's thread):
 *   session.thread_created / thread_status_*     -> agent.status (agent_name -> AgentId via AGENTS[*].name)
 *   agent.thread_message_sent (coordinator -> X) -> handoff "brief" (+ coordinator.plan once the four
 *       specialists are briefed: S4 single-message fan-out); after the audit, to a reported specialist
 *       -> handoff "challenge"; to the senior -> escalation (S8); a message carrying "POSTURE|<stance>"
 *       -> a voting copy of the Juriste (S9); one carrying "APPROFONDISSEMENT|n|…" -> deep-dive brief (S10)
 *   agent.thread_message_received (X -> coordinator) -> handoff "report"/"revision" + agent.output
 *       Juriste / senior: VERDICT_PROVISOIRE -> verdict.update; auditor: CHALLENGE|… / VERDICT: …
 *       -> critic.challenge / critic.verdict; voters: BULLETIN|… -> vote.ballot
 *   coordinator text lines (hidden on stage):
 *       ESCALADE|<raison>                          -> escalation aiact -> senior
 *       VOTE_QUESTION|<question | AUCUNE>          -> vote.started
 *       VOTE_DECISION|<décision>|<raison>          -> vote.result
 *       APPROFONDISSEMENT|<n>|<agentId>|<question> -> deepdive.question
 *       CONSTAT|<n>|<STOP|CONTINUE>|<constat>      -> deepdive.answer
 *       <dossier>{json}</dossier>                  -> skill.applied (S1) + verdict.update + dossier.ready
 *       <memory>{"items":[…]}</memory>             -> memory.learned (merged with the memory stores' files)
 *   agent.tool_use on /mnt/memory/…               -> memory.tool (S3: memory stores mounted in the sandbox)
 *   agent.mcp_tool_use + agent.mcp_tool_result    -> mcp.call (S5: "registre-ia" MCP server)
 *   span.model_request_end, session.usage         -> metrics
 *   workflow_run.*                                -> log lines (runs are reserved to portfolio reviews)
 * At the end: dossier.appendix {deepDives}, memory.learned, metrics, run.completed.
 * Cost cap: the session budget = CLEARANCE_MAX_COST_USD (default 10 $) covers every thread.
 * Sessions are never archived or deleted: they stay in the Console as the audit trail.
 *
 * Server-only module. Imports carry their .ts extension so that the mock test can run under
 * `node --experimental-strip-types` (no parameter properties or enums for the same reason).
 */

import Anthropic from "@anthropic-ai/sdk";
import { AGENTS, ROSTER, SPECIALISTS, isAgentId, type AgentId } from "../agents.ts";
import { CASES, CUSTOM_CASE_ID, findCase } from "../cases.ts";
import { isDossier, type DeepDive, type Dossier, type RiskClass, type Verdict, type VoteRecord } from "../dossier.ts";
import { MCP_SERVER_NAME, REGISTRY_TOOLS } from "../mcp/contract.ts";
import {
  CABINET_SOURCE_LABEL,
  anonymiseCabinetItems,
  changedMemoryItems,
  organisationSlug,
  parseMemoryBullets,
} from "../memory-tool.ts";
import type {
  AgentStatus,
  Challenge,
  Emit,
  EngineContext,
  MemoryItem,
  MemoryScope,
  RunOptions,
  Severity,
  VotePosition,
  VoteStance,
} from "../protocol.ts";

type StreamEvent = Anthropic.Beta.Sessions.BetaManagedAgentsStreamSessionEvents;
type ListedEvent = Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;
type ThreadEvent = Anthropic.Beta.Sessions.Threads.BetaManagedAgentsStreamSessionThreadEvents;
type ContentBlock = Anthropic.Beta.Sessions.BetaManagedAgentsAgentThreadMessageReceivedEvent["content"][number];
type ToolUseEvent = Anthropic.Beta.Sessions.BetaManagedAgentsAgentToolUseEvent;
type McpToolUseEvent = Anthropic.Beta.Sessions.BetaManagedAgentsAgentMCPToolUseEvent;
type McpToolResultEvent = Anthropic.Beta.Sessions.BetaManagedAgentsAgentMCPToolResultEvent;
type IdleStopReason = Anthropic.Beta.Sessions.BetaManagedAgentsSessionStatusIdleEvent["stop_reason"];
type UsageSnapshot =
  | Anthropic.Beta.Sessions.BetaManagedAgentsSessionUsageSnapshot
  | Anthropic.Beta.Sessions.BetaManagedAgentsSessionUsage;
type ModelUsage = Anthropic.Beta.Sessions.BetaManagedAgentsSpanModelUsage;

/** Any event of the primary (session-level) stream or of the event history. */
export type ManagedPrimaryEvent = StreamEvent | ListedEvent;
/** Any event of a per-thread stream. */
export type ManagedThreadEvent = ThreadEvent;

// ---------------------------------------------------------------------------------------------
// Shared contract with scripts/setup-managed.ts (the agents' system prompts use these markers)
// ---------------------------------------------------------------------------------------------

/** Machine-readable line prefixes. Each marker line is alone on its line, fields separated by "|". */
export const MARKERS = {
  verdict: "VERDICT_PROVISOIRE",
  escalation: "ESCALADE",
  voteQuestion: "VOTE_QUESTION",
  posture: "POSTURE",
  ballot: "BULLETIN",
  voteDecision: "VOTE_DECISION",
  deepDive: "APPROFONDISSEMENT",
  finding: "CONSTAT",
} as const;

/** "VOTE_QUESTION|AUCUNE": no contentious call, no vote. */
export const NO_VOTE = "AUCUNE";
/** Where Managed Agents mounts the memory stores attached to a session. */
export const MEMORY_MOUNT = "/mnt/memory";
/** Firm-wide memory store (created by the setup script). The mount directory is the store name. */
export const CABINET_STORE_NAME = "ai-clearance-cabinet";
export const CABINET_MEMORY_PATH = "/cabinet.md";
export const STORE_METADATA_APP = "ai-clearance";
export const CABINET_STORE_DESCRIPTION =
  "AI Clearance — leçons transverses du cabinet, anonymisées, réutilisables pour tous les clients. Aucune information identifiante.";

export function organisationStoreName(organisation: string): string {
  return `ai-clearance-org-${organisationSlug(organisation)}`;
}

export function organisationMemoryPath(organisation: string): string {
  return `/organisations/${organisationSlug(organisation)}.md`;
}

/** Number of deep-dive iterations (S10): CLEARANCE_DEEPDIVE_MAX, default 3, clamped to 0..5 (0 disables them, as in the direct engine). */
export function deepDiveMax(): number {
  const n = Number(process.env.CLEARANCE_DEEPDIVE_MAX ?? 3);
  return Number.isFinite(n) ? Math.min(5, Math.max(0, Math.floor(n))) : 3;
}

/** Hard cost cap of a run in USD (CLEARANCE_MAX_COST_USD, default 10, clamped to 1..500). */
export function maxCostUsd(): number {
  const n = Number(process.env.CLEARANCE_MAX_COST_USD ?? 10);
  return Number.isFinite(n) && n > 0 ? Math.min(500, Math.max(1, n)) : 10;
}

/** Session budget amount: minor units as a string ("1000" = 10.00 $). */
export function budgetCents(usd = maxCostUsd()): string {
  return String(Math.round(usd * 100));
}

// ---------------------------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------------------------

/** Hard stop for one run (the API route allows 800 s). */
const RUN_TIMEOUT_MS = 12.5 * 60_000;
const MAX_STREAM_RECONNECTS = 3;
const MAX_THREAD_STREAMS = 12;
const PLAN_FLUSH_MS = 2_000;
const METRICS_INTERVAL_MS = 1_500;
const MAX_CHALLENGES = 4;
const MAX_LEARNED_ITEMS = 10;
const MEMORY_OP_TIMEOUT_MS = 15_000;
/** Bound on the facts kept per store file when merging shared state. */
const MAX_STORE_ITEMS = 60;
const REVISION_SEPARATOR = "\n\n---\n**Révision après contre-expertise**\n";
const deepDiveSeparator = (n: number) => `\n\n---\n**Approfondissement ${n}**\n`;
/** Tools the agents may use when the server asks us: read-only access to their skill files. */
const READ_ONLY_TOOLS = new Set(["read", "glob", "grep"]);
/** File tools that may write, only allowed inside the memory stores' mount. */
const MEMORY_WRITE_TOOLS = new Set(["write", "edit"]);
/** Delegation tools of the coordinator: already shown on stage as handoffs. */
const SILENT_TOOLS = new Set(["send_to_agent", "list_agents"]);
const REGISTRY_TOOL_NAMES = new Set(REGISTRY_TOOLS.map((t) => t.name));
const ESCALATION_RISKS: RiskClass[] = ["HAUT_RISQUE", "A_QUALIFIER", "INTERDIT"];

/** USD per million tokens (input, output). Display only, used until the session reports its list cost. */
const PRICES: { match: string; input: number; output: number }[] = [
  { match: "opus", input: 4, output: 20 },
  { match: "sonnet", input: 2, output: 10 },
  { match: "haiku", input: 0.1, output: 0.5 },
];

function estimatedPrice(): { input: number; output: number } {
  // Most tokens are spent by the specialists: price on their tier until the session reports its list cost.
  const model = (process.env.CLEARANCE_MODEL_SPECIALIST ?? "claude-sonnet-5-5").toLowerCase();
  return PRICES.find((p) => model.includes(p.match)) ?? PRICES[1];
}

const RISKS: RiskClass[] = ["INTERDIT", "HAUT_RISQUE", "RISQUE_LIMITE", "RISQUE_MINIMAL", "A_QUALIFIER"];
const SEVERITIES: Severity[] = ["bloquant", "majeur", "mineur"];
const POSITIONS: VotePosition[] = ["OUI", "NON", "NUANCE"];
const STANCES: VoteStance[] = ["prudent", "equilibre", "offensif"];
const STANCE_LABEL: Record<VoteStance, string> = {
  prudent: "Juriste AI Act · prudent",
  equilibre: "Juriste AI Act · équilibré",
  offensif: "Juriste AI Act · offensif",
};
/** Agents that can appear in a managed session (the messenger is engine-side, lib/notify.ts). */
const SESSION_AGENTS: AgentId[] = [...ROSTER, "senior"];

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

function textOf(content: readonly ContentBlock[] | undefined | null): string {
  return (content ?? [])
    .map((block) => (block.type === "text" ? block.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

function stripAccents(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function normaliseName(name: string): string {
  return stripAccents(name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const AGENT_BY_NAME = new Map<string, AgentId>(SESSION_AGENTS.map((id) => [normaliseName(AGENTS[id].name), id]));

/** Maps a Managed Agents agent name (or a roster id) back to an AgentId. */
function agentFromName(name: string | null | undefined): AgentId | null {
  if (!name) return null;
  const trimmed = name.trim();
  const exact = SESSION_AGENTS.find((id) => AGENTS[id].name === trimmed || id === trimmed.toLowerCase());
  return exact ?? AGENT_BY_NAME.get(normaliseName(trimmed)) ?? null;
}

function headlineOf(text: string): string {
  const match = /^\s*\*\*(?:Conclusion|Constat|Avis de l['’]associ[^:*]*)\s*:\*\*\s*(.+)$/im.exec(text);
  const line = match?.[1] ?? text.split("\n").find((l) => l.trim()) ?? "";
  return truncate(line.replace(/\*\*/g, "").trim(), 220);
}

export function parseVerdictLine(text: string): { risk: RiskClass; role: string } | null {
  const matches = [...text.matchAll(/VERDICT_PROVISOIRE\s*:\s*\**\s*([A-Z_]+)\s*\|\s*([A-Z_]+)/g)];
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

function normaliseStance(raw: string): VoteStance | null {
  const s = stripAccents(raw).toLowerCase().replace(/[^a-z]/g, "");
  if (s.startsWith("prud")) return "prudent";
  if (s.startsWith("equil")) return "equilibre";
  if (s.startsWith("offen")) return "offensif";
  return null;
}

function normalisePosition(raw: string): VotePosition | null {
  const s = stripAccents(raw).toUpperCase().replace(/[^A-Z]/g, "");
  return POSITIONS.find((p) => s === p || s.startsWith(p)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Marker lines (pure parsing, exported for the mock test)
// ---------------------------------------------------------------------------------------------

export type CoordinatorMarker =
  | { kind: "escalation"; reason: string }
  | { kind: "vote_question"; question: string | null }
  | { kind: "vote_decision"; decision: string; rationale: string }
  | { kind: "deepdive"; iteration: number; agent: AgentId | null; question: string }
  | { kind: "finding"; iteration: number; stop: boolean; finding: string };

const MARKER_LINE = /^\s*(?:[-*>]\s*)?(?:\*\*|`)?\s*([A-Z_]+)\s*(?:\*\*|`)?\s*\|(.*)$/;

/** Splits a marker line into its prefix and trimmed fields (trailing markdown emphasis removed). */
function markerFields(line: string): { name: string; fields: string[] } | null {
  const match = MARKER_LINE.exec(line);
  if (!match) return null;
  const body = match[2].replace(/[*`\s]*$/, "");
  return { name: match[1], fields: body.split("|").map((f) => f.trim()) };
}

function rest(fields: string[], from: number): string {
  return fields
    .slice(from)
    .filter(Boolean)
    .join(" — ")
    .trim();
}

/** Coordinator marker lines found in a text, in order. Unknown or malformed lines are ignored. */
export function parseCoordinatorMarkers(text: string): CoordinatorMarker[] {
  const out: CoordinatorMarker[] = [];
  for (const line of text.split("\n")) {
    const parsed = markerFields(line);
    if (!parsed) continue;
    const { name, fields } = parsed;
    switch (name) {
      case MARKERS.escalation:
        out.push({ kind: "escalation", reason: truncate(rest(fields, 0), 400) });
        break;
      case MARKERS.voteQuestion: {
        const q = rest(fields, 0);
        const none = !q || /^(aucune?|null|none|neant|-)\s*\.?$/i.test(stripAccents(q).replace(/[*`]/g, "").trim());
        out.push({ kind: "vote_question", question: none ? null : truncate(q, 400) });
        break;
      }
      case MARKERS.voteDecision:
        if (fields[0]) {
          out.push({ kind: "vote_decision", decision: truncate(fields[0], 300), rationale: truncate(rest(fields, 1), 800) });
        }
        break;
      case MARKERS.deepDive: {
        const iteration = Number.parseInt(fields[0] ?? "", 10);
        const question = rest(fields, 2);
        if (!Number.isFinite(iteration) || iteration < 1 || !question) break;
        out.push({ kind: "deepdive", iteration, agent: agentFromName(fields[1]), question: truncate(question, 400) });
        break;
      }
      case MARKERS.finding: {
        const iteration = Number.parseInt(fields[0] ?? "", 10);
        if (!Number.isFinite(iteration) || iteration < 1) break;
        const decision = stripAccents(fields[1] ?? "").toUpperCase();
        const explicit = decision.startsWith("STOP") || decision.startsWith("CONTINU");
        const finding = explicit ? rest(fields, 2) : rest(fields, 1);
        out.push({
          kind: "finding",
          iteration,
          stop: decision.startsWith("STOP"),
          finding: truncate(finding || "Constat non détaillé.", 900),
        });
        break;
      }
      default:
        break;
    }
  }
  return out;
}

export interface ParsedBallot {
  stance: VoteStance | null;
  position: VotePosition;
  rationale: string;
}

/** "BULLETIN|<stance>|<OUI|NON|NUANCE>|<raison>" lines of a voter's reply. */
export function parseBallots(text: string): ParsedBallot[] {
  const out: ParsedBallot[] = [];
  for (const line of text.split("\n")) {
    const parsed = markerFields(line);
    if (!parsed || parsed.name !== MARKERS.ballot) continue;
    const [a = "", b = "", ...others] = parsed.fields;
    let stance = normaliseStance(a);
    let position = normalisePosition(b);
    let rationale = others.join(" — ");
    if (!position) {
      // Tolerate a swapped order (position first) and a missing stance.
      const p = normalisePosition(a);
      if (p) {
        position = p;
        stance = normaliseStance(b);
        rationale = stance ? others.join(" — ") : [b, ...others].join(" — ");
      }
    }
    if (!position) continue;
    out.push({ stance, position, rationale: truncate(rationale || "Sans justification.", 900) });
  }
  return out;
}

/** "POSTURE|<stance>" line in a message sent to a voting copy of the Juriste. */
export function parsePosture(text: string): VoteStance | null {
  for (const line of text.split("\n")) {
    const parsed = markerFields(line);
    if (parsed?.name === MARKERS.posture) return normaliseStance(parsed.fields[0] ?? "");
  }
  return null;
}

function hasMarker(text: string, name: string): boolean {
  return text.split("\n").some((line) => markerFields(line)?.name === name);
}

// ---------------------------------------------------------------------------------------------
// Visible text: hides machine-readable lines and the coordinator's JSON blocks on stage
// ---------------------------------------------------------------------------------------------

const HIDDEN_LINE =
  /^\s*(?:[-*>]\s*)?(?:\*\*|`)?\s*(VERDICT_PROVISOIRE\s*(?:\*\*|`)?\s*:|VERDICT\s*(?:\*\*|`)?\s*:|(?:CHALLENGE|ESCALADE|VOTE_QUESTION|VOTE_DECISION|POSTURE|BULLETIN|APPROFONDISSEMENT|CONSTAT)\s*(?:\*\*|`)?\s*\|)/;
const MARKER_PREFIXES = [
  "VERDICT_PROVISOIRE:",
  "VERDICT:",
  "CHALLENGE|",
  "ESCALADE|",
  "VOTE_QUESTION|",
  "VOTE_DECISION|",
  "POSTURE|",
  "BULLETIN|",
  "APPROFONDISSEMENT|",
  "CONSTAT|",
];
const BLOCK_TAGS = ["dossier", "memory"];

function couldBecomeMarker(partialLine: string): boolean {
  const t = partialLine
    .trimStart()
    .replace(/^[-*>]\s*/, "")
    .replace(/^(\*\*|`)\s*/, "");
  if (!t) return false;
  // Emphasis may wrap the marker name (« **VOTE_QUESTION**| »): ignore it when matching a prefix.
  return HIDDEN_LINE.test(partialLine) || MARKER_PREFIXES.some((m) => m.startsWith(t.replace(/[\s*`]+/g, "")));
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
  return visibleText(raw, agent, true)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
   * A model request ended in error: any preview it left without a buffered agent.message will never
   * be reconciled and must not linger after committed text.
   */
  discardPreviews(): boolean {
    if (this.previews.size === 0) return false;
    this.previews.clear();
    return true;
  }

  get committedText(): string {
    return this.committed;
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
  private readonly live: LiveText;
  private readonly agent: AgentId;
  private readonly emit: Emit;

  constructor(live: LiveText, agent: AgentId, emit: Emit) {
    this.live = live;
    this.agent = agent;
    this.emit = emit;
  }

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

export interface ParsedAudit {
  challenges: { target: AgentId; severity: Severity; claim: string; issue: string }[];
  verdict: "VALIDE" | "A_REVOIR" | null;
  summary: string;
}

export function parseAudit(text: string): ParsedAudit {
  const challenges: ParsedAudit["challenges"] = [];
  let verdict: ParsedAudit["verdict"] = null;
  let verdictLine = -1;
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    const challenge = /^\s*[-*]?\s*(?:\*\*)?\s*CHALLENGE\s*\|(.*)$/.exec(line);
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
    const v = /^\s*[-*]?\s*(?:\*\*)?\s*VERDICT\s*:\s*\**\s*(VALIDE|A_REVOIR)/.exec(line);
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

function scopeOf(value: unknown): MemoryScope {
  return value === "cabinet" ? "cabinet" : "organisation";
}

/** Items of the coordinator's <memory> block (both scopes), validated and bounded. */
export function parseMemoryBlock(text: string, source: string): MemoryItem[] {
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
  for (const item of items.slice(0, 40)) {
    if (!item || typeof item !== "object") continue;
    const x = item as Record<string, unknown>;
    if (typeof x.key !== "string" || typeof x.fact !== "string" || !isAgentId(x.agent)) continue;
    const key = truncate(x.key.replace(/[[\]]/g, ""), 100);
    const fact = truncate(x.fact, 400);
    if (!key || !fact) continue;
    const scope = scopeOf(x.scope);
    out.push({ key, fact, agent: x.agent, source: scope === "cabinet" ? CABINET_SOURCE_LABEL : source, scope });
  }
  return out;
}

/** Renders one memory file in the format shared with the direct engine ("- [key] fact (agent)"). */
export function renderMemoryFile(items: readonly MemoryItem[], scope: MemoryScope, organisation: string): string {
  const header =
    scope === "cabinet"
      ? [
          "# Mémoire du cabinet",
          "Leçons transverses, anonymisées, réutilisables pour tous les clients (une puce par fait : - [clé] fait (agent)).",
        ]
      : [
          `# Mémoire de l'organisation — ${truncate(organisation, 120)}`,
          "Faits durables établis lors des projets précédents (une puce par fait : - [clé] fait (agent)).",
        ];
  const bullets = items
    .filter((m) => (m.scope ?? "organisation") === scope)
    .map((m) => `- [${truncate(m.key.replace(/[[\]]/g, ""), 100)}] ${truncate(m.fact, 400)} (${m.agent})`);
  return [...header, "", ...bullets, ""].join("\n");
}

/** Parses a memory file read back from a store into MemoryItems (unchanged facts keep their source). */
export function memoryItemsFromFile(
  content: string,
  scope: MemoryScope,
  source: string,
  previous: readonly MemoryItem[],
): MemoryItem[] {
  const before = new Map(previous.filter((m) => (m.scope ?? "organisation") === scope).map((m) => [m.key, m]));
  return parseMemoryBullets(content).map((p) => {
    const old = before.get(p.key);
    const unchanged = old !== undefined && truncate(old.fact, 400) === p.fact && old.agent === p.agent;
    return { ...p, scope, source: unchanged && old ? old.source : source };
  });
}

// ---------------------------------------------------------------------------------------------
// Case, options and kickoff message
// ---------------------------------------------------------------------------------------------

export interface ResolvedCase {
  id: string;
  title: string;
  organisation: string;
  sheet: string;
}

export function resolveCase(request: EngineContext["request"]): ResolvedCase {
  if (request.caseId === CUSTOM_CASE_ID) {
    const sheet = (request.customSheet ?? "").trim();
    if (!sheet) throw new Error("Fiche projet personnalisée manquante.");
    const heading = /^#\s+(.+)$/m.exec(sheet)?.[1] ?? "";
    const title = truncate(heading.replace(/^Fiche projet IA\s*[—–-]\s*/i, ""), 80) || "Projet personnalisé";
    const organisation = truncate(request.customOrganisation?.trim() || "Organisation non précisée", 120);
    return { id: CUSTOM_CASE_ID, title, organisation, sheet };
  }
  const found = findCase(request.caseId);
  if (!found) throw new Error(`Cas inconnu : ${request.caseId}`);
  return { id: found.id, title: found.title, organisation: found.organisation, sheet: found.sheet };
}

export interface EffectiveOptions {
  firmVoice: boolean;
  vote: boolean;
  deepDive: boolean;
  escalation: boolean;
  deepDiveMax: number;
}

export function effectiveOptions(options: RunOptions | undefined, maxIterations = deepDiveMax()): EffectiveOptions {
  return {
    firmVoice: options?.firmVoice !== false,
    vote: options?.vote !== false,
    deepDive: options?.deepDive !== false && maxIterations > 0,
    escalation: options?.escalation !== false,
    deepDiveMax: maxIterations,
  };
}

/** Memory stores attached to the session (resolved by runManaged). */
export interface MemoryMount {
  scope: MemoryScope;
  storeId: string;
  storeName: string;
  /** Path of the facts file inside the store. */
  path: string;
  /** Items the facts file held once seeded (baseline for what the run learns). */
  seeded?: readonly MemoryItem[];
}

export interface KickoffContext {
  kase: ResolvedCase;
  memory: readonly MemoryItem[];
  options: EffectiveOptions;
  registry: boolean;
  mounts: readonly MemoryMount[];
  budgetUsd: number;
  today?: string;
}

export function kickoffMessage(k: KickoffContext): string {
  const today =
    k.today ?? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date());
  // Cabinet lessons are anonymised: never tell another client which project they were learned on.
  const line = (m: MemoryItem) =>
    m.scope === "cabinet" ? `- [${m.key}] (${m.agent}) ${m.fact}` : `- [${m.key}] (${m.agent}) ${m.fact} — appris sur « ${m.source} »`;
  const org = k.memory.filter((m) => (m.scope ?? "organisation") === "organisation");
  const cabinet = k.memory.filter((m) => m.scope === "cabinet");
  const o = k.options;
  const mountsText =
    k.mounts.length > 0
      ? k.mounts
          .map(
            (m) =>
              `- magasin « ${m.storeName} » (portée ${m.scope}), fichier ${m.path.replace(/^\//, "")} : ` +
              (m.scope === "cabinet" ? "leçons du cabinet, anonymisées." : "faits de cette organisation."),
          )
          .join("\n") +
        `\nCes magasins sont montés sous ${MEMORY_MOUNT}/<nom du magasin>/ (ta note système donne le chemin exact). Lis-les au début (outil read) ; à la fin, écris-y les faits durables (outil write ou edit, une puce par fait « - [clé] fait (agent) », même clé pour mettre à jour). N'écris aucun autre fichier.`
      : "Aucun magasin de mémoire n'est monté : n'écris aucun fichier ; seul le bloc <memory> compte.";
  return `Date du jour : ${today}.
Lance le clearance IA de ce projet pour le comité de gouvernance IA.

caseId : ${k.kase.id}
projectName : ${k.kase.title}
organisation : ${k.kase.organisation}

<fiche_projet>
${k.kase.sheet}
</fiche_projet>

Options de ce run (elles priment sur ton système) :
- Voix Devoteam (skill devoteam-voice) : ${o.firmVoice ? "ACTIVÉE — applique-la au dossier final ; whatThisMeansForYou contient 3 à 5 puces « Ce que cela signifie pour vous »." : "DÉSACTIVÉE — style neutre ; whatThisMeansForYou = []."}
- Escalade vers l'Associé·e juridique senior : ${o.escalation ? "ACTIVÉE (une seule fois, si le VERDICT_PROVISOIRE du Juriste est HAUT_RISQUE, A_QUALIFIER ou INTERDIT)." : "DÉSACTIVÉE — n'écris pas de ligne ESCALADE et ne sollicite pas l'associé·e."}
- Vote sur un arbitrage contentieux : ${o.vote ? "ACTIVÉ." : "DÉSACTIVÉ — n'écris aucune ligne VOTE_QUESTION ou VOTE_DECISION et ne lance pas de copies votantes."}
- Approfondissement récursif : ${o.deepDive ? `ACTIVÉ — au plus ${o.deepDiveMax} itération(s), STOP dès que l'information n'est plus nouvelle.` : "DÉSACTIVÉ — n'écris aucune ligne APPROFONDISSEMENT ou CONSTAT."}
- Registre « ${MCP_SERVER_NAME} » (MCP, données fictives de l'organisation) : ${k.registry ? "DISPONIBLE — rappelle à chaque spécialiste concerné de l'interroger." : "INDISPONIBLE — n'en parle pas aux spécialistes."}
- Plafond de coût de la session : ${k.budgetUsd} $ (tous les agents compris).

Mémoire de l'organisation (faits établis lors de projets précédents : réutilise-les et transmets à chaque spécialiste ceux qui le concernent, sans les ré-instruire, mais vérifie qu'ils restent vrais pour ce projet) :
${org.length > 0 ? org.map(line).join("\n") : "(aucun fait mémorisé pour cette organisation)"}

Mémoire du cabinet (leçons transverses, tous clients) :
${cabinet.length > 0 ? cabinet.map(line).join("\n") : "(aucune leçon mémorisée)"}

Magasins de mémoire :
${mountsText}

Suis le déroulé de ton système, dans l'ordre : lecture, briefs aux quatre spécialistes en un seul message, escalade éventuelle, contre-expertise obligatoire, révisions, vote éventuel, dossier, approfondissement éventuel, mémoire, puis exactement un bloc <memory> final.`;
}

const NUDGE_MESSAGE = `Ta réponse finale est incomplète. Termine le clearance : si des révisions sont en attente, attends-les ; puis rends 2 à 4 phrases pour le comité, exactement un bloc <dossier>{…}</dossier> conforme au schéma de ton système et un bloc <memory>{"items":[…]}</memory>.`;
const NUDGE_INVALID = `Le bloc <dossier> que tu as rendu n'est pas un JSON valide conforme au schéma de ton système. Renvoie uniquement un bloc <dossier>{…}</dossier> corrigé (JSON strict, sans commentaire ni bloc de code), puis le bloc <memory>{"items":[…]}</memory>.`;

// ---------------------------------------------------------------------------------------------
// The pure mapper
// ---------------------------------------------------------------------------------------------

export class RunFailure extends Error {
  readonly recoverable: boolean;
  constructor(message: string, recoverable: boolean) {
    super(message);
    this.name = "RunFailure";
    this.recoverable = recoverable;
  }
}

/** I/O the mapper needs from the shell. */
export type MapperAction =
  | { type: "confirm"; eventId: string; name: string; allow: boolean; denyMessage?: string }
  | { type: "custom_tool_error"; eventId: string; name: string }
  | { type: "open_thread"; threadId: string; agent: AgentId };

/** "end_turn": the session went idle with end_turn and no open workflow run; the shell decides. */
export type PrimaryOutcome = "continue" | "done" | "end_turn";

export interface MapperResult {
  outcome: PrimaryOutcome;
  actions: MapperAction[];
}

export interface MapperConfig {
  runId: string;
  kase: ResolvedCase;
  memory: readonly MemoryItem[];
  options: EffectiveOptions;
  budgetUsd: number;
  now?: () => number;
  /** Plan flush delay when not all four specialists were briefed together (ms). */
  planFlushMs?: number;
}

interface Report {
  display: string;
  headline: string;
}

interface ThreadView {
  agent: AgentId;
  live: LiveText;
  forwarder: DeltaForwarder;
}

interface PendingMcp {
  agent: AgentId;
  server: string;
  tool: string;
  args: string;
}

interface VoteState {
  id: string;
  question: string;
  ballots: Map<VoteStance, { position: VotePosition; rationale: string }>;
  decided: boolean;
}

function toolPath(input: Record<string, unknown> | undefined): string {
  const x = input ?? {};
  for (const key of ["file_path", "path", "notebook_path"]) {
    const v = x[key];
    if (typeof v === "string" && v) return v;
  }
  return "";
}

/** Normalised absolute path under the memory mount, or null (rejects "..", control characters). */
export function memoryMountPath(raw: string): string | null {
  // eslint-disable-next-line no-control-regex
  // Relative paths resolve from the container's working directory, not the mount: refuse them.
  if (!raw || !raw.startsWith("/") || raw.length > 300 || /[\u0000-\u001f\\]/.test(raw)) return null;
  const parts: string[] = [];
  for (const part of raw.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  const p = `/${parts.join("/")}`;
  return p.startsWith(`${MEMORY_MOUNT}/`) ? p : null;
}

/** "/mnt/memory/<store>/organisations/x.md" -> "/memories/organisations/x.md" (same view as the direct engine). */
function memoryDisplayPath(mountPath: string): string {
  const inside = mountPath
    .slice(MEMORY_MOUNT.length + 1)
    .split("/")
    .slice(1)
    .join("/");
  return inside ? `/memories/${inside}` : "/memories";
}

function memoryCommand(tool: string): string {
  switch (tool) {
    case "write":
      return "create";
    case "edit":
      return "str_replace";
    default:
      return "view";
  }
}

function compactArgs(input: Record<string, unknown> | undefined): string {
  const parts = Object.entries(input ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}="${truncate(typeof v === "string" ? v : JSON.stringify(v), 60)}"`);
  return truncate(parts.join(", "), 200);
}

/** Short stage label for a brief: its first question, else its first line. */
function briefLabel(summary: string): string {
  return truncate(summary.split("\n").find((l) => l.includes("?")) ?? summary, 110);
}

/** Brief text without the project sheet (every brief repeats it) and marker lines, for stage display. */
function briefSummary(text: string): string {
  const stripped = text
    .replace(/<fiche_projet>[\s\S]*?<\/fiche_projet>/g, "")
    .split("\n")
    .filter((l) => l.trim() && !HIDDEN_LINE.test(l) && !/^\s*(date du jour|organisation|caseid|projectname)\b/i.test(l))
    .join("\n");
  return stripped.trim() || text.trim();
}

export class ManagedRunMapper {
  private readonly emit: Emit;
  private readonly config: MapperConfig;
  private readonly now: () => number;
  private readonly startedAt: number;
  private readonly kase: ResolvedCase;
  private readonly o: EffectiveOptions;

  private readonly statuses = new Map<AgentId, AgentStatus>();
  private readonly threadAgents = new Map<string, AgentId>();
  private readonly mainThreads = new Map<AgentId, string>();
  /** Voting copies of the Juriste: thread id -> stance (null until the POSTURE line is seen). */
  private readonly voterThreads = new Map<string, VoteStance | null>();
  private readonly runThreads = new Set<string>();
  private readonly threadViews = new Map<string, ThreadView>();
  private readonly unknownNames = new Set<string>();
  private readonly seenEvents = new Set<string>();
  private readonly seenToolEvents = new Set<string>();
  private readonly answeredTools = new Set<string>();
  private readonly openRuns = new Map<string, { name: string; phases: Map<string, string> }>();
  private readonly reports = new Map<AgentId, Report>();
  private readonly awaitingRevision = new Set<AgentId>();
  private readonly challenges: Challenge[] = [];
  private readonly pendingBriefs: { agent: AgentId; brief: string }[] = [];
  private readonly lastToolLabel = new Map<AgentId, string>();
  private readonly usageSeen = new Set<string>();
  private readonly pendingMcp = new Map<string, PendingMcp>();
  private readonly primaryLive = new LiveText();
  private readonly coordinatorOut: DeltaForwarder;

  private planEmitted = false;
  private planTimer: ReturnType<typeof setTimeout> | null = null;
  private auditReceived = false;
  private writingDossier = false;
  private tokensIn = 0;
  private tokensOut = 0;
  private listCostUsd: number | null = null;
  private lastMetricsAt = 0;

  // S8 escalation
  private escalated = false;
  private pendingEscalationReason = "";
  private seniorJoined = false;
  // S9 vote
  private vote: VoteState | null = null;
  private voteSkipped = false;
  private voteRecord: VoteRecord | null = null;
  private lastPostureQuestion = "";
  // S10 deep dives
  private readonly deepQuestions = new Map<number, { question: string; investigator: AgentId }>();
  private readonly deepAnswered = new Set<number>();
  private readonly deepPending = new Map<AgentId, number>();
  private readonly deepAwaiting = new Map<AgentId, number>();
  private readonly deepDives: DeepDive[] = [];
  // Dossier
  private dossier: Dossier | null = null;
  private lastDossierBody: string | null = null;
  private dossierProblem: string | null = null;
  private completed = false;

  constructor(emit: Emit, config: MapperConfig) {
    this.emit = emit;
    this.config = config;
    this.now = config.now ?? Date.now;
    this.startedAt = this.now();
    this.kase = config.kase;
    this.o = config.options;
    this.coordinatorOut = new DeltaForwarder(this.primaryLive, "coordinator", emit);
  }

  // ---- public surface ----------------------------------------------------------------------

  get hasDossier(): boolean {
    return this.dossier !== null;
  }

  /** Why the last dossier block could not be used (null when absent or valid). */
  get dossierIssue(): string | null {
    return this.dossierProblem;
  }

  get hasDossierBlock(): boolean {
    return this.lastDossierBody !== null;
  }

  log(message: string, agent?: AgentId, level: "info" | "warn" = "info"): void {
    this.emit({ type: "log", level, message, ...(agent ? { agent } : {}) });
  }

  start(): void {
    this.emit({
      type: "run.started",
      runId: this.config.runId,
      engine: "managed",
      caseId: this.kase.id,
      caseTitle: this.kase.title,
      organisation: this.kase.organisation,
      roster: ROSTER,
      startedAt: this.startedAt,
    });
    if (this.config.memory.length > 0) {
      const cabinet = this.config.memory.filter((m) => m.scope === "cabinet").length;
      const org = this.config.memory.length - cabinet;
      this.emit({ type: "memory.recalled", items: [...this.config.memory] });
      this.log(
        `L'équipe se souvient : ${org} fait(s) établi(s) pour ${this.kase.organisation}` +
          (cabinet > 0 ? ` et ${cabinet} leçon(s) du cabinet.` : "."),
      );
    }
    this.setStatus("coordinator", "working", "Lit la fiche projet");
  }

  dispose(): void {
    if (this.planTimer) clearTimeout(this.planTimer);
    this.planTimer = null;
  }

  metrics(force = false): void {
    const now = this.now();
    if (!force && now - this.lastMetricsAt < METRICS_INTERVAL_MS) return;
    this.lastMetricsAt = now;
    const price = estimatedPrice();
    const estimate = (this.tokensIn * price.input + this.tokensOut * price.output) / 1_000_000;
    const cost = this.listCostUsd ?? estimate;
    this.emit({
      type: "metrics",
      elapsedMs: now - this.startedAt,
      inputTokens: this.tokensIn,
      outputTokens: this.tokensOut,
      costUsd: Math.round(cost * 10_000) / 10_000,
    });
  }

  applyUsageSnapshot(usage: UsageSnapshot | null | undefined): void {
    if (!usage) return;
    const input =
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation?.ephemeral_1h_input_tokens ?? 0) +
      (usage.cache_creation?.ephemeral_5m_input_tokens ?? 0);
    this.tokensIn = Math.max(this.tokensIn, input);
    this.tokensOut = Math.max(this.tokensOut, usage.output_tokens ?? 0);
    const amount = usage.list_cost?.amount;
    if (amount && /^\d+$/.test(amount) && usage.list_cost?.currency === "USD") this.listCostUsd = Number(amount) / 100;
  }

  /** Handles one event of the primary stream (or of the history replayed after a reconnect). */
  primary(event: ManagedPrimaryEvent): MapperResult {
    const actions: MapperAction[] = [];
    const outcome = this.handlePrimary(event, actions);
    return { outcome, actions };
  }

  /** Handles one event of a per-thread stream. `ended` tells the shell to close that stream. */
  thread(threadId: string, event: ManagedThreadEvent): { ended: boolean; actions: MapperAction[] } {
    const actions: MapperAction[] = [];
    const view = this.threadViews.get(threadId);
    const agent = view?.agent ?? this.threadAgents.get(threadId);
    if (!agent) return { ended: false, actions };
    // A voting copy (or the analysis thread reused for a ballot) never streams into the Juriste's card.
    const live = view && !this.isVoterThread(threadId) ? view : null;
    switch (event.type) {
      case "event_start":
        if (live && event.event.type === "agent.message") live.live.start(event.event.id);
        break;
      case "event_delta":
        if (live) {
          live.live.delta(event.event_id, event.delta.content.text, event.delta.index ?? 0);
          live.forwarder.update(event.event_id);
        }
        break;
      case "agent.message":
        if (live) {
          live.live.message(event.id, textOf(event.content));
          live.forwarder.update(event.id);
        }
        break;
      case "agent.tool_use":
        this.onToolUse(event, agent, actions);
        break;
      case "agent.mcp_tool_use":
        this.onMcpToolUse(event, agent, actions);
        break;
      case "agent.mcp_tool_result":
        this.onMcpToolResult(event);
        break;
      case "span.model_request_end":
        this.addModelUsage(event.id, event.model_usage);
        // A failed request leaves its preview unreconciled (no buffered agent.message follows).
        if (live && event.is_error && live.live.discardPreviews()) live.forwarder.resync();
        break;
      case "session.thread_status_terminated":
        if (event.session_thread_id === threadId) return { ended: true, actions };
        break;
      case "session.status_terminated":
        return { ended: true, actions };
      default:
        break;
    }
    return { ended: false, actions };
  }

  /**
   * Called once the session is over (or stopped after the dossier). Emits the closing events:
   * appendix, final coordinator output, statuses, memory.learned, metrics, run.completed.
   * `storeItems`: facts read back from the memory stores (null when no store was mounted).
   * Throws RunFailure when no usable dossier was produced.
   */
  finish(storeItems: readonly MemoryItem[] | null, opts: { partial?: string } = {}): void {
    if (this.completed) return;
    this.flushPlanIfPending();
    if (!this.dossier) this.tryDossier(true);
    const dossier = this.dossier;
    if (!dossier) {
      throw new RunFailure(
        this.dossierProblem ?? "Le coordinateur n'a pas rendu de bloc <dossier> : dossier de décision indisponible.",
        true,
      );
    }
    if (opts.partial) this.log(opts.partial, "coordinator", "warn");
    // A deep dive left without its CONSTAT (budget, timeout) is closed explicitly.
    for (const [iteration, q] of [...this.deepQuestions.entries()].sort((a, b) => a[0] - b[0])) {
      if (this.deepAnswered.has(iteration)) continue;
      this.deepAnswered.add(iteration);
      const answer = "Approfondissement non conclu avant la fin de la session : point à vérifier par l'équipe.";
      this.emit({ type: "deepdive.answer", iteration, answer, stop: true });
      this.deepDives.push({ iteration, question: q.question, finding: answer, investigator: q.investigator });
    }
    if (this.deepDives.length > 0) {
      const deepDives = [...this.deepDives].sort((a, b) => a.iteration - b.iteration);
      dossier.deepDives = deepDives;
      this.emit({ type: "dossier.appendix", deepDives });
    }
    const closing = displayText(this.primaryLive.committedText, "coordinator");
    this.emit({
      type: "agent.output",
      agent: "coordinator",
      text: closing || dossier.verdictRationale,
      headline: truncate(dossier.executiveSummary[0] ?? dossier.verdictRationale ?? "", 220),
    });
    const participants: AgentId[] = this.seniorJoined ? [...ROSTER, "senior"] : [...ROSTER];
    for (const agent of participants) if (this.statuses.get(agent) !== "error") this.setStatus(agent, "done");

    const learned = this.learnedItems(storeItems);
    if (learned.length > 0) {
      this.emit({ type: "memory.learned", items: learned });
      const cabinet = learned.filter((m) => m.scope === "cabinet").length;
      this.log(
        `L'équipe retient ${learned.length - cabinet} fait(s) pour ${this.kase.organisation}` +
          (cabinet > 0 ? ` et ${cabinet} leçon(s) pour le cabinet.` : "."),
      );
    } else {
      this.log("Aucun fait nouveau à mémoriser.", undefined, "warn");
    }
    this.metrics(true);
    this.completed = true;
    this.emit({ type: "run.completed", elapsedMs: this.now() - this.startedAt });
  }

  // ---- statuses, usage, threads ------------------------------------------------------------

  private setStatus(agent: AgentId, status: AgentStatus, note?: string): void {
    if (this.statuses.get(agent) === status && !note) return;
    this.statuses.set(agent, status);
    this.emit({ type: "agent.status", agent, status, ...(note ? { note } : {}) });
  }

  private addModelUsage(eventId: string, usage: ModelUsage): void {
    if (this.usageSeen.has(eventId)) return;
    this.usageSeen.add(eventId);
    this.tokensIn += usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens;
    this.tokensOut += usage.output_tokens;
    this.metrics();
  }

  private resolveThreadAgent(threadId: string | null | undefined, name: string | null | undefined): AgentId | null {
    if (threadId && this.threadAgents.has(threadId)) return this.threadAgents.get(threadId) ?? null;
    const agent = agentFromName(name);
    if (agent && threadId) {
      this.threadAgents.set(threadId, agent);
      if (!this.mainThreads.has(agent)) this.mainThreads.set(agent, threadId);
    }
    if (!agent && name && !this.unknownNames.has(name)) {
      this.unknownNames.add(name);
      this.log(`Agent hors roster dans la session : « ${truncate(name, 80)} » (événements ignorés).`, undefined, "warn");
    }
    return agent;
  }

  private isVoterThread(threadId: string | null | undefined): boolean {
    return Boolean(threadId && this.voterThreads.has(threadId));
  }

  private requestThreadStream(threadId: string, agent: AgentId, actions: MapperAction[]): void {
    if (this.threadViews.has(threadId) || this.threadViews.size >= MAX_THREAD_STREAMS) return;
    const live = new LiveText();
    this.threadViews.set(threadId, { agent, live, forwarder: new DeltaForwarder(live, agent, this.emit) });
    actions.push({ type: "open_thread", threadId, agent });
  }

  private sealThread(threadId: string): void {
    this.threadViews.get(threadId)?.forwarder.seal();
  }

  // ---- plan and briefs ---------------------------------------------------------------------

  private flushPlanIfPending(): void {
    if (!this.planEmitted || this.pendingBriefs.length) this.flushPlan();
  }

  private flushPlan(): void {
    if (this.planTimer) clearTimeout(this.planTimer);
    this.planTimer = null;
    if (!this.planEmitted) {
      this.planEmitted = true;
      const reading = displayText(this.primaryLive.text, "coordinator");
      this.emit({
        type: "coordinator.plan",
        summary: truncate(
          reading || `Le coordinateur briefe ${this.pendingBriefs.length} spécialiste(s) sur ${this.kase.title}.`,
          700,
        ),
        briefs: this.pendingBriefs.map((b) => ({ agent: b.agent, brief: truncate(b.brief, 700) })),
      });
      this.log(`Le coordinateur briefe ${this.pendingBriefs.length} spécialiste(s) en parallèle.`, "coordinator");
      this.setStatus("coordinator", "waiting", "Attend les rapports");
    }
    for (const b of this.pendingBriefs.splice(0)) {
      this.emit({ type: "handoff", from: "coordinator", to: b.agent, kind: "brief", label: briefLabel(b.brief) });
      const current = this.statuses.get(b.agent);
      if (!current || current === "idle") this.setStatus(b.agent, "briefed");
    }
  }

  // ---- coordinator text --------------------------------------------------------------------

  private onCoordinatorMessage(text: string): void {
    const withoutJson = text.replace(/<(dossier|memory)>[\s\S]*?<\/\1>/g, "");
    for (const marker of parseCoordinatorMarkers(withoutJson)) {
      switch (marker.kind) {
        case "escalation":
          this.pendingEscalationReason = marker.reason;
          this.emitEscalation(marker.reason);
          break;
        case "vote_question":
          this.onVoteQuestion(marker.question);
          break;
        case "vote_decision":
          this.onVoteDecision(marker.decision, marker.rationale);
          break;
        case "deepdive":
          this.onDeepDiveQuestion(marker.iteration, marker.agent, marker.question);
          break;
        case "finding":
          this.onDeepDiveFinding(marker.iteration, marker.stop, marker.finding);
          break;
      }
    }
    this.tryDossier(false);
  }

  private emitEscalation(reason: string): void {
    if (this.escalated) return;
    this.escalated = true;
    this.seniorJoined = true;
    if (!this.o.escalation) {
      this.log("Escalade désactivée pour ce run, mais le coordinateur l'a demandée.", "coordinator", "warn");
    }
    const why = reason || "Qualification à fort enjeu : second regard de l'associé·e senior.";
    this.emit({ type: "escalation", from: "aiact", to: "senior", reason: truncate(why, 300) });
    this.setStatus("senior", "briefed", "Escalade du Juriste AI Act");
    this.log("Le Juriste AI Act escalade la qualification à l'associé·e juridique senior.", "aiact");
  }

  // ---- S9 vote -----------------------------------------------------------------------------

  private onVoteQuestion(question: string | null): void {
    if (this.vote || this.voteSkipped) return;
    if (!question) {
      this.voteSkipped = true;
      this.log("Pas d'arbitrage contentieux : pas de vote.", "coordinator");
      return;
    }
    if (!this.o.vote) {
      this.voteSkipped = true;
      this.log("Vote désactivé pour ce run : question contentieuse non soumise au vote.", "coordinator", "warn");
      return;
    }
    this.startVote(question);
  }

  private startVote(question: string): void {
    this.vote = { id: `${this.config.runId}-vote`, question, ballots: new Map(), decided: false };
    this.emit({
      type: "vote.started",
      voteId: this.vote.id,
      question,
      voters: STANCES.map((stance) => ({ voterId: `aiact-${stance}`, stance, label: STANCE_LABEL[stance] })),
    });
    this.setStatus("coordinator", "waiting", "Vote du Juriste en trois postures");
    this.log("Arbitrage contentieux : trois copies du Juriste votent en parallèle.", "coordinator");
  }

  private onBallots(threadId: string, raw: string): void {
    if (!this.vote) {
      if (!this.o.vote || this.voteSkipped) return;
      this.startVote(this.lastPostureQuestion || "Arbitrage contentieux soumis au vote.");
    }
    const vote = this.vote;
    if (!vote || vote.decided) return;
    for (const ballot of parseBallots(raw)) {
      const stance = ballot.stance ?? this.voterThreads.get(threadId) ?? STANCES.find((s) => !vote.ballots.has(s)) ?? null;
      if (!stance || vote.ballots.has(stance)) continue;
      vote.ballots.set(stance, { position: ballot.position, rationale: ballot.rationale });
      this.emit({
        type: "vote.ballot",
        voteId: vote.id,
        voterId: `aiact-${stance}`,
        stance,
        position: ballot.position,
        rationale: ballot.rationale,
      });
    }
  }

  private onVoteDecision(decision: string, rationale: string): void {
    const vote = this.vote;
    if (!vote || vote.decided) return;
    vote.decided = true;
    const tally: Record<VotePosition, number> = { OUI: 0, NON: 0, NUANCE: 0 };
    for (const b of vote.ballots.values()) tally[b.position] += 1;
    this.emit({ type: "vote.result", voteId: vote.id, decision, rationale, tally });
    this.voteRecord = {
      question: vote.question,
      decision,
      rationale,
      ballots: STANCES.flatMap((stance) => {
        const b = vote.ballots.get(stance);
        return b ? [{ stance, position: b.position, rationale: b.rationale }] : [];
      }),
    };
    if (vote.ballots.size < STANCES.length) {
      this.log(`Vote tranché avec ${vote.ballots.size} bulletin(s) sur 3.`, "coordinator", "warn");
    }
    if (this.dossier && !this.dossier.vote) this.dossier.vote = this.voteRecord;
    this.setStatus("coordinator", "working", "Rédige le dossier de décision");
  }

  // ---- S10 deep dives ----------------------------------------------------------------------

  private onDeepDiveQuestion(iteration: number, agent: AgentId | null, question: string): void {
    if (this.deepQuestions.has(iteration)) return;
    if (!this.o.deepDive) {
      this.log("Approfondissement désactivé pour ce run : question ignorée.", "coordinator", "warn");
      return;
    }
    if (iteration > this.o.deepDiveMax || this.deepQuestions.size >= this.o.deepDiveMax) {
      this.log(`Limite de ${this.o.deepDiveMax} approfondissement(s) atteinte : question ignorée.`, "coordinator", "warn");
      return;
    }
    const investigator = agent && SPECIALISTS.includes(agent) ? agent : null;
    if (!investigator) {
      this.log("Approfondissement sans enquêteur reconnu parmi les spécialistes : ignoré.", "coordinator", "warn");
      return;
    }
    this.deepQuestions.set(iteration, { question, investigator });
    this.deepPending.set(investigator, iteration);
    this.emit({ type: "deepdive.question", iteration, question, investigator });
    this.setStatus("coordinator", "waiting", `Approfondissement ${iteration}`);
  }

  private onDeepDiveFinding(iteration: number, stop: boolean, finding: string): void {
    const q = this.deepQuestions.get(iteration);
    if (!q || this.deepAnswered.has(iteration)) return;
    this.deepAnswered.add(iteration);
    const forcedStop = stop || iteration >= this.o.deepDiveMax;
    this.emit({ type: "deepdive.answer", iteration, answer: finding, stop: forcedStop });
    this.deepDives.push({ iteration, question: q.question, finding, investigator: q.investigator });
    this.setStatus("coordinator", "working", forcedStop ? "Consigne la mémoire" : "Cherche l'hypothèse suivante");
  }

  // ---- dossier -----------------------------------------------------------------------------

  private tryDossier(final: boolean): void {
    if (this.dossier) return;
    const body = lastBlock(this.primaryLive.committedText, "dossier");
    if (body === null) return;
    if (body === this.lastDossierBody && !final) return;
    this.lastDossierBody = body;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      this.dossierProblem = "Le bloc <dossier> du coordinateur n'est pas un JSON valide.";
      if (!final) this.log(this.dossierProblem, "coordinator", "warn");
      return;
    }
    if (parsed && typeof parsed === "object") {
      Object.assign(parsed, { caseId: this.kase.id, organisation: this.kase.organisation, projectName: this.kase.title });
    }
    if (!isDossier(parsed)) {
      this.dossierProblem = "Le dossier du coordinateur ne respecte pas le format attendu (schéma Dossier).";
      if (!final) this.log(this.dossierProblem, "coordinator", "warn");
      return;
    }
    this.dossierProblem = null;
    const dossier: Dossier = parsed;
    dossier.executiveSummary = dossier.executiveSummary.slice(0, 3);
    if (!RISKS.includes(dossier.riskClass)) dossier.riskClass = "A_QUALIFIER";
    const bullets: unknown[] = Array.isArray(dossier.whatThisMeansForYou) ? dossier.whatThisMeansForYou : [];
    const clean = bullets.filter((b): b is string => typeof b === "string" && b.trim().length > 0);
    dossier.whatThisMeansForYou = this.o.firmVoice ? clean.slice(0, 5).map((b) => truncate(b, 400)) : [];
    dossier.voice = this.o.firmVoice ? "devoteam" : "neutre";
    if (this.voteRecord) dossier.vote = this.voteRecord;
    else delete dossier.vote;
    delete dossier.deepDives;
    this.dossier = dossier;

    if (!this.auditReceived) {
      this.log("Dossier rendu sans contre-expertise de l'auditeur·rice : à faire relire.", "coordinator", "warn");
    }
    if (this.o.firmVoice) {
      this.emit({ type: "skill.applied", agent: "coordinator", skill: "devoteam-voice", label: "Voix Devoteam appliquée" });
      if (dossier.whatThisMeansForYou.length === 0) {
        this.log("Voix Devoteam : aucune puce « Ce que cela signifie pour vous » rendue.", "coordinator", "warn");
      }
    }
    this.emit({
      type: "verdict.update",
      verdict: dossier.verdict,
      riskClass: dossier.riskClass,
      confidence: 0.9,
      reason: truncate(dossier.verdictRationale ?? "", 280),
    });
    this.emit({ type: "dossier.ready", dossier });
    this.emit({
      type: "agent.output",
      agent: "coordinator",
      text: displayText(this.primaryLive.committedText, "coordinator") || dossier.verdictRationale,
      headline: truncate(dossier.executiveSummary[0] ?? dossier.verdictRationale ?? "", 220),
    });
    this.log("Dossier de décision prêt : l'humain valide au lieu de rédiger.", "coordinator");
    if (!final) {
      this.setStatus(
        "coordinator",
        "working",
        this.o.deepDive ? "Cherche l'hypothèse la plus risquée" : "Consigne la mémoire",
      );
    }
  }

  private learnedItems(storeItems: readonly MemoryItem[] | null): MemoryItem[] {
    const source = this.kase.title;
    const merged = new Map<string, MemoryItem>();
    for (const item of storeItems ?? []) merged.set(`${item.scope ?? "organisation"}:${item.key}`, item);
    for (const item of parseMemoryBlock(this.primaryLive.committedText, source)) {
      merged.set(`${item.scope ?? "organisation"}:${item.key}`, item);
    }
    const changed = anonymiseCabinetItems(
      changedMemoryItems([...merged.values()], this.config.memory).map((m) => ({ ...m, source })),
      { organisation: this.kase.organisation, project: source },
    );
    // Keep both scopes represented when the model is prolific.
    const cabinet = changed.filter((m) => m.scope === "cabinet").slice(0, 4);
    const org = changed.filter((m) => m.scope !== "cabinet").slice(0, MAX_LEARNED_ITEMS - cabinet.length);
    return [...org, ...cabinet];
  }

  // ---- cross-thread messages ---------------------------------------------------------------

  private onMessageSent(toThread: string, toName: string | null | undefined, content: readonly ContentBlock[]): void {
    const agent = this.resolveThreadAgent(toThread, toName);
    if (!agent || agent === "coordinator") return;
    const text = textOf(content);

    if (agent === "senior") {
      this.seniorJoined = true;
      if (!this.escalated) this.emitEscalation(this.pendingEscalationReason || briefLabel(briefSummary(text)));
      this.setStatus("senior", "briefed", "Contrôle la qualification");
      return;
    }

    // S9 — a voting copy of the Juriste (POSTURE|<stance> in the message).
    const posture = parsePosture(text);
    if (agent === "aiact" && (posture || this.isVoterThread(toThread))) {
      const stance = posture ?? this.voterThreads.get(toThread) ?? null;
      this.voterThreads.set(toThread, stance);
      // If the coordinator reused the analysis thread, its live text must not mix with the ballot.
      this.sealThread(toThread);
      const question = briefSummary(text)
        .split("\n")
        .find((l) => l.includes("?"));
      if (question) this.lastPostureQuestion = truncate(question, 400);
      return;
    }

    if (agent === "auditor") {
      this.flushPlanIfPending();
      this.emit({
        type: "handoff",
        from: "coordinator",
        to: "auditor",
        kind: "brief",
        label: this.reports.size > 0 ? `Contre-expertise des ${this.reports.size} analyses` : briefLabel(briefSummary(text)),
      });
      this.setStatus("auditor", "briefed");
      this.setStatus("coordinator", "waiting", "Attend la contre-expertise");
      this.log("Le coordinateur soumet les analyses à la contre-expertise.", "coordinator");
      return;
    }

    // S10 — deep-dive brief: announced by a coordinator marker, or carried by the message itself.
    if (this.reports.has(agent) && !this.deepPending.has(agent)) {
      for (const m of parseCoordinatorMarkers(text)) {
        if (m.kind === "deepdive" && !this.deepQuestions.has(m.iteration)) this.onDeepDiveQuestion(m.iteration, agent, m.question);
      }
    }
    const deepIteration = this.deepPending.get(agent);
    if (deepIteration !== undefined) {
      this.deepPending.delete(agent);
      this.deepAwaiting.set(agent, deepIteration);
      const q = this.deepQuestions.get(deepIteration);
      this.emit({
        type: "handoff",
        from: "coordinator",
        to: agent,
        kind: "brief",
        label: truncate(`Approfondissement ${deepIteration} : ${q?.question ?? briefSummary(text)}`, 110),
      });
      this.emit({ type: "agent.delta", agent, text: deepDiveSeparator(deepIteration) });
      this.setStatus(agent, "briefed", `Approfondissement ${deepIteration}`);
      return;
    }

    if (this.auditReceived && this.reports.has(agent)) {
      // The coordinator forwards the auditor's challenge to the specialist.
      this.awaitingRevision.add(agent);
      const targeted = this.challenges.filter((c) => c.target === agent);
      const label = targeted.length > 0 ? `${targeted[0].severity} : ${targeted[0].issue}` : briefSummary(text);
      this.emit({ type: "handoff", from: "auditor", to: agent, kind: "challenge", label: truncate(label, 110) });
      this.emit({ type: "agent.delta", agent, text: REVISION_SEPARATOR });
      this.setStatus(agent, "challenged");
      return;
    }
    if (this.planEmitted) {
      this.emit({ type: "handoff", from: "coordinator", to: agent, kind: "brief", label: briefLabel(briefSummary(text)) });
      if (!this.statuses.get(agent) || this.statuses.get(agent) === "idle") this.setStatus(agent, "briefed");
      return;
    }
    if (!this.pendingBriefs.some((b) => b.agent === agent)) this.pendingBriefs.push({ agent, brief: briefSummary(text) });
    if (SPECIALISTS.every((s) => this.pendingBriefs.some((b) => b.agent === s))) this.flushPlan();
    else if (!this.planTimer) this.planTimer = setTimeout(() => this.flushPlan(), this.config.planFlushMs ?? PLAN_FLUSH_MS);
  }

  private emitProvisionalVerdict(raw: string, headline: string, confidence: number, agent: AgentId): void {
    const parsed = parseVerdictLine(raw);
    if (!parsed) {
      this.log(`${AGENTS[agent].name} n'a pas donné de verdict provisoire lisible.`, agent, "warn");
      return;
    }
    this.emit({
      type: "verdict.update",
      verdict: verdictFromRisk(parsed.risk),
      riskClass: parsed.risk,
      confidence,
      reason: headline,
    });
    if (agent === "aiact" && this.o.escalation && !this.escalated && ESCALATION_RISKS.includes(parsed.risk)) {
      this.log(`Qualification ${parsed.risk} : escalade attendue vers l'associé·e senior.`, "aiact");
    }
  }

  private onAuditReceived(raw: string): void {
    this.auditReceived = true;
    const audit = parseAudit(raw);
    const fresh = audit.challenges.filter((c) => !this.challenges.some((x) => x.target === c.target && x.claim === c.claim));
    for (const c of fresh.slice(0, Math.max(0, MAX_CHALLENGES - this.challenges.length))) {
      const challenge: Challenge = { id: `c${this.challenges.length + 1}`, ...c };
      this.challenges.push(challenge);
      this.emit({ type: "critic.challenge", challenge });
      this.setStatus(c.target, "challenged");
    }
    let verdict = audit.verdict;
    if (!verdict) {
      verdict = audit.challenges.some((c) => c.severity !== "mineur") ? "A_REVOIR" : "VALIDE";
      this.log("L'auditeur n'a pas donné de verdict explicite : verdict déduit des contestations.", "auditor", "warn");
    }
    this.emit({ type: "critic.verdict", verdict, summary: truncate(audit.summary, 600) });
    const display = displayText(raw, "auditor");
    this.emit({ type: "agent.output", agent: "auditor", text: display, headline: headlineOf(display) });
    this.emit({ type: "handoff", from: "auditor", to: "coordinator", kind: "report", label: truncate(headlineOf(display), 110) });
    this.setStatus("auditor", "done");
    this.log(
      fresh.length > 0
        ? `L'auditeur conteste ${fresh.length} conclusion${fresh.length > 1 ? "s" : ""}.`
        : "L'auditeur valide les analyses sans nouvelle contestation.",
      "auditor",
    );
  }

  private onMessageReceived(fromThread: string, fromName: string | null | undefined, content: readonly ContentBlock[]): void {
    const agent = this.resolveThreadAgent(fromThread, fromName);
    if (!agent || agent === "coordinator") return;
    const raw = textOf(content);
    if (!raw) return;

    // S9 — ballots (from a voting copy, or any Juriste reply carrying BULLETIN lines).
    if (agent === "aiact" && (this.isVoterThread(fromThread) || hasMarker(raw, MARKERS.ballot))) {
      this.sealThread(fromThread);
      if (!this.voterThreads.has(fromThread)) this.voterThreads.set(fromThread, null);
      this.onBallots(fromThread, raw);
      // The analysis thread can serve again (deep dive) once its ballot is in.
      if (this.mainThreads.get("aiact") === fromThread) this.voterThreads.delete(fromThread);
      return;
    }

    this.sealThread(fromThread);
    if (agent === "auditor") {
      this.onAuditReceived(raw);
      return;
    }

    const shown = displayText(raw, agent);
    const headline = headlineOf(shown);

    if (agent === "senior") {
      this.seniorJoined = true;
      const previous = this.reports.get("senior");
      const display = previous ? `${previous.display}\n\n---\n${shown}` : shown;
      this.reports.set("senior", { display, headline });
      this.emit({ type: "agent.output", agent: "senior", text: display, headline });
      this.emit({ type: "handoff", from: "senior", to: "coordinator", kind: "report", label: truncate(headline, 110) });
      this.setStatus("senior", "done");
      this.emitProvisionalVerdict(raw, headline, 0.85, "senior");
      return;
    }

    this.flushPlanIfPending();
    const previous = this.reports.get(agent);

    // S10 — answer to a deep-dive question.
    const deepIteration = this.deepAwaiting.get(agent);
    if (previous && deepIteration !== undefined) {
      this.deepAwaiting.delete(agent);
      const display = `${previous.display}${deepDiveSeparator(deepIteration)}${shown}`;
      this.reports.set(agent, { display, headline: previous.headline });
      this.emit({ type: "agent.output", agent, text: display, headline: previous.headline });
      this.emit({
        type: "handoff",
        from: agent,
        to: "coordinator",
        kind: "report",
        label: truncate(`Approfondissement ${deepIteration} : ${headline}`, 110),
      });
      this.setStatus(agent, "done");
      return;
    }

    // A second report after the audit is a revision, even if the forwarded challenge was not recognised.
    if (previous && (this.awaitingRevision.has(agent) || this.auditReceived)) {
      this.awaitingRevision.delete(agent);
      const display = `${previous.display}${REVISION_SEPARATOR}${shown}`;
      this.reports.set(agent, { display, headline });
      this.emit({ type: "agent.output", agent, text: display, headline });
      this.emit({ type: "handoff", from: agent, to: "coordinator", kind: "revision", label: truncate(headline, 110) });
      this.setStatus(agent, "done");
      if (agent === "aiact") this.emitProvisionalVerdict(raw, headline, 0.75, "aiact");
      return;
    }
    this.reports.set(agent, { display: shown, headline });
    this.emit({ type: "agent.output", agent, text: shown, headline });
    this.emit({ type: "handoff", from: agent, to: "coordinator", kind: "report", label: truncate(headline, 110) });
    this.setStatus(agent, "waiting");
    if (agent === "aiact") this.emitProvisionalVerdict(raw, headline, 0.55, "aiact");
    if (SPECIALISTS.every((s) => this.reports.has(s)) && !this.auditReceived) {
      this.log("Les quatre analyses sont arrivées.", "coordinator");
    }
  }

  // ---- tools -------------------------------------------------------------------------------

  private toolLabel(event: ToolUseEvent, agent: AgentId): string | null {
    if (SILENT_TOOLS.has(event.name)) return null;
    const filePath = toolPath(event.input);
    const skill = /\/skills?\/([a-z0-9-]+)/i.exec(filePath)?.[1];
    if (event.name === "read") {
      if (skill || /skill/i.test(filePath)) return `Consulte la skill ${skill ?? AGENTS[agent].skill}`;
      return filePath ? `Lit ${filePath.split("/").pop()}` : "Lit un document";
    }
    if (event.name === "glob" || event.name === "grep") {
      return skill || /skill/i.test(filePath) ? `Parcourt la skill ${skill ?? AGENTS[agent].skill}` : "Parcourt ses ressources";
    }
    if (event.name === "bash") return "Exécute une commande dans le bac à sable";
    return null;
  }

  /** Policy for calls that paused for a decision: read-only, and writes inside the memory mount only. */
  private decideTool(name: string, input: Record<string, unknown> | undefined): { allow: boolean; denyMessage?: string } {
    if (READ_ONLY_TOOLS.has(name)) return { allow: true };
    if (MEMORY_WRITE_TOOLS.has(name)) {
      const p = memoryMountPath(toolPath(input));
      if (p && /\.md$/i.test(p)) return { allow: true };
      return {
        allow: false,
        denyMessage: `Écriture refusée : seuls les fichiers .md des magasins de mémoire (${MEMORY_MOUNT}/…) peuvent être écrits.`,
      };
    }
    return {
      allow: false,
      denyMessage: "Outil non autorisé dans AI Clearance : lecture de ta skill, registre en lecture seule et mémoire uniquement.",
    };
  }

  private onToolUse(event: ToolUseEvent, agent: AgentId, actions: MapperAction[]): void {
    const first = !this.seenToolEvents.has(event.id);
    this.seenToolEvents.add(event.id);
    const mountPath = memoryMountPath(toolPath(event.input));
    if (first) {
      if (mountPath) {
        if (event.evaluated_permission !== "deny") {
          this.emit({ type: "memory.tool", agent, command: memoryCommand(event.name), path: memoryDisplayPath(mountPath) });
        }
      } else {
        const label = this.toolLabel(event, agent);
        if (label && this.lastToolLabel.get(agent) !== label) {
          this.lastToolLabel.set(agent, label);
          this.emit({ type: "agent.tool", agent, label });
        }
      }
    }
    if (event.evaluated_permission === "ask" && !this.answeredTools.has(event.id)) {
      this.answeredTools.add(event.id);
      actions.push({ type: "confirm", eventId: event.id, name: event.name, ...this.decideTool(event.name, event.input) });
    }
  }

  private onMcpToolUse(event: McpToolUseEvent, agent: AgentId, actions: MapperAction[]): void {
    if (!this.seenToolEvents.has(event.id)) {
      this.seenToolEvents.add(event.id);
      if (event.evaluated_permission !== "deny") {
        this.pendingMcp.set(event.id, { agent, server: event.mcp_server_name, tool: event.name, args: compactArgs(event.input) });
      }
    }
    if (event.evaluated_permission === "ask" && !this.answeredTools.has(event.id)) {
      this.answeredTools.add(event.id);
      const allow = event.mcp_server_name === MCP_SERVER_NAME && REGISTRY_TOOL_NAMES.has(event.name);
      actions.push(
        allow
          ? { type: "confirm", eventId: event.id, name: event.name, allow: true }
          : {
              type: "confirm",
              eventId: event.id,
              name: event.name,
              allow: false,
              denyMessage: `Seuls les outils du registre « ${MCP_SERVER_NAME} » sont autorisés.`,
            },
      );
      if (!allow) this.pendingMcp.delete(event.id);
    }
  }

  private onMcpToolResult(event: McpToolResultEvent): void {
    const pending = this.pendingMcp.get(event.mcp_tool_use_id);
    if (!pending) return;
    this.pendingMcp.delete(event.mcp_tool_use_id);
    const text = (event.content ?? [])
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("\n")
      .trim();
    const firstLine = text.split("\n").find((l) => l.trim()) ?? "";
    const result = event.is_error
      ? `Erreur : ${truncate(firstLine || "appel en échec", 150)}`
      : truncate(firstLine || "Réponse vide.", 160);
    this.emit({ type: "mcp.call", agent: pending.agent, server: pending.server, tool: pending.tool, args: pending.args, result });
  }

  // ---- primary stream ----------------------------------------------------------------------

  private handlePrimary(event: ManagedPrimaryEvent, actions: MapperAction[]): PrimaryOutcome {
    if ("id" in event && typeof event.id === "string" && event.id) {
      if (this.seenEvents.has(event.id)) return "continue";
      this.seenEvents.add(event.id);
    }
    switch (event.type) {
      case "event_start":
        if (event.event.type === "agent.message") this.primaryLive.start(event.event.id);
        return "continue";
      case "event_delta":
        this.primaryLive.delta(event.event_id, event.delta.content.text, event.delta.index ?? 0);
        this.coordinatorOut.update(event.event_id);
        break;
      case "agent.message": {
        const text = textOf(event.content);
        this.primaryLive.message(event.id, text);
        this.coordinatorOut.update(event.id);
        this.onCoordinatorMessage(text);
        break;
      }
      case "agent.tool_use": {
        const agent = event.session_thread_id
          ? (this.resolveThreadAgent(event.session_thread_id, null) ?? "coordinator")
          : "coordinator";
        this.onToolUse(event, agent, actions);
        return "continue";
      }
      case "agent.mcp_tool_use": {
        const agent = event.session_thread_id
          ? (this.resolveThreadAgent(event.session_thread_id, null) ?? "coordinator")
          : "coordinator";
        this.onMcpToolUse(event, agent, actions);
        return "continue";
      }
      case "agent.mcp_tool_result":
        this.onMcpToolResult(event);
        return "continue";
      case "agent.custom_tool_use":
        // No custom tools are configured: close the call so the session never blocks on it.
        if (!this.answeredTools.has(event.id)) {
          this.answeredTools.add(event.id);
          actions.push({ type: "custom_tool_error", eventId: event.id, name: event.name });
        }
        return "continue";
      case "agent.thread_message_sent":
        this.onMessageSent(event.to_session_thread_id, event.to_agent_name, event.content);
        return "continue";
      case "agent.thread_message_received":
        this.onMessageReceived(event.from_session_thread_id, event.from_agent_name, event.content);
        return "continue";
      case "agent.thread_context_compacted":
        this.log("Contexte du coordinateur compacté.", "coordinator");
        return "continue";
      case "session.thread_created": {
        if (event.workflow_run_id) {
          this.runThreads.add(event.session_thread_id);
          return "continue";
        }
        const known = agentFromName(event.agent_name);
        const mainJuriste = this.mainThreads.get("aiact");
        const isVoter =
          known === "aiact" && this.vote !== null && mainJuriste !== undefined && mainJuriste !== event.session_thread_id;
        const agent = this.resolveThreadAgent(event.session_thread_id, event.agent_name);
        if (isVoter) {
          if (!this.voterThreads.has(event.session_thread_id)) this.voterThreads.set(event.session_thread_id, null);
          return "continue";
        }
        if (agent === "senior") this.seniorJoined = true;
        if (agent && agent !== "coordinator") this.requestThreadStream(event.session_thread_id, agent, actions);
        return "continue";
      }
      case "session.thread_status_running": {
        if (this.runThreads.has(event.session_thread_id) || this.isVoterThread(event.session_thread_id)) return "continue";
        const agent = this.resolveThreadAgent(event.session_thread_id, event.agent_name);
        if (!agent || agent === "coordinator") return "continue";
        const deep = this.deepAwaiting.get(agent);
        if (deep !== undefined) this.setStatus(agent, "working", `Approfondissement ${deep}`);
        else if (this.awaitingRevision.has(agent)) this.setStatus(agent, "revising");
        else if (!this.reports.has(agent) || agent === "auditor") this.setStatus(agent, "working");
        return "continue";
      }
      case "session.thread_status_idle": {
        if (this.runThreads.has(event.session_thread_id) || this.isVoterThread(event.session_thread_id)) return "continue";
        const agent = this.resolveThreadAgent(event.session_thread_id, event.agent_name);
        if (!agent || agent === "coordinator") return "continue";
        if (event.stop_reason.type === "retries_exhausted" || event.stop_reason.type === "refusal") {
          this.setStatus(agent, "error", event.stop_reason.type === "refusal" ? "Refus du modèle" : "Erreurs répétées");
          this.log(`${AGENTS[agent].name} s'est arrêté·e (${event.stop_reason.type}).`, agent, "warn");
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
        this.addModelUsage(event.id, event.model_usage);
        // Only a failed request is known to leave an orphan preview; a successful one is reconciled by
        // its agent.message, and the span carries no thread id to rule out other threads' requests.
        if (event.is_error && this.primaryLive.discardPreviews()) this.coordinatorOut.resync();
        return "continue";
      case "session.usage":
        this.applyUsageSnapshot(event.usage);
        this.metrics(true);
        return "continue";
      case "session.error":
        this.log(`Incident de session : ${truncate(event.error.message, 300)}`, undefined, "warn");
        return "continue";
      case "workflow_run.created":
        this.openRuns.set(event.workflow_run_id, {
          name: event.name,
          phases: new Map(event.phases.map((p) => [p.id, p.name])),
        });
        this.log(`Workflow lancé : « ${event.name} » (${event.phases.length} phase(s)).`, "coordinator");
        return "continue";
      case "workflow_run.phase_started": {
        const run = this.openRuns.get(event.workflow_run_id);
        const phase = run?.phases.get(event.workflow_run_phase_id) ?? event.workflow_run_phase_id;
        this.log(`Workflow « ${run?.name ?? event.workflow_run_id} » : phase « ${phase} ».`, "coordinator");
        return "continue";
      }
      case "workflow_run.status_ended": {
        const run = this.openRuns.get(event.workflow_run_id);
        this.openRuns.delete(event.workflow_run_id);
        const result = event.result.type === "error" ? `erreur (${event.result.error.type})` : event.result.type;
        this.log(
          `Workflow « ${run?.name ?? event.workflow_run_id} » terminé : ${result}.`,
          "coordinator",
          event.result.type === "completed" ? "info" : "warn",
        );
        return "continue";
      }
      case "workflow_run.error":
        this.log(`Erreur de workflow : ${event.error.message}`, "coordinator", "warn");
        return "continue";
      case "workflow_run.status_running":
      case "workflow_run.status_idle":
      case "workflow_run.phase_ended":
        return "continue";
      case "session.status_terminated":
        return "done";
      case "session.status_idle":
        return this.onIdle(event.stop_reason);
      default:
        return "continue";
    }
    // Coordinator text changed (agent.message / event_delta).
    if (!this.writingDossier && !this.dossier && /<dossier>/.test(this.primaryLive.text)) {
      this.writingDossier = true;
      this.setStatus("coordinator", "working", "Rédige le dossier de décision");
      this.log("Le coordinateur rédige le dossier de décision.", "coordinator");
    }
    return "continue";
  }

  private onIdle(stop: IdleStopReason): PrimaryOutcome {
    switch (stop.type) {
      case "requires_action":
        return "continue"; // tool asks are answered as their events arrive
      case "budget_reached":
        if (this.dossier) {
          this.log(
            `Plafond de coût atteint (${this.config.budgetUsd} $) après le dossier : approfondissements arrêtés.`,
            "coordinator",
            "warn",
          );
          return "done";
        }
        throw new RunFailure(
          `Plafond de coût de la session atteint (${this.config.budgetUsd} $) : l'analyse s'est arrêtée avant le dossier.`,
          true,
        );
      case "retries_exhausted":
        if (this.dossier) {
          this.log("Erreurs répétées après le dossier : fin de l'instruction.", "coordinator", "warn");
          return "done";
        }
        throw new RunFailure("La session Managed Agents a abandonné après des erreurs répétées.", true);
      case "refusal":
        if (this.dossier) return "done";
        throw new RunFailure("Le modèle a refusé de poursuivre l'analyse.", false);
      case "end_turn":
        return this.openRuns.size > 0 ? "continue" : "end_turn";
      default:
        return "continue";
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Memory stores (S3): organisation store created lazily, cabinet store created by the setup script
// ---------------------------------------------------------------------------------------------

interface StoreConfig {
  cabinet?: string;
  /** organisation slug (or exact name) -> store id */
  organisations?: Record<string, string>;
}

/** Module-level cache: store name -> id (in-flight lookups are shared by concurrent runs). */
const storeIds = new Map<string, Promise<string>>();

function storeConfigFromEnv(): StoreConfig {
  const raw = process.env.MANAGED_MEMORY_STORES?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const x = parsed as Record<string, unknown>;
    const organisations: Record<string, string> = {};
    if (x.organisations && typeof x.organisations === "object") {
      for (const [k, v] of Object.entries(x.organisations as Record<string, unknown>)) {
        if (typeof v === "string" && v.startsWith("memstore_")) organisations[k] = v;
      }
    }
    const cabinet = typeof x.cabinet === "string" && x.cabinet.startsWith("memstore_") ? x.cabinet : undefined;
    return { cabinet, organisations };
  } catch {
    return {};
  }
}

function memoryStoresEnabled(): boolean {
  return (process.env.MANAGED_MEMORY ?? "").trim().toLowerCase() !== "off";
}

async function findOrCreateStore(
  client: Anthropic,
  name: string,
  description: string,
  configured: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  if (configured) return configured;
  const cached = storeIds.get(name);
  if (cached) return cached;
  const lookup = (async () => {
    let scanned = 0;
    for await (const store of client.beta.memoryStores.list({}, { signal })) {
      if (!store.archived_at && store.name === name) return store.id;
      if (++scanned >= 500) break;
    }
    const created = await client.beta.memoryStores.create({ name, description, metadata: { app: STORE_METADATA_APP } }, { signal });
    return created.id;
  })();
  storeIds.set(name, lookup);
  // A failed lookup must not poison the cache (and must not surface as an unhandled rejection here).
  lookup.catch(() => storeIds.delete(name));
  return lookup;
}

/** Existing memory at `path` (full view), or null. */
async function findMemory(
  client: Anthropic,
  storeId: string,
  path: string,
  signal: AbortSignal,
): Promise<{ id: string; content: string; sha: string } | null> {
  const dir = path.slice(0, path.lastIndexOf("/") + 1) || "/";
  for await (const item of client.beta.memoryStores.memories.list(storeId, { path_prefix: dir, view: "full" }, { signal })) {
    if (item.type === "memory" && item.path === path) {
      return { id: item.id, content: item.content ?? "", sha: item.content_sha256 };
    }
  }
  return null;
}

function isConflict(error: unknown): boolean {
  return error instanceof Anthropic.APIError && error.status === 409;
}

const SEED_ATTEMPTS = 4;

/**
 * Seeds the facts file of one scope without clobbering concurrent runs: the stores are shared by
 * every run, so the browser's items are MERGED into what the store holds (browser wins per key) and
 * written with a content_sha256 precondition; on a 409 (concurrent create or update) we re-read and
 * retry. Returns the items the file holds once seeded (the baseline for what this run learns).
 */
export async function seedMemoryFile(
  client: Anthropic,
  storeId: string,
  path: string,
  scope: MemoryScope,
  browser: readonly MemoryItem[],
  organisation: string,
  signal: AbortSignal,
): Promise<MemoryItem[]> {
  const mine = browser.filter((m) => (m.scope ?? "organisation") === scope);
  for (let attempt = 1; ; attempt++) {
    const existing = await findMemory(client, storeId, path, signal);
    const merged = new Map<string, MemoryItem>();
    if (existing) {
      for (const item of memoryItemsFromFile(existing.content, scope, "", browser)) merged.set(item.key, item);
    }
    for (const item of mine) merged.set(item.key, { ...item, scope });
    const items = [...merged.values()].slice(-MAX_STORE_ITEMS);
    const content = renderMemoryFile(items, scope, organisation);
    try {
      if (!existing) {
        await client.beta.memoryStores.memories.create(storeId, { path, content }, { signal });
      } else if (existing.content !== content) {
        await client.beta.memoryStores.memories.update(
          existing.id,
          { memory_store_id: storeId, content, precondition: { type: "content_sha256", content_sha256: existing.sha } },
          { signal },
        );
      }
      return items;
    } catch (error) {
      if (!isConflict(error) || attempt >= SEED_ATTEMPTS || signal.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
}

async function readMemoryFile(client: Anthropic, storeId: string, path: string, signal: AbortSignal): Promise<string | null> {
  return (await findMemory(client, storeId, path, signal))?.content ?? null;
}

/** Organisation stores are created only for known organisations (demo cases or MANAGED_MEMORY_STORES). */
function organisationStoreAllowed(organisation: string, config: StoreConfig): boolean {
  const slug = organisationSlug(organisation);
  if (config.organisations?.[slug] || config.organisations?.[organisation]) return true;
  return CASES.some((c) => organisationSlug(c.organisation) === slug);
}

/**
 * Resolves both stores and seeds them from the browser's memory, merged into what the shared store
 * already holds (see seedMemoryFile). Never throws: on any failure the run goes on without that store,
 * and the <memory> block still carries what is learned.
 */
async function prepareMemoryMounts(
  client: Anthropic,
  kase: ResolvedCase,
  memory: readonly MemoryItem[],
  signal: AbortSignal,
  warn: (message: string) => void,
): Promise<MemoryMount[]> {
  if (!memoryStoresEnabled()) return [];
  const config = storeConfigFromEnv();
  const opSignal = AbortSignal.any([signal, AbortSignal.timeout(MEMORY_OP_TIMEOUT_MS)]);
  const slug = organisationSlug(kase.organisation);
  const wanted: { scope: MemoryScope; name: string; description: string; configured?: string; path: string }[] = [];
  if (organisationStoreAllowed(kase.organisation, config)) {
    wanted.push({
      scope: "organisation",
      name: organisationStoreName(kase.organisation),
      description: `AI Clearance — faits durables sur l'organisation « ${truncate(kase.organisation, 120)} » (contrats, hébergement, registres, gouvernance), réutilisés sur ses prochains projets. Données fictives.`,
      configured: config.organisations?.[slug] ?? config.organisations?.[kase.organisation],
      path: organisationMemoryPath(kase.organisation),
    });
  } else {
    warn(
      `Pas de magasin de mémoire pour « ${truncate(kase.organisation, 60)} » (organisation non déclarée dans MANAGED_MEMORY_STORES) : les faits appris passent par le bloc <memory>.`,
    );
  }
  wanted.push({
    scope: "cabinet",
    name: CABINET_STORE_NAME,
    description: CABINET_STORE_DESCRIPTION,
    configured: config.cabinet,
    path: CABINET_MEMORY_PATH,
  });
  const settled = await Promise.allSettled(
    wanted.map(async (w): Promise<MemoryMount> => {
      const storeId = await findOrCreateStore(client, w.name, w.description, w.configured, opSignal);
      const seeded = await seedMemoryFile(client, storeId, w.path, w.scope, memory, kase.organisation, opSignal);
      return { scope: w.scope, storeId, storeName: w.name, path: w.path, seeded };
    }),
  );
  const mounts: MemoryMount[] = [];
  settled.forEach((result, i) => {
    if (result.status === "fulfilled") mounts.push(result.value);
    else if (!signal.aborted) warn(`Magasin de mémoire « ${wanted[i].name} » indisponible (${describeError(result.reason)}).`);
  });
  return mounts;
}

/** Items of the stores that changed during this run (compared with what each store held once seeded). */
async function readBackMemory(
  client: Anthropic,
  mounts: readonly MemoryMount[],
  kase: ResolvedCase,
  previous: readonly MemoryItem[],
  warn: (message: string) => void,
): Promise<MemoryItem[] | null> {
  if (mounts.length === 0) return null;
  const signal = AbortSignal.timeout(MEMORY_OP_TIMEOUT_MS);
  const results = await Promise.allSettled(
    mounts.map(async (m) => {
      const content = await readMemoryFile(client, m.storeId, m.path, signal);
      if (content === null) return [];
      const items = memoryItemsFromFile(content, m.scope, kase.title, previous);
      // Facts that were already in the shared store when this run started (other runs, other
      // browsers) are not something this run learned.
      const baseline = changedMemoryItems(items, m.seeded ?? []);
      return baseline;
    }),
  );
  const items: MemoryItem[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(...r.value);
    else warn(`Relecture du magasin « ${mounts[i].storeName} » impossible (${describeError(r.reason)}).`);
  });
  return items;
}

// ---------------------------------------------------------------------------------------------
// Run (I/O shell)
// ---------------------------------------------------------------------------------------------

interface ThreadStreamHandle {
  controller: AbortController;
  done: Promise<void>;
}

export async function runManaged(ctx: EngineContext): Promise<void> {
  const { emit, request, runId } = ctx;
  const coordinatorId = process.env.MANAGED_COORDINATOR_ID?.trim();
  const environmentId = process.env.MANAGED_ENVIRONMENT_ID?.trim();
  if (!coordinatorId || !environmentId) {
    throw new Error(
      "Moteur Managed Agents non configuré : lance `npm run setup:managed` puis renseigne MANAGED_COORDINATOR_ID et MANAGED_ENVIRONMENT_ID.",
    );
  }

  const kase = resolveCase(request);
  const memory: MemoryItem[] = (request.memory ?? [])
    .filter((m) => m && typeof m.fact === "string" && typeof m.key === "string" && isAgentId(m.agent))
    .slice(0, 80);
  const options = effectiveOptions(request.options);
  const budgetUsd = maxCostUsd();

  const client = new Anthropic({ maxRetries: 3 });
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), RUN_TIMEOUT_MS);
  const signal = AbortSignal.any([ctx.signal, timeout.signal]);
  const mapper = new ManagedRunMapper(emit, { runId, kase, memory, options, budgetUsd });
  const warn = (message: string) => mapper.log(message, undefined, "warn");

  const threadStreams = new Map<string, ThreadStreamHandle>();
  let sessionId = "";
  let nudged = false;
  let mounts: MemoryMount[] = [];

  const sendEvents = async (events: Anthropic.Beta.Sessions.EventSendParams["events"]) => {
    await client.beta.sessions.events.send(sessionId, { events }, { signal });
  };

  const execute = async (actions: readonly MapperAction[]): Promise<void> => {
    for (const action of actions) {
      if (action.type === "open_thread") {
        openThreadStream(action.threadId);
        continue;
      }
      if (!sessionId) return;
      try {
        if (action.type === "confirm") {
          await sendEvents([
            action.allow
              ? { type: "user.tool_confirmation", tool_use_id: action.eventId, result: "allow" }
              : {
                  type: "user.tool_confirmation",
                  tool_use_id: action.eventId,
                  result: "deny",
                  deny_message: action.denyMessage ?? "Outil non autorisé.",
                },
          ]);
          if (!action.allow) warn(`Appel d'outil « ${action.name} » refusé par la politique AI Clearance.`);
        } else {
          await sendEvents([
            {
              type: "user.custom_tool_result",
              custom_tool_use_id: action.eventId,
              is_error: true,
              content: [{ type: "text", text: `Outil inconnu : ${action.name}.` }],
            },
          ]);
        }
      } catch (error) {
        if (signal.aborted) throw error;
        // A late answer can be refused (the call was voided): the run goes on.
        warn(`Réponse à l'outil « ${action.name} » refusée par le serveur (${describeError(error)}).`);
      }
    }
  };

  // ---- per-thread live streams -------------------------------------------------------------
  const openThreadStream = (threadId: string) => {
    if (threadStreams.has(threadId) || !sessionId || signal.aborted) return;
    const controller = new AbortController();
    const threadSignal = AbortSignal.any([signal, controller.signal]);
    const done = (async () => {
      try {
        const stream = await client.beta.sessions.threads.events.stream(
          threadId,
          { session_id: sessionId, event_deltas: ["agent.message"] },
          { signal: threadSignal },
        );
        try {
          for await (const event of stream) {
            const { ended, actions } = mapper.thread(threadId, event);
            if (actions.length) await execute(actions);
            if (ended) return;
          }
        } finally {
          stream.controller.abort();
        }
      } catch (error) {
        if (threadSignal.aborted) return;
        warn(`Aperçu en direct indisponible pour un fil (${describeError(error)}).`);
      }
    })();
    threadStreams.set(threadId, { controller, done });
  };

  const closeThreadStreams = async () => {
    for (const handle of threadStreams.values()) handle.controller.abort();
    await Promise.allSettled([...threadStreams.values()].map((h) => h.done));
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

  const handle = async (event: ManagedPrimaryEvent): Promise<"continue" | "done"> => {
    const { outcome, actions } = mapper.primary(event);
    if (actions.length) await execute(actions);
    if (outcome !== "end_turn") return outcome;
    if (await childThreadsBusy()) return "continue";
    if (mapper.hasDossier) return "done";
    if (!nudged && sessionId) {
      nudged = true;
      warn("Le coordinateur s'est arrêté sans dossier exploitable : relance.");
      const text = mapper.hasDossierBlock && mapper.dossierIssue ? NUDGE_INVALID : NUDGE_MESSAGE;
      await sendEvents([{ type: "user.message", content: [{ type: "text", text }] }]);
      return "continue";
    }
    return "done";
  };

  /** Reads final figures and memory back, then lets the mapper emit the closing events. */
  const close = async (partial?: string) => {
    await refreshUsage(client, sessionId, mapper);
    const storeItems = await readBackMemory(client, mounts, kase, memory, warn);
    mapper.finish(storeItems, partial ? { partial } : {});
  };

  mapper.start();

  try {
    mounts = await prepareMemoryMounts(client, kase, memory, signal, warn);
    const resources: NonNullable<Anthropic.Beta.Sessions.SessionCreateParams["resources"]> = mounts.map((m) => ({
      type: "memory_store" as const,
      memory_store_id: m.storeId,
      access: "read_write" as const,
      instructions:
        m.scope === "cabinet"
          ? `Mémoire du cabinet (leçons anonymisées, tous clients). Fichier ${m.path.slice(1)} : une puce par leçon « - [clé] leçon (agent) ». Lis-le au début ; à la fin, ajoute ou mets à jour les leçons transverses (aucune information identifiante).`
          : `Mémoire de l'organisation « ${truncate(kase.organisation, 120)} ». Fichier ${m.path.slice(1)} : une puce par fait « - [clé] fait (agent) ». Lis-le au début ; à la fin, ajoute ou mets à jour les faits durables (jamais un verdict ni une donnée personnelle).`,
    }));
    const vaultId = process.env.MANAGED_VAULT_ID?.trim();
    const createParams: Anthropic.Beta.Sessions.SessionCreateParams = {
      agent: coordinatorId,
      environment_id: environmentId,
      title: truncate(`AI Clearance — ${kase.title}`, 200),
      budget: { type: "limit", max_list_cost: { amount: budgetCents(budgetUsd), currency: "USD" } },
      metadata: { app: "ai-clearance", run_id: runId, case_id: kase.id },
      ...(resources.length ? { resources } : {}),
      ...(vaultId ? { vault_ids: [vaultId] } : {}),
    };
    let session: Anthropic.Beta.Sessions.BetaManagedAgentsSession;
    try {
      session = await client.beta.sessions.create(createParams, { signal });
    } catch (error) {
      if (!(error instanceof Anthropic.BadRequestError) || !resources.length) throw error;
      // A stale store id (archived, other workspace) must not cost the run: retry without memory stores.
      warn(`Magasins de mémoire refusés par la session (${describeError(error)}) : run sans mémoire montée.`);
      storeIds.clear();
      mounts = [];
      const { resources: _dropped, ...withoutResources } = createParams;
      void _dropped;
      session = await client.beta.sessions.create(withoutResources, { signal });
    }
    sessionId = session.id;
    const registry = (session.agent?.mcp_servers ?? []).some((s) => s.name === MCP_SERVER_NAME);
    mapper.log(`Session Managed Agents ${session.id} ouverte (trace complète dans la Console Claude).`, "coordinator");
    if (mounts.length > 0) mapper.log(`Mémoire montée : ${mounts.map((m) => m.storeName).join(", ")}.`, "coordinator");

    let finished = false;
    let reconnects = 0;
    let kickedOff = false;
    const kickoff = {
      type: "user.message" as const,
      content: [{ type: "text" as const, text: kickoffMessage({ kase, memory, options, registry, mounts, budgetUsd }) }],
    };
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
          // Reconnect: replay the history we may have missed (the mapper dedupes by event id).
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
      if (reconnects > MAX_STREAM_RECONNECTS) {
        throw new RunFailure("Flux d'événements Managed Agents interrompu à plusieurs reprises.", true);
      }
      warn("Flux d'événements interrompu : reconnexion.");
    }

    // A dossier delivered before a budget stop leaves the deep dives where they are: stop the agents.
    await interruptSession(client, sessionId);
    await closeThreadStreams();
    await close();
  } catch (error) {
    // Every failure stops the agents server-side: otherwise they keep working, unobserved, until the
    // session budget runs out. (Already-idle sessions — budget, refusal — just ignore the interrupt.)
    await interruptSession(client, sessionId);
    await closeThreadStreams();
    if (ctx.signal.aborted) return; // the browser left: nobody is listening
    if (timeout.signal.aborted) {
      // Out of time: a dossier already delivered is still a result (the deep dives stop where they are).
      if (mapper.hasDossier) {
        try {
          await close("Délai maximal atteint : approfondissements interrompus après le dossier.");
          return;
        } catch {
          // fall through to the error below
        }
      }
      mapper.metrics(true);
      emit({ type: "run.error", message: "Délai maximal dépassé : l'analyse Managed Agents a été interrompue.", recoverable: true });
      return;
    }
    if (error instanceof RunFailure) {
      if (sessionId) warn(`Session ${sessionId} conservée pour analyse dans la Console.`);
      mapper.metrics(true);
      emit({ type: "run.error", message: error.message, recoverable: error.recoverable });
      return;
    }
    throw new Error(`Moteur Managed Agents : ${describeError(error)}`);
  } finally {
    clearTimeout(timer);
    mapper.dispose();
  }
}

async function refreshUsage(client: Anthropic, sessionId: string, mapper: ManagedRunMapper): Promise<void> {
  if (!sessionId) return;
  try {
    const final = await client.beta.sessions.retrieve(sessionId, {}, { signal: AbortSignal.timeout(5_000) });
    mapper.applyUsageSnapshot(final.usage);
  } catch {
    // Display-only figures: keep the streamed totals.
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
