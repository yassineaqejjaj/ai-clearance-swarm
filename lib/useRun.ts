"use client";

/**
 * useRun: the War Room's single source of truth.
 *
 * start(request) POSTs to /api/run, reads the Server-Sent Events body with fetch (POST bodies are not
 * possible with EventSource), parses `data:` lines into RunEvents and folds them into one UI state with
 * a pure reducer. Events of one network chunk are dispatched together, so a burst of streamed deltas
 * costs one render, not fifty. stop() aborts the request (the server stops the engine on disconnect).
 */

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AGENTS, ROSTER, SPECIALISTS, type AgentId } from "./agents";
import type { DeepDive, Dossier, RiskClass, Verdict } from "./dossier";
import { rememberFacts } from "./memory";
import type {
  AgentStatus,
  Challenge,
  EngineId,
  MemoryItem,
  RunEvent,
  RunRequest,
  VotePosition,
  VoteStance,
} from "./protocol";

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

export type RunStatus = "idle" | "running" | "completed" | "stopped" | "error";
export type HandoffKind = Extract<RunEvent, { type: "handoff" }>["kind"];

export interface AgentState {
  id: AgentId;
  status: AgentStatus;
  note?: string;
  /** Live text: deltas appended, replaced by each authoritative agent.output. */
  text: string;
  /** Last agent.output headline (the section headline in the live dossier). */
  headline?: string;
  /** Number of agent.output received (> 1 means the agent revised its work). */
  outputs: number;
  /** Last tool / skill label, and the history for the drawer. */
  tool?: string;
  tools: { label: string; at: number }[];
  /** Was the agent challenged at least once during this run. */
  wasChallenged: boolean;
  /** Number of registry (MCP) calls made by the agent: a change re-triggers the pulse on its card. */
  mcpCalls: number;
  /** Skills that shaped the agent's output (skill.applied labels). */
  skills: string[];
}

export interface HandoffEntry {
  id: number;
  from: AgentId;
  to: AgentId;
  /** "escalation" is a UI-only kind, derived from the escalation event. */
  kind: HandoffKind | "escalation";
  label: string;
  /** Milliseconds since the run started (client clock × replay speed: the chrono's time). */
  at: number;
}

export interface ChallengeEntry extends Challenge {
  at: number;
  resolved: boolean;
  resolvedAt?: number;
}

export interface VerdictEntry {
  verdict: Verdict;
  riskClass: RiskClass;
  confidence: number;
  reason: string;
  at: number;
}

export interface TimelineEntry {
  id: number;
  at: number;
  kind: "log" | "handoff";
  level: "info" | "warn";
  message: string;
  agent?: AgentId;
  to?: AgentId;
  handoffKind?: HandoffEntry["kind"];
}

export interface RunMetrics {
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface RunError {
  message: string;
  /** "http": the server refused the run; "network": no connection; "stream": the run broke mid-way. */
  kind: "http" | "network" | "stream";
  recoverable: boolean;
  httpStatus?: number;
}

export interface EscalationEntry {
  from: AgentId;
  to: AgentId;
  reason: string;
  at: number;
}

export interface VoteBallot {
  voterId: string;
  stance: VoteStance;
  position: VotePosition;
  rationale: string;
  at: number;
}

export interface VoteState {
  voteId: string;
  question: string;
  voters: { voterId: string; stance: VoteStance; label: string }[];
  ballots: VoteBallot[];
  result?: { decision: string; rationale: string; tally: Record<VotePosition, number>; at: number };
  startedAt: number;
}

export interface McpCallEntry {
  id: number;
  agent: AgentId;
  server: string;
  tool: string;
  args: string;
  result: string;
  at: number;
}

export interface MemoryOpEntry {
  id: number;
  agent: AgentId;
  command: string;
  path: string;
  at: number;
}

export interface NotifyEntry {
  id: number;
  channel: string;
  text: string;
  delivered: boolean;
  at: number;
}

export interface SkillAppliedEntry {
  agent: AgentId;
  skill: string;
  label: string;
  at: number;
}

export interface DeepDiveEntry {
  iteration: number;
  question: string;
  investigator: AgentId;
  answer?: string;
  stop?: boolean;
  at: number;
}

/** S4 — the coordinator's fan-out: how many specialist briefs left, and over how long. */
export interface FanOut {
  count: number;
  firstAt: number;
  lastAt: number;
  /** Closed once the first report arrives: later briefs (deep dives) do not count. */
  closed: boolean;
}

/** Left-column panel the War Room should show for the latest key moment. */
export type FocusPanel = "sheet" | "memory" | "registry" | "channel";

export interface RunState {
  status: RunStatus;
  request?: RunRequest;
  runId?: string;
  engine?: EngineId;
  caseId?: string;
  caseTitle?: string;
  organisation?: string;
  /** Agents on stage: the run's roster, plus the agents that joined later (senior on escalation). */
  roster: AgentId[];
  /** Client clock (Date.now()) when the request was sent; the chrono runs from here. */
  startedAt?: number;
  /** Client clock when the run ended (completed, stopped or failed). */
  endedAt?: number;
  plan?: { summary: string; briefs: { agent: AgentId; brief: string }[] };
  agents: Record<AgentId, AgentState>;
  handoffs: HandoffEntry[];
  challenges: ChallengeEntry[];
  criticVerdict?: { verdict: "VALIDE" | "A_REVOIR"; summary: string };
  verdicts: VerdictEntry[];
  dossier?: Dossier;
  recalled: MemoryItem[];
  learned: MemoryItem[];
  metrics?: RunMetrics;
  timeline: TimelineEntry[];
  error?: RunError;
  escalations: EscalationEntry[];
  vote?: VoteState;
  mcpCalls: McpCallEntry[];
  memoryOps: MemoryOpEntry[];
  notifications: NotifyEntry[];
  skillsApplied: SkillAppliedEntry[];
  deepDives: DeepDiveEntry[];
  fanOut?: FanOut;
  /** Latest key moment for the left column (memory, registry, channel); seq changes on every new one. */
  focus?: { panel: FocusPanel; seq: number };
  /** Monotonic counter for handoff / timeline / list ids. */
  seq: number;
}

const MAX_HANDOFFS = 40;
const MAX_TIMELINE = 80;
const MAX_TOOLS = 12;
const MAX_LIST = 60;
const MAX_TEXT = 200_000;

const ALL_AGENTS = Object.keys(AGENTS) as AgentId[];

function freshAgents(): Record<AgentId, AgentState> {
  const agents = {} as Record<AgentId, AgentState>;
  for (const id of ALL_AGENTS) {
    agents[id] = { id, status: "idle", text: "", outputs: 0, tools: [], wasChallenged: false, mcpCalls: 0, skills: [] };
  }
  return agents;
}

export function initialRunState(): RunState {
  return {
    status: "idle",
    roster: ROSTER,
    agents: freshAgents(),
    handoffs: [],
    challenges: [],
    verdicts: [],
    recalled: [],
    learned: [],
    timeline: [],
    escalations: [],
    mcpCalls: [],
    memoryOps: [],
    notifications: [],
    skillsApplied: [],
    deepDives: [],
    seq: 0,
  };
}

// ---------------------------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------------------------

type Action =
  | { type: "start"; request: RunRequest; at: number }
  | { type: "events"; events: RunEvent[]; at: number }
  | { type: "fail"; error: RunError; at: number }
  | { type: "stopped"; at: number }
  | { type: "reset" };

function patchAgent(state: RunState, id: AgentId, patch: Partial<AgentState>): RunState {
  const current = state.agents[id];
  if (!current) return state;
  return { ...state, agents: { ...state.agents, [id]: { ...current, ...patch } } };
}

function pushTimeline(state: RunState, entry: Omit<TimelineEntry, "id">): RunState {
  const seq = state.seq + 1;
  const timeline = [...state.timeline, { ...entry, id: seq }];
  return { ...state, seq, timeline: timeline.length > MAX_TIMELINE ? timeline.slice(-MAX_TIMELINE) : timeline };
}

function pushHandoff(state: RunState, entry: Omit<HandoffEntry, "id">): RunState {
  const seq = state.seq + 1;
  return { ...state, seq, handoffs: [...state.handoffs, { ...entry, id: seq }].slice(-MAX_HANDOFFS) };
}

function focus(state: RunState, panel: FocusPanel): RunState {
  return { ...state, focus: { panel, seq: (state.focus?.seq ?? 0) + 1 } };
}

function join(state: RunState, id: AgentId): RunState {
  return state.roster.includes(id) ? state : { ...state, roster: [...state.roster, id] };
}

function mergeByKey(current: MemoryItem[], incoming: MemoryItem[]): MemoryItem[] {
  const keys = new Set(incoming.map((m) => m.key));
  return [...current.filter((m) => !keys.has(m.key)), ...incoming];
}

function trackFanOut(state: RunState, event: Extract<RunEvent, { type: "handoff" }>, at: number): FanOut | undefined {
  const current = state.fanOut;
  if (current?.closed) return current;
  if (event.kind === "brief" && event.from === "coordinator" && SPECIALISTS.includes(event.to)) {
    return current
      ? { ...current, count: current.count + 1, lastAt: at }
      : { count: 1, firstAt: at, lastAt: at, closed: false };
  }
  if (current && event.kind !== "brief") return { ...current, closed: true };
  return current;
}

function applyEvent(state: RunState, event: RunEvent, now: number): RunState {
  // Nominal run time: an accelerated replay is timestamped like the recording (same clock as the chrono).
  const at = state.startedAt ? Math.max(0, now - state.startedAt) * replaySpeed(state) : 0;
  switch (event.type) {
    case "run.started": {
      const roster = event.roster.filter((id) => id in AGENTS);
      return {
        ...state,
        runId: event.runId,
        engine: event.engine,
        caseId: event.caseId,
        caseTitle: event.caseTitle,
        organisation: event.organisation,
        roster: roster.length ? roster : ROSTER,
      };
    }
    case "coordinator.plan":
      return { ...state, plan: { summary: event.summary, briefs: event.briefs } };
    case "agent.status": {
      const next = event.status !== "idle" && event.agent in AGENTS ? join(state, event.agent) : state;
      return patchAgent(next, event.agent, {
        status: event.status,
        note: event.note,
        ...(event.status === "challenged" ? { wasChallenged: true } : {}),
      });
    }
    case "agent.delta": {
      const agent = state.agents[event.agent];
      if (!agent) return state;
      const text = agent.text + event.text;
      return patchAgent(state, event.agent, { text: text.length > MAX_TEXT ? text.slice(-MAX_TEXT) : text });
    }
    case "agent.output": {
      const agent = state.agents[event.agent];
      if (!agent) return state;
      // A specialist report closes the fan-out window (later briefs are deep dives, not the fan-out).
      const fanOut = state.fanOut && !state.fanOut.closed ? { ...state.fanOut, closed: true } : state.fanOut;
      return patchAgent({ ...state, fanOut }, event.agent, {
        text: event.text,
        headline: event.headline || agent.headline,
        outputs: agent.outputs + 1,
      });
    }
    case "agent.tool": {
      const agent = state.agents[event.agent];
      if (!agent) return state;
      const tools = [...agent.tools, { label: event.label, at }].slice(-MAX_TOOLS);
      return patchAgent(state, event.agent, { tool: event.label, tools });
    }
    case "handoff": {
      const fanOut = trackFanOut(state, event, at);
      // A revision from a challenged agent resolves the challenges that targeted it.
      const challenges =
        event.kind === "revision"
          ? state.challenges.map((c) =>
              c.target === event.from && !c.resolved ? { ...c, resolved: true, resolvedAt: at } : c,
            )
          : state.challenges;
      let next = pushHandoff({ ...state, challenges, fanOut }, { from: event.from, to: event.to, kind: event.kind, label: event.label, at });
      if (event.from in AGENTS) next = join(next, event.from);
      if (event.to in AGENTS) next = join(next, event.to);
      return pushTimeline(next, {
        at,
        kind: "handoff",
        level: event.kind === "challenge" ? "warn" : "info",
        message: event.label,
        agent: event.from,
        to: event.to,
        handoffKind: event.kind,
      });
    }
    case "memory.recalled": {
      // The browser owns the memory: a recalled item keeps the scope it was sent with (cabinet lessons
      // stay cabinet lessons even if a server lost the field); unknown items default to "organisation".
      const sent = new Map((state.request?.memory ?? []).map((m) => [m.key, m.scope]));
      const items = event.items.map((m) => ({ ...m, scope: sent.get(m.key) ?? m.scope ?? "organisation" }));
      return focus({ ...state, recalled: mergeByKey(state.recalled, items) }, "memory");
    }
    case "memory.learned":
      return focus({ ...state, learned: mergeByKey(state.learned, event.items) }, "memory");
    case "memory.tool": {
      const seq = state.seq + 1;
      const entry: MemoryOpEntry = { id: seq, agent: event.agent, command: event.command, path: event.path, at };
      return focus({ ...state, seq, memoryOps: [...state.memoryOps, entry].slice(-MAX_LIST) }, "memory");
    }
    case "mcp.call": {
      const seq = state.seq + 1;
      const entry: McpCallEntry = {
        id: seq,
        agent: event.agent,
        server: event.server,
        tool: event.tool,
        args: event.args,
        result: event.result,
        at,
      };
      const agent = state.agents[event.agent];
      const next = { ...state, seq, mcpCalls: [...state.mcpCalls, entry].slice(-MAX_LIST) };
      return focus(agent ? patchAgent(next, event.agent, { mcpCalls: agent.mcpCalls + 1 }) : next, "registry");
    }
    case "notify": {
      const seq = state.seq + 1;
      const entry: NotifyEntry = { id: seq, channel: event.channel, text: event.text, delivered: event.delivered, at };
      return focus(join({ ...state, seq, notifications: [...state.notifications, entry].slice(-MAX_LIST) }, "messenger"), "channel");
    }
    case "skill.applied": {
      const agent = state.agents[event.agent];
      const entry: SkillAppliedEntry = { agent: event.agent, skill: event.skill, label: event.label, at };
      const next = { ...state, skillsApplied: [...state.skillsApplied, entry].slice(-12) };
      return agent && !agent.skills.includes(event.label)
        ? patchAgent(next, event.agent, { skills: [...agent.skills, event.label] })
        : next;
    }
    case "escalation": {
      const entry: EscalationEntry = { from: event.from, to: event.to, reason: event.reason, at };
      let next = join({ ...state, escalations: [...state.escalations, entry].slice(-6) }, event.to);
      next = pushHandoff(next, { from: event.from, to: event.to, kind: "escalation", label: event.reason, at });
      return pushTimeline(next, {
        at,
        kind: "handoff",
        level: "warn",
        message: event.reason,
        agent: event.from,
        to: event.to,
        handoffKind: "escalation",
      });
    }
    case "vote.started":
      return {
        ...state,
        vote: { voteId: event.voteId, question: event.question, voters: event.voters.slice(0, 6), ballots: [], startedAt: at },
      };
    case "vote.ballot": {
      const vote = state.vote;
      if (!vote || vote.voteId !== event.voteId) return state;
      const ballot: VoteBallot = {
        voterId: event.voterId,
        stance: event.stance,
        position: event.position,
        rationale: event.rationale,
        at,
      };
      return { ...state, vote: { ...vote, ballots: [...vote.ballots.filter((b) => b.voterId !== event.voterId), ballot] } };
    }
    case "vote.result": {
      const vote = state.vote;
      if (!vote || vote.voteId !== event.voteId) return state;
      return {
        ...state,
        vote: { ...vote, result: { decision: event.decision, rationale: event.rationale, tally: event.tally, at } },
      };
    }
    case "deepdive.question": {
      const entry: DeepDiveEntry = {
        iteration: event.iteration,
        question: event.question,
        investigator: event.investigator,
        at,
      };
      return {
        ...state,
        deepDives: [...state.deepDives.filter((d) => d.iteration !== event.iteration), entry]
          .sort((a, b) => a.iteration - b.iteration)
          .slice(-10),
      };
    }
    case "deepdive.answer":
      return {
        ...state,
        deepDives: state.deepDives.map((d) =>
          d.iteration === event.iteration ? { ...d, answer: event.answer, stop: event.stop } : d,
        ),
      };
    case "critic.challenge": {
      if (state.challenges.some((c) => c.id === event.challenge.id)) return state;
      return { ...state, challenges: [...state.challenges, { ...event.challenge, at, resolved: false }] };
    }
    case "critic.verdict":
      return { ...state, criticVerdict: { verdict: event.verdict, summary: event.summary } };
    case "verdict.update":
      return {
        ...state,
        verdicts: [
          ...state.verdicts,
          {
            verdict: event.verdict,
            riskClass: event.riskClass,
            confidence: Math.min(1, Math.max(0, event.confidence)),
            reason: event.reason,
            at,
          },
        ],
      };
    case "dossier.ready":
      return { ...state, dossier: { ...event.dossier, whatThisMeansForYou: event.dossier.whatThisMeansForYou ?? [] } };
    case "dossier.appendix":
      return state.dossier ? { ...state, dossier: { ...state.dossier, deepDives: event.deepDives } } : state;
    case "metrics":
      return {
        ...state,
        metrics: {
          elapsedMs: event.elapsedMs,
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
          costUsd: event.costUsd,
        },
      };
    case "log":
      return pushTimeline(state, { at, kind: "log", level: event.level, message: event.message, agent: event.agent });
    case "run.completed":
      return { ...state, status: "completed", endedAt: now };
    case "run.error":
      return {
        ...state,
        status: "error",
        endedAt: now,
        error: { message: event.message, kind: "stream", recoverable: event.recoverable },
      };
    default:
      return state;
  }
}

function reducer(state: RunState, action: Action): RunState {
  switch (action.type) {
    case "start":
      return { ...initialRunState(), status: "running", request: action.request, startedAt: action.at };
    case "events": {
      // Ignore stragglers after the run was stopped or failed locally.
      if (state.status !== "running") return state;
      let next = state;
      for (const event of action.events) next = applyEvent(next, event, action.at);
      return next;
    }
    case "fail":
      if (state.status !== "running") return state;
      return { ...state, status: "error", error: action.error, endedAt: action.at };
    case "stopped":
      if (state.status !== "running") return state;
      return { ...state, status: "stopped", endedAt: action.at };
    case "reset":
      return initialRunState();
  }
}

// ---------------------------------------------------------------------------------------------
// SSE parsing
// ---------------------------------------------------------------------------------------------

const EVENT_TYPES = new Set<RunEvent["type"]>([
  "run.started",
  "coordinator.plan",
  "agent.status",
  "agent.delta",
  "agent.output",
  "handoff",
  "agent.tool",
  "memory.recalled",
  "critic.challenge",
  "critic.verdict",
  "verdict.update",
  "dossier.ready",
  "memory.learned",
  "memory.tool",
  "mcp.call",
  "notify",
  "skill.applied",
  "escalation",
  "vote.started",
  "vote.ballot",
  "vote.result",
  "deepdive.question",
  "deepdive.answer",
  "dossier.appendix",
  "metrics",
  "log",
  "run.completed",
  "run.error",
]);

function isRunEvent(value: unknown): value is RunEvent {
  return (
    !!value &&
    typeof value === "object" &&
    EVENT_TYPES.has((value as { type?: unknown }).type as RunEvent["type"])
  );
}

/** Parses one SSE block (lines between blank lines). Returns null for comments and unknown payloads. */
function parseBlock(block: string): RunEvent | null {
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue; // comment / keep-alive
    if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (!data.length) return null;
  try {
    const parsed: unknown = JSON.parse(data.join("\n"));
    return isRunEvent(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error) return body.error;
  } catch {
    // Not JSON (proxy error page…): fall through to a generic message.
  }
  if (response.status === 401) return "Code d'accès requis pour les moteurs live.";
  if (response.status >= 500) return `Le serveur a rencontré une erreur (${response.status}).`;
  return `La requête a été refusée (${response.status}).`;
}

// ---------------------------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------------------------

export interface UseRun {
  state: RunState;
  start: (request: RunRequest) => void;
  stop: () => void;
  reset: () => void;
}

export function useRun(): UseRun {
  const [state, dispatch] = useReducer(reducer, undefined, initialRunState);
  const controllerRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controllerRef.current = null;
    controller.abort();
    dispatch({ type: "stopped", at: Date.now() });
  }, []);

  const start = useCallback((request: RunRequest) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    dispatch({ type: "start", request, at: Date.now() });

    const isCurrent = () => controllerRef.current === controller && !controller.signal.aborted;

    void (async () => {
      let response: Response;
      try {
        response = await fetch("/api/run", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          body: JSON.stringify(request),
          signal: controller.signal,
          cache: "no-store",
        });
      } catch {
        if (!isCurrent()) return;
        controllerRef.current = null;
        dispatch({
          type: "fail",
          at: Date.now(),
          error: {
            kind: "network",
            recoverable: true,
            message: "Impossible de joindre le serveur. Vérifiez la connexion réseau.",
          },
        });
        return;
      }

      if (!response.ok || !response.body) {
        const message = response.ok ? "Réponse vide du serveur." : await readErrorMessage(response);
        if (!isCurrent()) return;
        controllerRef.current = null;
        dispatch({
          type: "fail",
          at: Date.now(),
          error: { kind: "http", recoverable: true, message, httpStatus: response.status },
        });
        return;
      }

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let terminal = false;
      let organisation = request.customOrganisation ?? "";

      const flush = (events: RunEvent[]) => {
        if (!events.length) return;
        for (const event of events) {
          if (event.type === "run.started") organisation = event.organisation;
          // Persist what the team learned as soon as it arrives (survives a reload mid-finale).
          // Cabinet lessons are stored even without an organisation name.
          if (event.type === "memory.learned") rememberFacts(organisation, event.items);
          if (event.type === "run.completed" || event.type === "run.error") terminal = true;
        }
        dispatch({ type: "events", events, at: Date.now() });
      };

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value.replace(/\r\n?/g, "\n");
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";
          const events: RunEvent[] = [];
          for (const block of blocks) {
            const event = parseBlock(block);
            if (event) events.push(event);
          }
          if (!isCurrent()) return;
          flush(events);
        }
        const tail = parseBlock(buffer);
        if (tail && isCurrent()) flush([tail]);
      } catch {
        if (!isCurrent()) return; // stopped by the user: not an error
        controllerRef.current = null;
        dispatch({
          type: "fail",
          at: Date.now(),
          error: { kind: "stream", recoverable: true, message: "La connexion avec l'essaim a été interrompue." },
        });
        return;
      } finally {
        reader.releaseLock();
      }

      if (!isCurrent()) return;
      controllerRef.current = null;
      if (!terminal) {
        dispatch({
          type: "fail",
          at: Date.now(),
          error: {
            kind: "stream",
            recoverable: true,
            message: "Le flux s'est arrêté avant la fin de l'analyse (délai serveur dépassé ?).",
          },
        });
      }
    })();
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    dispatch({ type: "reset" });
  }, []);

  // Abort an in-flight run when the page unmounts.
  useEffect(() => () => controllerRef.current?.abort(), []);

  return { state, start, stop, reset };
}

// ---------------------------------------------------------------------------------------------
// Clock & selectors
// ---------------------------------------------------------------------------------------------

/** Client-side chrono: ticks every 250 ms while the run is live, frozen at endedAt afterwards. */
export function useElapsed(startedAt: number | undefined, endedAt: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt || endedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [startedAt, endedAt]);
  if (!startedAt) return 0;
  return Math.max(0, (endedAt ?? now) - startedAt);
}

export function currentVerdict(state: RunState): VerdictEntry | undefined {
  return state.verdicts.at(-1);
}

/** "mm:ss" for the chrono and the ticker. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** "2 min 07 s" for the finale. */
export function formatDuration(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m === 0) return `${s} s`;
  return `${m} min ${String(s).padStart(2, "0")} s`;
}

/**
 * Replay speed factor actually applied by the server (same clamp as the replay engine), or 1 for live
 * engines. An accelerated replay must show the recorded (nominal) duration, not the wall-clock one.
 */
export function replaySpeed(state: RunState): number {
  if (state.engine !== "replay") return 1;
  const n = state.request?.speed;
  const speed = typeof n === "number" && Number.isFinite(n) ? n : 1;
  return Math.min(20, Math.max(0.25, speed));
}

/** Previous qualification and current one when the risk class changed during the run (the flip). */
export function riskFlip(verdicts: VerdictEntry[]): { before: RiskClass; after: RiskClass } | null {
  const first = verdicts[0];
  const last = verdicts.at(-1);
  if (!first || !last || first.riskClass === last.riskClass) return null;
  return { before: first.riskClass, after: last.riskClass };
}

/** "0,9 s" (one decimal, French). */
export function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

/**
 * S4 badge text: "4 briefs envoyés en 0,9 s" (entry times are nominal: see applyEvent), or null
 * before the fan-out. Under 0,1 s (one message, one network chunk) the text says so.
 */
export function fanOutLabel(state: RunState): string | null {
  const fan = state.fanOut;
  if (!fan || fan.count < 2) return null;
  const ms = fan.lastAt - fan.firstAt;
  const span = ms < 100 ? "moins de 0,1 s" : formatSeconds(ms);
  return `${fan.count} briefs envoyés en ${span}`;
}
