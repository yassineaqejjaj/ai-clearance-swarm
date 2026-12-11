/**
 * Structured-output schemas (output_config.format) and their runtime guards for the direct engine.
 * Every object is closed (additionalProperties: false) and every property required.
 */

import { SPECIALISTS, type AgentId } from "../../agents.ts";
import type { Severity, VotePosition } from "../../protocol.ts";
import type { JsonSchema } from "./caller.ts";

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
const specialistEnum = [...SPECIALISTS];
const SEVERITIES: Severity[] = ["bloquant", "majeur", "mineur"];
export const VOTE_POSITIONS: VotePosition[] = ["OUI", "NON", "NUANCE"];

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// --- plan -------------------------------------------------------------------------------------------

export interface Plan {
  summary: string;
  briefs: { agent: AgentId; brief: string }[];
}

export const PLAN_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "briefs"],
  properties: {
    summary: str,
    briefs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["agent", "brief"],
        properties: { agent: { type: "string", enum: specialistEnum }, brief: str },
      },
    },
  },
};

export function isPlan(v: unknown): v is Plan {
  return (
    isObject(v) &&
    typeof v.summary === "string" &&
    Array.isArray(v.briefs) &&
    v.briefs.every((b) => isObject(b) && SPECIALISTS.includes(b.agent as AgentId) && typeof b.brief === "string")
  );
}

// --- audit ------------------------------------------------------------------------------------------

export interface Audit {
  verdict: "VALIDE" | "A_REVOIR";
  summary: string;
  challenges: { target: AgentId; claim: string; issue: string; severity: Severity }[];
}

export const AUDIT_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "summary", "challenges"],
  properties: {
    verdict: { type: "string", enum: ["VALIDE", "A_REVOIR"] },
    summary: str,
    challenges: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["target", "claim", "issue", "severity"],
        properties: {
          target: { type: "string", enum: specialistEnum },
          claim: str,
          issue: str,
          severity: { type: "string", enum: SEVERITIES },
        },
      },
    },
  },
};

export function isAudit(v: unknown): v is Audit {
  return (
    isObject(v) &&
    (v.verdict === "VALIDE" || v.verdict === "A_REVOIR") &&
    typeof v.summary === "string" &&
    Array.isArray(v.challenges) &&
    v.challenges.every(
      (c) =>
        isObject(c) &&
        SPECIALISTS.includes(c.target as AgentId) &&
        typeof c.claim === "string" &&
        typeof c.issue === "string" &&
        SEVERITIES.includes(c.severity as Severity),
    )
  );
}

// --- S9 contentious call + vote ----------------------------------------------------------------------

export interface ContentiousCall {
  contentious: boolean;
  /** The yes/no judgment call, empty when not contentious. */
  question: string;
  /** Why reasonable experts could disagree (one or two sentences). */
  stakes: string;
}

export const CONTENTIOUS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["contentious", "question", "stakes"],
  properties: { contentious: bool, question: str, stakes: str },
};

export function isContentiousCall(v: unknown): v is ContentiousCall {
  return isObject(v) && typeof v.contentious === "boolean" && typeof v.question === "string" && typeof v.stakes === "string";
}

export interface Ballot {
  position: VotePosition;
  rationale: string;
}

export const BALLOT_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["position", "rationale"],
  properties: { position: { type: "string", enum: VOTE_POSITIONS }, rationale: str },
};

export function isBallot(v: unknown): v is Ballot {
  return isObject(v) && VOTE_POSITIONS.includes(v.position as VotePosition) && typeof v.rationale === "string";
}

export interface VoteSynthesis {
  decision: string;
  rationale: string;
  /** The condition to add to the dossier (one sentence). */
  condition: string;
}

export const VOTE_SYNTHESIS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["decision", "rationale", "condition"],
  properties: { decision: str, rationale: str, condition: str },
};

export function isVoteSynthesis(v: unknown): v is VoteSynthesis {
  return isObject(v) && typeof v.decision === "string" && typeof v.rationale === "string" && typeof v.condition === "string";
}

// --- S10 deep dive ---------------------------------------------------------------------------------

export interface DeepDiveDecision {
  stop: boolean;
  question: string;
  investigator: AgentId;
  rationale: string;
}

export const DEEPDIVE_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["stop", "question", "investigator", "rationale"],
  properties: {
    stop: bool,
    question: str,
    investigator: { type: "string", enum: specialistEnum },
    rationale: str,
  },
};

export function isDeepDiveDecision(v: unknown): v is DeepDiveDecision {
  return (
    isObject(v) &&
    typeof v.stop === "boolean" &&
    typeof v.question === "string" &&
    SPECIALISTS.includes(v.investigator as AgentId) &&
    typeof v.rationale === "string"
  );
}
