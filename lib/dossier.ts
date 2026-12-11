/**
 * The deliverable: a go / no-go decision dossier.
 * The coordinator produces it as structured JSON (validated against DOSSIER_JSON_SCHEMA),
 * the UI renders it live and /api/docx turns it into a branded Word document.
 */

import type { AgentId } from "./agents";

export type Verdict = "GO" | "GO_SOUS_CONDITIONS" | "NO_GO";
export type RiskClass =
  | "INTERDIT"
  | "HAUT_RISQUE"
  | "RISQUE_LIMITE"
  | "RISQUE_MINIMAL"
  | "A_QUALIFIER";
export type AiActRole = "FOURNISSEUR" | "DEPLOYEUR" | "FOURNISSEUR_ET_DEPLOYEUR";
export type FindingStatus = "conforme" | "ecart" | "a_verifier";
export type GapSeverity = "bloquant" | "majeur" | "mineur";

export interface Finding {
  label: string;
  detail: string;
  /** Legal or normative reference, e.g. "AI Act art. 27", "RGPD art. 35", "DORA art. 28". */
  reference: string;
  status: FindingStatus;
}

export interface DossierSection {
  agent: AgentId;
  title: string;
  summary: string;
  findings: Finding[];
}

export interface Gap {
  id: string;
  title: string;
  detail: string;
  owner: AgentId;
  severity: GapSeverity;
  reference: string;
}

export interface RoadmapPhase {
  phase: string;
  horizon: string;
  actions: string[];
  effortDays: number;
}

export interface Dossier {
  caseId: string;
  projectName: string;
  organisation: string;
  verdict: Verdict;
  riskClass: RiskClass;
  role: AiActRole;
  /** Exactly three bullets for the executive summary. */
  executiveSummary: string[];
  verdictRationale: string;
  sections: DossierSection[];
  gaps: Gap[];
  /** Conditions to meet before go-live (empty for a clean GO). */
  conditions: string[];
  roadmap: RoadmapPhase[];
  costEstimate: { buildEur: number; runEurPerMonth: number; assumptions: string };
  /** What the auditor contested and how the swarm resolved it. */
  challengesResolved: { challenge: string; resolution: string }[];
  /** Who must sign off (humans stay accountable). */
  humanSignOff: string[];
  /** S1 — firm voice: "Ce que cela signifie pour vous" (empty when the voice skill is off). */
  whatThisMeansForYou: string[];
  /** S9 — outcome of the 3-way vote, attached by the engine (not produced by the model). */
  vote?: VoteRecord;
  /** S10 — deep-dive loop results, attached by the engine after dossier.ready. */
  deepDives?: DeepDive[];
  /** S1 — which voice wrote the dossier. */
  voice?: "devoteam" | "neutre";
}

export interface VoteRecord {
  question: string;
  decision: string;
  rationale: string;
  ballots: { stance: "prudent" | "equilibre" | "offensif"; position: "OUI" | "NON" | "NUANCE"; rationale: string }[];
}

export interface DeepDive {
  iteration: number;
  question: string;
  finding: string;
  /** Agent that investigated. */
  investigator: AgentId;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  GO: "GO",
  GO_SOUS_CONDITIONS: "GO sous conditions",
  NO_GO: "NO-GO",
};

export const RISK_LABEL: Record<RiskClass, string> = {
  INTERDIT: "Pratique interdite",
  HAUT_RISQUE: "Haut risque",
  RISQUE_LIMITE: "Risque limité",
  RISQUE_MINIMAL: "Risque minimal",
  A_QUALIFIER: "À qualifier",
};

export const ROLE_LABEL: Record<AiActRole, string> = {
  FOURNISSEUR: "Fournisseur",
  DEPLOYEUR: "Déployeur",
  FOURNISSEUR_ET_DEPLOYEUR: "Fournisseur et déployeur",
};

const agentEnum = ["coordinator", "aiact", "privacy", "security", "cloud", "auditor"];
const str = { type: "string" } as const;

/** JSON Schema for structured outputs (output_config.format). Every object is closed. */
export const DOSSIER_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "caseId",
    "projectName",
    "organisation",
    "verdict",
    "riskClass",
    "role",
    "executiveSummary",
    "verdictRationale",
    "sections",
    "gaps",
    "conditions",
    "roadmap",
    "costEstimate",
    "challengesResolved",
    "humanSignOff",
    "whatThisMeansForYou",
  ],
  properties: {
    caseId: str,
    projectName: str,
    organisation: str,
    verdict: { type: "string", enum: ["GO", "GO_SOUS_CONDITIONS", "NO_GO"] },
    riskClass: {
      type: "string",
      enum: ["INTERDIT", "HAUT_RISQUE", "RISQUE_LIMITE", "RISQUE_MINIMAL", "A_QUALIFIER"],
    },
    role: { type: "string", enum: ["FOURNISSEUR", "DEPLOYEUR", "FOURNISSEUR_ET_DEPLOYEUR"] },
    executiveSummary: { type: "array", items: str },
    verdictRationale: str,
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["agent", "title", "summary", "findings"],
        properties: {
          agent: { type: "string", enum: agentEnum },
          title: str,
          summary: str,
          findings: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "detail", "reference", "status"],
              properties: {
                label: str,
                detail: str,
                reference: str,
                status: { type: "string", enum: ["conforme", "ecart", "a_verifier"] },
              },
            },
          },
        },
      },
    },
    gaps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "title", "detail", "owner", "severity", "reference"],
        properties: {
          id: str,
          title: str,
          detail: str,
          owner: { type: "string", enum: agentEnum },
          severity: { type: "string", enum: ["bloquant", "majeur", "mineur"] },
          reference: str,
        },
      },
    },
    conditions: { type: "array", items: str },
    roadmap: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["phase", "horizon", "actions", "effortDays"],
        properties: {
          phase: str,
          horizon: str,
          actions: { type: "array", items: str },
          effortDays: { type: "number" },
        },
      },
    },
    costEstimate: {
      type: "object",
      additionalProperties: false,
      required: ["buildEur", "runEurPerMonth", "assumptions"],
      properties: { buildEur: { type: "number" }, runEurPerMonth: { type: "number" }, assumptions: str },
    },
    challengesResolved: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["challenge", "resolution"],
        properties: { challenge: str, resolution: str },
      },
    },
    humanSignOff: { type: "array", items: str },
    whatThisMeansForYou: { type: "array", items: str },
  },
} as const;

/** Defensive check for JSON coming back from a model or from the browser. */
export function isDossier(value: unknown): value is Dossier {
  if (!value || typeof value !== "object") return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.projectName === "string" &&
    typeof d.verdict === "string" &&
    ["GO", "GO_SOUS_CONDITIONS", "NO_GO"].includes(d.verdict as string) &&
    Array.isArray(d.sections) &&
    Array.isArray(d.gaps) &&
    Array.isArray(d.executiveSummary)
  );
}
