/**
 * The wire contract between every engine (replay, direct, managed) and the War Room UI.
 *
 * The server streams these events as Server-Sent Events (`data: <json>\n\n`) from POST /api/run.
 * Every engine MUST emit only these shapes, so the UI never knows which engine is running.
 * Keep this file dependency-free: it is imported by both server and client code.
 */

import type { Dossier, Verdict, RiskClass } from "./dossier";
import type { AgentId } from "./agents";

export type EngineId = "replay" | "direct" | "managed";

export type AgentStatus =
  | "idle" // not started yet
  | "briefed" // received a task, not yet producing
  | "working" // producing output (streaming)
  | "waiting" // done with its part, waiting for others
  | "challenged" // the auditor contested its work
  | "revising" // reworking after a challenge
  | "done"
  | "error";

export type Severity = "bloquant" | "majeur" | "mineur";

export interface MemoryItem {
  /** Stable key so the same fact is not stored twice, e.g. "hosting.eu-validated". */
  key: string;
  /** One sentence, French, reusable for the next project of the same organisation. */
  fact: string;
  /** Which agent the fact mostly helps. */
  agent: AgentId;
  /** Project the fact was learned from. */
  source: string;
}

export interface Challenge {
  id: string;
  /** Agent whose conclusion is contested. */
  target: AgentId;
  /** What the agent claimed. */
  claim: string;
  /** Why it is wrong or incomplete, with the legal/technical reference. */
  issue: string;
  severity: Severity;
}

export type RunEvent =
  | {
      type: "run.started";
      runId: string;
      engine: EngineId;
      caseId: string;
      caseTitle: string;
      organisation: string;
      /** Agents taking part, in display order. */
      roster: AgentId[];
      startedAt: number;
    }
  /** The coordinator's reading of the case, shown as the opening narration. */
  | { type: "coordinator.plan"; summary: string; briefs: { agent: AgentId; brief: string }[] }
  | { type: "agent.status"; agent: AgentId; status: AgentStatus; note?: string }
  /** Incremental text from an agent (streamed). The UI appends it to the agent's live output. */
  | { type: "agent.delta"; agent: AgentId; text: string }
  /** Authoritative full text of an agent's contribution, replaces the accumulated deltas. */
  | { type: "agent.output"; agent: AgentId; text: string; headline: string }
  /** A visible message between two agents (delegation, report, challenge, answer). */
  | {
      type: "handoff";
      from: AgentId;
      to: AgentId;
      kind: "brief" | "report" | "challenge" | "revision";
      label: string;
    }
  /** Tool or skill use worth showing on stage ("Consulte la skill AI Act", "Lit l'Annexe III"). */
  | { type: "agent.tool"; agent: AgentId; label: string }
  | { type: "memory.recalled"; items: MemoryItem[] }
  | { type: "critic.challenge"; challenge: Challenge }
  | { type: "critic.verdict"; verdict: "VALIDE" | "A_REVOIR"; summary: string }
  /** Live verdict gauge: can change during the run (the dramatic flip). */
  | {
      type: "verdict.update";
      verdict: Verdict;
      riskClass: RiskClass;
      confidence: number; // 0..1
      reason: string;
    }
  | { type: "dossier.ready"; dossier: Dossier }
  | { type: "memory.learned"; items: MemoryItem[] }
  | {
      type: "metrics";
      elapsedMs: number;
      inputTokens: number;
      outputTokens: number;
      /** Rough USD list cost, display only. */
      costUsd: number;
    }
  /** Free-form narration line for the timeline. */
  | { type: "log"; level: "info" | "warn"; message: string; agent?: AgentId }
  | { type: "run.completed"; elapsedMs: number }
  | { type: "run.error"; message: string; recoverable: boolean };

export type RunEventType = RunEvent["type"];

/** Body of POST /api/run */
export interface RunRequest {
  caseId: string;
  /** Required when caseId === "custom": the project sheet pasted by the user (markdown). */
  customSheet?: string;
  /** Required when caseId === "custom". */
  customOrganisation?: string;
  engine?: EngineId | "auto";
  /** What the swarm learned on previous projects of this organisation (from the browser). */
  memory?: MemoryItem[];
  /** Replay speed multiplier (replay engine only). 1 = stage speed. */
  speed?: number;
  /** Matches CLEARANCE_ACCESS_CODE when the deployment protects live engines. */
  accessCode?: string;
}

/** Engines implement this: push events in order, resolve when the run is over. */
export type Emit = (event: RunEvent) => void;

export interface EngineContext {
  request: RunRequest;
  emit: Emit;
  signal: AbortSignal;
  runId: string;
}

export function encodeSse(event: RunEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}
